import { useEffect, useState } from 'react';

// Real walking routes from the FOSSGIS OSRM server (OpenStreetMap data, foot profile; free, fair use).
// Only the boarding and get-off walks of the few best trips are routed (see useTrips), never every candidate.
// The coordinates of those walks are sent to routing.openstreetmap.de. Override with VITE_WALK_ROUTER_URL.
const FOOT_URL = import.meta.env.VITE_WALK_ROUTER_URL || 'https://routing.openstreetmap.de/routed-foot/route/v1/foot';

const cache = new Map(); // "lat,lon;lat,lon" -> Promise<{ distance, durationMin, path } | null>
const MAX_CACHE = 200;

const r5 = x => Math.round(x * 1e5) / 1e5;

export const walkKey = (a, b) => `${r5(a[0])},${r5(a[1])};${r5(b[0])},${r5(b[1])}`;

// a, b: [lat, lon]. Resolves to { distance: metres, durationMin, path: [[lat, lon], ...] } or null.
export function walkRoute(a, b) {
  const key = walkKey(a, b);
  if (!cache.has(key)) {
    if (cache.size >= MAX_CACHE) cache.delete(cache.keys().next().value);
    const url = `${FOOT_URL}/${r5(a[1])},${r5(a[0])};${r5(b[1])},${r5(b[0])}?overview=full&geometries=geojson`;
    cache.set(key, fetch(url)
      .then(res => (res.ok ? res.json() : null))
      .then(d => {
        const route = d?.code === 'Ok' && d.routes?.[0];
        if (!route) return null;
        return {
          distance: route.distance,
          durationMin: route.duration / 60,
          path: route.geometry.coordinates.map(([lon, lat]) => [lat, lon]),
        };
      })
      .catch(() => null)
      .then(r => { if (!r) cache.delete(key); return r; }));
  }
  return cache.get(key);
}

// Walking routes for a trip's first and last walk. Each is null until loaded (or if routing fails).
export function useWalks(firstFrom, firstTo, lastFrom, lastTo) {
  const key = JSON.stringify([firstFrom, firstTo, lastFrom, lastTo]);
  const [walks, setWalks] = useState({ key: null, first: null, last: null });
  useEffect(() => {
    let cancelled = false;
    setWalks({ key, first: null, last: null });
    const first = firstFrom && firstTo ? walkRoute(firstFrom, firstTo) : Promise.resolve(null);
    const last = lastFrom && lastTo ? walkRoute(lastFrom, lastTo) : Promise.resolve(null);
    Promise.all([first, last]).then(([f, l]) => { if (!cancelled) setWalks({ key, first: f, last: l }); });
    return () => { cancelled = true; };
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return walks.key === key ? walks : { key, first: null, last: null };
}
