import { useEffect, useMemo, useRef, useState } from 'react';
import { searchPlaces, placeFromGroup, placeFromPoint } from './planner.js';
import { geocode } from './geocode.js';

// Text box that finds addresses (geocoded) and, below them, matching PMPML stop names.
function PlaceInput({ index, placeholder, value, onChange, userLoc, autoFocus }) {
  const [text, setText] = useState(value?.label ?? '');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [addresses, setAddresses] = useState([]);
  const [searching, setSearching] = useState(false);
  const [geoError, setGeoError] = useState(null);
  const [locating, setLocating] = useState(false);

  // Mirror the chosen place into the box, except when the change came from the user typing.
  const typing = useRef(false);
  useEffect(() => {
    if (!typing.current) setText(value?.label ?? '');
    typing.current = false;
  }, [value]);

  // Debounced address search while the user types.
  useEffect(() => {
    const q = text.trim();
    if (!open || !index || q.length < 3 || value) { setAddresses([]); setSearching(false); return; }
    const ctrl = new AbortController();
    setSearching(true);
    const t = setTimeout(() => {
      geocode(q, index.bbox, ctrl.signal)
        .then(r => { setAddresses(r); setGeoError(null); setSearching(false); })
        .catch(e => { if (e.name !== 'AbortError') { setGeoError(e.message); setSearching(false); } });
    }, 350);
    return () => { clearTimeout(t); ctrl.abort(); };
  }, [text, open, index, value]);

  const stops = useMemo(() => (index && open && !value ? searchPlaces(index, text, 3) : []), [index, text, open, value]);
  const options = [
    ...addresses.map(a => ({ kind: 'address', key: `a${a.point}`, title: a.label, detail: a.approx ? ['Closest match', a.detail].filter(Boolean).join(' · ') : a.detail,
                             pick: () => placeFromPoint(index, a.point, a.label) })),
    ...stops.map(g => ({ kind: 'stop', key: `s${g.key}`, title: g.name,
                         detail: `Bus stop · ${g.routeCount} route${g.routeCount === 1 ? '' : 's'}`,
                         pick: () => placeFromGroup(index, g) })),
  ];

  const choose = o => { onChange(o.pick()); setOpen(false); };

  const useMyLocation = () => {
    if (userLoc) { onChange(placeFromPoint(index, userLoc, 'My location')); setOpen(false); return; }
    if (!navigator.geolocation) return alert('Location is not available in this browser.');
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      p => { setLocating(false); setOpen(false); onChange(placeFromPoint(index, [p.coords.latitude, p.coords.longitude], 'My location')); },
      e => { setLocating(false); alert('Could not get your location: ' + e.message); },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };

  const showList = open && !value;
  return (
    <div className="place-input">
      <input
        value={text}
        placeholder={index ? placeholder : 'Loading stops…'}
        disabled={!index}
        autoFocus={autoFocus}
        onChange={e => {
          setText(e.target.value); setOpen(true); setActive(0);
          if (value) { typing.current = true; onChange(null); }
        }}
        onFocus={e => { setOpen(true); e.target.select(); }}
        onBlur={() => setOpen(false)}
        onKeyDown={e => {
          if (!options.length) return;
          if (e.key === 'ArrowDown') { e.preventDefault(); setActive(a => Math.min(a + 1, options.length - 1)); }
          else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(a => Math.max(a - 1, 0)); }
          else if (e.key === 'Enter') { e.preventDefault(); choose(options[Math.min(active, options.length - 1)]); }
          else if (e.key === 'Escape') setOpen(false);
        }}
      />
      {showList && (
        <ul className="suggestions">
          <li className="option location" onMouseDown={e => { e.preventDefault(); useMyLocation(); }}>
            <span className="opt-icon">◎</span>
            <div><div className="opt-title">{locating ? 'Finding you…' : 'My location'}</div></div>
          </li>
          {options.map((o, i) => (
            <li key={o.key} className={`option ${i === active ? 'active' : ''}`}
                onMouseDown={e => { e.preventDefault(); choose(o); }}>
              <span className="opt-icon">{o.kind === 'stop' ? '🚏' : '📍'}</span>
              <div>
                <div className="opt-title">{o.title}</div>
                {o.detail && <div className="opt-detail">{o.detail}</div>}
              </div>
            </li>
          ))}
          {text.trim().length >= 3 && searching && <li className="option muted">Searching addresses…</li>}
          {text.trim().length >= 3 && !searching && geoError && <li className="option err">{geoError}</li>}
          {text.trim().length >= 3 && !searching && !geoError && !options.length && <li className="option muted">No matches</li>}
        </ul>
      )}
    </div>
  );
}

export default function SearchCard({ index, from, to, setFrom, setTo, userLoc }) {
  return (
    <div className="search-card">
      <div className="search-rail" aria-hidden="true">
        <span className="rail-dot from" /><span className="rail-line" /><span className="rail-dot to" />
      </div>
      <div className="search-fields">
        <PlaceInput index={index} placeholder="Starting point" value={from} onChange={setFrom} userLoc={userLoc} />
        <PlaceInput index={index} placeholder="Where to?" value={to} onChange={setTo} userLoc={userLoc} />
      </div>
      <div className="search-actions">
        <button type="button" className="round-btn" title="Swap" onClick={() => { setFrom(to); setTo(from); }}>⇅</button>
        {(from || to) && (
          <button type="button" className="round-btn" title="Clear" onClick={() => { setFrom(null); setTo(null); }}>✕</button>
        )}
      </div>
    </div>
  );
}
