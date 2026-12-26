'use client';

import React, { useEffect, useState } from 'react';
import {
  Search,
  ImagePlus,
  Film,
  Sparkles,
  ChevronLeft,
  ChevronRight,
  Trash2,
  Plus,
  ExternalLink,
  Loader2,
  AlertTriangle,
  Wand2,
} from 'lucide-react';
import {
  CAMERA_MOTION_CATALOG,
  EDITING_STYLE_LIST,
  SCENE_TRANSITION_CATALOG,
  VISUAL_TREATMENT_CATALOG,
} from '@/lib/video-creator/effects-library';
import {
  createClientId,
  normalizeVisualScenes,
  validateImageFileInput,
  validateVideoClipInput,
} from '@/lib/video-creator/timeline-helpers';
import type {
  EditingStyleId,
  GeminiVideoPlan,
  KenBurnsMotion,
  SceneTransitionType,
  UnsplashPhotoAsset,
  VideoAspectRatio,
  VisualEffectId,
  VisualScene,
} from '@/lib/video-creator/types';

interface MediaSceneLibraryProps {
  durationSec: number;
  aspectRatio: VideoAspectRatio;
  editingStyle: EditingStyleId;
  onEditingStyleChange: (style: EditingStyleId) => void;
  plan: GeminiVideoPlan | null;
  scenes: VisualScene[];
  onScenesChange: (next: VisualScene[]) => void;
  onAutoArrange: (photosPool: UnsplashPhotoAsset[]) => void;
  onNotify: (msg: string, variant?: 'success' | 'error' | 'info') => void;
  trackObjectUrl: (url: string) => void;
}

export function MediaSceneLibrary({
  durationSec,
  aspectRatio,
  editingStyle,
  onEditingStyleChange,
  plan,
  scenes,
  onScenesChange,
  onAutoArrange,
  onNotify,
  trackObjectUrl,
}: MediaSceneLibraryProps) {
  const [sourceTab, setSourceTab] = useState<'unsplash' | 'uploads'>('unsplash');
  const [searchQuery, setSearchQuery] = useState('cinematic concert night lights');
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [photos, setPhotos] = useState<UnsplashPhotoAsset[]>([]);
  const [searching, setSearching] = useState(false);
  const [unsplashConfigured, setUnsplashConfigured] = useState<boolean | null>(null);
  const [unsplashError, setUnsplashError] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/video-creator/unsplash/search')
      .then((r) => r.json())
      .then((d: { configured?: boolean }) => {
        setUnsplashConfigured(Boolean(d.configured));
      })
      .catch(() => setUnsplashConfigured(null));
  }, []);

  useEffect(() => {
    if (plan?.searchQueries?.[0]) {
      setSearchQuery(plan.searchQueries[0]);
    }
  }, [plan]);

  const runUnsplashSearch = async (queryOverride?: string, targetPage = 1) => {
    const q = (queryOverride ?? searchQuery).trim();
    if (!q) return;
    setSearching(true);
    setUnsplashError(null);
    try {
      const res = await fetch('/api/video-creator/unsplash/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: q, page: targetPage, perPage: 9, aspectRatio }),
      });
      const data = (await res.json()) as {
        success?: boolean;
        photos?: UnsplashPhotoAsset[];
        totalPages?: number;
        error?: string;
      };
      if (!res.ok || !data.success) {
        setUnsplashError(data.error || 'Unsplash search failed.');
        setPhotos([]);
        return;
      }
      setPhotos(data.photos || []);
      setPage(targetPage);
      setTotalPages(Math.max(1, data.totalPages || 1));
      setUnsplashConfigured(true);
    } catch {
      setUnsplashError('Network error while contacting Unsplash search route.');
    } finally {
      setSearching(false);
    }
  };

  const handleAddUnsplashPhoto = (photo: UnsplashPhotoAsset) => {
    if (photo.downloadLocation) {
      fetch('/api/video-creator/unsplash/track-download', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ downloadLocation: photo.downloadLocation }),
      }).catch(() => undefined);
    }

    const newScene: VisualScene = {
      id: createClientId('unsp'),
      sourceType: 'unsplash',
      title: photo.altDescription.slice(0, 42) || photo.photographerName,
      startSec: 0,
      endSec: 6,
      mediaUrl: photo.regularUrl,
      previewUrl: photo.previewUrl,
      naturalWidth: photo.width,
      naturalHeight: photo.height,
      transitionIn: 'light-leak',
      transitionDurationSec: 0.7,
      kenBurns: 'ken-burns-drift',
      motionIntensity: 0.7,
      visualEffect: 'cinematic-teal-amber',
      effectIntensity: 0.65,
      vignetteStrength: 0.42,
      beatReactive: editingStyle === 'energetic',
      overlayDim: 0.35,
      unsplashMeta: {
        id: photo.id,
        photographerName: photo.photographerName,
        photographerUsername: photo.photographerUsername,
        photographerProfileUrl: photo.photographerProfileUrl,
        unsplashPhotoUrl: photo.unsplashPhotoUrl,
        downloadLocation: photo.downloadLocation,
        trackedDownload: true,
      },
    };
    onScenesChange(normalizeVisualScenes([...scenes, newScene], Math.max(4, durationSec)));
    onNotify(`Added Unsplash photo by ${photo.photographerName} to storyboard.`, 'success');
  };

  const handleUploadUserVisuals = (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;

    const added: VisualScene[] = [];
    for (const file of files) {
      const isVid = file.type.startsWith('video/') || /\.(mp4|webm|mov|m4v)$/i.test(file.name);
      const check = isVid ? validateVideoClipInput(file) : validateImageFileInput(file);
      if (!check.ok) {
        onNotify(check.error || `Skipped invalid file: ${file.name}`, 'error');
        continue;
      }

      const objUrl = URL.createObjectURL(file);
      trackObjectUrl(objUrl);
      added.push({
        id: createClientId(isVid ? 'uclip' : 'uimg'),
        sourceType: isVid ? 'uploaded-video' : 'uploaded-image',
        title: file.name.replace(/\.[^.]+$/, '').slice(0, 40),
        startSec: 0,
        endSec: isVid ? 8 : 6,
        mediaUrl: objUrl,
        previewUrl: objUrl,
        trimStartSec: 0,
        transitionIn: 'crossfade',
        transitionDurationSec: 0.65,
        kenBurns: isVid ? 'static' : 'zoom-in',
        motionIntensity: 0.7,
        visualEffect: 'none',
        effectIntensity: 0.6,
        vignetteStrength: 0.38,
        beatReactive: false,
        overlayDim: 0.32,
      });
    }

    if (added.length > 0) {
      onScenesChange(normalizeVisualScenes([...scenes, ...added], Math.max(4, durationSec)));
      onNotify(`Added ${added.length} local visual asset(s) to timeline.`, 'success');
    }
    e.target.value = '';
  };

  const moveScene = (idx: number, delta: -1 | 1) => {
    const target = idx + delta;
    if (target < 0 || target >= scenes.length) return;
    const copy = [...scenes];
    const [removed] = copy.splice(idx, 1);
    copy.splice(target, 0, removed);
    onScenesChange(normalizeVisualScenes(copy, Math.max(4, durationSec)));
  };

  const updateScene = (idx: number, patch: Partial<VisualScene>) => {
    const copy = scenes.map((sc, i) => (i === idx ? { ...sc, ...patch } : sc));
    onScenesChange(
      patch.endSec !== undefined || patch.startSec !== undefined
        ? normalizeVisualScenes(copy, Math.max(4, durationSec))
        : copy
    );
  };

  return (
    <div className="space-y-4">
      {/* Coherent Editing Style Selector + Auto-Arrange */}
      <div className="rounded-xl bg-black/25 border border-white/10 p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
            <Wand2 className="w-3.5 h-3.5 text-amber-400" />
            Editing Style & Effect Palette
          </span>
          <button
            type="button"
            onClick={() => onAutoArrange(photos)}
            className="px-3.5 py-1.5 rounded-lg bg-gradient-to-r from-amber-500/20 to-plum-500/25 border border-amber-400/35 text-xs font-semibold text-amber-200 hover:brightness-110 flex items-center gap-1.5"
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            Auto-Arrange Varied Effects
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
          {EDITING_STYLE_LIST.map((preset) => {
            const active = editingStyle === preset.id;
            return (
              <button
                key={preset.id}
                type="button"
                onClick={() => onEditingStyleChange(preset.id)}
                className={`text-left px-2.5 py-2 rounded-lg border text-xs transition ${
                  active
                    ? 'bg-plum-700/50 border-amber-400 text-white shadow-sm'
                    : 'bg-slate-950/50 border-white/10 text-slate-300 hover:border-white/25'
                }`}
              >
                <p className="font-semibold text-[11px]">{preset.label}</p>
                <p className="text-[10px] text-slate-400 line-clamp-1">{preset.description}</p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Visual Source Selector */}
      <div className="flex flex-wrap items-center gap-1.5 bg-black/30 p-1 rounded-xl border border-white/10 w-fit">
        <button
          type="button"
          onClick={() => setSourceTab('unsplash')}
          className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition ${
            sourceTab === 'unsplash' ? 'bg-plum-600 text-white' : 'text-slate-300 hover:bg-white/5'
          }`}
        >
          <Search className="w-3.5 h-3.5" />
          Unsplash Photos
        </button>
        <button
          type="button"
          onClick={() => setSourceTab('uploads')}
          className={`px-3 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 transition ${
            sourceTab === 'uploads' ? 'bg-plum-600 text-white' : 'text-slate-300 hover:bg-white/5'
          }`}
        >
          <Film className="w-3.5 h-3.5" />
          Upload Photos & Video Clips
        </button>
      </div>

      {/* Tab A: Official Unsplash Photo Browser */}
      {sourceTab === 'unsplash' && (
        <div className="rounded-xl bg-black/25 border border-white/10 p-3.5 space-y-3">
          {unsplashConfigured === false && (
            <div className="rounded-lg bg-amber-500/10 border border-amber-500/25 p-3 text-xs text-amber-200 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">UNSPLASH_ACCESS_KEY not set in server environment</p>
                <p className="text-amber-200/80 mt-0.5">
                  Add your Unsplash `UNSPLASH_ACCESS_KEY` to `.env.local` or Vercel Environment Variables, or upload
                  your own photos/video clips below.
                </p>
              </div>
            </div>
          )}

          <form
            onSubmit={(e) => {
              e.preventDefault();
              runUnsplashSearch(searchQuery, 1);
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search photography mood (e.g. misty forest twilight, stage neon)..."
              className="flex-1 px-3 py-2 rounded-lg bg-slate-950/80 border border-white/15 text-xs text-slate-100 placeholder:text-slate-500 focus:outline-none focus:border-amber-400/50"
            />
            <button
              type="submit"
              disabled={searching}
              className="px-4 py-2 rounded-lg bg-plum-600 text-white text-xs font-semibold hover:bg-plum-500 disabled:opacity-50 flex items-center gap-1.5"
            >
              {searching ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Search className="w-3.5 h-3.5" />}
              Search Unsplash
            </button>
          </form>

          {plan && plan.searchQueries.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] text-slate-400">AI suggested queries:</span>
              {plan.searchQueries.map((q) => (
                <button
                  key={q}
                  type="button"
                  onClick={() => {
                    setSearchQuery(q);
                    runUnsplashSearch(q, 1);
                  }}
                  className="text-[11px] px-2.5 py-1 rounded-full bg-white/5 border border-white/10 text-slate-200 hover:bg-amber-500/15 hover:border-amber-400/40 transition"
                >
                  {q}
                </button>
              ))}
            </div>
          )}

          {unsplashError && (
            <p className="text-xs text-rose-300 bg-rose-500/10 border border-rose-500/25 rounded-lg p-2.5">
              {unsplashError}
            </p>
          )}

          {photos.length > 0 && (
            <>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                {photos.map((photo) => (
                  <div
                    key={photo.id}
                    className="group relative rounded-xl overflow-hidden border border-white/10 bg-slate-950"
                  >
                    <img
                      src={photo.previewUrl}
                      alt={photo.altDescription}
                      className="w-full h-28 object-cover group-hover:scale-105 transition duration-300"
                    />
                    <div className="p-2 space-y-1">
                      <div className="flex items-center justify-between gap-1 text-[10px] text-slate-400 truncate">
                        <a
                          href={photo.photographerProfileUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="truncate hover:text-amber-300 inline-flex items-center gap-0.5"
                        >
                          {photo.photographerName}
                          <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                        </a>
                        <span>Unsplash</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleAddUnsplashPhoto(photo)}
                        className="w-full py-1 rounded-lg bg-white/10 hover:bg-amber-500 hover:text-slate-950 text-[11px] font-semibold text-slate-100 flex items-center justify-center gap-1 transition"
                      >
                        <Plus className="w-3 h-3" />
                        Add Scene
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="flex items-center justify-between text-xs text-slate-400 pt-1">
                <span>
                  Page {page} of {totalPages}
                </span>
                <div className="flex gap-1.5">
                  <button
                    type="button"
                    disabled={page <= 1 || searching}
                    onClick={() => runUnsplashSearch(searchQuery, page - 1)}
                    className="px-2.5 py-1 rounded bg-white/5 border border-white/10 disabled:opacity-40"
                  >
                    Prev
                  </button>
                  <button
                    type="button"
                    disabled={page >= totalPages || searching}
                    onClick={() => runUnsplashSearch(searchQuery, page + 1)}
                    className="px-2.5 py-1 rounded bg-white/5 border border-white/10 disabled:opacity-40"
                  >
                    Next
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* Tab B: User Uploaded Video Clips & Photos */}
      {sourceTab === 'uploads' && (
        <label className="block rounded-xl border-2 border-dashed border-white/15 hover:border-amber-400/50 bg-black/25 p-6 text-center cursor-pointer transition">
          <ImagePlus className="w-8 h-8 text-amber-400 mx-auto mb-2" />
          <p className="text-sm font-semibold text-slate-100">Upload Your Video Clips or Photography</p>
          <p className="text-xs text-slate-400 mt-1">
            Select MP4 / WebM / MOV video clips or JPG / PNG / WebP photos (cropped & scaled cleanly to{' '}
            {aspectRatio}).
          </p>
          <input
            type="file"
            multiple
            accept="image/jpeg,image/png,image/webp,video/mp4,video/webm,video/quicktime"
            onChange={handleUploadUserVisuals}
            className="hidden"
          />
        </label>
      )}

      {/* Storyboard Scene Timeline with Per-Scene AI Effects */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Visual Scene Storyboard ({scenes.length} scene{scenes.length === 1 ? '' : 's'})
          </h4>
          <button
            type="button"
            onClick={() =>
              onScenesChange(
                normalizeVisualScenes(
                  [
                    ...scenes,
                    {
                      id: createClientId('grad'),
                      sourceType: 'ambient-gradient',
                      title: `Ambient Scene ${scenes.length + 1}`,
                      startSec: 0,
                      endSec: 5,
                      transitionIn: 'light-leak',
                      transitionDurationSec: 0.7,
                      kenBurns: 'ken-burns-drift',
                      motionIntensity: 0.7,
                      visualEffect: 'soft-glow',
                      effectIntensity: 0.65,
                      vignetteStrength: 0.42,
                      beatReactive: false,
                      overlayDim: 0.25,
                      gradientColors: plan?.colorPalette || ['#1e1b4b', '#4c1d95', '#0f172a'],
                    },
                  ],
                  Math.max(4, durationSec)
                )
              )
            }
            className="text-xs text-amber-300 hover:underline flex items-center gap-1"
          >
            <Plus className="w-3 h-3" /> Add Ambient Scene
          </button>
        </div>

        <div className="space-y-2 max-h-[340px] overflow-y-auto pr-1">
          {scenes.map((scene, idx) => (
            <div
              key={scene.id}
              className="rounded-xl bg-black/30 border border-white/10 p-2.5 space-y-2"
            >
              <div className="flex flex-wrap items-center gap-2.5">
                {scene.previewUrl && scene.sourceType !== 'uploaded-video' ? (
                  <img src={scene.previewUrl} alt={scene.title} className="w-14 h-10 rounded-lg object-cover shrink-0" />
                ) : (
                  <div
                    className="w-14 h-10 rounded-lg shrink-0 flex items-center justify-center text-[10px] font-semibold text-white/90 border border-white/15"
                    style={{
                      background: `linear-gradient(135deg, ${scene.gradientColors?.[0] || '#312e81'}, ${scene.gradientColors?.[1] || '#1e1b4b'})`,
                    }}
                  >
                    {scene.sourceType === 'uploaded-video' ? 'VIDEO' : 'CANVAS'}
                  </div>
                )}

                <div className="min-w-[140px] flex-1">
                  <p className="text-xs font-medium text-slate-100 truncate">{scene.title}</p>
                  <p className="text-[11px] font-mono text-slate-400">
                    {scene.startSec.toFixed(1)}s → {scene.endSec.toFixed(1)}s (
                    {(scene.endSec - scene.startSec).toFixed(1)}s)
                  </p>
                </div>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    disabled={idx === 0}
                    onClick={() => moveScene(idx, -1)}
                    className="p-1 rounded bg-white/5 hover:bg-white/10 disabled:opacity-30 text-slate-300"
                    title="Move earlier"
                  >
                    <ChevronLeft className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    disabled={idx === scenes.length - 1}
                    onClick={() => moveScene(idx, 1)}
                    className="p-1 rounded bg-white/5 hover:bg-white/10 disabled:opacity-30 text-slate-300"
                    title="Move later"
                  >
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                  {scenes.length > 1 && (
                    <button
                      type="button"
                      onClick={() =>
                        onScenesChange(
                          normalizeVisualScenes(
                            scenes.filter((s) => s.id !== scene.id),
                            Math.max(4, durationSec)
                          )
                        )
                      }
                      className="p-1 rounded text-rose-400 hover:bg-rose-500/15"
                      title="Delete scene"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={scene.transitionIn}
                  onChange={(e) => updateScene(idx, { transitionIn: e.target.value as SceneTransitionType })}
                  aria-label="Scene transition"
                  className="px-2 py-1 rounded bg-slate-900 border border-white/15 text-[11px] text-slate-200"
                >
                  {SCENE_TRANSITION_CATALOG.map((t) => (
                    <option key={t.id} value={t.id}>
                      Transition: {t.label}
                    </option>
                  ))}
                </select>

                <select
                  value={scene.kenBurns}
                  onChange={(e) => updateScene(idx, { kenBurns: e.target.value as KenBurnsMotion })}
                  aria-label="Camera motion"
                  className="px-2 py-1 rounded bg-slate-900 border border-white/15 text-[11px] text-slate-200"
                >
                  {CAMERA_MOTION_CATALOG.map((m) => (
                    <option key={m.id} value={m.id}>
                      Motion: {m.label}
                    </option>
                  ))}
                </select>

                <select
                  value={scene.visualEffect || 'none'}
                  onChange={(e) => updateScene(idx, { visualEffect: e.target.value as VisualEffectId })}
                  aria-label="Visual treatment effect"
                  className="px-2 py-1 rounded bg-slate-900 border border-white/15 text-[11px] text-slate-200"
                >
                  {VISUAL_TREATMENT_CATALOG.map((v) => (
                    <option key={v.id} value={v.id}>
                      Look: {v.label}
                    </option>
                  ))}
                </select>

                <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-300 px-2 py-1 rounded bg-white/5 border border-white/10 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={Boolean(scene.beatReactive)}
                    onChange={(e) => updateScene(idx, { beatReactive: e.target.checked })}
                    className="accent-amber-400"
                  />
                  Beat Pulse
                </label>
              </div>

              {scene.aiReason && (
                <p className="text-[10px] text-amber-200/80 pl-1">
                  AI Director: {scene.aiReason}
                </p>
              )}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
