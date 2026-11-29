// src/components/SuccessCard.jsx
// The "Report sent" screen (animated tick + receipt).
import React from 'react';

export default function SuccessCard({ issue, reference, noLocation, onAgain, onDone }) {
  return (
    <div className="screen on success-container">
      <div className="success-card">
        <div className="tick-wrap">
          <span className="tick-ring ring-a" />
          <span className="tick-ring ring-b" />
          <svg className="tick-svg" viewBox="0 0 120 120" aria-hidden="true">
            <circle className="tick-disc" cx="60" cy="60" r="54" />
            <path className="tick-mark" d="M36 62 L54 80 L86 44" />
          </svg>
        </div>
        <h1 className="success-title">Report sent</h1>
        <p className="success-message">
          {noLocation
            ? 'Thank you. We couldn’t get your location, so our team will find the spot using your landmark.'
            : 'Thank you for helping your city. The right team has been alerted.'}
        </p>
        {(issue || reference) && (
          <div className="receipt">
            {issue && <div className="receipt-row"><span>Issue</span><strong>{issue}</strong></div>}
            {reference && <div className="receipt-row"><span>Reference</span><strong className="mono">{reference}</strong></div>}
            <div className="receipt-row"><span>Status</span><strong className="pill">Received</strong></div>
          </div>
        )}
        <div className="success-buttons">
          <button type="button" className="btn-primary" onClick={onAgain}>Report another</button>
          <button type="button" className="btn-link" onClick={onDone}>Done</button>
        </div>
      </div>
    </div>
  );
}
