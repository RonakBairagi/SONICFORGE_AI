import { computeWaveformBars } from '@/lib/mastering/mastering-engine';
import type { AudioAnalysisSummary, AudioSectionSummary } from './types';

/**
 * Decodes an uploaded audio File/Blob cleanly with native Web Audio API
 * without modifying the original uploaded file bytes.
 */
export async function decodeAudioFileToBuffer(file: Blob): Promise<AudioBuffer> {
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
  if (!AudioCtx) {
    throw new Error('Web Audio API AudioContext is not supported in this browser.');
  }
  const ctx = new AudioCtx();
  try {
    const arrayBuffer = await file.arrayBuffer();
    return await ctx.decodeAudioData(arrayBuffer.slice(0));
  } finally {
    await ctx.close().catch(() => undefined);
  }
}

/**
 * Downsamples an AudioBuffer to mono 16 kHz Float32Array required by Whisper ONNX models.
 */
export async function resampleAudioBufferTo16kMono(buffer: AudioBuffer): Promise<Float32Array> {
  const targetRate = 16000;
  const targetLength = Math.max(1, Math.ceil(buffer.duration * targetRate));

  if (typeof OfflineAudioContext !== 'undefined') {
    try {
      const offline = new OfflineAudioContext(1, targetLength, targetRate);
      const source = offline.createBufferSource();

      // Mix all input channels down to mono evenly before resampling
      const monoBuf = offline.createBuffer(1, buffer.length, buffer.sampleRate);
      const monoOut = monoBuf.getChannelData(0);
      const numChannels = Math.max(1, buffer.numberOfChannels);
      for (let ch = 0; ch < numChannels; ch++) {
        const chData = buffer.getChannelData(ch);
        for (let i = 0; i < buffer.length; i++) {
          monoOut[i] += chData[i] / numChannels;
        }
      }

      source.buffer = monoBuf;
      source.connect(offline.destination);
      source.start(0);
      const rendered = await offline.startRendering();
      return new Float32Array(rendered.getChannelData(0));
    } catch {
      // Fall back to deterministic linear interpolation below
    }
  }

  const ratio = buffer.sampleRate / targetRate;
  const out = new Float32Array(targetLength);
  const ch0 = buffer.getChannelData(0);
  const ch1 = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : null;

  for (let i = 0; i < targetLength; i++) {
    const pos = i * ratio;
    const idx = Math.min(ch0.length - 1, Math.floor(pos));
    const nextIdx = Math.min(ch0.length - 1, idx + 1);
    const frac = pos - idx;
    const s0 = ch1 ? (ch0[idx] + ch1[idx]) * 0.5 : ch0[idx];
    const s1 = ch1 ? (ch0[nextIdx] + ch1[nextIdx]) * 0.5 : ch0[nextIdx];
    out[i] = s0 + (s1 - s0) * frac;
  }
  return out;
}

function estimateTempoBpm(envelope: number[], frameRateHz: number): number {
  if (envelope.length < 16) return 100;
  // Compute positive onset flux envelope
  const flux = new Float32Array(envelope.length);
  for (let i = 1; i < envelope.length; i++) {
    flux[i] = Math.max(0, envelope[i] - envelope[i - 1]);
  }

  let bestBpm = 100;
  let bestScore = -1;
  for (let bpm = 65; bpm <= 170; bpm += 1) {
    const periodFrames = (60 / bpm) * frameRateHz;
    let score = 0;
    const lag = Math.round(periodFrames);
    if (lag <= 0 || lag >= flux.length) continue;
    for (let i = 0; i < flux.length - lag; i++) {
      score += flux[i] * flux[i + lag];
    }
    if (score > bestScore) {
      bestScore = score;
      bestBpm = bpm;
    }
  }
  return bestBpm;
}

function detectAudioSections(
  energyCurve: number[],
  durationSec: number
): AudioSectionSummary[] {
  const safeDur = Math.max(1, durationSec);
  const targetSections = safeDur < 20 ? 2 : safeDur < 45 ? 3 : safeDur < 110 ? 4 : 6;
  const binDur = safeDur / Math.max(1, energyCurve.length);
  const binsPerSection = Math.max(1, Math.floor(energyCurve.length / targetSections));

  const sections: AudioSectionSummary[] = [];
  for (let s = 0; s < targetSections; s++) {
    const startIdx = s * binsPerSection;
    const endIdx = s === targetSections - 1 ? energyCurve.length : Math.min(energyCurve.length, (s + 1) * binsPerSection);
    const slice = energyCurve.slice(startIdx, endIdx);
    const meanEnergy = slice.length > 0 ? slice.reduce((a, b) => a + b, 0) / slice.length : 0.4;

    const startSec = Math.round(startIdx * binDur * 100) / 100;
    const endSec = s === targetSections - 1
      ? Math.round(safeDur * 100) / 100
      : Math.round(endIdx * binDur * 100) / 100;

    const energyLevel: 'low' | 'medium' | 'high' =
      meanEnergy >= 0.62 ? 'high' : meanEnergy >= 0.34 ? 'medium' : 'low';

    let label = `Section ${s + 1}`;
    if (s === 0) label = 'Intro / Opening';
    else if (s === targetSections - 1 && targetSections >= 3) label = 'Outro / Resolve';
    else if (energyLevel === 'high') label = `Peak / Chorus ${s}`;
    else if (energyLevel === 'low') label = `Soft Verse / Bridge`;
    else label = `Groove Part ${s}`;

    if (endSec > startSec) {
      sections.push({
        id: `aud_sec_${s + 1}`,
        label,
        startSec,
        endSec,
        energyLevel,
        meanEnergy: Math.round(meanEnergy * 1000) / 1000,
      });
    }
  }

  return sections;
}

/**
 * Extracts real audio engineering metrics and section energy curves from AudioBuffer.
 */
export function analyzeAudioBufferForVideo(buffer: AudioBuffer): AudioAnalysisSummary {
  const sampleRate = buffer.sampleRate || 44100;
  const channels = buffer.numberOfChannels || 1;
  const durationSec = Math.max(0.1, buffer.duration || buffer.length / sampleRate);

  const ch0 = buffer.getChannelData(0);
  const ch1 = channels > 1 ? buffer.getChannelData(1) : null;

  let peakLinear = 0;
  let sumSq = 0;
  const step = Math.max(1, Math.floor(ch0.length / 240_000));
  let sampled = 0;
  let quietCount = 0;

  for (let i = 0; i < ch0.length; i += step) {
    const val = ch1 ? (ch0[i] + ch1[i]) * 0.5 : ch0[i];
    const abs = Math.abs(val);
    if (abs > peakLinear) peakLinear = abs;
    if (abs < 0.015) quietCount += 1;
    sumSq += val * val;
    sampled += 1;
  }

  const rmsLinear = sampled > 0 ? Math.sqrt(sumSq / sampled) : 0;
  const rmsDb = rmsLinear > 1e-6 ? 20 * Math.log10(rmsLinear) : -90;
  const peakDb = peakLinear > 1e-6 ? 20 * Math.log10(peakLinear) : -90;
  const dynamicRangeDb = Math.max(0, peakDb - rmsDb);
  const silenceRatio = sampled > 0 ? quietCount / sampled : 0;

  // 10 Hz energy envelope for BPM + dynamic modulation checks
  const envRateHz = 10;
  const totalEnvBins = Math.max(8, Math.min(2400, Math.round(durationSec * envRateHz)));
  const samplesPerEnv = Math.max(1, Math.floor(ch0.length / totalEnvBins));
  const rawEnvelope: number[] = [];
  let maxEnv = 1e-6;

  for (let b = 0; b < totalEnvBins; b++) {
    const start = b * samplesPerEnv;
    const end = Math.min(ch0.length, start + samplesPerEnv);
    let binSq = 0;
    const binStep = Math.max(1, Math.floor((end - start) / 64));
    let count = 0;
    for (let i = start; i < end; i += binStep) {
      const val = ch1 ? (ch0[i] + ch1[i]) * 0.5 : ch0[i];
      binSq += val * val;
      count += 1;
    }
    const rms = count > 0 ? Math.sqrt(binSq / count) : 0;
    if (rms > maxEnv) maxEnv = rms;
    rawEnvelope.push(rms);
  }

  const normEnv = rawEnvelope.map((v) => Math.min(1, v / maxEnv));
  const estimatedBpm = estimateTempoBpm(normEnv, envRateHz);

  // Downsample normalized envelope into 32 curve bins
  const curveBins = 32;
  const energyCurve: number[] = [];
  for (let c = 0; c < curveBins; c++) {
    const sIdx = Math.floor((c / curveBins) * normEnv.length);
    const eIdx = Math.max(sIdx + 1, Math.floor(((c + 1) / curveBins) * normEnv.length));
    const slice = normEnv.slice(sIdx, eIdx);
    const avg = slice.reduce((a, b) => a + b, 0) / Math.max(1, slice.length);
    energyCurve.push(Math.round(avg * 1000) / 1000);
  }

  const sections = detectAudioSections(energyCurve, durationSec);
  const waveformPeaks = computeWaveformBars(buffer, 96);

  return {
    durationSec: Math.round(durationSec * 100) / 100,
    sampleRate,
    channels,
    rmsDb: Math.round(rmsDb * 10) / 10,
    peakDb: Math.round(peakDb * 10) / 10,
    dynamicRangeDb: Math.round(dynamicRangeDb * 10) / 10,
    estimatedBpm,
    energyCurve,
    sections,
    hasLikelyVocals: silenceRatio < 0.92 && rmsDb > -48,
    silenceRatio: Math.round(silenceRatio * 1000) / 1000,
    waveformPeaks,
  };
}
