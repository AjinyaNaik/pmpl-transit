import { useEffect, useRef } from 'react';
import { BusIcon } from './ui.jsx';

// First-visit welcome and disclaimer. Seen-state lives in this browser's localStorage, so it shows once
// per browser; the "About" button in the header reopens it. Bump the key to show a changed text again.
const SEEN_KEY = 'pmpml-welcome-v1';
// Optional link for the feedback line (a form, an issue tracker, an email link): set VITE_FEEDBACK_URL.
const FEEDBACK_URL = import.meta.env.VITE_FEEDBACK_URL;
const SEARCH_BY = import.meta.env.VITE_OLA_MAPS_KEY
  ? 'Ola Maps, with OpenStreetMap search (Photon / Nominatim) as a backup'
  : 'OpenStreetMap search (Photon / Nominatim)';

export const welcomeSeen = () => { try { return localStorage.getItem(SEEN_KEY) === '1'; } catch { return false; } };
const markSeen = () => { try { localStorage.setItem(SEEN_KEY, '1'); } catch { /* private mode: shows again next time */ } };

export default function Welcome({ onClose }) {
  const btn = useRef(null);
  const close = () => { markSeen(); onClose(); };
  useEffect(() => {
    btn.current?.focus();
    const onKey = e => { if (e.key === 'Escape') close(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div className="welcome-backdrop" onClick={e => { if (e.target === e.currentTarget) close(); }}>
      <div className="welcome" role="dialog" aria-modal="true" aria-labelledby="welcome-title">
        <div className="welcome-head">
          <span className="brand-mark"><BusIcon size={18} /></span>
          <h2 id="welcome-title">Welcome to PMPML Transit</h2>
        </div>
        <div className="welcome-body">
          <p>
            A live map and trip planner for Pune's PMPML buses. See where buses are right now, find the
            buses near you, and plan a trip from any address, including trips with one change.
            This is an unofficial personal project and isn't affiliated with PMPML.
          </p>

          <h3>How it works</h3>
          <ul>
            <li><b>Live bus positions:</b> PMPML's real-time GTFS feed, via BLRTransit, refreshed every 15 seconds.</li>
            <li><b>Routes, stops and run times:</b> the open PMPML GTFS dataset (croyla/pmpml-gtfs).</li>
            <li><b>Address search:</b> {SEARCH_BY}.</li>
            <li><b>Map and walking routes:</b> OpenFreeMap and OpenStreetMap data, with walking directions from FOSSGIS OSRM.</li>
          </ul>

          <div className="welcome-warn">
            <h3>Bus times are estimates</h3>
            <p>
              Arrival times won't be exact. Bus positions reach the app with a delay, some buses send
              patchy or no GPS data, and PMPML's tracking infrastructure has its own limitations. Times are
              worked out from timetable run times, so traffic isn't included, and some buses may not
              appear at all. Give yourself a few extra minutes.
            </p>
          </div>

          <p className="welcome-small">
            If you share your location, it's used to find stops near you and walking routes. What you type
            in search and the points of a walking route are sent to the services above.
          </p>

          <h3>Feedback welcome</h3>
          <p>
            I'm open to feedback: ideas, bugs, a wrong route or a missing stop.
            {FEEDBACK_URL && <> <a href={FEEDBACK_URL} target="_blank" rel="noreferrer">Send feedback</a>.</>}
          </p>
        </div>
        <button ref={btn} type="button" className="welcome-ok" onClick={close}>Got it</button>
      </div>
    </div>
  );
}
