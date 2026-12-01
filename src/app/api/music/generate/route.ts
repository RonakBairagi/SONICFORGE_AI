import { NextRequest, NextResponse } from 'next/server';
import { Buffer } from 'buffer';
import crypto from 'crypto';
import {
  getElevenLabsApiKey,
  parseElevenLabsError,
  logProviderEvent,
} from '@/lib/elevenlabs';

export const dynamic = 'force-dynamic';
export const maxDuration = 60;

/**
 * Helper to condense prompts for the ElevenLabs Sound Generation fallback engine.
 * Strict requirement: text must be <= 440 characters to avoid HTTP 400 text_too_long.
 */
function buildAcousticFallbackPrompt(params: {
  title?: string;
  genre?: string;
  mood?: string;
  tempo?: string;
  instrumentation?: string[];
  vocalStyle?: string;
  vocalGender?: string;
  language?: string;
  lyrics?: string;
  prompt: string;
  isInstrumental: boolean;
}): string {
  const {
    title,
    genre = 'Modern Pop',
    mood = 'Uplifting',
    tempo = '120 BPM',
    instrumentation = [],
    vocalStyle = 'Melodic singing vocals',
    vocalGender = 'Female vocals',
    language = 'English',
    lyrics,
    prompt,
    isInstrumental,
  } = params;

  const instrumentsStr =
    Array.isArray(instrumentation) && instrumentation.length > 0
      ? instrumentation.slice(0, 3).join(', ')
      : 'piano, synthesizers, and drums';

  const concept = (prompt || title || 'original melodic track').trim();

  if (isInstrumental) {
    const base = `Instrumental music: ${genre}, ${mood}, ${tempo}. Arrangement featuring ${instrumentsStr}. Concept: ${concept}.`;
    return base.length > 420 ? base.substring(0, 417) + '...' : base;
  }

  let lyricHook = '';
  if (lyrics && lyrics.trim()) {
    const cleanLines = lyrics
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.length > 0 && !l.startsWith('[') && !l.endsWith(']'));
    if (cleanLines.length > 0) {
      lyricHook = cleanLines.slice(0, 2).join(' / ');
      if (lyricHook.length > 80) lyricHook = lyricHook.substring(0, 77) + '...';
    }
  }

  const vocalInfo = `${vocalStyle} (${vocalGender}${language && language !== 'English' ? `, ${language}` : ''})`;
  let combined = `Full song with singing vocals: ${genre}, ${mood}, ${tempo}. Concept: ${concept}. Vocals: ${vocalInfo}.`;
  if (lyricHook) {
    combined += ` Singing lyrics: "${lyricHook}".`;
  }
  combined += ` Instruments: ${instrumentsStr}.`;

  if (combined.length > 420) {
    return combined.substring(0, 417) + '...';
  }
  return combined;
}

/**
 * Normalizes UI composition plan chunks into ElevenLabs /v1/music official schema.
 */
function normalizeCompositionPlan(
  rawPlan: Record<string, unknown>,
  fallbackStyle: string
): Record<string, unknown> {
  const rawSections = Array.isArray(rawPlan.sections) ? rawPlan.sections : [];
  const normalizedSections = rawSections.map((sec: Record<string, unknown>, index: number) => {
    if (typeof sec.section_name === 'string') {
      return sec;
    }
    const sectionName = typeof sec.name === 'string' && sec.name.trim() ? sec.name.trim() : `Section ${index + 1}`;
    const styleStr = typeof sec.style === 'string' && sec.style.trim() ? sec.style.trim() : fallbackStyle;
    const lyricsStr = typeof sec.lyrics === 'string' ? sec.lyrics : '';
    const lines = lyricsStr
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);
    const durationMs = Math.max(3000, Math.min(120000, Number(sec.duration_ms) || 5000));

    return {
      section_name: sectionName,
      duration_ms: durationMs,
      positive_local_styles: styleStr
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      negative_local_styles: [],
      lines,
    };
  });

  return {
    positive_global_styles: Array.isArray(rawPlan.positive_global_styles)
      ? rawPlan.positive_global_styles
      : fallbackStyle
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
    negative_global_styles: Array.isArray(rawPlan.negative_global_styles)
      ? rawPlan.negative_global_styles
      : [],
    sections: normalizedSections,
  };
}

export async function POST(req: NextRequest) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 90000);
  const startTime = Date.now();
  const requestId = crypto.randomUUID().slice(0, 8);

  try {
    const body = await req.json();
    const {
      title,
      prompt,
      genre = 'Synthpop / Modern Pop',
      mood = 'Euphoric & Energetic',
      instrumentation = [],
      tempo = '124 BPM',
      creationMode = 'full_song',
      lyrics,
      vocalStyle = 'Soaring & Anthemic',
      vocalGender = 'Female Vocals (Soprano / Warm)',
      language = 'English',
      durationMs = 30000,
      additionalInstructions,
      compositionPlan,
    } = body;

    const apiKey = getElevenLabsApiKey();
    if (!apiKey) {
      clearTimeout(timeoutId);
      logProviderEvent({
        requestId,
        route: '/api/music/generate',
        provider: 'elevenlabs',
        status: 500,
        elapsedMs: Date.now() - startTime,
        code: 'MISSING_API_KEY',
      });
      return NextResponse.json(
        {
          error: 'ElevenLabs API key is not configured on the server. Please add ELEVENLABS_API_KEY in your deployment environment.',
          code: 'MISSING_API_KEY',
        },
        { status: 500 }
      );
    }

    const effectivePrompt = (prompt || title || (lyrics ? `Song with lyrics: ${String(lyrics).substring(0, 60)}` : '')).trim();
    if (!effectivePrompt) {
      clearTimeout(timeoutId);
      return NextResponse.json(
        { error: 'A song concept, title, or lyrics must be provided.', code: 'INVALID_PROMPT' },
        { status: 400 }
      );
    }

    const isInstrumental = creationMode === 'instrumental';

    let enhancedPrompt = effectivePrompt;
    const attributes: string[] = [];
    if (genre) attributes.push(`Genre: ${genre}`);
    if (mood) attributes.push(`Mood: ${mood}`);
    if (tempo) attributes.push(`Tempo: ${tempo}`);
    if (instrumentation && Array.isArray(instrumentation) && instrumentation.length > 0) {
      attributes.push(`Instrumentation: ${instrumentation.join(', ')}`);
    }

    if (!isInstrumental) {
      attributes.push(`Vocal delivery: ${vocalStyle}`);
      attributes.push(`Vocalist: ${vocalGender}`);
      if (language && language !== 'English') attributes.push(`Language: ${language}`);
      if (lyrics && String(lyrics).trim()) {
        enhancedPrompt = `${enhancedPrompt}\n\nSong Lyrics:\n${String(lyrics).trim()}`;
      } else {
        enhancedPrompt = `${enhancedPrompt}. Include complete singing vocal melodies and lyrics throughout the arrangement.`;
      }
    } else {
      attributes.push('Pure instrumental arrangement, absolutely no vocals');
    }

    if (additionalInstructions && String(additionalInstructions).trim()) {
      attributes.push(`Notes: ${String(additionalInstructions).trim()}`);
    }

    if (attributes.length > 0) {
      enhancedPrompt = `${enhancedPrompt}\n[Production Notes: ${attributes.join(' | ')}]`;
    }

    const clampedDuration = Math.max(5000, Math.min(180000, Number(durationMs) || 30000));

    // 1. Attempt Official ElevenLabs Music API (/v1/music) with model fallback
    const musicModels = ['music_v2_5', 'music_v2', 'music_v1'];
    const baseRequestBody: Record<string, unknown> = {};

    if (compositionPlan && typeof compositionPlan === 'object') {
      baseRequestBody.composition_plan = normalizeCompositionPlan(
        compositionPlan as Record<string, unknown>,
        `${genre}, ${mood}`
      );
    } else {
      baseRequestBody.prompt = enhancedPrompt.slice(0, 4100);
      baseRequestBody.music_length_ms = clampedDuration;
      baseRequestBody.force_instrumental = isInstrumental;
    }

    let response: Response | null = null;
    let usedModel = musicModels[0];
    let errorText = '';

    for (const candidateModel of musicModels) {
      usedModel = candidateModel;
      response = await fetch('https://api.elevenlabs.io/v1/music', {
        method: 'POST',
        headers: {
          'xi-api-key': apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ ...baseRequestBody, model_id: candidateModel }),
        signal: controller.signal,
      });

      if (response.ok) {
        break;
      }

      errorText = await response.text();
      const isModelIssue =
        (response.status === 400 || response.status === 422) &&
        (errorText.includes('model_id') || errorText.includes(candidateModel));

      if (!isModelIssue) {
        break;
      }
    }

    if (!response) {
      throw new Error('No response received from ElevenLabs Music API');
    }

    // If Official Music API succeeded
    if (response.ok) {
      clearTimeout(timeoutId);
      const audioBuffer = await response.arrayBuffer();
      if (!audioBuffer || audioBuffer.byteLength === 0) {
        logProviderEvent({
          requestId,
          route: '/api/music/generate',
          provider: 'elevenlabs_music',
          status: 502,
          elapsedMs: Date.now() - startTime,
          modelId: usedModel,
          code: 'EMPTY_AUDIO',
        });
        return NextResponse.json(
          { error: 'ElevenLabs Music API returned an empty audio stream.', code: 'EMPTY_AUDIO' },
          { status: 502 }
        );
      }

      const contentType = response.headers.get('content-type') || 'audio/mpeg';
      const base64Audio = Buffer.from(audioBuffer).toString('base64');
      const audioDataUrl = `data:${contentType.split(';')[0]};base64,${base64Audio}`;
      const elapsedSeconds = Number(((Date.now() - startTime) / 1000).toFixed(2));

      logProviderEvent({
        requestId,
        route: '/api/music/generate',
        provider: 'elevenlabs_music',
        status: 200,
        elapsedMs: Date.now() - startTime,
        modelId: usedModel,
      });

      return NextResponse.json({
        success: true,
        audioUrl: audioDataUrl,
        durationMs: clampedDuration,
        modelId: usedModel,
        provider: 'elevenlabs',
        creationMode,
        title: title || effectivePrompt.split('.')[0].substring(0, 40),
        lyrics: !isInstrumental ? lyrics : undefined,
        genre,
        mood,
        vocalStyle: !isInstrumental ? vocalStyle : undefined,
        vocalGender: !isInstrumental ? vocalGender : undefined,
        byteSize: audioBuffer.byteLength,
        generationTimeSeconds: elapsedSeconds,
        engineTier: 'paid_elevenlabs_music',
      });
    }

    const parsedMusicErr = parseElevenLabsError(response.status, errorText);
    logProviderEvent({
      requestId,
      route: '/api/music/generate',
      provider: 'elevenlabs_music',
      status: response.status,
      elapsedMs: Date.now() - startTime,
      modelId: usedModel,
      code: parsedMusicErr.code,
    });

    // 2. Free-Tier Engine Fallback:
    // When /v1/music is restricted to paid plans (402 paid_plan_required),
    // fall back to /v1/sound-generation and explicitly surface any fallback error.
    if (parsedMusicErr.isPaidPlanRequired && !parsedMusicErr.isQuotaExceeded) {
      const acousticPrompt = buildAcousticFallbackPrompt({
        title,
        genre,
        mood,
        tempo,
        instrumentation,
        vocalStyle,
        vocalGender,
        language,
        lyrics,
        prompt: effectivePrompt,
        isInstrumental,
      });

      const durationSeconds = Math.max(3.0, Math.min(15.0, Math.round(clampedDuration / 1000)));
      const sfxModels = ['eleven_text_to_sound_v3', 'eleven_text_to_sound_v2'];
      let sfxResponse: Response | null = null;
      let usedSfxModel = sfxModels[0];
      let sfxErrorText = '';

      for (const candidateSfxModel of sfxModels) {
        usedSfxModel = candidateSfxModel;
        sfxResponse = await fetch('https://api.elevenlabs.io/v1/sound-generation', {
          method: 'POST',
          headers: {
            'xi-api-key': apiKey,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            text: acousticPrompt,
            duration_seconds: durationSeconds,
            prompt_influence: 0.4,
            model_id: candidateSfxModel,
          }),
          signal: controller.signal,
        });

        if (sfxResponse.ok) {
          break;
        }

        sfxErrorText = await sfxResponse.text();
        const isSfxModelIssue =
          (sfxResponse.status === 400 || sfxResponse.status === 422) &&
          (sfxErrorText.includes('model_id') || sfxErrorText.includes(candidateSfxModel));

        if (!isSfxModelIssue) {
          break;
        }
      }

      if (sfxResponse && sfxResponse.ok) {
        clearTimeout(timeoutId);
        const audioBuffer = await sfxResponse.arrayBuffer();
        if (!audioBuffer || audioBuffer.byteLength === 0) {
          logProviderEvent({
            requestId,
            route: '/api/music/generate',
            provider: 'elevenlabs_sfx_fallback',
            status: 502,
            elapsedMs: Date.now() - startTime,
            modelId: usedSfxModel,
            code: 'EMPTY_AUDIO',
          });
          return NextResponse.json(
            { error: 'ElevenLabs Audio Engine returned empty audio data.', code: 'EMPTY_AUDIO' },
            { status: 502 }
          );
        }

        const contentType = sfxResponse.headers.get('content-type') || 'audio/mpeg';
        const base64Audio = Buffer.from(audioBuffer).toString('base64');
        const audioDataUrl = `data:${contentType.split(';')[0]};base64,${base64Audio}`;
        const elapsedSeconds = Number(((Date.now() - startTime) / 1000).toFixed(2));

        logProviderEvent({
          requestId,
          route: '/api/music/generate',
          provider: 'elevenlabs_sfx_fallback',
          status: 200,
          elapsedMs: Date.now() - startTime,
          modelId: usedSfxModel,
        });

        return NextResponse.json({
          success: true,
          audioUrl: audioDataUrl,
          durationMs: durationSeconds * 1000,
          modelId: usedSfxModel,
          provider: 'elevenlabs',
          creationMode,
          title: title || effectivePrompt.split('.')[0].substring(0, 40),
          lyrics: !isInstrumental ? lyrics : undefined,
          genre,
          mood,
          vocalStyle: !isInstrumental ? vocalStyle : undefined,
          vocalGender: !isInstrumental ? vocalGender : undefined,
          byteSize: audioBuffer.byteLength,
          generationTimeSeconds: elapsedSeconds,
          engineTier: 'free_tier_acoustic_engine',
          note: 'Synthesized with ElevenLabs Audio Engine (Free Tier Compatible)',
        });
      }

      // Surface the REAL fallback failure instead of swallowing it behind the /v1/music 402!
      clearTimeout(timeoutId);
      const parsedSfxErr = parseElevenLabsError(sfxResponse ? sfxResponse.status : 502, sfxErrorText);
      logProviderEvent({
        requestId,
        route: '/api/music/generate',
        provider: 'elevenlabs_sfx_fallback',
        status: parsedSfxErr.status,
        elapsedMs: Date.now() - startTime,
        modelId: usedSfxModel,
        code: parsedSfxErr.code,
      });

      return NextResponse.json(
        {
          error: parsedSfxErr.message,
          code: parsedSfxErr.code,
          rawStatus: sfxResponse?.status ?? 502,
        },
        { status: parsedSfxErr.status }
      );
    }

    clearTimeout(timeoutId);
    return NextResponse.json(
      {
        error: parsedMusicErr.message,
        code: parsedMusicErr.code,
        rawStatus: response.status,
      },
      { status: parsedMusicErr.status }
    );
  } catch (error: unknown) {
    clearTimeout(timeoutId);
    const message = error instanceof Error ? error.message : 'Unknown server error';
    const isAbort = error instanceof Error && error.name === 'AbortError';

    logProviderEvent({
      requestId,
      route: '/api/music/generate',
      provider: 'elevenlabs',
      status: isAbort ? 504 : 500,
      elapsedMs: Date.now() - startTime,
      code: isAbort ? 'TIMEOUT' : 'INTERNAL_ERROR',
    });

    return NextResponse.json(
      {
        error: isAbort
          ? 'Music generation request timed out after 90s. Please retry with a shorter duration.'
          : `Internal music generation error: ${message}`,
        code: isAbort ? 'TIMEOUT' : 'INTERNAL_ERROR',
      },
      { status: isAbort ? 504 : 500 }
    );
  }
}
