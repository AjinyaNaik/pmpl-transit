// Real stop names and route numbers from the app's own bus data (public/data), so stats only ever
// contain stops and routes that exist. vercel.json bundles these files with the function.
import fs from 'node:fs';
import path from 'node:path';

let known;
export function knownData() {
  if (!known) {
    const read = f => JSON.parse(fs.readFileSync(path.join(process.cwd(), 'public', 'data', f), 'utf8'));
    const network = read('network.json'), routes = read('routes.json');
    known = {
      stops: new Set(network.stops.map(s => s[0])),
      routes: new Set([...Object.keys(routes), ...Object.values(routes).map(r => r.n)]),
    };
  }
  return known;
}
