// Address search.
// 1. Ola Maps (when VITE_OLA_MAPS_KEY is set): India-specific data that knows societies, shops and
//    most addresses. Search-as-you-type, plus its full-address lookup when the text looks like an address.
// 2. Photon (komoot), a free OpenStreetMap geocoder. Its public server sometimes refuses connections.
// 3. OpenStreetMap's Nominatim, kept to one request a second per its usage policy.
// What the user types is sent to these services. Override Photon with VITE_GEOCODER_URL if you self-host it.
// Note: VITE_ variables are built into the page, so the Ola key is visible to visitors; restrict it in
// the Ola dashboard if possible.
const OLA_KEY = import.meta.env.VITE_OLA_MAPS_KEY;
const OLA_URL = 'https://api.olamaps.io/places/v1';
export const GEOCODER_CREDIT = OLA_KEY ? 'Search: Ola Maps' : 'Search: Photon &amp; Nominatim';
const PHOTON_URL = import.meta.env.VITE_GEOCODER_URL || 'https://photon.komoot.io/api/';
const NOMINATIM_URL = 'https://nominatim.openstreetmap.org/search';
const PHOTON_COOLDOWN_MS = 30 * 60 * 1000;  // after a failure, skip Photon for a while (kept across reloads)
const DOWN_KEY = 'photonDownUntil';
const NOMINATIM_GAP_MS = 1100;

const readDown = () => { try { return Number(localStorage.getItem(DOWN_KEY)) || 0; } catch { return 0; } };
let photonDownUntil = readDown();
let nominatimNext = 0;

const uniq = parts => parts.filter((p, i) => p && parts.indexOf(p) === i);

// --- Ola Maps ---
const inBox = (bbox, [lat, lon]) => !bbox || (lon >= bbox[0] - 0.05 && lon <= bbox[2] + 0.05 && lat >= bbox[1] - 0.05 && lat <= bbox[3] + 0.05);
// "Gajanan Colony, Utkarsh Nagar, Hadapsar, Pune, Maharashtra, 411013, India" -> "Gajanan Colony, Utkarsh Nagar, Hadapsar"
const shortAddr = (text, label) => uniq((text || '').split(',').map(x => x.trim())
  .filter(x => x && x !== label && !/^(india|maharashtra|pune|pune city)$/i.test(x) && !/^\d{6}$/.test(x))).slice(0, 3).join(', ');
const looksLikeAddress = q => /\d/.test(q) || q.trim().split(/\s+/).length >= 5;

async function olaGet(path, params, signal) {
  params.set('api_key', OLA_KEY);
  const res = await fetch(`${OLA_URL}/${path}?${params}`, { signal });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return res.json();
}

async function olaAutocomplete(query, bbox, signal) {
  const params = new URLSearchParams({ input: query });
  if (bbox) { params.set('location', `${(bbox[1] + bbox[3]) / 2},${(bbox[0] + bbox[2]) / 2}`); params.set('radius', '60000'); }
  const data = await olaGet('autocomplete', params, signal);
  return (data.predictions || []).map(p => {
    const label = p.structured_formatting?.main_text || p.description.split(',')[0];
    const { lat, lng } = p.geometry.location;
    return { label, detail: shortAddr(p.structured_formatting?.secondary_text, label), point: [lat, lng] };
  });
}

async function olaGeocode(query, signal) {
  const data = await olaGet('geocode', new URLSearchParams({ address: query }), signal);
  return (data.geocodingResults || []).map(r => {
    const label = r.name || r.formatted_address.split(',')[0];
    const { lat, lng } = r.geometry.location;
    return { label, detail: shortAddr(r.formatted_address, label), point: [lat, lng] };
  });
}

async function ola(query, bbox, signal) {
  const [full, auto] = await Promise.all([
    looksLikeAddress(query) ? olaGeocode(query, signal) : [],
    olaAutocomplete(query, bbox, signal),
  ]);
  const seen = new Set();
  return [...full, ...auto].filter(r => {
    const k = `${r.label}|${r.point.map(n => n.toFixed(4))}`;
    if (seen.has(k) || !inBox(bbox, r.point)) return false;
    seen.add(k); return true;
  }).slice(0, 6);
}

const sleep = (ms, signal) => new Promise((resolve, reject) => {
  const t = setTimeout(resolve, ms);
  signal?.addEventListener('abort', () => { clearTimeout(t); reject(new DOMException('Aborted', 'AbortError')); }, { once: true });
});

async function photon(query, bbox, signal) {
  const params = new URLSearchParams({ q: query, limit: '6', lang: 'en' });
  if (bbox) {
    params.set('bbox', bbox.join(','));
    params.set('lat', String((bbox[1] + bbox[3]) / 2));
    params.set('lon', String((bbox[0] + bbox[2]) / 2));
  }
  const res = await fetch(`${PHOTON_URL}?${params}`, { signal });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const data = await res.json();
  return (data.features || []).map(f => {
    const p = f.properties || {};
    const street = uniq([p.housenumber, p.street]).join(' ');
    const label = p.name || street || p.district || p.city || 'Unnamed place';
    const detail = uniq([p.name ? street : '', p.district || p.locality, p.city]).filter(x => x !== label).join(', ');
    const [lon, lat] = f.geometry.coordinates;
    return { label, detail, point: [lat, lon] };
  });
}

async function nominatim(query, bbox, signal) {
  const wait = nominatimNext - Date.now();
  nominatimNext = Math.max(Date.now(), nominatimNext) + NOMINATIM_GAP_MS;
  if (wait > 0) await sleep(wait, signal);
  const params = new URLSearchParams({ q: query, format: 'jsonv2', limit: '6', addressdetails: '1', 'accept-language': 'en' });
  if (bbox) {
    // Nominatim's viewbox is left,top,right,bottom
    params.set('viewbox', [bbox[0], bbox[3], bbox[2], bbox[1]].join(','));
    params.set('bounded', '1');
  }
  const res = await fetch(`${NOMINATIM_URL}?${params}`, { signal });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const data = await res.json();
  return data.map(r => {
    const a = r.address || {};
    const street = uniq([a.house_number, a.road]).join(' ');
    const label = r.name || street || a.suburb || a.city || r.display_name.split(',')[0];
    const detail = uniq([r.name ? street : '', a.suburb || a.neighbourhood, a.city || a.town]).filter(x => x !== label).join(', ');
    return { label, detail, point: [Number(r.lat), Number(r.lon)] };
  });
}

// OpenStreetMap search needs every word to match, and most flat/house numbers and society names
// aren't mapped. So when the full text finds nothing, retry with looser versions of it:
// "117/1 Spandan d-12 popular nagar warje pune" -> "spandan warje" -> "popular nagar warje" -> ...
// "vaishali hotel" -> "vaishali".
const FILLER = new Set(('pune maharashtra india hotel restaurant cafe near opp opposite behind beside next to ' +
  'flat no number house plot bldg building apartment apartments apt society soc chs complex wing floor ' +
  'the of at in and city dist district').split(' '));
// words that only qualify the word before them ("FC Road", "Popular Nagar"): never start a retry with one
const GENERIC = new Set('road rd marg path lane galli nagar colony peth chowk park wadi vasti phase sector'.split(' '));
const MAX_TRIES = 5;

export function relaxedQueries(query) {
  const raw = query.trim().replace(/\s+/g, ' ');
  const words = raw.split(/[\s,]+/).filter(Boolean);
  const t = words.filter(w => !/\d/.test(w) && !FILLER.has(w.toLowerCase().replace(/[.:]/g, '')));
  const out = [raw];
  const add = arr => { const q = arr.join(' '); if (q && !out.includes(q)) out.push(q); };
  add(t);
  if (t.length > 2) add([t[0], t[t.length - 1]]);                // place name + locality
  for (let i = 1; i < t.length; i++) {                           // drop the most specific words first
    if (!GENERIC.has(t[i].toLowerCase())) add(t.slice(i));
  }
  return out.slice(0, MAX_TRIES);
}

// bbox: [minLon, minLat, maxLon, maxLat]. Returns [{ label, detail, point: [lat, lon], approx? }].
export async function geocode(query, bbox, signal) {
  const tries = relaxedQueries(query).slice(0, OLA_KEY ? 3 : MAX_TRIES);
  for (const [n, q] of tries.entries()) {
    const found = await geocodeOnce(q, bbox, signal);
    if (found.length) return n === 0 ? found : found.map(r => ({ ...r, approx: q }));
  }
  return [];
}

async function geocodeOnce(query, bbox, signal) {
  if (OLA_KEY) {
    try {
      return await ola(query, bbox, signal);
    } catch (e) {
      if (e.name === 'AbortError') throw e;   // otherwise fall through to the free services
    }
  }
  if (Date.now() >= photonDownUntil) {
    try {
      return await photon(query, bbox, signal);
    } catch (e) {
      if (e.name === 'AbortError') throw e;
      photonDownUntil = Date.now() + PHOTON_COOLDOWN_MS;
      try { localStorage.setItem(DOWN_KEY, String(photonDownUntil)); } catch { /* private mode */ }
    }
  }
  try {
    return await nominatim(query, bbox, signal);
  } catch (e) {
    if (e.name === 'AbortError') throw e;
    throw new Error('Address search is unavailable right now. Pick a stop below or use your location.');
  }
}
