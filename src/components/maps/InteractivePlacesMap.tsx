'use client';

import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, Loader2, Map as MapIcon, RotateCcw } from 'lucide-react';
import type { LocalPlaceResult } from '@/lib/places/local-discovery';
import {
  classifyGoogleMapsErrorText,
  describeGoogleMapsError,
  fetchBrowserMapsConfig,
  loadGoogleMapsScript,
  resetGoogleMapsLoader,
  searchGooglePlacesInBrowser,
  type BrowserMapsConfig,
  type GoogleMapsErrorKind,
  type GoogleMapsLoadOutcome,
} from '@/lib/maps/google-maps-loader';

export {
  describeGoogleMapsError,
  fetchBrowserMapsConfig,
  loadGoogleMapsScript,
  resetGoogleMapsLoader,
  searchGooglePlacesInBrowser,
  type BrowserMapsConfig,
  type GoogleMapsErrorKind,
  type GoogleMapsLoadOutcome,
};

/* eslint-disable @typescript-eslint/no-explicit-any */
function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function InteractivePlacesMap({
  apiKey,
  configLoading = false,
  places,
  selectedId,
  onSelectPlace,
  center,
  defaultLat = 22.5726,
  defaultLon = 88.3639,
  title = 'Interactive Google Map',
}: {
  apiKey: string | null;
  configLoading?: boolean;
  places: LocalPlaceResult[];
  selectedId?: string | null;
  onSelectPlace?: (id: string) => void;
  center?: { lat: number; lon: number } | null;
  defaultLat?: number;
  defaultLon?: number;
  title?: string;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<any>(null);
  const markersRef = useRef<Array<{ id: string; marker: any }>>([]);
  const infoWindowRef = useRef<any>(null);
  const onSelectRef = useRef(onSelectPlace);
  onSelectRef.current = onSelectPlace;

  const [retryToken, setRetryToken] = useState(0);
  const [status, setStatus] = useState<'loading' | 'ready' | 'missing_key' | 'unavailable'>(
    'loading'
  );
  const [mapNotice, setMapNotice] = useState<string | null>(null);

  // Initialize Google Map once per mounted container once config completes and container has non-zero bounds
  useEffect(() => {
    if (configLoading) {
      setStatus('loading');
      return;
    }

    if (!apiKey) {
      setStatus('missing_key');
      setMapNotice(describeGoogleMapsError('missing_key'));
      return;
    }

    let cancelled = false;
    let resizeObserver: ResizeObserver | null = null;

    setStatus('loading');
    setMapNotice(null);

    const mountMapWhenSized = async () => {
      const outcome = await loadGoogleMapsScript(apiKey);
      if (cancelled) return;

      if (!outcome.ok || !window.google?.maps) {
        setStatus('unavailable');
        setMapNotice(outcome.errorMessage || describeGoogleMapsError(outcome.errorKind));
        return;
      }

      const initInstance = async () => {
        if (cancelled || !containerRef.current || mapRef.current) return;
        const rect = containerRef.current.getBoundingClientRect();
        if (rect.width === 0 || rect.height === 0) return;

        try {
          const mapsLib = window.google.maps.importLibrary
            ? await window.google.maps.importLibrary('maps')
            : window.google.maps;
          if (cancelled || !containerRef.current || mapRef.current) return;

          const MapCtor = mapsLib?.Map || window.google.maps.Map;
          if (!MapCtor) {
            setStatus('unavailable');
            setMapNotice(describeGoogleMapsError('api_disabled'));
            return;
          }

          mapRef.current = new MapCtor(containerRef.current, {
            center: { lat: defaultLat, lng: defaultLon },
            zoom: 12,
            mapTypeControl: false,
            streetViewControl: false,
            fullscreenControl: true,
          });
          infoWindowRef.current = new window.google.maps.InfoWindow();

          const sharedState = window.__sonicforgeGoogleMapsState;
          if (sharedState?.lastErrorCode) {
            setStatus('unavailable');
            setMapNotice(describeGoogleMapsError(sharedState.lastErrorCode));
            return;
          }

          setStatus('ready');
        } catch (err) {
          const msg = err instanceof Error ? err.message : String(err || '');
          const kind = classifyGoogleMapsErrorText(msg) || 'auth_failed';
          setStatus('unavailable');
          setMapNotice(describeGoogleMapsError(kind));
        }
      };

      const el = containerRef.current;
      if (!el) return;

      if (el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0) {
        await initInstance();
      }

      if (typeof ResizeObserver !== 'undefined') {
        resizeObserver = new ResizeObserver(() => {
          if (!mapRef.current) {
            void initInstance();
          } else if (window.google?.maps?.event) {
            window.google.maps.event.trigger(mapRef.current, 'resize');
          }
        });
        resizeObserver.observe(el);
      }
    };

    void mountMapWhenSized();

    const prevAuth = window.gm_authFailure;
    window.gm_authFailure = () => {
      if (typeof prevAuth === 'function') prevAuth();
      if (cancelled) return;
      const kind = window.__sonicforgeGoogleMapsState?.lastErrorCode || 'auth_failed';
      setStatus('unavailable');
      setMapNotice(describeGoogleMapsError(kind));
    };

    return () => {
      cancelled = true;
      resizeObserver?.disconnect();
      markersRef.current.forEach(({ marker }) => marker.setMap(null));
      markersRef.current = [];
      if (infoWindowRef.current) {
        try {
          infoWindowRef.current.close();
        } catch {
          // ignore
        }
        infoWindowRef.current = null;
      }
      if (mapRef.current && window.google?.maps?.event) {
        window.google.maps.event.clearInstanceListeners(mapRef.current);
      }
      mapRef.current = null;
    };
  }, [apiKey, configLoading, defaultLat, defaultLon, retryToken]);

  useEffect(() => {
    if (status !== 'ready' || !mapRef.current || !window.google?.maps) return;

    markersRef.current.forEach(({ marker }) => marker.setMap(null));
    markersRef.current = [];

    const mappable = places.filter(
      (p): p is LocalPlaceResult & { lat: number; lon: number } =>
        typeof p.lat === 'number' &&
        Number.isFinite(p.lat) &&
        typeof p.lon === 'number' &&
        Number.isFinite(p.lon)
    );

    if (mappable.length === 0) {
      if (center && Number.isFinite(center.lat) && Number.isFinite(center.lon)) {
        mapRef.current.setCenter({ lat: center.lat, lng: center.lon });
        mapRef.current.setZoom(13);
      }
      return;
    }

    const bounds = new window.google.maps.LatLngBounds();

    mappable.forEach((place, idx) => {
      const pos = { lat: place.lat, lng: place.lon };
      bounds.extend(pos);

      const marker = new window.google.maps.Marker({
        position: pos,
        map: mapRef.current,
        title: place.name,
        label: {
          text: String(idx + 1),
          color: '#ffffff',
          fontSize: '11px',
          fontWeight: 'bold',
        },
      });

      const openPopup = () => {
        if (!infoWindowRef.current || !mapRef.current) return;
        const ratingLine =
          typeof place.rating === 'number'
            ? `<div style="margin-top:4px;font-weight:700;color:#b45309">Rating: ${place.rating.toFixed(1)}${
                place.reviewCount ? ` (${place.reviewCount})` : ''
              } • ${escapeHtml(place.ratingSource || place.source)}</div>`
            : '';

        infoWindowRef.current.setContent(`
          <div style="color:#111827;max-width:250px;font-family:system-ui,sans-serif;font-size:12px;line-height:1.45">
            <strong>${escapeHtml(place.name)}</strong><br/>
            <span style="color:#6d28d9;font-size:11px;font-weight:600">${escapeHtml(
              place.categoryLabel
            )}</span><br/>
            <span style="color:#4b5563">${escapeHtml(place.address)}</span>
            ${place.phone ? `<div style="margin-top:4px">Tel: ${escapeHtml(place.phone)}</div>` : ''}
            ${ratingLine}
            <div style="margin-top:6px">
              <a href="${escapeHtml(
                place.mapUrl
              )}" target="_blank" rel="noopener noreferrer" style="color:#7c3aed;font-weight:700">Open Directions ↗</a>
            </div>
          </div>
        `);
        infoWindowRef.current.open({ anchor: marker, map: mapRef.current });
      };

      marker.addListener('click', () => {
        openPopup();
        onSelectRef.current?.(place.id);
      });

      if (selectedId && place.id === selectedId) {
        openPopup();
        mapRef.current.panTo(pos);
      }

      markersRef.current.push({ id: place.id, marker });
    });

    if (!selectedId) {
      if (mappable.length === 1) {
        mapRef.current.setCenter({ lat: mappable[0].lat, lng: mappable[0].lon });
        mapRef.current.setZoom(14);
      } else {
        mapRef.current.fitBounds(bounds, 48);
      }
    }
  }, [places, selectedId, center, status]);

  const handleRetryMap = () => {
    resetGoogleMapsLoader();
    setRetryToken((n) => n + 1);
  };

  const pinnedCount = places.filter(
    (p) => typeof p.lat === 'number' && Number.isFinite(p.lat) && typeof p.lon === 'number' && Number.isFinite(p.lon)
  ).length;

  return (
    <div className="glass-panel rounded-3xl overflow-hidden border border-plum-700/15 dark:border-white/10">
      <div className="px-5 py-3 border-b border-plum-700/10 dark:border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 font-extrabold text-charcoal-900 dark:text-white">
          <MapIcon className="w-4 h-4 text-champagne-500" />
          <span>{title}</span>
        </div>
        <span className="text-[11px] text-muted">{pinnedCount} pinned locations</span>
      </div>

      {status === 'missing_key' || status === 'unavailable' ? (
        <div className="p-5 text-xs text-amber-800 dark:text-amber-200 bg-amber-500/10 flex flex-wrap items-start justify-between gap-3">
          <div className="flex items-start gap-2 max-w-2xl">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-500" />
            <span>{mapNotice || describeGoogleMapsError('auth_failed')}</span>
          </div>
          {status === 'unavailable' && (
            <button
              type="button"
              onClick={handleRetryMap}
              className="px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-500 text-white font-bold text-[11px] inline-flex items-center gap-1 shrink-0"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Retry Google Map</span>
            </button>
          )}
        </div>
      ) : (
        <div className="relative h-72 sm:h-80 w-full bg-slate-900/10">
          {status === 'loading' && (
            <div className="absolute inset-0 z-10 flex items-center justify-center bg-charcoal-950/30 backdrop-blur-xs text-xs font-bold text-white gap-2">
              <Loader2 className="w-4 h-4 animate-spin text-champagne-400" />
              <span>Loading Google Map...</span>
            </div>
          )}
          <div ref={containerRef} className="w-full h-full" />
        </div>
      )}
    </div>
  );
}
