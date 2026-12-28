// GET /api/stats?days=30: totals for the stats page (public/stats.html), for this deployment's own
// data: local testing shows the Docker database's rows, the live site shows Neon's.
// Needs the header "Authorization: Bearer <STATS_PASSWORD>".
import crypto from 'node:crypto';
import { db, envName } from './_db.js';

const sha = s => crypto.createHash('sha256').update(String(s)).digest();
function authorised(req) {
  const want = process.env.STATS_PASSWORD;
  const got = (req.headers.authorization || '').replace(/^Bearer\s+/i, '');
  return !!want && crypto.timingSafeEqual(sha(got), sha(want));
}

const IST = `(created_at at time zone 'Asia/Kolkata')`;

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!authorised(req)) return res.status(401).json({ error: 'wrong password' });
  const q = req.query || Object.fromEntries(new URL(req.url, 'http://x').searchParams);
  const days = Math.min(365, Math.max(1, parseInt(q.days, 10) || 30));
  const env = envName();
  const where = `env = $1 and created_at > now() - make_interval(days => $2)`;
  const p = [env, days];
  const c = db();
  const run = (sql, params = p) => c.query(sql, params).then(r => r.rows);
  try {
    const [summary, daily, perUser, fromStops, toStops, pairs, pickupHours, dropoffHours, pickupSlots, dropoffSlots, weekdays, routes] = await Promise.all([
      run(`select count(distinct anon_id)::int as users, count(*)::int as searches, count(*) filter (where not found)::int as no_trip,
             round(count(*)::numeric / nullif(count(distinct anon_id), 0), 2)::float as per_user
           from trip_searches where ${where}`),
      run(`select to_char(${IST}, 'YYYY-MM-DD') as day, count(distinct anon_id)::int as users, count(*)::int as searches
           from trip_searches where ${where} group by 1 order by 1`),
      run(`with u as (select anon_id, count(*) as n from trip_searches where ${where} group by anon_id)
           select case when n = 1 then '1' when n <= 5 then '2–5' when n <= 20 then '6–20' else '21+' end bucket,
                  min(n)::int as sort, count(*)::int as users from u group by 1 order by 2`),
      run(`select from_stop as stop, count(*)::int as n from trip_searches where ${where} and from_stop is not null group by 1 order by 2 desc limit 20`),
      run(`select to_stop as stop, count(*)::int as n from trip_searches where ${where} and to_stop is not null group by 1 order by 2 desc limit 20`),
      run(`select from_stop, to_stop, count(*)::int as n from trip_searches where ${where} and found group by 1, 2 order by 3 desc limit 20`),
      run(`select extract(hour from pickup_slot)::int as hour, count(*)::int as n from trip_searches where ${where} and pickup_slot is not null group by 1 order by 1`),
      run(`select extract(hour from dropoff_slot)::int as hour, count(*)::int as n from trip_searches where ${where} and dropoff_slot is not null group by 1 order by 1`),
      run(`select to_char(pickup_slot, 'HH24:MI') as slot, count(*)::int as n from trip_searches where ${where} and pickup_slot is not null group by 1 order by 2 desc limit 10`),
      run(`select to_char(dropoff_slot, 'HH24:MI') as slot, count(*)::int as n from trip_searches where ${where} and dropoff_slot is not null group by 1 order by 2 desc limit 10`),
      run(`select extract(isodow from ${IST})::int as dow, count(*)::int as n from trip_searches where ${where} group by 1 order by 1`),
      run(`select routes, count(*)::int as n from trip_searches where ${where} and routes is not null group by 1 order by 2 desc limit 15`),
    ]);
    return res.status(200).json({ env, days, summary: summary[0], daily, perUser, fromStops, toStops, pairs,
      pickupHours, dropoffHours, pickupSlots, dropoffSlots, weekdays, routes });
  } catch (e) {
    console.error('stats failed:', e.code || '', e.message || String(e), e.errors?.map(x => x.message).join('; ') || '');
    return res.status(500).json({ error: 'query failed' });
  }
}
