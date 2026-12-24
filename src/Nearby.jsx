import { useMemo } from 'react';
import { nearbyLines, headsign, fmtDist } from './planner.js';
import { RouteBadge, Minutes } from './ui.jsx';

export default function Nearby({ index, routes, vehicles, center, onPick }) {
  const rows = useMemo(() => (index ? nearbyLines(index, vehicles, center) : null), [index, vehicles, center]);
  return (
    <section className="nearby">
      <h3 className="section-title">Near you</h3>
      {!rows ? <div className="empty">Loading lines…</div>
        : !rows.length ? <div className="empty">No buses heading to stops within 500 m of you right now.</div>
        : rows.map(row => {
          const r = routes[row.routeId];
          const n = r?.n ?? row.routeId;
          return (
            <button type="button" key={row.routeId} className="line-row" onClick={() => onPick(row)}>
              <RouteBadge n={n} size="lg" />
              <div className="line-info">
                <div className="line-dest">{headsign(r?.name) || 'Route ' + n}</div>
                <div className="line-stop">{row.stopName} · {fmtDist(row.walkM)}</div>
              </div>
              <div className="line-times">
                <Minutes min={row.buses[0].etaMin} />
                {row.buses[1] && <div className="then">then {Math.max(1, Math.round(row.buses[1].etaMin))} min</div>}
              </div>
            </button>
          );
        })}
    </section>
  );
}
