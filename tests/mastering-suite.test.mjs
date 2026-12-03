import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { importProjectTs } from './_load-ts.mjs';

const {
  MASTERING_PRESETS,
  DEFAULT_MASTERING_SETTINGS,
  clampMasteringSettings,
} = importProjectTs('src/lib/mastering/mastering-presets.ts');

const {
  analyzeFloatChannelsMetrics,
  applyPostRenderSafetiesToChannels,
  dbToLinear,
  linearToDb,
} = importProjectTs('src/lib/mastering/mastering-engine.ts');
const { audioBufferToWav } = importProjectTs('src/lib/wav-encoder.ts');

describe('Sonic Mastering Suite — Presets, Bounds, Fades, Normalization & Clipping Safety', () => {
  it('includes required starting presets and clamps dangerous EQ/compressor/width values safely', () => {
    const names = MASTERING_PRESETS.map((p) => p.name);
    for (const required of ['Balanced', 'Vocal Clarity', 'Warm', 'Bright', 'Podcast']) {
      assert.ok(names.includes(required), `Missing preset: ${required}`);
    }

    const unsafe = {
      ...DEFAULT_MASTERING_SETTINGS,
      eq: { enabled: true, lowDb: 48, lowMidDb: -30, midDb: 0, highMidDb: 25, highDb: -100 },
      compressor: { enabled: true, thresholdDb: -90, ratio: 99, attackMs: 0, releaseMs: 5000, makeupGainDb: 60 },
      stereo: { enabled: true, balance: -5, width: 3.5 },
      delay: { enabled: true, timeMs: 10, feedback: 1.5, mix: 0.9 },
      reverb: { enabled: true, mix: 1.0, decaySec: 20 },
      trim: { trimStartSec: 1.0, trimEndSec: 10.0, fadeInSec: 9.0, fadeOutSec: 9.0 },
    };

    const clamped = clampMasteringSettings(unsafe, 8.0);
    assert.equal(clamped.eq.lowDb, 12);
    assert.equal(clamped.eq.lowMidDb, -12);
    assert.equal(clamped.compressor.ratio, 12);
    assert.equal(clamped.compressor.makeupGainDb, 12);
    assert.equal(clamped.stereo.balance, -0.8);
    assert.equal(clamped.stereo.width, 1.45);
    assert.equal(clamped.delay.feedback, 0.4);
    assert.equal(clamped.reverb.mix, 0.4);
    assert.equal(clamped.trim.trimEndSec, 8.0);
    assert.ok(clamped.trim.fadeInSec + clamped.trim.fadeOutSec <= 7.0 + 1e-6);
  });

  it('computes accurate Peak dBFS and RMS dBFS metrics without false LUFS claims', () => {
    const sampleRate = 48000;
    const frames = sampleRate;
    const sine = new Float32Array(frames);
    for (let i = 0; i < frames; i++) {
      sine[i] = 0.5 * Math.sin((2 * Math.PI * 1000 * i) / sampleRate);
    }

    const metrics = analyzeFloatChannelsMetrics([sine], sampleRate);
    assert.ok(Math.abs(metrics.peakLinear - 0.5) < 0.005);
    assert.ok(Math.abs(metrics.peakDbfs - linearToDb(0.5)) < 0.1);
    assert.ok(Math.abs(metrics.rmsDbfs - linearToDb(0.5 / Math.SQRT2)) < 0.1);
    assert.equal(metrics.channels, 1);
    assert.equal(metrics.durationSec, 1);
  });

  it('applies fade-in/out ramps, peak normalization to -1.0 dBFS, clipping limiter, and preserves stereo non-silence', () => {
    const sampleRate = 1000;
    const length = 1000; // 1.0 second
    const left = new Float32Array(length);
    const right = new Float32Array(length);

    // Hot signal with intentional overshoots > 1.2
    for (let i = 0; i < length; i++) {
      const val = i === 500 ? 1.8 : 0.4 * Math.sin((2 * Math.PI * 50 * i) / sampleRate);
      left[i] = val;
      right[i] = val * 0.9;
    }

    const res = applyPostRenderSafetiesToChannels([left, right], sampleRate, {
      normalizePeak: true,
      targetPeakDbfs: -1.0,
      limiterEnabled: true,
      fadeInSec: 0.1,
      fadeOutSec: 0.1,
    });

    assert.equal(left[0], 0);
    assert.ok(Math.abs(left[length - 1]) < 0.02);
    const targetLinear = dbToLinear(-1.0);
    assert.ok(Math.abs(res.peakAfterNorm - targetLinear) < 0.005);
    assert.ok(res.peakAfterNorm <= 0.995);

    const postMetrics = analyzeFloatChannelsMetrics([left, right], sampleRate);
    assert.equal(postMetrics.clippedSamples, 0);
    assert.ok(postMetrics.rmsLinear > 0.05);
    assert.equal(postMetrics.channels, 2);
  });

  it('encodes processed channels into a valid non-silent 16-bit PCM RIFF/WAVE Blob', async () => {
    const length = 2000;
    const sampleRate = 44100;
    const ch0 = new Float32Array(length);
    const ch1 = new Float32Array(length);
    for (let i = 0; i < length; i++) {
      ch0[i] = 0.5 * Math.sin((2 * Math.PI * 440 * i) / sampleRate);
      ch1[i] = 0.4 * Math.sin((2 * Math.PI * 660 * i) / sampleRate);
    }

    const fakeBuffer = {
      numberOfChannels: 2,
      length,
      sampleRate,
      getChannelData: (idx) => (idx === 0 ? ch0 : ch1),
    };

    const blob = audioBufferToWav(fakeBuffer);
    assert.equal(blob.type, 'audio/wav');
    assert.equal(blob.size, 44 + length * 2 * 2);

    const bytes = new Uint8Array(await blob.arrayBuffer());
    const header = String.fromCharCode(...bytes.slice(0, 4));
    const wave = String.fromCharCode(...bytes.slice(8, 12));
    assert.equal(header, 'RIFF');
    assert.equal(wave, 'WAVE');

    let nonZeroPayloadBytes = 0;
    for (let i = 44; i < bytes.length; i++) {
      if (bytes[i] !== 0) nonZeroPayloadBytes += 1;
    }
    assert.ok(nonZeroPayloadBytes > 100);
  });
});
