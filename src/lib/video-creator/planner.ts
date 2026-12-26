import { generateGeminiJson, getConfiguredGeminiModel, getGeminiApiKey } from '@/lib/gemini';
import { CAPTION_STYLE_PRESETS } from './caption-styles';
import {
  EDITING_STYLE_PRESETS,
  VALID_EDITING_STYLE_SET,
  VALID_MOTION_SET,
  VALID_TRANSITION_SET,
  VALID_TREATMENT_SET,
  clampUnit,
  getEditingStylePreset,
} from './effects-library';
import type {
  AudioAnalysisSummary,
  CaptionAnimation,
  CaptionPresetId,
  EditingStyleId,
  GeminiVideoPlan,
  KenBurnsMotion,
  LyricSegment,
  PlannedSceneSuggestion,
  SceneTransitionType,
  VisualEffectId,
} from './types';

const VALID_PRESET_IDS = new Set<CaptionPresetId>(
  Object.keys(CAPTION_STYLE_PRESETS) as CaptionPresetId[]
);
const VALID_ANIMATIONS = new Set<CaptionAnimation>([
  'fade',
  'slide-up',
  'karaoke-highlight',
  'typewriter',
  'zoom-pop',
  'glow',
]);

export interface GeneratePlanInput {
  fileName?: string;
  creativeDirection?: string;
  preferredMood?: string;
  editingStyle?: EditingStyleId;
  analysis: AudioAnalysisSummary;
  segments: LyricSegment[];
}

function normalizeHex(input: unknown, fallback: string): string {
  if (typeof input === 'string' && /^#[0-9a-fA-F]{6}$/.test(input.trim())) {
    return input.trim();
  }
  return fallback;
}

function pickNonRepeating<T extends string>(
  pool: T[],
  idx: number,
  prevValue: T | undefined,
  allowRepeat = false
): T {
  const candidate = pool[idx % pool.length];
  if (!allowRepeat && prevValue && candidate === prevValue && pool.length > 1) {
    return pool[(idx + 1) % pool.length];
  }
  return candidate;
}

/**
 * Guarantees coherent musical variety across sequential scenes rather than repeating identical effects.
 */
export function enforceSceneEffectVariety(
  scenes: PlannedSceneSuggestion[],
  styleId: EditingStyleId
): PlannedSceneSuggestion[] {
  const stylePreset = getEditingStylePreset(styleId);
  const allowRepeat = styleId === 'minimal';

  return scenes.map((scene, idx) => {
    const prev = idx > 0 ? scenes[idx - 1] : undefined;
    let transitionIn = scene.transitionIn;
    let kenBurns = scene.kenBurns;
    let visualEffect = scene.visualEffect;

    if (!allowRepeat && prev) {
      if (transitionIn === prev.transitionIn && idx > 1) {
        transitionIn = pickNonRepeating(stylePreset.transitions, idx, prev.transitionIn, false);
      }
      if (kenBurns === prev.kenBurns) {
        kenBurns = pickNonRepeating(stylePreset.motions, idx, prev.kenBurns, false);
      }
      if (visualEffect === prev.visualEffect && stylePreset.treatments.length > 1) {
        visualEffect = pickNonRepeating(stylePreset.treatments, idx, prev.visualEffect, false);
      }
    }

    return {
      ...scene,
      transitionIn,
      kenBurns,
      visualEffect,
    };
  });
}

function inferStyleFromAudioAndPrompt(input: GeneratePlanInput): EditingStyleId {
  if (input.editingStyle && VALID_EDITING_STYLE_SET.has(input.editingStyle)) {
    return input.editingStyle;
  }
  const text = `${input.preferredMood || ''} ${input.creativeDirection || ''} ${input.segments
    .slice(0, 6)
    .map((s) => s.text)
    .join(' ')}`.toLowerCase();

  if (/(classical|raga|bhajan|devotional|sitar|harmonium|taal)/.test(text)) return 'classical';
  if (/(acoustic|guitar|unplugged|folk|indie|campfire)/.test(text)) return 'acoustic';
  if (/(sad|emotional|lonely|love|ballad|rain|cry|memory|piano)/.test(text)) return 'emotional';
  if (/(party|edm|rock|rap|hiphop|dance|workout|energetic|fast|drop)/.test(text)) return 'energetic';
  if (/(minimal|clean|simple|podcast|spoken)/.test(text)) return 'minimal';

  if (input.analysis.estimatedBpm >= 118 || input.analysis.rmsDb > -14) return 'energetic';
  if (input.analysis.rmsDb <= -20) return 'emotional';
  return 'cinematic';
}

function buildHeuristicFallbackPlan(input: GeneratePlanInput): GeminiVideoPlan {
  const { analysis, creativeDirection, preferredMood, fileName } = input;
  const durationSec = Math.max(2, analysis.durationSec || 30);
  const styleId = inferStyleFromAudioAndPrompt(input);
  const preset = EDITING_STYLE_PRESETS[styleId];

  const defaultQueriesMap: Record<EditingStyleId, string[]> = {
    cinematic: ['cinematic night city lights', 'dramatic golden hour horizon', 'misty mountain silhouette', 'moody studio lighting'],
    emotional: ['rainy window night bokeh', 'soft twilight sky clouds', 'warm candle light bokeh', 'solitary ocean dusk'],
    acoustic: ['warm acoustic guitar studio', 'autumn forest morning sunbeams', 'vintage coffee shop light', 'golden field sunset'],
    energetic: ['neon concert stage lasers', 'urban cyberpunk night street', 'dynamic abstract light trails', 'electric festival crowd'],
    classical: ['traditional Indian classical lamp', 'golden temple sunrise mist', 'serene lotus pond dawn', 'warm parchment calligraphy light'],
    minimal: ['minimal architectural concrete light', 'clean monochrome horizon', 'soft studio fabric shadows', 'calm evening gradient'],
  };

  const defaultQueries = defaultQueriesMap[styleId];
  const paletteMap: Record<EditingStyleId, [string, string, string]> = {
    cinematic: ['#0f172a', '#1e293b', '#78350f'],
    emotional: ['#31102f', '#5b1e48', '#1e1b4b'],
    acoustic: ['#451a03', '#78350f', '#1c1917'],
    energetic: ['#083344', '#4c1d95', '#701a75'],
    classical: ['#422006', '#7c2d12', '#291528'],
    minimal: ['#09090b', '#18181b', '#27272a'],
  };

  const sections =
    analysis.sections && analysis.sections.length > 0
      ? analysis.sections
      : [
          { id: 's1', label: 'Intro', startSec: 0, endSec: durationSec * 0.25, energyLevel: 'low' as const, meanEnergy: 0.3 },
          { id: 's2', label: 'Core Verse', startSec: durationSec * 0.25, endSec: durationSec * 0.65, energyLevel: 'high' as const, meanEnergy: 0.7 },
          { id: 's3', label: 'Outro', startSec: durationSec * 0.65, endSec: durationSec, energyLevel: 'low' as const, meanEnergy: 0.35 },
        ];

  const rawScenePlan: PlannedSceneSuggestion[] = sections.map((sec, idx) => {
    const isIntro = idx === 0;
    const isOutro = idx === sections.length - 1 && sections.length > 1;
    const isPeak = sec.energyLevel === 'high';

    const transitionIn: SceneTransitionType = isIntro
      ? 'fade-black'
      : isPeak
      ? preset.transitions[idx % Math.min(3, preset.transitions.length)]
      : preset.transitions[(idx + 1) % preset.transitions.length];

    const kenBurns: KenBurnsMotion = isIntro
      ? 'zoom-in'
      : isOutro
      ? 'zoom-out'
      : isPeak && preset.defaultBeatReactive
      ? 'beat-pulse'
      : preset.motions[idx % preset.motions.length];

    const visualEffect: VisualEffectId = preset.treatments[idx % preset.treatments.length];
    const span = Math.max(0.5, sec.endSec - sec.startSec);

    return {
      sectionLabel: sec.label,
      startSec: Math.round(sec.startSec * 100) / 100,
      endSec: Math.round(sec.endSec * 100) / 100,
      visualConcept: `${sec.label} matching ${sec.energyLevel} audio energy (~${Math.round(analysis.estimatedBpm)} BPM)`,
      searchQuery: defaultQueries[idx % defaultQueries.length],
      transitionIn,
      transitionDurationSec: transitionIn === 'cut' ? 0 : Math.min(0.95, span * 0.22),
      kenBurns,
      motionIntensity: isPeak ? 0.85 : isIntro ? 0.55 : 0.7,
      visualEffect,
      effectIntensity: isPeak ? 0.75 : 0.6,
      vignetteStrength: isOutro ? 0.55 : isPeak ? 0.34 : 0.44,
      beatReactive: isPeak && (preset.defaultBeatReactive || analysis.estimatedBpm >= 112),
      overlayDim: isPeak ? 0.28 : 0.38,
      reason: isIntro
        ? `Gentle opening ${kenBurns} + ${visualEffect} to establish atmosphere.`
        : isOutro
        ? `Closing pull-back (${kenBurns}) + ${transitionIn} for natural resolve.`
        : isPeak
        ? `High-energy ${kenBurns} with ${visualEffect} aligned to peak loudness section.`
        : `Balanced ${kenBurns} + ${visualEffect} keeping vocals legible.`,
    };
  });

  const scenePlan = enforceSceneEffectVariety(rawScenePlan, styleId);
  const cleanTitle = (fileName || 'Original Recording').replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
  const moodLabel =
    preferredMood?.trim() ||
    (styleId === 'energetic'
      ? 'Energetic & Driven'
      : styleId === 'emotional'
      ? 'Emotional & Atmospheric'
      : styleId === 'acoustic'
      ? 'Warm & Organic'
      : styleId === 'classical'
      ? 'Serene & Expressive'
      : 'Cinematic & Melodic');

  return {
    projectTitle: cleanTitle || 'SonicForge Original Music Video',
    videoDescription:
      creativeDirection?.trim() ||
      `${preset.label} cut tailored to ${durationSec.toFixed(1)}s recording at ~${Math.round(analysis.estimatedBpm)} BPM (${moodLabel}).`,
    detectedMood: moodLabel,
    editingStyle: styleId,
    energySummary: `Peak ${analysis.peakDb.toFixed(1)} dBFS, RMS ${analysis.rmsDb.toFixed(1)} dBFS, estimated tempo ${Math.round(analysis.estimatedBpm)} BPM.`,
    visualThemes: defaultQueries,
    searchQueries: defaultQueries,
    recommendedCaptionStyle: preset.recommendedCaptionStyle,
    recommendedCaptionAnimation: preset.recommendedCaptionAnimation,
    recommendedTransition: preset.transitions[0],
    colorPalette: paletteMap[styleId],
    scenePlan,
    provider: 'heuristic',
  };
}

export async function generateGroundedVideoPlan(input: GeneratePlanInput): Promise<GeminiVideoPlan> {
  const fallback = buildHeuristicFallbackPlan(input);
  if (!getGeminiApiKey()) {
    return fallback;
  }

  const durationSec = Math.max(2, input.analysis.durationSec || 30);
  const targetStyle = fallback.editingStyle;
  const transcriptLines = input.segments
    .slice(0, 28)
    .map((s) => `[${s.startSec.toFixed(1)}s-${s.endSec.toFixed(1)}s] ${s.text}`)
    .join('\n');

  const sectionSummary = input.analysis.sections
    .map((s) => `${s.label}: ${s.startSec.toFixed(1)}s-${s.endSec.toFixed(1)}s (energy=${s.energyLevel}, mean=${s.meanEnergy})`)
    .join('; ');

  const prompt = `You are a music video director building an expressive, NON-REPETITIVE editing plan grounded strictly in these measured audio features and transcript lines.

MEASURED AUDIO METADATA (do not invent listening claims beyond these):
- Filename: ${input.fileName || 'recording'}
- Total duration: ${durationSec.toFixed(2)}s
- Estimated tempo: ${Math.round(input.analysis.estimatedBpm)} BPM
- RMS: ${input.analysis.rmsDb.toFixed(1)} dBFS, Peak: ${input.analysis.peakDb.toFixed(1)} dBFS
- Vocal presence: ${input.analysis.hasLikelyVocals ? 'vocals detected' : 'mostly instrumental'}
- Audio sections: ${sectionSummary}

TRANSCRIPT TIMELINE (${input.segments.length} lines):
${transcriptLines || '(Instrumental track — showcase atmospheric visuals cleanly)'}

CREATOR PREFERENCES:
- Target Editing Style: ${targetStyle}
- Mood hint: ${input.preferredMood || 'auto-infer from energy & lyrics'}
- Creative notes: ${input.creativeDirection || 'cinematic music storytelling'}

ALLOWLISTS (use ONLY exact IDs below):
- transitionIn: crossfade | fade-black | fade-white | light-leak | soft-blur | zoom-dissolve | slide-left | slide-right | slide-up | wipe-horizontal | wipe-vertical | cut
- kenBurns: zoom-in | zoom-out | pan-left | pan-right | pan-up | pan-down | beat-pulse | ken-burns-drift | static
- visualEffect: none | cinematic-teal-amber | warm-golden | cool-nocturne | soft-glow | film-grain | monochrome-noir | duotone-plum-gold | duotone-cyan-violet | vibrant-pop | soft-focus-dream
- editingStyle: cinematic | emotional | acoustic | energetic | classical | minimal
- recommendedCaptionStyle: minimal-cinematic | elegant-serif | modern-clean | soft-romantic | bold-performance | atmospheric-lyric
- recommendedCaptionAnimation: fade | slide-up | karaoke-highlight | typewriter | zoom-pop | glow

IMPORTANT DIRECTING RULES:
1. Do NOT use the same transitionIn + kenBurns + visualEffect for consecutive scenes. Vary motion, color grade, and transitions intentionally by song section (e.g., quiet intro -> expressive verse -> dynamic beat-pulse/vibrant chorus -> dreamy bridge -> resolved outro).
2. Avoid chaotic strobe/fast cuts in calm ballads; use beat-pulse and crisp slides/cuts selectively in high-energy sections.
3. Return strict JSON:
{
  "projectTitle": "...",
  "videoDescription": "...",
  "detectedMood": "...",
  "editingStyle": "${targetStyle}",
  "energySummary": "...",
  "visualThemes": ["...", "...", "...", "..."],
  "searchQueries": ["3-4 word Unsplash photography query 1", "query 2", "query 3", "query 4"],
  "recommendedCaptionStyle": "...",
  "recommendedCaptionAnimation": "...",
  "recommendedTransition": "...",
  "colorPalette": ["#hex1", "#hex2", "#hex3"],
  "scenePlan": [
    {
      "sectionLabel": "Intro",
      "startSec": 0,
      "endSec": 8.0,
      "visualConcept": "...",
      "searchQuery": "3-4 word Unsplash query",
      "transitionIn": "fade-black",
      "transitionDurationSec": 0.7,
      "kenBurns": "zoom-in",
      "motionIntensity": 0.6,
      "visualEffect": "cool-nocturne",
      "effectIntensity": 0.6,
      "vignetteStrength": 0.45,
      "beatReactive": false,
      "overlayDim": 0.36,
      "reason": "Brief reason tied to audio section energy"
    }
  ]
}`;

  const geminiResult = await generateGeminiJson<Record<string, unknown>>({
    systemInstruction:
      'You are an expert music-video director. Output strictly valid JSON matching the exact schema and effect allowlists. Never fabricate URLs.',
    prompt,
    temperature: 0.5,
    maxOutputTokens: 1600,
    timeoutMs: 15_000,
  });

  if (!geminiResult.ok || !geminiResult.data) {
    return fallback;
  }

  const raw = geminiResult.data;
  const resolvedStyle: EditingStyleId = VALID_EDITING_STYLE_SET.has(raw.editingStyle as EditingStyleId)
    ? (raw.editingStyle as EditingStyleId)
    : targetStyle;

  const rawQueries = Array.isArray(raw.searchQueries)
    ? raw.searchQueries
        .filter((q): q is string => typeof q === 'string' && q.trim().length >= 2)
        .map((q) => q.trim().slice(0, 60))
        .slice(0, 6)
    : fallback.searchQueries;
  const searchQueries = rawQueries.length > 0 ? rawQueries : fallback.searchQueries;

  const rawThemes = Array.isArray(raw.visualThemes)
    ? raw.visualThemes
        .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
        .map((t) => t.trim().slice(0, 50))
        .slice(0, 6)
    : fallback.visualThemes;

  const rawPalette = Array.isArray(raw.colorPalette) ? raw.colorPalette : [];
  const colorPalette: [string, string, string] = [
    normalizeHex(rawPalette[0], fallback.colorPalette[0]),
    normalizeHex(rawPalette[1], fallback.colorPalette[1]),
    normalizeHex(rawPalette[2], fallback.colorPalette[2]),
  ];

  const rawScenes = Array.isArray(raw.scenePlan) ? raw.scenePlan : [];
  const validatedScenes: PlannedSceneSuggestion[] = [];

  for (let i = 0; i < rawScenes.length && i < 12; i++) {
    const item = rawScenes[i] as Record<string, unknown>;
    const fbScene = fallback.scenePlan[i % fallback.scenePlan.length];
    const startSec =
      typeof item.startSec === 'number' && Number.isFinite(item.startSec)
        ? Math.max(0, Math.min(durationSec - 0.5, item.startSec))
        : fbScene.startSec;
    const endSec =
      typeof item.endSec === 'number' && Number.isFinite(item.endSec)
        ? Math.max(startSec + 0.5, Math.min(durationSec, item.endSec))
        : fbScene.endSec;

    const transitionIn: SceneTransitionType = VALID_TRANSITION_SET.has(item.transitionIn as SceneTransitionType)
      ? (item.transitionIn as SceneTransitionType)
      : fbScene.transitionIn;
    const kenBurns: KenBurnsMotion = VALID_MOTION_SET.has(item.kenBurns as KenBurnsMotion)
      ? (item.kenBurns as KenBurnsMotion)
      : fbScene.kenBurns;
    const visualEffect: VisualEffectId = VALID_TREATMENT_SET.has(item.visualEffect as VisualEffectId)
      ? (item.visualEffect as VisualEffectId)
      : fbScene.visualEffect;

    validatedScenes.push({
      sectionLabel:
        typeof item.sectionLabel === 'string' && item.sectionLabel.trim()
          ? item.sectionLabel.trim().slice(0, 40)
          : fbScene.sectionLabel,
      startSec: Math.round(startSec * 100) / 100,
      endSec: Math.round(endSec * 100) / 100,
      visualConcept:
        typeof item.visualConcept === 'string' && item.visualConcept.trim()
          ? item.visualConcept.trim().slice(0, 120)
          : fbScene.visualConcept,
      searchQuery:
        typeof item.searchQuery === 'string' && item.searchQuery.trim()
          ? item.searchQuery.trim().slice(0, 60)
          : searchQueries[i % searchQueries.length],
      transitionIn,
      transitionDurationSec: clampUnit(item.transitionDurationSec, fbScene.transitionDurationSec, 0.0, 1.2),
      kenBurns,
      motionIntensity: clampUnit(item.motionIntensity, fbScene.motionIntensity, 0.2, 1.0),
      visualEffect,
      effectIntensity: clampUnit(item.effectIntensity, fbScene.effectIntensity, 0.15, 1.0),
      vignetteStrength: clampUnit(item.vignetteStrength, fbScene.vignetteStrength, 0.1, 0.8),
      beatReactive: typeof item.beatReactive === 'boolean' ? item.beatReactive : fbScene.beatReactive,
      overlayDim: clampUnit(item.overlayDim, fbScene.overlayDim, 0.15, 0.65),
      reason:
        typeof item.reason === 'string' && item.reason.trim()
          ? item.reason.trim().slice(0, 140)
          : fbScene.reason,
    });
  }

  const finalScenes = enforceSceneEffectVariety(
    validatedScenes.length > 0 ? validatedScenes : fallback.scenePlan,
    resolvedStyle
  );

  return {
    projectTitle:
      typeof raw.projectTitle === 'string' && raw.projectTitle.trim()
        ? raw.projectTitle.trim().slice(0, 90)
        : fallback.projectTitle,
    videoDescription:
      typeof raw.videoDescription === 'string' && raw.videoDescription.trim()
        ? raw.videoDescription.trim().slice(0, 260)
        : fallback.videoDescription,
    detectedMood:
      typeof raw.detectedMood === 'string' && raw.detectedMood.trim()
        ? raw.detectedMood.trim().slice(0, 48)
        : fallback.detectedMood,
    editingStyle: resolvedStyle,
    energySummary:
      typeof raw.energySummary === 'string' && raw.energySummary.trim()
        ? raw.energySummary.trim().slice(0, 180)
        : fallback.energySummary,
    visualThemes: rawThemes.length > 0 ? rawThemes : fallback.visualThemes,
    searchQueries,
    recommendedCaptionStyle: VALID_PRESET_IDS.has(raw.recommendedCaptionStyle as CaptionPresetId)
      ? (raw.recommendedCaptionStyle as CaptionPresetId)
      : fallback.recommendedCaptionStyle,
    recommendedCaptionAnimation: VALID_ANIMATIONS.has(raw.recommendedCaptionAnimation as CaptionAnimation)
      ? (raw.recommendedCaptionAnimation as CaptionAnimation)
      : fallback.recommendedCaptionAnimation,
    recommendedTransition: VALID_TRANSITION_SET.has(raw.recommendedTransition as SceneTransitionType)
      ? (raw.recommendedTransition as SceneTransitionType)
      : fallback.recommendedTransition,
    colorPalette,
    scenePlan: finalScenes,
    provider: 'gemini',
    modelUsed: geminiResult.modelUsed || getConfiguredGeminiModel(),
  };
}
