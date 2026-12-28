// Estimated adult PMPML fare for a trip.
//
// PMPML's fare revision of 1 June 2025 is distance based, in 11 stages: every 5 km up to 30 km,
// then every 10 km up to 80 km. Only the first four are confirmed (news reports): ₹10 for 0–5 km,
// ₹20 to 10 km, ₹30 to 15 km and ₹40 to 20 km. Fares above 20 km aren't published anywhere we could
// verify, so a longer ride shows "official info not available" instead of a guess (fare: null).
// Add the stages here once the official chart is known.
// Each bus needs its own ticket, so a trip with a change costs the sum of its legs.
import { legKm } from './co2.js';

// [up to km, fare in ₹]
export const FARE_STAGES = [[5, 10], [10, 20], [15, 30], [20, 40]];
export const DAILY_PASS = 70; // unlimited rides within Pune and Pimpri-Chinchwad

// ₹ for a ride of `km`, or null when it's beyond the confirmed stages.
export function fareForKm(km) {
  for (const [upTo, fare] of FARE_STAGES) if (km <= upTo) return fare;
  return null;
}

// { legs: [{ km, fare }], total }: total is null if any ride's fare isn't known.
export function tripFare(index, trip) {
  const legs = trip.legs.map(l => {
    const km = legKm(index, l);
    return { km, fare: fareForKm(km) };
  });
  return { legs, total: legs.every(l => l.fare != null) ? legs.reduce((s, l) => s + l.fare, 0) : null };
}
