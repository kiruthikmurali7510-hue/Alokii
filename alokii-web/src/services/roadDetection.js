// src/services/roadDetection.js
import { lookupPlace } from './placeLookup';

/**
 * Detects the road type from lat/lon using OpenStreetMap Nominatim.
 * @returns {Promise<'Main Road'|'Medium Road'|'Local Road'|'Unknown'>}
 */
export async function detectRoadType(lat, lon) {
  try {
    const data = await lookupPlace(lat, lon);
    if (!data) return 'Unknown';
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
  }
}
