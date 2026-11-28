// src/services/roadDetection.js

/**
 * Detects the road type from lat/lon using OpenStreetMap Nominatim.
 * @returns {Promise<'Main Road'|'Medium Road'|'Local Road'|'Unknown'>}
 */
export async function detectRoadType(lat, lon) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    // zoom=16 returns the nearest street/major road instead of a building or POI.
    // (Browsers do not allow setting User-Agent; the Referer identifies the app.)
    const url = `https://nominatim.openstreetmap.org/reverse?format=json&lat=${lat}&lon=${lon}&zoom=16`;
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) {
      console.warn('Nominatim returned status', response.status);
      return 'Unknown';
    }
    const data = await response.json();
    const type = data.type || '';

    if (['primary', 'trunk', 'motorway', 'primary_link', 'trunk_link', 'motorway_link'].includes(type)) {
      return 'Main Road';
    }
    if (['secondary', 'tertiary', 'secondary_link', 'tertiary_link'].includes(type)) {
      return 'Medium Road';
    }
    if (['residential', 'living_street', 'unclassified', 'service', 'pedestrian'].includes(type)) {
      return 'Local Road';
    }
    return 'Unknown';
  } catch (error) {
    console.warn('Failed to detect road type:', error.message);
    return 'Unknown'; // never block report submission
  } finally {
    clearTimeout(timer);
  }
}
