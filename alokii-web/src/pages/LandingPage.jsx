// src/pages/LandingPage.jsx
// Home screen: one big button that opens the camera. No gallery on purpose
// (photos must be taken at the spot). "Use sample photo" is for development.
import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { MAX_IMAGE_BYTES } from '../services/uploadImage';
import { setPendingPhoto } from '../services/pendingPhoto';
import samplePhotoUrl from '../assets/pothole.jpg';

const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];

export default function LandingPage() {
  const navigate = useNavigate();
  const [error, setError] = useState(null);

  const startWith = (file) => {
    if (!file) return;
    if (!ALLOWED_TYPES.includes(file.type)) {
      setError('Please take a JPG, PNG or WebP photo.');
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setError('That photo is too large (max 10 MB). Please take it again.');
      return;
    }
    setError(null);
    setPendingPhoto(file);
    navigate('/report');
  };

  const handleCamera = (e) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // allow taking another photo later
    startWith(file);
  };

  const useSample = async () => {
    try {
      const blob = await (await fetch(samplePhotoUrl)).blob();
      startWith(new File([blob], 'sample-pothole.jpg', { type: 'image/jpeg' }));
    } catch {
      setError('Could not load the sample photo.');
    }
  };

  return (
    <div className="screen on rp-capture">
      <div className="rp-capture-body">
        <div className="brand"><span className="brand-dot" />Tidy City</div>
        <h1>See a problem?</h1>
        <p>Take a photo. We handle the rest.</p>
        <label className="rp-camera">
          <span className="rp-camera-pulse" />
          <svg viewBox="0 0 24 24" width="64" height="64" fill="none" stroke="#fff" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d="M4 8h3l2-3h6l2 3h3a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z" />
            <circle cx="12" cy="13" r="3.6" />
          </svg>
          <span className="rp-camera-label">Report an issue</span>
          <input type="file" accept="image/*" capture="environment" className="file-input-hidden" onChange={handleCamera} />
        </label>
        <button type="button" className="rp-gallery" style={{ marginTop: 16 }} onClick={useSample}>
          Use sample photo (dev only)
        </button>
        {error && <p className="rp-error" role="alert">{error}</p>}
      </div>
      <div className="foot">Supported by Municipal Administration</div>
    </div>
  );
}
