// Address search via Photon (komoot), a free OpenStreetMap geocoder built for search-as-you-type.
// What the user types is sent to photon.komoot.io. Override with VITE_GEOCODER_URL if you self-host Photon.
const PHOTON_URL = import.meta.env.VITE_GEOCODER_URL || 'https://photon.komoot.io/api/';

const uniq = parts => parts.filter((p, i) => p && parts.indexOf(p) === i);

// bbox: [minLon, minLat, maxLon, maxLat]. Returns [{ label, detail, point: [lat, lon] }].
export async function geocode(query, bbox, signal) {
  const params = new URLSearchParams({ q: query, limit: '6', lang: 'en' });
  if (bbox) {
    params.set('bbox', bbox.join(','));
    params.set('lat', String((bbox[1] + bbox[3]) / 2));
    params.set('lon', String((bbox[0] + bbox[2]) / 2));
  }
  const res = await fetch(`${PHOTON_URL}?${params}`, { signal });
  if (!res.ok) throw new Error('Address search failed (HTTP ' + res.status + ')');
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
