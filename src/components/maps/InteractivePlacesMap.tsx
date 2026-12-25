'use client';

import React, { useEffect, useRef, useState } from 'react';
import { AlertCircle, Loader2, Map as MapIcon } from 'lucide-react';
import type { LocalPlaceResult } from '@/lib/places/local-discovery';

/* eslint-disable @typescript-eslint/no-explicit-any */
declare global {
  interface Window {
    google?: any;
    gm_authFailure?: () => void;
    __sonicforgeMapsPromise?: Promise<boolean>;
  }
}

export interface BrowserMapsConfig {
  mapsEnabled: boolean;
  browserApiKey: string | null;
}

export async function fetchBrowserMapsConfig(): Promise<BrowserMapsConfig> {
  try {
    const res = await fetch('/api/maps/config', { cache: 'no-store' });
    if (!res.ok) return { mapsEnabled: false, browserApiKey: null };
    return (await res.json()) as BrowserMapsConfig;
  } catch {
    return { mapsEnabled: false, browserApiKey: null };
  }
}

export function loadGoogleMapsScript(apiKey: string): Promise<boolean> {
  if (typeof window === 'undefined' || !apiKey) return Promise.resolve(false);
  if (window.google?.maps?.importLibrary || window.google?.maps?.Map) {
    return Promise.resolve(true);
  }
  if (window.__sonicforgeMapsPromise) return window.__sonicforgeMapsPromise;

  window.__sonicforgeMapsPromise = new Promise<boolean>((resolve) => {
    let settled = false;
    const finish = (ok: boolean) => {
      if (settled) return;
      settled = true;
      resolve(ok);
    };

    const prevAuthFail = window.gm_authFailure;
    window.gm_authFailure = () => {
      if (typeof prevAuthFail === 'function') prevAuthFail();
      finish(false);
    };

    const existing = document.getElementById('sonicforge-google-maps-js');
    if (existing) {
      existing.addEventListener('load', () => finish(Boolean(window.google?.maps)));
      existing.addEventListener('error', () => finish(false));
      return;
    }

    const script = document.createElement('script');
    script.id = 'sonicforge-google-maps-js';
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(
      apiKey
    )}&libraries=places&v=weekly`;
    script.async = true;
    script.defer = true;
    script.onload = () => {
      // Allow gm_authFailure async callback a moment if key/referrer is invalid
      setTimeout(() => {
        finish(Boolean(window.google?.maps));
      }, 250);
    };
    script.onerror = () => finish(false);
    document.head.appendChild(script);
  });

  return window.__sonicforgeMapsPromise;
}

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return Number((2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))).toFixed(1));
}

/**
 * Queries Google Places in the browser via Maps JS SDK using the HTTP-referrer-restricted
 * GOOGLE_MAPS_BROWSER_KEY. Returns null cleanly if Places Library fails or is restricted,
 * so the caller can fall back seamlessly to server/OSM discovery.
 */
export async function searchGooglePlacesInBrowser(params: {
  apiKey: string;
  textQuery: string;
  lat?: number;
  lon?: number;
  categoryLabel: string;
}): Promise<{ results: LocalPlaceResult[]; centerLat?: number; centerLon?: number } | null> {
  const loaded = await loadGoogleMapsScript(params.apiKey);
  if (!loaded || !window.google?.maps) return null;

  try {
    const placesLib = window.google.maps.importLibrary
      ? await window.google.maps.importLibrary('places')
      : window.google.maps.places;

    let biasLat = params.lat;
    let biasLon = params.lon;

    // Try Places API (New) Place.searchByText when enabled
    if (placesLib?.Place?.searchByText) {
      const request: Record<string, unknown> = {
        textQuery: params.textQuery,
        fields: [
          'id',
          'displayName',
          'formattedAddress',
          'location',
          'rating',
          'userRatingCount',
          'nationalPhoneNumber',
          'websiteURI',
          'googleMapsURI',
        ],
        maxResultCount: 10,
      };
      if (typeof biasLat === 'number' && typeof biasLon === 'number') {
        request.locationBias = {
          center: { lat: biasLat, lng: biasLon },
          radius: 12000,
        };
      }

      const { places } = await placesLib.Place.searchByText(request);
      if (Array.isArray(places) && places.length > 0) {
        const mapped: LocalPlaceResult[] = places.map((p: any, idx: number) => {
          const pLat = typeof p.location?.lat === 'function' ? p.location.lat() : p.location?.lat;
          const pLon = typeof p.location?.lng === 'function' ? p.location.lng() : p.location?.lng;
          if (typeof biasLat !== 'number' && typeof pLat === 'number') biasLat = pLat;
          if (typeof biasLon !== 'number' && typeof pLon === 'number') biasLon = pLon;
          const dist =
            typeof params.lat === 'number' &&
            typeof params.lon === 'number' &&
            typeof pLat === 'number' &&
            typeof pLon === 'number'
              ? haversineKm(params.lat, params.lon, pLat, pLon)
              : undefined;

          return {
            id: p.id || `gmaps-js-${idx}`,
            name: p.displayName || 'Unnamed Listing',
            categoryLabel: params.categoryLabel,
            address: p.formattedAddress || 'Address not published',
            lat: typeof pLat === 'number' ? pLat : undefined,
            lon: typeof pLon === 'number' ? pLon : undefined,
            distanceKm: dist,
            phone: p.nationalPhoneNumber || undefined,
            website: p.websiteURI || undefined,
            rating: typeof p.rating === 'number' ? p.rating : undefined,
            reviewCount: typeof p.userRatingCount === 'number' ? p.userRatingCount : undefined,
            ratingSource: typeof p.rating === 'number' ? 'Google Places' : undefined,
            mapUrl:
              p.googleMapsURI ||
              `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                `${p.displayName || ''} ${p.formattedAddress || ''}`
              )}`,
            source: 'Google Places',
          };
        });
        return { results: mapped, centerLat: biasLat, centerLon: biasLon };
      }
    }
    return null;
  } catch {
    return null;
  }
}

export function InteractivePlacesMap({
  apiKey,
  places,
  selectedId,
  onSelectPlace,
  defaultCenter = { lat: 22.5726, lng: 88.3639 },
}: {
  apiKey: string | null;
  places: LocalPlaceResult[];
  selectedId?: string | null;
  onSelectPlace?: (id: string) => void;
  defaultCenter?: { lat: number; lng: number };
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<any>(null);
  const markersRef = useRef<any[]>([]);
  const infoWindowRef = useRef<any>(null);

  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'unavailable'>('idle');
  const [mapNotice, setMapNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!apiKey) {
      setStatus('unavailable');
      return;
    }

    let cancelled = false;
    setStatus('loading');
    setMapNotice(null);

    loadGoogleMapsScript(apiKey).then(async (ok) => {
      if (cancelled) return;
      if (!ok || !containerRef.current || !window.google?.maps) {
        setStatus('unavailable');
        setMapNotice(
          'Google Maps JavaScript API could not authorize on this origin or API key. Directory results below remain active.'
        );
        return;
      }

      try {
        const mapsLib = window.google.maps.importLibrary
          ? await window.google.maps.importLibrary('maps')
          : window.google.maps;
        const MapCtor = mapsLib?.Map || window.google.maps.Map;
        if (!MapCtor) {
          setStatus('unavailable');
          return;
        }

        if (!mapRef.current) {
          mapRef.current = new MapCtor(containerRef.current, {
            center: defaultCenter,
            zoom: 12,
            mapTypeControl: false,
            streetViewControl: false,
            fullscreenControl: true,
          });
          infoWindowRef.current = new window.google.maps.InfoWindow();
        }
        setStatus('ready');
      } catch {
        setStatus('unavailable');
        setMapNotice('Unable to initialize interactive Google Map canvas right now.');
      }
    });

    return () => {
      cancelled = true;
    };
  }, [apiKey, defaultCenter]);

  useEffect(() => {
    if (status !== 'ready' || !mapRef.current || !window.google?.maps) return;

    // Clear previous markers
    markersRef.current.forEach((m) => m.setMap(null));
    markersRef.current = [];

    const mappable = places.filter(
      (p) => typeof p.lat === 'number' && typeof p.lon === 'number'
    );
    if (mappable.length === 0) return;

    const bounds = new window.google.maps.LatLngBounds();

    mappable.forEach((place) => {
      const pos = { lat: place.lat!, lng: place.lon! };
      bounds.extend(pos);

      const marker = new window.google.maps.Marker({
        position: pos,
        map: mapRef.current,
        title: place.name,
      });

      const openPopup = () => {
        if (!infoWindowRef.current) return;
        const esc = (s: string) =>
          s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
        infoWindowRef.current.setContent(`
          <div style="color:#111;max-width:240px;font-family:sans-serif;font-size:12px;line-height:1.4">
            <strong>${esc(place.name)}</strong><br/>
            <span style="color:#555">${esc(place.address)}</span><br/>
            ${place.phone ? `<div style="margin-top:4px">Tel: ${esc(place.phone)}</div>` : ''}
            <div style="margin-top:6px">
              <a href="${esc(place.mapUrl)}" target="_blank" rel="noopener noreferrer" style="color:#7c3aed;font-weight:700">Open in Maps ↗</a>
            </div>
          </div>
        `);
        infoWindowRef.current.open({ anchor: marker, map: mapRef.current });
      };

      marker.addListener('click', () => {
        openPopup();
        onSelectPlace?.(place.id);
      });

      if (selectedId && place.id === selectedId) {
        openPopup();
        mapRef.current.panTo(pos);
      }

      markersRef.current.push(marker);
    });

    if (!selectedId) {
      if (mappable.length === 1) {
        mapRef.current.setCenter({ lat: mappable[0].lat!, lng: mappable[0].lon! });
        mapRef.current.setZoom(14);
      } else {
        mapRef.current.fitBounds(bounds, 48);
      }
    }
  }, [places, selectedId, status, onSelectPlace]);

  if (!apiKey) {
    return null;
  }

  return (
    <div className="glass-panel rounded-3xl overflow-hidden border border-plum-700/15 dark:border-white/10">
      <div className="px-5 py-3 border-b border-plum-700/10 dark:border-white/10 flex flex-wrap items-center justify-between gap-2 text-xs">
        <div className="flex items-center gap-2 font-extrabold text-charcoal-900 dark:text-white">
          <MapIcon className="w-4 h-4 text-champagne-500" />
          <span>Interactive Google Map</span>
        </div>
        <span className="text-[11px] text-muted">
          {places.filter((p) => typeof p.lat === 'number').length} pinned locations
        </span>
      </div>

      {status === 'unavailable' ? (
        <div className="p-5 text-xs text-amber-800 dark:text-amber-200 bg-amber-500/10 flex items-start gap-2">
          <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-500" />
          <span>
            {mapNotice ||
              'Interactive Google Map is unavailable (check Maps JavaScript API & HTTP referrer allowlist in Google Cloud Console).'}
          </span>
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
