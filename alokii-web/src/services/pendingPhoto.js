// src/services/pendingPhoto.js
// Hands the photo taken on the Home screen over to the Report screen.
// (A File cannot go through the URL, so it is kept here in memory.)
let pending = null;

export function setPendingPhoto(file) {
  pending = file || null;
}

export function getPendingPhoto() {
  return pending;
}

export function clearPendingPhoto() {
  pending = null;
}
