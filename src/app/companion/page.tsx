'use client';

import React, { useState, useEffect, useRef } from 'react';
import {
  HeartHandshake,
  Search,
  Mic,
  MicOff,
  Play,
  Pause,
  ExternalLink,
  ThumbsUp,
  ThumbsDown,
  RefreshCw,
  Sparkles,
  ShieldCheck,
  Trash2,
  Loader2,
  AlertCircle,
  PhoneCall,
  Music2,
  Download,
  Sliders,
  Info,
  CheckCircle2,
  Volume2,
  ShieldAlert,
} from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { useAudioPlayer } from '@/context/AudioPlayerContext';
import {
  CompanionFeedbackEntry,
  CompanionFeedbackType,
  CompanionPreferencesProfile,
  ExtractedMusicPreferences,
  ProviderQueryStatus,
  RankedRecommendation,
  SafetyAssessment,
  TempoPreference,
  ValidationSummary,
} from '@/lib/companion/types';
import { SUPPORTED_SPEECH_LANGUAGES } from '@/lib/companion/speech-adapter';
import { useVoicePipeline } from '@/lib/companion/useVoicePipeline';
import {
  clearAllCompanionFeedback,
  deleteCompanionPreferences,
  getCompanionFeedback,
  getCompanionPreferences,
  saveCompanionFeedback,
  saveCompanionPreferences,
} from '@/lib/companion/companion-storage';
import { downloadAudioFile, formatTime, generateId } from '@/lib/utils';

const EXAMPLE_REQUESTS = [
  'Recommend Bengali songs by Arijit Singh',
  'Suggest cheerful Hindi songs from the 1990s',
  'I feel lonely and would like something comforting.',
  'I want a calm original instrumental track',
  'Recommend energetic music for a workout.',
];

const MOOD_OPTIONS = [
  '',
  'Peaceful & Calm',
  'Comforting & Warm',
  'Uplifting & Bright',
  'Focused & Steady',
  'Energetic & Driving',
  'Melancholic & Reflective',
];

const LANGUAGE_OPTIONS = [
  'Any',
  'Bengali',
  'Hindi',
  'English',
  'Punjabi',
  'Tamil',
  'Telugu',
  'Marathi',
  'Japanese',
  'Korean',
  'Spanish',
];

const GENRE_OPTIONS = [
  'Any',
  'Acoustic',
  'Rabindra Sangeet',
  'Indian Classical',
  'Lo-Fi',
  'Ambient',
  'Indie',
  'Bollywood',
  'Pop',
  'Jazz',
  'Electronic',
];

const CONTEXT_OPTIONS = [
  'General',
  'Studying & Focus',
  'Morning Routine',
  'Relaxation & Rest',
  'Workout & Movement',
  'Evening & Reflection',
];

export default function WellbeingCompanionPage() {
  const { user } = useAuth();
  const { success, error, warning, info } = useToast();
  const { current, isPlaying, play, pause } = useAudioPlayer();
  const uid = user ? user.uid : 'guest';

  // Discovery Inputs
  const [query, setQuery] = useState('');
  const [mood, setMood] = useState('');
  const [language, setLanguage] = useState('Any');
  const [genre, setGenre] = useState('Any');
  const [tempo, setTempo] = useState<TempoPreference>('any');
  const [listeningContext, setListeningContext] = useState('General');
  const [preferredArtist, setPreferredArtist] = useState('');
  const [instrumentalOnly, setInstrumentalOnly] = useState(false);

  // Voice Input State (User-initiated with consent only)
  const [voiceConsentGranted, setVoiceConsentGranted] = useState(false);
  const [showRawTranscript, setShowRawTranscript] = useState(false);

  const voice = useVoicePipeline({
    initialLanguage: 'en-IN',
    autoSubmit: false,
    onFinalTranscript: (transcript) => {
      setQuery((prev) => (prev ? `${prev} ${transcript}` : transcript));
      success('Voice Captured', 'Review or edit your request before searching.');
    },
  });

  // Results & Safety State
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [safety, setSafety] = useState<SafetyAssessment | null>(null);
  const [extractedPrefs, setExtractedPrefs] = useState<ExtractedMusicPreferences | null>(null);
  const [validation, setValidation] = useState<ValidationSummary | null>(null);
  const [recommendations, setRecommendations] = useState<RankedRecommendation[]>([]);
  const [providerStatuses, setProviderStatuses] = useState<ProviderQueryStatus[]>([]);
  const [hasSearched, setHasSearched] = useState(false);
  const inFlightSearchRef = useRef(false);

  // Privacy & Feedback State (Opt-in ONLY — false by default)
  const [savePreferencesOptIn, setSavePreferencesOptIn] = useState(false);
  const [feedbackHistory, setFeedbackHistory] = useState<CompanionFeedbackEntry[]>([]);
  const [sessionTrackFeedback, setSessionTrackFeedback] = useState<Record<string, CompanionFeedbackType>>({});

  // Optional Original Music Generation State
  const [showGenerator, setShowGenerator] = useState(false);
  const [genTheme, setGenTheme] = useState(
    'Gentle Bengali-inspired acoustic song about finding hope after a difficult day.'
  );
  const [genLyrics, setGenLyrics] = useState('');
  const [genDurationSec, setGenDurationSec] = useState(15);
  const [genInstrumental, setGenInstrumental] = useState(true);
  const [isGeneratingMusic, setIsGeneratingMusic] = useState(false);
  const [genError, setGenError] = useState<string | null>(null);
  const [generatedAudio, setGeneratedAudio] = useState<{
    audioUrl: string;
    durationMs: number;
    modelId: string;
    note?: string;
    title: string;
  } | null>(null);
  const isSubmittingGenRef = useRef(false);

  // Load saved opt-in preferences only if user previously opted in
  useEffect(() => {
    getCompanionPreferences(uid).then((saved) => {
      if (saved && saved.savePreferencesOptIn) {
        setSavePreferencesOptIn(true);
        if (saved.preferredLanguages[0]) setLanguage(saved.preferredLanguages[0]);
        if (saved.preferredGenres[0]) setGenre(saved.preferredGenres[0]);
        if (saved.preferredArtists[0]) setPreferredArtist(saved.preferredArtists[0]);
        if (saved.defaultMood) setMood(saved.defaultMood);
        if (saved.defaultTempo) setTempo(saved.defaultTempo);
      }
    });
    getCompanionFeedback(uid).then(setFeedbackHistory);
  }, [uid]);

  const handleToggleVoice = () => {
    if (voice.isListening) {
      voice.stopCapture();
      return;
    }
    if (!voiceConsentGranted) {
      setVoiceConsentGranted(true);
      info(
        'Microphone Permission Notice',
        'Voice input runs only while active so you can dictate your music request. Click Stop anytime.'
      );
    }
    voice.startCapture();
  };

  const handleSearch = async (overrideQuery?: string) => {
    if (inFlightSearchRef.current) return;
    const activeQuery = (overrideQuery !== undefined ? overrideQuery : query).trim();
    if (!activeQuery && !mood && language === 'Any' && genre === 'Any' && !preferredArtist.trim()) {
      warning('Input Needed', 'Describe what you would like to hear or pick a mood/language filter.');
      return;
    }

    inFlightSearchRef.current = true;
    setIsSearching(true);
    setSearchError(null);
    setHasSearched(true);

    try {
      const res = await fetch('/api/companion/recommend', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: activeQuery,
          mood,
          language,
          genre,
          tempo,
          listeningContext,
          preferredArtist: preferredArtist.trim(),
          instrumentalOnly,
          feedbackHistory,
        }),
      });

      const raw = await res.text();
      const data = raw ? JSON.parse(raw) : {};
      if (!res.ok) {
        throw new Error(data.error || `Recommendation request failed (HTTP ${res.status})`);
      }

      setSafety(data.safety || null);
      setExtractedPrefs(data.preferences || null);
      setValidation(data.validation || null);
      setRecommendations(Array.isArray(data.recommendations) ? data.recommendations : []);
      setProviderStatuses(Array.isArray(data.providerStatuses) ? data.providerStatuses : []);

      // If the user explicitly asked for an original track, surface and pre-fill the composer cleanly.
      if (data.preferences?.intentAction === 'generate_original' && !data.safety?.prioritizeCrisisHelp) {
        setShowGenerator(true);
        if (activeQuery) setGenTheme(activeQuery);
        setGenInstrumental(Boolean(data.preferences?.instrumentalOnly));
      }

      // Save non-clinical musical preferences ONLY if user opted in
      if (savePreferencesOptIn && !data.safety?.prioritizeCrisisHelp) {
        const prof: CompanionPreferencesProfile = {
          userId: uid,
          savePreferencesOptIn: true,
          preferredLanguages: language !== 'Any' ? [language] : [],
          preferredGenres: genre !== 'Any' ? [genre] : [],
          preferredArtists: preferredArtist.trim() ? [preferredArtist.trim()] : [],
          defaultMood: mood,
          defaultTempo: tempo,
          updatedAt: Date.now(),
        };
        saveCompanionPreferences(prof).catch(() => {});
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to search music catalogue.';
      setSearchError(msg);
      error('Search Error', msg);
    } finally {
      inFlightSearchRef.current = false;
      setIsSearching(false);
    }
  };

  const handleFeedback = async (track: RankedRecommendation, feedback: CompanionFeedbackType) => {
    const entry: CompanionFeedbackEntry = {
      id: generateId('fb'),
      userId: uid,
      trackId: track.id,
      trackTitle: track.title,
      artist: track.artist,
      genre: track.genre,
      languageTag: track.languageTag,
      moodLabel: extractedPrefs?.moodLabel || mood || 'Discovery',
      feedback,
      createdAt: Date.now(),
    };

    const nextHistory = [entry, ...feedbackHistory].slice(0, 40);
    setFeedbackHistory(nextHistory);
    setSessionTrackFeedback((prev) => ({ ...prev, [track.id]: feedback }));

    if (savePreferencesOptIn) {
      await saveCompanionFeedback(entry, true);
    }

    if (feedback === 'helped') {
      success('Feedback Recorded', 'Future recommendations will prioritise similar styles.');
    } else if (feedback === 'try_different') {
      info('Adjusting Recommendations', 'Refreshing matches with different artists and styles...');
      // Immediately re-rank or re-search with updated feedback
      setRecommendations((prev) => prev.filter((item) => item.id !== track.id));
    } else {
      info('Feedback Noted', 'We will down-rank this style in your session.');
    }
  };

  const handleToggleOptIn = async (nextOptIn: boolean) => {
    setSavePreferencesOptIn(nextOptIn);
    if (!nextOptIn) {
      await deleteCompanionPreferences(uid);
      info('Opt-In Disabled', 'Music preferences will stay session-only and will not be saved.');
    } else {
      await saveCompanionPreferences({
        userId: uid,
        savePreferencesOptIn: true,
        preferredLanguages: language !== 'Any' ? [language] : [],
        preferredGenres: genre !== 'Any' ? [genre] : [],
        preferredArtists: preferredArtist.trim() ? [preferredArtist.trim()] : [],
        defaultMood: mood,
        defaultTempo: tempo,
        updatedAt: Date.now(),
      });
      success('Preferences Saved', 'Non-clinical musical filters will be remembered for your next visit.');
    }
  };

  const handleClearStoredData = async () => {
    await deleteCompanionPreferences(uid);
    await clearAllCompanionFeedback(uid);
    setFeedbackHistory([]);
    setSessionTrackFeedback({});
    setSavePreferencesOptIn(false);
    setMood('');
    setLanguage('Any');
    setGenre('Any');
    setTempo('any');
    setPreferredArtist('');
    success('Data Deleted', 'All stored companion preferences and feedback have been deleted.');
  };

  const handleGenerateOriginalMusic = async () => {
    if (isSubmittingGenRef.current) return;
    if (!genTheme.trim() && !genLyrics.trim()) {
      setGenError('Please enter a short musical theme or lyrics.');
      return;
    }

    isSubmittingGenRef.current = true;
    setIsGeneratingMusic(true);
    setGenError(null);

    try {
      const res = await fetch('/api/companion/generate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mood: mood || 'Peaceful & Hopeful',
          genre: genre !== 'Any' ? genre : 'Acoustic',
          language: language !== 'Any' ? language : 'English',
          tempo,
          instrumentalOnly: genInstrumental,
          durationSec: genDurationSec,
          theme: genTheme.trim(),
          lyrics: genInstrumental ? undefined : genLyrics.trim() || undefined,
        }),
      });

      const raw = await res.text();
      const data = raw ? JSON.parse(raw) : {};
      if (!res.ok) {
        throw new Error(data.error || `Generation failed (HTTP ${res.status})`);
      }

      if (data.safety?.prioritizeCrisisHelp) {
        setSafety(data.safety);
        setShowGenerator(false);
        return;
      }

      if (!data.success || typeof data.audioUrl !== 'string' || !data.audioUrl.trim()) {
        throw new Error(data.error || 'Provider returned no playable audio.');
      }

      const title = genTheme.trim().slice(0, 42) || 'Companion Composition';
      setGeneratedAudio({
        audioUrl: data.audioUrl,
        durationMs: data.durationMs || genDurationSec * 1000,
        modelId: data.modelId || 'elevenlabs',
        note: data.note,
        title,
      });

      success('Composition Ready', 'Your mood-based composition is ready to preview.');
      play({
        type: 'raw',
        title,
        subtitle: `${mood || 'Wellbeing Companion'} • ${genre !== 'Any' ? genre : 'Acoustic'}`,
        audioUrl: data.audioUrl,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Music generation unavailable.';
      setGenError(msg);
      error('Generation Notice', msg);
    } finally {
      isSubmittingGenRef.current = false;
      setIsGeneratingMusic(false);
    }
  };

  return (
    <AppShell>
      <div className="space-y-6 max-w-6xl mx-auto">
        {/* Header Hero */}
        <div className="relative rounded-3xl glass-panel-elevated p-6 sm:p-8 overflow-hidden">
          <div className="relative z-10 max-w-3xl space-y-3">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-champagne-400/15 border border-champagne-400/30 text-champagne-700 dark:text-champagne-300 text-xs font-bold">
              <HeartHandshake className="w-3.5 h-3.5" />
              SonicForge AI • Music &amp; Wellbeing Companion
            </span>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-charcoal-900 dark:text-white">
              Discover Supportive Music Across Languages &amp; Moods
            </h1>
            <p className="text-sm text-muted leading-relaxed">
              Describe how you want your listening session to feel, explore real tracks from MusicBrainz and Apple iTunes across Bengali, Hindi, and global catalogues, or optionally compose an original piece.
            </p>
            <p className="text-[11px] text-slate-500 dark:text-lavender-300/75 flex items-center gap-1.5">
              <Info className="w-3.5 h-3.5 shrink-0 text-champagne-500" />
              <span>
                SonicForge AI is a music-based wellbeing companion — not a medical, diagnostic, or emergency-response service.
              </span>
            </p>
          </div>
        </div>

        {/* Crisis / Supportive Safety Banner (Highest Priority when triggered) */}
        {safety && safety.tier === 'crisis' && (
          <div className="p-6 rounded-3xl bg-rose-500/10 border-2 border-rose-500/40 space-y-4 shadow-lg">
            <div className="flex items-start gap-3">
              <PhoneCall className="w-6 h-6 text-rose-500 shrink-0 mt-0.5" />
              <div className="space-y-2 flex-1">
                <h2 className="text-base font-extrabold text-charcoal-900 dark:text-white">
                  Human Support Is Available Right Now
                </h2>
                <p className="text-sm text-charcoal-800 dark:text-lavender-100 leading-relaxed">
                  {safety.acknowledgedMessage}
                </p>
                {safety.emergencyNotice && (
                  <p className="text-xs font-bold text-rose-600 dark:text-rose-300">
                    {safety.emergencyNotice}
                  </p>
                )}
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {safety.helplines.map((h) => (
                <div
                  key={h.id}
                  className="p-4 rounded-2xl bg-white/80 dark:bg-charcoal-900/80 border border-rose-500/30 space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-extrabold text-charcoal-900 dark:text-white">
                      {h.name}
                    </span>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-rose-500/15 text-rose-600 dark:text-rose-300">
                      {h.country}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    <a
                      href={`tel:${h.phone}`}
                      className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-extrabold inline-flex items-center gap-1.5"
                    >
                      <PhoneCall className="w-3.5 h-3.5" />
                      Call {h.phone}
                    </a>
                    {h.alternatePhone && (
                      <a
                        href={`tel:${h.alternatePhone}`}
                        className="text-xs font-mono font-bold text-rose-600 dark:text-rose-300 underline"
                      >
                        Toll-Free: {h.alternatePhone}
                      </a>
                    )}
                  </div>
                  <p className="text-[11px] text-muted">{h.availability}</p>
                  <p className="text-[11px] text-muted">{h.description}</p>
                </div>
              ))}
            </div>

            <ul className="space-y-1.5 text-xs text-charcoal-800 dark:text-lavender-200 list-disc pl-5">
              {safety.wellbeingSuggestions.map((s, idx) => (
                <li key={idx}>{s}</li>
              ))}
            </ul>
            <p className="text-[11px] text-muted border-t border-rose-500/20 pt-2">{safety.disclaimer}</p>
          </div>
        )}

        {/* Ordinary Supportive Guidance Banner */}
        {safety && safety.tier === 'supportive' && (
          <div className="p-5 rounded-3xl glass-panel border-champagne-400/35 space-y-3">
            <div className="flex items-start gap-3">
              <HeartHandshake className="w-5 h-5 text-champagne-500 shrink-0 mt-0.5" />
              <div className="space-y-1.5 flex-1">
                <p className="text-sm font-bold text-charcoal-900 dark:text-white">
                  {safety.acknowledgedMessage}
                </p>
                <div className="flex flex-wrap gap-2 pt-1">
                  {['Calm & Soothing', 'Comforting Acoustic', 'Gently Uplifting', 'Reflective / Melancholic'].map(
                    (choice) => (
                      <button
                        key={choice}
                        type="button"
                        onClick={() => {
                          setMood(choice);
                          handleSearch(`${choice} ${language !== 'Any' ? language : ''} music`.trim());
                        }}
                        className="px-3 py-1 rounded-xl text-[11px] font-bold bg-champagne-400/15 hover:bg-champagne-400/25 text-champagne-700 dark:text-champagne-300 border border-champagne-400/30 transition-colors"
                      >
                        Explore {choice}
                      </button>
                    )
                  )}
                </div>
                {safety.wellbeingSuggestions.length > 0 && (
                  <ul className="text-xs text-muted space-y-1 pt-2 list-disc pl-4">
                    {safety.wellbeingSuggestions.map((tip, i) => (
                      <li key={i}>{tip}</li>
                    ))}
                  </ul>
                )}
                {safety.helplines.length > 0 && (
                  <p className="text-[11px] text-muted pt-1">
                    Need to talk to someone in India?{' '}
                    <strong className="text-charcoal-900 dark:text-white">
                      Tele-MANAS (24/7 Toll-Free):{' '}
                      <a href={`tel:${safety.helplines[0].phone}`} className="underline text-champagne-600 dark:text-champagne-300">
                        {safety.helplines[0].phone}
                      </a>
                    </strong>{' '}
                    ({safety.helplines[0].alternatePhone}).
                  </p>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Main Input & Preference Controls */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-8 glass-panel rounded-3xl p-6 space-y-5">
            <div>
              <label
                htmlFor="companion-query"
                className="text-xs font-bold uppercase tracking-wider text-charcoal-800 dark:text-lavender-200 block mb-2"
              >
                Describe Your Desired Listening Experience
              </label>
              <div className="flex flex-col sm:flex-row gap-2.5">
                <input
                  id="companion-query"
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleSearch();
                  }}
                  placeholder="e.g. I want peaceful Bengali music while studying..."
                  className="flex-1 px-4 py-3 rounded-2xl bg-white/80 dark:bg-charcoal-950/70 border border-plum-700/20 dark:border-white/10 text-sm text-charcoal-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-champagne-400"
                />
                <div className="flex items-center gap-2">
                  {(voice.browserSupported || (voice.recorderSupported && voice.serverStt.configured)) && (
                    <button
                      type="button"
                      disabled={voice.isTranscribing}
                      onClick={handleToggleVoice}
                      className={`px-3.5 py-3 rounded-2xl text-xs font-bold flex items-center gap-1.5 transition-all border disabled:opacity-50 ${
                        voice.isListening
                          ? 'bg-rose-600 text-white border-rose-500 animate-pulse'
                          : voice.state === 'requesting_permission'
                            ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300 border-amber-500/40'
                            : 'bg-cream-100 dark:bg-charcoal-800 text-charcoal-800 dark:text-lavender-200 border-plum-700/20 dark:border-white/10 hover:border-champagne-400'
                      }`}
                      title="Optional voice dictation (only listens when clicked)"
                    >
                      {voice.isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                      <span>
                        {voice.state === 'requesting_permission'
                          ? 'Allow Mic...'
                          : voice.isListening
                            ? 'Stop Mic'
                            : voice.isTranscribing
                              ? 'Transcribing...'
                              : 'Voice'}
                      </span>
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={isSearching}
                    onClick={() => handleSearch()}
                    className="px-5 py-3 rounded-2xl bg-gradient-to-r from-plum-600 via-plum-700 to-champagne-600 hover:from-plum-500 hover:to-champagne-500 text-white text-xs font-extrabold shadow-lg flex items-center gap-2 disabled:opacity-50"
                  >
                    {isSearching ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Searching...</span>
                      </>
                    ) : (
                      <>
                        <Search className="w-4 h-4" />
                        <span>Find Music</span>
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* Voice Language Selector, Engine Choice & Status */}
              <div className="flex flex-wrap items-center justify-between gap-2 mt-2.5 text-[11px]">
                <div className="flex flex-wrap items-center gap-2">
                  <label htmlFor="companion-voice-lang" className="text-muted font-semibold">
                    Spoken language:
                  </label>
                  <select
                    id="companion-voice-lang"
                    value={voice.speechLang}
                    onChange={(e) => voice.setSpeechLang(e.target.value)}
                    className="px-2.5 py-1 rounded-lg bg-cream-100 dark:bg-charcoal-800 border border-plum-700/15 dark:border-white/10 text-[11px] text-charcoal-900 dark:text-white"
                  >
                    {SUPPORTED_SPEECH_LANGUAGES.map((langOpt) => (
                      <option key={langOpt.code} value={langOpt.code}>
                        {langOpt.label}
                      </option>
                    ))}
                  </select>

                  {voice.serverStt.configured && (
                    <select
                      aria-label="Speech recognition engine"
                      value={voice.engineMode}
                      onChange={(e) => voice.setEngineMode(e.target.value as 'browser' | 'server')}
                      className="px-2.5 py-1 rounded-lg bg-cream-100 dark:bg-charcoal-800 border border-plum-700/15 dark:border-white/10 text-[11px] text-charcoal-900 dark:text-white"
                    >
                      <option value="browser">Browser Speech</option>
                      <option value="server">
                        Server Whisper ({voice.serverStt.activeProvider})
                      </option>
                    </select>
                  )}
                </div>

                {voice.rawTranscript && (
                  <button
                    type="button"
                    onClick={() => setShowRawTranscript((v) => !v)}
                    className="text-[11px] font-semibold text-champagne-600 dark:text-champagne-300 hover:underline"
                  >
                    {showRawTranscript ? 'Hide Raw Transcript' : 'Show Raw Transcript'}
                  </button>
                )}
              </div>

              {voice.isListening && (
                <p className="text-[11px] text-rose-500 font-semibold mt-1.5 flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-rose-500 animate-ping" />
                  <span>
                    Listening ({voice.speechLang})
                    {voice.interimTranscript ? `: "${voice.interimTranscript}"` : ' — click Stop Mic anytime.'}
                  </span>
                </p>
              )}

              {voice.isTranscribing && (
                <p className="text-[11px] text-champagne-600 dark:text-champagne-300 font-semibold mt-1.5 flex items-center gap-1.5">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Transcribing audio via {voice.serverStt.activeProvider || 'server STT'}...</span>
                </p>
              )}

              {voice.errorMessage && (
                <div className="mt-2 p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-800 dark:text-amber-200 flex items-center justify-between gap-2">
                  <span>{voice.errorMessage}</span>
                  <button
                    type="button"
                    onClick={voice.resetVoiceError}
                    className="font-bold underline shrink-0"
                  >
                    Dismiss
                  </button>
                </div>
              )}

              {showRawTranscript && voice.rawTranscript && (
                <div className="mt-2 p-2 rounded-xl bg-cream-100/70 dark:bg-charcoal-950/50 border border-plum-700/15 dark:border-white/5 text-[11px] text-muted">
                  <strong>Raw Speech Transcript:</strong> &ldquo;{voice.rawTranscript}&rdquo;
                </div>
              )}
            </div>

            {/* Example Prompt Chips */}
            <div className="space-y-1.5">
              <span className="text-[11px] font-semibold text-muted">Try an example:</span>
              <div className="flex flex-wrap gap-2">
                {EXAMPLE_REQUESTS.map((example) => (
                  <button
                    key={example}
                    type="button"
                    onClick={() => {
                      setQuery(example);
                      handleSearch(example);
                    }}
                    className="text-left px-3 py-1.5 rounded-xl text-[11px] font-medium bg-cream-100/80 dark:bg-charcoal-800/70 hover:bg-champagne-400/15 text-charcoal-800 dark:text-lavender-200 border border-plum-700/15 dark:border-white/5 hover:border-champagne-400/40 transition-colors"
                  >
                    &ldquo;{example}&rdquo;
                  </button>
                ))}
              </div>
            </div>

            {/* Preference Selectors */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-plum-700/15 dark:border-white/10">
              <div>
                <label className="text-[11px] font-bold text-muted block mb-1">Mood Preference</label>
                <select
                  value={mood}
                  onChange={(e) => setMood(e.target.value)}
                  className="w-full p-2.5 rounded-xl bg-white/80 dark:bg-charcoal-950/70 border border-plum-700/20 dark:border-white/10 text-xs text-charcoal-900 dark:text-white"
                >
                  <option value="">Auto from request</option>
                  {MOOD_OPTIONS.filter(Boolean).map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-[11px] font-bold text-muted block mb-1">Language / Region</label>
                <select
                  value={language}
                  onChange={(e) => setLanguage(e.target.value)}
                  className="w-full p-2.5 rounded-xl bg-white/80 dark:bg-charcoal-950/70 border border-plum-700/20 dark:border-white/10 text-xs text-charcoal-900 dark:text-white"
                >
                  {LANGUAGE_OPTIONS.map((l) => (
                    <option key={l} value={l}>
                      {l}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-[11px] font-bold text-muted block mb-1">Genre / Style</label>
                <select
                  value={genre}
                  onChange={(e) => setGenre(e.target.value)}
                  className="w-full p-2.5 rounded-xl bg-white/80 dark:bg-charcoal-950/70 border border-plum-700/20 dark:border-white/10 text-xs text-charcoal-900 dark:text-white"
                >
                  {GENRE_OPTIONS.map((g) => (
                    <option key={g} value={g}>
                      {g}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-[11px] font-bold text-muted block mb-1">Tempo / Energy</label>
                <select
                  value={tempo}
                  onChange={(e) => setTempo(e.target.value as TempoPreference)}
                  className="w-full p-2.5 rounded-xl bg-white/80 dark:bg-charcoal-950/70 border border-plum-700/20 dark:border-white/10 text-xs text-charcoal-900 dark:text-white"
                >
                  <option value="any">Any Tempo</option>
                  <option value="slow">Slow &amp; Gentle</option>
                  <option value="medium">Steady &amp; Moderate</option>
                  <option value="upbeat">Upbeat &amp; Energetic</option>
                </select>
              </div>

              <div>
                <label className="text-[11px] font-bold text-muted block mb-1">Listening Context</label>
                <select
                  value={listeningContext}
                  onChange={(e) => setListeningContext(e.target.value)}
                  className="w-full p-2.5 rounded-xl bg-white/80 dark:bg-charcoal-950/70 border border-plum-700/20 dark:border-white/10 text-xs text-charcoal-900 dark:text-white"
                >
                  {CONTEXT_OPTIONS.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="text-[11px] font-bold text-muted block mb-1">Preferred Artist (Optional)</label>
                <input
                  type="text"
                  value={preferredArtist}
                  onChange={(e) => setPreferredArtist(e.target.value)}
                  placeholder="e.g. Arijit Singh, Shreya Ghoshal..."
                  className="w-full p-2.5 rounded-xl bg-white/80 dark:bg-charcoal-950/70 border border-plum-700/20 dark:border-white/10 text-xs text-charcoal-900 dark:text-white"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-charcoal-800 dark:text-lavender-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={instrumentalOnly}
                  onChange={(e) => setInstrumentalOnly(e.target.checked)}
                  className="rounded accent-champagne-500"
                />
                <span>Prefer Instrumental / Study Music</span>
              </label>

              <button
                type="button"
                onClick={() => setShowGenerator((v) => !v)}
                className="px-3.5 py-2 rounded-xl bg-champagne-400/15 hover:bg-champagne-400/25 text-champagne-700 dark:text-champagne-300 border border-champagne-400/30 text-xs font-bold flex items-center gap-1.5"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{showGenerator ? 'Hide Original Music Creator' : 'Optional: Create Original Music'}</span>
              </button>
            </div>
          </div>

          {/* Right Panel: Privacy Controls & Active Tags */}
          <div className="lg:col-span-4 space-y-4">
            <div className="glass-panel rounded-3xl p-5 space-y-4">
              <h2 className="text-xs font-extrabold uppercase tracking-wider text-charcoal-900 dark:text-white flex items-center gap-2">
                <ShieldCheck className="w-4 h-4 text-emerald-500" />
                Privacy &amp; Preference Controls
              </h2>
              <p className="text-[11px] text-muted leading-relaxed">
                By default, your mood entries are <strong>not stored</strong>. Emotional disclosures are never used for advertising or clinical profiling.
              </p>

              <label className="flex items-start gap-2.5 p-3 rounded-2xl bg-cream-100/60 dark:bg-charcoal-950/50 border border-plum-700/15 dark:border-white/5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={savePreferencesOptIn}
                  onChange={(e) => handleToggleOptIn(e.target.checked)}
                  className="mt-0.5 accent-emerald-500"
                />
                <span className="text-[11px] text-charcoal-800 dark:text-lavender-200 leading-snug">
                  <strong>Opt-in:</strong> Remember my preferred language, genre, and feedback for future recommendations.
                </span>
              </label>

              <button
                type="button"
                onClick={handleClearStoredData}
                className="w-full py-2 px-3 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-300 border border-rose-500/20 text-xs font-bold flex items-center justify-center gap-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete Stored Preferences &amp; Feedback</span>
              </button>

              {extractedPrefs && extractedPrefs.inferredTags.length > 0 && (
                <div className="pt-3 border-t border-plum-700/15 dark:border-white/10 space-y-2">
                  <span className="text-[10px] font-bold uppercase tracking-wider text-muted">
                    Extracted Signals (Editable Above)
                  </span>
                  <div className="flex flex-wrap gap-1.5">
                    {extractedPrefs.inferredTags.map((t, idx) => (
                      <span
                        key={idx}
                        className={`text-[10px] px-2 py-0.5 rounded-full font-semibold border ${
                          t.source === 'explicit'
                            ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                            : 'bg-champagne-400/15 text-champagne-700 dark:text-champagne-300 border-champagne-400/30'
                        }`}
                      >
                        {t.label} ({t.source})
                      </span>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Optional Original Music Generation Panel */}
        {showGenerator && (!safety || !safety.prioritizeCrisisHelp) && (
          <div className="glass-panel rounded-3xl p-6 space-y-4 border border-champagne-400/30">
            <div className="flex items-center justify-between flex-wrap gap-2">
              <div>
                <h2 className="text-sm font-extrabold text-charcoal-900 dark:text-white flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-champagne-500" />
                  Create Original Mood-Based Music (Optional)
                </h2>
                <p className="text-xs text-muted mt-0.5">
                  Uses the server-side ElevenLabs adapter when your configured account quota permits. Never fabricates audio.
                </p>
              </div>
              <span className="text-[11px] font-mono px-2.5 py-1 rounded-full bg-cream-100 dark:bg-charcoal-800 text-muted">
                Selected: {mood || 'Peaceful'} • {language} • {genre}
              </span>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-3">
                <div>
                  <label className="text-[11px] font-bold text-muted block mb-1">Musical Theme / Concept</label>
                  <textarea
                    rows={3}
                    value={genTheme}
                    onChange={(e) => setGenTheme(e.target.value)}
                    placeholder="e.g. Create a gentle Bengali-inspired acoustic song about finding hope after a difficult day."
                    className="w-full p-3 rounded-2xl bg-white/80 dark:bg-charcoal-950/70 border border-plum-700/20 dark:border-white/10 text-xs text-charcoal-900 dark:text-white"
                  />
                </div>

                {!genInstrumental && (
                  <div>
                    <label className="text-[11px] font-bold text-muted block mb-1">Optional Original Lyrics</label>
                    <textarea
                      rows={3}
                      value={genLyrics}
                      onChange={(e) => setGenLyrics(e.target.value)}
                      placeholder="Write your own verse or chorus lines (requires Music-enabled ElevenLabs tier)..."
                      className="w-full p-3 rounded-2xl bg-white/80 dark:bg-charcoal-950/70 border border-plum-700/20 dark:border-white/10 text-xs font-mono text-charcoal-900 dark:text-white"
                    />
                  </div>
                )}
              </div>

              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="text-[11px] font-bold text-muted block mb-1">Format</label>
                    <select
                      value={genInstrumental ? 'instrumental' : 'vocal'}
                      onChange={(e) => setGenInstrumental(e.target.value === 'instrumental')}
                      className="w-full p-2.5 rounded-xl bg-white/80 dark:bg-charcoal-950/70 border border-plum-700/20 dark:border-white/10 text-xs text-charcoal-900 dark:text-white"
                    >
                      <option value="instrumental">Instrumental Only</option>
                      <option value="vocal">Vocal + Lyrics (Paid Music API)</option>
                    </select>
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-muted block mb-1">
                      Duration ({genDurationSec}s)
                    </label>
                    <input
                      type="range"
                      min={5}
                      max={45}
                      step={5}
                      value={genDurationSec}
                      onChange={(e) => setGenDurationSec(Number(e.target.value))}
                      className="w-full accent-champagne-500 mt-2"
                    />
                  </div>
                </div>

                {genError && (
                  <div className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-600 dark:text-rose-300 flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <p>{genError}</p>
                  </div>
                )}

                <button
                  type="button"
                  disabled={isGeneratingMusic}
                  onClick={handleGenerateOriginalMusic}
                  className="w-full py-3 px-4 rounded-2xl bg-gradient-to-r from-champagne-600 to-plum-700 hover:from-champagne-500 hover:to-plum-600 text-white text-xs font-extrabold flex items-center justify-center gap-2 disabled:opacity-50"
                >
                  {isGeneratingMusic ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Composing Original Piece...</span>
                    </>
                  ) : (
                    <>
                      <Sliders className="w-4 h-4" />
                      <span>Generate Original Music</span>
                    </>
                  )}
                </button>

                {generatedAudio && (
                  <div className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-bold text-charcoal-900 dark:text-white truncate">
                        {generatedAudio.title}
                      </p>
                      <p className="text-[10px] text-muted">
                        {generatedAudio.modelId} • {formatTime(generatedAudio.durationMs / 1000)}
                      </p>
                      {generatedAudio.note && (
                        <p className="text-[10px] text-emerald-600 dark:text-emerald-300 mt-0.5">
                          {generatedAudio.note}
                        </p>
                      )}
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() =>
                          play({
                            type: 'raw',
                            title: generatedAudio.title,
                            subtitle: 'Companion Original Composition',
                            audioUrl: generatedAudio.audioUrl,
                          })
                        }
                        className="p-2 rounded-xl bg-emerald-600 text-white"
                        title="Play Generated Audio"
                      >
                        <Play className="w-4 h-4" />
                      </button>
                      <button
                        type="button"
                        onClick={() => downloadAudioFile(generatedAudio.audioUrl, generatedAudio.title)}
                        className="p-2 rounded-xl bg-cream-100 dark:bg-charcoal-800 text-charcoal-900 dark:text-white"
                        title="Download MP3"
                      >
                        <Download className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* Search Error State */}
        {searchError && (
          <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-600 dark:text-rose-300 flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{searchError}</span>
          </div>
        )}

        {/* Validation Honesty Banner (shown when strict language/artist/era constraints excluded unverified tracks) */}
        {validation?.unverifiedNotice && !isSearching && (
          <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2.5">
            <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-500" />
            <div className="space-y-1">
              <p className="font-bold">Strict Metadata Verification Notice</p>
              <p className="leading-relaxed">{validation.unverifiedNotice}</p>
            </div>
          </div>
        )}

        {/* Recommendations Area */}
        {(!safety || safety.allowMusicDiscovery) && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-extrabold text-charcoal-900 dark:text-white flex items-center gap-2">
                <Music2 className="w-5 h-5 text-champagne-500" />
                <span>Recommended Tracks &amp; Permitted Listening Links</span>
              </h2>

              {providerStatuses.length > 0 && (
                <div className="flex flex-wrap items-center gap-1.5">
                  {providerStatuses.map((ps) => (
                    <span
                      key={ps.provider}
                      className={`text-[10px] font-mono px-2 py-0.5 rounded-full border ${
                        ps.status === 'ok'
                          ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25'
                          : ps.status === 'unconfigured'
                          ? 'bg-slate-500/10 text-muted border-white/10'
                          : 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border-amber-500/25'
                      }`}
                      title={ps.message}
                    >
                      {ps.provider}: {ps.status === 'ok' ? `${ps.resultCount} found` : ps.status}
                    </span>
                  ))}
                </div>
              )}
            </div>

            {isSearching ? (
              <div className="glass-panel rounded-3xl p-10 text-center space-y-2">
                <Loader2 className="w-7 h-7 animate-spin text-champagne-500 mx-auto" />
                <p className="text-sm font-semibold text-charcoal-900 dark:text-white">
                  Searching global catalogues &amp; ranking matches...
                </p>
                <p className="text-xs text-muted">
                  Respecting MusicBrainz and Apple iTunes rate limits and permissions.
                </p>
              </div>
            ) : hasSearched && recommendations.length === 0 ? (
              <div className="glass-panel rounded-3xl p-8 text-center space-y-2">
                <Music2 className="w-8 h-8 text-muted mx-auto" />
                <p className="text-sm font-bold text-charcoal-900 dark:text-white">
                  No matching tracks were returned for those filters
                </p>
                <p className="text-xs text-muted max-w-md mx-auto">
                  Try broadening the language or genre selector, or entering a specific artist or song title.
                </p>
              </div>
            ) : !hasSearched ? (
              <div className="glass-panel rounded-3xl p-8 text-center space-y-2">
                <Volume2 className="w-8 h-8 text-champagne-500 mx-auto" />
                <p className="text-sm font-bold text-charcoal-900 dark:text-white">
                  Ready when you are
                </p>
                <p className="text-xs text-muted max-w-md mx-auto">
                  Pick one of the example listening requests above or describe your own language, mood, and context.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {recommendations.map((track) => {
                  const isThisPlaying =
                    current?.type === 'raw' &&
                    track.previewUrl &&
                    current.audioUrl === track.previewUrl &&
                    isPlaying;
                  const fb = sessionTrackFeedback[track.id];

                  return (
                    <div
                      key={track.id}
                      className="glass-panel rounded-3xl p-5 flex flex-col justify-between gap-4 hover:border-champagne-400/40 transition-all"
                    >
                      <div className="space-y-3">
                        <div className="flex items-start gap-3.5">
                          {track.artworkUrl ? (
                            // eslint-disable-next-line @next/next/no-img-element
                            <img
                              src={track.artworkUrl}
                              alt={track.title}
                              className="w-14 h-14 rounded-2xl object-cover shrink-0 border border-white/10"
                            />
                          ) : (
                            <div className="w-14 h-14 rounded-2xl bg-plum-700/20 border border-white/10 flex items-center justify-center shrink-0">
                              <Music2 className="w-6 h-6 text-champagne-400" />
                            </div>
                          )}

                          <div className="min-w-0 flex-1">
                            <div className="flex items-start justify-between gap-2">
                              <h3 className="text-sm font-extrabold text-charcoal-900 dark:text-white truncate">
                                {track.title}
                              </h3>
                              <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-champagne-400/15 text-champagne-700 dark:text-champagne-300 shrink-0">
                                Score {track.score}
                              </span>
                            </div>
                            <p className="text-xs font-semibold text-muted truncate">
                              {track.artist}
                              {track.album ? ` • ${track.album}` : ''}
                            </p>
                            <div className="flex flex-wrap items-center gap-1.5 mt-1.5 text-[10px] text-muted">
                              <span className="px-2 py-0.5 rounded-full bg-cream-100 dark:bg-charcoal-800 font-semibold">
                                {track.genre}
                              </span>
                              {track.languageTag && (
                                <span className="px-2 py-0.5 rounded-full bg-cream-100 dark:bg-charcoal-800">
                                  {track.languageTag} ({track.languageConfidence})
                                </span>
                              )}
                              {track.releaseYear && <span>{track.releaseYear}</span>}
                              {track.attributedSources.map((src) => (
                                <span
                                  key={src}
                                  className="px-1.5 py-0.5 rounded bg-plum-700/15 text-champagne-600 dark:text-champagne-300 uppercase font-bold"
                                >
                                  {src}
                                </span>
                              ))}
                            </div>
                          </div>
                        </div>

                        <p className="text-xs text-charcoal-800 dark:text-lavender-200 leading-relaxed bg-cream-100/50 dark:bg-charcoal-950/40 p-2.5 rounded-xl border border-plum-700/10 dark:border-white/5">
                          {track.explanation}
                        </p>
                      </div>

                      <div className="space-y-3 pt-2 border-t border-plum-700/15 dark:border-white/10">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          {track.playbackAvailable && track.previewUrl ? (
                            <button
                              type="button"
                              onClick={() => {
                                if (isThisPlaying) {
                                  pause();
                                } else {
                                  play({
                                    type: 'raw',
                                    title: track.title,
                                    subtitle: `${track.artist} • 30s Authorised Preview`,
                                    audioUrl: track.previewUrl!,
                                  });
                                }
                              }}
                              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all ${
                                isThisPlaying
                                  ? 'bg-emerald-600 text-white'
                                  : 'bg-champagne-500/20 hover:bg-champagne-500/30 text-champagne-700 dark:text-champagne-300 border border-champagne-400/30'
                              }`}
                            >
                              {isThisPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                              <span>{isThisPlaying ? 'Pause Preview' : 'Play 30s Preview'}</span>
                            </button>
                          ) : (
                            <span className="text-[11px] text-muted italic">
                              Metadata only — no stream preview provided
                            </span>
                          )}

                          <a
                            href={track.authorizedUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 text-xs font-bold text-champagne-600 dark:text-champagne-300 hover:underline"
                          >
                            <span>{track.authorizedDestinationLabel}</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        </div>

                        {/* Feedback Buttons */}
                        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                          <span className="text-muted mr-1">Feedback:</span>
                          <button
                            type="button"
                            onClick={() => handleFeedback(track, 'helped')}
                            className={`px-2.5 py-1 rounded-lg border flex items-center gap-1 font-semibold transition-colors ${
                              fb === 'helped'
                                ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border-emerald-500/40'
                                : 'bg-cream-100/60 dark:bg-charcoal-800/60 text-muted border-white/5 hover:text-emerald-500'
                            }`}
                          >
                            {fb === 'helped' ? <CheckCircle2 className="w-3 h-3" /> : <ThumbsUp className="w-3 h-3" />}
                            <span>This helped</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleFeedback(track, 'not_quite_right')}
                            className={`px-2.5 py-1 rounded-lg border flex items-center gap-1 font-semibold transition-colors ${
                              fb === 'not_quite_right'
                                ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300 border-amber-500/40'
                                : 'bg-cream-100/60 dark:bg-charcoal-800/60 text-muted border-white/5 hover:text-amber-500'
                            }`}
                          >
                            <ThumbsDown className="w-3 h-3" />
                            <span>Not quite right</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleFeedback(track, 'try_different')}
                            className="px-2.5 py-1 rounded-lg border bg-cream-100/60 dark:bg-charcoal-800/60 text-muted border-white/5 hover:text-champagne-400 flex items-center gap-1 font-semibold"
                          >
                            <RefreshCw className="w-3 h-3" />
                            <span>Try something different</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </AppShell>
  );
}
