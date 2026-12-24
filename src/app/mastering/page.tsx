'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  SlidersHorizontal,
  Upload,
  Play,
  Pause,
  Square,
  RotateCcw,
  Download,
  Volume2,
  ShieldCheck,
  Sparkles,
  Loader2,
  XCircle,
  CheckCircle2,
  AlertTriangle,
  ArrowLeftRight,
  Scissors,
  Waves,
} from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { useToast } from '@/context/ToastContext';
import { audioBufferToWav } from '@/lib/wav-encoder';
import {
  DEFAULT_MASTERING_SETTINGS,
  MASTERING_PRESETS,
  clampMasteringSettings,
  type MasteringPreset,
  type MasteringSettings,
} from '@/lib/mastering/mastering-presets';
import {
  analyzeAudioBufferMetrics,
  buildMasteringChain,
  computeWaveformBars,
  dbToLinear,
  linearToDb,
  renderMasteredAudioBuffer,
  type BufferMetrics,
} from '@/lib/mastering/mastering-engine';
import { formatTime } from '@/lib/utils';

const MAX_IMPORT_BYTES = 150 * 1024 * 1024; // 150 MB safety cap

function createDemoReferenceBuffer(ctx: AudioContext): AudioBuffer {
  const sampleRate = ctx.sampleRate || 44100;
  const durationSec = 6;
  const length = sampleRate * durationSec;
  const buffer = ctx.createBuffer(2, length, sampleRate);
  const left = buffer.getChannelData(0);
  const right = buffer.getChannelData(1);

  for (let i = 0; i < length; i++) {
    const t = i / sampleRate;
    const beatEnv = Math.exp(-((t % 0.75) * 4.5));
    const bass = Math.sin(2 * Math.PI * 110 * t) * 0.25 * (0.5 + 0.5 * beatEnv);
    const padL =
      Math.sin(2 * Math.PI * 220 * t) * 0.14 +
      Math.sin(2 * Math.PI * 330 * t) * 0.1 +
      Math.sin(2 * Math.PI * 880 * t) * 0.05;
    const padR =
      Math.sin(2 * Math.PI * 220.4 * t) * 0.14 +
      Math.sin(2 * Math.PI * 330.6 * t) * 0.1 +
      Math.sin(2 * Math.PI * 1320 * t) * 0.04;
    const shimmer = Math.sin(2 * Math.PI * 440 * t) * 0.08 * beatEnv;

    left[i] = (bass + padL + shimmer) * 0.75;
    right[i] = (bass + padR + shimmer * 0.9) * 0.75;
  }

  return buffer;
}

export default function SonicMasteringSuitePage() {
  const { success, warning, error } = useToast();

  // Decoded Immutable Source Audio State
  const [sourceBuffer, setSourceBuffer] = useState<AudioBuffer | null>(null);
  const [sourceFileName, setSourceFileName] = useState<string>('');
  const [sourceMetrics, setSourceMetrics] = useState<BufferMetrics | null>(null);
  const [waveformBars, setWaveformBars] = useState<number[]>([]);
  const [isDecoding, setIsDecoding] = useState(false);
  const [importError, setImportError] = useState<string | null>(null);

  // Mastering DSP State
  const [settings, setSettings] = useState<MasteringSettings>(DEFAULT_MASTERING_SETTINGS);
  const [activePresetId, setActivePresetId] = useState<string>('flat');
  const [compareMode, setCompareMode] = useState<'processed' | 'original'>('processed');

  // Playback & Metering State
  const [isPlaying, setIsPlaying] = useState(false);
  const [playheadSec, setPlayheadSec] = useState(0);
  const [liveMeter, setLiveMeter] = useState<{ peakDbfs: number; rmsDbfs: number }>({
    peakDbfs: -60,
    rmsDbfs: -60,
  });

  // Offline Export State
  const [isExporting, setIsExporting] = useState(false);
  const [exportProgress, setExportProgress] = useState<{ pct: number; label: string } | null>(null);
  const [exportedArtifact, setExportedArtifact] = useState<{
    blobUrl: string;
    fileName: string;
    metrics: BufferMetrics;
    byteSize: number;
    normGainDb: number;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const waveformCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const activeSourceNodeRef = useRef<AudioBufferSourceNode | null>(null);
  const fadeGainRef = useRef<GainNode | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const rafRef = useRef<number | null>(null);
  const playStartWallTimeRef = useRef<number>(0);
  const playOffsetAtStartRef = useRef<number>(0);
  const exportAbortRef = useRef<AbortController | null>(null);
  const exportedBlobUrlRef = useRef<string | null>(null);

  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const compareModeRef = useRef(compareMode);
  compareModeRef.current = compareMode;

  const ensureAudioContext = useCallback(() => {
    if (typeof window === 'undefined') return null;
    if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return null;
      audioCtxRef.current = new Ctx();
    }
    return audioCtxRef.current;
  }, []);

  const stopPlayback = useCallback((resetCursorToTrimStart = false) => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (activeSourceNodeRef.current) {
      try {
        activeSourceNodeRef.current.onended = null;
        activeSourceNodeRef.current.stop();
        activeSourceNodeRef.current.disconnect();
      } catch {
        // already stopped
      }
      activeSourceNodeRef.current = null;
    }
    if (fadeGainRef.current) {
      try {
        fadeGainRef.current.disconnect();
      } catch {
        // ignore
      }
      fadeGainRef.current = null;
    }
    analyserRef.current = null;
    setIsPlaying(false);
    setLiveMeter({ peakDbfs: -60, rmsDbfs: -60 });

    if (resetCursorToTrimStart) {
      setPlayheadSec(settingsRef.current.trim.trimStartSec);
    }
  }, []);

  // Cleanup AudioContext, RAF loops, and ObjectURLs cleanly on unmount
  useEffect(() => {
    return () => {
      stopPlayback(false);
      if (exportAbortRef.current) {
        exportAbortRef.current.abort();
      }
      if (exportedBlobUrlRef.current) {
        URL.revokeObjectURL(exportedBlobUrlRef.current);
      }
      if (audioCtxRef.current && audioCtxRef.current.state !== 'closed') {
        audioCtxRef.current.close().catch(() => {});
      }
    };
  }, [stopPlayback]);

  const loadDecodedBuffer = useCallback(
    (buffer: AudioBuffer, displayName: string) => {
      stopPlayback(false);
      if (buffer.duration < 0.05) {
        setImportError('Audio file is too short to master (< 50 ms).');
        return;
      }

      const metrics = analyzeAudioBufferMetrics(buffer);
      setSourceBuffer(buffer);
      setSourceFileName(displayName);
      setSourceMetrics(metrics);
      setWaveformBars(computeWaveformBars(buffer, 128));
      setImportError(null);
      setPlayheadSec(0);

      setSettings((prev) => ({
        ...prev,
        trim: {
          trimStartSec: 0,
          trimEndSec: Number(buffer.duration.toFixed(2)),
          fadeInSec: 0,
          fadeOutSec: 0,
        },
      }));
    },
    [stopPlayback]
  );

  const handleFileImport = async (file: File) => {
    setImportError(null);
    if (file.size > MAX_IMPORT_BYTES) {
      const msg = 'File exceeds 150 MB browser mastering safety limit. Trim or compress it first.';
      setImportError(msg);
      error('File Too Large', msg);
      return;
    }
    if (file.size === 0) {
      setImportError('Selected audio file is empty (0 bytes).');
      return;
    }

    const ctx = ensureAudioContext();
    if (!ctx) {
      setImportError('Web Audio API is unavailable in this browser.');
      return;
    }

    setIsDecoding(true);
    try {
      const arrBuf = await file.arrayBuffer();
      const decoded = await ctx.decodeAudioData(arrBuf);
      loadDecodedBuffer(decoded, file.name);
      success(
        'Audio Loaded',
        `${file.name} (${formatTime(decoded.duration)}, ${decoded.numberOfChannels === 1 ? 'Mono' : 'Stereo'})`
      );
    } catch {
      const msg = `Could not decode "${file.name}". Ensure it is a valid WAV, MP3, FLAC, OGG, or M4A file supported by your browser.`;
      setImportError(msg);
      error('Decode Failed', msg);
    } finally {
      setIsDecoding(false);
    }
  };

  const handleLoadDemoReference = () => {
    const ctx = ensureAudioContext();
    if (!ctx) return;
    const demo = createDemoReferenceBuffer(ctx);
    loadDecodedBuffer(demo, 'sonicforge-reference-demo.wav');
    success('Demo Audio Loaded', 'Loaded 6s stereo reference buffer cleanly.');
  };

  // Start playback from a given offset in seconds with exact DSP & fade parity
  const startPlaybackAt = useCallback(
    async (offsetSec?: number, overrideCompare?: 'processed' | 'original') => {
      if (!sourceBuffer) return;
      const ctx = ensureAudioContext();
      if (!ctx) return;

      if (ctx.state === 'suspended') {
        await ctx.resume();
      }

      stopPlayback(false);

      const s = clampMasteringSettings(settingsRef.current, sourceBuffer.duration);
      const activeCompare = overrideCompare ?? compareModeRef.current;
      const isBypassed = activeCompare === 'original';

      const trimStart = s.trim.trimStartSec;
      const trimEnd = s.trim.trimEndSec > trimStart ? s.trim.trimEndSec : sourceBuffer.duration;
      const requestedOffset = offsetSec !== undefined ? offsetSec : playheadSec;
      const startAt =
        requestedOffset >= trimStart && requestedOffset < trimEnd - 0.05
          ? requestedOffset
          : trimStart;
      const playDuration = Math.max(0.05, trimEnd - startAt);

      // Estimate level-matched A/B gain when toggling Original (A) vs Processed (B)
      const estimatedProcessedGainDb =
        (s.compressor.enabled ? s.compressor.makeupGainDb * 0.65 : 0) +
        s.loudness.outputGainDb;
      const abMatchedGainLinear = isBypassed
        ? Math.max(0.4, Math.min(2.8, dbToLinear(estimatedProcessedGainDb)))
        : 1.0;

      const sourceNode = ctx.createBufferSource();
      sourceNode.buffer = sourceBuffer;

      const fadeGain = ctx.createGain();
      fadeGain.gain.setValueAtTime(1.0, ctx.currentTime);

      // Schedule fade-in and fade-out curves accurately relative to startAt
      const elapsedIntoTrim = startAt - trimStart;
      if (s.trim.fadeInSec > 0 && elapsedIntoTrim < s.trim.fadeInSec) {
        const currentFadeRatio = elapsedIntoTrim / s.trim.fadeInSec;
        const remainingFadeIn = s.trim.fadeInSec - elapsedIntoTrim;
        fadeGain.gain.setValueAtTime(Math.max(0, Math.min(1, currentFadeRatio)), ctx.currentTime);
        fadeGain.gain.linearRampToValueAtTime(1.0, ctx.currentTime + remainingFadeIn);
      }
      if (s.trim.fadeOutSec > 0 && playDuration > 0.02) {
        const fadeOutStartRel = Math.max(0, playDuration - s.trim.fadeOutSec);
        if (fadeOutStartRel === 0) {
          const remainingRatio = Math.max(0, Math.min(1, playDuration / s.trim.fadeOutSec));
          fadeGain.gain.setValueAtTime(remainingRatio, ctx.currentTime);
        } else {
          fadeGain.gain.setValueAtTime(1.0, ctx.currentTime + fadeOutStartRel);
        }
        fadeGain.gain.linearRampToValueAtTime(0, ctx.currentTime + playDuration);
      }

      const chain = buildMasteringChain(ctx, s, sourceBuffer.numberOfChannels, {
        bypassAll: isBypassed,
        abMatchedGainLinear,
        withAnalyser: true,
      });

      sourceNode.connect(fadeGain);
      fadeGain.connect(chain.inputNode);
      chain.outputNode.connect(ctx.destination);

      activeSourceNodeRef.current = sourceNode;
      fadeGainRef.current = fadeGain;
      analyserRef.current = chain.analyserNode || null;
      playStartWallTimeRef.current = ctx.currentTime;
      playOffsetAtStartRef.current = startAt;

      sourceNode.onended = () => {
        if (activeSourceNodeRef.current === sourceNode) {
          stopPlayback(true);
        }
      };

      sourceNode.start(0, startAt, playDuration);
      setIsPlaying(true);

      const timeData = new Float32Array(2048);
      const tick = () => {
        if (!activeSourceNodeRef.current || !audioCtxRef.current) return;
        const elapsed = audioCtxRef.current.currentTime - playStartWallTimeRef.current;
        const currentPos = playOffsetAtStartRef.current + elapsed;
        setPlayheadSec(Math.min(trimEnd, currentPos));

        if (analyserRef.current) {
          analyserRef.current.getFloatTimeDomainData(timeData);
          let peak = 0;
          let sumSq = 0;
          for (let i = 0; i < timeData.length; i++) {
            const v = Math.abs(timeData[i]);
            if (v > peak) peak = v;
            sumSq += timeData[i] * timeData[i];
          }
          const rms = Math.sqrt(sumSq / timeData.length);
          setLiveMeter({
            peakDbfs: Math.max(-60, Math.min(0, linearToDb(peak))),
            rmsDbfs: Math.max(-60, Math.min(0, linearToDb(rms))),
          });
        }
        rafRef.current = requestAnimationFrame(tick);
      };
      rafRef.current = requestAnimationFrame(tick);
    },
    [ensureAudioContext, playheadSec, sourceBuffer, stopPlayback]
  );

  // Hot-restart cleanly when DSP/A-B parameters change while playing
  const restartIfPlaying = useCallback(
    (nextCompare?: 'processed' | 'original') => {
      if (!isPlaying || !audioCtxRef.current) return;
      const elapsed = audioCtxRef.current.currentTime - playStartWallTimeRef.current;
      const exactPos = playOffsetAtStartRef.current + elapsed;
      startPlaybackAt(exactPos, nextCompare);
    },
    [isPlaying, startPlaybackAt]
  );

  // Draw interactive waveform canvas with trim bounds, fades & playhead
  useEffect(() => {
    const canvas = waveformCanvasRef.current;
    if (!canvas) return;
    const ctx2d = canvas.getContext('2d');
    if (!ctx2d) return;

    const width = canvas.width;
    const height = canvas.height;
    ctx2d.clearRect(0, 0, width, height);

    if (!sourceBuffer || waveformBars.length === 0) return;

    const dur = Math.max(0.01, sourceBuffer.duration);
    const s = clampMasteringSettings(settings, dur);
    const startNorm = s.trim.trimStartSec / dur;
    const endNorm = s.trim.trimEndSec / dur;
    const playNorm = playheadSec / dur;

    // Highlight active trimmed window
    const xStart = startNorm * width;
    const xEnd = endNorm * width;
    ctx2d.fillStyle = 'rgba(212, 175, 55, 0.08)';
    ctx2d.fillRect(xStart, 0, Math.max(2, xEnd - xStart), height);

    // Draw bars
    const barW = width / waveformBars.length;
    const midY = height / 2;

    for (let i = 0; i < waveformBars.length; i++) {
      const posNorm = i / waveformBars.length;
      const inTrim = posNorm >= startNorm && posNorm <= endNorm;
      const played = posNorm <= playNorm && posNorm >= startNorm;
      const barH = Math.max(4, waveformBars[i] * (height - 16));

      ctx2d.fillStyle = !inTrim
        ? 'rgba(148, 163, 184, 0.25)'
        : played
          ? '#d4af37'
          : 'rgba(192, 132, 252, 0.55)';
      ctx2d.fillRect(i * barW + 1, midY - barH / 2, Math.max(1.5, barW - 2), barH);
    }

    // Draw fade slopes inside trimmed region
    if (s.trim.fadeInSec > 0) {
      const fadeInX = ((s.trim.trimStartSec + s.trim.fadeInSec) / dur) * width;
      ctx2d.strokeStyle = '#34d399';
      ctx2d.lineWidth = 2;
      ctx2d.beginPath();
      ctx2d.moveTo(xStart, height - 4);
      ctx2d.lineTo(fadeInX, 6);
      ctx2d.stroke();
    }
    if (s.trim.fadeOutSec > 0) {
      const fadeOutStartX = ((s.trim.trimEndSec - s.trim.fadeOutSec) / dur) * width;
      ctx2d.strokeStyle = '#fb7185';
      ctx2d.lineWidth = 2;
      ctx2d.beginPath();
      ctx2d.moveTo(fadeOutStartX, 6);
      ctx2d.lineTo(xEnd, height - 4);
      ctx2d.stroke();
    }

    // Playhead cursor
    const playX = Math.max(0, Math.min(width - 2, playNorm * width));
    ctx2d.fillStyle = '#ffffff';
    ctx2d.fillRect(playX, 0, 2, height);
  }, [waveformBars, sourceBuffer, settings, playheadSec]);

  const applyPreset = (preset: MasteringPreset) => {
    setActivePresetId(preset.id);
    setCompareMode('processed');
    setSettings((prev) => {
      const next: MasteringSettings = {
        ...preset.settings,
        eq: { ...preset.settings.eq },
        compressor: { ...preset.settings.compressor },
        stereo: { ...preset.settings.stereo },
        reverb: { ...preset.settings.reverb },
        delay: { ...preset.settings.delay },
        loudness: { ...preset.settings.loudness },
        trim: prev.trim,
      };
      settingsRef.current = next;
      return next;
    });
    setTimeout(() => restartIfPlaying('processed'), 20);
  };

  const resetAllSettings = () => {
    setActivePresetId('flat');
    setCompareMode('processed');
    setSettings((prev) => {
      const dur = sourceBuffer?.duration || 0;
      const reset: MasteringSettings = {
        ...DEFAULT_MASTERING_SETTINGS,
        trim: {
          trimStartSec: 0,
          trimEndSec: Number(dur.toFixed(2)),
          fadeInSec: 0,
          fadeOutSec: 0,
        },
      };
      settingsRef.current = reset;
      return reset;
    });
    setTimeout(() => restartIfPlaying('processed'), 20);
  };

  const updateSettings = (updater: (prev: MasteringSettings) => MasteringSettings) => {
    setActivePresetId('custom');
    setSettings((prev) => {
      const next = updater(prev);
      settingsRef.current = next;
      return next;
    });
    setTimeout(() => restartIfPlaying(), 20);
  };

  const handleExportMasteredWav = async () => {
    if (!sourceBuffer) {
      warning('No Audio Loaded', 'Import an audio file or load the reference buffer first.');
      return;
    }

    if (exportAbortRef.current) {
      exportAbortRef.current.abort();
    }
    const abortCtrl = new AbortController();
    exportAbortRef.current = abortCtrl;

    setIsExporting(true);
    setExportProgress({ pct: 5, label: 'Starting offline Web Audio render...' });

    try {
      const { renderedBuffer, metrics, appliedNormGainDb } = await renderMasteredAudioBuffer(
        sourceBuffer,
        settings,
        {
          bypassAll: false,
          abortSignal: abortCtrl.signal,
          onProgress: (pct, label) => setExportProgress({ pct, label }),
        }
      );

      // Verify rendered output isn't broken/silent when source had real signal
      if (sourceMetrics && sourceMetrics.peakLinear > 0.0005 && metrics.peakLinear === 0) {
        throw new Error('Rendered WAV buffer was unexpectedly silent. Check trim and gain controls.');
      }

      setExportProgress({ pct: 97, label: 'Encoding 16-bit PCM WAV...' });
      const wavBlob = audioBufferToWav(renderedBuffer);

      if (exportedBlobUrlRef.current) {
        URL.revokeObjectURL(exportedBlobUrlRef.current);
      }
      const blobUrl = URL.createObjectURL(wavBlob);
      exportedBlobUrlRef.current = blobUrl;

      const baseName = (sourceFileName || 'sonicforge-master').replace(/\.[^/.]+$/, '');
      const outFileName = `${baseName}-mastered.wav`;

      setExportedArtifact({
        blobUrl,
        fileName: outFileName,
        metrics,
        byteSize: wavBlob.size,
        normGainDb: appliedNormGainDb,
      });

      const a = document.createElement('a');
      a.href = blobUrl;
      a.download = outFileName;
      document.body.appendChild(a);
      a.click();
      a.remove();

      success(
        'Mastered WAV Exported',
        `${outFileName} (${formatTime(metrics.durationSec)}, Peak ${metrics.peakDbfs.toFixed(1)} dBFS)`
      );
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        warning('Export Cancelled', 'Offline render was cancelled cleanly.');
      } else {
        const msg = err instanceof Error ? err.message : 'Unable to export mastered audio.';
        error('Export Failed', msg);
      }
    } finally {
      setIsExporting(false);
      setExportProgress(null);
      exportAbortRef.current = null;
    }
  };

  const handleLoadExportedForVerification = async () => {
    if (!exportedArtifact) return;
    const ctx = ensureAudioContext();
    if (!ctx) return;
    try {
      const res = await fetch(exportedArtifact.blobUrl);
      const arr = await res.arrayBuffer();
      const decoded = await ctx.decodeAudioData(arr);
      setCompareMode('original'); // View/play raw exported WAV cleanly without double-processing
      loadDecodedBuffer(decoded, exportedArtifact.fileName);
      success(
        'Exported WAV Re-opened',
        `Verified playable WAV (${formatTime(decoded.duration)}, Peak ${analyzeAudioBufferMetrics(decoded).peakDbfs.toFixed(1)} dBFS). Switched to A (Direct) so you hear it without double DSP.`
      );
    } catch {
      error('Verification Error', 'Could not decode the exported WAV blob.');
    }
  };

  const safeDur = sourceBuffer?.duration || 0;
  const clamped = useMemo(() => clampMasteringSettings(settings, safeDur), [settings, safeDur]);
  const isMono = sourceBuffer ? sourceBuffer.numberOfChannels === 1 : false;

  return (
    <AppShell>
      <div className="space-y-6 max-w-6xl mx-auto">
        {/* Hero Header */}
        <div className="relative rounded-3xl glass-panel-elevated p-6 sm:p-8 overflow-hidden">
          <div className="relative z-10 max-w-3xl space-y-2.5">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-champagne-400/15 border border-champagne-400/30 text-champagne-700 dark:text-champagne-300 text-xs font-bold">
              <SlidersHorizontal className="w-3.5 h-3.5" />
              100% Client-Side Web Audio DSP Toolkit • No API Key Needed
            </span>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-charcoal-900 dark:text-white">
              Sonic Mastering Suite
            </h1>
            <p className="text-sm text-muted leading-relaxed">
              Built-in audio-engineering toolkit powered by Web Audio API nodes and offline WAV rendering. Adjust multi-band EQ, compression, stereo imaging, effects, fades, and peak-safe output without uploading private audio to external servers.
            </p>
          </div>
        </div>

        {/* Audio Import, Demo Loader & File Metadata Bar */}
        <div className="glass-panel rounded-3xl p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <input
                ref={fileInputRef}
                type="file"
                accept="audio/*,.wav,.mp3,.flac,.ogg,.m4a,.aac,.webm"
                className="hidden"
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  if (file) handleFileImport(file);
                  e.target.value = '';
                }}
              />
              <button
                type="button"
                disabled={isDecoding}
                onClick={() => fileInputRef.current?.click()}
                className="px-4 py-2.5 rounded-2xl bg-gradient-to-r from-plum-600 to-champagne-600 hover:from-plum-500 hover:to-champagne-500 text-white text-xs font-extrabold inline-flex items-center gap-2 shadow-lg disabled:opacity-50"
              >
                {isDecoding ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                <span>{isDecoding ? 'Decoding Audio...' : 'Import Audio File'}</span>
              </button>

              <button
                type="button"
                onClick={handleLoadDemoReference}
                className="px-3.5 py-2.5 rounded-2xl bg-cream-100 dark:bg-charcoal-800 hover:bg-champagne-400/20 text-charcoal-900 dark:text-lavender-100 border border-plum-700/15 dark:border-white/10 text-xs font-bold inline-flex items-center gap-1.5"
              >
                <Sparkles className="w-3.5 h-3.5 text-champagne-500" />
                <span>Load 6s Reference Audio</span>
              </button>
            </div>

            <div className="flex items-center gap-2 text-[11px] text-emerald-700 dark:text-emerald-300 font-semibold">
              <ShieldCheck className="w-4 h-4 shrink-0" />
              <span>Private Local Processing — audio stays in your browser</span>
            </div>
          </div>

          {importError && (
            <div className="p-3 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-600 dark:text-rose-300 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{importError}</span>
            </div>
          )}

          {sourceBuffer && sourceMetrics && (
            <div className="space-y-3 pt-2 border-t border-plum-700/15 dark:border-white/10">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-extrabold text-charcoal-900 dark:text-white">
                    {sourceFileName}
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-cream-100 dark:bg-charcoal-800 text-[11px] font-mono">
                    {formatTime(sourceBuffer.duration)} • {sourceBuffer.numberOfChannels === 1 ? 'Mono' : 'Stereo'} •{' '}
                    {sourceBuffer.sampleRate} Hz
                  </span>
                  <span className="px-2 py-0.5 rounded-full bg-plum-700/15 text-champagne-700 dark:text-champagne-300 text-[11px] font-mono">
                    Source Peak: {sourceMetrics.peakDbfs.toFixed(1)} dBFS | RMS: {sourceMetrics.rmsDbfs.toFixed(1)} dBFS
                  </span>
                </div>

                {/* Live Output Peak / RMS Meter */}
                <div className="flex items-center gap-3 text-[11px] font-mono text-muted">
                  <span>
                    Monitor ({compareMode === 'processed' ? 'B Processed' : 'A Original'}): Peak{' '}
                    <strong className={liveMeter.peakDbfs > -0.5 ? 'text-rose-500' : 'text-emerald-500'}>
                      {liveMeter.peakDbfs.toFixed(1)} dBFS
                    </strong>{' '}
                    • RMS {liveMeter.rmsDbfs.toFixed(1)} dBFS
                  </span>
                </div>
              </div>

              {/* Interactive Waveform Canvas */}
              <div className="relative rounded-2xl bg-charcoal-950/90 border border-white/10 p-2">
                <canvas
                  ref={waveformCanvasRef}
                  width={900}
                  height={96}
                  onClick={(e) => {
                    if (!sourceBuffer) return;
                    const rect = e.currentTarget.getBoundingClientRect();
                    const ratio = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
                    const targetTime = ratio * sourceBuffer.duration;
                    setPlayheadSec(targetTime);
                    if (isPlaying) {
                      startPlaybackAt(targetTime);
                    }
                  }}
                  className="w-full h-24 cursor-pointer rounded-xl"
                  title="Click anywhere on waveform to seek"
                />
              </div>

              {/* Transport + A/B Comparison + Export Action Row */}
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (isPlaying) {
                        stopPlayback(false);
                      } else {
                        startPlaybackAt();
                      }
                    }}
                    className="px-4 py-2 rounded-xl bg-champagne-500 hover:bg-champagne-400 text-charcoal-950 text-xs font-extrabold inline-flex items-center gap-1.5"
                  >
                    {isPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                    <span>{isPlaying ? 'Pause' : 'Play'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => stopPlayback(true)}
                    className="px-3 py-2 rounded-xl bg-cream-100 dark:bg-charcoal-800 text-xs font-bold inline-flex items-center gap-1"
                  >
                    <Square className="w-3.5 h-3.5" />
                    <span>Stop</span>
                  </button>

                  <span className="text-xs font-mono text-muted px-2">
                    {formatTime(playheadSec)} / {formatTime(clamped.trim.trimEndSec - clamped.trim.trimStartSec)}
                  </span>

                  {/* Level-Matched A/B Toggle */}
                  <button
                    type="button"
                    onClick={() => {
                      const nextMode = compareMode === 'processed' ? 'original' : 'processed';
                      setCompareMode(nextMode);
                      compareModeRef.current = nextMode;
                      restartIfPlaying(nextMode);
                    }}
                    className={`px-3.5 py-2 rounded-xl text-xs font-extrabold border inline-flex items-center gap-1.5 transition-colors ${
                      compareMode === 'processed'
                        ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/40'
                        : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/40'
                    }`}
                    title="Toggle between Processed (B) and Level-Matched Original (A)"
                  >
                    <ArrowLeftRight className="w-3.5 h-3.5" />
                    <span>
                      {compareMode === 'processed' ? 'B: Processed Audio' : 'A: Original (Bypassed)'}
                    </span>
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={resetAllSettings}
                    className="px-3 py-2 rounded-xl bg-cream-100 dark:bg-charcoal-800 text-xs font-bold inline-flex items-center gap-1.5 hover:text-champagne-500"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Reset All</span>
                  </button>

                  {isExporting ? (
                    <button
                      type="button"
                      onClick={() => exportAbortRef.current?.abort()}
                      className="px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-extrabold inline-flex items-center gap-1.5"
                    >
                      <XCircle className="w-3.5 h-3.5" />
                      <span>Cancel Export ({exportProgress?.pct || 0}%)</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleExportMasteredWav}
                      className="px-4 py-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow-lg"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Export Mastered WAV</span>
                    </button>
                  )}
                </div>
              </div>

              {exportProgress && (
                <div className="space-y-1">
                  <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
                    <div
                      className="h-full bg-emerald-500 transition-all duration-200"
                      style={{ width: `${exportProgress.pct}%` }}
                    />
                  </div>
                  <p className="text-[11px] text-muted">{exportProgress.label}</p>
                </div>
              )}

              {exportedArtifact && (
                <div className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 flex flex-wrap items-center justify-between gap-3 text-xs">
                  <div className="space-y-0.5">
                    <p className="font-extrabold text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Rendered WAV Ready: {exportedArtifact.fileName}</span>
                    </p>
                    <p className="text-[11px] text-muted font-mono">
                      Duration: {formatTime(exportedArtifact.metrics.durationSec)} •{' '}
                      {exportedArtifact.metrics.channels === 1 ? 'Mono' : 'Stereo'} • Output Peak:{' '}
                      {exportedArtifact.metrics.peakDbfs.toFixed(2)} dBFS • RMS:{' '}
                      {exportedArtifact.metrics.rmsDbfs.toFixed(2)} dBFS • Size:{' '}
                      {(exportedArtifact.byteSize / (1024 * 1024)).toFixed(2)} MB
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleLoadExportedForVerification}
                      className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white font-bold text-[11px]"
                    >
                      Load Exported WAV to Verify
                    </button>
                    <a
                      href={exportedArtifact.blobUrl}
                      download={exportedArtifact.fileName}
                      className="px-3 py-1.5 rounded-xl bg-white/80 dark:bg-charcoal-800 text-charcoal-900 dark:text-white font-bold text-[11px]"
                    >
                      Save Again
                    </a>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Starting Presets Shelf */}
        <div className="glass-panel rounded-3xl p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-xs font-extrabold uppercase tracking-wider text-charcoal-900 dark:text-white">
              Mastering Presets (Starting Points)
            </h2>
            <span className="text-[11px] text-muted">
              Manual DSP starting templates — fine-tune below to suit your mix. Not proprietary AI mastering.
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
            {MASTERING_PRESETS.map((preset) => (
              <button
                key={preset.id}
                type="button"
                onClick={() => applyPreset(preset)}
                className={`p-3 rounded-2xl text-left border transition-all space-y-1 ${
                  activePresetId === preset.id
                    ? 'bg-champagne-400/20 border-champagne-400 text-charcoal-900 dark:text-white'
                    : 'bg-cream-100/60 dark:bg-charcoal-950/50 border-plum-700/15 dark:border-white/5 hover:border-champagne-400/40'
                }`}
                title={preset.summary}
              >
                <p className="text-xs font-extrabold">{preset.name}</p>
                <p className="text-[10px] text-muted line-clamp-2">{preset.summary}</p>
              </button>
            ))}
          </div>
        </div>

        {/* DSP Rack: EQ, Dynamics, Stereo, Effects, Loudness, Trim */}
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* 5-Band Parametric/Shelf EQ + Noise & Rumble Cleanup */}
          <div className="glass-panel rounded-3xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-extrabold text-charcoal-900 dark:text-white flex items-center gap-2">
                <Waves className="w-4 h-4 text-champagne-500" />
                5-Band Equalizer &amp; Noise Cleanup
              </h2>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    updateSettings((p) => ({
                      ...p,
                      eq: { ...p.eq, lowDb: 0, lowMidDb: 0, midDb: 0, highMidDb: 0, highDb: 0 },
                    }))
                  }
                  className="text-[11px] font-bold text-muted hover:text-champagne-500"
                >
                  Reset EQ
                </button>
                <button
                  type="button"
                  onClick={() => updateSettings((p) => ({ ...p, eq: { ...p.eq, enabled: !p.eq.enabled } }))}
                  className={`text-[11px] font-bold px-2.5 py-1 rounded-lg ${
                    settings.eq.enabled
                      ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                      : 'bg-slate-500/20 text-muted'
                  }`}
                >
                  {settings.eq.enabled ? 'Active' : 'Bypassed'}
                </button>
              </div>
            </div>

            {/* Noise & Rumble Cleanup Stage */}
            <div className="p-3.5 rounded-2xl bg-cream-100/60 dark:bg-charcoal-950/50 border border-plum-700/15 dark:border-white/10 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <div>
                  <span className="font-bold">Noise &amp; Rumble Cleanup (High-Pass + Export Gate)</span>
                  <p className="text-[10px] text-muted">
                    Gently cuts low mic rumble (&lt;60–100 Hz) and attenuates quiet pause hiss on WAV export.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    updateSettings((p) => ({
                      ...p,
                      noiseCleanup: { ...p.noiseCleanup, enabled: !p.noiseCleanup.enabled },
                    }))
                  }
                  className={`text-[11px] font-bold px-2.5 py-1 rounded-lg shrink-0 ${
                    settings.noiseCleanup.enabled
                      ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                      : 'bg-slate-500/20 text-muted'
                  }`}
                >
                  {settings.noiseCleanup.enabled ? 'Cleanup On' : 'Bypassed'}
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3 text-[11px]">
                <div>
                  <div className="flex justify-between mb-0.5">
                    <span>Sub Rumble Cut</span>
                    <span className="font-mono">{settings.noiseCleanup.highPassHz} Hz</span>
                  </div>
                  <input
                    type="range"
                    min={20}
                    max={140}
                    step={5}
                    disabled={!settings.noiseCleanup.enabled}
                    value={settings.noiseCleanup.highPassHz}
                    onChange={(e) =>
                      updateSettings((p) => ({
                        ...p,
                        noiseCleanup: { ...p.noiseCleanup, highPassHz: Number(e.target.value) },
                      }))
                    }
                    className="w-full accent-champagne-500 disabled:opacity-40"
                  />
                </div>
                <div>
                  <div className="flex justify-between mb-0.5">
                    <span>Pause Gate Threshold</span>
                    <span className="font-mono">{settings.noiseCleanup.gateThresholdDb} dB</span>
                  </div>
                  <input
                    type="range"
                    min={-70}
                    max={-25}
                    step={2}
                    disabled={!settings.noiseCleanup.enabled}
                    value={settings.noiseCleanup.gateThresholdDb}
                    onChange={(e) =>
                      updateSettings((p) => ({
                        ...p,
                        noiseCleanup: {
                          ...p.noiseCleanup,
                          gateThresholdDb: Number(e.target.value),
                        },
                      }))
                    }
                    className="w-full accent-champagne-500 disabled:opacity-40"
                  />
                </div>
              </div>
            </div>

            <div className="space-y-3">
              {[
                { key: 'lowDb' as const, label: 'Low Shelf (80 Hz)', val: settings.eq.lowDb },
                { key: 'lowMidDb' as const, label: 'Low-Mid Mud Cut (250 Hz)', val: settings.eq.lowMidDb },
                { key: 'midDb' as const, label: 'Mid Presence (1.2 kHz)', val: settings.eq.midDb },
                { key: 'highMidDb' as const, label: 'Vocal Clarity (3.8 kHz)', val: settings.eq.highMidDb },
                { key: 'highDb' as const, label: 'High Air Shelf (10 kHz)', val: settings.eq.highDb },
              ].map((band) => (
                <div key={band.key} className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="font-semibold text-charcoal-800 dark:text-lavender-200">
                      {band.label}
                    </span>
                    <span className="font-mono text-champagne-600 dark:text-champagne-300">
                      {band.val > 0 ? `+${band.val.toFixed(1)}` : band.val.toFixed(1)} dB
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-12}
                    max={12}
                    step={0.5}
                    value={band.val}
                    disabled={!settings.eq.enabled}
                    onChange={(e) => {
                      const num = Number(e.target.value);
                      updateSettings((p) => ({ ...p, eq: { ...p.eq, [band.key]: num } }));
                    }}
                    className="w-full accent-champagne-500 disabled:opacity-40"
                  />
                </div>
              ))}
            </div>
          </div>

          {/* Dynamics Compressor & Loudness / Clipping Safety */}
          <div className="glass-panel rounded-3xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-extrabold text-charcoal-900 dark:text-white flex items-center gap-2">
                <Volume2 className="w-4 h-4 text-champagne-500" />
                Dynamics Compressor &amp; Loudness Safety
              </h2>
              <button
                type="button"
                onClick={() =>
                  updateSettings((p) => ({
                    ...p,
                    compressor: { ...p.compressor, enabled: !p.compressor.enabled },
                  }))
                }
                className={`text-[11px] font-bold px-2.5 py-1 rounded-lg ${
                  settings.compressor.enabled
                    ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                    : 'bg-slate-500/20 text-muted'
                }`}
              >
                {settings.compressor.enabled ? 'Comp Active' : 'Comp Bypassed'}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span>Threshold</span>
                  <span className="font-mono">{settings.compressor.thresholdDb} dB</span>
                </div>
                <input
                  type="range"
                  min={-40}
                  max={0}
                  step={1}
                  disabled={!settings.compressor.enabled}
                  value={settings.compressor.thresholdDb}
                  onChange={(e) =>
                    updateSettings((p) => ({
                      ...p,
                      compressor: { ...p.compressor, thresholdDb: Number(e.target.value) },
                    }))
                  }
                  className="w-full accent-champagne-500 disabled:opacity-40"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span>Ratio</span>
                  <span className="font-mono">{settings.compressor.ratio.toFixed(1)}:1</span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={12}
                  step={0.2}
                  disabled={!settings.compressor.enabled}
                  value={settings.compressor.ratio}
                  onChange={(e) =>
                    updateSettings((p) => ({
                      ...p,
                      compressor: { ...p.compressor, ratio: Number(e.target.value) },
                    }))
                  }
                  className="w-full accent-champagne-500 disabled:opacity-40"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span>Attack</span>
                  <span className="font-mono">{settings.compressor.attackMs} ms</span>
                </div>
                <input
                  type="range"
                  min={1}
                  max={100}
                  step={1}
                  disabled={!settings.compressor.enabled}
                  value={settings.compressor.attackMs}
                  onChange={(e) =>
                    updateSettings((p) => ({
                      ...p,
                      compressor: { ...p.compressor, attackMs: Number(e.target.value) },
                    }))
                  }
                  className="w-full accent-champagne-500 disabled:opacity-40"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span>Release</span>
                  <span className="font-mono">{settings.compressor.releaseMs} ms</span>
                </div>
                <input
                  type="range"
                  min={30}
                  max={600}
                  step={10}
                  disabled={!settings.compressor.enabled}
                  value={settings.compressor.releaseMs}
                  onChange={(e) =>
                    updateSettings((p) => ({
                      ...p,
                      compressor: { ...p.compressor, releaseMs: Number(e.target.value) },
                    }))
                  }
                  className="w-full accent-champagne-500 disabled:opacity-40"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-plum-700/15 dark:border-white/10">
              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span>Makeup Gain (Capped +12 dB)</span>
                  <span className="font-mono">+{settings.compressor.makeupGainDb.toFixed(1)} dB</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={12}
                  step={0.5}
                  disabled={!settings.compressor.enabled}
                  value={settings.compressor.makeupGainDb}
                  onChange={(e) =>
                    updateSettings((p) => ({
                      ...p,
                      compressor: { ...p.compressor, makeupGainDb: Number(e.target.value) },
                    }))
                  }
                  className="w-full accent-champagne-500 disabled:opacity-40"
                />
              </div>

              <div>
                <div className="flex justify-between text-xs mb-1">
                  <span>Output Trim Gain</span>
                  <span className="font-mono">
                    {settings.loudness.outputGainDb > 0
                      ? `+${settings.loudness.outputGainDb.toFixed(1)}`
                      : settings.loudness.outputGainDb.toFixed(1)}{' '}
                    dB
                  </span>
                </div>
                <input
                  type="range"
                  min={-18}
                  max={12}
                  step={0.5}
                  value={settings.loudness.outputGainDb}
                  onChange={(e) =>
                    updateSettings((p) => ({
                      ...p,
                      loudness: { ...p.loudness, outputGainDb: Number(e.target.value) },
                    }))
                  }
                  className="w-full accent-champagne-500"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 text-xs pt-1">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.loudness.normalizePeak}
                  onChange={(e) =>
                    updateSettings((p) => ({
                      ...p,
                      loudness: { ...p.loudness, normalizePeak: e.target.checked },
                    }))
                  }
                  className="accent-champagne-500"
                />
                <span>Peak Normalize WAV Export</span>
              </label>

              <select
                aria-label="Normalization target peak"
                disabled={!settings.loudness.normalizePeak}
                value={settings.loudness.targetPeakDbfs}
                onChange={(e) =>
                  updateSettings((p) => ({
                    ...p,
                    loudness: { ...p.loudness, targetPeakDbfs: Number(e.target.value) },
                  }))
                }
                className="px-2.5 py-1 rounded-lg bg-cream-100 dark:bg-charcoal-800 text-[11px] disabled:opacity-40"
              >
                <option value={-1.0}>-1.0 dBFS Safe Headroom</option>
                <option value={-0.3}>-0.3 dBFS Max Clean Peak</option>
              </select>

              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.loudness.limiterEnabled}
                  onChange={(e) =>
                    updateSettings((p) => ({
                      ...p,
                      loudness: { ...p.loudness, limiterEnabled: e.target.checked },
                    }))
                  }
                  className="accent-emerald-500"
                />
                <span>Clipping Safety Limiter</span>
              </label>
            </div>
          </div>

          {/* Stereo Imaging & Time Effects (Reverb / Delay) */}
          <div className="glass-panel rounded-3xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-extrabold text-charcoal-900 dark:text-white">
                Stereo Field &amp; Controlled Effects
              </h2>
              <button
                type="button"
                disabled={isMono}
                onClick={() =>
                  updateSettings((p) => ({ ...p, stereo: { ...p.stereo, enabled: !p.stereo.enabled } }))
                }
                className={`text-[11px] font-bold px-2.5 py-1 rounded-lg disabled:opacity-40 ${
                  settings.stereo.enabled && !isMono
                    ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                    : 'bg-slate-500/20 text-muted'
                }`}
              >
                {isMono ? 'Mono Source' : settings.stereo.enabled ? 'Stereo Active' : 'Stereo Bypassed'}
              </button>
            </div>

            {isMono ? (
              <p className="text-xs text-amber-600 dark:text-amber-300 bg-amber-500/10 p-2.5 rounded-xl">
                Loaded audio is single-channel (Mono). Stereo width and balance are disabled and mono channel count is preserved on export.
              </p>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span>Stereo Balance</span>
                    <span className="font-mono">
                      {settings.stereo.balance === 0
                        ? 'Center'
                        : settings.stereo.balance < 0
                          ? `L ${Math.abs(Math.round(settings.stereo.balance * 100))}%`
                          : `R ${Math.round(settings.stereo.balance * 100)}%`}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={-0.8}
                    max={0.8}
                    step={0.05}
                    disabled={!settings.stereo.enabled}
                    value={settings.stereo.balance}
                    onChange={(e) =>
                      updateSettings((p) => ({
                        ...p,
                        stereo: { ...p.stereo, balance: Number(e.target.value) },
                      }))
                    }
                    className="w-full accent-champagne-500 disabled:opacity-40"
                  />
                </div>

                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span>Conservative M/S Width</span>
                    <span className="font-mono">{Math.round(settings.stereo.width * 100)}%</span>
                  </div>
                  <input
                    type="range"
                    min={0.5}
                    max={1.45}
                    step={0.05}
                    disabled={!settings.stereo.enabled}
                    value={settings.stereo.width}
                    onChange={(e) =>
                      updateSettings((p) => ({
                        ...p,
                        stereo: { ...p.stereo, width: Number(e.target.value) },
                      }))
                    }
                    className="w-full accent-champagne-500 disabled:opacity-40"
                  />
                </div>
              </div>
            )}

            {/* Reverb */}
            <div className="pt-2 border-t border-plum-700/15 dark:border-white/10 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold">Algorithmic Room Reverb (Convolver)</span>
                <button
                  type="button"
                  onClick={() =>
                    updateSettings((p) => ({ ...p, reverb: { ...p.reverb, enabled: !p.reverb.enabled } }))
                  }
                  className={`text-[11px] font-bold px-2.5 py-0.5 rounded-lg ${
                    settings.reverb.enabled
                      ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                      : 'bg-slate-500/20 text-muted'
                  }`}
                >
                  {settings.reverb.enabled ? 'Active' : 'Bypassed'}
                </button>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <span className="text-[11px] text-muted">
                    Wet Mix ({Math.round(settings.reverb.mix * 100)}%)
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={0.4}
                    step={0.02}
                    disabled={!settings.reverb.enabled}
                    value={settings.reverb.mix}
                    onChange={(e) =>
                      updateSettings((p) => ({
                        ...p,
                        reverb: { ...p.reverb, mix: Number(e.target.value) },
                      }))
                    }
                    className="w-full accent-champagne-500 disabled:opacity-40"
                  />
                </div>
                <div>
                  <span className="text-[11px] text-muted">
                    Decay ({settings.reverb.decaySec.toFixed(1)}s)
                  </span>
                  <input
                    type="range"
                    min={0.4}
                    max={2.8}
                    step={0.1}
                    disabled={!settings.reverb.enabled}
                    value={settings.reverb.decaySec}
                    onChange={(e) =>
                      updateSettings((p) => ({
                        ...p,
                        reverb: { ...p.reverb, decaySec: Number(e.target.value) },
                      }))
                    }
                    className="w-full accent-champagne-500 disabled:opacity-40"
                  />
                </div>
              </div>
            </div>

            {/* Delay */}
            <div className="pt-2 border-t border-plum-700/15 dark:border-white/10 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-bold">Controlled Stereo Delay (Feedback Capped 40%)</span>
                <button
                  type="button"
                  onClick={() =>
                    updateSettings((p) => ({ ...p, delay: { ...p.delay, enabled: !p.delay.enabled } }))
                  }
                  className={`text-[11px] font-bold px-2.5 py-0.5 rounded-lg ${
                    settings.delay.enabled
                      ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                      : 'bg-slate-500/20 text-muted'
                  }`}
                >
                  {settings.delay.enabled ? 'Active' : 'Bypassed'}
                </button>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <span className="text-[11px] text-muted">{settings.delay.timeMs} ms</span>
                  <input
                    type="range"
                    min={40}
                    max={450}
                    step={10}
                    disabled={!settings.delay.enabled}
                    value={settings.delay.timeMs}
                    onChange={(e) =>
                      updateSettings((p) => ({
                        ...p,
                        delay: { ...p.delay, timeMs: Number(e.target.value) },
                      }))
                    }
                    className="w-full accent-champagne-500 disabled:opacity-40"
                  />
                </div>
                <div>
                  <span className="text-[11px] text-muted">
                    FB {Math.round(settings.delay.feedback * 100)}%
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={0.4}
                    step={0.02}
                    disabled={!settings.delay.enabled}
                    value={settings.delay.feedback}
                    onChange={(e) =>
                      updateSettings((p) => ({
                        ...p,
                        delay: { ...p.delay, feedback: Number(e.target.value) },
                      }))
                    }
                    className="w-full accent-champagne-500 disabled:opacity-40"
                  />
                </div>
                <div>
                  <span className="text-[11px] text-muted">
                    Mix {Math.round(settings.delay.mix * 100)}%
                  </span>
                  <input
                    type="range"
                    min={0}
                    max={0.35}
                    step={0.02}
                    disabled={!settings.delay.enabled}
                    value={settings.delay.mix}
                    onChange={(e) =>
                      updateSettings((p) => ({
                        ...p,
                        delay: { ...p.delay, mix: Number(e.target.value) },
                      }))
                    }
                    className="w-full accent-champagne-500 disabled:opacity-40"
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Fades & Trimming Card */}
          <div className="glass-panel rounded-3xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-extrabold text-charcoal-900 dark:text-white flex items-center gap-2">
                <Scissors className="w-4 h-4 text-champagne-500" />
                Trimming &amp; Linear Fades
              </h2>
              <button
                type="button"
                disabled={!sourceBuffer}
                onClick={() =>
                  updateSettings((p) => ({
                    ...p,
                    trim: {
                      trimStartSec: 0,
                      trimEndSec: Number(safeDur.toFixed(2)),
                      fadeInSec: 0,
                      fadeOutSec: 0,
                    },
                  }))
                }
                className="text-[11px] font-bold text-muted hover:text-champagne-500 disabled:opacity-40"
              >
                Reset Trim/Fades
              </button>
            </div>

            {!sourceBuffer ? (
              <p className="text-xs text-muted py-6 text-center">
                Load an audio file above to enable precise start/end trimming and fade envelopes.
              </p>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <div className="flex justify-between text-xs mb-1">
                      <span>Trim Start</span>
                      <span className="font-mono">{clamped.trim.trimStartSec.toFixed(2)}s</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={Math.max(0.1, clamped.trim.trimEndSec - 0.1)}
                      step={0.05}
                      value={clamped.trim.trimStartSec}
                      onChange={(e) =>
                        updateSettings((p) => ({
                          ...p,
                          trim: { ...p.trim, trimStartSec: Number(e.target.value) },
                        }))
                      }
                      className="w-full accent-champagne-500"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between text-xs mb-1">
                      <span>Trim End</span>
                      <span className="font-mono">{clamped.trim.trimEndSec.toFixed(2)}s</span>
                    </div>
                    <input
                      type="range"
                      min={Math.min(safeDur, clamped.trim.trimStartSec + 0.1)}
                      max={safeDur}
                      step={0.05}
                      value={clamped.trim.trimEndSec}
                      onChange={(e) =>
                        updateSettings((p) => ({
                          ...p,
                          trim: { ...p.trim, trimEndSec: Number(e.target.value) },
                        }))
                      }
                      className="w-full accent-champagne-500"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-emerald-600 dark:text-emerald-300">Fade In</span>
                      <span className="font-mono">{clamped.trim.fadeInSec.toFixed(2)}s</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={Math.min(10, (clamped.trim.trimEndSec - clamped.trim.trimStartSec) * 0.45)}
                      step={0.05}
                      value={clamped.trim.fadeInSec}
                      onChange={(e) =>
                        updateSettings((p) => ({
                          ...p,
                          trim: { ...p.trim, fadeInSec: Number(e.target.value) },
                        }))
                      }
                      className="w-full accent-emerald-500"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-rose-500 dark:text-rose-300">Fade Out</span>
                      <span className="font-mono">{clamped.trim.fadeOutSec.toFixed(2)}s</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={Math.min(10, (clamped.trim.trimEndSec - clamped.trim.trimStartSec) * 0.45)}
                      step={0.05}
                      value={clamped.trim.fadeOutSec}
                      onChange={(e) =>
                        updateSettings((p) => ({
                          ...p,
                          trim: { ...p.trim, fadeOutSec: Number(e.target.value) },
                        }))
                      }
                      className="w-full accent-rose-500"
                    />
                  </div>
                </div>

                <p className="text-[11px] text-muted leading-relaxed bg-cream-100/50 dark:bg-charcoal-950/50 p-3 rounded-xl border border-white/5">
                  Exported duration: <strong>{(clamped.trim.trimEndSec - clamped.trim.trimStartSec).toFixed(2)}s</strong>{' '}
                  • Channels preserved: <strong>{sourceBuffer.numberOfChannels === 1 ? 'Mono (1ch)' : 'Stereo (2ch)'}</strong> • Sample Rate: <strong>{sourceBuffer.sampleRate} Hz</strong>
                </p>
              </div>
            )}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
