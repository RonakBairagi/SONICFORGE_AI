'use client';

import React, { useEffect, useState } from 'react';
import {
  HeartPulse,
  ShieldAlert,
  Headphones,
  Mic2,
  Clock,
  Play,
  Pause,
  RotateCcw,
  Search,
  MapPin,
  Navigation,
  Phone,
  Globe,
  ExternalLink,
  Loader2,
  AlertCircle,
  Star,
  Sparkles,
  Send,
} from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import type { LocalPlaceResult } from '@/lib/places/local-discovery';
import { formatTime } from '@/lib/utils';
import {
  fetchBrowserMapsConfig,
  InteractivePlacesMap,
  searchGooglePlacesInBrowser,
} from '@/components/maps/InteractivePlacesMap';

const SPECIALTY_OPTIONS = [
  { id: 'all', label: 'All ENT, Audiology & Voice Specialists', query: 'ENT specialist audiologist speech therapist' },
  { id: 'ent', label: 'ENT Specialists (Otolaryngologists)', query: 'ENT specialist otolaryngologist doctor' },
  { id: 'audiologist', label: 'Audiologists & Hearing Care', query: 'audiologist hearing clinic' },
  { id: 'speech', label: 'Speech & Voice Therapists', query: 'speech language pathologist voice therapist' },
];

export default function MusicHealthPage() {
  // Production Break Reminder Timer (strictly user-controlled browser timer — no mic/SPL claims)
  const [presetMinutes, setPresetMinutes] = useState<number>(45);
  const [secondsLeft, setSecondsLeft] = useState<number>(45 * 60);
  const [timerRunning, setTimerRunning] = useState<boolean>(false);
  const [breakAlertVisible, setBreakAlertVisible] = useState<boolean>(false);

  // Educational Vocal & Hearing Q&A (Gemini)
  const [healthQuestion, setHealthQuestion] = useState('');
  const [askingHealth, setAskingHealth] = useState(false);
  const [healthAnswer, setHealthAnswer] = useState<string | null>(null);
  const [healthRedFlag, setHealthRedFlag] = useState(false);
  const [healthMeta, setHealthMeta] = useState<string | null>(null);

  // Specialist Finder State
  const [browserMapsKey, setBrowserMapsKey] = useState<string | null>(null);
  const [mapsConfigLoading, setMapsConfigLoading] = useState(true);
  const [resolvedCenter, setResolvedCenter] = useState<{ lat: number; lon: number } | null>(null);
  const [lastSearchPayload, setLastSearchPayload] = useState<{ location?: string; lat?: number; lon?: number } | null>(null);
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  const [locationInput, setLocationInput] = useState('');
  const [specialty, setSpecialty] = useState('all');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [providerUsed, setProviderUsed] = useState<string | null>(null);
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

  useEffect(() => {
    if (!timerRunning) return;
    const id = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev <= 1) {
          setTimerRunning(false);
          setBreakAlertVisible(true);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [timerRunning]);

  const selectTimerDuration = (mins: number) => {
    setPresetMinutes(mins);
    setSecondsLeft(mins * 60);
    setTimerRunning(false);
    setBreakAlertVisible(false);
  };

  const handleAskHealth = async () => {
    const q = healthQuestion.trim();
    if (!q || askingHealth) return;
    setAskingHealth(true);
    setHealthAnswer(null);
    setHealthRedFlag(false);
    setHealthMeta(null);

    try {
      const res = await fetch('/api/health/ask', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ question: q }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        setHealthAnswer(data.error || 'Unable to answer right now. Please consult a licensed clinician for medical advice.');
        return;
      }
      setHealthAnswer(data.answer);
      setHealthRedFlag(Boolean(data.redFlagTriggered));
      setHealthMeta(
        data.provider === 'gemini'
          ? `Educational answer via Gemini (${data.modelUsed || 'configured'})`
          : 'Educational fallback guide (offline-safe)'
      );
    } catch {
      setHealthAnswer('Unable to reach the educational Q&A service right now.');
    } finally {
      setAskingHealth(false);
    }
  };

  const runSpecialistSearch = async (payload: { location?: string; lat?: number; lon?: number }) => {
    if (loading) return;
    setLoading(true);
    setErrorMsg(null);
    setNotice(null);
    setSelectedDocId(null);
    setLastSearchPayload(payload);
    setHasSearched(true);

    try {
      const specMeta = SPECIALTY_OPTIONS.find((s) => s.id === specialty) || SPECIALTY_OPTIONS[0];

      // 1. Try browser Google Places JS API if Google Maps is configured & authorized
      if (browserMapsKey) {
        const textQuery = payload.location?.trim()
          ? `${specMeta.query} in ${payload.location.trim()}`
          : specMeta.query;
        const gRes = await searchGooglePlacesInBrowser({
          apiKey: browserMapsKey,
          textQuery,
          lat: payload.lat,
          lon: payload.lon,
          categoryLabel: specMeta.label,
        });
        if (gRes && gRes.results.length > 0) {
          setResults(gRes.results);
          setProviderUsed('Google Places');
          if (typeof gRes.centerLat === 'number' && typeof gRes.centerLon === 'number') {
            setResolvedCenter({ lat: gRes.centerLat, lon: gRes.centerLon });
          }
          return;
        }
      }

      // 2. Fallback to server-side Places / OpenStreetMap directory
      const res = await fetch('/api/places/specialists', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...payload,
          specialty,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || `Search failed (HTTP ${res.status})`);
      }
      setResults(Array.isArray(data.results) ? data.results : []);
      setProviderUsed(data.providerUsed || 'OpenStreetMap');
      setResolvedCenter(data.resolvedCenter || null);
      if (data.notice) setNotice(data.notice);
    } catch (err) {
      setResults([]);
      setErrorMsg(err instanceof Error ? err.message : 'Unable to search nearby specialists.');
    } finally {
      setLoading(false);
    }
  };

  const handleUseLocation = () => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      setErrorMsg('Browser geolocation is unavailable. Enter your city manually above.');
      return;
    }
    setLoading(true);
    setErrorMsg(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => runSpecialistSearch({ lat: pos.coords.latitude, lon: pos.coords.longitude }),
      () => {
        setLoading(false);
        setErrorMsg('Location access was denied. Enter your city or area manually above.');
      },
      { timeout: 8000 }
    );
  };

  return (
    <AppShell>
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Hero */}
        <div className="relative rounded-3xl glass-panel-elevated p-6 sm:p-8 overflow-hidden">
          <div className="relative z-10 max-w-3xl space-y-2.5">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-rose-500/15 border border-rose-500/30 text-rose-600 dark:text-rose-300 text-xs font-bold">
              <HeartPulse className="w-3.5 h-3.5" />
              Educational Resource Only • Non-Diagnostic
            </span>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-charcoal-900 dark:text-white">
              Music Health &amp; Vocal Care
            </h1>
            <p className="text-sm text-muted leading-relaxed">
              Evidence-informed educational habits for singers, instrumentalists, and producers—covering vocal hygiene, safe headphone breaks, and finding licensed ENT or audiology specialists near you. Does not diagnose conditions or replace medical care.
            </p>
          </div>
        </div>

        {/* Urgent Medical Red-Flag Guidance */}
        <div className="p-5 rounded-3xl bg-rose-500/10 border border-rose-500/30 space-y-2 text-xs">
          <div className="flex items-center gap-2 font-extrabold text-rose-600 dark:text-rose-300">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>When to Seek Prompt Medical Evaluation</span>
          </div>
          <p className="text-charcoal-800 dark:text-lavender-100 leading-relaxed">
            Consult a licensed physician, ENT (otolaryngologist), or audiologist promptly if you experience <strong>hoarseness or voice loss lasting longer than 2 weeks</strong>, pain when swallowing/speaking, coughing blood, <strong>sudden hearing loss in one or both ears</strong>, severe ear pain/discharge, or persistent tinnitus (ringing). Do not rely on rest tips alone for urgent symptoms.
          </p>
        </div>

        {/* Section A & C: Educational Cards + User-Controlled Break Timer */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Vocal Care Card */}
          <div className="glass-panel rounded-3xl p-5 space-y-3">
            <h2 className="text-sm font-extrabold text-charcoal-900 dark:text-white flex items-center gap-2">
              <Mic2 className="w-4 h-4 text-champagne-500" />
              Vocal Care &amp; Strain Prevention
            </h2>
            <ul className="space-y-2 text-xs text-muted leading-relaxed list-disc pl-4">
              <li>Warm up gently (lip trills, light humming) before demanding high notes or long sets.</li>
              <li>Stay hydrated throughout the day with plain water; dry vocal folds tire faster.</li>
              <li>Avoid screaming or forcing volume over loud instruments; use foldback monitoring cleanly.</li>
              <li>When experiencing vocal fatigue, take quiet vocal rest breaks rather than whispering (whispering can strain the larynx).</li>
            </ul>
          </div>

          {/* Hearing Health Card */}
          <div className="glass-panel rounded-3xl p-5 space-y-3">
            <h2 className="text-sm font-extrabold text-charcoal-900 dark:text-white flex items-center gap-2">
              <Headphones className="w-4 h-4 text-sky-500" />
              Headphone Exposure &amp; Ear Care
            </h2>
            <ul className="space-y-2 text-xs text-muted leading-relaxed list-disc pl-4">
              <li>Follow safe listening awareness (WHO/ITU guidance notes keeping recreational listening at moderate volume and limiting daily continuous hours).</li>
              <li>Prefer checking mixes at lower monitor volumes—loud mixes fatigue ear hair cells and skew perceived bass/treble balance.</li>
              <li>Take 5–10 minute quiet ear breaks every 45–60 minutes of headphone production.</li>
              <li>Note: Browser tools cannot measure true ear-drum dB SPL without calibrated hardware.</li>
            </ul>
          </div>

          {/* Break Reminder Timer */}
          <div className="glass-panel rounded-3xl p-5 space-y-4 flex flex-col justify-between">
            <div className="space-y-2">
              <h2 className="text-sm font-extrabold text-charcoal-900 dark:text-white flex items-center gap-2">
                <Clock className="w-4 h-4 text-emerald-500" />
                Production Ear &amp; Voice Break Timer
              </h2>
              <p className="text-[11px] text-muted">
                Optional self-controlled reminder for studio/practice sessions. Uses browser clock only—never accesses your microphone.
              </p>
            </div>

            <div className="text-center py-2">
              <div className="text-3xl font-black font-mono text-charcoal-900 dark:text-white">
                {formatTime(secondsLeft)}
              </div>
              {breakAlertVisible && (
                <p className="text-xs font-bold text-emerald-500 mt-1">
                  Time for a 5–10 minute quiet ear &amp; hydration break!
                </p>
              )}
            </div>

            <div className="space-y-2.5">
              <div className="flex justify-center gap-2">
                {[25, 45, 60].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => selectTimerDuration(m)}
                    className={`px-3 py-1 rounded-xl text-[11px] font-bold ${
                      presetMinutes === m
                        ? 'bg-champagne-500/20 text-champagne-700 dark:text-champagne-300 border border-champagne-400/40'
                        : 'bg-cream-100 dark:bg-charcoal-800 text-muted'
                    }`}
                  >
                    {m}m
                  </button>
                ))}
              </div>
              <div className="flex justify-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    if (secondsLeft === 0) setSecondsLeft(presetMinutes * 60);
                    setBreakAlertVisible(false);
                    setTimerRunning((v) => !v);
                  }}
                  className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold inline-flex items-center gap-1.5"
                >
                  {timerRunning ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  <span>{timerRunning ? 'Pause' : 'Start Break Timer'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => selectTimerDuration(presetMinutes)}
                  className="px-3 py-2 rounded-xl bg-cream-100 dark:bg-charcoal-800 text-xs font-bold inline-flex items-center gap-1"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset</span>
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Educational Vocal & Hearing Q&A (Gemini) */}
        <div className="glass-panel rounded-3xl p-6 space-y-4 border border-rose-500/20">
          <div>
            <h2 className="text-base font-extrabold text-charcoal-900 dark:text-white flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-champagne-500" />
              <span>Ask Vocal &amp; Hearing Hygiene Questions (Educational Only)</span>
            </h2>
            <p className="text-xs text-muted mt-0.5">
              Powered by Gemini server-side for educational vocal hygiene and safe listening questions—never diagnoses conditions or prescribes treatment.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row gap-2.5">
            <input
              type="text"
              value={healthQuestion}
              onChange={(e) => setHealthQuestion(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleAskHealth();
              }}
              placeholder="e.g. How should a beginner warm up gently before singing high notes?"
              className="flex-1 px-4 py-3 rounded-2xl bg-white/80 dark:bg-charcoal-950/70 border border-plum-700/20 dark:border-white/10 text-xs"
            />
            <button
              type="button"
              disabled={askingHealth || !healthQuestion.trim()}
              onClick={handleAskHealth}
              className="px-5 py-3 rounded-2xl bg-gradient-to-r from-plum-600 to-rose-600 text-white text-xs font-extrabold inline-flex items-center justify-center gap-2 disabled:opacity-50 shrink-0"
            >
              {askingHealth ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
              <span>Ask Educational Guide</span>
            </button>
          </div>

          {healthAnswer && (
            <div
              className={`p-4 rounded-2xl border text-xs leading-relaxed whitespace-pre-wrap space-y-2 ${
                healthRedFlag
                  ? 'bg-rose-500/15 border-rose-500/40 text-charcoal-900 dark:text-white'
                  : 'bg-cream-100/70 dark:bg-charcoal-950/70 border-plum-700/15 dark:border-white/10 text-charcoal-800 dark:text-lavender-100'
              }`}
            >
              {healthRedFlag && (
                <div className="flex items-center gap-1.5 font-extrabold text-rose-600 dark:text-rose-300">
                  <ShieldAlert className="w-4 h-4" />
                  <span>Red-Flag Symptom Notice — Seek Prompt Medical Evaluation</span>
                </div>
              )}
              <div>{healthAnswer}</div>
              {healthMeta && (
                <div className="text-[10px] text-muted pt-1 border-t border-white/10">
                  {healthMeta} • Not a medical diagnosis
                </div>
              )}
            </div>
          )}
        </div>

        {/* Section B: ENT, Audiologist & Voice Specialist Finder */}
        <div className="glass-panel rounded-3xl p-6 space-y-5">
          <div>
            <h2 className="text-lg font-extrabold text-charcoal-900 dark:text-white flex items-center gap-2">
              <MapPin className="w-5 h-5 text-champagne-500" />
              Find Nearby ENT, Audiology &amp; Voice Specialists
            </h2>
            <p className="text-xs text-muted mt-0.5">
              General directory lookup only—not a medical endorsement or ranking of clinical quality.
            </p>
          </div>

          <div className="flex flex-col md:flex-row gap-3">
            <input
              type="text"
              value={locationInput}
              onChange={(e) => setLocationInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') runSpecialistSearch({ location: locationInput });
              }}
              placeholder="Enter city or locality (e.g. South Kolkata, Andheri Mumbai, Austin TX)..."
              className="flex-1 px-4 py-3 rounded-2xl bg-white/80 dark:bg-charcoal-950/70 border border-plum-700/20 dark:border-white/10 text-xs sm:text-sm"
            />
            <select
              aria-label="Specialist category"
              value={specialty}
              onChange={(e) => setSpecialty(e.target.value)}
              className="px-3.5 py-3 rounded-2xl bg-white/80 dark:bg-charcoal-950/70 border border-plum-700/20 dark:border-white/10 text-xs"
            >
              {SPECIALTY_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={loading}
              onClick={() => runSpecialistSearch({ location: locationInput })}
              className="px-5 py-3 rounded-2xl bg-gradient-to-r from-plum-600 to-champagne-600 text-white text-xs font-extrabold inline-flex items-center justify-center gap-2 disabled:opacity-50"
            >
              {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
              <span>Find Clinics</span>
            </button>
          </div>

          <button
            type="button"
            disabled={loading}
            onClick={handleUseLocation}
            className="px-3.5 py-2 rounded-xl bg-cream-100 dark:bg-charcoal-800 text-xs font-bold inline-flex items-center gap-1.5 border border-plum-700/15 dark:border-white/10"
          >
            <Navigation className="w-3.5 h-3.5 text-champagne-500" />
            <span>Use Current Location (Optional)</span>
          </button>

          {notice && (
            <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-800 dark:text-amber-200">
              {notice}
            </div>
          )}

          {errorMsg && (
            <div className="p-3.5 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-600 dark:text-rose-300 flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{errorMsg}</span>
              </div>
              {lastSearchPayload && (
                <button
                  type="button"
                  onClick={() => runSpecialistSearch(lastSearchPayload)}
                  className="px-3 py-1 rounded-lg bg-rose-600 text-white font-bold inline-flex items-center gap-1 text-[11px]"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Retry</span>
                </button>
              )}
            </div>
          )}

          {hasSearched && !loading && results.length === 0 && !errorMsg && (
            <p className="text-xs text-muted">
              No specialist clinics matched within 12 km in this public directory. Try searching your wider metropolitan city name.
            </p>
          )}

          <InteractivePlacesMap
            title="ENT, Audiology & Voice Specialists Map"
            apiKey={browserMapsKey}
            configLoading={mapsConfigLoading}
            places={results}
            center={resolvedCenter}
            selectedId={selectedDocId}
            onSelectPlace={setSelectedDocId}
          />

          {results.length > 0 && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {results.map((doc, idx) => (
                <div
                  key={doc.id}
                  onClick={() => setSelectedDocId(doc.id)}
                  className={`p-4 rounded-2xl bg-cream-100/50 dark:bg-charcoal-950/60 border space-y-2 flex flex-col justify-between cursor-pointer transition-all ${
                    selectedDocId === doc.id
                      ? 'border-champagne-400 ring-1 ring-champagne-400/50'
                      : 'border-plum-700/15 dark:border-white/10'
                  }`}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-extrabold text-charcoal-900 dark:text-white">
                          <span className="text-champagne-600 dark:text-champagne-400 mr-1.5">
                            #{idx + 1}
                          </span>
                          {doc.name}
                        </h3>
                        <p className="text-[11px] font-semibold text-champagne-600 dark:text-champagne-300 capitalize">
                          {doc.categoryLabel}
                        </p>
                      </div>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white/70 dark:bg-charcoal-800 text-muted">
                        Directory: {providerUsed || doc.source}
                      </span>
                    </div>
                    <p className="text-xs text-muted">
                      {doc.address}
                      {typeof doc.distanceKm === 'number' ? ` (${doc.distanceKm} km)` : ''}
                    </p>
                    {typeof doc.rating === 'number' ? (
                      <p className="text-[11px] text-amber-500 font-semibold flex items-center gap-1">
                        <Star className="w-3 h-3 fill-amber-400" />
                        <span>
                          User directory rating: {doc.rating.toFixed(1)} ({doc.reviewCount || 0}) via{' '}
                          {doc.ratingSource} — not a clinical ranking
                        </span>
                      </p>
                    ) : (
                      <p className="text-[11px] text-muted italic">
                        Directory listing only — verified user ratings unavailable
                      </p>
                    )}
                    {doc.phone ? (
                      <p className="text-[11px] text-muted flex items-center gap-1">
                        <Phone className="w-3 h-3" />
                        <a href={`tel:${doc.phone}`} className="font-mono hover:underline">
                          {doc.phone}
                        </a>
                      </p>
                    ) : (
                      <p className="text-[11px] text-muted italic flex items-center gap-1">
                        <Phone className="w-3 h-3 opacity-50" />
                        <span>Phone number unavailable from source</span>
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10 text-xs">
                    {doc.website ? (
                      <a
                        href={doc.website}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="font-bold text-champagne-600 dark:text-champagne-300 inline-flex items-center gap-1 hover:underline"
                      >
                        <Globe className="w-3.5 h-3.5" />
                        <span>Official / Booking Link</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    ) : (
                      <span className="text-[11px] text-muted italic">Fees &amp; booking via clinic direct contact</span>
                    )}

                    <a
                      href={doc.mapUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-2.5 py-1 rounded-lg bg-champagne-500/20 text-champagne-700 dark:text-champagne-300 font-bold text-[11px] inline-flex items-center gap-1"
                    >
                      <span>Directions</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </AppShell>
  );
}
