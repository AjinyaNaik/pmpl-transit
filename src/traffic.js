// Live traffic, measured by the buses themselves.
//
// Every time a bus sends a new GPS fix, we know how far it got along its route since the last fix, in
// timetable minutes, and how long that really took. Their ratio is the traffic on that stretch right
// now (1 = as timetabled, 2 = twice as slow). It's kept per stretch between two stops, so all routes
// that drive the same road share it, and it fades over ~15 minutes so it follows the traffic as it
// changes. Stretches with little data lean on the city-wide pace.
//
// Positions are also often minutes old when they reach us (the GPS fix time is in the feed), so the time
// since the fix is taken off a bus's remaining time.

const TAU_S = 15 * 60;          // observations fade with this time constant
const PRIOR_SEG = 2;            // timetable minutes of "city pace" each stretch starts with
const PRIOR_CITY = 10;          // timetable minutes of "as timetabled" the city pace starts with
const MIN_F = 0.6, MAX_F = 3;   // plausible range for a traffic factor
const MAX_STILL_MIN = 3;        // a bus standing still counts for at most this long per fix
const MAX_AGE_MIN = 10;         // older fixes aren't trusted to move the ETA further
const STILL_EPS = 0.1;          // timetable minutes of progress below which a bus counts as not moving
export const STALLED_MIN = 4;   // not moving this long (across fixes): likely parked, on a break or stuck
const STORE_KEY = 'pmpml-traffic-v2';
const STORE_FRESH_S = 20 * 60;

const seg = new Map();          // "stopA>stopB" -> { real, sched, t }
const city = { real: 0, sched: 0, t: 0 };
const last = new Map();         // vehicle id -> { rid, ts, at, stillSince, anchorAt }
let feedTs = 0, localAt = 0;    // feed time and when we got it, so "now" follows the server's clock
let lastSave = 0;

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const decay = (acc, now) => Math.exp(-Math.max(0, now - acc.t) / TAU_S);

function stretch(key) {
  let a = seg.get(key);
  if (!a) seg.set(key, (a = { real: 0, sched: 0, t: 0 }));
  return a;
}

function add(acc, real, sched, now) {
  const d = acc.t ? decay(acc, now) : 0;
  acc.real = acc.real * d + real;
  acc.sched = acc.sched * d + sched;
  acc.t = now;
}

// Server time now, in seconds.
export function nowS() {
  return feedTs ? feedTs + (Date.now() - localAt) / 1000 : Date.now() / 1000;
}

// How long a bus has reported fixes without moving along its route (0 if it's moving or unknown).
export function stalledMin(v) {
  const l = last.get(v.id);
  return l && l.ts === v.ts ? (l.ts - l.stillSince) / 60 : 0;
}

// Minutes since a bus's GPS fix (capped).
export function fixAgeMin(v) {
  if (!v.ts) return 0;
  return clamp((nowS() - v.ts) / 60, 0, MAX_AGE_MIN);
}

export function cityFactor(now = nowS()) {
  const d = city.t ? decay(city, now) : 0;
  return clamp((city.real * d + PRIOR_CITY) / (city.sched * d + PRIOR_CITY), MIN_F, MAX_F);
}

function segFactor(key, cityF, now) {
  const a = seg.get(key);
  if (!a) return cityF;
  const d = decay(a, now);
  return clamp((a.real * d + PRIOR_SEG * cityF) / (a.sched * d + PRIOR_SEG), MIN_F, MAX_F);
}

const segKey = (list, i) => `${list[i]}>${list[i + 1]}`;

// Real minutes to go from `at` (timetable minutes along the route) to stop position `toPos`.
// list: the route's stop ids; times: its cumulative timetable minutes.
export function travelMin(list, times, at, toPos) {
  const now = nowS(), cityF = cityFactor(now);
  let total = 0;
  for (let i = 0; i < toPos; i++) {
    const a = times[i], b = times[i + 1];
    if (b <= at) continue;                      // stretch already behind the bus
    const part = b - Math.max(a, at);
    if (part > 0) total += part * segFactor(segKey(list, i), cityF, now);
  }
  return total;
}

// The reverse of travelMin: where (timetable minutes along the route) a bus at `at` gets to after `min`
// real minutes in the current traffic. Stops at the end of the route.
export function advance(list, times, at, min) {
  const now = nowS(), cityF = cityFactor(now);
  for (let i = 0; i < list.length - 1; i++) {
    const end = times[i + 1], part = end - Math.max(times[i], at);
    if (part <= 0) continue;                    // stretch already behind the bus
    const f = segFactor(segKey(list, i), cityF, now);
    if (part * f >= min) return end - part + min / f;
    min -= part * f;
    at = end;
  }
  return Math.max(at, times[list.length - 1]);
}

// Learns from a new feed. progress(v) gives { at, times } (timetable minutes along v's route, and the
// route's cumulative timetable) or null.
// Safe to call twice with the same feed: a fix only counts once.
export function update(index, vehicles, feedTimestamp, progress) {
  if (feedTimestamp && feedTimestamp !== feedTs) { feedTs = feedTimestamp; localAt = Date.now(); }
  const now = nowS();
  for (const v of vehicles) {
    const list = index.routes[v.routeId];
    if (!list || !v.ts) continue;
    const p = progress(v);
    if (!p) continue;
    const prev = last.get(v.id);
    if (prev && prev.ts >= v.ts) continue;       // no new fix
    // Not moving since when: kept while the bus stays within STILL_EPS of where it stopped.
    let stillSince = v.ts, anchorAt = p.at;
    if (prev && prev.rid === v.routeId) {
      const moved = p.at - prev.anchorAt;
      if (moved < STILL_EPS && moved > -0.5) ({ stillSince, anchorAt } = prev);
    }
    last.set(v.id, { rid: v.routeId, ts: v.ts, at: p.at, stillSince, anchorAt });
    if (!prev || prev.rid !== v.routeId) continue;

    const dt = (v.ts - prev.ts) / 60;
    if (dt < 0.25 || dt > 8) continue;           // too close to tell, or too long a gap
    const dAt = p.at - prev.at;
    if (dAt < -0.5 || dAt > dt * 4 + 5) continue; // went backwards (new trip) or jumped (bad match)
    const { times } = p;
    const last_i = list.length - 1;

    if (dAt < 0.05) {
      // Standing still: blame the stretch it's on, unless it's waiting at either end of the route.
      const i = times.findIndex((t, k) => k < last_i && times[k + 1] > p.at);
      if (i <= 0 || i >= last_i - 1) continue;
      const still = Math.min(dt, MAX_STILL_MIN);
      add(stretch(segKey(list, i)), still, 0, now);
      add(city, still, 0, now);
      continue;
    }

    // Moving: share the real time over the stretches covered, in proportion to their timetable time.
    const from = Math.max(0, prev.at), to = p.at;
    for (let i = 0; i < last_i; i++) {
      const a = times[i], b = times[i + 1];
      const o = Math.min(b, to) - Math.max(a, from);
      if (o <= 0) continue;
      add(stretch(segKey(list, i)), dt * (o / dAt), o, now);
    }
    add(city, dt, dAt, now);
  }
  save(now);
}

// Kept in the browser for a while, so a reload doesn't start from scratch.
function save(now) {
  if (now - lastSave < 60) return;
  lastSave = now;
  try {
    const cut = now - TAU_S * 2;
    localStorage.setItem(STORE_KEY, JSON.stringify({
      saved: now, city,
      seg: [...seg].filter(([, a]) => a.t > cut).map(([k, a]) => [k, +a.real.toFixed(3), +a.sched.toFixed(3), a.t]),
      last: [...last].map(([id, l]) => [id, l.rid, l.ts, +l.at.toFixed(3), l.stillSince, +l.anchorAt.toFixed(3)]),
    }));
  } catch { /* storage full or private mode */ }
}

(function load() {
  try {
    const d = JSON.parse(localStorage.getItem(STORE_KEY) || 'null');
    if (!d || Date.now() / 1000 - d.saved > STORE_FRESH_S) return;
    Object.assign(city, d.city);
    for (const [k, real, sched, t] of d.seg) seg.set(k, { real, sched, t });
    for (const [id, rid, ts, at, stillSince = ts, anchorAt = at] of d.last) last.set(id, { rid, ts, at, stillSince, anchorAt });
  } catch { /* ignore a damaged store */ }
})();

// For tests.
export function _reset() { seg.clear(); last.clear(); Object.assign(city, { real: 0, sched: 0, t: 0 }); feedTs = 0; }
export function _setNow(ts) { feedTs = ts; localAt = Date.now(); }
