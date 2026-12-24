import { useMemo } from 'react';
import { planTrips, approachingBuses, estimateTrip, varied } from './planner.js';

// Default choice is a direct bus. A trip with a change is preferred only when the direct bus means a
// long walk to its stop and the change trip starts from a stop that is clearly closer.
const FAR_WALK_M = 600;    // a walk to the boarding stop longer than this counts as "far"
const CLOSER_BY_M = 300;   // the change trip's first stop must be at least this much closer

function recommend(ranked) {
  if (!ranked?.length) return null;
  const direct = ranked.find(r => !r.transfers); // already ordered by nearest live bus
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
  // The trip whose next bus is the fewest stops from the boarding stop comes first; ties go to the
  // shorter trip. Trips without a live bus on the way are left out (for a change, both buses must be
  // on the way). Re-ranks on every feed refresh.
  const ranked = useMemo(() => candidates && candidates
    .map(r => ({
      ...r,
      next: approachingBuses(index, vehicles, r.legs[0])[0] ?? null,
      next2: r.legs[1] ? approachingBuses(index, vehicles, r.legs[1])[0] ?? null : null,
    }))
    .filter(r => r.next && (!r.legs[1] || r.next2))
    .sort((a, b) => a.next.stopsAway - b.next.stopsAway || a.cost - b.cost)
    .map(r => ({ ...r, est: estimateTrip(index, vehicles, r) })),
  [candidates, vehicles, index]);

  return {
    candidates,
    ranked,
    direct: ranked?.filter(r => !r.transfers).slice(0, 5) ?? [],
    changes: ranked ? varied(ranked.filter(r => r.transfers), 4) : [],
    recommended: recommend(ranked),
  };
}
