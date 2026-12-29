import { useEffect, useMemo, useRef } from 'react';
import { nearestStopPos, headsign, fmtDist } from './planner.js';
import { routeColor } from './colors.js';
import { RouteBadge, BusIcon } from './ui.jsx';

// Line view: every stop of a route with live buses shown at the stop nearest their estimated position.
export default function RouteDetail({ routeId, focusPos, yourStop, arriving, index, routes, vehicles, estimated }) {
  const r = routes[routeId];
  const n = r?.n ?? routeId;
  const list = index?.routes[routeId] ?? [];
  const busesAt = useMemo(() => {
    const m = new Map();
    if (!index) return m;
    for (const v of vehicles) {
      if (v.routeId !== routeId) continue;
      const [lat, lon] = estimated.get(v.id) ?? [v.lat, v.lon];
      const pos = nearestStopPos(index, routeId, { lat, lon });
      if (pos < 0) continue;
      if (!m.has(pos)) m.set(pos, []);
      m.get(pos).push(v);
    }
    return m;
  }, [index, vehicles, estimated, routeId]);
  const live = [...busesAt.values()].reduce((a, b) => a + b.length, 0);

  const focusRef = useRef(null);
  useEffect(() => { focusRef.current?.scrollIntoView({ block: 'center' }); }, [routeId, focusPos, index]);

  return (
    <div className="detail">
      <div className="detail-head">
        <RouteBadge n={n} size="lg" />
        <div>
          <div className="detail-title small">towards {headsign(r?.name)}</div>
          <div className="muted">{list.length} stops · {live} bus{live === 1 ? '' : 'es'} live</div>
        </div>
      </div>
      {!index ? <div className="empty">Loading…</div> : (
        <ol className="line-stops" style={{ '--c': routeColor(n) }}>
          {list.map((s, pos) => (
            <li key={pos} ref={pos === focusPos ? focusRef : null}
                className={`${pos === focusPos ? 'focus' : ''} ${pos === 0 ? 'first' : ''} ${pos === list.length - 1 ? 'last' : ''}`}>
              <span className="ls-dot" />
              <span className="ls-name">{index.stops[s][0]}</span>
              {yourStop?.pos === pos && (
                <span className="ls-you">Your stop · {fmtDist(yourStop.walkM)} walk</span>
              )}
              {busesAt.get(pos)?.map(v => (
                <span key={v.id} className={`ls-bus${arriving?.has(v.id) ? ' arriving' : ''}`} style={{ background: routeColor(n), '--bc': routeColor(n) }}>
                  <BusIcon size={11} /> {v.plate || v.label || v.id}
                  {arriving?.has(v.id) && <> · {arriving.get(v.id) < 1 ? 'now' : `${Math.round(arriving.get(v.id))} min`}</>}
                </span>
              ))}
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}
