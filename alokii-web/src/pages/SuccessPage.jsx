// src/pages/SuccessPage.jsx
// The success screen normally appears inside ReportPage right after sending.
// This route keeps /success working (e.g. a refresh); without report details it goes home.
import React from 'react';
import { Navigate, useLocation, useNavigate } from 'react-router-dom';
import SuccessCard from '../components/SuccessCard';

export default function SuccessPage() {
  const navigate = useNavigate();
  const { state } = useLocation();
  if (!state || !state.reference) return <Navigate to="/" replace />;
  return (
    <SuccessCard
      issue={state.issue}
      reference={state.reference}
      onAgain={() => navigate('/')}
      onDone={() => navigate('/')}
    />
  );
}
