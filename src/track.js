// Anonymous usage stats: one event per trip search, sent to /api/track (see api/track.js, db/schema.sql).
//
// What's sent: a random ID made on this phone (no name, number or account), the bus stops the trip
// uses, when the bus reaches them (15-minute slots), the route numbers and whether a trip was found.
// Never sent: addresses, coordinates or what was typed. A place you searched for is sent as its bus stop.
// Turned off from the ⓘ guide (statsOff / setStatsOff).

const ID_KEY = 'pt-anon-id';
const OFF_KEY = 'pt-stats-off';
const REPEAT_MS = 10 * 60 * 1000; // the same stop pair again within 10 minutes counts once

export function statsOff() {
  try { return localStorage.getItem(OFF_KEY) === '1'; } catch { return false; }
}
export function setStatsOff(off) {
  try { off ? localStorage.setItem(OFF_KEY, '1') : localStorage.removeItem(OFF_KEY); } catch { /* private mode */ }
}

function anonId() {
  try {
    let id = localStorage.getItem(ID_KEY);
    if (!id) {
      const rand = crypto.randomUUID?.().replace(/-/g, '') ?? Array.from({ length: 24 }, () => Math.floor(Math.random() * 36).toString(36)).join('');
      id = 'u_' + rand.slice(0, 24);
      localStorage.setItem(ID_KEY, id);
    }
    return id;
  } catch { return null; }
}

// Epoch ms -> "HH:MM" in Pune time, rounded down to 15 minutes.
const IST = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
function slot(ms) {
  const parts = Object.fromEntries(IST.formatToParts(new Date(ms)).map(p => [p.type, p.value]));
  return `${parts.hour}:${String(Math.floor(+parts.minute / 15) * 15).padStart(2, '0')}`;
}

const kindOf = p => (p.auto ? 'my_location' : p.point ? 'place' : 'bus_stop');

// The event for a search: from the recommended trip if there is one, else the places' own stops.
export function searchEvent(index, routes, from, to, rec) {
  const stopName = s => index.stops[s]?.[0] ?? null;
  const ev = { fromKind: kindOf(from), toKind: kindOf(to), found: !!rec };
  if (rec) {
    const first = rec.legs[0], last = rec.legs[rec.legs.length - 1];
    ev.fromStop = stopName(index.routes[first.routeId][first.from]);
    ev.toStop = stopName(index.routes[last.routeId][last.to]);
    ev.pickup = slot(rec.est.now + rec.est.b1 * 60000);           // bus reaches the boarding stop
    ev.dropoff = slot(rec.est.arrive - rec.est.walk2 * 60000);    // bus reaches the get-off stop
    ev.tripType = rec.transfers ? 'change' : 'direct';
    ev.routes = rec.legs.map(l => routes[l.routeId]?.n ?? l.routeId).join('>');
  } else {
    const placeStop = p => (kindOf(p) === 'bus_stop' ? p.label : stopName(p.stops?.[0]));
    ev.fromStop = placeStop(from);
    ev.toStop = placeStop(to);
  }
  return ev;
}

const recent = new Map(); // "from|to" -> time last sent
export function trackSearch(ev) {
  if (statsOff()) return;
  const anon = anonId();
  if (!anon) return;
  const pair = `${ev.fromStop}|${ev.toStop}`;
  if (Date.now() - (recent.get(pair) ?? 0) < REPEAT_MS) return;
  recent.set(pair, Date.now());
  const body = JSON.stringify({ ...ev, anon });
  try {
    if (navigator.sendBeacon?.('/api/track', new Blob([body], { type: 'application/json' }))) return;
  } catch { /* fall through */ }
  fetch('/api/track', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body, keepalive: true }).catch(() => {});
}
