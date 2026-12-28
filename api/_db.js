// One Postgres pool per function instance. node-postgres (`pg`) works with any Postgres:
// Neon today, Cloud SQL on GCP later, with only DATABASE_URL changing.
import net from 'node:net';
import pg from 'pg';

// Node tries each of the database's addresses for only 250 ms by default; from far away (e.g. India to
// a US database) that's too short and connections fail at random. Allow 2 s per address.
net.setDefaultAutoSelectFamilyAttemptTimeout?.(2000);

let pool;
export function db() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL is not set');
  // Local testing must never write to the live site's database.
  if (envName() === 'dev' && /neon\.tech/.test(process.env.DATABASE_URL)) {
    throw new Error('Local testing points at Neon: use the Docker database (docker-compose.yml)');
  }
  pool ??= new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 2, idleTimeoutMillis: 10000, connectionTimeoutMillis: 8000 });
  return pool;
}

// Which deployment wrote a row, so local testing and previews never mix with real users.
export const envName = () => ({ production: 'prod', preview: 'preview' }[process.env.VERCEL_ENV] ?? 'dev');

// Request body as an object, whether or not the platform already parsed it.
export async function readJson(req, limit = 4096) {
  if (req.body && typeof req.body === 'object') return req.body;
  if (typeof req.body === 'string') return JSON.parse(req.body);
  let raw = '';
  for await (const chunk of req) {
    raw += chunk;
    if (raw.length > limit) throw new Error('body too large');
  }
  return JSON.parse(raw || '{}');
}
