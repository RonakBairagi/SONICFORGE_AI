import { NextRequest } from 'next/server';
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
  const timeoutId = setTimeout(() => controller.abort(), 90000);
  const startTime = Date.now();
  const requestId = crypto.randomUUID().slice(0, 8);

  try {
    const body = await req.json();
    const {
      prompt,
      genre,
      mood,
      instrumentation,
      tempo,
      creationMode = 'full_song',
      lyrics,
      vocalStyle,
      vocalGender,
      durationMs = 30000,
    } = body;

    const apiKey = getElevenLabsApiKey();
    if (!apiKey) {
      clearTimeout(timeoutId);
      return new Response(JSON.stringify({ error: 'Missing ElevenLabs API key', code: 'MISSING_API_KEY' }), {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const isInstrumental = creationMode === 'instrumental';
    let enhancedPrompt = prompt ? String(prompt).trim() : 'Upbeat energetic soundtrack';
    const attributes: string[] = [];
    if (genre) attributes.push(`Genre: ${genre}`);
    if (mood) attributes.push(`Mood: ${mood}`);
    if (tempo) attributes.push(`Tempo: ${tempo}`);
    if (instrumentation && Array.isArray(instrumentation) && instrumentation.length > 0) {
      attributes.push(`Instruments: ${instrumentation.join(', ')}`);
    }

    if (!isInstrumental) {
      attributes.push(`Vocals: ${vocalStyle || 'Singing'}`);
      if (vocalGender) attributes.push(`Vocalist: ${vocalGender}`);
      if (lyrics && String(lyrics).trim()) {
        enhancedPrompt = `${enhancedPrompt}\nLyrics:\n${String(lyrics).trim()}`;
      }
    }

    if (attributes.length > 0) {
      enhancedPrompt = `${enhancedPrompt}\n[${attributes.join(' | ')}]`;
    }

    const clampedDuration = Math.max(5000, Math.min(180000, Number(durationMs) || 30000));

    const streamRes = await fetch('https://api.elevenlabs.io/v1/music/stream', {
      method: 'POST',
      headers: {
        'xi-api-key': apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        prompt: enhancedPrompt.slice(0, 4100),
        music_length_ms: clampedDuration,
        force_instrumental: isInstrumental,
        model_id: 'music_v2_5',
      }),
      signal: controller.signal,
    });

    clearTimeout(timeoutId);

    if (!streamRes.ok) {
      const errText = await streamRes.text();
      const parsedErr = parseElevenLabsError(streamRes.status, errText);
      logProviderEvent({
        requestId,
        route: '/api/music/stream',
        provider: 'elevenlabs_music_stream',
        status: streamRes.status,
        elapsedMs: Date.now() - startTime,
        code: parsedErr.code,
      });
      return new Response(
        JSON.stringify({ error: parsedErr.message, code: parsedErr.code }),
        {
          status: parsedErr.status,
          headers: { 'Content-Type': 'application/json' },
        }
      );
    }

    logProviderEvent({
      requestId,
      route: '/api/music/stream',
      provider: 'elevenlabs_music_stream',
      status: 200,
      elapsedMs: Date.now() - startTime,
    });

    return new Response(streamRes.body, {
      status: 200,
      headers: {
        'Content-Type': streamRes.headers.get('content-type') || 'audio/mpeg',
        'Cache-Control': 'no-cache',
      },
    });
  } catch (err: unknown) {
    clearTimeout(timeoutId);
    const message = err instanceof Error ? err.message : 'Streaming error';
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return new Response(
      JSON.stringify({
        error: isAbort ? 'Music stream timed out after 90s.' : message,
        code: isAbort ? 'TIMEOUT' : 'INTERNAL_ERROR',
      }),
      {
        status: isAbort ? 504 : 500,
        headers: { 'Content-Type': 'application/json' },
      }
    );
  }
}
