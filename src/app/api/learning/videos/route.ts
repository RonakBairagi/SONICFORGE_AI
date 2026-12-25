import { NextRequest, NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

export interface LearningVideoItem {
  videoId: string;
  title: string;
  channelTitle: string;
  description: string;
  thumbnailUrl?: string;
  duration?: string;
  language?: string;
  embeddable: boolean;
  watchUrl: string;
  publishedAt?: string;
}

interface CachedVideoSearchPayload {
  expiresAt: number;
  queryUsed: string;
  videos: LearningVideoItem[];
  fallbackSearchUrl: string;
}

const VIDEO_SEARCH_CACHE = new Map<string, CachedVideoSearchPayload>();
const CACHE_TTL_MS = 5 * 60 * 1000;

function getYouTubeDataApiKey(): string | null {
  const key = (
    process.env.YOUTUBE_DATA_API_KEY ||
    process.env.YOUTUBE_API_KEY ||
    process.env.GOOGLE_YOUTUBE_API_KEY
  )?.trim();
  return key || null;
}

function parseIsoDuration(iso?: string): string | undefined {
  if (!iso) return undefined;
  const match = iso.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!match) return undefined;
  const h = Number(match[1] || 0);
  const m = Number(match[2] || 0);
  const s = Number(match[3] || 0);
  if (h > 0) return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      query?: string;
      difficulty?: string;
      language?: string;
    };

    const rawQuery = (body.query || '').trim().slice(0, 120);
    if (!rawQuery) {
      return NextResponse.json(
        { success: false, error: 'Please enter a music learning topic to search.' },
        { status: 400 }
      );
    }

    const difficulty = (body.difficulty || '').trim().slice(0, 40);
    const language = (body.language || '').trim().slice(0, 40);
    const searchQuery = [
      rawQuery,
      difficulty && difficulty !== 'Any' ? difficulty : '',
      language && language !== 'Any' ? `${language} tutorial` : 'music lesson tutorial',
    ]
      .filter(Boolean)
      .join(' ')
      .trim();

    const cacheKey = searchQuery.toLowerCase();
    const cached = VIDEO_SEARCH_CACHE.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return NextResponse.json({
        success: true,
        apiConfigured: true,
        cached: true,
        provider: 'youtube_data_api_v3',
        queryUsed: cached.queryUsed,
        videos: cached.videos,
        fallbackSearchUrl: cached.fallbackSearchUrl,
      });
    }

    const apiKey = getYouTubeDataApiKey();
    const fallbackSearchUrl = `https://www.youtube.com/results?search_query=${encodeURIComponent(searchQuery)}`;

    if (!apiKey) {
      return NextResponse.json({
        success: true,
        apiConfigured: false,
        provider: 'youtube_data_api_v3',
        queryUsed: searchQuery,
        videos: [] as LearningVideoItem[],
        fallbackSearchUrl,
        notice:
          'YOUTUBE_DATA_API_KEY is not configured on the server yet, so inline video metadata could not be fetched. Use the official YouTube Search link below or configure YOUTUBE_DATA_API_KEY in .env.local / Vercel.',
      });
    }

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8500);

    try {
      const searchUrl = new URL('https://www.googleapis.com/youtube/v3/search');
      searchUrl.searchParams.set('part', 'snippet');
      searchUrl.searchParams.set('type', 'video');
      searchUrl.searchParams.set('maxResults', '8');
      searchUrl.searchParams.set('safeSearch', 'strict');
      searchUrl.searchParams.set('q', searchQuery);
      searchUrl.searchParams.set('key', apiKey);

      const sRes = await fetch(searchUrl.toString(), { signal: controller.signal, cache: 'no-store' });
      if (!sRes.ok) {
        const errText = await sRes.text().catch(() => '');
        const cleanErr = errText.replace(/AIza[0-9A-Za-z_-]+/g, '[REDACTED]').slice(0, 180);
        const quotaMsg =
          sRes.status === 403 || sRes.status === 429
            ? 'YouTube Data API v3 quota reached or API restriction blocked the call. Check YOUTUBE_DATA_API_KEY quota/restrictions in Google Cloud Console, or open the official YouTube Search link.'
            : `YouTube Data API v3 returned HTTP ${sRes.status}. ${cleanErr}`;

        return NextResponse.json(
          {
            success: false,
            apiConfigured: true,
            error: quotaMsg,
            fallbackSearchUrl,
          },
          { status: sRes.status >= 400 && sRes.status < 500 ? sRes.status : 502 }
        );
      }

      const sData = (await sRes.json()) as {
        items?: Array<{ id?: { videoId?: string }; snippet?: Record<string, unknown> }>;
      };

      const videoIds = (sData.items || [])
        .map((it) => it.id?.videoId)
        .filter((id): id is string => Boolean(id));

      if (videoIds.length === 0) {
        return NextResponse.json({
          success: true,
          apiConfigured: true,
          provider: 'youtube_data_api_v3',
          queryUsed: searchQuery,
          videos: [],
          fallbackSearchUrl,
        });
      }

      const detailsUrl = new URL('https://www.googleapis.com/youtube/v3/videos');
      detailsUrl.searchParams.set('part', 'snippet,contentDetails,status');
      detailsUrl.searchParams.set('id', videoIds.join(','));
      detailsUrl.searchParams.set('key', apiKey);

      const dRes = await fetch(detailsUrl.toString(), { signal: controller.signal, cache: 'no-store' });
      const dData = dRes.ok
        ? ((await dRes.json()) as {
            items?: Array<{
              id?: string;
              snippet?: {
                title?: string;
                channelTitle?: string;
                description?: string;
                publishedAt?: string;
                defaultAudioLanguage?: string;
                thumbnails?: { medium?: { url?: string }; high?: { url?: string } };
              };
              contentDetails?: { duration?: string; contentRating?: { ytRating?: string } };
              status?: { embeddable?: boolean; privacyStatus?: string };
            }>;
          })
        : { items: [] };

      const videos: LearningVideoItem[] = (dData.items || [])
        .filter((v) => v.id && v.status?.privacyStatus !== 'private')
        .map((v) => {
          const isAgeRestricted = v.contentDetails?.contentRating?.ytRating === 'ytAgeRestricted';
          const canEmbed = Boolean(v.status?.embeddable) && !isAgeRestricted;
          return {
            videoId: v.id!,
            title: v.snippet?.title || 'Untitled Video',
            channelTitle: v.snippet?.channelTitle || 'Creator',
            description: (v.snippet?.description || '').slice(0, 180),
            thumbnailUrl: v.snippet?.thumbnails?.medium?.url || v.snippet?.thumbnails?.high?.url,
            duration: parseIsoDuration(v.contentDetails?.duration),
            language: v.snippet?.defaultAudioLanguage || undefined,
            embeddable: canEmbed,
            watchUrl: `https://www.youtube.com/watch?v=${encodeURIComponent(v.id!)}`,
            publishedAt: v.snippet?.publishedAt,
          };
        });

      VIDEO_SEARCH_CACHE.set(cacheKey, {
        expiresAt: Date.now() + CACHE_TTL_MS,
        queryUsed: searchQuery,
        videos,
        fallbackSearchUrl,
      });

      return NextResponse.json({
        success: true,
        apiConfigured: true,
        cached: false,
        provider: 'youtube_data_api_v3',
        queryUsed: searchQuery,
        videos,
        fallbackSearchUrl,
      });
    } finally {
      clearTimeout(timer);
    }
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return NextResponse.json(
      {
        success: false,
        error: isAbort
          ? 'YouTube search request timed out.'
          : err instanceof Error
            ? err.message
            : 'Unable to query YouTube Data API right now.',
      },
      { status: isAbort ? 504 : 500 }
    );
  }
}
