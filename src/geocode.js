// Address search. Primary: Photon (komoot), a free OpenStreetMap geocoder built for search-as-you-type.
// Its public server sometimes refuses connections or rate-limits (the browser reports "Failed to fetch"),
// so on failure we fall back to OpenStreetMap's Nominatim, kept to one request a second per its usage policy.
// What the user types is sent to these services. Override with VITE_GEOCODER_URL if you self-host Photon.
const PHOTON_URL = import.meta.env.VITE_GEOCODER_URL || 'https://photon.komoot.io/api/';
const NOMINATIM_URL = 'https://nominatim.openstreetmap.org/search';
const PHOTON_COOLDOWN_MS = 30 * 60 * 1000;  // after a failure, skip Photon for a while (kept across reloads)
const DOWN_KEY = 'photonDownUntil';
const NOMINATIM_GAP_MS = 1100;

const readDown = () => { try { return Number(localStorage.getItem(DOWN_KEY)) || 0; } catch { return 0; } };
let photonDownUntil = readDown();
let nominatimNext = 0;

const uniq = parts => parts.filter((p, i) => p && parts.indexOf(p) === i);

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
  const tries = relaxedQueries(query);
  for (const [n, q] of tries.entries()) {
    const found = await geocodeOnce(q, bbox, signal);
    if (found.length) return n === 0 ? found : found.map(r => ({ ...r, approx: q }));
  }
  return [];
}

async function geocodeOnce(query, bbox, signal) {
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
