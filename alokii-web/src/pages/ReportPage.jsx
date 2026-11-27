// src/pages/ReportPage.jsx
import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { uploadImage, MAX_IMAGE_BYTES } from '../services/uploadImage';
import { runAIPipeline } from '../services/api';
import { supabase } from '../services/supabaseClient';
import { detectRoadType } from '../services/roadDetection';
import { calculatePriority } from '../services/priorityUtils';
import { getNearbyInsights } from '../services/nearbyInsights';
import useGeolocation from '../hooks/useGeolocation';
import './ReportPage.css';



export default function ReportPage() {
  const navigate = useNavigate();

  // Form fields
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [description, setDescription] = useState('');
  const [imageFile, setImageFile] = useState(null);
  const [imagePreview, setImagePreview] = useState(null);

  // Manual location fallback
  const [manualLat, setManualLat] = useState('');
  const [manualLng, setManualLng] = useState('');

  // UI state
  const [submitting, setSubmitting] = useState(false);
  const [submitStep, setSubmitStep] = useState('');
  const [error, setError] = useState(null);

  const { position, error: geoError, loading: geoLoading } = useGeolocation();

  // Resolve final coordinates — GPS first, then manual fallback
  const getFinalLocation = () => {
    if (position) return { latitude: position.latitude, longitude: position.longitude };
    const lat = parseFloat(manualLat);
    const lng = parseFloat(manualLng);
    if (!isNaN(lat) && !isNaN(lng) && lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180) {
      return { latitude: lat, longitude: lng };
    }
    return null;
  };

  // Free the preview object URL when it changes or the page unmounts.
  useEffect(() => {
    return () => {
      if (imagePreview) URL.revokeObjectURL(imagePreview);
    };
  }, [imagePreview]);

  const handleImageChange = (e) => {
    const file = e.target.files?.[0];
    e.target.value = ''; // allow re-selecting the same file later
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Please choose an image file.');
      return;
    }
    if (file.size > MAX_IMAGE_BYTES) {
      setError('Image is too large (max 10 MB). Please take a smaller photo.');
      return;
    }
    setError(null);
    setImageFile(file);
    setImagePreview(URL.createObjectURL(file));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError(null);

    // --- Validation ---
    if (!name.trim()) { setError('Please enter your name.'); return; }
    if (!/^\+?[0-9][0-9\s-]{6,17}$/.test(phone.trim())) { setError('Please enter a valid phone number (digits only, 7-15 digits).'); return; }
    if (!imageFile) { setError('Please select an image of the issue.'); return; }

    const location = getFinalLocation();
    if (!location) {
      setError(
        geoLoading
          ? 'Still detecting location — please wait a moment or enter coordinates manually.'
          : 'Location is required. Please enter latitude and longitude manually below.'
      );
      return;
    }

    setSubmitting(true);
    try {
      // Step 1: Upload image to Supabase storage
      setSubmitStep('Uploading image…');
      const imageUrl = await uploadImage(imageFile);

      // Step 2: Run AI pipeline (non-fatal — won't block submission if backend is down)
      setSubmitStep('Running AI analysis…');
      const aiResult = await runAIPipeline(imageFile); // passes file directly
      const aiLabel = aiResult?.label ?? null;
      const aiConfidence = aiResult?.confidence ?? null;

      // ─── REVIEW NEEDED GATE ────────────────────────────────────────────
      // If AI is uncertain, quarantine the report immediately.
      // It is EXCLUDED from the priority queue until an admin classifies it.
      const INVALID_LABELS = ['unknown', 'other', null, undefined];
      const needsReview =
        (aiConfidence === null || aiConfidence === undefined || aiConfidence < 0.4) ||
        INVALID_LABELS.includes(aiLabel);

      if (needsReview) {
        setSubmitStep('Saving report for admin review…');
        const reviewPayload = {
          reporter_name:  name.trim(),
          reporter_phone: phone.trim(),
          image_url:      imageUrl,
          description:    description.trim() || null,
          latitude:       location.latitude,
          longitude:      location.longitude,
          location_name:  `${location.latitude.toFixed(5)}, ${location.longitude.toFixed(5)}`,
          issue_type:     'Other',
          status:         'REVIEW_NEEDED',
          priority_level: 'Low Priority',
          priority_score: 0,
          ai_label:       aiLabel,
          ai_confidence:  aiConfidence,
          road_type:      'Unknown',
          nearby_hospital_count: 0,
          nearby_police_count:   0,
          nearby_shop_count:     0,
          nearby_risk_score:     0,
        };

        const { error: reviewInsertError } = await supabase.from('reports').insert([reviewPayload]);
        if (reviewInsertError) throw new Error(`Database error: ${reviewInsertError.message}`);
        navigate('/success');
        return;
      }
      // ─── END GATE ──────────────────────────────────────────────────────

      // Auto-classify issue type from AI result
      let detectedIssueType = 'Other';
      if (aiLabel === 'pothole') detectedIssueType = 'Pothole';
      else if (aiLabel === 'garbage_overflow') detectedIssueType = 'Garbage Overflow';

      // Detect road type from OSM
      setSubmitStep('Detecting road type…');
      const detectedRoadType = await detectRoadType(location.latitude, location.longitude);

      // Fetch nearby places and compute risk score
      setSubmitStep('Analysing nearby area…');
      const nearbyData = await getNearbyInsights(location.latitude, location.longitude);
      const nearbyRiskScore = nearbyData.riskScore;

      // Calculate priority score using all factors
      const priorityInfo = calculatePriority(
        aiConfidence,
        detectedIssueType,
        detectedRoadType,
        new Date(),
        nearbyRiskScore
      );

      // Step 3: Insert report into Supabase
      setSubmitStep('Saving report…');
      const reportPayload = {
        reporter_name: name.trim(),
        reporter_phone: phone.trim(),
        image_url: imageUrl,
        description: description.trim() || null,
        latitude: location.latitude,
        longitude: location.longitude,
        location_name: `${location.latitude.toFixed(5)}, ${location.longitude.toFixed(5)}`,
        issue_type: detectedIssueType,
        status: 'Pending',
        priority_level: priorityInfo.priorityLevel,
        priority_score: priorityInfo.priorityScore,
        issue_severity_score: priorityInfo.severityScore,
        road_importance_score: priorityInfo.roadScore,
        ai_label: aiLabel,
        ai_confidence: aiConfidence,
        road_type: detectedRoadType,
      };
      // Only store place counts when the lookup really worked; otherwise leave them
      // empty so the admin can fetch them later instead of trusting fake zeros.
      if (!nearbyData.failed) {
        reportPayload.nearby_hospital_count = nearbyData.hospitalCount;
        reportPayload.nearby_police_count = nearbyData.policeCount;
        reportPayload.nearby_shop_count = nearbyData.shopCount;
        reportPayload.nearby_risk_score = nearbyRiskScore;
      }

      let { error: insertError } = await supabase.from('reports').insert([reportPayload]);

      if (insertError && (insertError.message?.includes('column') || insertError.message?.includes('does not exist'))) {
        console.warn('Supabase reports table lacks nearby columns. Retrying insert without them...');
        // eslint-disable-next-line no-unused-vars
        const { nearby_hospital_count, nearby_police_count, nearby_shop_count, nearby_risk_score, ...fallbackPayload } = reportPayload;
        const { error: fallbackError } = await supabase.from('reports').insert([fallbackPayload]);
        insertError = fallbackError;
      }

      if (insertError) throw new Error(`Database error: ${insertError.message}`);

      // Step 4: Navigate to success
      navigate('/success');

    } catch (err) {
      console.error('Submission error:', err);
      setError(err.message || 'Submission failed. Please try again.');
    } finally {
      setSubmitting(false);
      setSubmitStep('');
    }
  };

  return (
    <div className="report-page">
      <h2 className="report-title">Report Civic Issue</h2>
      <form className="report-form" onSubmit={handleSubmit} noValidate>

        {/* Error Banner */}
        {error && (
          <div className="error-banner">
            <span>⚠️</span>
            <p>{error}</p>
          </div>
        )}

        {/* Submitting Progress */}
        {submitting && (
          <div className="progress-banner">
            <div className="spinner" />
            <p>{submitStep}</p>
          </div>
        )}

        {/* Section 1: Identity */}
        <div className="form-section">
          <h3 className="section-title">1. Your Details</h3>
          <label>
            Full Name *
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. John Doe"
              disabled={submitting}
            />
          </label>
          <label>
            Phone Number *
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="e.g. 9876543210"
              disabled={submitting}
            />
          </label>
        </div>

        {/* Section 2: Image */}
        <div className="form-section">
          <h3 className="section-title">2. Capture Evidence *</h3>
          {imagePreview ? (
            <div className="image-preview-wrap">
              <img src={imagePreview} alt="Preview" className="image-preview" />
              <button
                type="button"
                className="remove-image-btn"
                onClick={() => { setImageFile(null); setImagePreview(null); }}
                disabled={submitting}
              >
                ✕ Remove
              </button>
            </div>
          ) : (
            <div className="upload-options">
              <label className="file-upload-label camera-btn">
                📸 Take Photo
                <input
                  type="file"
                  accept="image/*"
                  capture="environment"
                  onChange={handleImageChange}
                  disabled={submitting}
                  className="file-input-hidden"
                />
              </label>

            </div>
          )}
        </div>

        {/* Section 3: Description */}
        <div className="form-section">
          <h3 className="section-title">3. Additional Details</h3>
          <textarea
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            rows={3}
            placeholder="Describe the issue, landmarks, or urgency… (optional)"
            disabled={submitting}
          />
        </div>

        {/* Section 4: Location */}
        <div className="form-section">
          <h3 className="section-title">4. Location</h3>
          {geoLoading && <p className="geo-status detecting">📡 Detecting your location…</p>}
          {!geoLoading && position && (
            <p className="geo-status success">
              🟢 GPS detected: {position.latitude.toFixed(5)}, {position.longitude.toFixed(5)}
            </p>
          )}
          {!geoLoading && geoError && (
            <div>
              <p className="geo-status failed">⚠️ Auto-detect failed. Enter coordinates manually:</p>
              <div className="coords-row">
                <input
                  type="number"
                  step="any"
                  placeholder="Latitude (e.g. 11.2719)"
                  value={manualLat}
                  onChange={(e) => setManualLat(e.target.value)}
                  disabled={submitting}
                />
                <input
                  type="number"
                  step="any"
                  placeholder="Longitude (e.g. 77.4120)"
                  value={manualLng}
                  onChange={(e) => setManualLng(e.target.value)}
                  disabled={submitting}
                />
              </div>
            </div>
          )}
        </div>

        {/* Submit */}
        <button type="submit" className="submit-btn" disabled={submitting}>
          {submitting ? submitStep || 'Submitting…' : '🚀 Submit Report'}
        </button>
      </form>
      <button 
        className="admin-login-btn" 
        onClick={() => navigate('/login')}
        title="Admin Login"
      >
        <span className="material-symbols-outlined" style={{ fontSize: '18px' }}>admin_panel_settings</span>
      </button>
    </div>
  );
}
