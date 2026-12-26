import { generateGeminiJson, getConfiguredGeminiModel, getGeminiApiKey } from '@/lib/gemini';
import { CAPTION_STYLE_PRESETS } from './caption-styles';
import type {
  AudioAnalysisSummary,
  CaptionAnimation,
  CaptionPresetId,
  GeminiVideoPlan,
  KenBurnsMotion,
  LyricSegment,
  PlannedSceneSuggestion,
  SceneTransitionType,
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
const VALID_TRANSITIONS = new Set<SceneTransitionType>([
  'crossfade',
  'fade-black',
  'slide-left',
  'zoom-dissolve',
  'cut',
]);
const VALID_KEN_BURNS = new Set<KenBurnsMotion>([
  'zoom-in',
  'zoom-out',
  'pan-left',
  'pan-right',
  'static',
]);

export interface GeneratePlanInput {
  fileName?: string;
  creativeDirection?: string;
  preferredMood?: string;
  analysis: AudioAnalysisSummary;
  segments: LyricSegment[];
}

function normalizeHex(input: unknown, fallback: string): string {
  if (typeof input === 'string' && /^#[0-9a-fA-F]{6}$/.test(input.trim())) {
    return input.trim();
  }
  return fallback;
}

function buildHeuristicFallbackPlan(input: GeneratePlanInput): GeminiVideoPlan {
  const { analysis, segments, creativeDirection, preferredMood, fileName } = input;
  const durationSec = Math.max(2, analysis.durationSec || 30);
  const transcriptSample = segments
    .filter((s) => !s.isInstrumental)
    .slice(0, 6)
    .map((s) => s.text)
    .join(' ');

  const combinedHints = `${creativeDirection || ''} ${preferredMood || ''} ${transcriptSample}`.toLowerCase();
  const highEnergy = analysis.estimatedBpm >= 115 || analysis.rmsDb > -15;
  const calmAcoustic = !highEnergy && analysis.rmsDb <= -18;

  let detectedMood = preferredMood?.trim() || (highEnergy ? 'Energetic & Driven' : calmAcoustic ? 'Calm & Reflective' : 'Atmospheric & Melodic');
  let recommendedCaptionStyle: CaptionPresetId = highEnergy
    ? 'bold-performance'
    : calmAcoustic
    ? 'soft-romantic'
    : 'modern-clean';
  let recommendedCaptionAnimation: CaptionAnimation = highEnergy ? 'zoom-pop' : 'karaoke-highlight';
  let recommendedTransition: SceneTransitionType = highEnergy ? 'zoom-dissolve' : 'crossfade';
  let palette: [string, string, string] = ['#1e1b4b', '#4c1d95', '#0f172a'];
  let defaultQueries = ['cinematic night city lights', 'moody studio microphone bokeh', 'dramatic golden hour horizon', 'abstract neon concert stage'];

  if (/(rain|monsoon|peace|calm|study|sleep|acoustic|lonely|comfort|soft)/.test(combinedHints)) {
    detectedMood = 'Calm & Poetic';
    recommendedCaptionStyle = 'soft-romantic';
    recommendedCaptionAnimation = 'fade';
    recommendedTransition = 'crossfade';
    palette = ['#0f172a', '#1e3a5f', '#312e81'];
    defaultQueries = ['rainy window night bokeh', 'misty forest morning light', 'warm acoustic guitar candle', 'calm ocean twilight'];
  } else if (/(love|romantic|heart|memory|nostalgia)/.test(combinedHints)) {
    detectedMood = 'Warm & Romantic';
    recommendedCaptionStyle = 'elegant-serif';
    recommendedCaptionAnimation = 'glow';
    palette = ['#31102f', '#5b1e48', '#1f1635'];
    defaultQueries = ['golden sunset silhouette couple', 'warm fairy lights bokeh', 'soft twilight sky clouds', 'vintage film street lamp'];
  }

  const sections =
    analysis.sections && analysis.sections.length > 0
      ? analysis.sections
      : [
          { id: 's1', label: 'Opening', startSec: 0, endSec: durationSec * 0.3, energyLevel: 'low' as const, meanEnergy: 0.3 },
          { id: 's2', label: 'Core Motif', startSec: durationSec * 0.3, endSec: durationSec * 0.75, energyLevel: 'high' as const, meanEnergy: 0.7 },
          { id: 's3', label: 'Outro', startSec: durationSec * 0.75, endSec: durationSec, energyLevel: 'low' as const, meanEnergy: 0.3 },
        ];

  const motions: KenBurnsMotion[] = ['zoom-in', 'pan-right', 'zoom-out', 'pan-left'];
  const scenePlan: PlannedSceneSuggestion[] = sections.map((sec, idx) => ({
    sectionLabel: sec.label,
    startSec: Math.round(sec.startSec * 100) / 100,
    endSec: Math.round(sec.endSec * 100) / 100,
    visualConcept: `${sec.label} matching ${sec.energyLevel} audio energy (~${Math.round(analysis.estimatedBpm)} BPM)`,
    searchQuery: defaultQueries[idx % defaultQueries.length],
    kenBurns: motions[idx % motions.length],
    overlayDim: sec.energyLevel === 'high' ? 0.3 : 0.42,
  }));

  const cleanTitle = (fileName || 'Original Recording').replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();

  return {
    projectTitle: cleanTitle || 'SonicForge Original Music Video',
    videoDescription: `Visual music video plan tailored to ${durationSec.toFixed(1)}s recording at ~${Math.round(analysis.estimatedBpm)} BPM (${detectedMood}).`,
    detectedMood,
    energySummary: `Peak ${analysis.peakDb.toFixed(1)} dBFS, RMS ${analysis.rmsDb.toFixed(1)} dBFS, estimated tempo ${Math.round(analysis.estimatedBpm)} BPM.`,
    visualThemes: defaultQueries,
    searchQueries: defaultQueries,
    recommendedCaptionStyle,
    recommendedCaptionAnimation,
    recommendedTransition,
    colorPalette: palette,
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
  const transcriptLines = input.segments
    .slice(0, 28)
    .map((s) => `[${s.startSec.toFixed(1)}s-${s.endSec.toFixed(1)}s] ${s.text}`)
    .join('\n');

  const sectionSummary = input.analysis.sections
    .map((s) => `${s.label}: ${s.startSec.toFixed(1)}s-${s.endSec.toFixed(1)}s (energy=${s.energyLevel})`)
    .join('; ');

  const prompt = `Create a structured music video editing plan grounded ONLY in these measured audio features and transcribed lyrics.

MEASURED AUDIO FEATURES (from Web Audio signal analysis — do not invent audio details beyond these):
- Filename: ${input.fileName || 'recording'}
- Total duration: ${durationSec.toFixed(2)} seconds
- Estimated tempo: ${Math.round(input.analysis.estimatedBpm)} BPM
- RMS level: ${input.analysis.rmsDb.toFixed(1)} dBFS, Peak: ${input.analysis.peakDb.toFixed(1)} dBFS
- Likely vocals detected: ${input.analysis.hasLikelyVocals ? 'yes' : 'instrumental/low vocal presence'}
- Detected energy sections: ${sectionSummary || 'single continuous flow'}

TRANSCRIPT LINES WITH TIMESTAMPS:
${transcriptLines || '(Instrumental / no transcript lines provided)'}

CREATOR NOTES:
- Preferred mood: ${input.preferredMood || 'auto from lyrics & energy'}
- Creative direction: ${input.creativeDirection || 'clean visual storytelling'}

Return JSON with this exact schema:
{
  "projectTitle": "short video title",
  "videoDescription": "1-2 sentence video description for creators",
  "detectedMood": "2-4 word mood label",
  "energySummary": "brief honest description of pace & mood",
  "visualThemes": ["theme 1", "theme 2", "theme 3", "theme 4"],
  "searchQueries": ["3-4 word Unsplash photo query 1", "query 2", "query 3", "query 4"],
  "recommendedCaptionStyle": "one of: minimal-cinematic | elegant-serif | modern-clean | soft-romantic | bold-performance | atmospheric-lyric",
  "recommendedCaptionAnimation": "one of: fade | slide-up | karaoke-highlight | typewriter | zoom-pop | glow",
  "recommendedTransition": "one of: crossfade | fade-black | slide-left | zoom-dissolve | cut",
  "colorPalette": ["#hex1", "#hex2", "#hex3"],
  "scenePlan": [
    {
      "sectionLabel": "Intro",
      "startSec": 0,
      "endSec": 8.5,
      "visualConcept": "concise visual description",
      "searchQuery": "3-4 word Unsplash keyword query",
      "kenBurns": "one of: zoom-in | zoom-out | pan-left | pan-right | static",
      "overlayDim": 0.35
    }
  ]
}
Ensure scenePlan spans 0 to ${durationSec.toFixed(2)} without out-of-bounds times. Never include image URLs or claims about listening to raw audio beyond the measured metrics above.`;

  const geminiResult = await generateGeminiJson<Record<string, unknown>>({
    systemInstruction:
      'You are a grounded music-video editor assistant. Output strictly valid JSON matching the requested schema. Do not invent image URLs.',
    prompt,
    temperature: 0.45,
    maxOutputTokens: 1200,
    timeoutMs: 14_000,
  });

  if (!geminiResult.ok || !geminiResult.data) {
    return fallback;
  }

  const raw = geminiResult.data;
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
    const startSec = typeof item.startSec === 'number' && Number.isFinite(item.startSec)
      ? Math.max(0, Math.min(durationSec - 0.5, item.startSec))
      : 0;
    const endSec = typeof item.endSec === 'number' && Number.isFinite(item.endSec)
      ? Math.max(startSec + 0.5, Math.min(durationSec, item.endSec))
      : durationSec;
    const kenBurns = VALID_KEN_BURNS.has(item.kenBurns as KenBurnsMotion)
      ? (item.kenBurns as KenBurnsMotion)
      : 'zoom-in';
    const overlayDim = typeof item.overlayDim === 'number' && Number.isFinite(item.overlayDim)
      ? Math.max(0.15, Math.min(0.65, item.overlayDim))
      : 0.35;

    validatedScenes.push({
      sectionLabel: typeof item.sectionLabel === 'string' && item.sectionLabel.trim()
        ? item.sectionLabel.trim().slice(0, 40)
        : `Scene ${i + 1}`,
      startSec: Math.round(startSec * 100) / 100,
      endSec: Math.round(endSec * 100) / 100,
      visualConcept: typeof item.visualConcept === 'string' && item.visualConcept.trim()
        ? item.visualConcept.trim().slice(0, 120)
        : 'Cinematic mood frame',
      searchQuery: typeof item.searchQuery === 'string' && item.searchQuery.trim()
        ? item.searchQuery.trim().slice(0, 60)
        : searchQueries[i % searchQueries.length],
      kenBurns,
      overlayDim,
    });
  }

  return {
    projectTitle: typeof raw.projectTitle === 'string' && raw.projectTitle.trim()
      ? raw.projectTitle.trim().slice(0, 90)
      : fallback.projectTitle,
    videoDescription: typeof raw.videoDescription === 'string' && raw.videoDescription.trim()
      ? raw.videoDescription.trim().slice(0, 260)
      : fallback.videoDescription,
    detectedMood: typeof raw.detectedMood === 'string' && raw.detectedMood.trim()
      ? raw.detectedMood.trim().slice(0, 48)
      : fallback.detectedMood,
    energySummary: typeof raw.energySummary === 'string' && raw.energySummary.trim()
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
    recommendedTransition: VALID_TRANSITIONS.has(raw.recommendedTransition as SceneTransitionType)
      ? (raw.recommendedTransition as SceneTransitionType)
      : fallback.recommendedTransition,
    colorPalette,
    scenePlan: validatedScenes.length > 0 ? validatedScenes : fallback.scenePlan,
    provider: 'gemini',
    modelUsed: geminiResult.modelUsed || getConfiguredGeminiModel(),
  };
}
