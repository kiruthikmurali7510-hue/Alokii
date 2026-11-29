// src/pages/ReportPage.jsx
// Confirm + send. The photo comes from the Home screen (services/pendingPhoto).
//
// Flow:
//   1. As soon as the photo arrives it is uploaded AND sent to the AI model in the
//      background. The screen only says "Photo uploaded" (no AI result is shown here).
//   2. The citizen types a phone number (and optional note) while that runs.
//   3. Send -> the sending screen waits for the AI result if it is still running,
//      works out road type + nearby area, saves the report, then shows "Report sent".
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { uploadImage } from '../services/uploadImage';
import { runAIPipeline } from '../services/api';
import { supabase } from '../services/supabaseClient';
import { detectRoadType } from '../services/roadDetection';
import { calculatePriority } from '../services/priorityUtils';
import { getNearbyInsights } from '../services/nearbyInsights';
import { lookupStreetName } from '../services/placeLookup';
import { getPendingPhoto, clearPendingPhoto } from '../services/pendingPhoto';
import { readPhotoLocation } from '../services/photoLocation';
import { shrinkPhoto } from '../services/shrinkPhoto';
import useGeolocation from '../hooks/useGeolocation';
// LANDMARK RULE lives in utils/locationRules.js — do not inline, change or drop it.
import { landmarkPolicy, LANDMARK_REQUIRED_FROM_M, LANDMARK_REQUIRED_MESSAGE } from '../utils/locationRules';
import RoadRoller from '../components/RoadRoller';
import SuccessCard from '../components/SuccessCard';

const STEPS = ['Photo uploaded', 'Checking the issue', 'Locating it on the map', 'Alerting the city team'];
const STEP_MS = 800;        // each sending step stays on screen at least this long
const SCAN_PASS_MS = 1600;  // one full sweep of the scan line (matches the rp-scan CSS animation)
const SCAN_PASSES = 1.7;    // owner's choice: long enough to notice the scan before the tick
const MIN_SCAN_MS = Math.round(SCAN_PASS_MS * SCAN_PASSES); // ~2.7 s
const STREET_WAIT_MS = 5000;
const PHONE_RE = /^\+?[0-9][0-9\s-]{6,17}$/;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const atLeast = async (promise, ms) => (await Promise.all([promise, sleep(ms)]))[0];
const newId = () =>
  (window.crypto && crypto.randomUUID)
    ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = (Math.random() * 16) | 0;
        return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
      });

const Pin = ({ color }) => (
  <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
    <path d="M12 21s6-5.4 6-10.5a6 6 0 1 0-12 0C6 15.6 12 21 12 21z" fill="none" stroke={color} strokeWidth="2" strokeLinejoin="round" />
    <circle cx="12" cy="10.5" r="2.2" fill="none" stroke={color} strokeWidth="2" />
  </svg>
);
const Chevron = () => (
  <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true">
    <path d="M9 6l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
  </svg>
);
const Tick = ({ info }) => (
  <svg className={'rp-ai-tick' + (info ? ' info' : '')} viewBox="0 0 40 40" aria-hidden="true">
    <circle cx="20" cy="20" r="18" />
    {info ? <path d="M20 18 V28 M20 12 V13" /> : <path d="M12 21 L18 27 L29 14" />}
  </svg>
);

export default function ReportPage() {
  const file = getPendingPhoto();
  if (!file) return <Navigate to="/" replace />;
  return <ReportFlow file={file} />;
}

function ReportFlow({ file }) {
  const navigate = useNavigate();
  const previewUrl = useMemo(() => URL.createObjectURL(file), [file]);
  useEffect(() => () => URL.revokeObjectURL(previewUrl), [previewUrl]);

  // ---------- form ----------
  const [phone, setPhone] = useState('');
  const [note, setNote] = useState('');
  const [noteOpen, setNoteOpen] = useState(false);
  const [landmark, setLandmark] = useState('');
  const [error, setError] = useState(null);
  const noteRef = useRef(null);

  // ---------- timers (cleared when leaving the page) ----------
  const timersRef = useRef([]);
  const later = (fn, ms) => { timersRef.current.push(setTimeout(fn, ms)); };
  useEffect(() => () => timersRef.current.forEach(clearTimeout), []);

  // ---------- background work started the moment the photo arrives ----------
  const [uploadState, setUploadState] = useState('uploading'); // uploading | done | error
  const [phase, setPhase] = useState('checking');               // checking | anim | shown
  const imageUrlRef = useRef(null);
  const aiPromiseRef = useRef(null);
  const smallFileRef = useRef(null); // promise of the shrunk photo (upload + AI use this)
  const scanStartRef = useRef(Date.now());
  const startedRef = useRef(false);

  const startUpload = useCallback(() => {
    scanStartRef.current = Date.now();
    setUploadState('uploading');
    setPhase('checking');
    smallFileRef.current
      .then((small) => uploadImage(small))
      .then((url) => { imageUrlRef.current = url; setUploadState('done'); })
      .catch((err) => {
        console.error('Upload failed:', err);
        setUploadState('error');
        setError(err.message || 'Photo upload failed.');
      });
  }, []);

  useEffect(() => {
    if (startedRef.current) return; // StrictMode runs effects twice in dev
    startedRef.current = true;
    smallFileRef.current = shrinkPhoto(file); // never rejects; falls back to the original
    aiPromiseRef.current = smallFileRef.current.then((small) => runAIPipeline(small)); // null if the model is unavailable
    startUpload();
  }, [file, startUpload]);

  // ---------- "Uploading…" scan -> tick -> "Photo uploaded" badge ----------
  const photoRef = useRef(null);
  const frameRef = useRef(null);
  const badgeRef = useRef(null);

  useEffect(() => {
    if (uploadState !== 'done' || phase !== 'checking') return undefined;
    // The scan runs at least 1.7 sweeps; if the upload takes longer, the tick
    // appears as soon as it finishes.
    const wait = Math.max(0, MIN_SCAN_MS - (Date.now() - scanStartRef.current));
    const t = setTimeout(() => setPhase('anim'), wait);
    return () => clearTimeout(t);
  }, [uploadState, phase]);

  useEffect(() => {
    if (phase !== 'anim') return;
    const f = frameRef.current;
    const ph = photoRef.current;
    if (!f || !ph) { setPhase('shown'); return; }
    const r = ph.getBoundingClientRect();
    f.removeAttribute('style');
    f.className = 'rp-frame';
    Object.assign(f.style, { left: `${(r.width - 60) / 2}px`, top: `${(r.height - 60) / 2}px`, width: '60px', height: '60px' });
    void f.offsetWidth;
    f.classList.add('lock');
    later(() => {
      const b = badgeRef.current;
      if (!b) return;
      const br = b.getBoundingClientRect();
      const pr = ph.getBoundingClientRect();
      f.classList.remove('lock');
      f.classList.add('morph');
      Object.assign(f.style, { left: `${br.left - pr.left}px`, top: `${br.top - pr.top}px`, width: `${br.width}px`, height: `${br.height}px` });
    }, 800);
    later(() => { setPhase('shown'); f.classList.add('gone'); }, 1300);
    later(() => f.classList.add('hidden'), 1700);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [phase]);

  const ready = phase !== 'checking' && uploadState === 'done'; // Send works as soon as the tick starts

  // ---------- location ----------
  const geo = useGeolocation();
  // Backup: GPS inside the photo (often stripped by the phone; only used when live GPS fails)
  const [photoPos, setPhotoPos] = useState(undefined); // undefined = still reading, null = none
  useEffect(() => {
    let active = true;
    readPhotoLocation(file).then((p) => { if (active) setPhotoPos(p); });
    return () => { active = false; };
  }, [file]);
  // Photo location has no accuracy figure -> accuracy null -> the landmark rule makes it COMPULSORY.
  const usePhoto = !geo.position && !geo.loading && !!photoPos;
  const pos = geo.position || (usePhoto ? { ...photoPos, accuracy: null } : null);
  const posLoading = (geo.loading && !geo.position) || (!geo.position && !geo.loading && photoPos === undefined);
  const [locMode, setLocMode] = useState('auto'); // auto | wrong (citizen said "not the right spot")
  const [street, setStreet] = useState({ key: null, name: null, settled: false });
  const posKey = pos ? `${pos.latitude},${pos.longitude}` : null;

  useEffect(() => {
    if (!pos) return undefined;
    let active = true;
    const key = posKey;
    setStreet({ key, name: null, settled: false });
    const giveUp = setTimeout(() => {
      if (active) setStreet((s) => (s.key === key ? { ...s, settled: true } : s));
    }, STREET_WAIT_MS);
    lookupStreetName(pos.latitude, pos.longitude).then((name) => {
      if (active) setStreet({ key, name, settled: true });
    });
    return () => { active = false; clearTimeout(giveUp); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [posKey]);

  const streetSettled = street.key === posKey && street.settled;
  const finding = posLoading || (!!pos && locMode === 'auto' && !streetSettled);
  const noFix = !pos && !posLoading;
  const accuracy = pos ? pos.accuracy : null;
  const weak = !!pos && (accuracy === null || accuracy >= LANDMARK_REQUIRED_FROM_M);

  // !!! LANDMARK RULE (see utils/locationRules.js) — accuracy below 50 m: optional (field hidden);
  // 50 m or more, no coordinates, or "not the right spot": COMPULSORY (Send blocked until filled).
  const needLandmark = locMode === 'wrong' || landmarkPolicy(accuracy) === 'required';

  const retryLocation = () => {
    setLocMode('auto');
    geo.retry();
  };

  useEffect(() => { if (noteOpen) noteRef.current?.focus(); }, [noteOpen]);
  const growNote = (el) => {
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight + (el.offsetHeight - el.clientHeight), 180)}px`;
    el.style.overflowY = el.scrollHeight > 180 ? 'auto' : 'hidden';
  };

  // ---------- sending ----------
  const [sending, setSending] = useState(false);
  const [fading, setFading] = useState(false);
  const [step, setStep] = useState(1);
  const [result, setResult] = useState(null);

  const handleSend = async () => {
    if (uploadState === 'error') { setError(null); startUpload(); return; }
    if (!ready || sending) return;
    setError(null);

    if (!PHONE_RE.test(phone.trim())) { setError('Please enter a valid phone number.'); return; }
    if (posLoading) { setError('Still finding your location. One moment…'); return; }
    // LANDMARK RULE enforcement (do not remove): a compulsory landmark must contain real text.
    if (needLandmark && !landmark.trim()) { setError(LANDMARK_REQUIRED_MESSAGE); return; }
    // No coordinates at all -> still sent; the city team finds the spot from the landmark.
    const latitude = pos ? pos.latitude : null;
    const longitude = pos ? pos.longitude : null;
    const noLocation = !pos;
    const id = newId();
    const reference = `TC-${id.replace(/-/g, '').slice(0, 6).toUpperCase()}`;
    const coordsText = noLocation ? 'location pending' : `${latitude.toFixed(5)}, ${longitude.toFixed(5)}${usePhoto ? ' from photo' : ''}`;
    const placeName = street.key === posKey ? street.name : null;
    const lm = landmark.trim();
    const locationName = [placeName, lm ? `near ${lm}` : null].filter(Boolean).join(' · ');
    const base = {
      id,
      reporter_phone: phone.trim(),
      image_url: imageUrlRef.current,
      description: note.trim() || null,
      latitude,
      longitude,
      location_name: locationName ? `${locationName} (${coordsText})` : coordsText,
    };

    setSending(true);
    setStep(1);
    try {
      // Step: Checking the issue (the model has been running since the photo arrived)
      const aiResult = await atLeast(aiPromiseRef.current, STEP_MS);
      const aiLabel = aiResult?.label ?? null;
      const aiConfidence = aiResult?.confidence ?? null;

      // ─── REVIEW NEEDED GATE ─── uncertain AI -> quarantined until an admin classifies it
      const INVALID_LABELS = ['unknown', 'other', null, undefined];
      // Reports without coordinates also go to review (the team has to place them first).
      const needsReview = noLocation ||
        aiConfidence === null || aiConfidence === undefined || aiConfidence < 0.4 || INVALID_LABELS.includes(aiLabel);

      // Step: Locating it on the map
      setStep(2);
      let payload;
      let issueForReceipt;
      if (needsReview) {
        await sleep(STEP_MS);
        // A confident AI result is kept even when only the location is missing.
        const aiSure = aiConfidence >= 0.4 && ['pothole', 'garbage_overflow'].includes(aiLabel);
        const aiType = aiLabel === 'pothole' ? 'Pothole' : 'Garbage Overflow';
        issueForReceipt = aiSure ? aiType : 'Under review';
        payload = {
          ...base,
          issue_type: aiSure ? aiType : 'Other',
          status: 'REVIEW_NEEDED',
          priority_level: 'Low Priority',
          priority_score: 0,
          ai_label: aiLabel,
          ai_confidence: aiConfidence,
          road_type: 'Unknown',
          nearby_hospital_count: 0,
          nearby_police_count: 0,
          nearby_shop_count: 0,
          nearby_risk_score: 0,
        };
      } else {
        let detectedIssueType = 'Other';
        if (aiLabel === 'pothole') detectedIssueType = 'Pothole';
        else if (aiLabel === 'garbage_overflow') detectedIssueType = 'Garbage Overflow';
        issueForReceipt = detectedIssueType;

        const [roadType, nearbyData] = await atLeast(
          Promise.all([detectRoadType(latitude, longitude), getNearbyInsights(latitude, longitude)]),
          STEP_MS
        );
        const priorityInfo = calculatePriority(aiConfidence, detectedIssueType, roadType, new Date(), nearbyData.riskScore);
        payload = {
          ...base,
          issue_type: detectedIssueType,
          status: 'Pending',
          priority_level: priorityInfo.priorityLevel,
          priority_score: priorityInfo.priorityScore,
          issue_severity_score: priorityInfo.severityScore,
          road_importance_score: priorityInfo.roadScore,
          ai_label: aiLabel,
          ai_confidence: aiConfidence,
          road_type: roadType,
        };
        // Only store place counts when the lookup really worked.
        if (!nearbyData.failed) {
          payload.nearby_hospital_count = nearbyData.hospitalCount;
          payload.nearby_police_count = nearbyData.policeCount;
          payload.nearby_shop_count = nearbyData.shopCount;
          payload.nearby_risk_score = nearbyData.riskScore;
        }
      }

      // Keep every model's raw score so the admin can see why the AI decided this.
      payload.ai_scores = aiResult
        ? { reason: aiResult.reason ?? null, scores: aiResult.scores ?? null, models: aiResult.models ?? null, warnings: aiResult.warnings ?? null }
        : { reason: 'ai_unavailable' };

      // Step: Alerting the city team
      setStep(3);
      const insert = async () => {
        let { error: insertError } = await supabase.from('reports').insert([payload]);
        if (insertError && (insertError.message?.includes('column') || insertError.message?.includes('does not exist'))) {
          console.warn('Supabase reports table lacks nearby columns. Retrying insert without them...');
          // eslint-disable-next-line no-unused-vars
          const { nearby_hospital_count, nearby_police_count, nearby_shop_count, nearby_risk_score, ...fallback } = payload;
          ({ error: insertError } = await supabase.from('reports').insert([fallback]));
        }
        if (insertError) throw new Error(`Database error: ${insertError.message}`);
      };
      await atLeast(insert(), 400);

      clearPendingPhoto();
      setResult({ issue: issueForReceipt, reference, noLocation });
      setFading(true); // sending screen fades out over the success screen
      later(() => { setSending(false); setFading(false); }, 450);
    } catch (err) {
      console.error('Submission error:', err);
      setSending(false);
      setError(err.message || 'Sending failed. Please try again.');
    }
  };

  // ---------- render ----------
  const sendLabel = uploadState === 'error' ? 'Try upload again' : ready ? 'Send report' : 'Uploading…';

  const landmarkField = (label) => (
    <div className="float-input-group landmark">
      <input type="text" id="landmark" required autoComplete="off" maxLength={200}
        value={landmark} onChange={(e) => setLandmark(e.target.value)} />
      <label htmlFor="landmark">{label}</label>
    </div>
  );

  let locationBlock;
  if (finding) {
    locationBlock = (
      <div className="loc-card wait" aria-live="polite">
        <span className="lc-ico"><span className="mini-spin" /></span>
        <span className="lc-body"><span className="lc-street">Finding your location…</span></span>
      </div>
    );
  } else if (noFix || locMode === 'wrong') {
    locationBlock = (
      <>
        <div className="loc-card warn">
          <span className="lc-ico"><Pin color="#B45309" /></span>
          <span className="lc-body"><span className="lc-street">{noFix ? 'Location not found' : 'Not the right spot?'}</span></span>
          <button type="button" className="lc-change" onClick={retryLocation}>Try again</button>
        </div>
        {landmarkField('Nearby landmark or street')}
      </>
    );
  } else {
    locationBlock = (
      <>
        <button type="button" className={'loc-card ok' + (weak ? ' weak' : '')} onClick={() => setLocMode('wrong')}>
          <span className="lc-ico"><Pin color={weak ? '#B45309' : '#16a34a'} /></span>
          <span className="lc-body"><span className="lc-street">{street.name || (usePhoto ? 'Location from photo' : 'Location found')}</span></span>
          <span className="lc-change">Change<Chevron /></span>
        </button>
        {needLandmark && landmarkField('Nearby landmark')}
      </>
    );
  }

  return (
    <>
      {result ? (
        <SuccessCard issue={result.issue} reference={result.reference} noLocation={result.noLocation} onAgain={() => navigate('/')} onDone={() => navigate('/')} />
      ) : (
        <div className="screen on rp-confirm">
          <div className="rp-card">
            <div className={'rp-photo' + (phase === 'checking' && uploadState !== 'error' ? ' scanning' : '')} ref={photoRef}>
              <img src={previewUrl} alt="Your photo of the issue" />
              {phase === 'checking' && uploadState !== 'error' && <span className="rp-scan" />}
              <div className="rp-frame hidden" ref={frameRef}>
                <svg viewBox="0 0 40 40" width="40" height="40" aria-hidden="true">
                  <circle cx="20" cy="20" r="18" fill="#16a34a" />
                  <path d="M12 21 L18 27 L29 14" fill="none" stroke="#fff" strokeWidth="4" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
              </div>
              {uploadState === 'error' ? (
                <div className="rp-ai neutral pop" ref={badgeRef}><Tick info /><div className="rp-ai-text"><strong>Upload failed</strong></div></div>
              ) : phase === 'checking' ? (
                <div className="rp-ai checking" ref={badgeRef}>
                  <span className="rp-dots"><i /><i /><i /></span>
                  <div><strong>Uploading your photo…</strong></div>
                </div>
              ) : (
                <div className={'rp-ai found ' + (phase === 'anim' ? 'pending' : 'pop')} ref={badgeRef}>
                  <Tick /><div className="rp-ai-text"><strong>Photo uploaded</strong></div>
                </div>
              )}
              <button type="button" className="rp-retake" onClick={() => navigate('/')}>Retake</button>
            </div>

            <div className="rp-loc">{locationBlock}</div>

            <div className="float-input-group">
              <input type="tel" id="phone" required autoComplete="off" inputMode="tel" maxLength={20}
                value={phone} onChange={(e) => setPhone(e.target.value)} />
              <label htmlFor="phone">Phone number</label>
            </div>

            {!noteOpen ? (
              <button type="button" className="note-add" onClick={() => setNoteOpen(true)}>
                <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><path d="M12 5v14M5 12h14" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" /></svg>
                Add a note (optional)
              </button>
            ) : (
              <div className="float-input-group note-group">
                <textarea id="note" rows={1} required autoComplete="off" maxLength={2000} ref={noteRef}
                  value={note} onChange={(e) => { setNote(e.target.value); growNote(e.target); }} />
                <label htmlFor="note">Note (optional)</label>
              </div>
            )}

            {error && <p className="rp-error" role="alert" style={{ margin: '12px 16px 0' }}>{error}</p>}
          </div>
          <div className="rp-send-bar">
            <button type="button" className="rp-send" disabled={!ready && uploadState !== 'error'} onClick={handleSend}>
              {sendLabel}
            </button>
          </div>
        </div>
      )}

      {sending && (
        <div className={'rp-overlay' + (fading ? ' fade-out' : '')} aria-live="polite">
          <div className="rp-overlay-card">
            <div className="rr-wrap"><RoadRoller /></div>
            <h2>Sending your report</h2>
            <ul>
              {STEPS.map((s, k) => (
                <li key={s} className={k < step ? 'done' : k === step ? 'active' : ''}>
                  <span className="rp-step-dot">{k < step ? '✓' : ''}</span>{s}
                </li>
              ))}
            </ul>
            <p className="rp-hint">First report of the day can take a few seconds.</p>
          </div>
        </div>
      )}
    </>
  );
}
