import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

// In `npm run dev`, serve the Vercel functions in api/ at /api/* too, so stats can be tested locally.
// Rows written from here are tagged env='dev' and never mix with real users ('prod').
const API_ROUTES = ['track', 'stats', 'feed'];
function devApi() {
  return {
    name: 'dev-api',
    configureServer(server) {
      const env = loadEnv('development', process.cwd(), '');
      for (const k of ['DATABASE_URL', 'STATS_PASSWORD', 'STATS_SECRET']) if (env[k] && !process.env[k]) process.env[k] = env[k];
      server.middlewares.use(async (req, res, next) => {
        const url = new URL(req.url, 'http://localhost');
        const name = url.pathname.match(/^\/api\/([a-z]+)$/)?.[1];
        if (!API_ROUTES.includes(name)) return next();
        req.query = Object.fromEntries(url.searchParams);
        res.status = code => { res.statusCode = code; return res; };
        res.json = obj => { res.setHeader('Content-Type', 'application/json'); res.end(JSON.stringify(obj)); return res; };
        try {
          const { default: handler } = await import(pathToFileURL(path.resolve('api', `${name}.js`)).href);
          await handler(req, res);
        } catch (e) { next(e); }
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), devApi()],
  // Env variables the app can read. Besides VITE_*, these two exact names. Anything listed here is
  // built into the public page, so never add a real secret (DATABASE_URL, STATS_PASSWORD and STATS_SECRET stay server-side).
  envPrefix: ['VITE_', 'OLA_MAPS_KEY', 'FEEDBACK_FORM_URL'],
  server: {
    host: true,
    port: 5173,
    // Polling makes file watching work through Docker bind mounts on macOS.
    watch: { usePolling: true },
  },
});
