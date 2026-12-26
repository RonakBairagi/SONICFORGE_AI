import type { CaptionPresetId, CaptionStyleConfig, VideoAspectRatio } from './types';

export const VIDEO_ASPECT_DIMENSIONS: Record<
  VideoAspectRatio,
  { width: number; height: number; label: string; badge: string }
> = {
  '16:9': {
    width: 1280,
    height: 720,
    label: '16:9 Widescreen HD (YouTube / Desktop)',
    badge: '1280×720',
  },
  '9:16': {
    width: 720,
    height: 1280,
    label: '9:16 Vertical Reels / Shorts / TikTok',
    badge: '720×1280',
  },
};

export const CAPTION_STYLE_PRESETS: Record<CaptionPresetId, CaptionStyleConfig> = {
  'minimal-cinematic': {
    presetId: 'minimal-cinematic',
    label: 'Minimal Cinematic',
    description: 'Clean refined sans-serif with subtle letter spacing and soft cinema contrast.',
    fontFamily: '"Inter", "Segoe UI", system-ui, sans-serif',
    fontWeight: 500,
    fontSizeScale: 0.94,
    textColor: '#F8FAFC',
    accentColor: '#F59E0B',
    backgroundBoxColor: '#09090B',
    backgroundOpacity: 0.35,
    position: 'bottom',
    animation: 'fade',
    shadowStrength: 14,
    uppercase: false,
  },
  'elegant-serif': {
    presetId: 'elegant-serif',
    label: 'Elegant Serif',
    description: 'Warm editorial serif typography ideal for acoustic, classical, and poetic vocals.',
    fontFamily: '"Georgia", "Times New Roman", serif',
    fontWeight: 600,
    fontSizeScale: 1.05,
    textColor: '#FFFBEB',
    accentColor: '#FBBF24',
    backgroundBoxColor: '#1E1B24',
    backgroundOpacity: 0.28,
    position: 'bottom',
    animation: 'slide-up',
    shadowStrength: 16,
    uppercase: false,
  },
  'modern-clean': {
    presetId: 'modern-clean',
    label: 'Modern Clean Typography',
    description: 'Crisp high-legibility subtitle pill with word-synced karaoke highlight.',
    fontFamily: '"Inter", "Helvetica Neue", Arial, sans-serif',
    fontWeight: 700,
    fontSizeScale: 1.0,
    textColor: '#FFFFFF',
    accentColor: '#38BDF8',
    backgroundBoxColor: '#0F172A',
    backgroundOpacity: 0.58,
    position: 'bottom',
    animation: 'karaoke-highlight',
    shadowStrength: 10,
    uppercase: false,
  },
  'soft-romantic': {
    presetId: 'soft-romantic',
    label: 'Soft Romantic',
    description: 'Gentle blush-tinted glow suited for ballads, indie acoustic, and late-night moods.',
    fontFamily: '"Georgia", "Palatino Linotype", serif',
    fontWeight: 500,
    fontSizeScale: 1.02,
    textColor: '#FDF2F8',
    accentColor: '#F472B6',
    backgroundBoxColor: '#31102F',
    backgroundOpacity: 0.32,
    position: 'center',
    animation: 'glow',
    shadowStrength: 18,
    uppercase: false,
  },
  'bold-performance': {
    presetId: 'bold-performance',
    label: 'Bold Performance',
    description: 'High-impact punchy uppercase phrasing tailored for upbeat pop, hip-hop, and stage cuts.',
    fontFamily: '"Impact", "Arial Black", "Segoe UI", sans-serif',
    fontWeight: 800,
    fontSizeScale: 1.14,
    textColor: '#FFFFFF',
    accentColor: '#FACC15',
    backgroundBoxColor: '#000000',
    backgroundOpacity: 0.5,
    position: 'center',
    animation: 'zoom-pop',
    shadowStrength: 16,
    uppercase: true,
  },
  'atmospheric-lyric': {
    presetId: 'atmospheric-lyric',
    label: 'Atmospheric Lyric Video',
    description: 'Centered luminous lyrics hovering seamlessly over dark-graded atmospheric scenes.',
    fontFamily: '"Trebuchet MS", "Segoe UI", sans-serif',
    fontWeight: 600,
    fontSizeScale: 1.06,
    textColor: '#E2E8F0',
    accentColor: '#A78BFA',
    backgroundBoxColor: '#09090B',
    backgroundOpacity: 0.18,
    position: 'center',
    animation: 'typewriter',
    shadowStrength: 20,
    uppercase: false,
  },
};

export const CAPTION_PRESET_LIST: CaptionStyleConfig[] = Object.values(CAPTION_STYLE_PRESETS);

export function getCaptionPreset(presetId: string | undefined): CaptionStyleConfig {
  if (presetId && presetId in CAPTION_STYLE_PRESETS) {
    return { ...CAPTION_STYLE_PRESETS[presetId as CaptionPresetId] };
  }
  return { ...CAPTION_STYLE_PRESETS['minimal-cinematic'] };
}
