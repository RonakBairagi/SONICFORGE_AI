import type {
  CaptionAnimation,
  CaptionPresetId,
  EditingStyleId,
  KenBurnsMotion,
  SceneTransitionType,
  VisualEffectId,
} from './types';

export interface EffectDescriptor<T extends string> {
  id: T;
  label: string;
  category: string;
  description: string;
}

export const SCENE_TRANSITION_CATALOG: EffectDescriptor<SceneTransitionType>[] = [
  { id: 'crossfade', label: 'Crossfade Dissolve', category: 'Dissolve', description: 'Smooth linear blend between adjacent scenes.' },
  { id: 'fade-black', label: 'Fade Through Black', category: 'Cinema', description: 'Dips cleanly through deep cinema black.' },
  { id: 'fade-white', label: 'Fade Through White', category: 'Atmospheric', description: 'Ethereal warm white flash dissolve for bridges & lifts.' },
  { id: 'light-leak', label: 'Amber Light-Leak', category: 'Film', description: 'Warm procedural golden light flare sweep across cut.' },
  { id: 'soft-blur', label: 'Soft Focus Blur', category: 'Dreamy', description: 'Gentle optical blur-morph dissolve between moments.' },
  { id: 'zoom-dissolve', label: 'Zoom Dissolve', category: 'Dynamic', description: 'Forward camera zoom transition into chorus/drop.' },
  { id: 'slide-left', label: 'Push Slide Left', category: 'Directional', description: 'Crisp horizontal lateral push across frame.' },
  { id: 'slide-right', label: 'Push Slide Right', category: 'Directional', description: 'Reverse horizontal lateral push.' },
  { id: 'slide-up', label: 'Push Slide Up', category: 'Directional', description: 'Upward energy reveal between scenes.' },
  { id: 'wipe-horizontal', label: 'Horizontal Wipe', category: 'Wipe', description: 'Clean curtain wipe across the frame.' },
  { id: 'wipe-vertical', label: 'Vertical Wipe', category: 'Wipe', description: 'Top-to-bottom cinematic reveal wipe.' },
  { id: 'cut', label: 'Hard Beat Cut', category: 'Rhythmic', description: 'Instantaneous cut locked to sharp percussion.' },
];

export const CAMERA_MOTION_CATALOG: EffectDescriptor<KenBurnsMotion>[] = [
  { id: 'zoom-in', label: 'Slow Zoom In', category: 'Push', description: 'Gradual intimate push into the frame.' },
  { id: 'zoom-out', label: 'Slow Zoom Out', category: 'Reveal', description: 'Expansive pull-back reveal across scene.' },
  { id: 'pan-left', label: 'Horizontal Pan Left', category: 'Pan', description: 'Smooth leftward camera drift.' },
  { id: 'pan-right', label: 'Horizontal Pan Right', category: 'Pan', description: 'Smooth rightward camera drift.' },
  { id: 'pan-up', label: 'Vertical Tilt Up', category: 'Tilt', description: 'Upward vertical camera sweep.' },
  { id: 'pan-down', label: 'Vertical Tilt Down', category: 'Tilt', description: 'Downward vertical camera sweep.' },
  { id: 'beat-pulse', label: 'Beat-Responsive Pulse', category: 'Music-Sync', description: 'Rhythmic scale pulse driven by detected audio energy.' },
  { id: 'ken-burns-drift', label: 'Ken Burns Drift', category: 'Cinema', description: 'Diagonal pan combined with gentle zoom motion.' },
  { id: 'static', label: 'Static Frame', category: 'Hold', description: 'Stable tripod hold with zero camera movement.' },
];

export const VISUAL_TREATMENT_CATALOG: EffectDescriptor<VisualEffectId>[] = [
  { id: 'none', label: 'Natural Original', category: 'Clean', description: 'Preserves true photographic tones cleanly.' },
  { id: 'cinematic-teal-amber', label: 'Teal & Amber Cinema', category: 'Film Grade', description: 'Deep cool shadows balanced with warm amber highlights.' },
  { id: 'warm-golden', label: 'Warm Golden Hour', category: 'Warm', description: 'Sunlit golden warmth and soft natural richness.' },
  { id: 'cool-nocturne', label: 'Cool Nocturne', category: 'Moody', description: 'Moonlit slate indigo tone ideal for late-night tracks.' },
  { id: 'soft-glow', label: 'Soft Bloom Glow', category: 'Atmospheric', description: 'Luminous center bloom lifting dreamy passages.' },
  { id: 'film-grain', label: '35mm Film Grain', category: 'Analog', description: 'Subtle organic analog cinema texture and warm contrast.' },
  { id: 'monochrome-noir', label: 'Monochrome Noir', category: 'B&W', description: 'High-contrast silver-screen black & white treatment.' },
  { id: 'duotone-plum-gold', label: 'Plum & Champagne Duotone', category: 'Stylized', description: 'Deep plum shadows with golden champagne tint.' },
  { id: 'duotone-cyan-violet', label: 'Neon Cyan & Violet', category: 'Synth / Pop', description: 'Electric stage color split suited to upbeat mixes.' },
  { id: 'vibrant-pop', label: 'Vibrant Chorus Pop', category: 'Energetic', description: 'Lifted saturation and punchy chorus contrast.' },
  { id: 'soft-focus-dream', label: 'Dreamy Soft Focus', category: 'Ballad', description: 'Velvety peripheral softness keeping lyrics crisp center.' },
];

export interface EditingStylePreset {
  id: EditingStyleId;
  label: string;
  description: string;
  recommendedCaptionStyle: CaptionPresetId;
  recommendedCaptionAnimation: CaptionAnimation;
  transitions: SceneTransitionType[];
  motions: KenBurnsMotion[];
  treatments: VisualEffectId[];
  defaultBeatReactive: boolean;
}

export const EDITING_STYLE_PRESETS: Record<EditingStyleId, EditingStylePreset> = {
  cinematic: {
    id: 'cinematic',
    label: 'Cinematic Film',
    description: 'Deliberate camera drifts, teal/amber & noir accents, fade-black & light-leak transitions.',
    recommendedCaptionStyle: 'minimal-cinematic',
    recommendedCaptionAnimation: 'fade',
    transitions: ['fade-black', 'light-leak', 'zoom-dissolve', 'crossfade', 'wipe-horizontal'],
    motions: ['ken-burns-drift', 'zoom-in', 'zoom-out', 'pan-right', 'pan-left'],
    treatments: ['cinematic-teal-amber', 'monochrome-noir', 'film-grain', 'cool-nocturne'],
    defaultBeatReactive: false,
  },
  emotional: {
    id: 'emotional',
    label: 'Emotional Ballad',
    description: 'Warm highlight bloom, gentle soft focus, slow pull-backs, and silky dissolves.',
    recommendedCaptionStyle: 'soft-romantic',
    recommendedCaptionAnimation: 'glow',
    transitions: ['crossfade', 'soft-blur', 'fade-white', 'light-leak'],
    motions: ['zoom-out', 'zoom-in', 'pan-up', 'ken-burns-drift'],
    treatments: ['soft-glow', 'soft-focus-dream', 'warm-golden', 'duotone-plum-gold'],
    defaultBeatReactive: false,
  },
  acoustic: {
    id: 'acoustic',
    label: 'Acoustic Studio',
    description: 'Golden-hour warmth, subtle 35mm analog grain, organic pans, and clean storytelling.',
    recommendedCaptionStyle: 'elegant-serif',
    recommendedCaptionAnimation: 'slide-up',
    transitions: ['crossfade', 'light-leak', 'wipe-horizontal', 'fade-black'],
    motions: ['pan-left', 'pan-right', 'zoom-in', 'pan-down'],
    treatments: ['warm-golden', 'film-grain', 'cinematic-teal-amber', 'soft-glow'],
    defaultBeatReactive: false,
  },
  energetic: {
    id: 'energetic',
    label: 'Energetic Performance',
    description: 'Beat-pulsed zoom accents, vibrant pop & neon grades, directional slides, and beat cuts.',
    recommendedCaptionStyle: 'bold-performance',
    recommendedCaptionAnimation: 'zoom-pop',
    transitions: ['zoom-dissolve', 'slide-left', 'slide-up', 'cut', 'wipe-vertical'],
    motions: ['beat-pulse', 'zoom-in', 'pan-right', 'ken-burns-drift'],
    treatments: ['vibrant-pop', 'duotone-cyan-violet', 'cinematic-teal-amber', 'monochrome-noir'],
    defaultBeatReactive: true,
  },
  classical: {
    id: 'classical',
    label: 'Classical & Devotional',
    description: 'Serene archival warmth, dignified sweeps, luminous light-leaks, and poetic serif captions.',
    recommendedCaptionStyle: 'elegant-serif',
    recommendedCaptionAnimation: 'fade',
    transitions: ['fade-black', 'crossfade', 'light-leak', 'soft-blur'],
    motions: ['pan-up', 'zoom-in', 'pan-left', 'zoom-out'],
    treatments: ['warm-golden', 'duotone-plum-gold', 'soft-glow', 'film-grain'],
    defaultBeatReactive: false,
  },
  minimal: {
    id: 'minimal',
    label: 'Minimal Clean',
    description: 'Uncluttered framing, crisp typography, natural color fidelity, and restrained fades.',
    recommendedCaptionStyle: 'modern-clean',
    recommendedCaptionAnimation: 'karaoke-highlight',
    transitions: ['crossfade', 'fade-black', 'cut'],
    motions: ['zoom-in', 'static', 'zoom-out'],
    treatments: ['none', 'film-grain', 'cool-nocturne'],
    defaultBeatReactive: false,
  },
};

export const EDITING_STYLE_LIST: EditingStylePreset[] = Object.values(EDITING_STYLE_PRESETS);

export const VALID_EDITING_STYLE_SET = new Set<EditingStyleId>(
  EDITING_STYLE_LIST.map((s) => s.id)
);
export const VALID_TRANSITION_SET = new Set<SceneTransitionType>(
  SCENE_TRANSITION_CATALOG.map((t) => t.id)
);
export const VALID_MOTION_SET = new Set<KenBurnsMotion>(
  CAMERA_MOTION_CATALOG.map((m) => m.id)
);
export const VALID_TREATMENT_SET = new Set<VisualEffectId>(
  VISUAL_TREATMENT_CATALOG.map((v) => v.id)
);

export function clampUnit(val: unknown, fallback: number, min = 0.1, max = 1.0): number {
  if (typeof val !== 'number' || !Number.isFinite(val)) return fallback;
  return Math.max(min, Math.min(max, Math.round(val * 100) / 100));
}

export function getEditingStylePreset(styleId: string | undefined): EditingStylePreset {
  if (styleId && VALID_EDITING_STYLE_SET.has(styleId as EditingStyleId)) {
    return EDITING_STYLE_PRESETS[styleId as EditingStyleId];
  }
  return EDITING_STYLE_PRESETS.cinematic;
}
