// src/services/nearbyInsights.js
// Nearby-places analysis used by Priority Scoring.
// The Geoapify lookup itself runs on the backend (/nearby) so no API key is
// shipped to the browser.
import { fetchNearbyCounts } from './api';

/**
 * Turns place counts into counts + a Nearby Risk Score (0-60).
 *   +30 if no medical facility within the radius
 *   +20 if no police station
 *   +10 if no shop/food outlet
 * If the lookup failed (counts === null) a neutral score of 30 is used and
 * `failed: true` is returned so callers do not store fake "zero" counts.
 */
export function analyzeNearbyPlaces(counts) {
  if (!counts) {
    return { hospitalCount: 0, policeCount: 0, shopCount: 0, riskScore: 30, failed: true };
  }
  const hospitalCount = counts.hospitalCount || 0;
  const policeCount = counts.policeCount || 0;
  const shopCount = counts.shopCount || 0;

  let riskScore = 0;
  if (hospitalCount === 0) riskScore += 30;
  if (policeCount === 0) riskScore += 20;
  if (shopCount === 0) riskScore += 10;

  return { hospitalCount, policeCount, shopCount, riskScore, failed: false };
}

export async function getNearbyInsights(lat, lng) {
  const counts = await fetchNearbyCounts(lat, lng);
  return analyzeNearbyPlaces(counts);
}
