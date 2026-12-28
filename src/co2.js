// CO2 a trip saves compared with making the same journey by private vehicle.
//
// Emission factors from the India GHG Program's road transport factors (2015, Version 1.0):
//   small petrol car  0.111 kg CO2/km (per car; assumes the driver travels alone)
//   scooter           0.033 kg CO2/km
//   city bus          0.0152 kg CO2 per passenger-km
// Walking counts as zero. A private vehicle would drive the whole way door to door, so it's compared
// over the ride plus the walks; the bus only over the ride.
import { dist } from './planner.js';

const KG_PER_KM = { car: 0.111, twoWheeler: 0.033, bus: 0.0152 };
const ROAD_FACTOR = 1.1; // stop-to-stop straight lines are a little shorter than the road

// Distance ridden on a leg: along its stops, from boarding to getting off.
export function legKm(index, leg) {
  const list = index.routes[leg.routeId];
  if (!list) return 0;
  let m = 0;
  for (let i = leg.from; i < leg.to; i++) {
    const a = index.stops[list[i]], b = index.stops[list[i + 1]];
    m += dist([a[1], a[2]], [b[1], b[2]]);
  }
  return (m * ROAD_FACTOR) / 1000;
}

// { rideKm, totalKm, car, twoWheeler }: kg of CO2 saved against each (never below zero).
export function co2Saved(index, trip) {
  const rideKm = trip.legs.reduce((s, l) => s + legKm(index, l), 0);
  const totalKm = rideKm + ((trip.walkFrom || 0) + (trip.walkTo || 0)) / 1000;
  const bus = rideKm * KG_PER_KM.bus;
  return {
    rideKm, totalKm,
    car: Math.max(0, totalKm * KG_PER_KM.car - bus),
    twoWheeler: Math.max(0, totalKm * KG_PER_KM.twoWheeler - bus),
  };
}

// 0.85 -> "850 g", 1.234 -> "1.2 kg"
export const fmtKg = kg => (kg < 1 ? `${Math.max(10, Math.round(kg * 100) * 10)} g` : `${kg.toFixed(1)} kg`);
