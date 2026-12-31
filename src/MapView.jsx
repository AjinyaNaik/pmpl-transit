import { Fragment, useEffect, useRef } from 'react';
import { MapContainer, TileLayer, Marker, Popup, Polyline, CircleMarker, Tooltip, ZoomControl, useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import 'maplibre-gl/dist/maplibre-gl.css';
import { setWorkerUrl } from 'maplibre-gl';
// MapLibre finds its worker next to its own module, which breaks once Vite bundles it. Ship MapLibre's
// pre-built, self-contained worker file untouched (`?url` copies it as-is) and point MapLibre at it.
// Don't let Vite re-bundle it (`?worker`): the minified production build breaks it ("e is not defined").
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?url';
import { maplibreGL } from '@maplibre/maplibre-gl-leaflet'; // vector basemap as a Leaflet layer
import { routeColor } from './colors.js';
import { BUS_PATH, LOCATE_PATH, PERSON_PATH, START_PATH, FLAG_PATH, BOARD_PATH, GETOFF_PATH, CHANGE_PATH } from './icons.js';
import { fmtAway, fmtDist, dist } from './planner.js';
import { GEOCODER_CREDIT } from './geocode.js';

const PUNE = [18.5204, 73.8567];

// Basemap: OpenFreeMap vector tiles (OpenStreetMap data; free, no key). "positron" is a light, quiet
// style that lets routes and buses stand out. Falls back to Esri raster tiles if WebGL is unavailable.
const BASEMAP_STYLE = import.meta.env.VITE_MAP_STYLE || 'https://tiles.openfreemap.org/styles/positron';
const DATA_CREDITS = `Bus data: <a href="https://transit.bengawalk.com" target="_blank" rel="noopener">Bengawalk / BLRTransit</a> (<a href="https://opendatacommons.org/licenses/odbl/1-0/" target="_blank" rel="noopener">ODbL 1.0</a>) &amp; croyla/pmpml-gtfs (unofficial) | ${GEOCODER_CREDIT} | Walking: FOSSGIS OSRM`;
const BASEMAP_CREDITS = '<a href="https://openfreemap.org" target="_blank">OpenFreeMap</a> &copy; <a href="https://www.openmaptiles.org/" target="_blank">OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright" target="_blank">OpenStreetMap</a>';
setWorkerUrl(maplibreWorkerUrl);
const hasWebGL = (() => {
  try { const c = document.createElement('canvas'); return !!(c.getContext('webgl2') || c.getContext('webgl')); }
  catch { return false; }
})();

function VectorBasemap() {
  const map = useMap();
  useEffect(() => {
    const layer = maplibreGL({ style: BASEMAP_STYLE, attribution: BASEMAP_CREDITS }).addTo(map);
    map.attributionControl?.addAttribution(DATA_CREDITS); // the GL layer only shows the style's credits
    return () => { map.removeLayer(layer); map.attributionControl?.removeAttribution(DATA_CREDITS); };
  }, [map]);
  return null;
}
const BOARD = '#2e7d32', ALIGHT = '#c62828', CHANGE = '#ef6c00';
// Buses are one neutral colour; only the selected route/trip gets its route colour.
const BUS_NEUTRAL = '#37474f';
const WALK_STYLE = { color: '#455a64', weight: 4, dashArray: '1 9', lineCap: 'round', opacity: 0.9 };

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const busSvg = size => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true"><path fill="currentColor" d="${BUS_PATH}"/></svg>`;
const iconCache = new Map();
const cached = (k, make) => { if (!iconCache.has(k)) iconCache.set(k, make()); return iconCache.get(k); };
// Icons are centred with CSS (translate -50%), so the anchor is the marker position itself.
const html = h => L.divIcon({ className: 'map-icon', html: h, iconSize: [0, 0], iconAnchor: [0, 0] });
const dotIcon = (color, dim) => cached(`d${color}${dim}`, () => html(`<div class="bus-dot${dim ? ' dim' : ''}" style="background:${color}"></div>`));
// A round bus icon centred on the bus, with "route · number plate" in a tag underneath.
// size: 'sm' (other buses while a trip/route is shown), 'md' (any bus when only a few are shown),
// 'lg' (selected route), 'xl' (the bus you'd catch)
const MARKER_GLYPH = { sm: 15, md: 17, lg: 19, xl: 23 };
// eta (minutes, optional): the bus is on its way to the rider's stop; it pulses and shows the time.
const etaText = m => (m < 1 ? 'now' : `${Math.round(m)} min`);
// pulse: animate without a time on the label (the next bus to catch already has its own label).
const busMarkerIcon = (n, plate, color, size, eta = null, pulse = eta != null) => cached(`m${n}|${plate}|${color}|${size}|${eta == null ? '' : etaText(eta)}|${pulse}`, () => html(
  `<div class="bus-marker ${size}${pulse ? ' arriving' : ''}" style="--bc:${color}"><div class="bus-circle" style="background:${color}">${busSvg(MARKER_GLYPH[size])}</div>` +
  `<div class="bus-tag"><b>${esc(n)}</b>${plate ? ` · ${esc(plate)}` : ''}${eta == null ? '' : ` · <span class="bus-eta">${etaText(eta)}</span>`}</div></div>`));
const plateOf = v => v.plate || v.label || v.vid || '';
// Bus-stop sign: square head with a bus glyph on a short pole; the pole's foot is the stop position.
const stopIcon = (color, size = 'md') => cached(`s${color}${size}`, () => html(
  `<div class="stop-sign ${size}" style="--c:${color}"><div class="stop-head">${busSvg(size === 'lg' ? 17 : 14)}</div><div class="stop-pole"></div></div>`));
const STOP_Z = 500; // above route lines, below buses
const FOCUS_STOP = '#10b26c';
const COMPACT_OVER = 300; // above this many buses on the map, plain dots instead of chips
// The rider, always shown as a person with a "You" label.
const personIcon = () => cached('person', () => L.divIcon({
  className: 'you-marker',
  html: `<div class="you"><span class="you-pulse"></span><span class="you-badge"><svg viewBox="0 0 24 24" width="22" height="22"><path fill="currentColor" d="${PERSON_PATH}"/></svg></span><span class="you-label">You</span></div>`,
  iconSize: [44, 60], iconAnchor: [22, 22],
}));

// The rider's stop while exploring a route: a large green stop sign with a "Your stop" tag.
const yourStopIcon = walk => cached(`ys${walk}`, () => L.divIcon({
  className: 'map-icon',
  html: `<div class="your-stop"><div class="stop-sign lg" style="--c:${FOCUS_STOP}"><div class="stop-head">${busSvg(17)}</div><div class="stop-pole"></div></div><span class="your-stop-tag">Your stop · ${walk}</span></div>`,
  iconSize: [0, 0], iconAnchor: [0, 0],
}));

const svg = (d, size) => `<svg viewBox="0 0 24 24" width="${size}" height="${size}" aria-hidden="true"><path fill="currentColor" d="${d}"/></svg>`;
// Trip start: a green "origin" ring centred on the point. Destination: a red pin with a flag, tip on the point.
const startIcon = () => cached('start', () => html(`<div class="trip-start">${svg(START_PATH, 16)}</div>`));
const destIcon = () => cached('dest', () => html(`<div class="pin end"><span>${svg(FLAG_PATH, 15)}</span></div>`));
// Where to board, change and get off on a planned trip: a labelled tag over a dot on the stop.
const TRIP_STOP = { board: [BOARD_PATH, 'Board'], change: [CHANGE_PATH, 'Change'], getoff: [GETOFF_PATH, 'Get off'] };
const tripStopIcon = kind => cached(`ts${kind}`, () => html(
  `<div class="trip-stop ${kind}"><div class="ts-tag">${svg(TRIP_STOP[kind][0], 14)}<span>${TRIP_STOP[kind][1]}</span></div><div class="ts-stem"></div><div class="ts-dot"></div></div>`));

const ago = s => {
  const d = Math.max(0, Math.round(Date.now() / 1000 - s));
  return d < 60 ? d + 's ago' : Math.round(d / 60) + ' min ago';
};

function BusPopup({ v, route, estimated }) {
  return (
    <div className="bus-popup">
      <b>{v.plate || v.label || v.vid || v.id}</b><br />
      {route ? <>Route <b>{route.n}</b>: {route.name}<br /></> : v.routeId && <>Route ID: {v.routeId}<br /></>}
      {v.speed != null && <>Speed: {(v.speed * 3.6).toFixed(0)} km/h<br /></>}
      {estimated && <><b>Estimated position</b><br /></>}
      {v.ts ? <>Last GPS {ago(v.ts)}</> : null}
    </div>
  );
}

function FitTo({ points }) {
  const map = useMap();
  useEffect(() => {
    if (!points?.length) return;
    map.fitBounds(points, fitPadding());
  }, [points, map]);
  return null;
}

// Panel-aware padding so framed things aren't hidden behind the side panel / bottom sheet,
// measured from the panel's actual size (it changes as the phone sheet expands/collapses).
const fitPadding = () => {
  const sheet = document.getElementById('sheet');
  if (window.innerWidth > 700) return { paddingTopLeft: [(sheet?.offsetWidth ?? 480) + 40, 40], paddingBottomRight: [60, 40] };
  const topbar = document.getElementById('topbar');
  return { paddingTopLeft: [24, (topbar ? topbar.offsetTop + topbar.offsetHeight : 0) + 24],
           paddingBottomRight: [24, (sheet?.offsetHeight ?? window.innerHeight * 0.4) + 24] };
};

function MapClicks({ onClick }) {
  useMapEvents({ click: () => onClick?.() });
  return null;
}

// At start-up, zoom in on the rider's nearest stop (framing the rider too) once both are known.
function StartAtNearestStop({ userLoc, stopPoint }) {
  const map = useMap();
  const done = useRef(false);
  useEffect(() => {
    if (done.current || !userLoc || !stopPoint) return;
    done.current = true;
    map.flyToBounds([userLoc, stopPoint], { ...fitPadding(), maxZoom: 17, duration: 1.2 });
  }, [userLoc, stopPoint, map]);
  return null;
}

function LocateButton({ onLocate }) {
  const map = useMap();
  const ref = useRef(null);
  useEffect(() => { if (ref.current) L.DomEvent.disableClickPropagation(ref.current); }, []);
  const go = () => {
    if (!navigator.geolocation) return alert('Location is not available in this browser.');
    navigator.geolocation.getCurrentPosition(
      p => { const ll = [p.coords.latitude, p.coords.longitude]; onLocate(ll); map.flyTo(ll, 16); },
      e => alert('Could not get your location: ' + e.message),
      { enableHighAccuracy: true, timeout: 10000 },
    );
  };
  return (
    <button ref={ref} type="button" className="map-btn locate" title="Show my location" onClick={go}>
      <svg viewBox="0 0 24 24" width="20" height="20"><path fill="currentColor" d={LOCATE_PATH} /></svg>
    </button>
  );
}

function RouteLayers({ drawn }) {
  const last = drawn.length - 1;
  return drawn.map(({ leg, li, partial, seg, full, stops, color }) => (
    <Fragment key={`${li}-${leg.routeId}`}>
      {full && <Polyline positions={full} interactive={false} pathOptions={{ color, weight: 4, opacity: 0.25 }} />}
      <Polyline positions={seg} interactive={false} pathOptions={{ color: '#fff', weight: 12, opacity: 0.95 }} />
      <Polyline positions={seg} interactive={false} pathOptions={{ color, weight: 7, opacity: 1 }} />
      {stops.map(([lat, lon, name], i) => {
        const first = i === 0, end = i === stops.length - 1;
        if (partial && (first || end)) {
          // A planned trip. A change between stops a short walk apart shows one "Change" tag (on the next
          // leg's first stop), not two overlapping ones.
          const next = drawn[li + 1]?.stops[0];
          if (end && li !== last && next && dist([lat, lon], [next[0], next[1]]) < 250) return null;
          const kind = first ? (li === 0 ? 'board' : 'change') : (li === last ? 'getoff' : 'change');
          const tip = first ? (li === 0 ? 'Board at ' : 'Change, board at ') : (li === last ? 'Get off at ' : 'Change, get off at ');
          return (
            <Marker key={i} position={[lat, lon]} icon={tripStopIcon(kind)} zIndexOffset={STOP_Z + 100}>
              <Tooltip direction="top" offset={[0, -36]}>{tip}{name}</Tooltip>
            </Marker>
          );
        }
        let fill = '#fff', label = '';
        if (first) {
          fill = li === 0 ? BOARD : CHANGE;
          label = partial ? (li === 0 ? 'Board: ' : 'Change, board: ') : 'Start: ';
        } else if (end) {
          fill = li === last ? ALIGHT : CHANGE;
          label = partial ? (li === last ? 'Get off: ' : 'Change, get off: ') : 'End: ';
        }
        if (first || end) {
          return (
            <Marker key={i} position={[lat, lon]} icon={stopIcon(partial ? fill : color, partial ? 'lg' : 'md')} zIndexOffset={STOP_Z}>
              <Tooltip direction="top" offset={[0, -34]}>{label}{name}</Tooltip>
            </Marker>
          );
        }
        return (
          <CircleMarker key={i} center={[lat, lon]} radius={4}
            pathOptions={{ color, weight: 2, fillColor: '#fff', fillOpacity: 1 }}>
            <Tooltip>{name}</Tooltip>
          </CircleMarker>
        );
      })}
    </Fragment>
  ));
}

export default function MapView({ vehicles, estimated, routes, drawn, bounds, highlight, nextBuses, tripEnds, walkPaths = {}, userLoc, yourStop = null, arriving = null, nearestStopPoint, focusStops = [], onBusClick, onLocate, onMapClick }) {
  const firstStop = drawn[0]?.stops[0];
  const lastLeg = drawn[drawn.length - 1];
  const lastStop = lastLeg?.stops[lastLeg.stops.length - 1];
  const fromPt = tripEnds?.from?.point, toPt = tripEnds?.to?.point;
  const nextIds = new Set(nextBuses.map(n => n.v.id));
  const compact = vehicles.length > COMPACT_OVER;
  const posOf = v => estimated.get(v.id) ?? [v.lat, v.lon]; // moved ahead by the age of its fix

  return (
    <MapContainer id="map" center={PUNE} zoom={13} zoomControl={false}>
      {hasWebGL ? <VectorBasemap /> : (
        <TileLayer
          className="raster-basemap"
          url="https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}"
          maxZoom={19}
          attribution={`Tiles &copy; Esri &mdash; Esri, HERE, Garmin, OpenStreetMap contributors | ${DATA_CREDITS}`}
        />
      )}
      <ZoomControl position="topright" />
      <LocateButton onLocate={onLocate} />
      <MapClicks onClick={onMapClick} />
      <StartAtNearestStop userLoc={userLoc} stopPoint={nearestStopPoint} />
      {bounds.length > 0 && <FitTo points={bounds} />}

      <RouteLayers drawn={drawn} />
      {/* walking: the real street route once loaded, a straight dotted line until then */}
      {fromPt && firstStop && <Polyline positions={walkPaths.first ?? [fromPt, [firstStop[0], firstStop[1]]]} interactive={false} pathOptions={WALK_STYLE} />}
      {toPt && lastStop && <Polyline positions={walkPaths.last ?? [[lastStop[0], lastStop[1]], toPt]} interactive={false} pathOptions={WALK_STYLE} />}
      {/* starting from "My location": the person marker already marks the start */}
      {fromPt && !(userLoc && dist(fromPt, userLoc) < 30) && <Marker position={fromPt} icon={startIcon()} zIndexOffset={2000}><Tooltip>Start: {tripEnds.from.label}</Tooltip></Marker>}
      {toPt && <Marker position={toPt} icon={destIcon()} zIndexOffset={2000}><Tooltip>Destination: {tripEnds.to.label}</Tooltip></Marker>}
      {focusStops.map(([name, lat, lon], i) => (
        <Marker key={`fs-${i}`} position={[lat, lon]} icon={stopIcon(FOCUS_STOP)} zIndexOffset={STOP_Z}>
          <Tooltip direction="top" offset={[0, -30]}>Bus stop: {name}</Tooltip>
        </Marker>
      ))}
      {yourStop && (
        <Marker position={yourStop.point} icon={yourStopIcon(fmtDist(yourStop.walkM))} zIndexOffset={2400}>
          <Tooltip direction="top" offset={[0, -40]}>Your stop: {yourStop.name}</Tooltip>
        </Marker>
      )}
      {userLoc && <Marker position={userLoc} icon={personIcon()} zIndexOffset={2500} interactive={false} />}

      {vehicles.map(v => {
        if (nextIds.has(v.id)) return null;
        const n = routes[v.routeId]?.n ?? v.routeId;
        const color = routeColor(n);
        const hl = highlight.includes(v.routeId);
        const eta = arriving?.get(v.id);
        return (
          <Marker key={v.id} position={posOf(v)}
            icon={hl ? busMarkerIcon(n, plateOf(v), color, 'lg', eta ?? null)
              : highlight.length > 0 ? (compact ? dotIcon(BUS_NEUTRAL, true) : busMarkerIcon(n, '', BUS_NEUTRAL, 'sm'))
              : compact ? dotIcon(BUS_NEUTRAL, false)
              : busMarkerIcon(n, plateOf(v), BUS_NEUTRAL, 'md')}
            zIndexOffset={eta != null ? 1500 : hl ? 1000 : 0}
            eventHandlers={{ click: () => v.routeId && onBusClick(v) }}>
            <Popup><BusPopup v={v} route={routes[v.routeId]} estimated={estimated.has(v.id)} /></Popup>
          </Marker>
        );
      })}
      {nextBuses.map(({ v, li, ...n }) => {
        const num = routes[v.routeId]?.n ?? v.routeId;
        return (
          <Marker key={`next-${v.id}`} position={posOf(v)} icon={busMarkerIcon(num, plateOf(v), routeColor(num), 'xl', null, true)} zIndexOffset={3000}>
            <Tooltip permanent direction="top" offset={[0, -24]} className="next-bus-label">
              {fmtAway(n, li === 0 ? 'your stop' : 'the change stop')}
            </Tooltip>
            <Popup><BusPopup v={v} route={routes[v.routeId]} estimated={estimated.has(v.id)} /></Popup>
          </Marker>
        );
      })}
    </MapContainer>
  );
}
