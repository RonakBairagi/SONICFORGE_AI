import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { runSharedRecommendationService } from '@/lib/companion/recommendation-service';
import type { CompanionFeedbackEntry, TempoPreference } from '@/lib/companion/types';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

const rateBucket = new Map<string, { count: number; resetAt: number }>();

function checkRateLimit(clientKey: string, limit = 25): boolean {
  const now = Date.now();
  const entry = rateBucket.get(clientKey);
  if (!entry || now > entry.resetAt) {
    rateBucket.set(clientKey, { count: 1, resetAt: now + 60_000 });
    return true;
  }
  if (entry.count >= limit) return false;
  entry.count += 1;
  return true;
}

export async function POST(req: NextRequest) {
  const startTime = Date.now();
  const requestId = crypto.randomUUID().slice(0, 8);
  const ip = req.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'local';

  if (!checkRateLimit(ip)) {
    return NextResponse.json(
      {
        error: 'Too many recommendation requests. Please wait a moment before searching again.',
        code: 'RATE_LIMITED',
      },
      { status: 429 }
    );
  }

  try {
    const body = (await req.json()) as {
      query?: string;
      mood?: string;
      language?: string;
      genre?: string;
      tempo?: TempoPreference;
      listeningContext?: string;
      preferredArtist?: string;
      instrumentalOnly?: boolean;
      feedbackHistory?: CompanionFeedbackEntry[];
    };

    const query = typeof body.query === 'string' ? body.query.trim().slice(0, 500) : '';
    const mood = typeof body.mood === 'string' ? body.mood.trim().slice(0, 80) : '';

    if (!query && !mood && !body.preferredArtist && !body.genre && !body.language) {
      return NextResponse.json(
        {
          error: 'Please describe what you would like to listen to, or pick a mood/language preference.',
          code: 'INVALID_INPUT',
        },
        { status: 400 }
      );
    }

    const result = await runSharedRecommendationService({
      query,
      mood,
      language: typeof body.language === 'string' ? body.language : undefined,
      genre: typeof body.genre === 'string' ? body.genre : undefined,
      tempo: body.tempo,
      listeningContext: typeof body.listeningContext === 'string' ? body.listeningContext : undefined,
      preferredArtist: typeof body.preferredArtist === 'string' ? body.preferredArtist.slice(0, 100) : undefined,
      instrumentalOnly: Boolean(body.instrumentalOnly),
      feedbackHistory: Array.isArray(body.feedbackHistory) ? body.feedbackHistory.slice(0, 50) : [],
      limit: 12,
    });

    console.info(
      `[Companion][${requestId}] tier=${result.safety.tier} lang=${result.preferences?.language || 'none'} results=${result.recommendations.length} elapsedMs=${
        Date.now() - startTime
      }`
    );

    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch (err) {
    console.info(
      `[Companion][${requestId}] error=INTERNAL_ERROR elapsedMs=${Date.now() - startTime}`
    );
    return NextResponse.json(
      {
        error: err instanceof Error ? err.message : 'Unable to process music companion request.',
        code: 'INTERNAL_ERROR',
      },
      { status: 500 }
    );
  }
}
