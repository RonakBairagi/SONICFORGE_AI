'use client';

import React, { useEffect, useState } from 'react';
import {
  MapPin,
  Search,
  Navigation,
  Phone,
  Globe,
  Clock,
  Star,
  ExternalLink,
  Loader2,
  AlertCircle,
  Music2,
  Sparkles,
  RotateCcw,
} from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import type { LocalPlaceResult } from '@/lib/places/local-discovery';
import {
  fetchBrowserMapsConfig,
  InteractivePlacesMap,
  searchGooglePlacesInBrowser,
} from '@/components/maps/InteractivePlacesMap';

const PREFERENCES = [
  { id: 'all', label: 'All Singing & Music Academies' },
  { id: 'beginner', label: 'Beginner Singing Lessons' },
  { id: 'classical', label: 'Classical Vocal Training' },
  { id: 'contemporary', label: 'Contemporary Singing' },
  { id: 'coaching', label: 'Vocal Coaching' },
];

const PREFERENCE_QUERIES: Record<string, string> = {
  all: 'singing classes and music academy',
  beginner: 'beginner singing lessons vocal academy',
  classical: 'Indian classical vocal training music school',
  contemporary: 'contemporary singing vocal coach',
  coaching: 'vocal coach voice training',
};

export default function VocalClassFinderPage() {
  const [locationInput, setLocationInput] = useState('');
  const [preference, setPreference] = useState('all');
  const [assistInput, setAssistInput] = useState('');
  const [assistLoading, setAssistLoading] = useState(false);
  const [assistNote, setAssistNote] = useState<string | null>(null);

  const [browserMapsKey, setBrowserMapsKey] = useState<string | null>(null);
  const [mapsConfigLoading, setMapsConfigLoading] = useState(true);
  const [resolvedCenter, setResolvedCenter] = useState<{ lat: number; lon: number } | null>(null);
  const [lastSearchPayload, setLastSearchPayload] = useState<{ location?: string; lat?: number; lon?: number } | null>(null);
  const [selectedPlaceId, setSelectedPlaceId] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [providerUsed, setProviderUsed] = useState<string | null>(null);
  const [resolvedLocation, setResolvedLocation] = useState<string | null>(null);
  const [results, setResults] = useState<LocalPlaceResult[]>([]);
  const [hasSearched, setHasSearched] = useState(false);

  useEffect(() => {
    let active = true;
    fetchBrowserMapsConfig()
      .then((cfg) => {
        if (active) setBrowserMapsKey(cfg.browserApiKey);
      })
      .finally(() => {
        if (active) setMapsConfigLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const runSearch = async (payload: {
    location?: string;
    lat?: number;
    lon?: number;
    prefOverride?: string;
    customGoogleQuery?: string;
  }) => {
    if (loading) return;
    const activePref = payload.prefOverride || preference;
    setLoading(true);
    setErrorMsg(null);
    setNotice(null);
    setSelectedPlaceId(null);
    setLastSearchPayload({ location: payload.location, lat: payload.lat, lon: payload.lon });
    setHasSearched(true);

    try {
      // 1. If Google Maps JavaScript + Places API is authorized, search Google Places first
      if (browserMapsKey) {
        const textQuery =
          payload.customGoogleQuery ||
          (payload.location?.trim()
            ? `${PREFERENCE_QUERIES[activePref] || PREFERENCE_QUERIES.all} in ${payload.location.trim()}`
            : PREFERENCE_QUERIES[activePref] || PREFERENCE_QUERIES.all);

        const gRes = await searchGooglePlacesInBrowser({
          apiKey: browserMapsKey,
          textQuery,
          lat: payload.lat,
          lon: payload.lon,
          categoryLabel: 'Vocal / Music Academy',
        });

        if (gRes && gRes.results.length > 0) {
          setResults(gRes.results);
          setProviderUsed('Google Places');
          setResolvedLocation(payload.location?.trim() || 'Shared Coordinates');
          if (typeof gRes.centerLat === 'number' && typeof gRes.centerLon === 'number') {
            setResolvedCenter({ lat: gRes.centerLat, lon: gRes.centerLon });
          }
          return;
        }
      }

      // 2. Fallback to server-side Places / OpenStreetMap directory
      const res = await fetch('/api/places/vocal-classes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          location: payload.location,
          lat: payload.lat,
          lon: payload.lon,
          preference: activePref,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || `Search failed (HTTP ${res.status})`);
      }
      setResults(Array.isArray(data.results) ? data.results : []);
      setProviderUsed(data.providerUsed || 'OpenStreetMap');
      setResolvedLocation(data.resolvedLocationLabel || null);
      setResolvedCenter(data.resolvedCenter || null);
      if (data.notice) setNotice(data.notice);
    } catch (err) {
      setResults([]);
      setErrorMsg(err instanceof Error ? err.message : 'Unable to search nearby vocal classes.');
    } finally {
      setLoading(false);
    }
  };

  const handleGeminiAssist = async () => {
    const q = assistInput.trim();
    if (!q && !locationInput.trim()) return;
    setAssistLoading(true);
    setAssistNote(null);
    try {
      const res = await fetch('/api/places/assist', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          naturalQuery: q,
          location: locationInput.trim(),
          preference,
        }),
      });
      const data = await res.json();
      if (data.ok) {
        const nextLoc = data.extractedLocation || locationInput.trim();
        const nextPref = data.suggestedPreference || preference;
        if (nextLoc) setLocationInput(nextLoc);
        if (nextPref) setPreference(nextPref);
        if (data.searchAdvice) setAssistNote(data.searchAdvice);
        if (nextLoc) {
          await runSearch({
            location: nextLoc,
            prefOverride: nextPref,
            customGoogleQuery: data.googlePlacesQuery
              ? `${data.googlePlacesQuery} in ${nextLoc}`
              : undefined,
          });
        }
      }
    } catch {
      setAssistNote('Search assistant temporarily unavailable; use the manual location search below.');
    } finally {
      setAssistLoading(false);
    }
  };

  const handleUseBrowserLocation = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setErrorMsg('Browser geolocation is unavailable. Enter your city or neighbourhood above.');
      return;
    }

    setLoading(true);
    setErrorMsg(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        runSearch({
          lat: pos.coords.latitude,
          lon: pos.coords.longitude,
        });
      },
      (geoErr) => {
        setLoading(false);
        if (geoErr.code === geoErr.PERMISSION_DENIED) {
          setErrorMsg(
            'Location permission was denied. You can still enter any city or locality manually above (e.g. "Kolkata" or "Bengaluru").'
          );
        } else {
          setErrorMsg('Unable to retrieve GPS coordinates. Enter your city or locality manually.');
        }
      },
      { timeout: 8000 }
    );
  };

  return (
    <AppShell>
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Header Hero */}
        <div className="relative rounded-3xl glass-panel-elevated p-6 sm:p-8 overflow-hidden">
          <div className="relative z-10 max-w-3xl space-y-2.5">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-champagne-400/15 border border-champagne-400/30 text-champagne-700 dark:text-champagne-300 text-xs font-bold">
              <MapPin className="w-3.5 h-3.5" />
              Interactive Map &amp; Academy Directory • Zero Fabricated Reviews
            </span>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-charcoal-900 dark:text-white">
              Vocal Class Finder
            </h1>
            <p className="text-sm text-muted leading-relaxed">
              Discover nearby singing teachers, vocal coaches, and music academies on an interactive map. Enter your city manually or opt in to share your location—reviews and contacts are shown strictly from their source.
            </p>
          </div>
        </div>

        {/* Optional Gemini Search Intent Helper */}
        <div className="glass-panel rounded-3xl p-5 space-y-3 border border-champagne-400/20">
          <div className="flex items-center gap-2 text-xs font-extrabold text-charcoal-900 dark:text-white">
            <Sparkles className="w-4 h-4 text-champagne-500" />
            <span>Describe What You Want to Learn (Gemini Search Helper)</span>
          </div>
          <div className="flex flex-col sm:flex-row gap-2.5">
            <input
              type="text"
              value={assistInput}
              onChange={(e) => setAssistInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleGeminiAssist();
              }}
              placeholder='e.g. "I am a beginner looking for Hindustani classical singing classes near Salt Lake Kolkata"'
              className="flex-1 px-4 py-2.5 rounded-2xl bg-white/80 dark:bg-charcoal-950/70 border border-plum-700/20 dark:border-white/10 text-xs text-charcoal-900 dark:text-white"
            />
            <button
              type="button"
              disabled={assistLoading || (!assistInput.trim() && !locationInput.trim())}
              onClick={handleGeminiAssist}
              className="px-4 py-2.5 rounded-2xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-extrabold inline-flex items-center justify-center gap-1.5 disabled:opacity-50 shrink-0"
            >
              {assistLoading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
              <span>Understand &amp; Search</span>
            </button>
          </div>
          {assistNote && (
            <p className="text-[11px] text-charcoal-800 dark:text-lavender-200 bg-indigo-500/10 border border-indigo-500/20 p-3 rounded-xl leading-relaxed">
              {assistNote}
            </p>
          )}
        </div>

        {/* Location Search Panel */}
        <div className="glass-panel rounded-3xl p-6 space-y-4">
          <div className="flex flex-col md:flex-row gap-3">
            <input
              type="text"
              value={locationInput}
              onChange={(e) => setLocationInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') runSearch({ location: locationInput });
              }}
              placeholder="Enter city, town, or neighbourhood (e.g. Salt Lake Kolkata, Indiranagar Bengaluru)..."
              className="flex-1 px-4 py-3 rounded-2xl bg-white/80 dark:bg-charcoal-950/70 border border-plum-700/20 dark:border-white/10 text-xs sm:text-sm text-charcoal-900 dark:text-white"
            />
            <select
              aria-label="Vocal class preference"
              value={preference}
              onChange={(e) => setPreference(e.target.value)}
              className="px-3.5 py-3 rounded-2xl bg-white/80 dark:bg-charcoal-950/70 border border-plum-700/20 dark:border-white/10 text-xs text-charcoal-900 dark:text-white"
            >
              {PREFERENCES.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={loading}
              onClick={() => runSearch({ location: locationInput })}
              className="px-5 py-3 rounded-2xl bg-gradient-to-r from-plum-600 to-champagne-600 hover:from-plum-500 hover:to-champagne-500 text-white text-xs font-extrabold inline-flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
              <span>Find Classes</span>
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <button
              type="button"
              disabled={loading}
              onClick={handleUseBrowserLocation}
              className="px-3.5 py-2 rounded-xl bg-cream-100 dark:bg-charcoal-800 hover:bg-champagne-400/20 text-charcoal-900 dark:text-lavender-100 font-bold inline-flex items-center gap-1.5 border border-plum-700/15 dark:border-white/10"
            >
              <Navigation className="w-3.5 h-3.5 text-champagne-500" />
              <span>Use Current Browser Location (Optional)</span>
            </button>

            {resolvedLocation && (
              <span className="text-[11px] text-muted truncate max-w-md">
                Area: <strong>{resolvedLocation}</strong>
              </span>
            )}
          </div>

          {notice && (
            <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-800 dark:text-amber-200">
              {notice}
            </div>
          )}

          {errorMsg && (
            <div className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-600 dark:text-rose-300 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-start gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
              {lastSearchPayload && (
                <button
                  type="button"
                  onClick={() => runSearch(lastSearchPayload)}
                  className="px-3 py-1 rounded-lg bg-rose-600 text-white font-bold inline-flex items-center gap-1 text-[11px]"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Retry</span>
                </button>
              )}
            </div>
          )}
        </div>

        {/* Embedded Google Map */}
        <InteractivePlacesMap
          title="Vocal Classes & Academies Map"
          apiKey={browserMapsKey}
          configLoading={mapsConfigLoading}
          places={results}
          center={resolvedCenter}
          selectedId={selectedPlaceId}
          onSelectPlace={setSelectedPlaceId}
        />

        {/* Results Grid */}
        {loading ? (
          <div className="glass-panel rounded-3xl p-10 text-center space-y-2">
            <Loader2 className="w-7 h-7 animate-spin text-champagne-500 mx-auto" />
            <p className="text-sm font-bold">Searching nearby singing academies...</p>
          </div>
        ) : hasSearched && results.length === 0 && !errorMsg ? (
          <div className="glass-panel rounded-3xl p-8 text-center space-y-2">
            <Music2 className="w-8 h-8 text-muted mx-auto" />
            <p className="text-sm font-bold text-charcoal-900 dark:text-white">
              No listed singing classes found within 12 km of that point
            </p>
            <p className="text-xs text-muted max-w-md mx-auto">
              OpenStreetMap community directory coverage varies by neighbourhood. Try entering your broader metropolitan city name.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {results.map((item, idx) => {
              const isSelected = selectedPlaceId === item.id;
              return (
                <div
                  key={item.id}
                  onClick={() => setSelectedPlaceId(item.id)}
                  className={`glass-panel rounded-3xl p-5 space-y-3 flex flex-col justify-between cursor-pointer transition-all ${
                    isSelected ? 'border-champagne-400 ring-1 ring-champagne-400/50' : ''
                  }`}
                >
                  <div className="space-y-2">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h2 className="text-sm font-extrabold text-charcoal-900 dark:text-white">
                          <span className="text-champagne-600 dark:text-champagne-400 mr-1.5">
                            #{idx + 1}
                          </span>
                          {item.name}
                        </h2>
                        <p className="text-[11px] font-semibold text-champagne-600 dark:text-champagne-300 capitalize">
                          {item.categoryLabel}
                        </p>
                      </div>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-cream-100 dark:bg-charcoal-800 text-muted shrink-0">
                        Source: {providerUsed || item.source}
                      </span>
                    </div>

                    <p className="text-xs text-muted flex items-start gap-1.5">
                      <MapPin className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>
                        {item.address}
                        {typeof item.distanceKm === 'number' ? ` (${item.distanceKm} km away)` : ''}
                      </span>
                    </p>

                    {typeof item.rating === 'number' ? (
                      <p className="text-xs font-bold text-amber-500 flex items-center gap-1">
                        <Star className="w-3.5 h-3.5 fill-amber-400" />
                        <span>
                          {item.rating.toFixed(1)}
                          {item.reviewCount ? ` (${item.reviewCount} reviews)` : ''} •{' '}
                          {item.ratingSource}
                        </span>
                      </p>
                    ) : (
                      <p className="text-[11px] text-muted italic">
                        Directory listing only — verified user ratings unavailable
                      </p>
                    )}

                    {item.openingHours && (
                      <p className="text-[11px] text-muted flex items-center gap-1.5">
                        <Clock className="w-3.5 h-3.5 shrink-0" />
                        <span>{item.openingHours}</span>
                      </p>
                    )}

                    {item.phone ? (
                      <p className="text-[11px] text-muted flex items-center gap-1.5">
                        <Phone className="w-3.5 h-3.5 shrink-0" />
                        <a href={`tel:${item.phone}`} className="hover:underline font-mono">
                          {item.phone}
                        </a>
                      </p>
                    ) : (
                      <p className="text-[11px] text-muted italic flex items-center gap-1.5">
                        <Phone className="w-3.5 h-3.5 shrink-0 opacity-50" />
                        <span>Phone number unavailable from source</span>
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-3 border-t border-plum-700/15 dark:border-white/10 text-xs">
                    {item.website ? (
                      <a
                        href={item.website}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-bold text-champagne-600 dark:text-champagne-300 inline-flex items-center gap-1 hover:underline"
                      >
                        <Globe className="w-3.5 h-3.5" />
                        <span>Official Website</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    ) : (
                      <span className="text-[11px] text-muted italic">
                        Contact listed academy directly for current fees
                      </span>
                    )}

                    <a
                      href={item.mapUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3 py-1.5 rounded-xl bg-champagne-500/20 text-champagne-700 dark:text-champagne-300 font-bold text-[11px] inline-flex items-center gap-1"
                    >
                      <span>Open Map &amp; Directions</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </AppShell>
  );
}
