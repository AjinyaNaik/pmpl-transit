import { useEffect, useMemo, useRef, useState } from 'react';
import { useFeed, useRoutes, useNetwork, useRouteDetails } from './data.js';
import { buildIndex, learnTraffic, legKey, dist, placeNearestStop, placeFromPoint, nearestStopPos, busesToPlace, approachingBuses, estimateTrip } from './planner.js';
import { estimatePositions } from './estimate.js';
import { useWalks } from './walking.js';
import { useTrips } from './useTrips.js';
import { layoutLegs } from './layout.js';
import MapView from './MapView.jsx';
import SearchCard from './Search.jsx';
import TripResults from './TripResults.jsx';
import TripDetail from './TripDetail.jsx';
import RouteDetail from './RouteDetail.jsx';
import Nearby from './Nearby.jsx';
import { BusIcon, BackButton } from './ui.jsx';
import Welcome, { welcomeSeen } from './Welcome.jsx';
import Feedback from './Feedback.jsx';
import InstallBanner from './Install.jsx';
import InAppBanner, { inAppBrowser } from './InAppBanner.jsx';
import { feedbackEnabled } from './feedbackForm.js';
import { COPYRIGHT } from './copyright.js';
import { searchEvent, trackSearch } from './track.js';
import PrivacyNotice, { privacySeen } from './Privacy.jsx';

const NO_LEGS = [];
const NO_IDS = [];
const MAX_ROADS = 40; // load road paths for estimated positions only when this few routes are on the map
const MOVE_THRESHOLD_M = 25; // ignore GPS jitter smaller than this

const PHONE_QUERY = '(max-width: 700px)'; // keep in sync with the phone @media block in index.css

function useIsPhone() {
  const [phone, setPhone] = useState(() => window.matchMedia(PHONE_QUERY).matches);
  useEffect(() => {
    const mq = window.matchMedia(PHONE_QUERY);
    const on = () => setPhone(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return phone;
}

const ago = s => {
  const d = Math.max(0, Math.round(Date.now() / 1000 - s));
  return d < 60 ? d + 's ago' : Math.round(d / 60) + ' min ago';
};

// Phone top bar; publishes its height as --topbar-h so map controls and framing sit below it.
// Always-scrolling notice about timing accuracy. The text is repeated so the loop has no gap.
const TIMING_NOTE = 'Bus timings may be off by up to 5 minutes due to limitations in PMPML\u2019s tracking infrastructure.';
function Ticker({ className = '' }) {
  return (
    <div className={`ticker ${className}`} role="note" aria-label={TIMING_NOTE}>
      <div className="ticker-track" aria-hidden="true">
        {[0, 1].map(i => <span key={i} className="ticker-item">⚠ {TIMING_NOTE}</span>)}
      </div>
    </div>
  );
}

function Topbar({ children }) {
  const ref = useRef(null);
  useEffect(() => {
    const root = document.documentElement.style;
    const ro = new ResizeObserver(([e]) => root.setProperty('--topbar-h', `${Math.round(e.target.offsetHeight)}px`));
    ro.observe(ref.current);
    return () => { ro.disconnect(); root.setProperty('--topbar-h', '0px'); };
  }, []);
  return <div id="topbar" ref={ref}>{children}</div>;
}

export default function App() {
  const { vehicles, timestamp, error, loaded } = useFeed();
  const routes = useRoutes();
  const network = useNetwork();
  const index = useMemo(() => (network ? buildIndex(network) : null), [network]);
  // Learn live traffic from each new feed before anything below estimates arrival times. Runs once per
  // feed (a repeat call with the same feed changes nothing), so it's safe inside useMemo.
  const liveVehicles = useMemo(() => {
    if (index) learnTraffic(index, vehicles, timestamp);
    return vehicles;
  }, [index, vehicles, timestamp]);

  const [from, setFrom] = useState(null);
  const [to, setTo] = useState(null);
  const trips = useTrips(index, liveVehicles, from, to);

  // Anonymous stats: one event per search, once its first results are in (see src/track.js).
  const trackedSearch = useRef(null);
  useEffect(() => {
    if (!trips.ranked || !from || !to || trackedSearch.current === trips.candidates) return;
    trackedSearch.current = trips.candidates;
    trackSearch(searchEvent(index, routes, from, to, trips.recommended));
  }, [trips.ranked]); // eslint-disable-line react-hooks/exhaustive-deps

  // What the map highlights: a planned trip { kind: 'trip', legs } or a line { kind: 'route', routeId, pos }.
  const [sel, setSel] = useState(null);
  const [pinned, setPinned] = useState(false); // the user chose `sel` themselves; don't auto-follow
  const [detailOpen, setDetailOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [userLoc, setUserLoc] = useState(null);
  const [geoFailed, setGeoFailed] = useState(false); // denied, unavailable, or nothing within 8 s
  // 'welcome' on a first visit; 'guide' when reopened from the header (opens the status guide)
  const [showWelcome, setShowWelcome] = useState(() => (welcomeSeen() ? null : 'welcome'));
  const [feedbackOpen, setFeedbackOpen] = useState(false);
  const [showPrivacy, setShowPrivacy] = useState(() => !privacySeen());
  // Phones: the bottom sheet starts collapsed (header + search) and expands when there is something
  // to read. Desktop ignores this (CSS only applies it on narrow screens).
  const isPhone = useIsPhone();

  // Use the browser's location if the user allows it; otherwise "Nearby" stays hidden.
  useEffect(() => {
    if (!navigator.geolocation) { setGeoFailed(true); return; }
    let got = false;
    const id = navigator.geolocation.watchPosition(
      p => {
        got = true;
        setGeoFailed(false);
        const ll = [p.coords.latitude, p.coords.longitude];
        setUserLoc(prev => (prev && dist(prev, ll) < MOVE_THRESHOLD_M ? prev : ll));
      },
      () => setGeoFailed(true), // denied or unavailable: keep it blank
      { enableHighAccuracy: true, maximumAge: 30000, timeout: 20000 },
    );
    const slow = setTimeout(() => { if (!got) setGeoFailed(true); }, 8000);
    return () => { navigator.geolocation.clearWatch(id); clearTimeout(slow); };
  }, []);

  // A new search starts by following the recommended trip.
  useEffect(() => { setPinned(false); setDetailOpen(false); }, [trips.candidates]);
  const recKey = trips.recommended ? legKey(trips.recommended.legs) : null;
  useEffect(() => {
    if (!trips.candidates) { setSel(s => (s?.kind === 'trip' ? null : s)); return; }
    if (!pinned) setSel(trips.recommended ? { kind: 'trip', legs: trips.recommended.legs } : null);
  }, [recKey, pinned, trips.candidates]); // eslint-disable-line react-hooks/exhaustive-deps

  const selKey = sel?.kind === 'trip' ? legKey(sel.legs) : null;
  const currentTrip = selKey ? trips.ranked?.find(r => legKey(r.legs) === selKey) : null;
  // Real street walking routes for the shown trip (start -> boarding stop, last stop -> destination).
  // Once loaded they replace the straight-line estimates in the trip's walk distances, times and total.
  const stopPt = (rid, pos) => { const s = index.stops[index.routes[rid][pos]]; return [s[1], s[2]]; };
  const tFirst = currentTrip?.legs[0], tLast = currentTrip?.legs[currentTrip.legs.length - 1];
  const walks = useWalks(
    currentTrip && from?.point, currentTrip && stopPt(tFirst.routeId, tFirst.from),
    currentTrip && stopPt(tLast.routeId, tLast.to), currentTrip && to?.point,
  );
  const shownTrip = useMemo(() => {
    if (!currentTrip || (!walks.first && !walks.last)) return currentTrip;
    const r = {
      ...currentTrip,
      ...(walks.first && { walkFrom: walks.first.distance, walk1Min: walks.first.durationMin, walkFromReal: true }),
      ...(walks.last && { walkTo: walks.last.distance, walk2Min: walks.last.durationMin, walkToReal: true }),
    };
    return { ...r, est: estimateTrip(index, vehicles, r) };
  }, [currentTrip, walks, index, vehicles]);

  // A picked trip whose bus has gone drops off the list: go back to the recommendation.
  useEffect(() => {
    if (pinned && sel?.kind === 'trip' && trips.ranked && !currentTrip) { setPinned(false); setDetailOpen(false); }
  }, [trips.ranked, pinned, currentTrip, sel]);

  const legs = sel?.kind === 'trip' ? sel.legs : sel?.kind === 'route' ? [{ routeId: sel.routeId }] : NO_LEGS;
  const key = legKey(legs);
  const legRoutes = useMemo(() => legs.map(l => l.routeId), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  const details = useRouteDetails(legRoutes);
  const drawn = useMemo(() => layoutLegs(legs, details, routes), [key, details, routes]); // eslint-disable-line react-hooks/exhaustive-deps
  const tripEnds = sel?.kind === 'trip' ? { from, to } : null;
  // Memoised so the map only re-fits when what is shown changes, not on every feed refresh.
  // With only a starting point entered, frame its stops.
  const bounds = useMemo(() => {
    if (drawn.length) return [...drawn.flatMap(d => d.seg), ...(tripEnds ? [from?.point, to?.point].filter(Boolean) : [])];
    if (from && !from.auto && index && !sel) return [...from.stops.map(s => [index.stops[s][1], index.stops[s][2]]), ...(from.point ? [from.point] : [])];
    return [];
  }, [drawn, sel, from, index]); // eslint-disable-line react-hooks/exhaustive-deps

  // The bus you'd catch on each leg of the shown trip, labelled on the map.
  const nextBuses = shownTrip
    ? [shownTrip.est.bus1 && { ...shownTrip.est.bus1, li: 0 }, shownTrip.est.bus2 && { ...shownTrip.est.bus2, li: 1 }].filter(Boolean)
    : [];

  // The stop(s) whose arriving buses the map shows: the starting point once entered, otherwise the
  // rider's nearest stop (if location is allowed).
  const nearestStop = useMemo(() => (index && userLoc ? placeNearestStop(index, userLoc) : null), [index, userLoc]);

  // With location shared, the start defaults to "My location" (and follows the rider) until they type,
  // clear or swap it themselves. The auto start doesn't change what the home map shows: buses heading
  // to the nearest stop.
  const autoFrom = useRef(true);
  const setFromByUser = p => { autoFrom.current = false; setFrom(p); };
  useEffect(() => {
    if (index && userLoc && autoFrom.current) setFrom({ ...placeFromPoint(index, userLoc, 'My location'), auto: true });
  }, [index, userLoc]);

  const typedFrom = from && !from.auto ? from : null;
  const focusPlace = typedFrom ?? nearestStop ?? from;
  const focusLabel = typedFrom ? typedFrom.label : nearestStop ? `${nearestStop.label} (your nearest stop)` : from?.label ?? null;

  // Which buses go on the map. A search shows every match; an open route shows all its buses; otherwise
  // only buses heading to the focus stop(s), plus those heading to the shown trip's boarding/change stops.
  // With neither a location nor a starting point there is nothing to filter by, so every bus is shown.
  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q) {
      return vehicles.filter(v => {
        const r = routes[v.routeId];
        return `${v.routeId} ${r ? r.n + ' ' + r.name : ''} ${v.label} ${v.plate} ${v.vid} ${v.id}`.toLowerCase().includes(q);
      });
    }
    if (sel?.kind === 'route') return vehicles.filter(v => v.routeId === sel.routeId);
    if (!index || (!focusPlace && sel?.kind !== 'trip')) return vehicles;
    const ids = new Set(focusPlace ? busesToPlace(index, vehicles, focusPlace).keys() : []);
    if (sel?.kind === 'trip') sel.legs.forEach(l => approachingBuses(index, vehicles, l).forEach(b => ids.add(b.v.id)));
    return vehicles.filter(v => ids.has(v.id));
  }, [vehicles, routes, query, sel, index, focusPlace]);
  // Where each bus probably is now, given the age of its GPS fix (see src/estimate.js). Display only: ETAs
  // use the real fix. Buses follow the road when their route's path is loaded; with too many routes on
  // the map to load them all, they follow straight lines between stops.
  const roadRoutes = useMemo(() => {
    const ids = [...new Set(shown.map(v => v.routeId))].filter(id => routes[id]).sort();
    return ids.length <= MAX_ROADS ? ids : NO_IDS;
  }, [shown, routes]);
  const roads = useRouteDetails(roadRoutes);
  const estimated = useMemo(
    () => (index ? estimatePositions(index, liveVehicles, { ...roads, ...details }) : new Map()),
    [index, liveVehicles, roads, details],
  );
  // Exploring a route: the rider's stop on it (the one picked in "Near you", else the route's stop
  // nearest to them, within 1 km), labelled on the map and in the stop list.
  const yourStop = useMemo(() => {
    if (sel?.kind !== 'route' || !index || !userLoc) return null;
    const list = index.routes[sel.routeId] || [];
    const pos = sel.pos ?? nearestStopPos(index, sel.routeId, { lat: userLoc[0], lon: userLoc[1] });
    if (pos == null || pos < 0 || !list[pos]) return null;
    const [name, lat, lon] = index.stops[list[pos]];
    return { pos, name, point: [lat, lon], walkM: dist(userLoc, [lat, lon]) };
  }, [sel, index, userLoc]);

  // Buses still heading to the rider's stop (id -> minutes away). These pulse; buses that have already
  // passed it are drawn as usual. Exploring a route: the rider's stop on it. A trip: each leg's boarding
  // stop (the start, and the change stop for a trip with a change).
  const arriving = useMemo(() => {
    if (!index) return null;
    const legsTo = sel?.kind === 'trip' ? sel.legs
      : yourStop ? [{ routeId: sel.routeId, from: yourStop.pos }] : [];
    if (!legsTo.length) return null;
    const m = new Map();
    for (const leg of legsTo) {
      approachingBuses(index, vehicles, leg).forEach(b => { if (!m.has(b.v.id)) m.set(b.v.id, b.etaMin); });
    }
    return m;
  }, [yourStop, index, vehicles, sel]);

  const filtering = !query.trim() && sel?.kind !== 'route' && !!focusPlace;
  const focusStops = filtering && sel?.kind !== 'trip' && index
    ? focusPlace.stops.map(s => index.stops[s]) // [name, lat, lon]
    : [];

  const showRoute = (routeId, pos) => { setPinned(true); setDetailOpen(false); setSel({ kind: 'route', routeId, pos }); };
  // Expand the sheet when trip results arrive.
  const closeRoute = () => { setSel(null); setPinned(false); };

  const newest = timestamp || Math.max(0, ...vehicles.map(v => v.ts));
  const estNote = shown.some(v => estimated.has(v.id)) ? ' · positions estimated' : '';
  const status = error === 'offline' ? <span className="err">You’re offline. Live buses will return when you reconnect.</span>
    : error ? <span className="err">Live feed unavailable: {error}</span>
    : !loaded ? 'Connecting to live feed…'
    : filtering
      ? <><span className="live-dot" /><span>{shown.length} bus{shown.length === 1 ? '' : 'es'} heading to <b>{focusLabel}</b>{newest ? ` · ${ago(newest)}` : ''}{estNote}</span></>
      : <><span className="live-dot" />{vehicles.length.toLocaleString()} buses live{newest ? ` · ${ago(newest)}` : ''}{estNote}</>;

  let body;
  const searchCard = <SearchCard index={index} from={from} to={to} setFrom={setFromByUser} setTo={setTo} userLoc={userLoc} />;
  // Phones: start/destination float at the top; the sheet below holds nearby buses, results and details.
  // The top bar hides while a trip's steps or a route are open, to give the map room.
  // Home and trip results show the search fields (with the timing ticker under them); a route or a
  // trip's steps don't, so there the ticker sits at the foot of the panel instead.
  const searchShown = sel?.kind !== 'route' && !(detailOpen && shownTrip);
  const showTopbar = isPhone && searchShown;

  if (sel?.kind === 'route') {
    body = <RouteDetail routeId={sel.routeId} focusPos={yourStop?.pos ?? sel.pos} yourStop={yourStop} arriving={arriving} index={index} routes={routes} vehicles={vehicles} estimated={estimated} />;
  } else if (detailOpen && shownTrip) {
    body = <TripDetail trip={shownTrip} from={from} to={to} index={index} routes={routes} />;
  } else {
    body = (
      <>
        {!isPhone && <>{searchCard}<Ticker className="ticker-top" /></>}
        {from && to ? (
          <TripResults trips={trips} routes={routes} selectedKey={selKey} selectedTrip={shownTrip}
            onPick={r => { setPinned(true); setSel({ kind: 'trip', legs: r.legs }); setDetailOpen(true); }} />
        ) : (
          <>
            {userLoc && (
              <Nearby index={index} routes={routes} vehicles={vehicles} center={userLoc}
                onPick={row => showRoute(row.routeId, row.pos)} />
            )}
            <section className="find-bus">
              <h3 className="section-title">Find a bus</h3>
              <input className="text-input" value={query} onChange={e => setQuery(e.target.value)}
                placeholder="Route no., place or number plate" />
              {query && <div className="muted small">{shown.length} of {vehicles.length} buses match</div>}
            </section>
          </>
        )}
      </>
    );
  }

  // What's on screen, attached to feedback (if the user leaves the box ticked). Place names only:
  // "My location" is sent as that label, never as coordinates.
  const feedbackContext = [
    from && `From: ${from.label}`,
    to && `To: ${to.label}`,
    shownTrip && `Trip: ${shownTrip.legs.map(l => routes[l.routeId]?.n ?? l.routeId).join(' > ')}`,
    sel?.kind === 'route' && `Route: ${routes[sel.routeId]?.n ?? sel.routeId}`,
    query.trim() && `Bus search: ${query.trim()}`,
    `${vehicles.length} buses live`,
    `${isPhone ? 'Phone' : 'Desktop'} ${window.innerWidth}x${window.innerHeight}`,
  ].filter(Boolean).join(' · ');

  // Back, from a route or a trip's steps: kept in the header so it never scrolls out of view.
  const onBack = sel?.kind === 'route' ? closeRoute : detailOpen && shownTrip ? () => setDetailOpen(false) : null;

  // Inside Instagram/Facebook/Messenger, explain why location isn't working (only once it has failed).
  const inAppNote = inAppBrowser && geoFailed && !userLoc ? <InAppBanner />
    // Otherwise, on phones, the offer to install the app (after the welcome overlay is closed).
    : !showWelcome ? <InstallBanner /> : null;

  const header = (
    <header className="sheet-head">
      <div className="brand">
        {onBack && <BackButton onClick={onBack} />}<span className="brand-mark"><BusIcon size={16} /></span> Pune Transit
        <button type="button" className="about-btn" onClick={() => setShowWelcome('guide')} aria-label="About this app and how to read it">i</button>
      </div>
      <div className="status">{status}</div>
    </header>
  );

  return (
    <>
      <MapView
        vehicles={shown} estimated={estimated} routes={routes} drawn={drawn} bounds={bounds} highlight={legRoutes}
        nextBuses={nextBuses} tripEnds={tripEnds} walkPaths={{ first: walks.first?.path, last: walks.last?.path }} userLoc={userLoc} yourStop={yourStop} arriving={arriving} nearestStopPoint={nearestStop?.stopPoint} focusStops={focusStops}
        onBusClick={v => showRoute(v.routeId)} onLocate={setUserLoc}
      />
      {feedbackEnabled && (
        <button type="button" className="map-btn feedback-fab" title="Send feedback" onClick={() => setFeedbackOpen(true)} aria-label="Send feedback">
          <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path fill="currentColor" d="M4 3h16a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H9l-5 4v-4H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2Zm0 2v11h2v2l2.5-2H20V5H4Zm3 3h10v2H7V8Zm0 4h7v2H7v-2Z"/></svg>
          <span className="fb-label">Feedback</span>
        </button>
      )}
      {showTopbar && <Topbar>{inAppNote}{header}{searchCard}<Ticker className="ticker-top" /></Topbar>}
      <aside id="sheet">
        {!showTopbar && header}
        {!showTopbar && inAppNote}
        <div className="sheet-body">{body}</div>
        {!searchShown && <Ticker />}
        <footer className="sheet-foot">{COPYRIGHT}</footer>
      </aside>
      {showWelcome && <Welcome guideOpen={showWelcome === 'guide'} onClose={() => setShowWelcome(null)}
        onFeedback={feedbackEnabled ? () => { setShowWelcome(null); setFeedbackOpen(true); } : null} />}
      {showPrivacy && !showWelcome && !feedbackOpen && <PrivacyNotice onClose={() => setShowPrivacy(false)} />}
      {feedbackOpen && <Feedback context={feedbackContext} onClose={() => setFeedbackOpen(false)} />}
    </>
  );
}
