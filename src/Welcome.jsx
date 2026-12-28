import { useEffect, useRef, useState } from 'react';
import { BusIcon, LiveIcon } from './ui.jsx';
import { COPYRIGHT } from './copyright.js';
import { statsOff, setStatsOff } from './track.js';

// Privacy note with an off switch for the anonymous search stats (src/track.js).
function StatsNote() {
  const [off, setOff] = useState(statsOff);
  const toggle = () => { setStatsOff(!off); setOff(!off); };
  return (
    <>
      <h3>Privacy</h3>
      <p className="welcome-small">
        To improve the app, trip searches are counted anonymously: a random ID made on this phone, the bus stops
        and times of the trip. No name, phone number, address or exact location is collected.{' '}
        <button type="button" className="link-btn" onClick={toggle}>{off ? 'Turn usage stats back on' : 'Turn off usage stats'}</button>
        {off && <span> · Off on this device.</span>}
      </p>
    </>
  );
}

// First-visit welcome and disclaimer. Seen-state lives in this browser's localStorage, so it shows once
// per browser; the "About" button in the header reopens it. Bump the key to show a changed text again.
const SEEN_KEY = 'pmpml-welcome-v1';
// Optional link for the feedback line (a form, an issue tracker, an email link): set VITE_FEEDBACK_URL.
const FEEDBACK_URL = import.meta.env.VITE_FEEDBACK_URL;
const SEARCH_BY = import.meta.env.OLA_MAPS_KEY
  ? 'Ola Maps, with OpenStreetMap search (Photon / Nominatim) as a backup'
  : 'OpenStreetMap search (Photon / Nominatim)';

export const welcomeSeen = () => { try { return localStorage.getItem(SEEN_KEY) === '1'; } catch { return false; } };
const markSeen = () => { try { localStorage.setItem(SEEN_KEY, '1'); } catch { /* private mode: shows again next time */ } };

export default function Welcome({ onClose, onFeedback, guideOpen = false }) {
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
          <h2 id="welcome-title">Welcome to Pune Transit</h2>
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
              adjusted for live traffic, measured from how fast buses are moving right now, but sudden jams
              still catch them out, and some buses may not appear at all. Give yourself a few extra minutes.
            </p>
          </div>

          <p className="welcome-small">
            If you share your location, it's used to find stops near you and walking routes. What you type
            in search and the points of a walking route are sent to the services above.
            The app also counts visits anonymously (Vercel Web Analytics, no cookies).
          </p>

          <details className="guide" open={guideOpen}>
            <summary>How to read the app</summary>

            <h4>Trip results</h4>
            <dl>
              <dt><span className="g-big">24 min</span></dt>
              <dd>Door to door: walk to the stop, wait, ride (and change), walk to your destination. Below it: when you'd arrive, stops ridden, and whether there's a change.</dd>
              <dt><span className="g-live"><LiveIcon /> 6 min</span></dt>
              <dd>When the next bus you can catch reaches your boarding stop, from its live position.</dd>
              <dt>Leave in 3 min</dt>
              <dd>You have this much time before you need to start walking to the stop.</dd>
              <dt>Leave now</dt>
              <dd>Start walking now to make that bus.</dd>
              <dt><span className="g-hurry">Hurry!</span></dt>
              <dd>The bus is due at about the time you'd reach the stop. Walk fast, or plan for the next one.</dd>
              <dt>Next bus too soon to catch</dt>
              <dd>A bus is coming, but it reaches the stop before you can walk there. The time assumes about a 10 minute wait for the one after it. Shown only when no option has a bus you can catch.</dd>
              <dt>Next bus not tracked yet</dt>
              <dd>No live bus could be matched for this trip yet. The time assumes about a 10 minute wait.</dd>
              <dt><span className="g-tag">Recommended</span></dt>
              <dd>The direct bus, unless its stop is a long walk (over 600 m) and a trip with one change starts at least 300 m closer.</dd>
            </dl>
            <p className="welcome-small">Trips are sorted by arrival time, and only trips with a live bus on the way are shown. They update as new bus positions arrive (about every 30–40 seconds). "+4 min traffic" on a ride means buses on that road are currently slower than the timetable.</p>

            <h4>Trip steps</h4>
            <dl>
              <dt>4 stops away · ~7 min</dt>
              <dd>Where the live bus is: how many stops before yours, and roughly when it gets there. "Approaching your stop" and "at your stop" mean it's almost there.</dd>
              <dt>4 stops away · not moving for 6 min</dt>
              <dd>The bus keeps sending its position but hasn't moved for a while: it may be parked, on a break or stuck. The app picks a moving bus for you when there is one.</dd>
              <dt>+4 min traffic</dt>
              <dd>Buses on that road are currently slower than the timetable, so the ride takes longer. Measured live from how fast buses are moving.</dd>
              <dt>Walk 6 min (estimate)</dt>
              <dd>A straight-line guess. It's replaced by the real walking route when that loads.</dd>
            </dl>

            <h4>Near you</h4>
            <dl>
              <dt><span className="g-live"><LiveIcon /> Now</span> then 8 min</dt>
              <dd>Lines with a bus heading to a stop within about 500 m of you. "Now" means arriving within a minute; "then" is the bus after it.</dd>
            </dl>

            <h4>Search</h4>
            <dl>
              <dt>Closest match</dt>
              <dd>The exact address wasn't found, so this is the nearest known place or area. Close enough to pick the right bus stop.</dd>
              <dt>Bus stop · 12 routes</dt>
              <dd>A PMPML stop and how many routes serve it.</dd>
            </dl>

            <h4>On the map</h4>
            <dl>
              <dt>Large coloured bus</dt>
              <dd>The bus to catch for the trip you picked, labelled with route and number plate.</dd>
              <dt>Grey buses and dots</dt>
              <dd>Other buses heading to your starting point, or to your nearest stop before you've searched. They become dots when there are many.</dd>
              <dt>Green stop signs</dt>
              <dd>Your nearest stop, or the stops at your starting point. Signs along a route mark its key stops; small dots are the other stops.</dd>
              <dt>Green ring and red flag</dt>
              <dd>Your start and destination.</dd>
              <dt>Board, Change, Get off tags</dt>
              <dd>The stops where you get on the bus, switch buses, and get off.</dd>
            </dl>
            <p className="welcome-small">The line under the title shows how many buses are live, or heading to your stop, and how fresh the data is.</p>
          </details>

          <StatsNote />

          <h3>Feedback welcome</h3>
          <p>
            I'm open to feedback: ideas, bugs, a wrong route or a missing stop.
            {!onFeedback && FEEDBACK_URL && <> <a href={FEEDBACK_URL} target="_blank" rel="noreferrer">Send feedback</a>.</>}
          </p>
          {onFeedback && (
            <button type="button" className="fb-open" onClick={() => { markSeen(); onFeedback(); }}>Send feedback</button>
          )}
        </div>
        <button ref={btn} type="button" className="welcome-ok" onClick={close}>Got it</button>
        <p className="welcome-copy">{COPYRIGHT} Unofficial; not affiliated with PMPML.</p>
      </div>
    </div>
  );
}
