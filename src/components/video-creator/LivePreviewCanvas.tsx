'use client';

import React, { useEffect, useMemo, useRef } from 'react';
import { Play, Pause, Square, Monitor, Smartphone, ExternalLink, Sparkles } from 'lucide-react';
import { VIDEO_ASPECT_DIMENSIONS } from '@/lib/video-creator/caption-styles';
import { renderVideoFrame, type LoadedSceneMedia } from '@/lib/video-creator/canvas-compositor';
import { getCompositeScenesAtTime } from '@/lib/video-creator/timeline-helpers';
import type {
  AudioAnalysisSummary,
  CaptionStyleConfig,
  LyricSegment,
  TitleCardConfig,
  VideoAspectRatio,
  VisualScene,
} from '@/lib/video-creator/types';

interface LivePreviewCanvasProps {
  audioUrl: string | null;
  analysis: AudioAnalysisSummary | null;
  aspectRatio: VideoAspectRatio;
  onAspectRatioChange: (ratio: VideoAspectRatio) => void;
  scenes: VisualScene[];
  segments: LyricSegment[];
  captionStyle: CaptionStyleConfig;
  titleCard?: TitleCardConfig;
  currentTimeSec: number;
  isPlaying: boolean;
  onTimeUpdate: (timeSec: number) => void;
  onPlayToggle: () => void;
  onStop: () => void;
  onSeek: (timeSec: number) => void;
  audioElRef: React.MutableRefObject<HTMLAudioElement | null>;
}

export function LivePreviewCanvas({
  audioUrl,
  analysis,
  aspectRatio,
  onAspectRatioChange,
  scenes,
  segments,
  captionStyle,
  titleCard,
  currentTimeSec,
  isPlaying,
  onTimeUpdate,
  onPlayToggle,
  onStop,
  onSeek,
  audioElRef,
}: LivePreviewCanvasProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const mediaMapRef = useRef<Map<string, LoadedSceneMedia>>(new Map());
  const [mediaRevision, setMediaRevision] = React.useState(0);

  const dims = VIDEO_ASPECT_DIMENSIONS[aspectRatio];
  const durationSec = analysis?.durationSec || 0;

  useEffect(() => {
    let cancelled = false;
    const nextIds = new Set(scenes.map((s) => s.id));

    for (const [id, item] of Array.from(mediaMapRef.current.entries())) {
      if (!nextIds.has(id)) {
        if (item.videoEl) {
          item.videoEl.pause();
          item.videoEl.removeAttribute('src');
        }
        mediaMapRef.current.delete(id);
      }
    }

    scenes.forEach((scene) => {
      if (!scene.mediaUrl) return;
      const existing = mediaMapRef.current.get(scene.id);
      if (existing && (existing.imageEl?.src === scene.mediaUrl || existing.videoEl?.src === scene.mediaUrl)) {
        return;
      }

      if (scene.sourceType === 'uploaded-video') {
        const video = document.createElement('video');
        video.crossOrigin = 'anonymous';
        video.muted = true;
        video.playsInline = true;
        video.loop = true;
        video.preload = 'auto';
        video.onloadeddata = () => {
          if (cancelled) return;
          setMediaRevision((r) => r + 1);
        };
        video.src = scene.mediaUrl;
        mediaMapRef.current.set(scene.id, { sceneId: scene.id, kind: 'video', videoEl: video });
      } else if (scene.sourceType === 'unsplash' || scene.sourceType === 'uploaded-image') {
        const img = new Image();
        img.crossOrigin = 'anonymous';
        img.onload = () => {
          if (cancelled) return;
          setMediaRevision((r) => r + 1);
        };
        img.src = scene.mediaUrl;
        mediaMapRef.current.set(scene.id, { sceneId: scene.id, kind: 'image', imageEl: img });
      }
    });

    return () => {
      cancelled = true;
    };
  }, [scenes]);

  const paintAtTime = React.useCallback(
    (tSec: number) => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const curve = analysis?.energyCurve || [];
      const eIdx = curve.length > 0 && durationSec > 0
        ? Math.min(curve.length - 1, Math.floor((tSec / durationSec) * curve.length))
        : 0;

      scenes.forEach((sc) => {
        if (sc.sourceType === 'uploaded-video') {
          const entry = mediaMapRef.current.get(sc.id);
          const v = entry?.videoEl;
          if (!v || v.readyState < 2) return;
          const active = tSec >= sc.startSec && tSec <= sc.endSec;
          const desiredClipT = ((sc.trimStartSec || 0) + Math.max(0, tSec - sc.startSec)) % Math.max(0.5, v.duration || 1);
          if (active) {
            if (isPlaying) {
              if (Math.abs(v.currentTime - desiredClipT) > 0.35) v.currentTime = desiredClipT;
              if (v.paused) v.play().catch(() => undefined);
            } else {
              if (!v.paused) v.pause();
              if (Math.abs(v.currentTime - desiredClipT) > 0.08) v.currentTime = desiredClipT;
            }
          } else if (!v.paused) {
            v.pause();
          }
        }
      });

      renderVideoFrame({
        ctx,
        width: dims.width,
        height: dims.height,
        timeSec: tSec,
        durationSec: Math.max(1, durationSec),
        scenes,
        segments,
        captionStyle,
        mediaMap: mediaMapRef.current,
        energyAtTime: curve[eIdx] ?? 0.4,
        estimatedBpm: analysis?.estimatedBpm || 100,
        titleCard,
        showAttributionWatermark: true,
      });
    },
    [
      analysis?.energyCurve,
      analysis?.estimatedBpm,
      captionStyle,
      dims.height,
      dims.width,
      durationSec,
      isPlaying,
      scenes,
      segments,
      titleCard,
    ]
  );

  useEffect(() => {
    paintAtTime(currentTimeSec);
  }, [currentTimeSec, paintAtTime, mediaRevision]);

  useEffect(() => {
    if (!isPlaying) return;
    let rafId = 0;

    const tick = () => {
      const audio = audioElRef.current;
      if (audio) {
        onTimeUpdate(audio.currentTime);
        paintAtTime(audio.currentTime);
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [audioElRef, isPlaying, onTimeUpdate, paintAtTime]);

  const activeSceneMeta = useMemo(() => {
    const comp = getCompositeScenesAtTime(scenes, currentTimeSec);
    return comp.activeScene;
  }, [currentTimeSec, scenes]);

  const formatMmSs = (sec: number) => {
    const s = Math.max(0, sec);
    const m = Math.floor(s / 60);
    const r = Math.floor(s % 60);
    return `${m}:${r.toString().padStart(2, '0')}`;
  };

  return (
    <div className="glass-card rounded-2xl p-4 border border-white/10 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
            Live Music Video Preview
            <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-white/5 text-slate-300 border border-white/10">
              {dims.badge}
            </span>
          </h2>
          <p className="text-xs text-slate-400">
            Exact WYSIWYG frame compositor shared with H.264 MP4 export
          </p>
        </div>

        <div className="flex items-center gap-1.5 bg-black/30 p-1 rounded-xl border border-white/10">
          <button
            type="button"
            onClick={() => onAspectRatioChange('16:9')}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition ${
              aspectRatio === '16:9'
                ? 'bg-plum-600 text-white shadow'
                : 'text-slate-300 hover:bg-white/5'
            }`}
          >
            <Monitor className="w-3.5 h-3.5" />
            16:9 HD
          </button>
          <button
            type="button"
            onClick={() => onAspectRatioChange('9:16')}
            className={`px-2.5 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition ${
              aspectRatio === '9:16'
                ? 'bg-plum-600 text-white shadow'
                : 'text-slate-300 hover:bg-white/5'
            }`}
          >
            <Smartphone className="w-3.5 h-3.5" />
            9:16 Vertical
          </button>
        </div>
      </div>

      {/* Responsive Frame Viewport */}
      <div className="w-full flex justify-center bg-black/75 rounded-xl border border-white/10 overflow-hidden p-2">
        <canvas
          ref={canvasRef}
          width={dims.width}
          height={dims.height}
          className={`rounded-lg shadow-2xl bg-black ${
            aspectRatio === '9:16'
              ? 'max-h-[420px] w-auto aspect-[9/16]'
              : 'w-full max-h-[380px] aspect-video object-contain'
          }`}
        />
      </div>

      {/* Transport & Timeline Scrubber */}
      <div className="space-y-2">
        <div className="flex items-center gap-3">
          <button
            type="button"
            disabled={!audioUrl}
            onClick={onPlayToggle}
            className="w-9 h-9 rounded-full bg-gradient-to-r from-plum-600 to-amber-500 text-white flex items-center justify-center shadow hover:brightness-110 disabled:opacity-40 transition"
            title={isPlaying ? 'Pause' : 'Play preview'}
          >
            {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4 ml-0.5" />}
          </button>
          <button
            type="button"
            disabled={!audioUrl}
            onClick={onStop}
            className="w-8 h-8 rounded-lg bg-white/5 border border-white/10 text-slate-300 flex items-center justify-center hover:bg-white/10 disabled:opacity-40 transition"
            title="Stop and rewind"
          >
            <Square className="w-3.5 h-3.5" />
          </button>

          <input
            type="range"
            min={0}
            max={Math.max(1, durationSec)}
            step={0.05}
            disabled={!audioUrl || durationSec <= 0}
            value={Math.min(currentTimeSec, durationSec || 1)}
            onChange={(e) => onSeek(Number.parseFloat(e.target.value))}
            aria-label="Preview playhead scrubber"
            className="flex-1 accent-amber-400 cursor-pointer"
          />

          <span className="text-xs font-mono text-slate-300 min-w-[82px] text-right">
            {formatMmSs(currentTimeSec)} / {formatMmSs(durationSec)}
          </span>
        </div>

        {activeSceneMeta && (
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400 px-1 pt-0.5">
            <span className="inline-flex items-center gap-1.5 text-slate-300">
              <Sparkles className="w-3 h-3 text-amber-400" />
              <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-white/5 border border-white/10">
                {activeSceneMeta.transitionIn}
              </span>
              <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-white/5 border border-white/10">
                {activeSceneMeta.kenBurns}
              </span>
              <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-white/5 border border-white/10">
                {activeSceneMeta.visualEffect || 'none'}
              </span>
            </span>

            {activeSceneMeta.unsplashMeta && (
              <span>
                Photo:{' '}
                <a
                  href={activeSceneMeta.unsplashMeta.photographerProfileUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-amber-300 hover:underline inline-flex items-center gap-0.5"
                >
                  {activeSceneMeta.unsplashMeta.photographerName}
                  <ExternalLink className="w-2.5 h-2.5" />
                </a>
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
