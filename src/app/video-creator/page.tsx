'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Clapperboard,
  Upload,
  Music,
  Sparkles,
  Mic,
  Image as ImageIcon,
  Type,
  Film,
  Download,
  Loader2,
  XCircle,
  RotateCcw,
  CheckCircle2,
  ExternalLink,
  AlertTriangle,
} from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { WaveformVisualizer } from '@/components/audio/WaveformVisualizer';
import { useToast } from '@/context/ToastContext';
import { getCaptionPreset } from '@/lib/video-creator/caption-styles';
import { EDITING_STYLE_LIST } from '@/lib/video-creator/effects-library';
import {
  analyzeAudioBufferForVideo,
  decodeAudioFileToBuffer,
  resampleAudioBufferTo16kMono,
} from '@/lib/video-creator/audio-dsp';
import {
  buildAutoArrangedScenes,
  normalizeVisualScenes,
  validateAudioFileInput,
} from '@/lib/video-creator/timeline-helpers';
import {
  transcribeAudioForVideo,
  type WhisperEngineChoice,
  type WhisperProgressUpdate,
} from '@/lib/video-creator/whisper-client';
import { exportMusicVideoMp4 } from '@/lib/video-creator/ffmpeg-exporter';
import type {
  AudioAnalysisSummary,
  CaptionStyleConfig,
  EditingStyleId,
  ExportProgressState,
  GeminiVideoPlan,
  LyricSegment,
  TitleCardConfig,
  UnsplashPhotoAsset,
  VideoAspectRatio,
  VisualScene,
} from '@/lib/video-creator/types';
import { LivePreviewCanvas } from '@/components/video-creator/LivePreviewCanvas';
import { LyricSyncEditor } from '@/components/video-creator/LyricSyncEditor';
import { MediaSceneLibrary } from '@/components/video-creator/MediaSceneLibrary';
import { CaptionStyleCustomizer } from '@/components/video-creator/CaptionStyleCustomizer';

type WorkspaceTab = 'lyrics' | 'visuals' | 'captions' | 'export';

export default function VideoCreatorPage() {
  const { toast } = useToast();
  const showToast = useCallback(
    (title: string, type: 'success' | 'error' | 'warning' | 'info' = 'info') => {
      toast({ type, title });
    },
    [toast]
  );

  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [audioUrl, setAudioUrl] = useState<string | null>(null);
  const [audioBuffer, setAudioBuffer] = useState<AudioBuffer | null>(null);
  const [analysis, setAnalysis] = useState<AudioAnalysisSummary | null>(null);
  const [isAnalyzingAudio, setIsAnalyzingAudio] = useState(false);
  const [isDraggingAudio, setIsDraggingAudio] = useState(false);

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('lyrics');
  const [aspectRatio, setAspectRatio] = useState<VideoAspectRatio>('16:9');
  const [fps, setFps] = useState<24 | 30>(24);
  const [editingStyle, setEditingStyle] = useState<EditingStyleId>('cinematic');

  const [titleCard, setTitleCard] = useState<TitleCardConfig>({
    enabled: true,
    title: '',
    artist: '',
    durationSec: 4.0,
  });

  const [currentTimeSec, setCurrentTimeSec] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);

  const [segments, setSegments] = useState<LyricSegment[]>([]);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [whisperProgress, setWhisperProgress] = useState<WhisperProgressUpdate | null>(null);
  const [whisperEngineLabel, setWhisperEngineLabel] = useState<string | null>(null);
  const [whisperError, setWhisperError] = useState<string | null>(null);

  const [preferredMood, setPreferredMood] = useState('');
  const [creativeDirection, setCreativeDirection] = useState('');
  const [videoPlan, setVideoPlan] = useState<GeminiVideoPlan | null>(null);
  const [isPlanning, setIsPlanning] = useState(false);

  const [scenes, setScenes] = useState<VisualScene[]>([]);
  const [captionStyle, setCaptionStyle] = useState<CaptionStyleConfig>(() =>
    getCaptionPreset('minimal-cinematic')
  );

  const [exportProgress, setExportProgress] = useState<ExportProgressState>({
    stage: 'idle',
    percent: 0,
    message: '',
  });
  const [exportedVideoUrl, setExportedVideoUrl] = useState<string | null>(null);
  const [exportedByteSize, setExportedByteSize] = useState<number>(0);

  const audioElRef = useRef<HTMLAudioElement | null>(null);
  const exportAbortRef = useRef<AbortController | null>(null);
  const whisperAbortRef = useRef<AbortController | null>(null);
  const isTranscribingRef = useRef(false);
  const createdObjectUrlsRef = useRef<Set<string>>(new Set());

  const trackObjectUrl = useCallback((url: string) => {
    createdObjectUrlsRef.current.add(url);
  }, []);

  const revokeAllTrackedUrls = useCallback(() => {
    for (const url of Array.from(createdObjectUrlsRef.current)) {
      URL.revokeObjectURL(url);
    }
    createdObjectUrlsRef.current.clear();
  }, []);

  useEffect(() => {
    return () => {
      exportAbortRef.current?.abort();
      whisperAbortRef.current?.abort();
      revokeAllTrackedUrls();
    };
  }, [revokeAllTrackedUrls]);

  const handleResetProject = () => {
    exportAbortRef.current?.abort();
    whisperAbortRef.current?.abort();
    isTranscribingRef.current = false;
    if (audioElRef.current) {
      audioElRef.current.pause();
      audioElRef.current.currentTime = 0;
    }
    revokeAllTrackedUrls();
    setAudioFile(null);
    setAudioUrl(null);
    setAudioBuffer(null);
    setAnalysis(null);
    setIsPlaying(false);
    setCurrentTimeSec(0);
    setSegments([]);
    setIsTranscribing(false);
    setWhisperProgress(null);
    setWhisperEngineLabel(null);
    setWhisperError(null);
    setVideoPlan(null);
    setScenes([]);
    setExportedVideoUrl(null);
    setExportedByteSize(0);
    setExportProgress({ stage: 'idle', percent: 0, message: '' });
  };

  const ingestAudioFile = async (file: File) => {
    const check = validateAudioFileInput(file);
    if (!check.ok) {
      showToast(check.error || 'Unsupported audio file.', 'error');
      return;
    }

    handleResetProject();
    setIsAnalyzingAudio(true);

    try {
      const objUrl = URL.createObjectURL(file);
      trackObjectUrl(objUrl);

      const decoded = await decodeAudioFileToBuffer(file);
      const summary = analyzeAudioBufferForVideo(decoded);

      setAudioFile(file);
      setAudioUrl(objUrl);
      setAudioBuffer(decoded);
      setAnalysis(summary);
      setTitleCard({
        enabled: true,
        title: file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim(),
        artist: 'SonicForge Creator',
        durationSec: Math.min(4.2, Math.max(2.0, summary.durationSec * 0.25)),
      });

      const initialScenes = buildAutoArrangedScenes({
        durationSec: summary.durationSec,
        analysis: summary,
        editingStyle,
      });
      setScenes(initialScenes);

      showToast(
        `Loaded "${file.name}" (${summary.durationSec.toFixed(1)}s, ~${summary.estimatedBpm} BPM).`,
        'success'
      );
    } catch (err) {
      showToast(
        err instanceof Error ? err.message : 'Unable to decode this audio recording in your browser.',
        'error'
      );
    } finally {
      setIsAnalyzingAudio(false);
    }
  };

  const handlePlayToggle = () => {
    const el = audioElRef.current;
    if (!el) return;
    if (el.paused) {
      el.play().then(() => setIsPlaying(true)).catch(() => setIsPlaying(false));
    } else {
      el.pause();
      setIsPlaying(false);
    }
  };

  const handleStop = () => {
    const el = audioElRef.current;
    if (el) {
      el.pause();
      el.currentTime = 0;
    }
    setIsPlaying(false);
    setCurrentTimeSec(0);
  };

  const handleSeek = (timeSec: number) => {
    const clamped = Math.max(0, Math.min(analysis?.durationSec || 0, timeSec));
    if (audioElRef.current) {
      audioElRef.current.currentTime = clamped;
    }
    setCurrentTimeSec(clamped);
  };

  const handleRunWhisper = async (languageHint: string, engineChoice: WhisperEngineChoice) => {
    if (!audioFile || !audioBuffer || !analysis || isTranscribingRef.current) return;

    isTranscribingRef.current = true;
    const controller = new AbortController();
    whisperAbortRef.current = controller;

    setIsTranscribing(true);
    setWhisperError(null);
    setWhisperProgress({
      stage: 'preparing-audio',
      progressPercent: 5,
      message: 'Preparing 16kHz mono waveform for Whisper...',
    });

    try {
      const mono16k = await resampleAudioBufferTo16kMono(audioBuffer);
      const outcome = await transcribeAudioForVideo({
        file: audioFile,
        mono16kPcm: mono16k,
        durationSec: analysis.durationSec,
        languageHint,
        engineChoice,
        preferServerIfConfigured: true,
        signal: controller.signal,
        onProgress: setWhisperProgress,
      });

      if (outcome.cancelled) {
        setWhisperError(null);
        showToast('Transcription cancelled.', 'info');
        return;
      }

      if (!outcome.ok) {
        const msg = outcome.error || 'Whisper transcription failed.';
        setWhisperError(msg);
        showToast(msg, 'error');
        return;
      }

      setSegments(outcome.segments);
      setWhisperEngineLabel(`${outcome.engineUsed} (${outcome.detectedLanguage || 'auto'})`);

      if (outcome.instrumentalOnly) {
        showToast('No clear vocals detected — instrumental mode ready (manual lyrics optional).', 'info');
      } else {
        showToast(`Synchronized ${outcome.segments.length} timestamped vocal lines!`, 'success');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Transcription error.';
      setWhisperError(msg);
      showToast(msg, 'error');
    } finally {
      isTranscribingRef.current = false;
      whisperAbortRef.current = null;
      setIsTranscribing(false);
    }
  };

  const handleCancelWhisper = () => {
    whisperAbortRef.current?.abort();
  };

  const handleGenerateAiPlan = async () => {
    if (!analysis || !audioFile) {
      showToast('Upload an audio recording first.', 'error');
      return;
    }
    setIsPlanning(true);
    try {
      const res = await fetch('/api/video-creator/plan', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: audioFile.name,
          preferredMood,
          creativeDirection,
          editingStyle,
          analysis,
          segments,
        }),
      });
      const data = (await res.json()) as {
        success?: boolean;
        plan?: GeminiVideoPlan;
        error?: string;
      };
      if (!res.ok || !data.success || !data.plan) {
        showToast(data.error || 'Unable to generate video plan.', 'error');
        return;
      }
      setVideoPlan(data.plan);
      setEditingStyle(data.plan.editingStyle || editingStyle);
      setCaptionStyle((prev) => ({
        ...getCaptionPreset(data.plan!.recommendedCaptionStyle),
        animation: data.plan!.recommendedCaptionAnimation || prev.animation,
      }));
      setScenes((current) =>
        normalizeVisualScenes(
          buildAutoArrangedScenes({
            durationSec: analysis.durationSec,
            plan: data.plan,
            analysis,
            existingUserMedia: current,
            editingStyle: data.plan!.editingStyle || editingStyle,
          }),
          analysis.durationSec
        )
      );
      showToast(
        `AI Editing Plan ready (${data.plan.provider === 'gemini' ? `Gemini ${data.plan.modelUsed || ''}` : 'Audio Signal Director'})!`,
        'success'
      );
    } catch {
      showToast('Network error generating editing plan.', 'error');
    } finally {
      setIsPlanning(false);
    }
  };

  const handleEditingStyleChange = (nextStyle: EditingStyleId) => {
    setEditingStyle(nextStyle);
    if (!analysis) return;
    const rearranged = buildAutoArrangedScenes({
      durationSec: analysis.durationSec,
      plan: null,
      analysis,
      existingUserMedia: scenes,
      editingStyle: nextStyle,
    });
    // Preserve media URLs/metadata cleanly from current scenes while updating varied effects
    const merged = scenes.map((existing, idx) => {
      const template = rearranged[idx % rearranged.length];
      return {
        ...existing,
        transitionIn: idx === 0 ? ('fade-black' as const) : template.transitionIn,
        transitionDurationSec: template.transitionDurationSec,
        kenBurns: template.kenBurns,
        motionIntensity: template.motionIntensity,
        visualEffect: template.visualEffect,
        effectIntensity: template.effectIntensity,
        vignetteStrength: template.vignetteStrength,
        beatReactive: template.beatReactive,
        aiReason: template.aiReason,
      };
    });
    setScenes(normalizeVisualScenes(merged, analysis.durationSec));
  };

  const handleAutoArrangeWithPhotos = (photosPool: UnsplashPhotoAsset[]) => {
    if (!analysis) return;
    const arranged = buildAutoArrangedScenes({
      durationSec: analysis.durationSec,
      plan: videoPlan,
      analysis,
      photos: photosPool,
      existingUserMedia: scenes,
      editingStyle,
    });
    setScenes(normalizeVisualScenes(arranged, analysis.durationSec));
    showToast('Auto-arranged varied visual effects across song sections.', 'success');
  };

  const handleExportMp4 = async () => {
    if (!audioFile || !analysis) {
      showToast('Upload an audio recording before exporting video.', 'error');
      return;
    }
    if (
      exportProgress.stage === 'rendering-frames' ||
      exportProgress.stage === 'encoding-video' ||
      exportProgress.stage === 'muxing-audio'
    ) {
      return;
    }

    if (exportedVideoUrl) {
      URL.revokeObjectURL(exportedVideoUrl);
      setExportedVideoUrl(null);
      setExportedByteSize(0);
    }

    const controller = new AbortController();
    exportAbortRef.current = controller;

    try {
      const result = await exportMusicVideoMp4({
        audioFile,
        analysis,
        aspectRatio,
        scenes:
          scenes.length > 0
            ? scenes
            : buildAutoArrangedScenes({ durationSec: analysis.durationSec, analysis, editingStyle }),
        segments,
        captionStyle,
        titleCard,
        fps,
        signal: controller.signal,
        onProgress: setExportProgress,
      });

      const outUrl = URL.createObjectURL(result.blob);
      trackObjectUrl(outUrl);
      setExportedVideoUrl(outUrl);
      setExportedByteSize(result.byteSize);
      showToast('Music video rendered cleanly with original audio synchronized!', 'success');
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        setExportProgress({ stage: 'cancelled', percent: 0, message: 'Video export cancelled.' });
        showToast('Video export cancelled.', 'info');
      } else {
        const msg = err instanceof Error ? err.message : 'MP4 video export failed.';
        setExportProgress({ stage: 'error', percent: 0, message: msg });
        showToast(msg, 'error');
      }
    } finally {
      exportAbortRef.current = null;
    }
  };

  const handleCancelExport = () => {
    exportAbortRef.current?.abort();
  };

  const isRenderingNow =
    exportProgress.stage === 'loading-ffmpeg' ||
    exportProgress.stage === 'rendering-frames' ||
    exportProgress.stage === 'encoding-video' ||
    exportProgress.stage === 'muxing-audio';

  const unsplashCredits = scenes
    .filter((s) => s.sourceType === 'unsplash' && s.unsplashMeta)
    .map((s) => s.unsplashMeta!)
    .filter((meta, idx, arr) => arr.findIndex((m) => m.id === meta.id) === idx);

  return (
    <AppShell>
      <div className="max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6">
        {audioUrl && (
          <audio
            ref={audioElRef}
            src={audioUrl}
            onTimeUpdate={() => {
              if (audioElRef.current) setCurrentTimeSec(audioElRef.current.currentTime);
            }}
            onEnded={() => setIsPlaying(false)}
            onPause={() => setIsPlaying(false)}
            onPlay={() => setIsPlaying(true)}
            className="hidden"
          />
        )}

        {/* Header */}
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1">
            <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-plum-500/15 border border-plum-400/30 text-xs font-semibold text-amber-300">
              <Clapperboard className="w-3.5 h-3.5" />
              SonicForge AI Video Creator
            </div>
            <h1 className="text-2xl sm:text-3xl font-bold text-slate-100 tracking-tight">
              Turn Your Recording into a Music Video
            </h1>
            <p className="text-sm text-slate-400 max-w-2xl">
              Upload vocals or instrumentals, transcribe true vocal timestamps with Whisper Web, choose AI-directed
              transitions and color grades per song section, style animated captions, and export H.264 MP4.
            </p>
          </div>

          {audioFile && (
            <button
              type="button"
              onClick={handleResetProject}
              className="px-3.5 py-2 rounded-xl bg-white/5 border border-white/10 text-xs font-medium text-slate-300 hover:bg-white/10 flex items-center gap-1.5"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Start New Recording
            </button>
          )}
        </div>

        {/* Upload Dropzone / Audio Summary Bar */}
        {!audioFile ? (
          <div
            onDragOver={(e) => {
              e.preventDefault();
              setIsDraggingAudio(true);
            }}
            onDragLeave={() => setIsDraggingAudio(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsDraggingAudio(false);
              const dropped = e.dataTransfer.files?.[0];
              if (dropped) ingestAudioFile(dropped);
            }}
            className={`glass-card rounded-2xl p-8 sm:p-12 border-2 border-dashed text-center transition ${
              isDraggingAudio
                ? 'border-amber-400 bg-amber-500/10'
                : 'border-white/15 hover:border-amber-400/45'
            }`}
          >
            {isAnalyzingAudio ? (
              <div className="space-y-3 py-4">
                <Loader2 className="w-10 h-10 text-amber-400 animate-spin mx-auto" />
                <p className="text-sm font-semibold text-slate-100">
                  Decoding audio waveform & measuring BPM / energy sections...
                </p>
              </div>
            ) : (
              <div className="space-y-4 max-w-xl mx-auto">
                <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-plum-600/30 to-amber-500/30 border border-white/15 flex items-center justify-center mx-auto">
                  <Upload className="w-7 h-7 text-amber-300" />
                </div>
                <div className="space-y-1">
                  <h2 className="text-lg font-semibold text-slate-100">
                    Drop your vocal, instrumental, or song recording here
                  </h2>
                  <p className="text-xs text-slate-400">
                    Supports MP3, WAV, M4A, AAC, OGG, FLAC, and WebM (up to 100 MB). Original audio stays untouched
                    and synchronized at export.
                  </p>
                </div>
                <label className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-gradient-to-r from-plum-600 to-amber-500 text-white text-sm font-semibold cursor-pointer shadow-lg hover:brightness-110 transition">
                  <Music className="w-4 h-4" />
                  Browse Audio Recording
                  <input
                    type="file"
                    accept="audio/*,.mp3,.wav,.m4a,.aac,.ogg,.flac,.webm"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) ingestAudioFile(f);
                      e.target.value = '';
                    }}
                    className="hidden"
                  />
                </label>
              </div>
            )}
          </div>
        ) : (
          <>
            {/* Audio File Metrics + Waveform + AI Editing Plan Controls */}
            <div className="glass-card rounded-2xl p-4 border border-white/10 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-xl bg-plum-600/25 border border-plum-400/30 flex items-center justify-center shrink-0">
                    <Music className="w-5 h-5 text-amber-300" />
                  </div>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-100 truncate">{audioFile.name}</p>
                    <p className="text-xs text-slate-400 font-mono">
                      {(audioFile.size / (1024 * 1024)).toFixed(2)} MB •{' '}
                      {analysis ? `${analysis.durationSec.toFixed(1)}s` : '--'} •{' '}
                      {analysis ? `~${analysis.estimatedBpm} BPM` : '--'} •{' '}
                      {analysis ? `RMS ${analysis.rmsDb} dBFS` : '--'}
                    </p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <select
                    value={editingStyle}
                    onChange={(e) => handleEditingStyleChange(e.target.value as EditingStyleId)}
                    aria-label="AI Editing Style"
                    className="px-3 py-1.5 rounded-lg bg-slate-950/85 border border-white/15 text-xs text-slate-100"
                  >
                    {EDITING_STYLE_LIST.map((st) => (
                      <option key={st.id} value={st.id}>
                        Style: {st.label}
                      </option>
                    ))}
                  </select>
                  <input
                    type="text"
                    value={preferredMood}
                    onChange={(e) => setPreferredMood(e.target.value)}
                    placeholder="Mood (e.g. Dreamy Acoustic)"
                    className="px-3 py-1.5 rounded-lg bg-slate-950/75 border border-white/15 text-xs text-slate-100 placeholder:text-slate-500 w-44"
                  />
                  <input
                    type="text"
                    value={creativeDirection}
                    onChange={(e) => setCreativeDirection(e.target.value)}
                    placeholder="Visual notes (e.g. rainy lights)"
                    className="px-3 py-1.5 rounded-lg bg-slate-950/75 border border-white/15 text-xs text-slate-100 placeholder:text-slate-500 w-44"
                  />
                  <button
                    type="button"
                    disabled={isPlanning}
                    onClick={handleGenerateAiPlan}
                    className="px-4 py-1.5 rounded-lg bg-gradient-to-r from-plum-600 to-indigo-600 text-white text-xs font-semibold flex items-center gap-1.5 hover:brightness-110 disabled:opacity-50"
                  >
                    {isPlanning ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Sparkles className="w-3.5 h-3.5" />}
                    AI Direct Effects (Gemini)
                  </button>
                </div>
              </div>

              {analysis && (
                <WaveformVisualizer
                  peaks={analysis.waveformPeaks}
                  progress={analysis.durationSec > 0 ? currentTimeSec / analysis.durationSec : 0}
                  onSeek={(p) => handleSeek(p * analysis.durationSec)}
                  height={40}
                />
              )}

              {videoPlan && (
                <div className="rounded-xl bg-plum-950/40 border border-plum-400/25 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <div className="space-y-0.5">
                    <p className="font-semibold text-amber-200">
                      {videoPlan.projectTitle} — {videoPlan.detectedMood} ({videoPlan.editingStyle})
                    </p>
                    <p className="text-slate-300">{videoPlan.videoDescription}</p>
                  </div>
                  <span className="text-[11px] px-2 py-0.5 rounded bg-white/10 text-slate-300">
                    {videoPlan.provider === 'gemini' ? `Gemini (${videoPlan.modelUsed || 'verified'})` : 'Audio DSP Director'}
                  </span>
                </div>
              )}
            </div>

            {/* Split Workspace */}
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
              <div className="lg:col-span-5 lg:sticky lg:top-6 space-y-4">
                <LivePreviewCanvas
                  audioUrl={audioUrl}
                  analysis={analysis}
                  aspectRatio={aspectRatio}
                  onAspectRatioChange={setAspectRatio}
                  scenes={scenes}
                  segments={segments}
                  captionStyle={captionStyle}
                  titleCard={titleCard}
                  currentTimeSec={currentTimeSec}
                  isPlaying={isPlaying}
                  onTimeUpdate={setCurrentTimeSec}
                  onPlayToggle={handlePlayToggle}
                  onStop={handleStop}
                  onSeek={handleSeek}
                  audioElRef={audioElRef}
                />
              </div>

              <div className="lg:col-span-7 glass-card rounded-2xl p-4 sm:p-5 border border-white/10 space-y-4">
                <div className="flex flex-wrap gap-1.5 border-b border-white/10 pb-3">
                  {(
                    [
                      { id: 'lyrics', label: '1. Vocals & Lyrics', icon: Mic },
                      { id: 'visuals', label: '2. Visuals & Effects', icon: ImageIcon },
                      { id: 'captions', label: '3. Captions & Title', icon: Type },
                      { id: 'export', label: '4. Render & Export', icon: Film },
                    ] as const
                  ).map((tab) => {
                    const Icon = tab.icon;
                    const active = activeTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setActiveTab(tab.id)}
                        className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-1.5 transition ${
                          active
                            ? 'bg-gradient-to-r from-plum-600 to-amber-500 text-white shadow'
                            : 'bg-white/5 text-slate-300 hover:bg-white/10'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5" />
                        {tab.label}
                      </button>
                    );
                  })}
                </div>

                {activeTab === 'lyrics' && (
                  <LyricSyncEditor
                    hasAudio={Boolean(audioBuffer)}
                    durationSec={analysis?.durationSec || 0}
                    currentTimeSec={currentTimeSec}
                    segments={segments}
                    onSegmentsChange={setSegments}
                    onJumpToTime={handleSeek}
                    onRunWhisper={handleRunWhisper}
                    onCancelWhisper={handleCancelWhisper}
                    isTranscribing={isTranscribing}
                    whisperProgress={whisperProgress}
                    whisperEngineLabel={whisperEngineLabel}
                    whisperError={whisperError}
                  />
                )}

                {activeTab === 'visuals' && (
                  <MediaSceneLibrary
                    durationSec={analysis?.durationSec || 0}
                    aspectRatio={aspectRatio}
                    editingStyle={editingStyle}
                    onEditingStyleChange={handleEditingStyleChange}
                    plan={videoPlan}
                    scenes={scenes}
                    onScenesChange={setScenes}
                    onAutoArrange={handleAutoArrangeWithPhotos}
                    onNotify={(msg, variant) => showToast(msg, variant || 'info')}
                    trackObjectUrl={trackObjectUrl}
                  />
                )}

                {activeTab === 'captions' && (
                  <div className="space-y-4">
                    <div className="rounded-xl bg-black/25 border border-white/10 p-3.5 space-y-2.5">
                      <label className="flex items-center justify-between text-xs font-semibold text-slate-100 cursor-pointer">
                        <span>Animated Opening Title Card (Intro)</span>
                        <input
                          type="checkbox"
                          checked={titleCard.enabled}
                          onChange={(e) => setTitleCard({ ...titleCard, enabled: e.target.checked })}
                          className="accent-amber-400"
                        />
                      </label>
                      {titleCard.enabled && (
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                          <input
                            type="text"
                            value={titleCard.title}
                            onChange={(e) => setTitleCard({ ...titleCard, title: e.target.value })}
                            placeholder="Song Title"
                            className="px-3 py-1.5 rounded-lg bg-slate-900 border border-white/15 text-xs text-slate-100"
                          />
                          <input
                            type="text"
                            value={titleCard.artist}
                            onChange={(e) => setTitleCard({ ...titleCard, artist: e.target.value })}
                            placeholder="Artist / Creator Name"
                            className="px-3 py-1.5 rounded-lg bg-slate-900 border border-white/15 text-xs text-slate-100"
                          />
                        </div>
                      )}
                    </div>
                    <CaptionStyleCustomizer style={captionStyle} onChange={setCaptionStyle} />
                  </div>
                )}

                {activeTab === 'export' && (
                  <div className="space-y-4">
                    <div className="rounded-xl bg-black/25 border border-white/10 p-4 space-y-3">
                      <h3 className="text-sm font-semibold text-slate-100">Export Final H.264 + AAC MP4</h3>
                      <p className="text-xs text-slate-400">
                        Encodes every transition, color grade, camera beat, animated caption, title card, and your
                        untouched original audio into a playable MP4 using FFmpeg WebAssembly.
                      </p>

                      <div className="flex flex-wrap items-center gap-3">
                        <label className="text-xs text-slate-300 flex items-center gap-2">
                          Aspect Ratio:
                          <select
                            value={aspectRatio}
                            onChange={(e) => setAspectRatio(e.target.value as VideoAspectRatio)}
                            className="px-2.5 py-1.5 rounded-lg bg-slate-900 border border-white/15 text-xs text-slate-100"
                          >
                            <option value="16:9">16:9 Widescreen (1280×720)</option>
                            <option value="9:16">9:16 Vertical (720×1280)</option>
                          </select>
                        </label>

                        <label className="text-xs text-slate-300 flex items-center gap-2">
                          Frame Rate:
                          <select
                            value={fps}
                            onChange={(e) => setFps(Number.parseInt(e.target.value, 10) === 30 ? 30 : 24)}
                            className="px-2.5 py-1.5 rounded-lg bg-slate-900 border border-white/15 text-xs text-slate-100"
                          >
                            <option value={24}>24 FPS (Balanced Speed)</option>
                            <option value={30}>30 FPS (Smooth Motion)</option>
                          </select>
                        </label>
                      </div>

                      {analysis && analysis.durationSec > 180 && (
                        <div className="text-xs text-amber-200 bg-amber-500/10 border border-amber-500/25 rounded-lg p-2.5 flex items-start gap-2">
                          <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                          <span>
                            Audio is {(analysis.durationSec / 60).toFixed(1)} minutes long. Browser rendering uses
                            memory-safe segments automatically; allow extra encoding time or use 24 FPS.
                          </span>
                        </div>
                      )}

                      <div className="flex flex-wrap items-center gap-2 pt-1">
                        <button
                          type="button"
                          disabled={isRenderingNow}
                          onClick={handleExportMp4}
                          className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-plum-600 to-amber-500 text-white text-sm font-semibold flex items-center gap-2 shadow hover:brightness-110 disabled:opacity-45 transition"
                        >
                          {isRenderingNow ? (
                            <>
                              <Loader2 className="w-4 h-4 animate-spin" />
                              Rendering MP4 ({exportProgress.percent}%)
                            </>
                          ) : (
                            <>
                              <Film className="w-4 h-4" />
                              Render & Export MP4
                            </>
                          )}
                        </button>

                        {isRenderingNow && (
                          <button
                            type="button"
                            onClick={handleCancelExport}
                            className="px-3.5 py-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-200 text-xs font-semibold hover:bg-rose-500/25 flex items-center gap-1.5"
                          >
                            <XCircle className="w-4 h-4" />
                            Cancel Render
                          </button>
                        )}
                      </div>

                      {exportProgress.stage !== 'idle' && (
                        <div className="space-y-1.5 pt-2">
                          <div className="flex justify-between text-xs text-slate-300">
                            <span>{exportProgress.message}</span>
                            <span className="font-mono">{exportProgress.percent}%</span>
                          </div>
                          <div className="w-full h-2 rounded-full bg-white/10 overflow-hidden">
                            <div
                              className={`h-full transition-all duration-200 ${
                                exportProgress.stage === 'error'
                                  ? 'bg-rose-500'
                                  : exportProgress.stage === 'done'
                                  ? 'bg-emerald-500'
                                  : 'bg-gradient-to-r from-plum-500 to-amber-400'
                              }`}
                              style={{ width: `${Math.max(4, exportProgress.percent)}%` }}
                            />
                          </div>
                        </div>
                      )}
                    </div>

                    {exportedVideoUrl && (
                      <div className="rounded-xl bg-emerald-950/25 border border-emerald-500/30 p-4 space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="text-sm font-semibold text-emerald-300 flex items-center gap-2">
                            <CheckCircle2 className="w-4 h-4" />
                            Rendered MP4 Ready ({(exportedByteSize / (1024 * 1024)).toFixed(2)} MB)
                          </span>
                          <a
                            href={exportedVideoUrl}
                            download={`${(videoPlan?.projectTitle || audioFile.name.replace(/\.[^.]+$/, '')).replace(/[^a-zA-Z0-9_-]+/g, '_')}.mp4`}
                            className="px-4 py-2 rounded-xl bg-emerald-500 text-slate-950 text-xs font-bold flex items-center gap-1.5 hover:brightness-110"
                          >
                            <Download className="w-3.5 h-3.5" />
                            Download MP4 Video
                          </a>
                        </div>

                        <video
                          src={exportedVideoUrl}
                          controls
                          className="w-full max-h-[340px] rounded-xl bg-black border border-white/10"
                        />
                      </div>
                    )}

                    {unsplashCredits.length > 0 && (
                      <div className="rounded-xl bg-black/25 border border-white/10 p-3 space-y-1.5">
                        <p className="text-xs font-semibold text-slate-200">
                          Photography Attributions (Unsplash Guidelines):
                        </p>
                        <div className="flex flex-wrap gap-2 text-[11px] text-slate-400">
                          {unsplashCredits.map((meta) => (
                            <a
                              key={meta.id}
                              href={meta.photographerProfileUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-2 py-1 rounded bg-white/5 border border-white/10 hover:text-amber-300 inline-flex items-center gap-1"
                            >
                              {meta.photographerName} / Unsplash
                              <ExternalLink className="w-2.5 h-2.5" />
                            </a>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </AppShell>
  );
}
