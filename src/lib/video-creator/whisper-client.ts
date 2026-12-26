import { createClientId, normalizeLyricSegments, roundTime } from './timeline-helpers';
import type { LyricSegment, WordTiming } from './types';

export type WhisperEngineChoice = 'auto' | 'browser-tiny' | 'browser-base';

export type WhisperStageId =
  | 'idle'
  | 'checking-server'
  | 'preparing-audio'
  | 'loading-engine'
  | 'transcribing'
  | 'aligning-captions'
  | 'completed'
  | 'failed'
  | 'cancelled';

export interface WhisperProgressUpdate {
  stage: WhisperStageId;
  progressPercent: number;
  message: string;
  backendLabel?: string;
}

export interface WhisperTranscriptionOutcome {
  ok: boolean;
  cancelled?: boolean;
  engineUsed: 'whisper-server' | 'whisper-browser-webgpu' | 'whisper-browser-wasm';
  modelId: string;
  detectedLanguage?: string;
  transcript: string;
  segments: LyricSegment[];
  instrumentalOnly: boolean;
  warning?: string;
  error?: string;
}

const WHISPER_LINE_HALLUCINATION_EXACT = new Set([
  'thank you.',
  'thank you',
  'thanks for watching.',
  'thanks for watching!',
  'bye.',
  'you',
  '[music]',
  '(music)',
  '[blank_audio]',
  'music',
  'applause',
  '[applause]',
]);

function isBracketedNonSpeechToken(text: string): boolean {
  const clean = text.trim().toLowerCase();
  if (!clean) return true;
  return /^[\[\(].*[\]\)]$/.test(clean);
}

function isLikelyWhisperHallucination(text: string): boolean {
  const clean = text.trim().toLowerCase();
  if (!clean) return true;
  if (WHISPER_LINE_HALLUCINATION_EXACT.has(clean)) return true;
  return isBracketedNonSpeechToken(clean);
}

interface RawWhisperChunk {
  text?: string;
  timestamp?: [number | null, number | null];
}

/**
 * Converts real timestamped Whisper word/segment chunks into legible chronological lyric lines,
 * splitting cleanly at natural pauses (> 0.65s) or punctuation without stretching timings.
 */
export function buildLyricSegmentsFromWhisperChunks(params: {
  chunks: RawWhisperChunk[];
  fallbackText?: string;
  maxDurationSec: number;
  language?: string;
  timingSource: 'whisper-browser' | 'whisper-server';
}): LyricSegment[] {
  const { chunks, maxDurationSec, language, timingSource } = params;
  if (!Array.isArray(chunks) || chunks.length === 0) {
    return [];
  }

  const validWords: WordTiming[] = [];
  for (const ch of chunks) {
    const rawText = (ch.text || '').replace(/\s+/g, ' ').trim();
    if (!rawText || isBracketedNonSpeechToken(rawText)) continue;
    const startRaw = ch.timestamp?.[0];
    const endRaw = ch.timestamp?.[1];
    if (typeof startRaw !== 'number' || !Number.isFinite(startRaw)) continue;
    const startSec = roundTime(Math.max(0, Math.min(maxDurationSec - 0.05, startRaw)));
    const safeEnd =
      typeof endRaw === 'number' && Number.isFinite(endRaw) && endRaw > startRaw
        ? endRaw
        : startRaw + 0.35;
    const endSec = roundTime(Math.min(maxDurationSec, Math.max(startSec + 0.06, safeEnd)));

    // Guard against duplicate overlapping words emitted across stride windows
    const prevWord = validWords[validWords.length - 1];
    if (
      prevWord &&
      prevWord.word.toLowerCase() === rawText.toLowerCase() &&
      Math.abs(startSec - prevWord.startSec) < 0.25
    ) {
      continue;
    }

    validWords.push({ word: rawText, startSec, endSec });
  }

  if (validWords.length === 0) return [];

  // If chunks appear to already be multi-word sentence segments, preserve them cleanly
  const avgWordsPerChunk =
    validWords.reduce((sum, w) => sum + w.word.split(/\s+/).length, 0) / validWords.length;

  if (avgWordsPerChunk > 2.2) {
    return normalizeLyricSegments(
      validWords.map((seg) => ({
        id: createClientId('wb'),
        startSec: seg.startSec,
        endSec: seg.endSec,
        text: seg.word,
        language,
        timingSource,
      })),
      maxDurationSec
    );
  }

  // Group word-level timestamps cleanly into readable lines
  const lines: LyricSegment[] = [];
  let bucket: WordTiming[] = [];

  const flushBucket = () => {
    if (bucket.length === 0) return;
    const lineText = bucket.map((w) => w.word).join(' ').replace(/\s+([,.!?;:])/g, '$1').trim();
    if (lineText && !isLikelyWhisperHallucination(lineText)) {
      lines.push({
        id: createClientId('wb'),
        startSec: bucket[0].startSec,
        endSec: bucket[bucket.length - 1].endSec,
        text: lineText,
        language,
        timingSource,
        words: [...bucket],
      });
    }
    bucket = [];
  };

  for (let i = 0; i < validWords.length; i++) {
    const word = validWords[i];
    const prev = bucket[bucket.length - 1];
    const pauseAfterPrev = prev ? word.startSec - prev.endSec : 0;
    const lineSpan = bucket.length > 0 ? word.endSec - bucket[0].startSec : 0;

    if (
      bucket.length > 0 &&
      (pauseAfterPrev > 0.65 || bucket.length >= 8 || lineSpan > 5.2)
    ) {
      flushBucket();
    }

    bucket.push(word);

    if (/[.!?।]$/.test(word.word) && bucket.length >= 3) {
      flushBucket();
    }
  }
  flushBucket();

  return normalizeLyricSegments(lines, maxDurationSec);
}

// Keep cached Transformers.js pipeline per model/device so subsequent tracks are instant
const pipelineCache = new Map<string, Promise<unknown>>();

function mapLanguageCodeForWhisper(hint?: string): string | undefined {
  if (!hint || hint === 'auto') return undefined;
  const lower = hint.toLowerCase();
  if (lower.startsWith('bn') || lower.includes('bengali')) return 'bengali';
  if (lower.startsWith('hi') || lower.includes('hindi')) return 'hindi';
  if (lower.startsWith('en') || lower.includes('english')) return 'english';
  return lower;
}

/**
 * Verifies genuinely usable WebGPU adapter availability rather than just navigator.gpu presence.
 */
async function probeRealWebGpuSupport(): Promise<boolean> {
  if (typeof navigator === 'undefined') return false;
  const nav = navigator as Navigator & {
    gpu?: { requestAdapter?: () => Promise<unknown | null> };
  };
  if (!nav.gpu || typeof nav.gpu.requestAdapter !== 'function') return false;
  try {
    const adapter = await nav.gpu.requestAdapter();
    return Boolean(adapter);
  } catch {
    return false;
  }
}

async function getWhisperPipeline(
  modelId: string,
  device: 'webgpu' | 'wasm',
  onProgress?: (update: WhisperProgressUpdate) => void
) {
  const cacheKey = `${modelId}::${device}`;
  let pipePromise = pipelineCache.get(cacheKey);
  if (!pipePromise) {
    pipePromise = (async () => {
      if (typeof window === 'undefined') {
        throw new Error('Browser Whisper transcription can only execute inside the browser.');
      }
      // Statically analyzable package import resolved by Next.js Webpack cleanly to transformers.web.js + ort.webgpu.min.mjs
      const { pipeline, env } = await import('@huggingface/transformers');
      env.allowLocalModels = false;
      env.useBrowserCache = true;

      const onnxWasm = (
        env.backends as {
          onnx?: {
            wasm?: {
              numThreads?: number;
              proxy?: boolean;
              wasmPaths?: string | Record<string, string>;
            };
          };
        }
      )?.onnx?.wasm;

      if (onnxWasm) {
        // Keep single-threaded WASM inside standard browser origin without COOP/COEP SharedArrayBuffer
        onnxWasm.numThreads = 1;
        onnxWasm.proxy = false;
        // String directory prefix resolves exact runtime files (ort-wasm-simd-threaded.jsep.{mjs,wasm}) from public/transformers/
        onnxWasm.wasmPaths = `${window.location.origin}/transformers/`;
      }

      return pipeline('automatic-speech-recognition', modelId, {
        device,
        dtype:
          device === 'webgpu'
            ? { encoder_model: 'fp32', decoder_model_merged: 'q4' }
            : { encoder_model: 'q8', decoder_model_merged: 'q8' },
        progress_callback: (info: { status?: string; progress?: number; file?: string }) => {
          if (info.status === 'progress' && typeof info.progress === 'number') {
            const scaled = 15 + Math.round((info.progress / 100) * 45);
            onProgress?.({
              stage: 'loading-engine',
              progressPercent: Math.min(60, scaled),
              backendLabel: device.toUpperCase(),
              message: `Downloading Whisper weights (${Math.round(info.progress)}%)...`,
            });
          }
        },
      });
    })();
    pipelineCache.set(cacheKey, pipePromise);
  }
  return pipePromise;
}

export async function transcribeAudioForVideo(params: {
  file: File;
  mono16kPcm: Float32Array;
  durationSec: number;
  languageHint?: string;
  engineChoice?: WhisperEngineChoice;
  preferServerIfConfigured?: boolean;
  signal?: AbortSignal;
  onProgress?: (update: WhisperProgressUpdate) => void;
}): Promise<WhisperTranscriptionOutcome> {
  const {
    file,
    mono16kPcm,
    durationSec,
    languageHint = 'auto',
    engineChoice = 'auto',
    preferServerIfConfigured = true,
    signal,
    onProgress,
  } = params;

  const checkCancelled = () => Boolean(signal?.aborted);

  if (checkCancelled()) {
    return {
      ok: false,
      cancelled: true,
      engineUsed: 'whisper-browser-wasm',
      modelId: 'cancelled',
      transcript: '',
      segments: [],
      instrumentalOnly: false,
      error: 'Transcription cancelled by user.',
    };
  }

  // 1. Optional fast server Whisper (if configured on server & file <= 24 MB)
  if (preferServerIfConfigured && file.size <= 24 * 1024 * 1024) {
    onProgress?.({
      stage: 'checking-server',
      progressPercent: 6,
      message: 'Checking optional server Whisper transcription endpoint...',
    });

    try {
      const statusRes = await fetch('/api/video-creator/transcribe', { signal });
      if (statusRes.ok) {
        const statusData = (await statusRes.json()) as { serverWhisperConfigured?: boolean };
        if (statusData.serverWhisperConfigured) {
          onProgress?.({
            stage: 'transcribing',
            progressPercent: 38,
            backendLabel: 'Server Whisper',
            message: 'Running server-side Whisper vocal transcription with timestamps...',
          });

          const form = new FormData();
          form.append('audio', file, file.name);
          form.append('language', languageHint);

          const res = await fetch('/api/video-creator/transcribe', {
            method: 'POST',
            body: form,
            signal,
          });
          const data = (await res.json().catch(() => null)) as {
            success?: boolean;
            transcript?: string;
            detectedLanguage?: string;
            segments?: LyricSegment[];
            instrumentalOnly?: boolean;
          } | null;

          if (res.ok && data?.success) {
            onProgress?.({
              stage: 'completed',
              progressPercent: 100,
              backendLabel: 'Server Whisper',
              message: data.instrumentalOnly
                ? 'Transcription completed: no clear spoken/sung vocals detected.'
                : `Transcription completed (${data.segments?.length || 0} timestamped lines).`,
            });
            return {
              ok: true,
              engineUsed: 'whisper-server',
              modelId: 'server-whisper',
              detectedLanguage: data.detectedLanguage,
              transcript: data.transcript || '',
              segments: normalizeLyricSegments(data.segments || [], durationSec),
              instrumentalOnly: Boolean(data.instrumentalOnly || !data.segments?.length),
            };
          }
        }
      }
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return {
          ok: false,
          cancelled: true,
          engineUsed: 'whisper-server',
          modelId: 'cancelled',
          transcript: '',
          segments: [],
          instrumentalOnly: false,
          error: 'Transcription cancelled by user.',
        };
      }
      // Proceed cleanly to browser Whisper ONNX engine below
    }
  }

  // 2. Genuine Browser Whisper ONNX via @huggingface/transformers + bundled onnxruntime-web
  const isMultilingualHint =
    languageHint !== 'auto' && !languageHint.toLowerCase().startsWith('en');
  const modelId =
    engineChoice === 'browser-base' || isMultilingualHint
      ? 'onnx-community/whisper-base_timestamped'
      : 'onnx-community/whisper-tiny_timestamped';

  const hasUsableWebGpu = await probeRealWebGpuSupport();
  const deviceOrder: Array<'webgpu' | 'wasm'> = hasUsableWebGpu ? ['webgpu', 'wasm'] : ['wasm'];

  let lastError = 'Whisper ONNX initialization failed.';
  const whisperLanguage = mapLanguageCodeForWhisper(languageHint);

  for (const device of deviceOrder) {
    if (checkCancelled()) {
      return {
        ok: false,
        cancelled: true,
        engineUsed: device === 'webgpu' ? 'whisper-browser-webgpu' : 'whisper-browser-wasm',
        modelId,
        transcript: '',
        segments: [],
        instrumentalOnly: false,
        error: 'Transcription cancelled by user.',
      };
    }

    try {
      onProgress?.({
        stage: 'loading-engine',
        progressPercent: 14,
        backendLabel: device === 'webgpu' ? 'WebGPU' : 'CPU WASM',
        message: `Loading ${modelId.replace('onnx-community/', '')} on ${device === 'webgpu' ? 'WebGPU GPU' : 'WebAssembly CPU'}...`,
      });

      const transcriber = (await getWhisperPipeline(modelId, device, onProgress)) as (
        audio: Float32Array,
        options: Record<string, unknown>
      ) => Promise<{ text?: string; chunks?: RawWhisperChunk[] }>;

      if (checkCancelled()) {
        return {
          ok: false,
          cancelled: true,
          engineUsed: device === 'webgpu' ? 'whisper-browser-webgpu' : 'whisper-browser-wasm',
          modelId,
          transcript: '',
          segments: [],
          instrumentalOnly: false,
          error: 'Transcription cancelled by user.',
        };
      }

      onProgress?.({
        stage: 'transcribing',
        progressPercent: 68,
        backendLabel: device === 'webgpu' ? 'WebGPU' : 'CPU WASM',
        message: `Transcribing ${durationSec.toFixed(1)}s audio using ${device === 'webgpu' ? 'WebGPU' : 'WebAssembly CPU'}...`,
      });

      // Run in manageable 28s windows on long recordings so timestamps stay aligned and progress updates smoothly
      const windowSamples = 16000 * 28;
      const strideSamples = 16000 * 4;
      const totalSamples = mono16kPcm.length;
      let mergedChunks: RawWhisperChunk[] = [];
      let fallbackTexts: string[] = [];

      if (totalSamples <= windowSamples + 16000 * 4) {
        const result = await transcriber(mono16kPcm, {
          chunk_length_s: 30,
          stride_length_s: 5,
          return_timestamps: 'word',
          ...(whisperLanguage ? { language: whisperLanguage, task: 'transcribe' } : {}),
        });
        mergedChunks = Array.isArray(result.chunks) ? result.chunks : [];
        if (result.text) fallbackTexts.push(result.text);

        if (
          mergedChunks.length === 0 &&
          (result.text || '').trim().length > 2 &&
          !isLikelyWhisperHallucination(result.text || '')
        ) {
          const segResult = await transcriber(mono16kPcm, {
            chunk_length_s: 30,
            stride_length_s: 5,
            return_timestamps: true,
            ...(whisperLanguage ? { language: whisperLanguage, task: 'transcribe' } : {}),
          });
          mergedChunks = Array.isArray(segResult.chunks) ? segResult.chunks : [];
        }
      } else {
        const stepSamples = windowSamples - strideSamples;
        const totalWindows = Math.max(1, Math.ceil((totalSamples - strideSamples) / stepSamples));

        for (let w = 0; w < totalWindows; w++) {
          if (checkCancelled()) {
            return {
              ok: false,
              cancelled: true,
              engineUsed: device === 'webgpu' ? 'whisper-browser-webgpu' : 'whisper-browser-wasm',
              modelId,
              transcript: '',
              segments: [],
              instrumentalOnly: false,
              error: 'Transcription cancelled by user.',
            };
          }

          const startSample = w * stepSamples;
          const endSample = Math.min(totalSamples, startSample + windowSamples);
          const slice = mono16kPcm.subarray(startSample, endSample);
          const offsetSec = startSample / 16000;

          onProgress?.({
            stage: 'transcribing',
            progressPercent: 68 + Math.round(((w + 0.5) / totalWindows) * 20),
            backendLabel: device === 'webgpu' ? 'WebGPU' : 'CPU WASM',
            message: `Transcribing window ${w + 1}/${totalWindows} (${device.toUpperCase()})...`,
          });

          const resWin = await transcriber(slice, {
            chunk_length_s: 30,
            stride_length_s: 5,
            return_timestamps: 'word',
            ...(whisperLanguage ? { language: whisperLanguage, task: 'transcribe' } : {}),
          });

          const chunksWin = Array.isArray(resWin.chunks) ? resWin.chunks : [];
          for (const ch of chunksWin) {
            const s = ch.timestamp?.[0];
            const e = ch.timestamp?.[1];
            mergedChunks.push({
              text: ch.text,
              timestamp: [
                typeof s === 'number' ? s + offsetSec : null,
                typeof e === 'number' ? e + offsetSec : null,
              ],
            });
          }
          if (resWin.text) fallbackTexts.push(resWin.text);
        }
      }

      onProgress?.({
        stage: 'aligning-captions',
        progressPercent: 92,
        backendLabel: device === 'webgpu' ? 'WebGPU' : 'CPU WASM',
        message: 'Preparing caption timestamps...',
      });

      const segments = buildLyricSegmentsFromWhisperChunks({
        chunks: mergedChunks,
        fallbackText: fallbackTexts.join(' '),
        maxDurationSec: durationSec,
        language: whisperLanguage || languageHint,
        timingSource: 'whisper-browser',
      });

      const cleanTranscript = segments.map((s) => s.text).join('\n');
      const instrumentalOnly = segments.length === 0;

      onProgress?.({
        stage: 'completed',
        progressPercent: 100,
        backendLabel: device === 'webgpu' ? 'WebGPU' : 'CPU WASM',
        message: instrumentalOnly
          ? 'Transcription completed: instrumental or quiet vocals detected (manual entry ready).'
          : `Transcription completed: synchronized ${segments.length} lines (${device.toUpperCase()}).`,
      });

      return {
        ok: true,
        engineUsed: device === 'webgpu' ? 'whisper-browser-webgpu' : 'whisper-browser-wasm',
        modelId,
        detectedLanguage: whisperLanguage || 'auto',
        transcript: cleanTranscript,
        segments,
        instrumentalOnly,
      };
    } catch (err) {
      pipelineCache.delete(`${modelId}::${device}`);
      lastError = err instanceof Error ? err.message : String(err);
    }
  }

  onProgress?.({
    stage: 'failed',
    progressPercent: 0,
    message: `Transcription failed (${lastError}). Manual import available.`,
  });

  return {
    ok: false,
    engineUsed: 'whisper-browser-wasm',
    modelId,
    transcript: '',
    segments: [],
    instrumentalOnly: false,
    error: `Whisper transcription unavailable (${lastError}). You can import .SRT / .LRC timestamps or enter lines manually.`,
  };
}
