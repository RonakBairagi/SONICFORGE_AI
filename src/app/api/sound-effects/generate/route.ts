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

export async function POST(req: NextRequest) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 30000);
  const startTime = Date.now();
  const requestId = crypto.randomUUID().slice(0, 8);

  try {
    const body = await req.json();
    const {
      prompt,
      duration_seconds = 4.0,
      prompt_influence = 0.3,
      loop = false,
    } = body;

    const apiKey = getElevenLabsApiKey();
    if (!apiKey) {
      clearTimeout(timeoutId);
      return NextResponse.json(
        {
          error: 'ElevenLabs API key is not configured on the server. Please add ELEVENLABS_API_KEY in your settings.',
          code: 'MISSING_API_KEY',
        },
        { status: 500 }
      );
    }

    if (!prompt || typeof prompt !== 'string' || prompt.trim().length === 0) {
      clearTimeout(timeoutId);
      return NextResponse.json(
        { error: 'Sound effect description prompt is required.', code: 'INVALID_PROMPT' },
        { status: 400 }
      );
    }

    const clampedDuration = Math.max(0.5, Math.min(30.0, Number(duration_seconds) || 4.0));
    const clampedInfluence = Math.max(0.0, Math.min(1.0, Number(prompt_influence) || 0.3));

    const models = ['eleven_text_to_sound_v3', 'eleven_text_to_sound_v2'];
    let response: Response | null = null;
    let usedModel = models[0];
    let errorText = '';

    for (const candidateModel of models) {
      usedModel = candidateModel;
      response = await fetch('https://api.elevenlabs.io/v1/sound-generation', {
        method: 'POST',
        headers: {
          'xi-api-key': apiKey,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          text: prompt.trim(),
          duration_seconds: clampedDuration,
          prompt_influence: clampedInfluence,
          loop: Boolean(loop),
          model_id: candidateModel,
        }),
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

    clearTimeout(timeoutId);

    if (!response) {
      throw new Error('No response received from ElevenLabs Sound Generation API');
    }

    if (!response.ok) {
      const parsedErr = parseElevenLabsError(response.status, errorText);
      logProviderEvent({
        requestId,
        route: '/api/sound-effects/generate',
        provider: 'elevenlabs_sfx',
        status: response.status,
        elapsedMs: Date.now() - startTime,
        modelId: usedModel,
        code: parsedErr.code,
      });

      return NextResponse.json(
        {
          error: parsedErr.message,
          code: parsedErr.code,
          rawStatus: response.status,
        },
        { status: parsedErr.status }
      );
    }

    const audioBuffer = await response.arrayBuffer();
    if (!audioBuffer || audioBuffer.byteLength === 0) {
      return NextResponse.json(
        { error: 'ElevenLabs returned an empty sound effect audio file.', code: 'EMPTY_AUDIO' },
        { status: 502 }
      );
    }

    const contentType = response.headers.get('content-type') || 'audio/mpeg';
    const base64Audio = Buffer.from(audioBuffer).toString('base64');
    const audioDataUrl = `data:${contentType.split(';')[0]};base64,${base64Audio}`;
    const generationDuration = (Date.now() - startTime) / 1000;

    logProviderEvent({
      requestId,
      route: '/api/sound-effects/generate',
      provider: 'elevenlabs_sfx',
      status: 200,
      elapsedMs: Date.now() - startTime,
      modelId: usedModel,
    });

    return NextResponse.json({
      success: true,
      audioUrl: audioDataUrl,
      durationSeconds: clampedDuration,
      promptInfluence: clampedInfluence,
      loop: Boolean(loop),
      modelId: usedModel,
      provider: 'elevenlabs',
      byteSize: audioBuffer.byteLength,
      generationTimeSeconds: Number(generationDuration.toFixed(2)),
    });
  } catch (error: unknown) {
    clearTimeout(timeoutId);
    const message = error instanceof Error ? error.message : 'Unknown server error';
    const isAbort = error instanceof Error && error.name === 'AbortError';

    logProviderEvent({
      requestId,
      route: '/api/sound-effects/generate',
      provider: 'elevenlabs_sfx',
      status: isAbort ? 504 : 500,
      elapsedMs: Date.now() - startTime,
      code: isAbort ? 'TIMEOUT' : 'INTERNAL_ERROR',
    });

    return NextResponse.json(
      {
        error: isAbort
          ? 'Sound effect generation timed out after 30s. Please try again with a shorter duration.'
          : `Sound effects generation failed: ${message}`,
        code: isAbort ? 'TIMEOUT' : 'INTERNAL_ERROR',
      },
      { status: isAbort ? 504 : 500 }
    );
  }
}
