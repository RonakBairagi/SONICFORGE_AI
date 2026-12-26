import { getEditingStylePreset } from './effects-library';
import type {
  AudioAnalysisSummary,
  EditingStyleId,
  GeminiVideoPlan,
  KenBurnsMotion,
  LyricSegment,
  SceneTransitionType,
  UnsplashPhotoAsset,
  VisualEffectId,
  VisualScene,
  WordTiming,
} from './types';

export const MAX_AUDIO_FILE_BYTES = 100 * 1024 * 1024; // 100 MB
export const MAX_VIDEO_CLIP_BYTES = 150 * 1024 * 1024; // 150 MB
export const MAX_IMAGE_FILE_BYTES = 25 * 1024 * 1024; // 25 MB
export const MAX_RECOMMENDED_VIDEO_DURATION_SEC = 600; // 10 min

const ALLOWED_AUDIO_EXTENSIONS = ['.mp3', '.wav', '.m4a', '.aac', '.ogg', '.flac', '.webm', '.opus'];
const ALLOWED_IMAGE_EXTENSIONS = ['.jpg', '.jpeg', '.png', '.webp'];
const ALLOWED_IMAGE_MIMES = new Set(['image/jpeg', 'image/jpg', 'image/png', 'image/webp']);
const ALLOWED_VIDEO_EXTENSIONS = ['.mp4', '.webm', '.mov', '.m4v'];
const ALLOWED_VIDEO_MIMES = new Set(['video/mp4', 'video/webm', 'video/quicktime', 'video/x-m4v']);

export interface FileValidationResult {
  ok: boolean;
  error?: string;
}

export function validateAudioFileInput(file: { name: string; size: number; type?: string }): FileValidationResult {
  if (!file || file.size <= 0) {
    return { ok: false, error: 'Selected audio file is empty.' };
  }
  if (file.size > MAX_AUDIO_FILE_BYTES) {
    return {
      ok: false,
      error: `Audio file exceeds ${(MAX_AUDIO_FILE_BYTES / (1024 * 1024)).toFixed(0)} MB limit.`,
    };
  }
  const lower = file.name.toLowerCase();
  const hasAllowedExt = ALLOWED_AUDIO_EXTENSIONS.some((ext) => lower.endsWith(ext));
  const hasAllowedMime = Boolean(file.type && (file.type.startsWith('audio/') || file.type === 'video/webm'));
  if (!hasAllowedExt && !hasAllowedMime) {
    return {
      ok: false,
      error: `Unsupported audio format "${file.name}". Supported: MP3, WAV, M4A, AAC, OGG, FLAC, WebM.`,
    };
  }
  return { ok: true };
}

export function validateImageFileInput(file: { name: string; size: number; type?: string }): FileValidationResult {
  if (!file || file.size <= 0) {
    return { ok: false, error: 'Selected image file is empty.' };
  }
  if (file.size > MAX_IMAGE_FILE_BYTES) {
    return { ok: false, error: 'Image file exceeds 25 MB limit.' };
  }
  const lower = file.name.toLowerCase();
  const okExt = ALLOWED_IMAGE_EXTENSIONS.some((ext) => lower.endsWith(ext));
  const okMime = Boolean(file.type && ALLOWED_IMAGE_MIMES.has(file.type.toLowerCase()));
  if (lower.endsWith('.svg') || file.type?.toLowerCase() === 'image/svg+xml' || (!okExt && !okMime)) {
    return { ok: false, error: 'Unsupported image format. Use JPG, PNG, or WebP.' };
  }
  return { ok: true };
}

export function validateVideoClipInput(file: { name: string; size: number; type?: string }): FileValidationResult {
  if (!file || file.size <= 0) {
    return { ok: false, error: 'Selected video clip is empty.' };
  }
  if (file.size > MAX_VIDEO_CLIP_BYTES) {
    return { ok: false, error: 'Video clip exceeds 150 MB browser memory safety limit.' };
  }
  const lower = file.name.toLowerCase();
  const okExt = ALLOWED_VIDEO_EXTENSIONS.some((ext) => lower.endsWith(ext));
  const okMime = Boolean(file.type && ALLOWED_VIDEO_MIMES.has(file.type.toLowerCase()));
  if (!okExt && !okMime) {
    return { ok: false, error: 'Unsupported video clip format. Use MP4, WebM, or MOV.' };
  }
  return { ok: true };
}

export function createClientId(prefix = 'item'): string {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export function roundTime(sec: number): number {
  if (!Number.isFinite(sec)) return 0;
  return Math.round(Math.max(0, sec) * 100) / 100;
}

export function formatTimestampPrecise(seconds: number): string {
  const safe = Math.max(0, Number.isFinite(seconds) ? seconds : 0);
  const mins = Math.floor(safe / 60);
  const secs = Math.floor(safe % 60);
  const tenths = Math.floor((safe - Math.floor(safe)) * 10);
  return `${mins}:${secs.toString().padStart(2, '0')}.${tenths}`;
}

/**
 * Normalizes and chronologically sorts timestamped lyric segments.
 * Preserves actual timestamps without stretching/guessing missing timings.
 */
export function normalizeLyricSegments(
  segments: LyricSegment[],
  maxDurationSec: number
): LyricSegment[] {
  const cap = Math.max(0.5, maxDurationSec || 600);
  const cleaned: LyricSegment[] = [];

  for (const seg of segments) {
    const text = (seg.text || '').replace(/\s+/g, ' ').trim();
    if (!text && !seg.isInstrumental) continue;

    const startSec = roundTime(Math.min(Math.max(0, seg.startSec), Math.max(0, cap - 0.1)));
    const rawEnd = Math.max(startSec + 0.15, seg.endSec);
    const endSec = roundTime(Math.min(cap, rawEnd));
    if (endSec <= startSec) continue;

    const words: WordTiming[] | undefined = Array.isArray(seg.words) && seg.words.length > 0
      ? seg.words
          .map((w) => ({
            word: (w.word || '').trim(),
            startSec: roundTime(Math.max(startSec, Math.min(endSec - 0.02, w.startSec))),
            endSec: roundTime(Math.min(endSec, Math.max(startSec + 0.02, w.endSec))),
            confidence: w.confidence,
          }))
          .filter((w) => w.word.length > 0 && w.endSec > w.startSec)
      : undefined;

    cleaned.push({
      id: seg.id || createClientId('seg'),
      startSec,
      endSec,
      text: text || '[Instrumental]',
      language: seg.language,
      isInstrumental: Boolean(seg.isInstrumental),
      timingSource: seg.timingSource || 'manual-edited',
      words,
    });
  }

  return cleaned.sort((a, b) => a.startSec - b.startSec || a.endSec - b.endSec);
}

/**
 * Splits a single lyric segment into two consecutive segments at midpoint or custom time.
 */
export function splitLyricSegment(
  segments: LyricSegment[],
  segmentId: string,
  maxDurationSec: number
): LyricSegment[] {
  const idx = segments.findIndex((s) => s.id === segmentId);
  if (idx === -1) return segments;
  const target = segments[idx];
  const duration = target.endSec - target.startSec;
  if (duration < 0.4) return segments;

  const words = target.text.trim().split(/\s+/).filter(Boolean);
  const midWordIdx = words.length > 1 ? Math.ceil(words.length / 2) : 1;
  const firstText = words.length > 1 ? words.slice(0, midWordIdx).join(' ') : target.text;
  const secondText = words.length > 1 ? words.slice(midWordIdx).join(' ') : `${target.text} (cont.)`;
  const midTime = roundTime(target.startSec + duration / 2);

  const first: LyricSegment = {
    ...target,
    endSec: midTime,
    text: firstText,
    timingSource: 'manual-edited',
    words: target.words?.filter((w) => w.startSec < midTime),
  };

  const second: LyricSegment = {
    ...target,
    id: createClientId('seg'),
    startSec: midTime,
    text: secondText,
    timingSource: 'manual-edited',
    words: target.words?.filter((w) => w.startSec >= midTime),
  };

  const next = [...segments];
  next.splice(idx, 1, first, second);
  return normalizeLyricSegments(next, maxDurationSec);
}

/**
 * Merges a lyric segment with the immediately following segment, preserving exact span.
 */
export function mergeLyricSegmentWithNext(
  segments: LyricSegment[],
  segmentId: string,
  maxDurationSec: number
): LyricSegment[] {
  const sorted = normalizeLyricSegments(segments, maxDurationSec);
  const idx = sorted.findIndex((s) => s.id === segmentId);
  if (idx === -1 || idx >= sorted.length - 1) return sorted;

  const first = sorted[idx];
  const second = sorted[idx + 1];
  const mergedWords = [
    ...(first.words || []),
    ...(second.words || []),
  ];

  const merged: LyricSegment = {
    id: first.id,
    startSec: first.startSec,
    endSec: Math.max(first.endSec, second.endSec),
    text: `${first.text} ${second.text}`.replace(/\s+/g, ' ').trim(),
    language: first.language || second.language,
    isInstrumental: Boolean(first.isInstrumental && second.isInstrumental),
    timingSource: 'manual-edited',
    words: mergedWords.length > 0 ? mergedWords : undefined,
  };

  const next = [...sorted];
  next.splice(idx, 2, merged);
  return normalizeLyricSegments(next, maxDurationSec);
}

/**
 * Updates start/end timestamps of one segment cleanly and clamps to recording duration.
 */
export function updateLyricSegmentTiming(
  segments: LyricSegment[],
  segmentId: string,
  patch: Partial<Pick<LyricSegment, 'startSec' | 'endSec' | 'text' | 'isInstrumental'>>,
  maxDurationSec: number
): LyricSegment[] {
  const next = segments.map((seg) => {
    if (seg.id !== segmentId) return seg;
    const nextStart = patch.startSec !== undefined ? patch.startSec : seg.startSec;
    const nextEnd = patch.endSec !== undefined ? patch.endSec : seg.endSec;
    return {
      ...seg,
      ...patch,
      startSec: roundTime(Math.max(0, nextStart)),
      endSec: roundTime(Math.max(nextStart + 0.15, nextEnd)),
      timingSource: 'manual-edited' as const,
      words: patch.text !== undefined && patch.text !== seg.text ? undefined : seg.words,
    };
  });
  return normalizeLyricSegments(next, maxDurationSec);
}

function parseClockToSeconds(clock: string): number {
  const clean = clock.trim().replace(',', '.');
  const parts = clean.split(':').map((p) => Number.parseFloat(p));
  if (parts.some((n) => !Number.isFinite(n))) return 0;
  if (parts.length === 3) {
    return parts[0] * 3600 + parts[1] * 60 + parts[2];
  }
  if (parts.length === 2) {
    return parts[0] * 60 + parts[1];
  }
  return parts[0] || 0;
}

/**
 * Parses genuine timed SRT or LRC files. Plain untimed text is NOT stretched across the audio
 * as fake sync; if plain text is supplied, returns `hasExplicitTimestamps: false` so the UI
 * keeps them marked as manual-untimed draft lines until aligned by the user or Whisper.
 */
export function parseTimedLyricsImport(
  rawText: string,
  maxDurationSec: number
): { segments: LyricSegment[]; format: 'srt' | 'lrc' | 'plain'; hasExplicitTimestamps: boolean } {
  const text = (rawText || '').replace(/\r\n/g, '\n').trim();
  if (!text) {
    return { segments: [], format: 'plain', hasExplicitTimestamps: false };
  }

  // Detect SRT timestamp pattern: 00:00:01,500 --> 00:00:04,200
  const srtRegex =
    /(\d{1,2}:\d{2}:\d{2}[,.]\d{1,3})\s*-->\s*(\d{1,2}:\d{2}:\d{2}[,.]\d{1,3})\s*\n([\s\S]*?)(?=\n{2,}|\n\d+\s*\n\d{1,2}:\d{2}|$)/g;
  const srtMatches = Array.from(text.matchAll(srtRegex));
  if (srtMatches.length > 0) {
    const segments: LyricSegment[] = srtMatches.map((m) => ({
      id: createClientId('srt'),
      startSec: roundTime(parseClockToSeconds(m[1])),
      endSec: roundTime(parseClockToSeconds(m[2])),
      text: m[3].replace(/^\d+\s*/gm, '').replace(/\n+/g, ' ').trim(),
      timingSource: 'imported-timed',
    }));
    return {
      segments: normalizeLyricSegments(segments, maxDurationSec),
      format: 'srt',
      hasExplicitTimestamps: true,
    };
  }

  // Detect LRC timestamp pattern: [mm:ss.xx] line
  const lrcRegex = /^\[(\d{1,2}:\d{2}(?:[.:]\d{1,3})?)\]\s*(.*)$/gm;
  const lrcMatches = Array.from(text.matchAll(lrcRegex));
  if (lrcMatches.length > 0) {
    const rawEntries = lrcMatches
      .map((m) => ({
        startSec: parseClockToSeconds(m[1]),
        text: m[2].trim(),
      }))
      .filter((entry) => entry.text.length > 0);

    const segments: LyricSegment[] = rawEntries.map((entry, idx) => {
      const nextStart = rawEntries[idx + 1]?.startSec;
      const fallbackEnd = Math.min(maxDurationSec, entry.startSec + 4.5);
      const endSec = nextStart && nextStart > entry.startSec ? Math.min(nextStart - 0.05, entry.startSec + 8) : fallbackEnd;
      return {
        id: createClientId('lrc'),
        startSec: roundTime(entry.startSec),
        endSec: roundTime(Math.max(entry.startSec + 0.3, endSec)),
        text: entry.text,
        timingSource: 'imported-timed',
      };
    });

    return {
      segments: normalizeLyricSegments(segments, maxDurationSec),
      format: 'lrc',
      hasExplicitTimestamps: true,
    };
  }

  // Plain text lines (no fake auto-timestamps across duration — mark explicitly manual-untimed)
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.length > 0 && !/^\[.*\]$/.test(l));

  const segments: LyricSegment[] = lines.map((line, idx) => {
    const startSec = roundTime(Math.min(maxDurationSec - 1, idx * 3));
    return {
      id: createClientId('man'),
      startSec,
      endSec: roundTime(Math.min(maxDurationSec, startSec + 2.8)),
      text: line,
      timingSource: 'manual-untimed',
    };
  });

  return {
    segments: normalizeLyricSegments(segments, maxDurationSec),
    format: 'plain',
    hasExplicitTimestamps: false,
  };
}

export function getActiveLyricAtTime(
  segments: LyricSegment[],
  timeSec: number
): LyricSegment | null {
  for (const seg of segments) {
    if (timeSec >= seg.startSec && timeSec <= seg.endSec) {
      return seg;
    }
  }
  return null;
}

export function buildAutoArrangedScenes(params: {
  durationSec: number;
  plan?: GeminiVideoPlan | null;
  analysis?: AudioAnalysisSummary | null;
  photos?: UnsplashPhotoAsset[];
  existingUserMedia?: VisualScene[];
  editingStyle?: EditingStyleId;
}): VisualScene[] {
  const durationSec = Math.max(2, roundTime(params.durationSec));
  const palette: [string, string, string] = params.plan?.colorPalette || ['#1e1b4b', '#312e81', '#0f172a'];
  const stylePreset = getEditingStylePreset(params.editingStyle || params.plan?.editingStyle);

  // Gather candidate visual slots from uploaded media + selected/fetched Unsplash photos
  const userClips = (params.existingUserMedia || []).filter(
    (m) => m.sourceType === 'uploaded-video' || m.sourceType === 'uploaded-image'
  );
  const photos = params.photos || [];

  const sceneBuckets =
    params.plan && params.plan.scenePlan.length > 0
      ? params.plan.scenePlan
      : params.analysis && params.analysis.sections.length > 0
      ? params.analysis.sections.map((sec, idx) => {
          const isHigh = sec.energyLevel === 'high';
          const transitionIn: SceneTransitionType =
            idx === 0
              ? 'fade-black'
              : stylePreset.transitions[idx % stylePreset.transitions.length];
          const kenBurns: KenBurnsMotion = isHigh && stylePreset.defaultBeatReactive
            ? 'beat-pulse'
            : stylePreset.motions[idx % stylePreset.motions.length];
          const visualEffect: VisualEffectId =
            stylePreset.treatments[idx % stylePreset.treatments.length];

          return {
            sectionLabel: sec.label,
            startSec: sec.startSec,
            endSec: sec.endSec,
            visualConcept: `${sec.energyLevel} energy visual scene ${idx + 1}`,
            searchQuery: 'cinematic moody lighting landscape',
            transitionIn,
            transitionDurationSec: transitionIn === 'cut' ? 0 : 0.7,
            kenBurns,
            motionIntensity: isHigh ? 0.85 : 0.62,
            visualEffect,
            effectIntensity: isHigh ? 0.75 : 0.58,
            vignetteStrength: isHigh ? 0.34 : 0.46,
            beatReactive: isHigh && stylePreset.defaultBeatReactive,
            overlayDim: isHigh ? 0.28 : 0.4,
            reason: `${stylePreset.label} progression (${kenBurns}, ${visualEffect})`,
          };
        })
      : [
          {
            sectionLabel: 'Main Scene',
            startSec: 0,
            endSec: durationSec,
            visualConcept: 'Atmospheric backdrop',
            searchQuery: 'cinematic studio light',
            transitionIn: 'fade-black' as const,
            transitionDurationSec: 0.7,
            kenBurns: stylePreset.motions[0] || ('zoom-in' as const),
            motionIntensity: 0.65,
            visualEffect: stylePreset.treatments[0] || ('cinematic-teal-amber' as const),
            effectIntensity: 0.6,
            vignetteStrength: 0.42,
            beatReactive: false,
            overlayDim: 0.36,
            reason: `${stylePreset.label} opening frame`,
          },
        ];

  const count = sceneBuckets.length;
  return sceneBuckets.map((bucket, idx) => {
    const startSec = idx === 0 ? 0 : roundTime(bucket.startSec);
    const endSec = idx === count - 1 ? durationSec : roundTime(Math.min(durationSec, bucket.endSec));
    const safeEnd = Math.max(startSec + 0.5, endSec);

    // Interleave user media first when provided, then Unsplash photos, else atmospheric gradient
    const userItem = idx < userClips.length ? userClips[idx] : undefined;
    const photoItem = !userItem && photos.length > 0 ? photos[idx % photos.length] : undefined;
    const transDur = bucket.transitionIn === 'cut'
      ? 0
      : Math.min(bucket.transitionDurationSec || 0.75, (safeEnd - startSec) * 0.25);

    if (userItem) {
      return {
        ...userItem,
        id: createClientId('scene'),
        title: userItem.title || bucket.sectionLabel,
        startSec,
        endSec: safeEnd,
        transitionIn: bucket.transitionIn,
        transitionDurationSec: transDur,
        kenBurns: bucket.kenBurns,
        motionIntensity: bucket.motionIntensity,
        visualEffect: bucket.visualEffect,
        effectIntensity: bucket.effectIntensity,
        vignetteStrength: bucket.vignetteStrength,
        beatReactive: bucket.beatReactive,
        aiReason: bucket.reason,
        overlayDim: bucket.overlayDim ?? 0.34,
      };
    }

    if (photoItem) {
      return {
        id: createClientId('scene'),
        sourceType: 'unsplash',
        title: `${bucket.sectionLabel} — ${photoItem.photographerName}`,
        startSec,
        endSec: safeEnd,
        mediaUrl: photoItem.regularUrl,
        previewUrl: photoItem.previewUrl,
        naturalWidth: photoItem.width,
        naturalHeight: photoItem.height,
        transitionIn: bucket.transitionIn,
        transitionDurationSec: transDur,
        kenBurns: bucket.kenBurns,
        motionIntensity: bucket.motionIntensity,
        visualEffect: bucket.visualEffect,
        effectIntensity: bucket.effectIntensity,
        vignetteStrength: bucket.vignetteStrength,
        beatReactive: bucket.beatReactive,
        aiReason: bucket.reason,
        overlayDim: bucket.overlayDim ?? 0.36,
        gradientColors: palette,
        unsplashMeta: {
          id: photoItem.id,
          photographerName: photoItem.photographerName,
          photographerUsername: photoItem.photographerUsername,
          photographerProfileUrl: photoItem.photographerProfileUrl,
          unsplashPhotoUrl: photoItem.unsplashPhotoUrl,
          downloadLocation: photoItem.downloadLocation,
          trackedDownload: false,
        },
      };
    }

    return {
      id: createClientId('scene'),
      sourceType: 'ambient-gradient',
      title: `${bucket.sectionLabel} (Ambient Canvas)`,
      startSec,
      endSec: safeEnd,
      transitionIn: bucket.transitionIn,
      transitionDurationSec: transDur,
      kenBurns: bucket.kenBurns,
      motionIntensity: bucket.motionIntensity,
      visualEffect: bucket.visualEffect,
      effectIntensity: bucket.effectIntensity,
      vignetteStrength: bucket.vignetteStrength,
      beatReactive: bucket.beatReactive,
      aiReason: bucket.reason,
      overlayDim: bucket.overlayDim ?? 0.25,
      gradientColors: palette,
    };
  });
}

/**
 * Normalizes visual scene boundaries so they cleanly tile [0, totalDurationSec] without gaps.
 */
export function normalizeVisualScenes(scenes: VisualScene[], totalDurationSec: number): VisualScene[] {
  const cap = Math.max(1, roundTime(totalDurationSec));
  if (scenes.length === 0) return [];
  const totalWeight = scenes.reduce((acc, s) => acc + Math.max(0.5, s.endSec - s.startSec), 0);
  let cursor = 0;

  return scenes.map((scene, idx) => {
    const span = Math.max(0.5, scene.endSec - scene.startSec);
    const scaledSpan = idx === scenes.length - 1 ? cap - cursor : roundTime((span / totalWeight) * cap);
    const startSec = roundTime(cursor);
    const endSec = idx === scenes.length - 1 ? cap : roundTime(Math.min(cap, cursor + Math.max(0.5, scaledSpan)));
    cursor = endSec;
    return {
      ...scene,
      startSec,
      endSec: Math.max(startSec + 0.25, endSec),
      transitionDurationSec: Math.min(scene.transitionDurationSec || 0.6, Math.max(0, (endSec - startSec) * 0.35)),
    };
  });
}

export interface ActiveSceneComposite {
  activeScene: VisualScene | null;
  outgoingScene: VisualScene | null;
  transitionProgress: number; // 0 = start transition, 1 = fully activeScene
}

export function getCompositeScenesAtTime(scenes: VisualScene[], timeSec: number): ActiveSceneComposite {
  if (scenes.length === 0) {
    return { activeScene: null, outgoingScene: null, transitionProgress: 1 };
  }
  const idx = scenes.findIndex((s) => timeSec >= s.startSec && timeSec <= s.endSec);
  const activeIdx = idx === -1 ? scenes.length - 1 : idx;
  const activeScene = scenes[activeIdx];
  const outgoingScene = activeIdx > 0 ? scenes[activeIdx - 1] : null;
  const transDur = activeScene.transitionIn === 'cut' ? 0 : Math.max(0, activeScene.transitionDurationSec || 0.6);
  const elapsed = Math.max(0, timeSec - activeScene.startSec);

  if (!outgoingScene || transDur <= 0 || elapsed >= transDur) {
    return { activeScene, outgoingScene: null, transitionProgress: 1 };
  }
  return {
    activeScene,
    outgoingScene,
    transitionProgress: Math.max(0, Math.min(1, elapsed / transDur)),
  };
}
