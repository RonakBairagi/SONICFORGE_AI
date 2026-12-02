import type {
  CatalogProviderName,
  CatalogTrack,
  ExtractedMusicPreferences,
  ProviderQueryStatus,
} from './types';

export interface CatalogAdapterResponse {
  provider: CatalogProviderName;
  tracks: CatalogTrack[];
  status: ProviderQueryStatus;
}

interface CacheEntry<T> {
  expiresAt: number;
  value: T;
}

const CACHE_TTL_MS = 5 * 60 * 1000; // 5 minutes permitted response cache
const MAX_CACHE_ENTRIES = 100;
const responseCache = new Map<string, CacheEntry<CatalogAdapterResponse>>();

let lastMusicBrainzCallAt = 0;
let spotifyTokenCache: { token: string; expiresAt: number } | null = null;

function getCached(key: string): CatalogAdapterResponse | null {
  const hit = responseCache.get(key);
  if (!hit) return null;
  if (Date.now() > hit.expiresAt) {
    responseCache.delete(key);
    return null;
  }
  return hit.value;
}

function setCached(key: string, value: CatalogAdapterResponse): void {
  if (responseCache.size >= MAX_CACHE_ENTRIES) {
    const oldestKey = responseCache.keys().next().value;
    if (oldestKey) responseCache.delete(oldestKey);
  }
  responseCache.set(key, {
    expiresAt: Date.now() + CACHE_TTL_MS,
    value,
  });
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = 7500): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

function inferTrackLanguageTag(
  textHint: string,
  genreHint?: string
): { tag?: string; confidence: 'explicit' | 'provider_metadata' | 'inferred' } {
  const lower = `${textHint} ${genreHint || ''}`.toLowerCase();
  const genreLower = (genreHint || '').toLowerCase();

  // Check Unicode scripts first
  if (/[\u0980-\u09FF]/.test(textHint)) {
    return { tag: 'Bengali', confidence: 'provider_metadata' };
  }
  if (/[\u0900-\u097F]/.test(textHint)) {
    return { tag: 'Hindi', confidence: 'provider_metadata' };
  }
  if (/[\u0B80-\u0BFF]/.test(textHint)) {
    return { tag: 'Tamil', confidence: 'provider_metadata' };
  }
  if (/[\u3040-\u30FF\u4E00-\u9FAF]/.test(textHint)) {
    return { tag: 'Japanese', confidence: 'provider_metadata' };
  }
  if (/[\uAC00-\uD7AF]/.test(textHint)) {
    return { tag: 'Korean', confidence: 'provider_metadata' };
  }

  if (/\b(bengali|bangla|rabindra|kolkata|chakma|baul)\b/.test(lower)) {
    return {
      tag: 'Bengali',
      confidence: /\b(bengali|rabindra)\b/.test(genreLower) ? 'provider_metadata' : 'inferred',
    };
  }
  if (/\b(bollywood|filmi|hindi|hindustani|sufi|ghazal|indian pop)\b/.test(lower)) {
    return {
      tag: 'Hindi',
      confidence: /\b(bollywood|hindi|filmi|indian pop)\b/.test(genreLower) ? 'provider_metadata' : 'inferred',
    };
  }
  if (/\b(punjabi|bhangra)\b/.test(lower)) {
    return { tag: 'Punjabi', confidence: 'inferred' };
  }
  if (/\b(tamil|carnatic|kollywood)\b/.test(lower)) {
    return { tag: 'Tamil', confidence: 'inferred' };
  }

  // Do NOT invent a language tag when metadata has no signal
  return { tag: undefined, confidence: 'inferred' };
}

/**
 * 1. Apple iTunes Search API Adapter
 * - Free public HTTP API (no credentials required, ~20 req/min guideline)
 * - Provides authorized Apple Music / iTunes store links and 30s audio previews
 */
export async function searchItunesCatalog(
  prefs: ExtractedMusicPreferences,
  limit = 12
): Promise<CatalogAdapterResponse> {
  const primaryTerm = prefs.searchTerms[0] || prefs.rawQuery || 'peaceful acoustic';
  const indianLangs = new Set(['Bengali', 'Hindi', 'Punjabi', 'Tamil', 'Telugu', 'Marathi']);
  const country = indianLangs.has(prefs.language) ? 'IN' : 'IN';
  const cacheKey = `itunes:${country}:${primaryTerm.toLowerCase()}:${limit}`;
  const cached = getCached(cacheKey);
  if (cached) return cached;

  try {
    const params = new URLSearchParams({
      term: primaryTerm,
      media: 'music',
      entity: 'song',
      limit: String(Math.min(25, Math.max(5, limit))),
      country,
    });

    const res = await fetchWithTimeout(
      `https://itunes.apple.com/search?${params.toString()}`,
      { headers: { Accept: 'application/json' }, cache: 'no-store' },
      7000
    );

    if (res.status === 429 || res.status === 403) {
      return {
        provider: 'itunes',
        tracks: [],
        status: {
          provider: 'itunes',
          status: 'rate_limited',
          resultCount: 0,
          message: 'iTunes Search rate limit reached; try again shortly.',
        },
      };
    }

    if (!res.ok) {
      return {
        provider: 'itunes',
        tracks: [],
        status: {
          provider: 'itunes',
          status: 'error',
          resultCount: 0,
          message: `iTunes Search returned HTTP ${res.status}.`,
        },
      };
    }

    const json = (await res.json()) as {
      results?: Array<{
        trackId?: number;
        trackName?: string;
        artistName?: string;
        collectionName?: string;
        releaseDate?: string;
        primaryGenreName?: string;
        trackTimeMillis?: number;
        artworkUrl100?: string;
        previewUrl?: string;
        trackViewUrl?: string;
      }>;
    };

    const tracks: CatalogTrack[] = (json.results || [])
      .filter((r) => r.trackId && r.trackName && r.artistName && r.trackViewUrl)
      .map((r) => {
        const year = r.releaseDate ? Number(r.releaseDate.slice(0, 4)) : undefined;
        const hint = `${r.trackName} ${r.artistName || ''} ${r.collectionName || ''}`;
        const langInfo = inferTrackLanguageTag(hint, r.primaryGenreName);
        const preview = typeof r.previewUrl === 'string' && r.previewUrl.startsWith('http') ? r.previewUrl : null;

        return {
          id: `itunes:${r.trackId}`,
          provider: 'itunes',
          providerTrackId: String(r.trackId),
          title: r.trackName!,
          artist: r.artistName!,
          album: r.collectionName || undefined,
          releaseYear: year && !isNaN(year) ? year : undefined,
          languageTag: langInfo.tag,
          languageConfidence: langInfo.confidence,
          genre: r.primaryGenreName || 'Music',
          moodTags: [],
          moodTagsSource: 'inferred',
          durationMs: r.trackTimeMillis,
          artworkUrl: r.artworkUrl100?.replace('100x100bb', '300x300bb') || r.artworkUrl100,
          previewUrl: preview,
          playbackAvailable: Boolean(preview),
          authorizedUrl: r.trackViewUrl!,
          authorizedDestinationLabel: 'Listen on Apple Music / iTunes',
          attributedSources: ['itunes'],
        };
      });

    const result: CatalogAdapterResponse = {
      provider: 'itunes',
      tracks,
      status: { provider: 'itunes', status: 'ok', resultCount: tracks.length },
    };
    setCached(cacheKey, result);
    return result;
  } catch (err) {
    return {
      provider: 'itunes',
      tracks: [],
      status: {
        provider: 'itunes',
        status: 'error',
        resultCount: 0,
        message: err instanceof Error ? err.message : 'Failed to query iTunes catalog.',
      },
    };
  }
}

/**
 * 2. MusicBrainz WS/2 Metadata Adapter
 * - CC0 public-domain metadata, no key required
 * - Strictly enforces User-Agent requirement and >= 1.1s spacing between live requests
 */
export async function searchMusicBrainzCatalog(
  prefs: ExtractedMusicPreferences,
  limit = 10
): Promise<CatalogAdapterResponse> {
  const contact = process.env.SUPPORT_EMAIL?.trim() || 'support@sonicforge.ai';
  const terms: string[] = [];

  if (prefs.preferredArtist) {
    terms.push(`artist:"${prefs.preferredArtist.replace(/"/g, '')}"`);
  } else if (prefs.language !== 'Any') {
    const langLower = prefs.language.toLowerCase();
    if (langLower === 'bengali') {
      terms.push('(tag:bengali OR rabindra)');
    } else if (langLower === 'hindi') {
      terms.push('(tag:hindi OR tag:bollywood)');
    } else {
      terms.push(`tag:${langLower}`);
    }
  } else {
    const keywordPart = (prefs.searchTerms[0] || prefs.rawQuery || 'acoustic')
      .replace(/["()[\]{}]/g, ' ')
      .split(/\s+/)
      .slice(0, 3)
      .join(' ');
    if (keywordPart) terms.push(keywordPart);
  }

  const luceneQuery = terms.join(' AND ') || 'acoustic';
  const cacheKey = `mb:${luceneQuery.toLowerCase()}:${limit}`;
  const cached = getCached(cacheKey);
  if (cached) return cached;

  try {
    // Respect MusicBrainz 1 req/sec rate limit
    const elapsedSinceLast = Date.now() - lastMusicBrainzCallAt;
    if (elapsedSinceLast < 1100) {
      await new Promise((resolve) => setTimeout(resolve, 1100 - elapsedSinceLast));
    }
    lastMusicBrainzCallAt = Date.now();

    const params = new URLSearchParams({
      query: luceneQuery,
      limit: String(Math.min(20, Math.max(5, limit))),
      fmt: 'json',
    });

    const res = await fetchWithTimeout(
      `https://musicbrainz.org/ws/2/recording/?${params.toString()}`,
      {
        headers: {
          'User-Agent': `SonicForgeAI/1.0.0 ( ${contact} )`,
          Accept: 'application/json',
        },
        cache: 'no-store',
      },
      8000
    );

    if (res.status === 503 || res.status === 429) {
      return {
        provider: 'musicbrainz',
        tracks: [],
        status: {
          provider: 'musicbrainz',
          status: 'rate_limited',
          resultCount: 0,
          message: 'MusicBrainz rate limit active (1 req/sec). Try again in a moment.',
        },
      };
    }

    if (!res.ok) {
      return {
        provider: 'musicbrainz',
        tracks: [],
        status: {
          provider: 'musicbrainz',
          status: 'error',
          resultCount: 0,
          message: `MusicBrainz returned HTTP ${res.status}.`,
        },
      };
    }

    const json = (await res.json()) as {
      recordings?: Array<{
        id?: string;
        title?: string;
        length?: number;
        'first-release-date'?: string;
        isrcs?: string[];
        'artist-credit'?: Array<{ name?: string }>;
        releases?: Array<{ title?: string }>;
        tags?: Array<{ name?: string; count?: number }>;
      }>;
    };

    const tracks: CatalogTrack[] = (json.recordings || [])
      .filter((rec) => rec.id && rec.title)
      .map((rec) => {
        const artistNames = (rec['artist-credit'] || [])
          .map((a) => a.name)
          .filter((n): n is string => Boolean(n));
        const artist = artistNames.join(', ') || 'Unknown Artist';
        const album = rec.releases?.[0]?.title;
        const yearStr = rec['first-release-date']?.slice(0, 4);
        const year = yearStr ? Number(yearStr) : undefined;
        const tags = (rec.tags || [])
          .map((t) => t.name)
          .filter((t): t is string => Boolean(t));

        const hint = `${rec.title} ${artist} ${album || ''} ${tags.join(' ')}`;
        const langInfo = inferTrackLanguageTag(hint, tags[0]);

        return {
          id: `musicbrainz:${rec.id}`,
          provider: 'musicbrainz',
          providerTrackId: rec.id!,
          mbid: rec.id!,
          isrc: rec.isrcs?.[0],
          title: rec.title!,
          artist,
          album,
          releaseYear: year && !isNaN(year) ? year : undefined,
          languageTag: langInfo.tag,
          languageConfidence: langInfo.confidence,
          genre: tags[0] || (prefs.genre !== 'Any' ? prefs.genre : 'Unclassified'),
          moodTags: tags.slice(0, 5),
          moodTagsSource: tags.length > 0 ? 'provider_metadata' : 'inferred',
          durationMs: rec.length,
          previewUrl: null,
          playbackAvailable: false,
          authorizedUrl: `https://musicbrainz.org/recording/${rec.id}`,
          authorizedDestinationLabel: 'View Metadata on MusicBrainz',
          attributedSources: ['musicbrainz'],
        };
      });

    const result: CatalogAdapterResponse = {
      provider: 'musicbrainz',
      tracks,
      status: { provider: 'musicbrainz', status: 'ok', resultCount: tracks.length },
    };
    setCached(cacheKey, result);
    return result;
  } catch (err) {
    return {
      provider: 'musicbrainz',
      tracks: [],
      status: {
        provider: 'musicbrainz',
        status: 'error',
        resultCount: 0,
        message: err instanceof Error ? err.message : 'MusicBrainz lookup failed.',
      },
    };
  }
}

/**
 * 3. Spotify Web API Adapter (Optional Client Credentials Flow)
 * - Uses SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET server-side only
 * - Never feeds Spotify content to AI training; links externally via open.spotify.com
 * - Honestly marks playbackAvailable=false when Spotify returns preview_url=null
 */
async function getSpotifyAccessToken(): Promise<string | null> {
  const clientId = process.env.SPOTIFY_CLIENT_ID?.trim();
  const clientSecret = process.env.SPOTIFY_CLIENT_SECRET?.trim();
  if (!clientId || !clientSecret) return null;

  if (spotifyTokenCache && Date.now() < spotifyTokenCache.expiresAt - 30000) {
    return spotifyTokenCache.token;
  }

  const credentials = Buffer.from(`${clientId}:${clientSecret}`).toString('base64');
  const res = await fetchWithTimeout(
    'https://accounts.spotify.com/api/token',
    {
      method: 'POST',
      headers: {
        Authorization: `Basic ${credentials}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: 'grant_type=client_credentials',
    },
    6000
  );

  if (!res.ok) return null;
  const data = (await res.json()) as { access_token?: string; expires_in?: number };
  if (!data.access_token) return null;

  spotifyTokenCache = {
    token: data.access_token,
    expiresAt: Date.now() + (data.expires_in || 3600) * 1000,
  };
  return data.access_token;
}

export async function searchSpotifyCatalog(
  prefs: ExtractedMusicPreferences,
  limit = 10
): Promise<CatalogAdapterResponse> {
  const token = await getSpotifyAccessToken();
  if (!token) {
    return {
      provider: 'spotify',
      tracks: [],
      status: {
        provider: 'spotify',
        status: 'unconfigured',
        resultCount: 0,
        message: 'Optional SPOTIFY_CLIENT_ID / SPOTIFY_CLIENT_SECRET not configured.',
      },
    };
  }

  const query = prefs.searchTerms[0] || prefs.rawQuery || 'acoustic';
  const cacheKey = `spotify:${query.toLowerCase()}:${limit}`;
  const cached = getCached(cacheKey);
  if (cached) return cached;

  try {
    const params = new URLSearchParams({
      q: query,
      type: 'track',
      limit: String(Math.min(20, Math.max(5, limit))),
      market: 'IN',
    });

    const res = await fetchWithTimeout(
      `https://api.spotify.com/v1/search?${params.toString()}`,
      {
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
        },
        cache: 'no-store',
      },
      7000
    );

    if (res.status === 429) {
      return {
        provider: 'spotify',
        tracks: [],
        status: {
          provider: 'spotify',
          status: 'rate_limited',
          resultCount: 0,
          message: 'Spotify rate limit reached.',
        },
      };
    }

    if (!res.ok) {
      return {
        provider: 'spotify',
        tracks: [],
        status: {
          provider: 'spotify',
          status: 'error',
          resultCount: 0,
          message: `Spotify returned HTTP ${res.status}.`,
        },
      };
    }

    const json = (await res.json()) as {
      tracks?: {
        items?: Array<{
          id?: string;
          name?: string;
          duration_ms?: number;
          preview_url?: string | null;
          external_urls?: { spotify?: string };
          external_ids?: { isrc?: string };
          artists?: Array<{ name?: string }>;
          album?: {
            name?: string;
            release_date?: string;
            images?: Array<{ url?: string }>;
          };
        }>;
      };
    };

    const tracks: CatalogTrack[] = (json.tracks?.items || [])
      .filter((item) => item.id && item.name && item.external_urls?.spotify)
      .map((item) => {
        const artist = (item.artists || [])
          .map((a) => a.name)
          .filter(Boolean)
          .join(', ') || 'Unknown Artist';
        const yearStr = item.album?.release_date?.slice(0, 4);
        const year = yearStr ? Number(yearStr) : undefined;
        const langInfo = inferTrackLanguageTag(`${item.name} ${artist} ${item.album?.name || ''}`);
        const preview = item.preview_url || null;

        return {
          id: `spotify:${item.id}`,
          provider: 'spotify',
          providerTrackId: item.id!,
          isrc: item.external_ids?.isrc,
          title: item.name!,
          artist,
          album: item.album?.name,
          releaseYear: year && !isNaN(year) ? year : undefined,
          languageTag: langInfo.tag,
          languageConfidence: langInfo.confidence,
          genre: prefs.genre !== 'Any' ? prefs.genre : 'Music',
          moodTags: [],
          moodTagsSource: 'inferred',
          durationMs: item.duration_ms,
          artworkUrl: item.album?.images?.[0]?.url,
          previewUrl: preview,
          playbackAvailable: Boolean(preview),
          authorizedUrl: item.external_urls!.spotify!,
          authorizedDestinationLabel: 'Listen on Spotify',
          attributedSources: ['spotify'],
        };
      });

    const result: CatalogAdapterResponse = {
      provider: 'spotify',
      tracks,
      status: { provider: 'spotify', status: 'ok', resultCount: tracks.length },
    };
    setCached(cacheKey, result);
    return result;
  } catch (err) {
    return {
      provider: 'spotify',
      tracks: [],
      status: {
        provider: 'spotify',
        status: 'error',
        resultCount: 0,
        message: err instanceof Error ? err.message : 'Spotify search error.',
      },
    };
  }
}

function normalizeDedupText(input: string): string {
  return input
    .toLowerCase()
    .replace(/\([^)]*\)|\[[^\]]*\]/g, '')
    .replace(/[^a-z0-9\s]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function deduplicateCatalogTracks(tracks: CatalogTrack[]): CatalogTrack[] {
  const byKey = new Map<string, CatalogTrack>();
  const isrcToKey = new Map<string, string>();

  for (const track of tracks) {
    const isrcKey = track.isrc?.trim().toUpperCase();
    const titleArtistKey = `${normalizeDedupText(track.title)}::${normalizeDedupText(track.artist.split(',')[0] || track.artist)}`;
    const existingKey = (isrcKey && isrcToKey.get(isrcKey)) || (byKey.has(titleArtistKey) ? titleArtistKey : null);

    if (!existingKey) {
      byKey.set(titleArtistKey, { ...track });
      if (isrcKey) isrcToKey.set(isrcKey, titleArtistKey);
      continue;
    }

    const existing = byKey.get(existingKey)!;
    const mergedSources = Array.from(new Set([...existing.attributedSources, ...track.attributedSources]));
    const mergedTags = Array.from(new Set([...existing.moodTags, ...track.moodTags])).slice(0, 6);

    // Prefer entry with playable previewUrl or artwork while preserving metadata & ISRC/MBID
    const preferIncomingPlayback = !existing.previewUrl && Boolean(track.previewUrl);

    byKey.set(existingKey, {
      ...existing,
      isrc: existing.isrc || track.isrc,
      mbid: existing.mbid || track.mbid,
      artworkUrl: existing.artworkUrl || track.artworkUrl,
      previewUrl: existing.previewUrl || track.previewUrl || null,
      playbackAvailable: Boolean(existing.previewUrl || track.previewUrl),
      authorizedUrl: preferIncomingPlayback ? track.authorizedUrl : existing.authorizedUrl,
      authorizedDestinationLabel: preferIncomingPlayback
        ? track.authorizedDestinationLabel
        : existing.authorizedDestinationLabel,
      moodTags: mergedTags,
      moodTagsSource:
        existing.moodTagsSource === 'provider_metadata' || track.moodTagsSource === 'provider_metadata'
          ? 'provider_metadata'
          : 'inferred',
      attributedSources: mergedSources,
    });
  }

  return Array.from(byKey.values());
}

/**
 * Executes parallel search across enabled external catalogue providers with graceful fallback.
 */
export async function searchGlobalCatalog(
  prefs: ExtractedMusicPreferences
): Promise<{ tracks: CatalogTrack[]; providerStatuses: ProviderQueryStatus[] }> {
  const responses = await Promise.all([
    searchItunesCatalog(prefs, 12),
    searchMusicBrainzCatalog(prefs, 10),
    searchSpotifyCatalog(prefs, 10),
  ]);

  const allTracks = responses.flatMap((r) => r.tracks);
  const deduplicated = deduplicateCatalogTracks(allTracks);
  const providerStatuses = responses.map((r) => r.status);

  return {
    tracks: deduplicated,
    providerStatuses,
  };
}
