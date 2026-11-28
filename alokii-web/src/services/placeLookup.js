// src/services/placeLookup.js
// One reverse-geocoding lookup (OpenStreetMap Nominatim) per spot, shared by the
// street name on the Report screen and the road-type detection at submit time,
// so Nominatim is asked only once per location.
const cache = new Map();

export function lookupPlace(lat, lon, ms = 10000) {
  const key = `${Number(lat).toFixed(5)},${Number(lon).toFixed(5)}`;
  if (!cache.has(key)) {
    const request = (async () => {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), ms);
      try {
        // zoom=16 returns the nearest street/major road instead of a building or POI.
        // (Browsers do not allow setting User-Agent; the Referer identifies the app.)
        const url = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lon}&zoom=16&addressdetails=1`;
        const response = await fetch(url, { signal: controller.signal });
        if (!response.ok) {
          console.warn('Nominatim returned status', response.status);
          return null;
        }
        return await response.json();
      } catch (error) {
        console.warn('Place lookup failed:', error.message);
        return null;
      } finally {
        clearTimeout(timer);
      }
    })();
    cache.set(key, request);
    // Do not keep failures, so "Try again" can ask again.
    request.then((data) => { if (!data) cache.delete(key); });
  }
  return cache.get(key);
}

/** "MG Road, Gandhipuram" style name for the spot, or null if unknown. */
export async function lookupStreetName(lat, lon) {
  const data = await lookupPlace(lat, lon);
  const a = data && data.address;
  if (!a) return null;
  const road = a.road || a.pedestrian || a.footway || a.residential || null;
  const area = a.suburb || a.neighbourhood || a.quarter || a.city_district || a.village || a.town || a.city || null;
  const name = [road, area].filter(Boolean).join(', ');
  return name || null;
}
