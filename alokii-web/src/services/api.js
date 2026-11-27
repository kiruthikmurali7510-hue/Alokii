// src/services/api.js
// Talks to the Flask backend (AI analysis + nearby places proxy).

const backendUrl = () => (import.meta.env.VITE_BACKEND_URL || 'https://backendalokii.onrender.com').replace(/\/+$/, '');

async function fetchWithTimeout(url, options = {}, ms = 90000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Sends the image to /analyze-image.
 * Returns { label, confidence } or null if the backend could not analyse it.
 * Render free tier can take ~60s to wake, so the timeout is 90s.
 */
export async function runAIPipeline(imageFile) {
  const base = backendUrl();
  if (!base) {
    console.error('[AI] VITE_BACKEND_URL is not set — AI analysis disabled.');
    return null;
  }
  if (!imageFile) return null;

  const formData = new FormData();
  formData.append('image', imageFile);

  try {
    const response = await fetchWithTimeout(`${base}/analyze-image`, {
      method: 'POST',
      body: formData,
    });
    if (!response.ok) {
      console.error(`[AI] Backend returned ${response.status}: ${await response.text()}`);
      return null;
    }
    return await response.json();
  } catch (err) {
    if (err.name === 'AbortError') {
      console.error('[AI] Request timed out — backend may be cold-starting.');
    } else {
      console.error('[AI] Backend unreachable:', err.message);
    }
    return null;
  }
}

/**
 * Nearby hospitals / police / food outlets within 2 km (Geoapify, via backend).
 * Returns { hospitalCount, policeCount, shopCount } or null when the lookup failed.
 */
export async function fetchNearbyCounts(lat, lng) {
  const base = backendUrl();
  if (!base) return null;
  try {
    const response = await fetchWithTimeout(
      `${base}/nearby?lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(lng)}`,
      {},
      90000
    );
    if (!response.ok) {
      console.warn(`[Nearby] Backend returned ${response.status}`);
      return null;
    }
    return await response.json();
  } catch (err) {
    console.warn('[Nearby] Lookup failed:', err.message);
    return null;
  }
}

// Wake the backend as soon as the app loads so it is warm by submit time.
export async function warmUpBackend() {
  const base = backendUrl();
  if (!base) return;
  try {
    await fetchWithTimeout(`${base}/health`, {}, 90000);
  } catch {
    // just a warm-up ping
  }
}
