import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { assessSafetyAndSupport } from '@/lib/companion/wellbeing-safety';
import { extractMusicPreferences } from '@/lib/companion/preference-extractor';
import { searchGlobalCatalog } from '@/lib/companion/catalog-providers';
import { rankCatalogTracks } from '@/lib/companion/ranker';
import { CompanionFeedbackEntry, TempoPreference } from '@/lib/companion/types';

export const dynamic = 'force-dynamic';
export const maxDuration = 30;

// Simple in-memory per-IP rate limit (25 requests per minute)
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

    // 1. Evaluate safety & wellbeing support tier first (never logs raw disclosure text)
    const safety = assessSafetyAndSupport(query, mood);

    if (safety.prioritizeCrisisHelp) {
      console.info(
        `[Companion][${requestId}] tier=${safety.tier} elapsedMs=${Date.now() - startTime}`
      );
      return NextResponse.json({
        success: true,
        safety,
        preferences: null,
        recommendations: [],
        providerStatuses: [],
      });
    }

    // 2. Extract transparent musical preferences
    const preferences = extractMusicPreferences({
      query,
      explicitMood: mood,
      explicitLanguage: typeof body.language === 'string' ? body.language : undefined,
      explicitGenre: typeof body.genre === 'string' ? body.genre : undefined,
      explicitTempo: body.tempo,
      explicitContext: typeof body.listeningContext === 'string' ? body.listeningContext : undefined,
      explicitArtist: typeof body.preferredArtist === 'string' ? body.preferredArtist.slice(0, 100) : undefined,
      instrumentalOnly: Boolean(body.instrumentalOnly),
    });

    // 3. Query real multi-provider catalogue adapters
    const { tracks, providerStatuses } = await searchGlobalCatalog(preferences);

    // 4. Rank tracks transparently using explicit preferences + session feedback
    const feedbackHistory = Array.isArray(body.feedbackHistory)
      ? body.feedbackHistory.slice(0, 50)
      : [];
    const recommendations = rankCatalogTracks(tracks, preferences, feedbackHistory).slice(0, 12);

    console.info(
      `[Companion][${requestId}] tier=${safety.tier} lang=${preferences.language} results=${recommendations.length} elapsedMs=${
        Date.now() - startTime
      }`
    );

    return NextResponse.json({
      success: true,
      safety,
      preferences,
      recommendations,
      providerStatuses,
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
