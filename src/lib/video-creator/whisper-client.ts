import { createClientId, normalizeLyricSegments, roundTime } from './timeline-helpers';
import type { LyricSegment, WordTiming } from './types';

export type WhisperEngineChoice = 'auto' | 'browser-tiny' | 'browser-base';

export interface WhisperProgressUpdate {
  stage: 'checking-server' | 'loading-model' | 'transcribing' | 'aligning' | 'done';
  progressPercent: number;
  message: string;
}

export interface WhisperTranscriptionOutcome {
  ok: boolean;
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

interface BrowserTransformersModule {
  pipeline: (
    task: string,
    model: string,
    options?: Record<string, unknown>
  ) => Promise<unknown>;
  env: {
    allowLocalModels: boolean;
    useBrowserCache: boolean;
    backends?: {
      onnx?: {
        wasm?: {
          wasmPaths?: string;
        };
      };
    };
  };
}

async function loadBrowserTransformers(): Promise<BrowserTransformersModule> {
  // Use runtime ES module import so Next.js Webpack does not attempt to bundle onnxruntime-node / Node binaries
  const runtimeImport = new Function('specifier', 'return import(specifier)') as (
    specifier: string
  ) => Promise<BrowserTransformersModule>;
  try {
    return await runtimeImport('/transformers/transformers.web.min.js');
  } catch {
    return await runtimeImport(
      'https://cdn.jsdelivr.net/npm/@huggingface/transformers@4.3.2/dist/transformers.web.min.js'
    );
  }
}

function mapLanguageCodeForWhisper(hint?: string): string | undefined {
  if (!hint || hint === 'auto') return undefined;
  const lower = hint.toLowerCase();
  if (lower.startsWith('bn') || lower.includes('bengali')) return 'bengali';
  if (lower.startsWith('hi') || lower.includes('hindi')) return 'hindi';
  if (lower.startsWith('en') || lower.includes('english')) return 'english';
  return lower;
}

export async function transcribeAudioForVideo(params: {
  file: File;
  mono16kPcm: Float32Array;
  durationSec: number;
  languageHint?: string;
  engineChoice?: WhisperEngineChoice;
  preferServerIfConfigured?: boolean;
  onProgress?: (update: WhisperProgressUpdate) => void;
}): Promise<WhisperTranscriptionOutcome> {
  const {
    file,
    mono16kPcm,
    durationSec,
    languageHint = 'auto',
    engineChoice = 'auto',
    preferServerIfConfigured = true,
    onProgress,
  } = params;

  // 1. Optional fast server Whisper (if configured on server & file <= 24 MB)
  if (preferServerIfConfigured && file.size <= 24 * 1024 * 1024) {
    onProgress?.({
      stage: 'checking-server',
      progressPercent: 8,
      message: 'Checking optional server Whisper transcription endpoint...',
    });

    try {
      const statusRes = await fetch('/api/video-creator/transcribe');
      if (statusRes.ok) {
        const statusData = (await statusRes.json()) as { serverWhisperConfigured?: boolean };
        if (statusData.serverWhisperConfigured) {
          onProgress?.({
            stage: 'transcribing',
            progressPercent: 35,
            message: 'Running server-side Whisper vocal transcription with timestamps...',
          });

          const form = new FormData();
          form.append('audio', file, file.name);
          form.append('language', languageHint);

          const res = await fetch('/api/video-creator/transcribe', {
            method: 'POST',
            body: form,
          });
          const data = (await res.json().catch(() => null)) as {
            success?: boolean;
            transcript?: string;
            detectedLanguage?: string;
            segments?: LyricSegment[];
            instrumentalOnly?: boolean;
            error?: string;
          } | null;

          if (res.ok && data?.success) {
            onProgress?.({
              stage: 'done',
              progressPercent: 100,
              message: data.instrumentalOnly
                ? 'Audio analyzed cleanly — no clear spoken/sung vocals detected.'
                : `Transcribed ${data.segments?.length || 0} timestamped lyric lines.`,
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
    } catch {
      // Silently proceed to free browser Whisper ONNX engine below
    }
  }

  // 2. Genuine Free Browser Whisper ONNX via @huggingface/transformers (WebGPU -> WASM fallback)
  const isMultilingualHint =
    languageHint !== 'auto' && !languageHint.toLowerCase().startsWith('en');
  const modelId =
    engineChoice === 'browser-base' || isMultilingualHint
      ? 'onnx-community/whisper-base_timestamped'
      : 'onnx-community/whisper-tiny_timestamped';

  const hasWebGpu =
    typeof navigator !== 'undefined' &&
    'gpu' in navigator &&
    Boolean((navigator as Navigator & { gpu?: unknown }).gpu);

  const deviceOrder: Array<'webgpu' | 'wasm'> = hasWebGpu ? ['webgpu', 'wasm'] : ['wasm'];

  let lastError = 'Whisper ONNX initialization failed.';

  for (const device of deviceOrder) {
    try {
      onProgress?.({
        stage: 'loading-model',
        progressPercent: 18,
        message: `Loading ${modelId.replace('onnx-community/', '')} (${device.toUpperCase()} — cached after first run)...`,
      });

      const cacheKey = `${modelId}::${device}`;
      let pipePromise = pipelineCache.get(cacheKey);
      if (!pipePromise) {
        pipePromise = (async () => {
          const { pipeline, env } = await loadBrowserTransformers();
          env.allowLocalModels = false;
          env.useBrowserCache = true;
          if (env.backends?.onnx?.wasm) {
            env.backends.onnx.wasm.wasmPaths = '/transformers/';
          }
          return pipeline('automatic-speech-recognition', modelId, {
            device,
            dtype:
              device === 'webgpu'
                ? { encoder_model: 'fp32', decoder_model_merged: 'q8' }
                : { encoder_model: 'q8', decoder_model_merged: 'q8' },
            progress_callback: (info: { status?: string; progress?: number; file?: string }) => {
              if (info.status === 'progress' && typeof info.progress === 'number') {
                const scaled = 18 + Math.round((info.progress / 100) * 42);
                onProgress?.({
                  stage: 'loading-model',
                  progressPercent: Math.min(60, scaled),
                  message: `Downloading Whisper weights (${Math.round(info.progress)}%)...`,
                });
              }
            },
          });
        })();
        pipelineCache.set(cacheKey, pipePromise);
      }

      const transcriber = (await pipePromise) as (
        audio: Float32Array,
        options: Record<string, unknown>
      ) => Promise<{ text?: string; chunks?: RawWhisperChunk[] }>;

      onProgress?.({
        stage: 'transcribing',
        progressPercent: 68,
        message: `Running Whisper vocal alignment on ${durationSec.toFixed(1)}s recording (${device.toUpperCase()})...`,
      });

      const whisperLanguage = mapLanguageCodeForWhisper(languageHint);
      const result = await transcriber(mono16kPcm, {
        chunk_length_s: 30,
        stride_length_s: 5,
        return_timestamps: 'word',
        ...(whisperLanguage ? { language: whisperLanguage, task: 'transcribe' } : {}),
      });

      onProgress?.({
        stage: 'aligning',
        progressPercent: 90,
        message: 'Aligning word and line timestamps to recording timeline...',
      });

      let segments = buildLyricSegmentsFromWhisperChunks({
        chunks: Array.isArray(result.chunks) ? result.chunks : [],
        fallbackText: result.text,
        maxDurationSec: durationSec,
        language: whisperLanguage || languageHint,
        timingSource: 'whisper-browser',
      });

      // Second check: if word chunks returned empty, retry with segment-level timestamps once
      if (segments.length === 0 && (result.text || '').trim().length > 2 && !isLikelyWhisperHallucination(result.text || '')) {
        const segResult = await transcriber(mono16kPcm, {
          chunk_length_s: 30,
          stride_length_s: 5,
          return_timestamps: true,
          ...(whisperLanguage ? { language: whisperLanguage, task: 'transcribe' } : {}),
        });
        segments = buildLyricSegmentsFromWhisperChunks({
          chunks: Array.isArray(segResult.chunks) ? segResult.chunks : [],
          fallbackText: segResult.text,
          maxDurationSec: durationSec,
          language: whisperLanguage || languageHint,
          timingSource: 'whisper-browser',
        });
      }

      const cleanTranscript = segments.map((s) => s.text).join('\n');
      const instrumentalOnly = segments.length === 0;

      onProgress?.({
        stage: 'done',
        progressPercent: 100,
        message: instrumentalOnly
          ? 'Transcription finished: instrumental or silent track detected (you can add lyrics manually).'
          : `Synchronized ${segments.length} timestamped vocal lines.`,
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
