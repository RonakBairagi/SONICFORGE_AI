import {
  clampMasteringSettings,
  type MasteringSettings,
} from './mastering-presets';

export interface BufferMetrics {
  peakLinear: number;
  peakDbfs: number;
  rmsLinear: number;
  rmsDbfs: number;
  clippedSamples: number;
  durationSec: number;
  channels: number;
  sampleRate: number;
}

export function dbToLinear(db: number): number {
  return Math.pow(10, db / 20);
}

export function linearToDb(linear: number): number {
  if (!Number.isFinite(linear) || linear <= 1e-6) return -120;
  return 20 * Math.log10(linear);
}

export function analyzeFloatChannelsMetrics(
  channels: Float32Array[],
  sampleRate: number,
  startFrame = 0,
  endFrame?: number
): BufferMetrics {
  if (channels.length === 0 || channels[0].length === 0) {
    return {
      peakLinear: 0,
      peakDbfs: -120,
      rmsLinear: 0,
      rmsDbfs: -120,
      clippedSamples: 0,
      durationSec: 0,
      channels: channels.length,
      sampleRate,
    };
  }

  const totalLen = channels[0].length;
  const safeStart = Math.max(0, Math.min(totalLen, Math.floor(startFrame)));
  const safeEnd = Math.max(safeStart, Math.min(totalLen, Math.floor(endFrame ?? totalLen)));

  let peakLinear = 0;
  let sumSquares = 0;
  let sampleCount = 0;
  let clippedSamples = 0;

  for (let ch = 0; ch < channels.length; ch++) {
    const data = channels[ch];
    for (let i = safeStart; i < safeEnd; i++) {
      const absVal = Math.abs(data[i]);
      if (absVal > peakLinear) peakLinear = absVal;
      if (absVal >= 0.999) clippedSamples += 1;
      sumSquares += data[i] * data[i];
      sampleCount += 1;
    }
  }

  const rmsLinear = sampleCount > 0 ? Math.sqrt(sumSquares / sampleCount) : 0;

  return {
    peakLinear,
    peakDbfs: linearToDb(peakLinear),
    rmsLinear,
    rmsDbfs: linearToDb(rmsLinear),
    clippedSamples,
    durationSec: sampleRate > 0 ? (safeEnd - safeStart) / sampleRate : 0,
    channels: channels.length,
    sampleRate,
  };
}

export function analyzeAudioBufferMetrics(
  buffer: AudioBuffer,
  trimStartSec = 0,
  trimEndSec?: number
): BufferMetrics {
  const channels: Float32Array[] = [];
  for (let i = 0; i < buffer.numberOfChannels; i++) {
    channels.push(buffer.getChannelData(i));
  }
  const startFrame = Math.floor(trimStartSec * buffer.sampleRate);
  const endFrame =
    typeof trimEndSec === 'number' && trimEndSec > trimStartSec
      ? Math.floor(trimEndSec * buffer.sampleRate)
      : buffer.length;

  return analyzeFloatChannelsMetrics(channels, buffer.sampleRate, startFrame, endFrame);
}

/**
 * Pure float-channel fade + optional peak normalization + safety ceiling clamp [-0.998, 0.998].
 * Used both after OfflineAudioContext render and directly in automated DSP unit tests.
 */
export function applyPostRenderSafetiesToChannels(
  channels: Float32Array[],
  sampleRate: number,
  options: {
    normalizePeak: boolean;
    targetPeakDbfs: number;
    limiterEnabled: boolean;
    fadeInSec?: number;
    fadeOutSec?: number;
    noiseGateEnabled?: boolean;
    noiseGateThresholdDb?: number;
  }
): { peakBeforeNorm: number; peakAfterNorm: number; appliedNormGainDb: number } {
  if (channels.length === 0 || channels[0].length === 0) {
    return { peakBeforeNorm: 0, peakAfterNorm: 0, appliedNormGainDb: 0 };
  }

  const len = channels[0].length;

  // Optional smooth envelope noise gate (downward expander) for quiet background hiss
  if (options.noiseGateEnabled) {
    const threshLin = dbToLinear(Math.max(-70, Math.min(-25, options.noiseGateThresholdDb ?? -56)));
    const floorGain = 0.18;
    let envelope = 1.0;
    const attackCoeff = Math.exp(-1 / Math.max(1, 0.005 * sampleRate));
    const releaseCoeff = Math.exp(-1 / Math.max(1, 0.07 * sampleRate));

    for (let i = 0; i < len; i++) {
      let frameAbs = 0;
      for (let ch = 0; ch < channels.length; ch++) {
        const a = Math.abs(channels[ch][i]);
        if (a > frameAbs) frameAbs = a;
      }
      const target = frameAbs >= threshLin ? 1.0 : floorGain;
      const coeff = target > envelope ? attackCoeff : releaseCoeff;
      envelope = envelope * coeff + target * (1 - coeff);
      for (let ch = 0; ch < channels.length; ch++) {
        channels[ch][i] *= envelope;
      }
    }
  }
  const fadeInFrames = Math.min(len, Math.max(0, Math.round((options.fadeInSec || 0) * sampleRate)));
  const fadeOutFrames = Math.min(len, Math.max(0, Math.round((options.fadeOutSec || 0) * sampleRate)));

  if (fadeInFrames > 0 || fadeOutFrames > 0) {
    for (let ch = 0; ch < channels.length; ch++) {
      const data = channels[ch];
      for (let i = 0; i < fadeInFrames; i++) {
        data[i] *= i / fadeInFrames;
      }
      for (let i = 0; i < fadeOutFrames; i++) {
        const idx = len - fadeOutFrames + i;
        if (idx >= 0 && idx < len) {
          data[idx] *= 1 - i / fadeOutFrames;
        }
      }
    }
  }

  let peakBeforeNorm = 0;
  for (let ch = 0; ch < channels.length; ch++) {
    const data = channels[ch];
    for (let i = 0; i < len; i++) {
      const absVal = Math.abs(data[i]);
      if (absVal > peakBeforeNorm) peakBeforeNorm = absVal;
    }
  }

  let appliedScale = 1.0;
  if (options.normalizePeak && peakBeforeNorm > 1e-4) {
    const targetLinear = dbToLinear(Math.max(-6.0, Math.min(-0.2, options.targetPeakDbfs)));
    appliedScale = targetLinear / peakBeforeNorm;
  }

  const ceiling = options.limiterEnabled ? 0.995 : 0.999;
  let peakAfterNorm = 0;

  for (let ch = 0; ch < channels.length; ch++) {
    const data = channels[ch];
    for (let i = 0; i < len; i++) {
      let s = data[i] * appliedScale;
      if (s > ceiling) s = ceiling;
      if (s < -ceiling) s = -ceiling;
      data[i] = s;
      const absVal = Math.abs(s);
      if (absVal > peakAfterNorm) peakAfterNorm = absVal;
    }
  }

  return {
    peakBeforeNorm,
    peakAfterNorm,
    appliedNormGainDb: linearToDb(appliedScale),
  };
}

export function computeWaveformBars(buffer: AudioBuffer, bars = 120): number[] {
  const ch0 = buffer.getChannelData(0);
  const ch1 = buffer.numberOfChannels > 1 ? buffer.getChannelData(1) : null;
  const total = ch0.length;
  if (total === 0 || bars <= 0) return [];

  const step = Math.max(1, Math.floor(total / bars));
  const peaks: number[] = [];

  for (let b = 0; b < bars; b++) {
    const start = b * step;
    const end = Math.min(total, start + step);
    let maxVal = 0;
    const stride = Math.max(1, Math.floor((end - start) / 64));
    for (let i = start; i < end; i += stride) {
      const s = ch1 ? 0.5 * (Math.abs(ch0[i]) + Math.abs(ch1[i])) : Math.abs(ch0[i]);
      if (s > maxVal) maxVal = s;
    }
    peaks.push(maxVal);
  }

  const overallMax = Math.max(...peaks, 0.001);
  return peaks.map((p) => Math.max(0.06, Math.min(1, p / overallMax)));
}

export function estimateMatchedAbGainLinear(
  originalRmsLinear: number,
  processedGainLinearEstimate: number
): number {
  if (!Number.isFinite(originalRmsLinear) || !Number.isFinite(processedGainLinearEstimate)) {
    return 1.0;
  }
  const safeRatio = Math.max(0.25, Math.min(4.0, processedGainLinearEstimate));
  return safeRatio;
}

/**
 * Generates a deterministic filtered stereo impulse response buffer for algorithmic room reverb.
 */
export function createReverbImpulseResponse(
  ctx: BaseAudioContext,
  decaySec: number
): AudioBuffer {
  const safeDecay = Math.max(0.4, Math.min(2.8, decaySec));
  const length = Math.max(1, Math.floor(ctx.sampleRate * safeDecay));
  const ir = ctx.createBuffer(2, length, ctx.sampleRate);

  for (let ch = 0; ch < 2; ch++) {
    const data = ir.getChannelData(ch);
    let seed = (ch + 1) * 133791;
    let prev = 0;
    for (let i = 0; i < length; i++) {
      // Deterministic LCG PRNG so preview and offline export match cleanly
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const white = (seed / 0xffffffff) * 2 - 1;
      // Smooth high frequencies gently like natural acoustic space damping
      prev = prev * 0.45 + white * 0.55;
      const env = Math.pow(1 - i / length, 2.4);
      data[i] = prev * env * 0.55;
    }
  }
  return ir;
}

export interface MasteringGraphHandles {
  inputNode: AudioNode;
  outputNode: AudioNode;
  analyserNode?: AnalyserNode;
  eqNodes: BiquadFilterNode[];
  compressorNode: DynamicsCompressorNode;
  makeupGainNode: GainNode;
  pannerNode?: StereoPannerNode;
  reverbWetGain?: GainNode;
  delayWetGain?: GainNode;
  outputGainNode: GainNode;
  limiterNode: DynamicsCompressorNode;
}

/**
 * Builds the identical Web Audio API mastering signal graph for both
 * live AudioContext monitoring and OfflineAudioContext rendering.
 */
export function buildMasteringChain(
  ctx: BaseAudioContext,
  rawSettings: MasteringSettings,
  inputChannels: number,
  options: { bypassAll?: boolean; abMatchedGainLinear?: number; withAnalyser?: boolean } = {}
): MasteringGraphHandles {
  const s = clampMasteringSettings(rawSettings);
  const inputNode = ctx.createGain();
  const outputNode = ctx.createGain();
  let analyserNode: AnalyserNode | undefined;

  if (options.withAnalyser && 'createAnalyser' in ctx) {
    analyserNode = (ctx as AudioContext).createAnalyser();
    analyserNode.fftSize = 2048;
    analyserNode.smoothingTimeConstant = 0.8;
  }

  // Create nodes upfront so UI sliders/switches can also inspect graph structure
  const lowEq = ctx.createBiquadFilter();
  lowEq.type = 'lowshelf';
  lowEq.frequency.value = 80;
  lowEq.gain.value = s.eq.enabled ? s.eq.lowDb : 0;

  const lowMidEq = ctx.createBiquadFilter();
  lowMidEq.type = 'peaking';
  lowMidEq.frequency.value = 250;
  lowMidEq.Q.value = 1.1;
  lowMidEq.gain.value = s.eq.enabled ? s.eq.lowMidDb : 0;

  const midEq = ctx.createBiquadFilter();
  midEq.type = 'peaking';
  midEq.frequency.value = 1200;
  midEq.Q.value = 1.0;
  midEq.gain.value = s.eq.enabled ? s.eq.midDb : 0;

  const highMidEq = ctx.createBiquadFilter();
  highMidEq.type = 'peaking';
  highMidEq.frequency.value = 3800;
  highMidEq.Q.value = 1.1;
  highMidEq.gain.value = s.eq.enabled ? s.eq.highMidDb : 0;

  const highEq = ctx.createBiquadFilter();
  highEq.type = 'highshelf';
  highEq.frequency.value = 10000;
  highEq.gain.value = s.eq.enabled ? s.eq.highDb : 0;

  const eqNodes = [lowEq, lowMidEq, midEq, highMidEq, highEq];

  const compressorNode = ctx.createDynamicsCompressor();
  compressorNode.threshold.value = s.compressor.enabled ? s.compressor.thresholdDb : 0;
  compressorNode.ratio.value = s.compressor.enabled ? s.compressor.ratio : 1;
  compressorNode.knee.value = 6;
  compressorNode.attack.value = s.compressor.attackMs / 1000;
  compressorNode.release.value = s.compressor.releaseMs / 1000;

  const makeupGainNode = ctx.createGain();
  makeupGainNode.gain.value = s.compressor.enabled ? dbToLinear(s.compressor.makeupGainDb) : 1.0;

  const outputGainNode = ctx.createGain();
  outputGainNode.gain.value = dbToLinear(s.loudness.outputGainDb);

  const limiterNode = ctx.createDynamicsCompressor();
  limiterNode.threshold.value = s.loudness.limiterEnabled ? -0.5 : 0;
  limiterNode.knee.value = 0;
  limiterNode.ratio.value = s.loudness.limiterEnabled ? 20 : 1;
  limiterNode.attack.value = 0.001;
  limiterNode.release.value = 0.05;

  if (options.bypassAll) {
    const abGain = ctx.createGain();
    abGain.gain.value = options.abMatchedGainLinear ?? 1.0;
    inputNode.connect(abGain);
    if (analyserNode) {
      abGain.connect(analyserNode);
      analyserNode.connect(outputNode);
    } else {
      abGain.connect(outputNode);
    }

    return {
      inputNode,
      outputNode,
      analyserNode,
      eqNodes,
      compressorNode,
      makeupGainNode,
      outputGainNode,
      limiterNode,
    };
  }

  // 0. Optional Rumble High-Pass Filter before EQ
  const highPassFilter = ctx.createBiquadFilter();
  highPassFilter.type = 'highpass';
  highPassFilter.frequency.value = s.noiseCleanup.enabled ? s.noiseCleanup.highPassHz : 15;
  highPassFilter.Q.value = 0.707;

  // 1. 5-Band EQ Chain
  inputNode.connect(highPassFilter);
  highPassFilter.connect(lowEq);
  lowEq.connect(lowMidEq);
  lowMidEq.connect(midEq);
  midEq.connect(highMidEq);
  highMidEq.connect(highEq);

  // 2. Conservative Stereo Balance & Width (ONLY for >= 2-channel sources)
  let postStereoNode: AudioNode = highEq;
  let pannerNode: StereoPannerNode | undefined;

  if (inputChannels >= 2 && s.stereo.enabled && 'createStereoPanner' in ctx) {
    pannerNode = ctx.createStereoPanner();
    pannerNode.pan.value = s.stereo.balance;

    // Conservative Mid/Side matrix: width in [0.5 .. 1.45]
    const splitter = ctx.createChannelSplitter(2);
    const merger = ctx.createChannelMerger(2);

    const midScale = 0.5;
    const sideScale = 0.5 * s.stereo.width;

    // M = 0.5*(L+R), S = 0.5*w*(L-R); L_out = M+S, R_out = M-S
    const lToLeft = ctx.createGain();
    const rToLeft = ctx.createGain();
    const lToRight = ctx.createGain();
    const rToRight = ctx.createGain();

    lToLeft.gain.value = midScale + sideScale;
    rToLeft.gain.value = midScale - sideScale;
    lToRight.gain.value = midScale - sideScale;
    rToRight.gain.value = midScale + sideScale;

    highEq.connect(pannerNode);
    pannerNode.connect(splitter);

    splitter.connect(lToLeft, 0);
    splitter.connect(rToLeft, 1);
    splitter.connect(lToRight, 0);
    splitter.connect(rToRight, 1);

    lToLeft.connect(merger, 0, 0);
    rToLeft.connect(merger, 0, 0);
    lToRight.connect(merger, 0, 1);
    rToRight.connect(merger, 0, 1);

    postStereoNode = merger;
  }

  // 3. Dynamics Compressor -> Makeup Gain
  let postDynNode: AudioNode = postStereoNode;
  if (s.compressor.enabled) {
    postStereoNode.connect(compressorNode);
    compressorNode.connect(makeupGainNode);
    postDynNode = makeupGainNode;
  }

  // 4. Time Effects (Delay & Reverb Parallel Dry/Wet Buses)
  const fxSum = ctx.createGain();
  fxSum.gain.value = 1.0;
  postDynNode.connect(fxSum);

  let delayWetGain: GainNode | undefined;
  if (s.delay.enabled && s.delay.mix > 0) {
    const delayNode = ctx.createDelay(1.0);
    delayNode.delayTime.value = s.delay.timeMs / 1000;
    const fbGain = ctx.createGain();
    fbGain.gain.value = Math.min(0.4, s.delay.feedback);
    delayWetGain = ctx.createGain();
    delayWetGain.gain.value = s.delay.mix;

    postDynNode.connect(delayNode);
    delayNode.connect(fbGain);
    fbGain.connect(delayNode);
    delayNode.connect(delayWetGain);
    delayWetGain.connect(fxSum);
  }

  let reverbWetGain: GainNode | undefined;
  if (s.reverb.enabled && s.reverb.mix > 0) {
    const convolver = ctx.createConvolver();
    convolver.buffer = createReverbImpulseResponse(ctx, s.reverb.decaySec);
    reverbWetGain = ctx.createGain();
    reverbWetGain.gain.value = s.reverb.mix;

    postDynNode.connect(convolver);
    convolver.connect(reverbWetGain);
    reverbWetGain.connect(fxSum);
  }

  // 5. Output Gain -> Safety Brickwall Limiter -> Analyser -> Output
  fxSum.connect(outputGainNode);
  outputGainNode.connect(limiterNode);

  if (analyserNode) {
    limiterNode.connect(analyserNode);
    analyserNode.connect(outputNode);
  } else {
    limiterNode.connect(outputNode);
  }

  return {
    inputNode,
    outputNode,
    analyserNode,
    eqNodes,
    compressorNode,
    makeupGainNode,
    pannerNode,
    reverbWetGain,
    delayWetGain,
    outputGainNode,
    limiterNode,
  };
}

/**
 * Offline renders the trimmed & processed AudioBuffer using Web Audio API's
 * OfflineAudioContext with exact DSP parity, fade-in/out, peak normalization, and clipping protection.
 */
export async function renderMasteredAudioBuffer(
  originalBuffer: AudioBuffer,
  rawSettings: MasteringSettings,
  options: {
    bypassAll?: boolean;
    abortSignal?: AbortSignal;
    onProgress?: (pct: number, label: string) => void;
  } = {}
): Promise<{
  renderedBuffer: AudioBuffer;
  metrics: BufferMetrics;
  appliedNormGainDb: number;
}> {
  const s = clampMasteringSettings(rawSettings, originalBuffer.duration);
  const sampleRate = originalBuffer.sampleRate;
  const startFrame = Math.floor(s.trim.trimStartSec * sampleRate);
  const endFrame = Math.max(startFrame + 1, Math.floor(s.trim.trimEndSec * sampleRate));
  const frameCount = endFrame - startFrame;
  const channelsCount = originalBuffer.numberOfChannels;

  options.onProgress?.(15, 'Preparing trimmed offline render buffer...');
  if (options.abortSignal?.aborted) {
    throw new DOMException('Export cancelled', 'AbortError');
  }

  const OfflineCtx =
    window.OfflineAudioContext ||
    (window as unknown as { webkitOfflineAudioContext: typeof OfflineAudioContext })
      .webkitOfflineAudioContext;

  if (!OfflineCtx) {
    throw new Error('OfflineAudioContext is not supported in this browser.');
  }

  const offlineCtx = new OfflineCtx(channelsCount, frameCount, sampleRate);

  // Copy only the trimmed slice into a clean source buffer
  const trimmedSourceBuffer = offlineCtx.createBuffer(channelsCount, frameCount, sampleRate);
  for (let ch = 0; ch < channelsCount; ch++) {
    const src = originalBuffer.getChannelData(ch);
    const dst = trimmedSourceBuffer.getChannelData(ch);
    dst.set(src.subarray(startFrame, endFrame));
  }

  const sourceNode = offlineCtx.createBufferSource();
  sourceNode.buffer = trimmedSourceBuffer;

  const chain = buildMasteringChain(offlineCtx, s, channelsCount, {
    bypassAll: options.bypassAll,
  });

  sourceNode.connect(chain.inputNode);
  chain.outputNode.connect(offlineCtx.destination);
  sourceNode.start(0);

  options.onProgress?.(45, 'Rendering EQ, dynamics, stereo & effects...');
  const renderedBuffer = await offlineCtx.startRendering();

  if (options.abortSignal?.aborted) {
    throw new DOMException('Export cancelled', 'AbortError');
  }

  options.onProgress?.(78, 'Applying fades, peak normalization & clipping ceiling...');

  const renderedChannels: Float32Array[] = [];
  for (let ch = 0; ch < renderedBuffer.numberOfChannels; ch++) {
    renderedChannels.push(renderedBuffer.getChannelData(ch));
  }

  const safetyResult = applyPostRenderSafetiesToChannels(renderedChannels, sampleRate, {
    normalizePeak: !options.bypassAll && s.loudness.normalizePeak,
    targetPeakDbfs: s.loudness.targetPeakDbfs,
    limiterEnabled: options.bypassAll ? false : s.loudness.limiterEnabled,
    fadeInSec: s.trim.fadeInSec,
    fadeOutSec: s.trim.fadeOutSec,
    noiseGateEnabled: !options.bypassAll && s.noiseCleanup.enabled,
    noiseGateThresholdDb: s.noiseCleanup.gateThresholdDb,
  });

  const metrics = analyzeAudioBufferMetrics(renderedBuffer);
  options.onProgress?.(95, 'Finalizing audio metrics...');

  return {
    renderedBuffer,
    metrics,
    appliedNormGainDb: safetyResult.appliedNormGainDb,
  };
}
