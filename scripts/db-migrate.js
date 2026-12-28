// Creates or updates the stats table in the database at DATABASE_URL.
//   Local Docker database: created automatically on first start (db/schema.sql); to re-run:
//     docker compose exec frontend node scripts/db-migrate.js
//   Neon (live site), after changing db/schema.sql:
//     docker compose exec -e DATABASE_URL="<Neon URL from .env NEON_DATABASE_URL>" frontend node scripts/db-migrate.js
import fs from 'node:fs';
import net from 'node:net';
import pg from 'pg';

net.setDefaultAutoSelectFamilyAttemptTimeout?.(2000); // see api/_db.js
if (!process.env.DATABASE_URL) { console.error('Set DATABASE_URL'); process.exit(1); }
const client = new pg.Client({ connectionString: process.env.DATABASE_URL });
await client.connect();
await client.query(fs.readFileSync(new URL('../db/schema.sql', import.meta.url), 'utf8'));
const { rows } = await client.query(`select count(*)::int n from trip_searches`);
console.log(`trip_searches ready (${rows[0].n} rows)`);
await client.end();
