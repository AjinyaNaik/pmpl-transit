// PMPML's GTFS has no route colours, so each route number gets a stable colour from a palette
// chosen to keep white text readable.
const PALETTE = [
  '#d32f2f', '#1976d2', '#388e3c', '#e65100', '#7b1fa2', '#00796b', '#c2185b',
  '#303f9f', '#5d4037', '#0277bd', '#558b2f', '#ad1457', '#00838f', '#6a1b9a',
];

export function routeColor(n = '') {
  let h = 0;
  for (const c of String(n)) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return PALETTE[h % PALETTE.length];
}
