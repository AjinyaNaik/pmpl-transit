// POST /api/track: records one trip search (see db/schema.sql). Called with navigator.sendBeacon
// from src/track.js. Anything malformed is dropped; the app never waits on this.
//
// Protection against fake or inflated stats:
//  - the visitor ID comes from a signed HttpOnly cookie made here, never from the request body (api/_ident.js);
//  - limits per visitor and per network (a daily one-way code of the IP; the IP isn't stored);
//  - stop names and route numbers must exist in the app's bus data (api/_known.js).
import { db, envName, readJson } from './_db.js';
import { visitorId, networkCode } from './_ident.js';
import { knownData } from './_known.js';

const PER_VISITOR_HOUR = 60;
const PER_NETWORK_HOUR = 100;
const KINDS = new Set(['my_location', 'place', 'bus_stop']);
const slot = v => (typeof v === 'string' && /^([01]\d|2[0-3]):(00|15|30|45)$/.test(v) ? v : null);
const kind = v => (KINDS.has(v) ? v : null);

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  let b;
  try { b = await readJson(req); } catch { return res.status(400).json({ error: 'bad json' }); }
  if (typeof b.found !== 'boolean') return res.status(400).json({ error: 'bad event' });

  const env = envName();
  let anon, net, known;
  try {
    anon = visitorId(req, res, env !== 'dev');
    net = networkCode(req);
    known = knownData();
  } catch (e) {
    console.error('track setup failed:', e.message);
    return res.status(500).json({ error: 'not configured' });
  }

  // Only real stops and routes. Unknown values make the whole event invalid.
  const stop = v => (v == null ? null : typeof v === 'string' && known.stops.has(v) ? v : undefined);
  const fromStop = stop(b.fromStop), toStop = stop(b.toStop);
  const routeParts = typeof b.routes === 'string' && b.routes ? b.routes.split('>') : [];
  const routesOk = routeParts.length <= 2 && routeParts.every(r => known.routes.has(r));
  if (fromStop === undefined || toStop === undefined || !routesOk) return res.status(400).json({ error: 'unknown stop or route' });
  if (b.found && (!fromStop || !toStop || !routeParts.length)) return res.status(400).json({ error: 'incomplete trip' });

  try {
    const client = db();
    const { rows } = await client.query(
      `select count(*) filter (where anon_id = $1)::int as by_visitor,
              count(*) filter (where net_hash = $2)::int as by_network
         from trip_searches where created_at > now() - interval '1 hour' and (anon_id = $1 or net_hash = $2)`, [anon, net]);
    if (rows[0].by_visitor >= PER_VISITOR_HOUR || rows[0].by_network >= PER_NETWORK_HOUR) return res.status(429).json({ error: 'slow down' });
    await client.query(
      `insert into trip_searches (env, anon_id, net_hash, from_stop, to_stop, from_kind, to_kind, pickup_slot, dropoff_slot, trip_type, routes, found)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`,
      [env, anon, net, fromStop, toStop, kind(b.fromKind), kind(b.toKind), b.found ? slot(b.pickup) : null, b.found ? slot(b.dropoff) : null,
       b.found && (b.tripType === 'direct' || b.tripType === 'change') ? b.tripType : null, routeParts.length ? routeParts.join('>') : null, b.found]);
    // Network codes are only needed for the hourly limit: erase them after a day (now and then).
    if (Math.random() < 0.05) {
      await client.query(`update trip_searches set net_hash = null where net_hash is not null and created_at < now() - interval '1 day'`);
    }
    return res.status(204).end();
  } catch (e) {
    console.error('track failed:', e.code || '', e.message || String(e), e.errors?.map(x => x.message).join('; ') || '');
    return res.status(500).json({ error: 'not saved' });
  }
}
