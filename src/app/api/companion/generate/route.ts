import { NextRequest, NextResponse } from 'next/server';
import { Buffer } from 'buffer';
import crypto from 'crypto';
import {
  getElevenLabsApiKey,
  parseElevenLabsError,
  logProviderEvent,
} from '@/lib/elevenlabs';
import { assessSafetyAndSupport } from '@/lib/companion/wellbeing-safety';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Dedicated adapter route for the Wellbeing Companion's optional original music generation.
 * Kept logically separate from /api/music/generate so AI Music Studio behavior stays untouched.
 * Never fabricates audio when a provider is unavailable or quota-exhausted.
 */
export async function POST(req: NextRequest) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 75000);
  const startTime = Date.now();
  const requestId = crypto.randomUUID().slice(0, 8);

  try {
    const body = (await req.json()) as {
      mood?: string;
      genre?: string;
      language?: string;
      tempo?: string;
      instrumentalOnly?: boolean;
      durationSec?: number;
      theme?: string;
      lyrics?: string;
    };

    const theme = typeof body.theme === 'string' ? body.theme.trim().slice(0, 400) : '';
    const lyrics = typeof body.lyrics === 'string' ? body.lyrics.trim().slice(0, 1500) : '';
    const mood = typeof body.mood === 'string' ? body.mood.trim().slice(0, 80) : 'Calm & Peaceful';
    const genre = typeof body.genre === 'string' ? body.genre.trim().slice(0, 80) : 'Acoustic';
    const language = typeof body.language === 'string' ? body.language.trim().slice(0, 60) : 'English';
    const tempo = typeof body.tempo === 'string' ? body.tempo.trim().slice(0, 40) : 'medium';
    const instrumentalOnly = Boolean(body.instrumentalOnly);
    const durationMs = Math.max(5000, Math.min(60000, (Number(body.durationSec) || 20) * 1000));

    // Safety check before generating anything
    const safety = assessSafetyAndSupport(`${theme} ${lyrics}`, mood);
    if (safety.prioritizeCrisisHelp) {
      clearTimeout(timeoutId);
      return NextResponse.json(
        {
          error: 'Please prioritise connecting with human support right now.',
          code: 'CRISIS_SUPPORT_PRIORITY',
          safety,
        },
        { status: 200 }
      );
    }

    if (!theme && !lyrics) {
      clearTimeout(timeoutId);
      return NextResponse.json(
        { error: 'Please describe the musical theme or mood you want to create.', code: 'INVALID_INPUT' },
        { status: 400 }
      );
    }

    const apiKey = getElevenLabsApiKey();
    if (!apiKey) {
      clearTimeout(timeoutId);
      return NextResponse.json(
        {
          error:
            'Music generation provider (ELEVENLABS_API_KEY) is not configured on the server. Catalogue recommendations remain fully available.',
          code: 'PROVIDER_UNCONFIGURED',
        },
        { status: 503 }
      );
    }

    const styleNotes = [
      `Mood: ${mood}`,
      `Cultural style / Genre: ${genre}`,
      `Tempo: ${tempo}`,
      language && language !== 'Any' ? `Language: ${language}` : '',
      instrumentalOnly
        ? 'Pure instrumental acoustic arrangement with natural dynamics, no vocals'
        : 'Expressive natural vocal phrasing with warm instrumentation',
    ]
      .filter(Boolean)
      .join(' | ');

    const promptText = lyrics
      ? `${theme || mood}\n\nLyrics:\n${lyrics}\n[Arrangement: ${styleNotes}]`
      : `${theme || `Gentle ${genre} piece for ${mood}`}\n[Arrangement: ${styleNotes}]`;

    // Attempt ElevenLabs Music API (/v1/music)
    const musicModels = ['music_v2_5', 'music_v2', 'music_v1'];
    let response: Response | null = null;
    let usedModel = musicModels[0];
    let errorText = '';

    for (const model of musicModels) {
      usedModel = model;
      response = await fetch('https://api.elevenlabs.io/v1/music', {
        method: 'POST',
        headers: {
          'xi-api-key': apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model_id: model,
          prompt: promptText.slice(0, 4100),
          music_length_ms: durationMs,
          force_instrumental: instrumentalOnly,
        }),
        signal: controller.signal,
      });

      if (response.ok) break;
      errorText = await response.text();
      const isModelIssue =
        (response.status === 400 || response.status === 422) &&
        (errorText.includes('model_id') || errorText.includes(model));
      if (!isModelIssue) break;
    }

    if (response && response.ok) {
      clearTimeout(timeoutId);
      const buffer = await response.arrayBuffer();
      if (!buffer || buffer.byteLength === 0) {
        return NextResponse.json(
          { error: 'Music provider returned an empty audio stream.', code: 'EMPTY_AUDIO' },
          { status: 502 }
        );
      }

      const contentType = response.headers.get('content-type') || 'audio/mpeg';
      const audioUrl = `data:${contentType.split(';')[0]};base64,${Buffer.from(buffer).toString('base64')}`;

      logProviderEvent({
        requestId,
        route: '/api/companion/generate',
        provider: 'elevenlabs_music',
        status: 200,
        elapsedMs: Date.now() - startTime,
        modelId: usedModel,
      });

      return NextResponse.json({
        success: true,
        audioUrl,
        durationMs,
        modelId: usedModel,
        provider: 'elevenlabs',
        engineTier: 'elevenlabs_music',
        generationTimeSeconds: Number(((Date.now() - startTime) / 1000).toFixed(2)),
      });
    }

    const parsedMusicErr = parseElevenLabsError(response ? response.status : 502, errorText);

    // On free-tier accounts, /v1/music returns 402 paid_plan_required.
    // Sound Generation only produces short instrumental/ambient textures (<= 15s) and cannot sing full lyrics.
    if (parsedMusicErr.isPaidPlanRequired && !parsedMusicErr.isQuotaExceeded) {
      if (!instrumentalOnly) {
        clearTimeout(timeoutId);
        return NextResponse.json(
          {
            error:
              'Full sung vocal composition requires an ElevenLabs Music-enabled plan (/v1/music returned paid_plan_required). Switch to "Instrumental Only" if your account has Sound Generation credits, or enjoy the real catalogue recommendations above.',
            code: 'VOCAL_GENERATION_REQUIRES_PAID_PLAN',
          },
          { status: 402 }
        );
      }

      const sfxSeconds = Math.max(3, Math.min(15, Math.round(durationMs / 1000)));
      const sfxPrompt = `Gentle instrumental ${genre}, ${mood} mood, ${tempo} tempo: ${theme || 'calm acoustic meditation'}`.slice(0, 420);

      const sfxRes = await fetch('https://api.elevenlabs.io/v1/sound-generation', {
        method: 'POST',
        headers: {
          'xi-api-key': apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          text: sfxPrompt,
          duration_seconds: sfxSeconds,
          prompt_influence: 0.4,
          model_id: 'eleven_text_to_sound_v3',
        }),
        signal: controller.signal,
      });

      if (sfxRes.ok) {
        clearTimeout(timeoutId);
        const sfxBuf = await sfxRes.arrayBuffer();
        if (!sfxBuf || sfxBuf.byteLength === 0) {
          return NextResponse.json(
            { error: 'Audio engine returned empty bytes.', code: 'EMPTY_AUDIO' },
            { status: 502 }
          );
        }
        const audioUrl = `data:audio/mpeg;base64,${Buffer.from(sfxBuf).toString('base64')}`;
        logProviderEvent({
          requestId,
          route: '/api/companion/generate',
          provider: 'elevenlabs_sfx_instrumental',
          status: 200,
          elapsedMs: Date.now() - startTime,
          modelId: 'eleven_text_to_sound_v3',
        });

        return NextResponse.json({
          success: true,
          audioUrl,
          durationMs: sfxSeconds * 1000,
          modelId: 'eleven_text_to_sound_v3',
          provider: 'elevenlabs',
          engineTier: 'free_tier_instrumental_fallback',
          note: 'Generated as a short instrumental texture using ElevenLabs Sound Generation (Free Tier compatible).',
          generationTimeSeconds: Number(((Date.now() - startTime) / 1000).toFixed(2)),
        });
      }

      const sfxErrText = await sfxRes.text();
      const parsedSfxErr = parseElevenLabsError(sfxRes.status, sfxErrText);
      clearTimeout(timeoutId);
      logProviderEvent({
        requestId,
        route: '/api/companion/generate',
        provider: 'elevenlabs_sfx_instrumental',
        status: parsedSfxErr.status,
        elapsedMs: Date.now() - startTime,
        code: parsedSfxErr.code,
      });

      return NextResponse.json(
        { error: parsedSfxErr.message, code: parsedSfxErr.code },
        { status: parsedSfxErr.status }
      );
    }

    clearTimeout(timeoutId);
    return NextResponse.json(
      { error: parsedMusicErr.message, code: parsedMusicErr.code },
      { status: parsedMusicErr.status }
    );
  } catch (err) {
    clearTimeout(timeoutId);
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return NextResponse.json(
      {
        error: isAbort
          ? 'Music generation timed out after 75s.'
          : err instanceof Error
          ? err.message
          : 'Generation failed.',
        code: isAbort ? 'TIMEOUT' : 'INTERNAL_ERROR',
      },
      { status: isAbort ? 504 : 500 }
    );
  }
}
