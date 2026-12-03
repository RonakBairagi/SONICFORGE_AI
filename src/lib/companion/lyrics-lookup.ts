/**
 * Legitimate Lyrics Lookup & Honest Sync Checker (LRCLIB).
 *
 * Uses the open-source LRCLIB public catalog (no copyrighted scraping).
 * Never fabricates lyrics and marks `synchronized: true` ONLY when BOTH:
 *   1. Timestamped LRC lines exist (`[mm:ss.xx] ...`)
 *   2. Playback is NOT a 30-second highlight/preview clip (because 30s iTunes
 *      previews start mid-song and cannot reliably align with [00:00] LRC files).
 */

export interface LyricLine {
  timeMs: number | null;
  text: string;
}

export interface LyricsLookupResult {
  found: boolean;
  source: 'lrclib' | 'user_generated' | 'unavailable';
  trackName?: string;
  artistName?: string;
  plainLyrics?: string;
  lines: LyricLine[];
  hasTimestamps: boolean;
  synchronized: boolean;
  syncNotice: string;
}

interface LrclibRecord {
  trackName?: string;
  artistName?: string;
  albumName?: string;
  duration?: number;
  instrumental?: boolean;
  plainLyrics?: string | null;
  syncedLyrics?: string | null;
}

const LYRICS_CACHE = new Map<string, { expiresAt: number; record: LrclibRecord | null }>();
const CACHE_TTL_MS = 10 * 60 * 1000;

export function parseLrcTimestampedLyrics(syncedLyrics: string): LyricLine[] {
  const lines: LyricLine[] = [];
  const rawLines = syncedLyrics.split(/\r?\n/);

  for (const rawLine of rawLines) {
    const trimmed = rawLine.trim();
    if (!trimmed) continue;

    const match = trimmed.match(/^\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]\s*(.*)$/);
    if (match) {
      const minutes = parseInt(match[1], 10);
      const seconds = parseInt(match[2], 10);
      const fracRaw = match[3] || '0';
      const millis =
        fracRaw.length === 1
          ? parseInt(fracRaw, 10) * 100
          : fracRaw.length === 2
            ? parseInt(fracRaw, 10) * 10
            : parseInt(fracRaw.slice(0, 3), 10);

      const timeMs = (minutes * 60 + seconds) * 1000 + millis;
      const text = match[4].trim();
      if (text) {
        lines.push({ timeMs, text });
      }
    } else if (!/^\[[a-z]+:.*\]$/i.test(trimmed)) {
      lines.push({ timeMs: null, text: trimmed });
    }
  }

  return lines.sort((a, b) => (a.timeMs ?? 0) - (b.timeMs ?? 0));
}

export function buildLyricsResultFromText(params: {
  trackName?: string;
  artistName?: string;
  plainLyrics?: string | null;
  syncedLyrics?: string | null;
  source: 'lrclib' | 'user_generated';
  isPreview?: boolean;
}): LyricsLookupResult {
  const isPreview = Boolean(params.isPreview);

  if (params.syncedLyrics && params.syncedLyrics.trim()) {
    const parsed = parseLrcTimestampedLyrics(params.syncedLyrics);
    const hasTimestamps = parsed.some((line) => line.timeMs !== null);
    const canSynchronize = hasTimestamps && !isPreview;

    return {
      found: parsed.length > 0,
      source: params.source,
      trackName: params.trackName,
      artistName: params.artistName,
      plainLyrics: params.plainLyrics || parsed.map((l) => l.text).join('\n'),
      lines: parsed,
      hasTimestamps,
      synchronized: canSynchronize,
      syncNotice: canSynchronize
        ? 'Line-by-line timing synced with full-track playback.'
        : isPreview
          ? 'Showing full reference lyrics — timing is disabled for 30s preview clips because preview offsets do not match full-track timestamps.'
          : 'Plain lyrics shown without word-level timing.',
    };
  }

  if (params.plainLyrics && params.plainLyrics.trim()) {
    const lines = params.plainLyrics
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map((text) => ({ timeMs: null, text }));

    return {
      found: lines.length > 0,
      source: params.source,
      trackName: params.trackName,
      artistName: params.artistName,
      plainLyrics: params.plainLyrics,
      lines,
      hasTimestamps: false,
      synchronized: false,
      syncNotice: 'Reference lyrics available (unsynchronized plain text).',
    };
  }

  return {
    found: false,
    source: 'unavailable',
    trackName: params.trackName,
    artistName: params.artistName,
    lines: [],
    hasTimestamps: false,
    synchronized: false,
    syncNotice: 'Verified lyrics were not found in the open LRCLIB index for this track.',
  };
}

async function fetchJsonWithTimeout<T>(url: string, timeoutMs = 5000): Promise<T | null> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      headers: {
        'User-Agent': 'SonicForge-AI/1.0 (https://sonicforge.ai)',
        Accept: 'application/json',
      },
      signal: controller.signal,
    });
    if (!response.ok) return null;
    return (await response.json()) as T;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

export async function lookupLegitimateLyrics(input: {
  title: string;
  artist?: string;
  album?: string;
  isPreview?: boolean;
  userProvidedLyrics?: string;
}): Promise<LyricsLookupResult> {
  if (input.userProvidedLyrics && input.userProvidedLyrics.trim()) {
    return buildLyricsResultFromText({
      trackName: input.title,
      artistName: input.artist,
      plainLyrics: input.userProvidedLyrics,
      source: 'user_generated',
      isPreview: false,
    });
  }

  const cleanTitle = input.title.replace(/\(.*?\)|\[.*?\]/g, '').trim();
  const cleanArtist = (input.artist || '').split(',')[0].trim();
  if (!cleanTitle) {
    return {
      found: false,
      source: 'unavailable',
      lines: [],
      hasTimestamps: false,
      synchronized: false,
      syncNotice: 'Track title is required to look up lyrics.',
    };
  }

  const cacheKey = `${cleanTitle.toLowerCase()}|${cleanArtist.toLowerCase()}`;
  const cached = LYRICS_CACHE.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    if (!cached.record) {
      return {
        found: false,
        source: 'unavailable',
        trackName: input.title,
        artistName: input.artist,
        lines: [],
        hasTimestamps: false,
        synchronized: false,
        syncNotice: 'Verified lyrics were not found in the open LRCLIB catalog for this track.',
      };
    }
    return buildLyricsResultFromText({
      trackName: cached.record.trackName || input.title,
      artistName: cached.record.artistName || input.artist,
      plainLyrics: cached.record.plainLyrics,
      syncedLyrics: cached.record.syncedLyrics,
      source: 'lrclib',
      isPreview: input.isPreview,
    });
  }

  // 1. Exact get lookup
  let record: LrclibRecord | null = null;
  if (cleanArtist) {
    const getUrl = new URL('https://lrclib.net/api/get');
    getUrl.searchParams.set('track_name', cleanTitle);
    getUrl.searchParams.set('artist_name', cleanArtist);
    if (input.album) getUrl.searchParams.set('album_name', input.album);
    record = await fetchJsonWithTimeout<LrclibRecord>(getUrl.toString());
  }

  // 2. Fallback to search endpoint if exact match missing
  if (!record || (!record.plainLyrics && !record.syncedLyrics)) {
    const searchUrl = new URL('https://lrclib.net/api/search');
    searchUrl.searchParams.set('track_name', cleanTitle);
    if (cleanArtist) searchUrl.searchParams.set('artist_name', cleanArtist);
    const list = await fetchJsonWithTimeout<LrclibRecord[]>(searchUrl.toString());
    if (Array.isArray(list) && list.length > 0) {
      record =
        list.find((item) => Boolean(item.syncedLyrics || item.plainLyrics)) || list[0];
    }
  }

  LYRICS_CACHE.set(cacheKey, {
    expiresAt: Date.now() + CACHE_TTL_MS,
    record: record && (record.plainLyrics || record.syncedLyrics) ? record : null,
  });

  if (!record || (!record.plainLyrics && !record.syncedLyrics)) {
    return {
      found: false,
      source: 'unavailable',
      trackName: input.title,
      artistName: input.artist,
      lines: [],
      hasTimestamps: false,
      synchronized: false,
      syncNotice: record?.instrumental
        ? 'This track is marked as instrumental.'
        : 'Verified lyrics were not found in the open LRCLIB catalog for this track.',
    };
  }

  return buildLyricsResultFromText({
    trackName: record.trackName || input.title,
    artistName: record.artistName || input.artist,
    plainLyrics: record.plainLyrics,
    syncedLyrics: record.syncedLyrics,
    source: 'lrclib',
    isPreview: input.isPreview,
  });
}
