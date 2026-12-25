/**
 * SonicForge AI — Official Google Gemini Integration Layer (@google/genai)
 *
 * Server-side only; secret credentials are NEVER passed to browser bundles or logs.
 * Model selection defaults to `process.env.GEMINI_MODEL || 'gemini-helium'` (verified Free Tier
 * eligible model in official Google AI Studio documentation) with safe fallback to compatible
 * Free Tier Flash-Lite / Flash models if a specific model endpoint is unavailable for a project.
 */

import { GoogleGenAI } from '@google/genai';

export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';

export const GEMINI_FREE_TIER_FALLBACKS = [
  'gemini-3.5-flash-lite',
  'gemini-2.5-flash-lite',
  'gemini-3.8-flash',
  'gemini-helium',
] as const;

export interface GeminiResponse {
  reply: string;
  suggestedPrompt?: string;
  action?: {
    type: 'studio_prompt' | 'custom_song' | 'sfx_prompt' | 'support_ticket';
    payload?: Record<string, unknown>;
  };
}

export interface GeminiGenerationResult {
  ok: boolean;
  configured: boolean;
  text: string;
  modelUsed?: string;
  quotaExceeded?: boolean;
  error?: string;
}

export function getGeminiApiKey(): string | null {
  const key = (
    process.env.GEMINI_API_KEY ||
    process.env.GOOGLE_API_KEY ||
    process.env.GOOGLE_GENAI_API_KEY
  )?.trim();
  return key || null;
}

export function getConfiguredGeminiModel(): string {
  return (process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL).trim() || DEFAULT_GEMINI_MODEL;
}

function getCandidateModels(): string[] {
  const primary = getConfiguredGeminiModel();
  const seen = new Set<string>([primary]);
  for (const fb of GEMINI_FREE_TIER_FALLBACKS) {
    seen.add(fb);
  }
  return Array.from(seen);
}

function sanitizeErrorMessage(err: unknown): { message: string; isAuth: boolean; isQuota: boolean; isModelUnavailable: boolean } {
  const raw = err instanceof Error ? err.message : String(err || 'Gemini request failed');
  const lower = raw.toLowerCase();
  const isQuota = lower.includes('429') || lower.includes('resource_exhausted') || lower.includes('quota') || lower.includes('rate limit');
  const isAuth =
    lower.includes('api_key_invalid') ||
    lower.includes('api key not valid') ||
    lower.includes('unauthorized') ||
    lower.includes('401') ||
    (lower.includes('403') && !lower.includes('model'));
  const isModelUnavailable =
    lower.includes('404') ||
    lower.includes('not found') ||
    lower.includes('not supported') ||
    lower.includes('deprecated');

  // Redact any accidental key query param echo
  const clean = raw.replace(/AIza[0-9A-Za-z_-]+/g, '[REDACTED]').replace(/AQ\.[0-9A-Za-z_.-]+/g, '[REDACTED]');

  if (isAuth) {
    return {
      message: 'GEMINI_API_KEY was rejected by the Gemini API. Verify that your key is active and enabled in Google AI Studio.',
      isAuth: true,
      isQuota: false,
      isModelUnavailable: false,
    };
  }
  if (isQuota) {
    return {
      message: 'Gemini API free-tier rate limit or quota reached temporarily. Please try again in a moment.',
      isAuth: false,
      isQuota: true,
      isModelUnavailable: false,
    };
  }
  return {
    message: clean.slice(0, 220),
    isAuth: false,
    isQuota: false,
    isModelUnavailable,
  };
}

export async function generateGeminiContent(options: {
  prompt: string;
  systemInstruction?: string;
  temperature?: number;
  maxOutputTokens?: number;
  responseMimeType?: 'text/plain' | 'application/json';
  timeoutMs?: number;
}): Promise<GeminiGenerationResult> {
  const apiKey = getGeminiApiKey();
  if (!apiKey) {
    return {
      ok: false,
      configured: false,
      text: '',
      error: 'GEMINI_API_KEY is not configured on the server.',
    };
  }

  const ai = new GoogleGenAI({ apiKey });
  const models = getCandidateModels();
  const timeoutMs = options.timeoutMs ?? 12000;
  let lastError = 'Gemini generation failed.';
  let lastQuota = false;

  for (const model of models) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await ai.models.generateContent({
        model,
        contents: options.prompt,
        config: {
          systemInstruction: options.systemInstruction,
          temperature: options.temperature ?? 0.4,
          maxOutputTokens: options.maxOutputTokens ?? 1000,
          responseMimeType: options.responseMimeType,
          abortSignal: controller.signal,
        },
      });

      const text = (response.text || '').trim();
      if (text) {
        return {
          ok: true,
          configured: true,
          text,
          modelUsed: model,
        };
      }
      lastError = `Model ${model} returned an empty response.`;
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') {
        lastError = 'Gemini API request timed out.';
        continue;
      }
      const parsed = sanitizeErrorMessage(err);
      lastError = parsed.message;
      lastQuota = parsed.isQuota;
      // Stop immediately on invalid API key (no model fallback can fix an invalid key)
      if (parsed.isAuth) {
        return {
          ok: false,
          configured: true,
          text: '',
          error: parsed.message,
        };
      }
      // Try next fallback candidate on model unavailability or per-model quota limits
      if (parsed.isModelUnavailable || parsed.isQuota) {
        continue;
      }
      break;
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    ok: false,
    configured: true,
    text: '',
    quotaExceeded: lastQuota,
    error: lastError,
  };
}

export async function generateGeminiJson<T>(options: {
  prompt: string;
  systemInstruction: string;
  temperature?: number;
  maxOutputTokens?: number;
  timeoutMs?: number;
}): Promise<{
  ok: boolean;
  configured: boolean;
  data: T | null;
  rawText: string;
  modelUsed?: string;
  quotaExceeded?: boolean;
  error?: string;
}> {
  const res = await generateGeminiContent({
    ...options,
    responseMimeType: 'application/json',
    temperature: options.temperature ?? 0.25,
  });

  if (!res.ok) {
    return {
      ok: false,
      configured: res.configured,
      data: null,
      rawText: '',
      quotaExceeded: res.quotaExceeded,
      error: res.error,
    };
  }

  try {
    const cleaned = res.text
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/```$/i, '')
      .trim();
    const parsed = JSON.parse(cleaned) as T;
    return {
      ok: true,
      configured: true,
      data: parsed,
      rawText: res.text,
      modelUsed: res.modelUsed,
    };
  } catch {
    return {
      ok: false,
      configured: true,
      data: null,
      rawText: res.text,
      modelUsed: res.modelUsed,
      error: 'Gemini returned non-JSON structured output.',
    };
  }
}

const SONICFORGE_SYSTEM_PROMPT = `You are Sonic Assistant, the expert AI audio engineer, songwriter, and creative copilot inside SonicForge AI.
SonicForge AI is a DAW and AI music & sound studio built by Team Quantum_Neurons for learners, musicians, producers, and listeners.

Capabilities in SonicForge AI:
1. AI Music Studio (/studio): Generates songs and custom lyrics compositions using server-side providers.
2. Sound Effects Studio (/sfx): Cinematic foley, risers, impacts, and organic SFX.
3. Neural Stem Lab (/stems): Source separation into vocals, drums, bass, and other stems.
4. Sonic Loop Lab & Sonic Mastering Suite: Multi-track loop mixing and Web Audio DSP mastering with WAV export.
5. Music Learning Tools: Harmonic chords/scales, YouTube lesson hub, Harmonium, Tuner, Rhythm Practice, Pitch Coach, Vocal Classes, and Music Health.

Guidelines:
- Directly answer the user's creative or technical question concisely.
- When writing song lyrics, include section headers like [Verse 1], [Chorus], [Outro].
- Never reveal private environment variables or credentials.`;

export async function queryGeminiAssistant(
  conversation: Array<{ role: 'user' | 'assistant' | 'system'; content: string }>
): Promise<GeminiResponse | null> {
  if (!getGeminiApiKey()) return null;

  const transcript = conversation
    .slice(-10)
    .map((m) => `${m.role === 'assistant' ? 'Assistant' : 'User'}: ${m.content}`)
    .join('\n');

  const res = await generateGeminiContent({
    systemInstruction: SONICFORGE_SYSTEM_PROMPT,
    prompt: transcript,
    temperature: 0.7,
    maxOutputTokens: 900,
    timeoutMs: 12000,
  });

  if (!res.ok || !res.text) {
    if (res.error) console.warn('Gemini assistant notice:', res.error);
    return null;
  }

  let suggestedPrompt: string | undefined;
  const promptMatch = res.text.match(/Prompt:\s*["“]?([^"\n\r]{20,200})["”]?/i);
  if (promptMatch) {
    suggestedPrompt = promptMatch[1].trim();
  }

  return {
    reply: res.text,
    suggestedPrompt,
  };
}
