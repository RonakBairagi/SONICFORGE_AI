import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { importProjectTs } from './_load-ts.mjs';

const {
  clampMasteringSettings,
  DEFAULT_MASTERING_SETTINGS,
} = importProjectTs('src/lib/mastering/mastering-presets.ts');

const {
  applyPostRenderSafetiesToChannels,
  analyzeFloatChannelsMetrics,
} = importProjectTs('src/lib/mastering/mastering-engine.ts');

const {
  findNearbyPlaces,
} = importProjectTs('src/lib/places/local-discovery.ts');

describe('VishwaNova 2.0 Features — Mastering Noise Gate & Local Discovery Validation', () => {
  it('clamps noiseCleanup high-pass & gate threshold safely inside DSP bounds', () => {
    const clamped = clampMasteringSettings(
      {
        ...DEFAULT_MASTERING_SETTINGS,
        noiseCleanup: { enabled: true, highPassHz: 500, gateThresholdDb: -5 },
      },
      10
    );
    assert.equal(clamped.noiseCleanup.enabled, true);
    assert.equal(clamped.noiseCleanup.highPassHz, 140);
    assert.equal(clamped.noiseCleanup.gateThresholdDb, -25);
  });

  it('attenuates quiet noise floor when noiseGateEnabled is active without silencing main signal', () => {
    const sr = 1000;
    const ch0 = new Float32Array(1000);
    // First half: very low hiss (-65 dB ~ 0.00056); Second half: strong 0.6 tone
    for (let i = 0; i < 500; i++) ch0[i] = 0.0005;
    for (let i = 500; i < 1000; i++) ch0[i] = 0.6 * Math.sin((2 * Math.PI * 50 * i) / sr);

    applyPostRenderSafetiesToChannels([ch0], sr, {
      normalizePeak: false,
      targetPeakDbfs: -1.0,
      limiterEnabled: true,
      noiseGateEnabled: true,
      noiseGateThresholdDb: -45,
    });

    const quietMetrics = analyzeFloatChannelsMetrics([ch0], sr, 150, 450);
    const activeMetrics = analyzeFloatChannelsMetrics([ch0], sr, 600, 950);

    assert.ok(quietMetrics.peakLinear < 0.00025, 'Noise floor should be smoothly attenuated');
    assert.ok(activeMetrics.peakLinear > 0.5, 'Main signal should remain full strength');
  });

  it('requires city or GPS coordinates cleanly inside findNearbyPlaces instead of returning fake entries', async () => {
    const res = await findNearbyPlaces({
      locationText: '',
      googleQueryPrefix: 'singing classes',
      categoryLabel: 'Vocal Academy',
      buildOverpassFilters: () => '',
    });

    assert.equal(res.ok, false);
    assert.equal(res.results.length, 0);
    assert.ok(res.error && res.error.includes('city/neighbourhood'));
  });
});
