import { useState } from 'react';
import { fmtMin, fmtDist, fmtAway, clock, headsign } from './planner.js';
import { routeColor } from './colors.js';
import { RouteBadge, WalkIcon, LiveIcon } from './ui.jsx';
import { START_PATH, FLAG_PATH, BOARD_PATH, GETOFF_PATH, CHANGE_PATH } from './icons.js';

const Glyph = ({ d, size = 16 }) => <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true"><path fill="currentColor" d={d} /></svg>;
import { co2Saved, fmtKg } from './co2.js';
import { tripFare, DAILY_PASS } from './fare.js';

function Leg({ leg, li, bus, missed, boardAt, rideMin, rideBase, index, routes }) {
  const [open, setOpen] = useState(false);
  const r = routes[leg.routeId];
  const n = r?.n ?? leg.routeId;
  const list = index.routes[leg.routeId];
  const name = pos => index.stops[list[pos]][0];
  const between = list.slice(leg.from + 1, leg.to).map(s => index.stops[s][0]);
  return (
    <li className="tl-leg" style={{ '--c': routeColor(n) }}>
      <div className="tl-stop">
        <span className="tl-icon"><Glyph d={li ? CHANGE_PATH : BOARD_PATH} size={14} /></span>
        <div className="tl-text">{li ? 'Change at' : 'Board at'} <b>{name(leg.from)}</b></div>
        <div className="tl-time">{clock(boardAt)}</div>
      </div>
      <div className="tl-ride">
        <div className="tl-route"><RouteBadge n={n} /> <span>towards <b>{headsign(r?.name)}</b></span></div>
        {bus ? (
          <div className="tl-live"><LiveIcon /> {bus.v.plate || bus.v.label || bus.v.id} · {fmtAway(bus, li ? 'the change stop' : 'your stop')}</div>
        ) : (
          <div className="muted small">{missed
            ? "The next bus gets there before you can walk to the stop; time assumes the one after it"
            : 'No live bus you can catch yet; time assumes a short wait'}</div>
        )}
        <button type="button" className="link-btn" onClick={() => setOpen(o => !o)}>
          {open ? '▾' : '▸'} Ride {leg.to - leg.from} stop{leg.to - leg.from === 1 ? '' : 's'} · {fmtMin(rideMin)}
          {rideMin - rideBase >= 2 && <span className="traffic-note"> · +{Math.round(rideMin - rideBase)} min traffic</span>}
        </button>
        {open && <ul className="tl-between">{between.map((s, i) => <li key={i}>{s}</li>)}</ul>}
      </div>
      <div className="tl-stop">
        <span className="tl-icon"><Glyph d={GETOFF_PATH} size={14} /></span>
        <div className="tl-text">Get off at <b>{name(leg.to)}</b></div>
        <div className="tl-time">{clock(boardAt + rideMin * 60000)}</div>
      </div>
    </li>
  );
}

export default function TripDetail({ trip, from, to, index, routes }) {
  const { legs, est } = trip;
  const at = min => est.now + min * 60000;
  const co2 = co2Saved(index, trip);
  const fare = tripFare(index, trip);
  const busNo = l => routes[l.routeId]?.n ?? l.routeId;
  return (
    <div className="detail">
      <div className="detail-head">
        <div>
          <div className="detail-title">{fmtMin(est.total)}</div>
          <div className="muted">Arrive {clock(est.arrive)} · {trip.stops} stops{trip.transfers ? ' · 1 change' : ''}</div>
        </div>
      </div>
      <div className="fare-card">
        <div className="fare-row">
          <span className="fare-label">Bus fare</span>
          {fare.total != null
            ? <span className="fare-total">≈ ₹{fare.total}</span>
            : <span className="fare-na">Official info not available</span>}
        </div>
        {fare.legs.length > 1 && (
          <div className="fare-legs">
            {fare.legs.map((f, i) => (
              <span key={i}><RouteBadge n={busNo(legs[i])} size="sm" /> {f.fare != null ? `₹${f.fare}` : 'not available'} · {f.km.toFixed(1)} km</span>
            ))}
            <span className="muted">One ticket per bus</span>
          </div>
        )}
        <div className="fare-sub">
          {fare.total != null
            ? 'Adult fare, estimated from distance · confirm with the conductor'
            : 'PMPML hasn’t published fares for rides over 20 km that we could verify · ask the conductor'}
          {fare.total != null && fare.total * 2 >= DAILY_PASS && <> · <b>Return trip ≈ ₹{fare.total * 2}: a ₹{DAILY_PASS} daily pass covers unlimited rides in Pune & PCMC</b></>}
        </div>
      </div>
      {co2.car >= 0.01 && (
        <div className="co2-card">
          <span className="co2-leaf" aria-hidden="true">🌱</span>
          <div>
            <div className="co2-main">You save about <b>{fmtKg(co2.car)} CO₂</b> by taking the bus instead of driving a car</div>
            <div className="co2-sub">
              {co2.twoWheeler >= 0.01 ? `${fmtKg(co2.twoWheeler)} vs a scooter · ` : ''}{co2.totalKm.toFixed(1)} km trip
            </div>
          </div>
        </div>
      )}
      <ol className="timeline">
        <li className="tl-place start"><span className="tl-pin" title="Start"><Glyph d={START_PATH} /></span><b>{from.label}</b></li>
        {from.point && (
          <li className="tl-walk"><WalkIcon /> Walk {trip.walkFromReal ? '' : '~'}{fmtDist(trip.walkFrom)} · {fmtMin(Math.max(1, est.walk1))}
            {!trip.walkFromReal && <span className="muted small"> (estimate)</span>}</li>
        )}
        <Leg leg={legs[0]} li={0} bus={est.bus1} missed={est.missed1} boardAt={at(est.b1)} rideMin={est.ride1} rideBase={est.ride1Base} index={index} routes={routes} />
        {legs[1] && (
          <Leg leg={legs[1]} li={1} bus={est.bus2} boardAt={at(est.b2)} rideMin={est.ride2} rideBase={est.ride2Base} index={index} routes={routes} />
        )}
        {to.point && (
          <li className="tl-walk"><WalkIcon /> Walk {trip.walkToReal ? '' : '~'}{fmtDist(trip.walkTo)} · {fmtMin(Math.max(1, est.walk2))}
            {!trip.walkToReal && <span className="muted small"> (estimate)</span>}</li>
        )}
        <li className="tl-place end"><span className="tl-pin" title="Destination"><Glyph d={FLAG_PATH} /></span><b>{to.label}</b><span className="tl-time">{clock(est.arrive)}</span></li>
      </ol>
      <p className="fineprint">Times use live bus positions and the PMPML timetable's run times, adjusted for live traffic measured from how fast buses are moving right now.
        Walking routes: OpenStreetMap via routing.openstreetmap.de.
        Fares follow PMPML's distance stages (from June 2025) for an adult ticket; children, students and pass holders pay less.
        CO₂ uses the India GHG Program's road transport emission factors: a small petrol car with one person, a scooter, and a city bus per passenger.</p>
    </div>
  );
}
