// Where each bus probably is now.
//
// A bus's GPS fix is typically about 2 minutes old when it reaches us, so drawing it as is shows the bus
// well behind. This moves it along its route by the age of its fix, at the pace of the live traffic
// (traffic.js). For display only: ETAs and the traffic model keep using the real fix (ETAs already
// take its age off), so nothing is counted twice.

import { dist, progressOnRoute } from './planner.js';
import { advance, fixAgeMin, stalledMin } from './traffic.js';

const MAX_MOVE_MIN = 5;      // never guess further ahead than this...
const MAX_MOVE_M = 2000;     // ...or than this distance along the route
const MIN_MOVE_M = 20;       // smaller moves aren't worth calling an estimate
const STILL_MIN = 0.75;      // no progress between its last fixes for this long: leave it where it is
const TERMINUS_M = 150;      // this close to either end it may be waiting for its next trip
const OFF_PATH_M = 100;      // further than this from the route's road: probably a diversion, don't guess
const OFF_CHORD_M = 250;     // the same, when only the straight lines between stops are known
const STEP_M = 25;           // road path resolution used to line stops up with it

const lerp = (a, b, f) => [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];

// A line as points at most STEP_M apart, with the distance along it at each point.
function measured(points) {
  const pts = [points[0]], cum = [0];
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], d = dist(a, b);
    if (!d) continue;
    const n = Math.ceil(d / STEP_M), from = cum[cum.length - 1];
    for (let k = 1; k <= n; k++) { pts.push(lerp(a, b, k / n)); cum.push(from + (d * k) / n); }
  }
  return { pts, cum };
}

// Index of each stop on the line: the closest match overall that keeps the stops in order, so a route
// that uses the same road twice (a loop, or out and back) still gets each stop on the right pass.
function matchStops(pts, stops) {
  const n = pts.length, back = [];
  let cost = new Float64Array(n);
  for (const s of stops) {
    const next = new Float64Array(n), from = new Int32Array(n);
    let best = 0;
    for (let j = 0; j < n; j++) {
      if (cost[j] < cost[best]) best = j;
      from[j] = best;
      next[j] = cost[best] + dist(pts[j], s) ** 2;
    }
    back.push(from);
    cost = next;
  }
  let j = cost.indexOf(Math.min(...cost));
  const at = new Array(stops.length);
  for (let i = stops.length - 1; i >= 0; i--) { at[i] = j; j = back[i][j]; }
  return at;
}

const lines = new WeakMap(); // route path (or stop list) -> { pts, cum, at }

function routeLine(index, rid, detail) {
  const list = index.routes[rid];
  const road = detail?.path?.length > 1 && detail.stops.length === list.length;
  const key = road ? detail.path : list;
  let line = lines.get(key);
  if (!line) {
    const stops = list.map(s => [index.stops[s][1], index.stops[s][2]]);
    const { pts, cum } = measured(road ? detail.path : stops);
    line = { pts, cum, at: matchStops(pts, stops), road };
    lines.set(key, line);
  }
  return line;
}

// Distance along the line for `at` timetable minutes.
function metresAt(line, times, at) {
  let i = 0;
  while (i < times.length - 2 && times[i + 1] <= at) i++;
  const span = times[i + 1] - times[i];
  const f = span > 0 ? Math.min(1, Math.max(0, (at - times[i]) / span)) : 0;
  const a = line.cum[line.at[i]], b = line.cum[line.at[i + 1]];
  return a + (b - a) * f;
}

function pointAt({ pts, cum }, m) {
  let lo = 0, hi = cum.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (cum[mid] <= m) lo = mid; else hi = mid; }
  const span = cum[hi] - cum[lo];
  return span ? lerp(pts[lo], pts[hi], Math.min(1, Math.max(0, (m - cum[lo]) / span))) : pts[lo];
}

// The bus's own distance along the line: the closest point to it between the stops around `guess`.
function snap(line, bus, guess, reach) {
  let m = null, off = Infinity;
  for (let j = 0; j < line.pts.length; j++) {
    if (Math.abs(line.cum[j] - guess) > reach) continue;
    const d = dist(line.pts[j], bus);
    if (d < off) { off = d; m = line.cum[j]; }
  }
  return { m, off };
}

// Estimated [lat, lon] of a bus now, or null to show its GPS fix as is.
export function estimatePosition(index, v, detail) {
  const age = Math.min(fixAgeMin(v), MAX_MOVE_MIN);
  if (!(age > 0) || stalledMin(v) >= STILL_MIN) return null;
  const p = progressOnRoute(index, v.routeId, v);
  if (!p || p.list.length < 2) return null;
  const bus = [v.lat, v.lon];
  const nearStop = i => dist(bus, [index.stops[p.list[i]][1], index.stops[p.list[i]][2]]) < TERMINUS_M;
  if ((p.pos === 0 && nearStop(0)) || (p.pos === p.list.length - 1 && nearStop(p.pos))) return null;

  const line = routeLine(index, v.routeId, detail);
  const planned = metresAt(line, p.times, p.at);
  const { m, off } = snap(line, bus, planned, 500);
  if (m == null || off > (line.road ? OFF_PATH_M : OFF_CHORD_M)) return null;
  const move = Math.min(metresAt(line, p.times, advance(p.list, p.times, p.at, age)) - planned, MAX_MOVE_M);
  return move >= MIN_MOVE_M ? pointAt(line, m + move) : null;
}

// Map(vehicle id -> estimated [lat, lon]) for the buses worth moving. details: { routeId: route detail }
// for the routes whose road path is loaded; other routes follow straight lines between stops.
export function estimatePositions(index, vehicles, details) {
  const out = new Map();
  for (const v of vehicles) {
    const at = estimatePosition(index, v, details[v.routeId]);
    if (at) out.set(v.id, at);
  }
  return out;
}
