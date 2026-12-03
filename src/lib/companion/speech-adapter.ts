/**
 * Provider-independent Speech-to-Text (STT) adapter & transcript utilities.
 *
 * Server-side transcription uses optional environment keys when configured:
 * - GROQ_API_KEY (Whisper large-v3-turbo)
 * - OPENAI_API_KEY (Whisper-1)
 * - DEEPGRAM_API_KEY (Nova-2)
 *
 * When no server key is configured, the API reports 503 STT_NOT_CONFIGURED
 * and browser SpeechRecognition + manual text review continue working cleanly.
 */

export type SttProviderId = 'groq' | 'openai' | 'deepgram';

export interface SttProviderSummary {
  id: SttProviderId;
  label: string;
  envVar: string;
  configured: boolean;
  model: string;
}

export interface SttStatusReport {
  configured: boolean;
  activeProvider: SttProviderId | null;
  supportedProviders: SttProviderSummary[];
}

export interface TranscribeAudioInput {
  buffer: Buffer;
  mimeType: string;
  fileName: string;
  languageHint?: string;
}

export interface TranscribeAudioResult {
  ok: boolean;
  status: number;
  provider?: SttProviderId;
  transcript?: string;
  detectedLanguage?: string;
  errorCode?: string;
  error?: string;
}

export const SUPPORTED_SPEECH_LANGUAGES = [
  { code: 'en-IN', label: 'English (India)', iso: 'en' },
  { code: 'bn-IN', label: 'Bengali (India / Bangla)', iso: 'bn' },
  { code: 'bn-BD', label: 'Bengali (Bangladesh)', iso: 'bn' },
  { code: 'hi-IN', label: 'Hindi (India)', iso: 'hi' },
  { code: 'en-US', label: 'English (US)', iso: 'en' },
  { code: 'auto', label: 'Auto-detect (Server Whisper)', iso: undefined },
] as const;

export function getSpeechProviderStatus(): SttStatusReport {
  const providers: SttProviderSummary[] = [
    {
      id: 'groq',
      label: 'Groq Whisper (whisper-large-v3-turbo)',
      envVar: 'GROQ_API_KEY',
      configured: Boolean(process.env.GROQ_API_KEY?.trim()),
      model: 'whisper-large-v3-turbo',
    },
    {
      id: 'openai',
      label: 'OpenAI Whisper (whisper-1)',
      envVar: 'OPENAI_API_KEY',
      configured: Boolean(process.env.OPENAI_API_KEY?.trim()),
      model: 'whisper-1',
    },
    {
      id: 'deepgram',
      label: 'Deepgram Nova-2',
      envVar: 'DEEPGRAM_API_KEY',
      configured: Boolean(process.env.DEEPGRAM_API_KEY?.trim()),
      model: 'nova-2',
    },
  ];

  const active = providers.find((item) => item.configured)?.id ?? null;

  return {
    configured: active !== null,
    activeProvider: active,
    supportedProviders: providers,
  };
}

export function mapSpeechLanguageToIso(languageHint?: string): string | undefined {
  if (!languageHint) return undefined;
  const trimmed = languageHint.trim().toLowerCase();
  if (!trimmed || trimmed === 'auto') return undefined;
  if (trimmed.startsWith('bn') || trimmed.includes('bengali') || trimmed.includes('bangla')) return 'bn';
  if (trimmed.startsWith('hi') || trimmed.includes('hindi')) return 'hi';
  if (trimmed.startsWith('en') || trimmed.includes('english')) return 'en';
  return undefined;
}

export function normalizeVoiceTranscript(raw: string): string {
  return raw
    .replace(/\s+/g, ' ')
    .replace(/\s+([,?.!])/g, '$1')
    .trim();
}

export function isDuplicateTranscript(
  previousText: string,
  nextText: string,
  elapsedMs: number,
  windowMs = 2500
): boolean {
  const prevNorm = normalizeVoiceTranscript(previousText).toLowerCase();
  const nextNorm = normalizeVoiceTranscript(nextText).toLowerCase();
  if (!prevNorm || !nextNorm) return false;
  return prevNorm === nextNorm && elapsedMs >= 0 && elapsedMs <= windowMs;
}

async function transcribeWithOpenAiCompatible(input: {
  endpoint: string;
  apiKey: string;
  model: string;
  provider: SttProviderId;
  audio: TranscribeAudioInput;
}): Promise<TranscribeAudioResult> {
  const formData = new FormData();
  const bytes = new Uint8Array(input.audio.buffer);
  const blob = new Blob([bytes], { type: input.audio.mimeType || 'audio/webm' });
  formData.append('file', blob, input.audio.fileName || 'recording.webm');
  formData.append('model', input.model);
  formData.append('response_format', 'verbose_json');

  const iso = mapSpeechLanguageToIso(input.audio.languageHint);
  if (iso) {
    formData.append('language', iso);
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);

  try {
    const response = await fetch(input.endpoint, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${input.apiKey}`,
      },
      body: formData,
      signal: controller.signal,
    });

    if (!response.ok) {
      const text = await response.text().catch(() => '');
      return {
        ok: false,
        status: response.status >= 400 && response.status < 600 ? response.status : 502,
        provider: input.provider,
        errorCode: 'STT_PROVIDER_ERROR',
        error: `${input.provider.toUpperCase()} transcription failed (${response.status})${text ? `: ${text.slice(0, 140)}` : ''}`,
      };
    }

    const payload = (await response.json()) as { text?: string; language?: string };
    const transcript = normalizeVoiceTranscript(payload.text || '');

    if (!transcript) {
      return {
        ok: false,
        status: 422,
        provider: input.provider,
        errorCode: 'EMPTY_TRANSCRIPT',
        error: 'No speech was detected in the recorded audio. Please speak clearly and try again.',
      };
    }

    return {
      ok: true,
      status: 200,
      provider: input.provider,
      transcript,
      detectedLanguage: payload.language || iso || 'auto',
    };
  } catch (error) {
    return {
      ok: false,
      status: 504,
      provider: input.provider,
      errorCode: 'STT_REQUEST_FAILED',
      error: error instanceof Error && error.name === 'AbortError'
        ? 'Server transcription timed out. Please try a shorter recording or use Browser Voice.'
        : error instanceof Error
          ? error.message
          : 'Speech transcription request failed.',
    };
  } finally {
    clearTimeout(timer);
  }
}

async function transcribeWithDeepgram(
  apiKey: string,
  audio: TranscribeAudioInput
): Promise<TranscribeAudioResult> {
  const iso = mapSpeechLanguageToIso(audio.languageHint);
  const url = new URL('https://api.deepgram.com/v1/listen');
  url.searchParams.set('model', 'nova-2');
  url.searchParams.set('smart_format', 'true');
  if (iso) {
    url.searchParams.set('language', iso);
  } else {
    url.searchParams.set('detect_language', 'true');
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);

  try {
    const response = await fetch(url.toString(), {
      method: 'POST',
      headers: {
        Authorization: `Token ${apiKey}`,
        'Content-Type': audio.mimeType || 'audio/webm',
      },
      body: new Uint8Array(audio.buffer),
      signal: controller.signal,
    });

    if (!response.ok) {
      const text = await response.text().catch(() => '');
      return {
        ok: false,
        status: response.status >= 400 && response.status < 600 ? response.status : 502,
        provider: 'deepgram',
        errorCode: 'STT_PROVIDER_ERROR',
        error: `Deepgram transcription failed (${response.status})${text ? `: ${text.slice(0, 140)}` : ''}`,
      };
    }

    const data = (await response.json()) as {
      results?: {
        channels?: Array<{
          detected_language?: string;
          alternatives?: Array<{ transcript?: string }>;
        }>;
      };
    };
    const channel = data.results?.channels?.[0];
    const transcript = normalizeVoiceTranscript(channel?.alternatives?.[0]?.transcript || '');

    if (!transcript) {
      return {
        ok: false,
        status: 422,
        provider: 'deepgram',
        errorCode: 'EMPTY_TRANSCRIPT',
        error: 'No speech was detected in the recorded audio.',
      };
    }

    return {
      ok: true,
      status: 200,
      provider: 'deepgram',
      transcript,
      detectedLanguage: channel?.detected_language || iso || 'auto',
    };
  } catch (error) {
    return {
      ok: false,
      status: 504,
      provider: 'deepgram',
      errorCode: 'STT_REQUEST_FAILED',
      error: error instanceof Error ? error.message : 'Deepgram transcription failed.',
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function transcribeAudioBuffer(
  audio: TranscribeAudioInput
): Promise<TranscribeAudioResult> {
  const status = getSpeechProviderStatus();
  if (!status.configured || !status.activeProvider) {
    return {
      ok: false,
      status: 503,
      errorCode: 'STT_NOT_CONFIGURED',
      error:
        'Server-side Whisper/STT is not configured. Add GROQ_API_KEY, OPENAI_API_KEY, or DEEPGRAM_API_KEY to enable audio upload transcription, or use Browser Voice (Web Speech API) or text input.',
    };
  }

  if (status.activeProvider === 'groq') {
    return transcribeWithOpenAiCompatible({
      endpoint: 'https://api.groq.com/openai/v1/audio/transcriptions',
      apiKey: process.env.GROQ_API_KEY!.trim(),
      model: 'whisper-large-v3-turbo',
      provider: 'groq',
      audio,
    });
  }

  if (status.activeProvider === 'openai') {
    return transcribeWithOpenAiCompatible({
      endpoint: 'https://api.openai.com/v1/audio/transcriptions',
      apiKey: process.env.OPENAI_API_KEY!.trim(),
      model: 'whisper-1',
      provider: 'openai',
      audio,
    });
  }

  return transcribeWithDeepgram(process.env.DEEPGRAM_API_KEY!.trim(), audio);
}
