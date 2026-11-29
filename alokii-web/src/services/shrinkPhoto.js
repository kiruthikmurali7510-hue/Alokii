// src/services/shrinkPhoto.js
// Makes phone photos small enough to upload almost instantly WITHOUT losing the
// detail that matters:
//   - the whole frame is kept (no cropping), only scaled down
//   - 2048 px on the long side: ~3x what the AI model looks at (~640 px) and
//     plenty for the city team to zoom in on cracks, depth and water
//   - JPEG quality 0.85, upright orientation
// A 4-6 MB phone photo becomes roughly 0.4-0.7 MB.
// Shrinking strips the photo's metadata, so photo GPS is read from the ORIGINAL
// file (see photoLocation.js) — never from the result of this function.
// If anything goes wrong, or the photo is already small, the original is used.
const MAX_SIDE = 2048;
const QUALITY = 0.85;
const SKIP_BELOW_BYTES = 800 * 1024;

export async function shrinkPhoto(file) {
  if (!file || file.size <= SKIP_BELOW_BYTES) return file;
  try {
    let bitmap;
    try {
      bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch {
      bitmap = await createImageBitmap(file);
    }
    const scale = Math.min(1, MAX_SIDE / Math.max(bitmap.width, bitmap.height));
    const w = Math.round(bitmap.width * scale);
    const h = Math.round(bitmap.height * scale);
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, 0, 0, w, h);
    if (bitmap.close) bitmap.close();
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', QUALITY));
    if (!blob || blob.size >= file.size) return file;
    const name = (file.name || 'photo').replace(/\.[^.]+$/, '') + '.jpg';
    return new File([blob], name, { type: 'image/jpeg', lastModified: file.lastModified });
  } catch (err) {
    console.warn('Could not shrink photo, uploading the original:', err);
    return file;
  }
}
