'use client';

import React, { useEffect, useRef, useState } from 'react';
import { Map as MapIcon, RotateCcw } from 'lucide-react';
import type * as LeafletNS from 'leaflet';
import 'leaflet/dist/leaflet.css';
import type { LocalPlaceResult } from '@/lib/places/local-discovery';

/**
 * Replaceable tile provider configuration.
 * Public OSM standard tiles adhere to OpenStreetMap tile usage policy for low-volume
 * interactive map display; swap `url` & `attribution` here if a hosted provider is introduced.
 */
export const DEFAULT_TILE_PROVIDER = {
  url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  maxZoom: 19,
  name: 'OpenStreetMap',
};

function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function createPinIcon(L: typeof LeafletNS, label: string, selected: boolean): LeafletNS.DivIcon {
  const bg = selected
    ? 'linear-gradient(135deg, #f59e0b, #ea580c)'
    : 'linear-gradient(135deg, #7c3aed, #d97706)';
  const scale = selected ? 'transform: scale(1.15); box-shadow: 0 0 0 3px rgba(251,191,36,0.45), 0 6px 14px rgba(0,0,0,0.4);' : 'box-shadow: 0 4px 10px rgba(0,0,0,0.35);';

  return L.divIcon({
    className: 'sonicforge-leaflet-pin',
    iconSize: [28, 28],
    iconAnchor: [14, 28],
    popupAnchor: [0, -26],
    html: `<div style="width:28px;height:28px;border-radius:9999px 9999px 9999px 4px;transform-origin:bottom left;background:${bg};color:#fff;font-weight:800;font-size:11px;display:flex;align-items:center;justify-content:center;border:2px solid #fff;${scale}">${escapeHtml(label)}</div>`,
  });
}

export function LeafletPlacesMap({
  places,
  selectedId,
  onSelectPlace,
  center,
  defaultCenter = { lat: 22.5726, lon: 88.3639 },
  title = 'Interactive Map',
}: {
  places: LocalPlaceResult[];
  selectedId?: string | null;
  onSelectPlace?: (id: string) => void;
  center?: { lat: number; lon: number } | null;
  defaultCenter?: { lat: number; lon: number };
  title?: string;
}) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const leafletRef = useRef<typeof LeafletNS | null>(null);
  const mapRef = useRef<LeafletNS.Map | null>(null);
  const markersLayerRef = useRef<LeafletNS.LayerGroup | null>(null);
  const markerByIdRef = useRef<Map<string, LeafletNS.Marker>>(new Map());
  const onSelectRef = useRef(onSelectPlace);
  onSelectRef.current = onSelectPlace;

  const [mapReady, setMapReady] = useState(false);

  // Initialize Leaflet strictly on client & guard against duplicate initialization
  useEffect(() => {
    let cancelled = false;
    let resizeObserver: ResizeObserver | null = null;
    const containerEl = containerRef.current;

    if (!containerEl || typeof window === 'undefined') return;

    import('leaflet').then((mod) => {
      if (cancelled || !containerRef.current || mapRef.current) return;
      const L = (mod.default || mod) as typeof LeafletNS;
      leafletRef.current = L;

      const startLat = center?.lat ?? defaultCenter.lat;
      const startLon = center?.lon ?? defaultCenter.lon;

      const map = L.map(containerRef.current, {
        center: [startLat, startLon],
        zoom: 12,
        zoomControl: true,
        attributionControl: true,
      });

      L.tileLayer(DEFAULT_TILE_PROVIDER.url, {
        attribution: DEFAULT_TILE_PROVIDER.attribution,
        maxZoom: DEFAULT_TILE_PROVIDER.maxZoom,
      }).addTo(map);

      const markersLayer = L.layerGroup().addTo(map);

      mapRef.current = map;
      markersLayerRef.current = markersLayer;
      setMapReady(true);

      // Handle initially hidden tabs / conditional containers / window resizes
      setTimeout(() => {
        if (!cancelled && mapRef.current) {
          mapRef.current.invalidateSize();
        }
      }, 150);

      if (typeof ResizeObserver !== 'undefined') {
        resizeObserver = new ResizeObserver(() => {
          mapRef.current?.invalidateSize();
        });
        resizeObserver.observe(containerRef.current);
      }
    });

    return () => {
      cancelled = true;
      resizeObserver?.disconnect();
      markerByIdRef.current.clear();
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
      markersLayerRef.current = null;
      setMapReady(false);
    };
    // Initialize map canvas once per mount; center/places updates are handled cleanly below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Re-render markers cleanly whenever search results or selection change (no duplicate/stale pins)
  useEffect(() => {
    const L = leafletRef.current;
    const map = mapRef.current;
    const layer = markersLayerRef.current;
    if (!mapReady || !L || !map || !layer) return;

    layer.clearLayers();
    markerByIdRef.current.clear();

    const mappable = places.filter(
      (p): p is LocalPlaceResult & { lat: number; lon: number } =>
        typeof p.lat === 'number' && Number.isFinite(p.lat) && typeof p.lon === 'number' && Number.isFinite(p.lon)
    );

    if (mappable.length === 0) {
      if (center && Number.isFinite(center.lat) && Number.isFinite(center.lon)) {
        map.setView([center.lat, center.lon], 13, { animate: true });
      }
      return;
    }

    const bounds = L.latLngBounds([]);

    mappable.forEach((place, index) => {
      const latLng: [number, number] = [place.lat, place.lon];
      bounds.extend(latLng);

      const isSelected = selectedId === place.id;
      const marker = L.marker(latLng, {
        icon: createPinIcon(L, String(index + 1), isSelected),
        title: place.name,
      });

      const ratingLine =
        typeof place.rating === 'number'
          ? `<div style="margin-top:4px;font-weight:700;color:#b45309">Rating: ${place.rating.toFixed(1)}${
              place.reviewCount ? ` (${place.reviewCount})` : ''
            } • ${escapeHtml(place.ratingSource || place.source)}</div>`
          : '';

      const phoneLine = place.phone
        ? `<div style="margin-top:3px">Tel: ${escapeHtml(place.phone)}</div>`
        : '';

      const popupHtml = `
        <div style="min-width:180px;max-width:250px;font-family:system-ui,sans-serif;font-size:12px;line-height:1.45;color:#111827">
          <div style="font-weight:800;font-size:13px">${escapeHtml(place.name)}</div>
          <div style="color:#6d28d9;font-size:11px;font-weight:600;margin-top:1px">${escapeHtml(place.categoryLabel)}</div>
          <div style="color:#4b5563;margin-top:4px">${escapeHtml(place.address)}</div>
          ${phoneLine}
          ${ratingLine}
          <div style="margin-top:6px;display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:11px">
            <span style="color:#6b7280">Source: ${escapeHtml(place.source)}</span>
            <a href="${escapeHtml(place.mapUrl)}" target="_blank" rel="noopener noreferrer" style="color:#7c3aed;font-weight:700;text-decoration:underline">Directions ↗</a>
          </div>
        </div>
      `;

      marker.bindPopup(popupHtml);
      marker.on('click', () => {
        onSelectRef.current?.(place.id);
      });

      marker.addTo(layer);
      markerByIdRef.current.set(place.id, marker);
    });

    if (selectedId && markerByIdRef.current.has(selectedId)) {
      const targetMarker = markerByIdRef.current.get(selectedId)!;
      map.panTo(targetMarker.getLatLng(), { animate: true });
      targetMarker.openPopup();
    } else if (mappable.length === 1) {
      map.setView([mappable[0].lat, mappable[0].lon], 15, { animate: true });
    } else if (bounds.isValid()) {
      map.fitBounds(bounds, { padding: [36, 36], maxZoom: 15 });
    }
  }, [places, selectedId, center, mapReady]);

  const handleRecenter = () => {
    const L = leafletRef.current;
    const map = mapRef.current;
    if (!L || !map) return;

    const mappable = places.filter(
      (p) => typeof p.lat === 'number' && Number.isFinite(p.lat) && typeof p.lon === 'number' && Number.isFinite(p.lon)
    );
    if (mappable.length > 0) {
      const bounds = L.latLngBounds(mappable.map((p) => [p.lat!, p.lon!] as [number, number]));
      if (bounds.isValid()) {
        map.fitBounds(bounds, { padding: [36, 36], maxZoom: 15 });
        return;
      }
    }
    const targetLat = center?.lat ?? defaultCenter.lat;
    const targetLon = center?.lon ?? defaultCenter.lon;
    map.setView([targetLat, targetLon], 12, { animate: true });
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
          <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
            Leaflet + OpenStreetMap
          </span>
        </div>

        <div className="flex items-center gap-3">
          <span className="text-[11px] text-muted">{pinnedCount} pinned locations</span>
          <button
            type="button"
            onClick={handleRecenter}
            className="px-2.5 py-1 rounded-lg bg-cream-100 dark:bg-charcoal-800 hover:bg-champagne-400/20 text-[11px] font-bold text-charcoal-900 dark:text-lavender-100 inline-flex items-center gap-1"
            title="Fit map to markers"
          >
            <RotateCcw className="w-3 h-3" />
            <span>Reset View</span>
          </button>
        </div>
      </div>

      {/* Guaranteed non-zero height container for Leaflet canvas + unobscured attribution */}
      <div className="relative h-[320px] sm:h-[380px] w-full bg-slate-100 dark:bg-charcoal-950 z-0">
        <div ref={containerRef} className="w-full h-full z-0" />
      </div>
    </div>
  );
}
