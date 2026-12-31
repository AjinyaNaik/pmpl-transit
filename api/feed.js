// GET /api/feed: the live bus feed (GTFS-Realtime, protobuf), relayed from BLRTransit.
//
// Every phone reads this instead of the source, so the source sees about one request per minute from
// this server instead of one per user. The source updates at most once a minute and rate-limits faster
// polling, so don't lower FRESH_MS. If it ever adds bot checks, only this server needs allowing (it identifies itself below). The source can be changed with LIVE_FEED_SOURCE without
// an app update.
//
// Two cache layers: Vercel's edge cache (s-maxage) shares one copy across users; inside the function,
// the last copy is reused for 60 s and, if the source fails, served for up to 3 minutes (X-Feed-Stale: 1).
// After a failure the source isn't asked again until the 60 s are up.

const SOURCE = process.env.LIVE_FEED_SOURCE || 'https://rt-bucket.blrtransit.com/rt/feed/rt.pb';
const USER_AGENT = 'PuneTransit/1.0 (+https://pune-transit.naiks.ai)';
const FRESH_MS = 60_000;      // ask the source at most this often, and reuse the last copy in between
const STALE_MAX_MS = 180_000; // if the source is down, keep serving the last copy this long
const MAX_BYTES = 10 * 1024 * 1024;

let last = null;     // { body: Buffer, at: ms }
let lastTry = 0;     // when the source was last asked, ms
let inflight = null; // one upstream request at a time per instance

async function fetchSource() {
  lastTry = Date.now();
  const res = await fetch(SOURCE, {
    headers: { 'User-Agent': USER_AGENT, Accept: 'application/x-protobuf, application/octet-stream' },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`source HTTP ${res.status}`);
  const type = res.headers.get('content-type') || '';
  if (/text\/html/i.test(type)) throw new Error('source returned a web page (blocked or challenged?)');
  const body = Buffer.from(await res.arrayBuffer());
  if (!body.length || body.length > MAX_BYTES) throw new Error(`source returned ${body.length} bytes`);
  last = { body, at: Date.now() };
  return last;
}

function send(res, copy, stale) {
  const age = Date.now() - copy.at;
  const edgeS = Math.max(1, Math.ceil((FRESH_MS - age) / 1000)); // edge copy expires when ours does
  res.setHeader('Content-Type', 'application/octet-stream');
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Cache-Control', stale ? 'no-store' : `public, max-age=0, s-maxage=${edgeS}, stale-while-revalidate=30`);
  res.setHeader('X-Feed-Age', String(Math.round(age / 1000)));
  if (stale) res.setHeader('X-Feed-Stale', '1');
  res.status(200).end(copy.body);
}

export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return res.status(405).json({ error: 'GET only' });
  if (last && Date.now() - last.at < FRESH_MS) return send(res, last, false);
  try {
    if (!inflight && Date.now() - lastTry < FRESH_MS) throw new Error('source failed less than a minute ago');
    inflight ??= fetchSource().finally(() => { inflight = null; });
    return send(res, await inflight, false);
  } catch (e) {
    console.error('feed relay failed:', e.message);
    if (last && Date.now() - last.at < STALE_MAX_MS) return send(res, last, true);
    res.setHeader('Cache-Control', 'no-store');
    return res.status(502).json({ error: 'live feed unavailable' });
  }
}
