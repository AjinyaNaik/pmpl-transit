import { useEffect, useRef, useState } from 'react';
import { routeColor } from './colors.js';
import { BUS_PATH, WALK_PATH } from './icons.js';

export function RouteBadge({ n, size = 'md' }) {
  return <span className={`route-badge ${size}`} style={{ background: routeColor(n) }}>{n}</span>;
}

export const BusIcon = ({ size = 14 }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true"><path fill="currentColor" d={BUS_PATH} /></svg>
);

export const WalkIcon = ({ size = 14 }) => (
  <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true"><path fill="currentColor" d={WALK_PATH} /></svg>
);

// Pulsing "live data" signal next to real-time numbers.
export const LiveIcon = () => (
  <svg className="live-icon" viewBox="0 0 12 12" width="11" height="11" aria-label="live">
    <path className="arc2" d="M1.5 10.5a9 9 0 0 1 9-9" />
    <path className="arc1" d="M1.5 10.5a5 5 0 0 1 5-5" />
    <circle cx="2" cy="10" r="1.3" />
  </svg>
);

// Big real-time minutes, e.g. "5 min" with the live signal.
export function Minutes({ min, live = true }) {
  return (
    <div className="minutes">
      {live && <LiveIcon />}
      {min < 1 ? <span className="num now">Now</span> : <><span className="num">{Math.round(min)}</span><span className="unit">min</span></>}
    </div>
  );
}

export const BackButton = ({ onClick }) => (
  <button type="button" className="back-btn" onClick={onClick} aria-label="Back">‹</button>
);

// A small ⓘ that opens a short explanation bubble. Works inside a clickable card: tapping it doesn't
// trigger the card. Closes on a second tap, a tap anywhere else, or Escape.
export function InfoTip({ text, label = 'More info' }) {
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  useEffect(() => {
    if (!open) return;
    const away = e => { if (!ref.current?.contains(e.target)) setOpen(false); };
    const esc = e => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('pointerdown', away);
    document.addEventListener('keydown', esc);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', esc); };
  }, [open]);
  const toggle = e => { e.stopPropagation(); e.preventDefault(); setOpen(o => !o); };
  return (
    <span className="infotip" ref={ref}>
      <span role="button" tabIndex={0} aria-label={label} aria-expanded={open} className="infotip-btn"
        onClick={toggle} onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') toggle(e); }}>i</span>
      {open && <span role="tooltip" className="infotip-pop" onClick={e => e.stopPropagation()}>{text}</span>}
    </span>
  );
}
