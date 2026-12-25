// Trip planning over the static PMPML network (public/data/network.json).
// A "place" is { label, stops: number[] } — a set of stop indices the rider is happy to use.
// A "leg" is { routeId, from, to } — board at position `from` and get off at position `to`
// in that route's stop list (positions match routes/<id>.json and network.routes[id]).

import { travelMin, fixAgeMin, stalledMin, STALLED_MIN, update as updateTraffic } from './traffic.js';

const NEARBY_M = 150;         // stops this close to a chosen stop count as the same place
const WALK_RADIUS_M = 800;    // stops considered around an address / GPS position
const WALK_M_PER_STOP = 150;  // when ranking, walking this far costs as much as riding one stop
// Streets aren't straight: real walking routes measured ~1.2-1.3x the straight-line distance, so
// straight-line distances are scaled by this until the real route for the shown trip is loaded.
export const WALK_DETOUR = 1.25;
const TRANSFER_PENALTY = 8;   // a change is "worth" this many stops when ranking
const FALLBACK_M_PER_MIN = 250; // ~15 km/h city bus speed, for ETAs on routes without timetable data

export const norm = s => s.toLowerCase().replace(/\s+/g, ' ').trim();

// Approximate metres between two [lat, lon] points (fine at city scale).
export function dist(a, b) {
  const r = Math.PI / 180;
  const x = (b[1] - a[1]) * r * Math.cos(((a[0] + b[0]) / 2) * r);
  const y = (b[0] - a[0]) * r;
  return 6371000 * Math.hypot(x, y);
}

export function buildIndex(network) {
  const { stops, routes, times = {} } = network;
  const stopRoutes = stops.map(() => []); // stop index -> [[routeId, position], ...]
  for (const [rid, list] of Object.entries(routes)) list.forEach((s, pos) => stopRoutes[s].push([rid, pos]));

  const stopGroup = stops.map(([name]) => norm(name));
  const groups = new Map(); // normalised name -> { key, name, stops, routeCount }
  stops.forEach(([name], i) => {
    const key = stopGroup[i];
    if (!groups.has(key)) groups.set(key, { key, name, stops: [] });
    groups.get(key).stops.push(i);
  });
  for (const g of groups.values()) {
    g.routeCount = new Set(g.stops.flatMap(s => stopRoutes[s].map(([rid]) => rid))).size;
  }
  const groupList = [...groups.values()].filter(g => g.routeCount > 0);
  // Area served (plus a margin), used to keep address search local: [minLon, minLat, maxLon, maxLat]
  const lats = stops.map(s => s[1]), lons = stops.map(s => s[2]);
  const bbox = [Math.min(...lons) - 0.05, Math.min(...lats) - 0.05, Math.max(...lons) + 0.05, Math.max(...lats) + 0.05];
  return { stops, routes, times, stopRoutes, stopGroup, groupList, bbox };
}

export function searchPlaces(index, query, limit = 8) {
  const q = norm(query);
  if (!q) return [];
  const hits = [];
  for (const g of index.groupList) {
    const at = g.key.indexOf(q);
    if (at < 0) continue;
    const rank = at === 0 ? 0 : g.key[at - 1] === ' ' ? 1 : 2; // prefix, word start, anywhere
    hits.push([rank, -g.routeCount, g]);
  }
  hits.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  return hits.slice(0, limit).map(h => h[2]);
}

function stopsNear(index, points, radius) {
  const out = [];
  index.stops.forEach(([, lat, lon], i) => {
    if (points.some(p => dist(p, [lat, lon]) <= radius)) out.push(i);
  });
  return out;
}

export function placeFromGroup(index, g) {
  const pts = g.stops.map(i => [index.stops[i][1], index.stops[i][2]]);
  return { label: g.name, stops: [...new Set([...g.stops, ...stopsNear(index, pts, NEARBY_M)])] };
}

// A point (address or GPS): every stop within walking distance, or the 5 nearest if none are.
export function placeFromPoint(index, point, label = 'My location') {
  let stops = stopsNear(index, [point], WALK_RADIUS_M);
  if (!stops.length) {
    stops = index.stops.map((s, i) => [dist(point, [s[1], s[2]]), i])
      .sort((a, b) => a[0] - b[0]).slice(0, 5).map(x => x[1]);
  }
  return { label, stops, point };
}

const routesAt = (index, stops) => new Set(stops.flatMap(s => index.stopRoutes[s].map(([rid]) => rid)));

// Keeps change options varied: each route appears in at most `perRoute` of them. Input is best first.
export function varied(trips, max, perRoute = 2) {
  const uses = new Map(), out = [];
  for (const t of trips) {
    const ids = t.legs.map(l => l.routeId);
    if (ids.some(id => (uses.get(id) || 0) >= perRoute)) continue;
    ids.forEach(id => uses.set(id, (uses.get(id) || 0) + 1));
    out.push(t);
    if (out.length >= max) break;
  }
  return out;
}

// Returns direct itineraries (up to maxDirect) followed by one-change itineraries (up to maxTransfer), each best first:
// { legs, stops: stops ridden, transfers, walkFrom / walkTo: estimated metres walked at each end, cost }.
// For each route the boarding/alighting stop is chosen to minimise ride + walk, so with an
// address the rider is sent to the most convenient nearby stop, not just any nearby stop.
export function planTrips(index, from, to, { maxDirect = 8, maxTransfer = 6, diversify = true } = {}) {
  const walkCosts = place => new Map(place.stops.map(s =>
    [s, place.point ? dist(place.point, [index.stops[s][1], index.stops[s][2]]) * WALK_DETOUR : 0]));
  const fromW = walkCosts(from), toW = walkCosts(to);
  const w = metres => metres / WALK_M_PER_STOP;
  const fromRoutes = routesAt(index, from.stops), toRoutes = routesAt(index, to.stops);

  const itinerary = (legs, cost, transfers) => {
    const first = legs[0], last = legs[legs.length - 1];
    return {
      legs, transfers,
      cost: cost + transfers * TRANSFER_PENALTY,
      stops: legs.reduce((n, l) => n + l.to - l.from, 0),
      walkFrom: fromW.get(index.routes[first.routeId][first.from]) ?? 0,
      walkTo: toW.get(index.routes[last.routeId][last.to]) ?? 0,
    };
  };

  // Best boarding so far while scanning a route forwards: minimises (walk - position).
  const better = (cur, pos, val) => (!cur || val < cur.val ? { pos, val } : cur);
  const results = [];
  let transfers = [];

  // Direct: board near the origin and ride the same bus to near the destination.
  for (const rid of fromRoutes) {
    if (!toRoutes.has(rid)) continue;
    let board = null, best = null;
    index.routes[rid].forEach((s, pos) => {
      if (board && toW.has(s)) {
        const cost = pos + board.val + w(toW.get(s));
        if (!best || cost < best.cost) best = { from: board.pos, to: pos, cost };
      }
      if (fromW.has(s)) board = better(board, pos, w(fromW.get(s)) - pos);
    });
    if (best) results.push(itinerary([{ routeId: rid, from: best.from, to: best.to }], best.cost, 0));
  }

  // One change: ride route A to a stop with the same name as a stop on route B, which reaches the destination.
  // Always searched, so changes are offered alongside direct buses (a change can mean a bus that comes sooner).
  const directRoutes = new Set(results.map(r => r.legs[0].routeId));
  {
    const reachA = new Map(); // stop group -> Map(routeId -> { from, to, cost })
    for (const rid of fromRoutes) {
      let board = null;
      index.routes[rid].forEach((s, pos) => {
        if (board && !fromW.has(s) && !toW.has(s)) {
          const key = index.stopGroup[s];
          if (!reachA.has(key)) reachA.set(key, new Map());
          const byRoute = reachA.get(key), cost = pos + board.val, prev = byRoute.get(rid);
          if (!prev || cost < prev.cost) byRoute.set(rid, { from: board.pos, to: pos, cost });
        }
        if (fromW.has(s)) board = better(board, pos, w(fromW.get(s)) - pos);
      });
    }
    const combos = new Map(); // "routeA>routeB" -> best { legs, cost }
    for (const rid of toRoutes) {
      const list = index.routes[rid];
      let alight = null; // best alighting stop ahead: minimises (position + walk)
      for (let pos = list.length - 1; pos >= 0; pos--) {
        const s = list[pos];
        if (alight) {
          for (const [ra, a] of reachA.get(index.stopGroup[s]) || []) {
            // Skip pointless changes: either bus already does the whole trip on its own.
            if (ra === rid || directRoutes.has(ra) || directRoutes.has(rid)) continue;
            const cost = a.cost + alight.val - pos, k = `${ra}>${rid}`;
            if (!combos.has(k) || cost < combos.get(k).cost) {
              combos.set(k, { cost, legs: [{ routeId: ra, from: a.from, to: a.to }, { routeId: rid, from: pos, to: alight.pos }] });
            }
          }
        }
        if (toW.has(s)) alight = better(alight, pos, pos + w(toW.get(s)));
      }
    }
    const all = [...combos.values()].sort((a, b) => a.cost - b.cost).map(c => itinerary(c.legs, c.cost, 1));
    transfers = diversify ? varied(all, maxTransfer) : all.slice(0, maxTransfer);
  }

  return [...results.sort((a, b) => a.cost - b.cost).slice(0, maxDirect), ...transfers];
}

// The rider's nearest stop plus any stops within NEARBY_M of it (usually the stop across the road).
export function placeNearestStop(index, point) {
  let best = -1, bd = Infinity;
  index.stops.forEach(([, lat, lon], i) => {
    const d = dist(point, [lat, lon]);
    if (d < bd) { bd = d; best = i; }
  });
  const [name, lat, lon] = index.stops[best];
  return { label: name, stops: stopsNear(index, [[lat, lon]], NEARBY_M), distM: bd, stopPoint: [lat, lon] };
}

// Live buses heading to any stop of a place: Map(vehicle id -> { v, stopsAway, etaMin }).
// For each route through the place, a bus counts if it hasn't yet passed the route's last stop there.
export function busesToPlace(index, vehicles, place) {
  const lastPos = new Map(); // routeId -> furthest position of a place stop on that route
  for (const s of place.stops) {
    for (const [rid, pos] of index.stopRoutes[s]) lastPos.set(rid, Math.max(lastPos.get(rid) ?? -1, pos));
  }
  const out = new Map();
  for (const [rid, pos] of lastPos) {
    for (const b of approachingBuses(index, vehicles, { routeId: rid, from: pos })) {
      const prev = out.get(b.v.id);
      if (!prev || b.etaMin < prev.etaMin) out.set(b.v.id, b);
    }
  }
  return out;
}

// Scheduled minutes from the first stop for each stop of a route; distance-based if the route has no times.
export function routeTimes(index, rid) {
  const t = index.times[rid];
  if (t && t[t.length - 1] > 0) return t;
  const list = index.routes[rid], out = [0];
  for (let i = 1; i < list.length; i++) {
    const a = index.stops[list[i - 1]], b = index.stops[list[i]];
    out.push(out[i - 1] + dist([a[1], a[2]], [b[1], b[2]]) / FALLBACK_M_PER_MIN);
  }
  return out;
}

// How far along segment a -> b point p lies (0 at a, 1 at b), on a locally flat map.
function along(a, b, p) {
  const k = Math.cos(a[0] * Math.PI / 180);
  const bx = (b[1] - a[1]) * k, by = b[0] - a[0], px = (p[1] - a[1]) * k, py = p[0] - a[0];
  const len2 = bx * bx + by * by;
  return len2 ? (px * bx + py * by) / len2 : 0;
}

// Live buses on a leg's route that haven't reached the boarding stop yet, soonest first:
// [{ v, stopsAway, etaMin }]. The ETA uses the route's scheduled stop-to-stop times, starting from
// where the bus is between its two nearest stops.
// Where a bus is along a route: nearest stop position `pos` and `at`, timetable minutes from the first
// stop (interpolated between stops), plus `fwd` (> 0 once it has left `pos`). Null if it's off the route.
export function progressOnRoute(index, rid, v) {
  const list = index.routes[rid];
  if (!list) return null;
  const times = routeTimes(index, rid);
  const pt = i => [index.stops[list[i]][1], index.stops[list[i]][2]];
  const bus = [v.lat, v.lon];
  let pos = -1, best = Infinity;
  list.forEach((s, i) => {
    const d = dist(bus, [index.stops[s][1], index.stops[s][2]]);
    if (d < best) { best = d; pos = i; }
  });
  if (best > 1000) return null;
  let at = times[pos];
  const fwd = pos + 1 < list.length ? along(pt(pos), pt(pos + 1), bus) : 0;
  if (fwd > 0) {
    at += Math.min(fwd, 1) * (times[pos + 1] - times[pos]);
  } else if (pos > 0) {
    const back = along(pt(pos - 1), pt(pos), bus); // still approaching its nearest stop
    if (back > 0 && back < 1) at = times[pos - 1] + back * (times[pos] - times[pos - 1]);
  }
  return { pos, at, fwd, times, list };
}

// Feeds the live traffic model with a new feed (see traffic.js). Call once per feed, before ETAs.
export function learnTraffic(index, vehicles, feedTimestamp) {
  updateTraffic(index, vehicles, feedTimestamp, v => progressOnRoute(index, v.routeId, v));
}

// Live buses on a leg's route that haven't reached the boarding stop yet, soonest first:
// [{ v, stopsAway, etaMin, trafficMin, stalled }]. etaMin: timetable stop-to-stop times scaled by live
// traffic on each stretch, minus the minutes since the bus's GPS fix. trafficMin: how much longer than
// timetabled. stalled: minutes it has reported without moving, once that's STALLED_MIN or more (likely
// parked or on a break); such buses sort after the moving ones.
export function approachingBuses(index, vehicles, leg) {
  const out = [];
  for (const v of vehicles) {
    if (v.routeId !== leg.routeId) continue;
    const p = progressOnRoute(index, leg.routeId, v);
    if (!p || p.pos > leg.from) continue;
    if (p.fwd > 0 && p.pos === leg.from) continue; // already past the boarding stop
    const travel = travelMin(p.list, p.times, p.at, leg.from);
    out.push({
      v,
      stopsAway: leg.from - p.pos,
      etaMin: Math.max(0, travel - fixAgeMin(v)),
      trafficMin: travel - Math.max(0, p.times[leg.from] - p.at),
      stalled: stalledMin(v) >= STALLED_MIN ? stalledMin(v) : 0,
    });
  }
  return out.sort((a, b) => (a.stalled > 0) - (b.stalled > 0) || a.etaMin - b.etaMin || a.stopsAway - b.stopsAway);
}

// Riding from stop position `from` to `to`: live-traffic minutes, and the timetable's.
export function rideTime(index, rid, from, to) {
  const list = index.routes[rid], times = routeTimes(index, rid);
  const base = times[to] - times[from];
  return { min: list ? travelMin(list, times, times[from], to) : base, base };
}

// "4 stops away · ~7 min", or "at your stop" / "arriving now".
export function fmtAway(n, where = 'your stop') {
  const eta = n.stalled ? `not moving for ${Math.round(n.stalled)} min`
    : n.etaMin < 1 ? 'arriving now' : `~${Math.round(n.etaMin)} min`;
  if (n.stopsAway === 0) return n.stalled ? `near ${where} · ${eta}` : n.etaMin < 1 ? `at ${where}` : `approaching ${where} · ${eta}`;
  return `${n.stopsAway} stop${n.stopsAway === 1 ? '' : 's'} away · ${eta}`;
}

// Nearest stop position on a route to a bus (for the line view).
export function nearestStopPos(index, rid, v) {
  const list = index.routes[rid] || [];
  let pos = -1, best = Infinity;
  list.forEach((s, i) => {
    const d = dist([v.lat, v.lon], [index.stops[s][1], index.stops[s][2]]);
    if (d < best) { best = d; pos = i; }
  });
  return best < 1000 ? pos : -1;
}

// "Hinjawadi Maan Phase 3 to Swargate (UP)" -> "Swargate"
export const headsign = name => (name || '').split(' to ').slice(1).join(' to ').replace(/\s*\((UP|DOWN)\)\s*$/i, '') || name || '';

export const WALK_M_PER_MIN = 80; // ~5 km/h
const UNKNOWN_WAIT_MIN = 10;      // assumed wait when no live bus can be matched yet
// Bus ETAs are rough, so a bus due up to this much before you'd reach the stop still counts as catchable
// (shown as "Hurry!"). Anything earlier is one you'd miss.
const CATCH_GRACE_MIN = 1;

// Door-to-door estimate for an itinerary using live buses and scheduled run times (minutes from now):
// walk to the stop, catch the first approaching bus you can reach in time, ride, change, ride, walk.
export function estimateTrip(index, vehicles, r, now = Date.now()) {
  const [l1, l2] = r.legs;
  // Real routed walking times win when known (walk1Min / walk2Min), else estimated from distance.
  const walk1 = r.walk1Min ?? r.walkFrom / WALK_M_PER_MIN, walk2 = r.walk2Min ?? r.walkTo / WALK_M_PER_MIN;
  const buses1 = approachingBuses(index, vehicles, l1);
  // Only a bus you can reach in time counts; one that arrives before you get there is missed.
  const bus1 = buses1.find(b => b.etaMin >= walk1 - CATCH_GRACE_MIN) ?? null;
  const missed1 = !bus1 && buses1.length > 0;
  const b1 = bus1 ? bus1.etaMin : walk1 + UNKNOWN_WAIT_MIN;
  const { min: ride1, base: ride1Base } = rideTime(index, l1.routeId, l1.from, l1.to);
  let end = b1 + ride1, bus2 = null, b2 = null, ride2 = 0, ride2Base = 0;
  if (l2) {
    const buses2 = approachingBuses(index, vehicles, l2);
    bus2 = buses2.find(b => b.etaMin >= end) ?? null; // a bus that reaches the change stop after you do
    b2 = bus2 ? bus2.etaMin : end + UNKNOWN_WAIT_MIN;
    ({ min: ride2, base: ride2Base } = rideTime(index, l2.routeId, l2.from, l2.to));
    end = b2 + ride2;
  }
  const total = end + walk2;
  return {
    now, walk1, walk2, bus1, missed1, b1, ride1, ride1Base, bus2, b2, ride2, ride2Base, total,
    hurry: !!bus1 && bus1.etaMin < walk1,
    leaveIn: bus1 ? Math.max(0, b1 - walk1) : null,
    arrive: now + total * 60000,
  };
}

// Lines with a live bus heading to a stop within `radius` of `center`, soonest first.
// One row per route (direction), using that route's closest stop: { routeId, pos, stopName, walkM, buses }.
export function nearbyLines(index, vehicles, center, radius = 500, limit = 12) {
  const best = new Map();
  index.stops.forEach(([, lat, lon], s) => {
    const d = dist(center, [lat, lon]);
    if (d > radius) return;
    for (const [rid, pos] of index.stopRoutes[s]) {
      if (pos === index.routes[rid].length - 1) continue; // terminus: nothing to board towards
      const b = best.get(rid);
      if (!b || d < b.d) best.set(rid, { pos, stop: s, d });
    }
  });
  const rows = [];
  for (const [rid, b] of best) {
    const buses = approachingBuses(index, vehicles, { routeId: rid, from: b.pos });
    if (buses.length) rows.push({ routeId: rid, pos: b.pos, stopName: index.stops[b.stop][0], walkM: b.d, buses });
  }
  return rows.sort((a, b) => a.buses[0].etaMin - b.buses[0].etaMin).slice(0, limit);
}

export const fmtMin = m => (m < 1 ? 'now' : m < 60 ? `${Math.round(m)} min` : `${Math.floor(m / 60)} h ${Math.round(m % 60)} min`);
export const clock = ms => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });

export const fmtDist = m => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`);

export const legKey = legs => legs.map(l => `${l.routeId}:${l.from ?? ''}-${l.to ?? ''}`).join('|');
