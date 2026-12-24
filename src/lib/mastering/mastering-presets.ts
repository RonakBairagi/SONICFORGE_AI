export interface EqSettings {
  enabled: boolean;
  lowDb: number;     // 80 Hz shelf
  lowMidDb: number;  // 250 Hz bell
  midDb: number;     // 1200 Hz bell
  highMidDb: number; // 3800 Hz bell
  highDb: number;    // 10000 Hz shelf
}

export interface CompressorSettings {
  enabled: boolean;
  thresholdDb: number; // -40 .. 0
  ratio: number;       // 1 .. 12
  attackMs: number;    // 1 .. 100
  releaseMs: number;   // 30 .. 600
  makeupGainDb: number; // 0 .. 12
}

export interface StereoSettings {
  enabled: boolean;
  balance: number; // -0.8 .. +0.8
  width: number;   // 0.5 .. 1.45 (conservative M/S multiplier)
}

export interface ReverbSettings {
  enabled: boolean;
  mix: number;      // 0 .. 0.40
  decaySec: number; // 0.4 .. 2.8
}

export interface DelaySettings {
  enabled: boolean;
  timeMs: number;   // 40 .. 450
  feedback: number; // 0 .. 0.40
  mix: number;      // 0 .. 0.35
}

export interface LoudnessSettings {
  outputGainDb: number; // -18 .. +12
  normalizePeak: boolean;
  targetPeakDbfs: number; // -1.0 or -0.3
  limiterEnabled: boolean;
}

export interface TrimAndFadeSettings {
  trimStartSec: number;
  trimEndSec: number;
  fadeInSec: number;
  fadeOutSec: number;
}

export interface NoiseCleanupSettings {
  enabled: boolean;
  highPassHz: number;      // 20 .. 140 Hz (removes low-end rumble/hum)
  gateThresholdDb: number; // -70 .. -25 dB (soft downward expander/gate)
}

export interface MasteringSettings {
  noiseCleanup: NoiseCleanupSettings;
  eq: EqSettings;
  compressor: CompressorSettings;
  stereo: StereoSettings;
  reverb: ReverbSettings;
  delay: DelaySettings;
  loudness: LoudnessSettings;
  trim: TrimAndFadeSettings;
}

export interface MasteringPreset {
  id: string;
  name: string;
  summary: string;
  settings: Omit<MasteringSettings, 'trim'>;
}

export const DEFAULT_MASTERING_SETTINGS: MasteringSettings = {
  noiseCleanup: {
    enabled: false,
    highPassHz: 60,
    gateThresholdDb: -56,
  },
  eq: {
    enabled: true,
    lowDb: 0,
    lowMidDb: 0,
    midDb: 0,
    highMidDb: 0,
    highDb: 0,
  },
  compressor: {
    enabled: true,
    thresholdDb: -16,
    ratio: 2.2,
    attackMs: 12,
    releaseMs: 180,
    makeupGainDb: 1.5,
  },
  stereo: {
    enabled: true,
    balance: 0,
    width: 1.0,
  },
  reverb: {
    enabled: false,
    mix: 0.1,
    decaySec: 1.2,
  },
  delay: {
    enabled: false,
    timeMs: 180,
    feedback: 0.2,
    mix: 0.1,
  },
  loudness: {
    outputGainDb: 0,
    normalizePeak: true,
    targetPeakDbfs: -1.0,
    limiterEnabled: true,
  },
  trim: {
    trimStartSec: 0,
    trimEndSec: 0,
    fadeInSec: 0,
    fadeOutSec: 0,
  },
};

export const MASTERING_PRESETS: MasteringPreset[] = [
  {
    id: 'flat',
    name: 'Flat / Neutral',
    summary: 'Starting point with neutral EQ and gentle safety limiting only.',
    settings: {
      noiseCleanup: { enabled: false, highPassHz: 60, gateThresholdDb: -56 },
      eq: { enabled: false, lowDb: 0, lowMidDb: 0, midDb: 0, highMidDb: 0, highDb: 0 },
      compressor: { enabled: false, thresholdDb: -14, ratio: 1.5, attackMs: 15, releaseMs: 200, makeupGainDb: 0 },
      stereo: { enabled: false, balance: 0, width: 1.0 },
      reverb: { enabled: false, mix: 0.08, decaySec: 1.1 },
      delay: { enabled: false, timeMs: 180, feedback: 0.18, mix: 0.08 },
      loudness: { outputGainDb: 0, normalizePeak: false, targetPeakDbfs: -1.0, limiterEnabled: true },
    },
  },
  {
    id: 'balanced',
    name: 'Balanced',
    summary: 'Suggested starting point: mild sub warmth, gentle glue compression, and peak safety.',
    settings: {
      noiseCleanup: { enabled: false, highPassHz: 35, gateThresholdDb: -60 },
      eq: { enabled: true, lowDb: 1.5, lowMidDb: -1.0, midDb: 0.5, highMidDb: 1.5, highDb: 1.5 },
      compressor: { enabled: true, thresholdDb: -16, ratio: 2.4, attackMs: 12, releaseMs: 180, makeupGainDb: 2.0 },
      stereo: { enabled: true, balance: 0, width: 1.1 },
      reverb: { enabled: false, mix: 0.08, decaySec: 1.1 },
      delay: { enabled: false, timeMs: 180, feedback: 0.18, mix: 0.08 },
      loudness: { outputGainDb: 0.5, normalizePeak: true, targetPeakDbfs: -1.0, limiterEnabled: true },
    },
  },
  {
    id: 'vocal-clarity',
    name: 'Vocal Clarity',
    summary: 'Suggested starting point: attenuates 250 Hz mud and lifts upper-mid articulation.',
    settings: {
      noiseCleanup: { enabled: true, highPassHz: 75, gateThresholdDb: -54 },
      eq: { enabled: true, lowDb: -1.0, lowMidDb: -2.5, midDb: 1.5, highMidDb: 3.5, highDb: 2.0 },
      compressor: { enabled: true, thresholdDb: -18, ratio: 3.0, attackMs: 8, releaseMs: 140, makeupGainDb: 2.5 },
      stereo: { enabled: true, balance: 0, width: 1.0 },
      reverb: { enabled: true, mix: 0.09, decaySec: 1.0 },
      delay: { enabled: false, timeMs: 160, feedback: 0.15, mix: 0.07 },
      loudness: { outputGainDb: 0.5, normalizePeak: true, targetPeakDbfs: -1.0, limiterEnabled: true },
    },
  },
  {
    id: 'warm',
    name: 'Warm',
    summary: 'Suggested starting point: fuller low end with softened upper-high brightness.',
    settings: {
      noiseCleanup: { enabled: false, highPassHz: 30, gateThresholdDb: -60 },
      eq: { enabled: true, lowDb: 3.0, lowMidDb: 1.5, midDb: 0.5, highMidDb: -1.5, highDb: -2.0 },
      compressor: { enabled: true, thresholdDb: -15, ratio: 2.2, attackMs: 18, releaseMs: 240, makeupGainDb: 2.0 },
      stereo: { enabled: true, balance: 0, width: 1.05 },
      reverb: { enabled: false, mix: 0.1, decaySec: 1.3 },
      delay: { enabled: false, timeMs: 210, feedback: 0.2, mix: 0.08 },
      loudness: { outputGainDb: 0.5, normalizePeak: true, targetPeakDbfs: -1.0, limiterEnabled: true },
    },
  },
  {
    id: 'bright',
    name: 'Bright',
    summary: 'Suggested starting point: opens high-frequency sheen and acoustic shimmer.',
    settings: {
      noiseCleanup: { enabled: false, highPassHz: 40, gateThresholdDb: -58 },
      eq: { enabled: true, lowDb: -0.5, lowMidDb: -1.5, midDb: 1.0, highMidDb: 2.5, highDb: 4.0 },
      compressor: { enabled: true, thresholdDb: -16, ratio: 2.5, attackMs: 10, releaseMs: 170, makeupGainDb: 2.0 },
      stereo: { enabled: true, balance: 0, width: 1.18 },
      reverb: { enabled: false, mix: 0.1, decaySec: 1.2 },
      delay: { enabled: false, timeMs: 170, feedback: 0.18, mix: 0.08 },
      loudness: { outputGainDb: 0.5, normalizePeak: true, targetPeakDbfs: -1.0, limiterEnabled: true },
    },
  },
  {
    id: 'podcast',
    name: 'Podcast',
    summary: 'Suggested starting point: tighter spoken-word dynamics and centered clarity.',
    settings: {
      noiseCleanup: { enabled: true, highPassHz: 85, gateThresholdDb: -48 },
      eq: { enabled: true, lowDb: -3.0, lowMidDb: -2.0, midDb: 2.0, highMidDb: 3.0, highDb: 1.0 },
      compressor: { enabled: true, thresholdDb: -20, ratio: 4.0, attackMs: 5, releaseMs: 120, makeupGainDb: 4.0 },
      stereo: { enabled: true, balance: 0, width: 0.85 },
      reverb: { enabled: false, mix: 0.05, decaySec: 0.7 },
      delay: { enabled: false, timeMs: 120, feedback: 0.1, mix: 0.05 },
      loudness: { outputGainDb: 1.0, normalizePeak: true, targetPeakDbfs: -1.0, limiterEnabled: true },
    },
  },
];

function clampNum(v: number, min: number, max: number): number {
  if (!Number.isFinite(v)) return min;
  return Math.max(min, Math.min(max, v));
}

export function clampMasteringSettings(
  input: MasteringSettings,
  sourceDurationSec = 0
): MasteringSettings {
  const maxDur = Math.max(0, sourceDurationSec);
  const start = maxDur > 0 ? clampNum(input.trim.trimStartSec, 0, Math.max(0, maxDur - 0.1)) : 0;
  const rawEnd = input.trim.trimEndSec > start ? input.trim.trimEndSec : maxDur;
  const end = maxDur > 0 ? clampNum(rawEnd, Math.min(maxDur, start + 0.1), maxDur) : 0;
  const trimmedLen = Math.max(0, end - start);
  const fadeIn = clampNum(input.trim.fadeInSec, 0, Math.min(10, trimmedLen * 0.45));
  const fadeOut = clampNum(input.trim.fadeOutSec, 0, Math.min(10, Math.max(0, trimmedLen - fadeIn)));

  return {
    noiseCleanup: {
      enabled: Boolean(input.noiseCleanup?.enabled),
      highPassHz: clampNum(input.noiseCleanup?.highPassHz ?? 60, 20, 140),
      gateThresholdDb: clampNum(input.noiseCleanup?.gateThresholdDb ?? -56, -70, -25),
    },
    eq: {
      enabled: Boolean(input.eq.enabled),
      lowDb: clampNum(input.eq.lowDb, -12, 12),
      lowMidDb: clampNum(input.eq.lowMidDb, -12, 12),
      midDb: clampNum(input.eq.midDb, -12, 12),
      highMidDb: clampNum(input.eq.highMidDb, -12, 12),
      highDb: clampNum(input.eq.highDb, -12, 12),
    },
    compressor: {
      enabled: Boolean(input.compressor.enabled),
      thresholdDb: clampNum(input.compressor.thresholdDb, -40, 0),
      ratio: clampNum(input.compressor.ratio, 1, 12),
      attackMs: clampNum(input.compressor.attackMs, 1, 100),
      releaseMs: clampNum(input.compressor.releaseMs, 30, 600),
      makeupGainDb: clampNum(input.compressor.makeupGainDb, 0, 12),
    },
    stereo: {
      enabled: Boolean(input.stereo.enabled),
      balance: clampNum(input.stereo.balance, -0.8, 0.8),
      width: clampNum(input.stereo.width, 0.5, 1.45),
    },
    reverb: {
      enabled: Boolean(input.reverb.enabled),
      mix: clampNum(input.reverb.mix, 0, 0.4),
      decaySec: clampNum(input.reverb.decaySec, 0.4, 2.8),
    },
    delay: {
      enabled: Boolean(input.delay.enabled),
      timeMs: clampNum(input.delay.timeMs, 40, 450),
      feedback: clampNum(input.delay.feedback, 0, 0.4),
      mix: clampNum(input.delay.mix, 0, 0.35),
    },
    loudness: {
      outputGainDb: clampNum(input.loudness.outputGainDb, -18, 12),
      normalizePeak: Boolean(input.loudness.normalizePeak),
      targetPeakDbfs: clampNum(input.loudness.targetPeakDbfs, -6.0, -0.2),
      limiterEnabled: Boolean(input.loudness.limiterEnabled),
    },
    trim: {
      trimStartSec: start,
      trimEndSec: end,
      fadeInSec: fadeIn,
      fadeOutSec: fadeOut,
    },
  };
}
