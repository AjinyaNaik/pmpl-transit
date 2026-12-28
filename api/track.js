// POST /api/track: records one trip search (see db/schema.sql). Called with navigator.sendBeacon
// from src/track.js. Anything malformed is dropped quietly; the app never waits on this.
import { db, envName, readJson } from './_db.js';

const MAX_PER_HOUR = 60; // per anonymous ID: more than this is a script, not a person
const KINDS = new Set(['my_location', 'place', 'bus_stop']);
const str = (v, max) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
const slot = v => (typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : null);
const kind = v => (KINDS.has(v) ? v : null);

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'POST only' });
  let b;
  try { b = await readJson(req); } catch { return res.status(400).json({ error: 'bad json' }); }
  const anon = typeof b.anon === 'string' && /^u_[a-z0-9]{8,40}$/i.test(b.anon) ? b.anon : null;
  if (!anon || typeof b.found !== 'boolean') return res.status(400).json({ error: 'bad event' });

  try {
    const client = db();
    const env = envName();
    const { rows } = await client.query(
      `select count(*)::int n from trip_searches where anon_id = $1 and created_at > now() - interval '1 hour'`, [anon]);
    if (rows[0].n >= MAX_PER_HOUR) return res.status(429).json({ error: 'slow down' });
    await client.query(
      `insert into trip_searches (env, anon_id, from_stop, to_stop, from_kind, to_kind, pickup_slot, dropoff_slot, trip_type, routes, found)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
      [env, anon, str(b.fromStop, 120), str(b.toStop, 120), kind(b.fromKind), kind(b.toKind),
       slot(b.pickup), slot(b.dropoff), b.tripType === 'direct' || b.tripType === 'change' ? b.tripType : null,
       str(b.routes, 40), b.found]);
    return res.status(204).end();
  } catch (e) {
    console.error('track failed:', e.code || '', e.message || String(e), e.errors?.map(x => x.message).join('; ') || '');
    return res.status(500).json({ error: 'not saved' });
  }
}
