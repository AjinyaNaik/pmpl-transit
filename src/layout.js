import { routeColor } from './colors.js';

function nearestIdx(path, p, start = 0) {
  let best = start, bd = Infinity;
  for (let i = start; i < path.length; i++) {
    const d = (path[i][0] - p[0]) ** 2 + (path[i][1] - p[1]) ** 2;
    if (d < bd) { bd = d; best = i; }
  }
  return best;
}

// For each leg: the part of the route ridden (`seg`), the whole route (`full`, only for partial
// legs), the stops on that part, and the route colour. A leg without from/to is a whole route.
export function layoutLegs(legs, details, routes) {
  return legs.map((leg, li) => {
    const d = details[leg.routeId];
    if (!d) return null;
    const partial = leg.from != null;
    const from = partial ? leg.from : 0;
    const to = partial ? leg.to : d.stops.length - 1;
    const stops = d.stops.slice(from, to + 1);
    const stopPts = stops.map(s => [s[0], s[1]]);
    let seg = d.path;
    if (partial && d.path.length && stops.length) {
      const a = nearestIdx(d.path, stopPts[0]);
      const b = nearestIdx(d.path, stopPts[stopPts.length - 1], a);
      seg = b > a ? d.path.slice(a, b + 1) : stopPts;
    }
    if (!seg.length) seg = stopPts;
    const color = routeColor(routes[leg.routeId]?.n ?? leg.routeId);
    return { leg, li, partial, seg, full: partial && d.path.length ? d.path : null, stops, color };
  }).filter(Boolean);
}
