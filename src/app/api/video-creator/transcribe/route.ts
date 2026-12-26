import { NextResponse } from 'next/server';
import { mapSpeechLanguageToIso, normalizeVoiceTranscript } from '@/lib/companion/speech-adapter';
import { createClientId, roundTime } from '@/lib/video-creator/timeline-helpers';
import type { LyricSegment, WordTiming } from '@/lib/video-creator/types';

const MAX_UPLOAD_BYTES = 25 * 1024 * 1024; // 25 MB Whisper limit

interface WhisperVerboseResponse {
  text?: string;
  language?: string;
  duration?: number;
  segments?: Array<{
    id?: number;
    start?: number;
    end?: number;
    text?: string;
    no_speech_prob?: number;
  }>;
  words?: Array<{
    word?: string;
    start?: number;
    end?: number;
  }>;
}

function getTimestampedServerWhisperConfig(): {
  configured: boolean;
  provider: 'groq' | 'openai' | null;
  endpoint?: string;
  apiKey?: string;
  model?: string;
} {
  const groqKey = process.env.GROQ_API_KEY?.trim();
  if (groqKey && !groqKey.startsWith('your_')) {
    return {
      configured: true,
      provider: 'groq',
      endpoint: 'https://api.groq.com/openai/v1/audio/transcriptions',
      apiKey: groqKey,
      model: 'whisper-large-v3-turbo',
    };
  }
  const openAiKey = process.env.OPENAI_API_KEY?.trim();
  if (openAiKey && !openAiKey.startsWith('your_')) {
    return {
      configured: true,
      provider: 'openai',
      endpoint: 'https://api.openai.com/v1/audio/transcriptions',
      apiKey: openAiKey,
      model: 'whisper-1',
    };
  }
  return { configured: false, provider: null };
}

export async function GET() {
  const cfg = getTimestampedServerWhisperConfig();
  return NextResponse.json({
    success: true,
    serverWhisperConfigured: cfg.configured,
    serverProvider: cfg.provider,
    browserOnnxSupported: true,
    modelNote: cfg.configured
      ? `Server ${cfg.provider} Whisper (${cfg.model}) ready; browser Whisper ONNX also available.`
      : 'Browser Whisper ONNX (WebGPU/WASM) runs free client-side without external API keys.',
  });
}

export async function POST(req: Request) {
  const cfg = getTimestampedServerWhisperConfig();
  if (!cfg.configured || !cfg.endpoint || !cfg.apiKey || !cfg.model) {
    return NextResponse.json(
      {
        success: false,
        errorCode: 'STT_SERVER_NOT_CONFIGURED',
        error:
          'Optional server Whisper key is not configured; using free Browser Whisper ONNX engine instead.',
      },
      { status: 503 }
    );
  }

  try {
    const formData = await req.formData().catch(() => null);
    if (!formData) {
      return NextResponse.json({ success: false, error: 'Invalid multipart payload.' }, { status: 400 });
    }

    const entry = formData.get('audio') || formData.get('file');
    if (!(entry instanceof File) || entry.size <= 0) {
      return NextResponse.json({ success: false, error: 'Audio file is required.' }, { status: 400 });
    }
    if (entry.size > MAX_UPLOAD_BYTES) {
      return NextResponse.json(
        { success: false, error: 'Audio file exceeds 25 MB server Whisper upload cap.' },
        { status: 413 }
      );
    }

    const languageHint = typeof formData.get('language') === 'string' ? (formData.get('language') as string) : 'auto';
    const iso = mapSpeechLanguageToIso(languageHint);

    const upstreamForm = new FormData();
    upstreamForm.append('file', entry, entry.name || 'audio.mp3');
    upstreamForm.append('model', cfg.model);
    upstreamForm.append('response_format', 'verbose_json');
    upstreamForm.append('timestamp_granularities[]', 'segment');
    upstreamForm.append('timestamp_granularities[]', 'word');
    if (iso) {
      upstreamForm.append('language', iso);
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 30_000);

    try {
      const response = await fetch(cfg.endpoint, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${cfg.apiKey}`,
        },
        body: upstreamForm,
        signal: controller.signal,
      });

      if (!response.ok) {
        const text = await response.text().catch(() => '');
        return NextResponse.json(
          {
            success: false,
            errorCode: 'WHISPER_UPSTREAM_ERROR',
            error: `Whisper provider error (${response.status})${text ? `: ${text.slice(0, 160)}` : ''}`,
          },
          { status: response.status >= 400 && response.status < 600 ? response.status : 502 }
        );
      }

      const payload = (await response.json()) as WhisperVerboseResponse;
      const rawWords = Array.isArray(payload.words) ? payload.words : [];
      const rawSegments = Array.isArray(payload.segments) ? payload.segments : [];
      const detectedLang = payload.language || iso || 'auto';

      const segments: LyricSegment[] = rawSegments
        .map((seg): LyricSegment | null => {
          const cleanText = normalizeVoiceTranscript(seg.text || '');
          if (!cleanText || (typeof seg.no_speech_prob === 'number' && seg.no_speech_prob > 0.85)) {
            return null;
          }
          const startSec = roundTime(Number(seg.start ?? 0));
          const endSec = roundTime(Math.max(startSec + 0.25, Number(seg.end ?? startSec + 2.5)));

          const matchedWords: WordTiming[] = rawWords
            .filter((w) => {
              const ws = Number(w.start ?? -1);
              return ws >= startSec - 0.12 && ws <= endSec + 0.12;
            })
            .map((w) => ({
              word: (w.word || '').trim(),
              startSec: roundTime(Number(w.start ?? startSec)),
              endSec: roundTime(Math.max(Number(w.start ?? startSec) + 0.05, Number(w.end ?? startSec + 0.25))),
            }))
            .filter((w) => w.word.length > 0);

          return {
            id: createClientId('ws'),
            startSec,
            endSec,
            text: cleanText,
            language: detectedLang,
            timingSource: 'whisper-server',
            words: matchedWords.length > 0 ? matchedWords : undefined,
          };
        })
        .filter((s): s is LyricSegment => s !== null);

      return NextResponse.json({
        success: true,
        provider: cfg.provider,
        transcript: normalizeVoiceTranscript(payload.text || ''),
        detectedLanguage: detectedLang,
        segments,
        instrumentalOnly: segments.length === 0,
      });
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    console.error('[Video Creator Transcribe API] Error:', err);
    return NextResponse.json(
      {
        success: false,
        error: err instanceof Error ? err.message : 'Audio transcription failed.',
      },
      { status: 500 }
    );
  }
}
