import { useEffect, useMemo, useRef, useState } from 'react';
import { planTrips, approachingBuses, estimateTrip, varied } from './planner.js';
import { co2Saved } from './co2.js';
import { tripFare } from './fare.js';
import { walkRoute, walkKey } from './walking.js';

// Real street walks are fetched for the boarding and get-off stops of this many best trips. Ranking
// then uses them, so a trip whose real walk is longer than the straight-line estimate drops down the
// list instead of staying Recommended while slower than the card under it (or no longer catchable).
const ROUTED_TRIPS = 5;

// Default choice is a direct bus. A trip with a change is preferred only when the direct bus means a
// long walk to its stop, the change trip starts from a stop that is clearly closer, and it gets there
// about as soon. The walk is already counted in each trip's total, so a shorter walk never justifies
// a much slower trip (e.g. a 1 h 39 min trip with a change over an 18 min direct bus).
const FAR_WALK_M = 600;    // a walk to the boarding stop longer than this counts as "far"
const CLOSER_BY_M = 300;   // the change trip's first stop must be at least this much closer
const CHANGE_SLACK_MIN = 5; // ...and it may arrive at most this much later than the direct trip

function recommend(ranked) {
  if (!ranked?.length) return null;
  const direct = ranked.find(r => !r.transfers); // already ordered by arrival time
  if (!direct) return ranked[0];
  if (direct.walkFrom <= FAR_WALK_M) return direct;
  return ranked.find(r => r.transfers && r.walkFrom <= direct.walkFrom - CLOSER_BY_M
    && r.est.total <= direct.est.total + CHANGE_SLACK_MIN) ?? direct;
}

const stopPt = (index, rid, pos) => { const s = index.stops[index.routes[rid][pos]]; return [s[1], s[2]]; };

// The two walks of a trip as [from, to] point pairs (null where that end is a stop, not a place).
function walkEnds(index, trip, from, to) {
  const f = trip.legs[0], l = trip.legs[trip.legs.length - 1];
  return [
    from?.point ? [from.point, stopPt(index, f.routeId, f.from)] : null,
    to?.point ? [stopPt(index, l.routeId, l.to), to.point] : null,
  ];
}

// Trip options between two places, filtered and ranked by the live feed.
export function useTrips(index, vehicles, from, to) {
  // Real walks loaded so far: walkKey -> { distance, durationMin }.
  const [walks, setWalks] = useState(() => new Map());
  const asked = useRef(new Set());

  // Candidate trips from the timetable network: direct buses and trips with one change. A wide pool is
  // kept on purpose: the live filter below runs before the list is cut, so an option with a bus coming
  // isn't lost just because shorter options without buses ranked above it.
  const candidates = useMemo(() => (index && from && to
    ? planTrips(index, from, to, { maxDirect: 40, maxTransfer: 80, diversify: false }) : null), [index, from, to]);
  // Ranked by estimated arrival time at the destination, which accounts for the walk to the stop: a bus
  // that arrives before you can walk there doesn't count. Trips need a live bus you can catch for the
  // first ride (and, for a change, a live bus on the second route). If no trip has a catchable bus,
  // the ones with any live bus are shown instead, timed with an assumed wait for the next bus.
  // Re-ranks on every feed refresh.
  // Real walks replace the straight-line estimates wherever they've loaded.
  const ranked = useMemo(() => {
    if (!candidates) return null;
    const live = candidates
      .filter(r => approachingBuses(index, vehicles, r.legs[0]).length
        && (!r.legs[1] || approachingBuses(index, vehicles, r.legs[1]).length))
      .map(r => {
        const [a, b] = walkEnds(index, r, from, to);
        const w1 = a && walks.get(walkKey(...a)), w2 = b && walks.get(walkKey(...b));
        const t = {
          ...r,
          ...(w1 && { walkFrom: w1.distance, walk1Min: w1.durationMin, walkFromReal: true }),
          ...(w2 && { walkTo: w2.distance, walk2Min: w2.durationMin, walkToReal: true }),
        };
        return { ...t, est: estimateTrip(index, vehicles, t), co2: co2Saved(index, t), fare: tripFare(index, t) };
      });
    const catchable = live.filter(r => r.est.bus1);
    return (catchable.length ? catchable : live)
      .sort((a, b) => a.est.total - b.est.total || a.cost - b.cost);
  }, [candidates, vehicles, index, walks]); // eslint-disable-line react-hooks/exhaustive-deps

  // Fetch real walks for the best few trips: the direct ones (where Recommended comes from) and overall.
  // When a real walk pushes a trip down, the next one moves up and gets routed too, until the top is settled.
  const toRoute = useMemo(() => {
    if (!ranked) return [];
    const top = [...ranked.filter(r => !r.transfers).slice(0, ROUTED_TRIPS), ...ranked.slice(0, ROUTED_TRIPS)];
    const pairs = new Map();
    for (const r of top) for (const p of walkEnds(index, r, from, to)) if (p) pairs.set(walkKey(...p), p);
    return [...pairs].filter(([k]) => !walks.has(k) && !asked.current.has(k));
  }, [ranked]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    for (const [k, [a, b]] of toRoute) {
      asked.current.add(k); // once per walk, even if it fails: no retry loop against the router
      walkRoute(a, b).then(w => { if (w) setWalks(m => new Map(m).set(k, { distance: w.distance, durationMin: w.durationMin })); });
    }
  }, [toRoute]);

  return {
    candidates,
    ranked,
    direct: ranked?.filter(r => !r.transfers).slice(0, 5) ?? [],
    changes: ranked ? varied(ranked.filter(r => r.transfers), 4) : [],
    recommended: recommend(ranked),
  };
}
