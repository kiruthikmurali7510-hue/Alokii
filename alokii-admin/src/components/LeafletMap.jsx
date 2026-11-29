// src/components/LeafletMap.jsx
import React, { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import './LeafletMap.css';

const DEFAULT_CENTER = [11.2719, 77.4120];

function buildIcon(m) {
  const type = (m.issue_type || m.issueType || '').toLowerCase();
  const isPothole = type.includes('pothole');
  const isLight = type.includes('streetlight');
  const markerColor = isPothole ? '#ef4444' : isLight ? '#3b82f6' : '#f59e0b';
  const emoji = isPothole ? '🕳️' : isLight ? '💡' : '🗑️';

  const status = (m.status || '').toLowerCase();
  let borderColor = '#eab308'; // Pending
  if (status === 'resolved') borderColor = '#10b981';
  else if (status === 'in-progress' || status === 'in progress') borderColor = '#3b82f6';

  return L.divIcon({
    className: 'custom-map-marker',
    html: `
      <div style="background:${markerColor};width:36px;height:36px;border-radius:50%;
        border:3px solid ${borderColor};box-shadow:0 4px 8px rgba(0,0,0,0.4);display:flex;
        align-items:center;justify-content:center;font-size:18px;position:relative;">
        ${emoji}
        <div style="position:absolute;bottom:-8px;left:50%;transform:translateX(-50%);width:0;height:0;
          border-left:6px solid transparent;border-right:6px solid transparent;
          border-top:8px solid ${markerColor};"></div>
      </div>`,
    iconSize: [36, 44],
    iconAnchor: [18, 44],
  });
}

export default function LeafletMap({ center = DEFAULT_CENTER, zoom = 15, markers = [], onMarkerClick }) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const layerRef = useRef(null);
  const initialViewSet = useRef(false);

  // Create the map once; destroy it on unmount (also safe under React StrictMode).
  useEffect(() => {
    const map = L.map(containerRef.current).setView(center, zoom);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; <a href="https://www.openstreetmap.org/">OpenStreetMap</a> contributors',
      maxZoom: 19,
    }).addTo(map);
    mapRef.current = map;
    layerRef.current = L.layerGroup().addTo(map);
    return () => {
      map.remove();
      mapRef.current = null;
      layerRef.current = null;
      initialViewSet.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Redraw markers whenever the list changes — including when it becomes empty.
  useEffect(() => {
    const map = mapRef.current;
    const layer = layerRef.current;
    if (!map || !layer) return;

    layer.clearLayers();
    const points = [];
    markers.forEach((m) => {
      // Reports sent without a location have no coordinates: keep them off the map
      // (Number(null) would be 0 and drop a pin in the ocean at 0,0).
      if (m.latitude == null || m.longitude == null) return;
      const lat = Number(m.latitude);
      const lng = Number(m.longitude);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return;
      points.push([lat, lng]);
      L.marker([lat, lng], {
        icon: buildIcon(m),
        title: `${m.issue_type || m.issueType || 'Issue'} (${m.status || 'Pending'})`,
      })
        .on('click', () => onMarkerClick && onMarkerClick(m))
        .addTo(layer);
    });

    // Frame the data once, the first time we have points.
    if (!initialViewSet.current && points.length) {
      map.fitBounds(L.latLngBounds(points), { padding: [40, 40], maxZoom: Math.max(zoom, 15) });
      initialViewSet.current = true;
    }
  }, [markers, onMarkerClick, zoom]);

  return <div className="leaflet-container" ref={containerRef} />;
}
