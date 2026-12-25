import { useMemo } from 'react';
import { planTrips, approachingBuses, estimateTrip, varied } from './planner.js';
import { co2Saved } from './co2.js';

// Default choice is a direct bus. A trip with a change is preferred only when the direct bus means a
// long walk to its stop and the change trip starts from a stop that is clearly closer.
const FAR_WALK_M = 600;    // a walk to the boarding stop longer than this counts as "far"
const CLOSER_BY_M = 300;   // the change trip's first stop must be at least this much closer

function recommend(ranked) {
  if (!ranked?.length) return null;
  const direct = ranked.find(r => !r.transfers); // already ordered by arrival time
  if (!direct) return ranked[0];
  if (direct.walkFrom <= FAR_WALK_M) return direct;
  return ranked.find(r => r.transfers && r.walkFrom <= direct.walkFrom - CLOSER_BY_M) ?? direct;
}

// Trip options between two places, filtered and ranked by the live feed.
export function useTrips(index, vehicles, from, to) {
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
  const ranked = useMemo(() => {
    if (!candidates) return null;
    const live = candidates
      .filter(r => approachingBuses(index, vehicles, r.legs[0]).length
        && (!r.legs[1] || approachingBuses(index, vehicles, r.legs[1]).length))
      .map(r => ({ ...r, est: estimateTrip(index, vehicles, r), co2: co2Saved(index, r) }));
    const catchable = live.filter(r => r.est.bus1);
    return (catchable.length ? catchable : live)
      .sort((a, b) => a.est.total - b.est.total || a.cost - b.cost);
  }, [candidates, vehicles, index]);

  return {
    candidates,
    ranked,
    direct: ranked?.filter(r => !r.transfers).slice(0, 5) ?? [],
    changes: ranked ? varied(ranked.filter(r => r.transfers), 4) : [],
    recommended: recommend(ranked),
  };
}
