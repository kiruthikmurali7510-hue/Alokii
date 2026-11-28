// src/utils/locationRules.js
//
// ╔════════════════════════════════════════════════════════════════════════╗
// ║  !!!  PRODUCT RULE — DO NOT CHANGE OR DROP WHEN MIGRATING  !!!         ║
// ║                                                                        ║
// ║  THE LANDMARK RULE (decided by the product owner):                     ║
// ║                                                                        ║
// ║    GPS accuracy = the phone's reported radius in metres                ║
// ║    (navigator.geolocation → position.coords.accuracy)                  ║
// ║                                                                        ║
// ║    accuracy BELOW 50 m ........ "Nearby landmark" is OPTIONAL          ║
// ║    accuracy 50 m OR MORE ...... "Nearby landmark" is COMPULSORY        ║
// ║    no coordinates at all ...... "Nearby landmark" is COMPULSORY        ║
// ║    accuracy WORSE than 200 m .. treated as "no location" → COMPULSORY  ║
// ║    street-name lookup failing . has NO effect on this rule             ║
// ║                                (we still know where the spot is)       ║
// ║                                                                        ║
// ║  Compulsory = the Send button must be blocked (with a friendly         ║
// ║  message) until the landmark has real text in it.                      ║
// ║                                                                        ║
// ║  The self-check in locationRules.test.mjs fails if these numbers or    ║
// ║  behaviours change. Update the rule with the owner, not silently.      ║
// ╚════════════════════════════════════════════════════════════════════════╝

/** 50 m or worse → landmark is compulsory. Below this → optional. */
export const LANDMARK_REQUIRED_FROM_M = 50;

/** Worse than this → coordinates are too vague to use; treat as "no location". */
export const TOO_VAGUE_M = 200;

export const LANDMARK_REQUIRED_MESSAGE =
  'Please add a nearby landmark so we can find the spot.';

/**
 * Decide whether the landmark field is optional or compulsory.
 * @param {number|null|undefined} accuracyM  coords.accuracy in metres, or null/undefined if
 *        there are no coordinates (permission denied, GPS and photo location both failed).
 * @returns {'optional' | 'required'}
 */
export function landmarkPolicy(accuracyM) {
  // No usable coordinates → the landmark is the only way to find the spot.
  if (accuracyM === null || accuracyM === undefined || Number.isNaN(accuracyM)) return 'required';
  if (accuracyM > TOO_VAGUE_M) return 'required';
  // Rough or worse (50 m and above) → compulsory. Strictly below 50 m → optional.
  return accuracyM >= LANDMARK_REQUIRED_FROM_M ? 'required' : 'optional';
}

/** Should the landmark input be visible at all? Hidden while accuracy is good (<50 m). */
export function showLandmarkField(accuracyM) {
  return landmarkPolicy(accuracyM) === 'required';
}
