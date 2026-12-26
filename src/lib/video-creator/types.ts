/**
 * Shared domain types for SonicForge AI Video Creator.
 */

export type VideoAspectRatio = '16:9' | '9:16';

export type EditingStyleId =
  | 'cinematic'
  | 'emotional'
  | 'acoustic'
  | 'energetic'
  | 'classical'
  | 'minimal';

export type CaptionPresetId =
  | 'minimal-cinematic'
  | 'elegant-serif'
  | 'modern-clean'
  | 'soft-romantic'
  | 'bold-performance'
  | 'atmospheric-lyric';

export type CaptionAnimation =
  | 'fade'
  | 'slide-up'
  | 'karaoke-highlight'
  | 'typewriter'
  | 'zoom-pop'
  | 'glow';

export type CaptionPosition = 'bottom' | 'center' | 'top';

export type SceneTransitionType =
  | 'crossfade'
  | 'fade-black'
  | 'fade-white'
  | 'slide-left'
  | 'slide-right'
  | 'slide-up'
  | 'wipe-horizontal'
  | 'wipe-vertical'
  | 'zoom-dissolve'
  | 'soft-blur'
  | 'light-leak'
  | 'cut';

export type KenBurnsMotion =
  | 'zoom-in'
  | 'zoom-out'
  | 'pan-left'
  | 'pan-right'
  | 'pan-up'
  | 'pan-down'
  | 'beat-pulse'
  | 'ken-burns-drift'
  | 'static';

export type VisualEffectId =
  | 'none'
  | 'cinematic-teal-amber'
  | 'warm-golden'
  | 'cool-nocturne'
  | 'soft-glow'
  | 'film-grain'
  | 'monochrome-noir'
  | 'duotone-plum-gold'
  | 'duotone-cyan-violet'
  | 'vibrant-pop'
  | 'soft-focus-dream';

export interface CaptionStyleConfig {
  presetId: CaptionPresetId;
  label: string;
  description: string;
  fontFamily: string;
  fontWeight: number;
  fontSizeScale: number; // multiplier on responsive base size (0.75..1.6)
  textColor: string;
  accentColor: string;
  backgroundBoxColor: string;
  backgroundOpacity: number; // 0..0.9
  position: CaptionPosition;
  animation: CaptionAnimation;
  shadowStrength: number; // 0..24
  uppercase: boolean;
}

export interface TitleCardConfig {
  enabled: boolean;
  title: string;
  artist: string;
  durationSec: number; // typically 3.5..5.0s
}

export interface WordTiming {
  word: string;
  startSec: number;
  endSec: number;
  confidence?: number;
}

export type SegmentTimingSource =
  | 'whisper-browser'
  | 'whisper-server'
  | 'imported-timed'
  | 'manual-edited'
  | 'manual-untimed';

export interface LyricSegment {
  id: string;
  startSec: number;
  endSec: number;
  text: string;
  language?: string;
  isInstrumental?: boolean;
  timingSource: SegmentTimingSource;
  words?: WordTiming[];
}

export interface AudioSectionSummary {
  id: string;
  label: string;
  startSec: number;
  endSec: number;
  energyLevel: 'low' | 'medium' | 'high';
  meanEnergy: number;
}

export interface AudioAnalysisSummary {
  durationSec: number;
  sampleRate: number;
  channels: number;
  rmsDb: number;
  peakDb: number;
  dynamicRangeDb: number;
  estimatedBpm: number;
  energyCurve: number[]; // normalized 0..1 across track
  sections: AudioSectionSummary[];
  hasLikelyVocals: boolean;
  silenceRatio: number; // 0..1
  waveformPeaks: number[]; // normalized 0..1 bars
}

export interface UnsplashPhotoAsset {
  id: string;
  width: number;
  height: number;
  description: string;
  altDescription: string;
  previewUrl: string;
  regularUrl: string;
  fullUrl: string;
  photographerName: string;
  photographerUsername: string;
  photographerProfileUrl: string;
  unsplashPhotoUrl: string;
  downloadLocation: string;
  color: string;
}

export interface VisualScene {
  id: string;
  sourceType: 'unsplash' | 'uploaded-image' | 'uploaded-video' | 'ambient-gradient';
  title: string;
  startSec: number;
  endSec: number;
  mediaUrl?: string;
  previewUrl?: string;
  naturalWidth?: number;
  naturalHeight?: number;
  mediaDurationSec?: number;
  trimStartSec?: number;
  transitionIn: SceneTransitionType;
  transitionDurationSec: number;
  kenBurns: KenBurnsMotion;
  motionIntensity?: number; // 0.2..1.0
  visualEffect?: VisualEffectId;
  effectIntensity?: number; // 0.15..1.0
  vignetteStrength?: number; // 0..0.85
  beatReactive?: boolean;
  aiReason?: string;
  overlayDim: number; // 0..0.75
  gradientColors?: [string, string, string];
  unsplashMeta?: {
    id: string;
    photographerName: string;
    photographerUsername: string;
    photographerProfileUrl: string;
    unsplashPhotoUrl: string;
    downloadLocation: string;
    trackedDownload?: boolean;
  };
}

export interface PlannedSceneSuggestion {
  sectionLabel: string;
  startSec: number;
  endSec: number;
  visualConcept: string;
  searchQuery: string;
  transitionIn: SceneTransitionType;
  transitionDurationSec: number;
  kenBurns: KenBurnsMotion;
  motionIntensity: number;
  visualEffect: VisualEffectId;
  effectIntensity: number;
  vignetteStrength: number;
  beatReactive: boolean;
  overlayDim: number;
  reason: string;
}

export interface GeminiVideoPlan {
  projectTitle: string;
  videoDescription: string;
  detectedMood: string;
  editingStyle: EditingStyleId;
  energySummary: string;
  visualThemes: string[];
  searchQueries: string[];
  recommendedCaptionStyle: CaptionPresetId;
  recommendedCaptionAnimation: CaptionAnimation;
  recommendedTransition: SceneTransitionType;
  colorPalette: [string, string, string];
  scenePlan: PlannedSceneSuggestion[];
  provider: 'gemini' | 'heuristic';
  modelUsed?: string;
}

export interface ExportProgressState {
  stage: 'idle' | 'loading-ffmpeg' | 'rendering-frames' | 'encoding-video' | 'muxing-audio' | 'done' | 'error' | 'cancelled';
  percent: number;
  message: string;
  currentChunk?: number;
  totalChunks?: number;
}
