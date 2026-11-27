// src/services/uploadImage.js
// Upload an image file to Supabase storage and return a public URL.
import { supabase } from './supabaseClient';

const BUCKET = 'report-images';
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024; // 10 MB
const EXT_BY_TYPE = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/heic': 'heic',
  'image/heif': 'heif',
};

export async function uploadImage(file) {
  if (!file) throw new Error('No file provided for upload');
  if (!EXT_BY_TYPE[file.type]) {
    throw new Error('Please choose a JPG, PNG or WebP image.');
  }
  if (file.size > MAX_IMAGE_BYTES) {
    throw new Error('Image is too large (max 10 MB).');
  }

  // Extension comes from the verified MIME type, never from the file name.
  const fileName = `uploads/${Date.now()}-${Math.random().toString(36).slice(2)}.${EXT_BY_TYPE[file.type]}`;

  const { error } = await supabase.storage.from(BUCKET).upload(fileName, file, {
    cacheControl: '3600',
    upsert: false,
    contentType: file.type,
  });

  if (error) {
    console.error('Supabase upload error:', error);
    if (error.message?.toLowerCase().includes('bucket')) {
      throw new Error(
        `Storage bucket "${BUCKET}" was not found. Create it in Supabase: ` +
        `Storage → New bucket → Name: "${BUCKET}" → Public bucket → Save`
      );
    }
    throw new Error(`Image upload failed: ${error.message}`);
  }

  const { data } = supabase.storage.from(BUCKET).getPublicUrl(fileName);
  return data.publicUrl;
}
