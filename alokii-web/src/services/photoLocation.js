// src/services/photoLocation.js
// Backup location: GPS stored inside the photo itself (EXIF).
// Many phones/browsers strip this for privacy, so it is often missing —
// it is only tried when the phone's live location fails.
import exifr from 'exifr/dist/lite.esm.mjs'; // lite build: JPEG/HEIC + GPS only

/** Resolves to { latitude, longitude } or null. Never throws. */
export async function readPhotoLocation(file) {
  try {
    const gps = await exifr.gps(file);
    const lat = Number(gps?.latitude);
    const lng = Number(gps?.longitude);
    if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
    if (Math.abs(lat) > 90 || Math.abs(lng) > 180 || (lat === 0 && lng === 0)) return null;
    return { latitude: lat, longitude: lng };
  } catch {
    return null;
  }
}
