import type { UnsplashPhotoAsset, VideoAspectRatio } from './types';

const UNSPLASH_API_BASE = 'https://api.unsplash.com';
const UTM_QUERY = 'utm_source=sonicforge_ai&utm_medium=referral';
const CACHE_TTL_MS = 10 * 60 * 1000; // 10 minutes to respect Unsplash rate limits

interface CachedUnsplashResult {
  expiresAt: number;
  photos: UnsplashPhotoAsset[];
  total: number;
  totalPages: number;
  rateLimitRemaining?: string | null;
}

const searchCache = new Map<string, CachedUnsplashResult>();

export function getUnsplashAccessKey(): string | null {
  const key = process.env.UNSPLASH_ACCESS_KEY?.trim();
  return key && key.length > 8 && !key.startsWith('your_') ? key : null;
}

export function getUnsplashConfigStatus(): {
  configured: boolean;
  secretKeyPresent: boolean;
} {
  const accessKey = getUnsplashAccessKey();
  const secretKey = process.env.UNSPLASH_SECRET_KEY?.trim();
  return {
    configured: Boolean(accessKey),
    secretKeyPresent: Boolean(secretKey && secretKey.length > 8 && !secretKey.startsWith('your_')),
  };
}

export function appendUnsplashUtm(rawUrl: string): string {
  try {
    const parsed = new URL(rawUrl);
    if (!parsed.searchParams.has('utm_source')) {
      parsed.searchParams.set('utm_source', 'sonicforge_ai');
    }
    if (!parsed.searchParams.has('utm_medium')) {
      parsed.searchParams.set('utm_medium', 'referral');
    }
    return parsed.toString();
  } catch {
    return rawUrl.includes('?') ? `${rawUrl}&${UTM_QUERY}` : `${rawUrl}?${UTM_QUERY}`;
  }
}

export function isTrustedUnsplashDownloadLocation(rawUrl: string): boolean {
  try {
    const parsed = new URL(rawUrl);
    return (
      parsed.protocol === 'https:' &&
      (parsed.hostname === 'api.unsplash.com' || parsed.hostname === 'unsplash.com')
    );
  } catch {
    return false;
  }
}

interface UnsplashApiPhoto {
  id: string;
  width: number;
  height: number;
  color?: string | null;
  description?: string | null;
  alt_description?: string | null;
  urls: {
    raw: string;
    full: string;
    regular: string;
    small: string;
    thumb: string;
  };
  links: {
    html: string;
    download_location: string;
  };
  user: {
    name: string;
    username: string;
    links: {
      html: string;
    };
  };
}

export interface SearchUnsplashResponse {
  ok: boolean;
  status: number;
  photos: UnsplashPhotoAsset[];
  total: number;
  totalPages: number;
  cached?: boolean;
  rateLimitRemaining?: string | null;
  errorCode?: string;
  error?: string;
}

export async function searchUnsplashPhotos(params: {
  query: string;
  page?: number;
  perPage?: number;
  aspectRatio?: VideoAspectRatio;
}): Promise<SearchUnsplashResponse> {
  const accessKey = getUnsplashAccessKey();
  if (!accessKey) {
    return {
      ok: false,
      status: 503,
      photos: [],
      total: 0,
      totalPages: 0,
      errorCode: 'UNSPLASH_NOT_CONFIGURED',
      error:
        'UNSPLASH_ACCESS_KEY is not configured on the server. Add UNSPLASH_ACCESS_KEY to .env.local or Vercel Environment Variables, or upload your own photos/video clips.',
    };
  }

  const normalizedQuery = params.query.replace(/\s+/g, ' ').trim().slice(0, 120);
  if (!normalizedQuery) {
    return {
      ok: false,
      status: 400,
      photos: [],
      total: 0,
      totalPages: 0,
      errorCode: 'EMPTY_QUERY',
      error: 'A search query is required to browse Unsplash photos.',
    };
  }

  const page = Math.max(1, Math.min(20, Math.floor(params.page || 1)));
  const perPage = Math.max(1, Math.min(24, Math.floor(params.perPage || 12)));
  const orientation = params.aspectRatio === '9:16' ? 'portrait' : 'landscape';

  const cacheKey = `${normalizedQuery.toLowerCase()}::${orientation}::${page}::${perPage}`;
  const hit = searchCache.get(cacheKey);
  if (hit && hit.expiresAt > Date.now()) {
    return {
      ok: true,
      status: 200,
      photos: hit.photos,
      total: hit.total,
      totalPages: hit.totalPages,
      cached: true,
      rateLimitRemaining: hit.rateLimitRemaining,
    };
  }

  const url = new URL(`${UNSPLASH_API_BASE}/search/photos`);
  url.searchParams.set('query', normalizedQuery);
  url.searchParams.set('page', String(page));
  url.searchParams.set('per_page', String(perPage));
  url.searchParams.set('orientation', orientation);
  url.searchParams.set('content_filter', 'high');

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);

  try {
    const res = await fetch(url.toString(), {
      method: 'GET',
      headers: {
        Authorization: `Client-ID ${accessKey}`,
        'Accept-Version': 'v1',
      },
      signal: controller.signal,
    });

    const rateLimitRemaining = res.headers.get('x-ratelimit-remaining');

    if (!res.ok) {
      const bodyText = await res.text().catch(() => '');
      return {
        ok: false,
        status: res.status,
        photos: [],
        total: 0,
        totalPages: 0,
        rateLimitRemaining,
        errorCode: res.status === 403 ? 'UNSPLASH_RATE_LIMIT' : 'UNSPLASH_API_ERROR',
        error:
          res.status === 403
            ? 'Unsplash API rate limit reached or unauthorized key. Try again shortly or upload local photos/video clips.'
            : `Unsplash API error (${res.status})${bodyText ? `: ${bodyText.slice(0, 140)}` : ''}`,
      };
    }

    const payload = (await res.json()) as {
      total?: number;
      total_pages?: number;
      results?: UnsplashApiPhoto[];
    };

    const photos: UnsplashPhotoAsset[] = (payload.results || []).map((item) => ({
      id: item.id,
      width: item.width || 1600,
      height: item.height || 900,
      description: item.description || item.alt_description || 'Unsplash photograph',
      altDescription: item.alt_description || item.description || 'Unsplash photo backdrop',
      previewUrl: item.urls.small || item.urls.thumb,
      regularUrl: item.urls.regular,
      fullUrl: item.urls.full,
      photographerName: item.user?.name || 'Unsplash Contributor',
      photographerUsername: item.user?.username || 'unsplash',
      photographerProfileUrl: appendUnsplashUtm(
        item.user?.links?.html || `https://unsplash.com/@${item.user?.username || ''}`
      ),
      unsplashPhotoUrl: appendUnsplashUtm(item.links?.html || 'https://unsplash.com'),
      downloadLocation: item.links?.download_location || '',
      color: item.color || '#1e293b',
    }));

    const total = Number(payload.total || photos.length);
    const totalPages = Number(payload.total_pages || 1);

    if (searchCache.size > 60) {
      const oldestKey = searchCache.keys().next().value;
      if (oldestKey) searchCache.delete(oldestKey);
    }
    searchCache.set(cacheKey, {
      expiresAt: Date.now() + CACHE_TTL_MS,
      photos,
      total,
      totalPages,
      rateLimitRemaining,
    });

    return {
      ok: true,
      status: 200,
      photos,
      total,
      totalPages,
      cached: false,
      rateLimitRemaining,
    };
  } catch (err) {
    return {
      ok: false,
      status: 504,
      photos: [],
      total: 0,
      totalPages: 0,
      errorCode: 'UNSPLASH_NETWORK_ERROR',
      error: err instanceof Error ? err.message : 'Unable to reach Unsplash API.',
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function trackUnsplashPhotoDownload(downloadLocation: string): Promise<{
  ok: boolean;
  status: number;
  error?: string;
}> {
  const accessKey = getUnsplashAccessKey();
  if (!accessKey) {
    return { ok: false, status: 503, error: 'UNSPLASH_ACCESS_KEY not configured.' };
  }
  if (!isTrustedUnsplashDownloadLocation(downloadLocation)) {
    return { ok: false, status: 400, error: 'Invalid Unsplash download_location URL.' };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const res = await fetch(downloadLocation, {
      method: 'GET',
      headers: {
        Authorization: `Client-ID ${accessKey}`,
        'Accept-Version': 'v1',
      },
      signal: controller.signal,
    });
    return { ok: res.ok, status: res.status };
  } catch (err) {
    return {
      ok: false,
      status: 502,
      error: err instanceof Error ? err.message : 'Download tracking request failed.',
    };
  } finally {
    clearTimeout(timer);
  }
}
