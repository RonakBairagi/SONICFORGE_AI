import { NextRequest, NextResponse } from 'next/server';
import { Buffer } from 'buffer';
import crypto from 'crypto';
import { logProviderEvent } from '@/lib/elevenlabs';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

export async function POST(req: NextRequest) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), 20000);
  const startTime = Date.now();
  const requestId = crypto.randomUUID().slice(0, 8);

  try {
    const body = await req.json();
    const { text, speaker = 'astra', lang = 'en' } = body;

    const apiKey = (
      process.env.RIME_TTS_API_KEY ||
      process.env.RIMETTS_API_KEY ||
      process.env.RIME_API_KEY
    )?.trim();
    if (!apiKey) {
      clearTimeout(timeoutId);
      return NextResponse.json(
        {
          error:
            'Rime TTS API key is not configured on the server. Please check your Vercel environment variables (RIME_TTS_API_KEY or RIMETTS_API_KEY).',
          code: 'MISSING_API_KEY',
        },
        { status: 500 }
      );
    }

    if (!text || typeof text !== 'string' || text.trim().length === 0) {
      clearTimeout(timeoutId);
      return NextResponse.json(
        { error: 'Speech synthesis text is required.', code: 'INVALID_TEXT' },
        { status: 400 }
      );
    }

    const response = await fetch('https://coda.api.rime.ai/', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'audio/mp3',
      },
      body: JSON.stringify({
        text: text.trim(),
        speaker: speaker || 'astra',
        lang: lang || 'en',
      }),
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    if (!response.ok) {
      const errorText = await response.text();
      logProviderEvent({
        requestId,
        route: '/api/voice/speak',
        provider: 'rime_tts',
        status: response.status,
        elapsedMs: Date.now() - startTime,
        code: 'RIME_ERROR',
      });
      return NextResponse.json(
        {
          error: `Rime TTS API returned status ${response.status}: ${errorText.substring(0, 200)}`,
          code: 'RIME_ERROR',
        },
        { status: response.status }
      );
    }

    const audioBuffer = await response.arrayBuffer();
    if (!audioBuffer || audioBuffer.byteLength === 0) {
      return NextResponse.json(
        { error: 'Rime TTS returned an empty audio stream.', code: 'EMPTY_AUDIO' },
        { status: 502 }
      );
    }

    const base64Audio = Buffer.from(audioBuffer).toString('base64');
    const audioDataUrl = `data:audio/mpeg;base64,${base64Audio}`;

    logProviderEvent({
      requestId,
      route: '/api/voice/speak',
      provider: 'rime_tts',
      status: 200,
      elapsedMs: Date.now() - startTime,
    });

    return NextResponse.json({
      success: true,
      audioUrl: audioDataUrl,
      speaker,
      byteSize: audioBuffer.byteLength,
    });
  } catch (error: unknown) {
    clearTimeout(timeoutId);
    const message = error instanceof Error ? error.message : 'Unknown server error';
    const isAbort = error instanceof Error && error.name === 'AbortError';

    logProviderEvent({
      requestId,
      route: '/api/voice/speak',
      provider: 'rime_tts',
      status: isAbort ? 504 : 500,
      elapsedMs: Date.now() - startTime,
      code: isAbort ? 'TIMEOUT' : 'INTERNAL_ERROR',
    });

    return NextResponse.json(
      {
        error: isAbort ? 'Rime voice synthesis timed out after 20s.' : `Rime voice synthesis failed: ${message}`,
        code: isAbort ? 'TIMEOUT' : 'INTERNAL_ERROR',
      },
      { status: isAbort ? 504 : 500 }
    );
  }
}
