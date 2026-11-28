// src/hooks/useGeolocation.js
import { useState, useEffect, useCallback } from 'react';

/**
 * Current position with the phone's accuracy radius (metres).
 * position = { latitude, longitude, accuracy } | null
 * retry() asks the phone again (used by "Try again").
 */
export default function useGeolocation() {
  const [position, setPosition] = useState(null);
  const [error, setError] = useState(null);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!navigator.geolocation) {
      setError('Geolocation is not supported by this browser.');
      setLoading(false);
      return undefined;
    }
    let active = true;
    setLoading(true);
    setError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (!active) return;
        setPosition({
          latitude: pos.coords.latitude,
          longitude: pos.coords.longitude,
          accuracy: pos.coords.accuracy,
        });
        setLoading(false);
      },
      (err) => {
        if (!active) return;
        setError(err.message || 'Location unavailable');
        setLoading(false);
      },
      // maximumAge 0 on a retry so "Try again" really gets a fresh fix
      { enableHighAccuracy: true, timeout: 15000, maximumAge: attempt ? 0 : 60000 }
    );
    return () => {
      active = false;
    };
  }, [attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);

  return { position, error, loading, retry };
}
