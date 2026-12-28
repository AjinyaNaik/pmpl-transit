import { Fragment } from 'react';
import { legKey, fmtMin, clock } from './planner.js';
import { RouteBadge, WalkIcon, Minutes, InfoTip } from './ui.jsx';
import { fmtKg } from './co2.js';

const MIN_WALK_SHOWN_M = 40;

function TripCard({ r, routes, recommended, selected, onPick }) {
  const { est } = r;
  const steps = [];
  if (r.walkFrom >= MIN_WALK_SHOWN_M) steps.push(<span className="step-walk"><WalkIcon size={13} />{Math.max(1, Math.round(est.walk1))}</span>);
  r.legs.forEach(l => steps.push(<RouteBadge n={routes[l.routeId]?.n ?? l.routeId} size="sm" />));
  if (r.walkTo >= MIN_WALK_SHOWN_M) steps.push(<span className="step-walk"><WalkIcon size={13} />{Math.max(1, Math.round(est.walk2))}</span>);

  return (
    <button type="button" className={`trip-card ${selected ? 'selected' : ''}`} onClick={() => onPick(r)}>
      <div className="trip-main">
        {recommended && <div className="tag">Recommended</div>}
        <div className="trip-total">{fmtMin(est.total)}</div>
        <div className="trip-steps">
          {steps.map((s, i) => <Fragment key={i}>{i > 0 && <span className="chev">›</span>}{s}</Fragment>)}
        </div>
        <div className="trip-sub">
          Arrive {clock(est.arrive)} · {r.stops} stops{r.transfers ? ' · 1 change' : ''}
        </div>
        <div className="trip-chips">
          {r.fare && (r.fare.total != null
            ? <span className="fare-chip" title="Estimated adult fare">≈ ₹{r.fare.total}</span>
            : <span className="fare-chip na">Fare: official info not available</span>)}
          {r.co2?.car >= 0.01 && <span className="co2-chip">🌱 Saves {fmtKg(r.co2.car)} CO₂ vs car</span>}
        </div>
      </div>
      <div className="trip-next">
        <Minutes min={est.b1} />
        <div className={`leave ${est.hurry ? 'hurry' : ''}`}>
          {!est.bus1 ? (est.missed1
            ? <>Next bus too soon to catch <InfoTip text="A bus is coming, but it reaches the stop before you can walk there. No next bus is live yet." /></>
            : 'Next bus not tracked yet')
            : est.hurry ? 'Hurry!' : est.leaveIn < 1 ? 'Leave now' : `Leave in ${Math.round(est.leaveIn)} min`}
        </div>
      </div>
    </button>
  );
}

export default function TripResults({ trips, routes, selectedKey, selectedTrip, onPick }) {
  const { candidates, ranked, direct, changes, recommended } = trips;
  if (!ranked) return <div className="empty">Finding routes…</div>;
  if (!ranked.length) {
    return (
      <div className="empty">
        {candidates.length
          ? `No bus is on the way right now on the ${candidates.length} route option${candidates.length === 1 ? '' : 's'} between these places. This updates as buses start running.`
          : 'No bus route with at most one change found between these places.'}
      </div>
    );
  }
  const recKey = recommended ? legKey(recommended.legs) : null;
  const card = r => {
    const k = legKey(r.legs);
    // The selected trip is shown with real walking routes once they've loaded.
    if (k === selectedKey && selectedTrip) r = selectedTrip;
    return <TripCard key={k} r={r} routes={routes} recommended={k === recKey} selected={k === selectedKey} onPick={onPick} />;
  };
  return (
    <div className="trip-results">
      <h3 className="section-title">Direct</h3>
      {direct.length ? direct.map(card) : <div className="empty small">No direct bus on the way right now.</div>}
      <h3 className="section-title">With one change</h3>
      {changes.length ? changes.map(card) : <div className="empty small">No one-change trip with buses on the way right now.</div>}
    </div>
  );
}
