/**
 * Shared local-discovery adapter supporting Google Places API (New, optional server key)
 * and zero-key OpenStreetMap Nominatim + Overpass fallback.
 *
 * Rules:
 * - Never fabricates phone numbers, prices, reviews, ratings, or clinical rankings.
 * - Keeps rating source strictly labelled (never mixes ratings across providers).
 */

export interface LocalPlaceResult {
  id: string;
  name: string;
  categoryLabel: string;
  address: string;
  lat?: number;
  lon?: number;
  distanceKm?: number;
  phone?: string;
  website?: string;
  openingHours?: string;
  rating?: number;
  reviewCount?: number;
  ratingSource?: 'Google Places';
  priceNotice?: string;
  mapUrl: string;
  source: 'Google Places' | 'OpenStreetMap';
}

export interface LocalSearchResponse {
  ok: boolean;
  providerUsed: 'Google Places' | 'OpenStreetMap';
  resolvedLocationLabel?: string;
  resolvedCenter?: { lat: number; lon: number };
  results: LocalPlaceResult[];
  notice?: string;
  error?: string;
}

const GEO_CACHE = new Map<string, { expiresAt: number; lat: number; lon: number; label: string }>();
const OVERPASS_CACHE = new Map<string, { expiresAt: number; results: LocalPlaceResult[] }>();

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return Number((2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))).toFixed(1));
}

async function fetchJsonTimeout<T>(url: string, init: RequestInit, timeoutMs = 8000): Promise<{
  ok: boolean;
  status: number;
  data: T | null;
  text: string;
}> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: controller.signal, cache: 'no-store' });
    const text = await res.text().catch(() => '');
    let data: T | null = null;
    try {
      data = text ? (JSON.parse(text) as T) : null;
    } catch {
      data = null;
    }
    return { ok: res.ok, status: res.status, data, text };
  } finally {
    clearTimeout(timer);
  }
}

export async function geocodeLocationText(locationText: string): Promise<{
  lat: number;
  lon: number;
  label: string;
} | null> {
  const key = locationText.trim().toLowerCase();
  if (!key) return null;

  const cached = GEO_CACHE.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return { lat: cached.lat, lon: cached.lon, label: cached.label };
  }

  const url = new URL('https://nominatim.openstreetmap.org/search');
  url.searchParams.set('q', locationText.trim());
  url.searchParams.set('format', 'json');
  url.searchParams.set('limit', '1');

  const res = await fetchJsonTimeout<
    Array<{ lat?: string; lon?: string; display_name?: string }>
  >(
    url.toString(),
    {
      headers: {
        'User-Agent': 'SonicForge-AI/1.0 (https://sonicforge.ai)',
        Accept: 'application/json',
      },
    },
    6500
  );

  if (res.status === 429) {
    throw new Error(
      'OpenStreetMap Nominatim rate limit reached temporarily. Please wait a few seconds and try again.'
    );
  }
  if (!res.ok) {
    throw new Error(`Geocoding service unavailable (HTTP ${res.status}). Please retry.`);
  }

  const first = Array.isArray(res.data) ? res.data[0] : undefined;
  if (!first?.lat || !first?.lon) return null;

  const parsed = {
    lat: Number(first.lat),
    lon: Number(first.lon),
    label: first.display_name || locationText.trim(),
  };

  GEO_CACHE.set(key, {
    expiresAt: Date.now() + 15 * 60 * 1000,
    ...parsed,
  });

  return parsed;
}

async function searchWithGooglePlaces(params: {
  apiKey: string;
  textQuery: string;
  lat?: number;
  lon?: number;
  categoryLabel: string;
}): Promise<LocalPlaceResult[] | null> {
  const payload: Record<string, unknown> = {
    textQuery: params.textQuery,
    maxResultCount: 10,
  };

  if (typeof params.lat === 'number' && typeof params.lon === 'number') {
    payload.locationBias = {
      circle: {
        center: { latitude: params.lat, longitude: params.lon },
        radius: 12000.0,
      },
    };
  }

  const res = await fetchJsonTimeout<{
    places?: Array<{
      id?: string;
      displayName?: { text?: string };
      formattedAddress?: string;
      location?: { latitude?: number; longitude?: number };
      nationalPhoneNumber?: string;
      internationalPhoneNumber?: string;
      websiteUri?: string;
      regularOpeningHours?: { weekdayDescriptions?: string[] };
      rating?: number;
      userRatingCount?: number;
      priceLevel?: string;
      googleMapsUri?: string;
    }>;
  }>('https://places.googleapis.com/v1/places:searchText', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Goog-Api-Key': params.apiKey,
      'X-Goog-FieldMask':
        'places.id,places.displayName,places.formattedAddress,places.location,places.nationalPhoneNumber,places.websiteUri,places.regularOpeningHours,places.rating,places.userRatingCount,places.googleMapsUri',
    },
    body: JSON.stringify(payload),
  });

  if (!res.ok || !res.data?.places) return null;

  return res.data.places.map((p, idx) => {
    const pLat = p.location?.latitude;
    const pLon = p.location?.longitude;
    const dist =
      typeof params.lat === 'number' &&
      typeof params.lon === 'number' &&
      typeof pLat === 'number' &&
      typeof pLon === 'number'
        ? haversineKm(params.lat, params.lon, pLat, pLon)
        : undefined;

    return {
      id: p.id || `gp-${idx}`,
      name: p.displayName?.text || 'Unnamed Provider',
      categoryLabel: params.categoryLabel,
      address: p.formattedAddress || 'Address not published',
      lat: pLat,
      lon: pLon,
      distanceKm: dist,
      phone: p.nationalPhoneNumber || p.internationalPhoneNumber,
      website: p.websiteUri,
      openingHours: p.regularOpeningHours?.weekdayDescriptions?.[0],
      rating: typeof p.rating === 'number' ? p.rating : undefined,
      reviewCount: typeof p.userRatingCount === 'number' ? p.userRatingCount : undefined,
      ratingSource: typeof p.rating === 'number' ? 'Google Places' : undefined,
      mapUrl:
        p.googleMapsUri ||
        `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
          `${p.displayName?.text || ''} ${p.formattedAddress || ''}`
        )}`,
      source: 'Google Places',
    };
  });
}

async function searchWithOverpass(params: {
  lat: number;
  lon: number;
  radiusMeters: number;
  overpassFilterBlock: string;
  categoryLabel: string;
}): Promise<{ ok: boolean; results: LocalPlaceResult[]; rateLimited?: boolean }> {
  const query = `
[out:json][timeout:8];
(
  ${params.overpassFilterBlock}
);
out center 20;
`;

  const cacheKey = `${params.lat.toFixed(3)}:${params.lon.toFixed(3)}:${params.categoryLabel}:${params.overpassFilterBlock.trim()}`;
  const cached = OVERPASS_CACHE.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return { ok: true, results: cached.results };
  }

  const res = await fetchJsonTimeout<{
    elements?: Array<{
      id: number;
      type: string;
      lat?: number;
      lon?: number;
      center?: { lat: number; lon: number };
      tags?: Record<string, string>;
    }>;
  }>(
    'https://overpass-api.de/api/interpreter',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
        'User-Agent': 'SonicForge-AI/1.0 (https://sonicforge.ai)',
      },
      body: `data=${encodeURIComponent(query)}`,
    },
    9000
  );

  if (res.status === 429) return { ok: false, results: [], rateLimited: true };
  if (!res.ok || !res.data?.elements) return { ok: false, results: [] };

  const seen = new Set<string>();
  const results: LocalPlaceResult[] = [];

  for (const el of res.data.elements) {
    const tags = el.tags || {};
    const name = tags.name || tags['name:en'];
    if (!name) continue;
    const normName = name.trim().toLowerCase();
    if (seen.has(normName)) continue;
    seen.add(normName);

    const pLat = el.lat ?? el.center?.lat;
    const pLon = el.lon ?? el.center?.lon;
    const distanceKm =
      typeof pLat === 'number' && typeof pLon === 'number'
        ? haversineKm(params.lat, params.lon, pLat, pLon)
        : undefined;

    const addressParts = [
      tags['addr:housenumber'],
      tags['addr:street'],
      tags['addr:suburb'] || tags['addr:neighbourhood'],
      tags['addr:city'] || tags['addr:town'],
      tags['addr:postcode'],
    ].filter(Boolean);

    const address =
      addressParts.length > 0
        ? addressParts.join(', ')
        : tags['addr:full'] || 'Approximate OpenStreetMap location';

    const phone = tags.phone || tags['contact:phone'] || tags['mobile'];
    const website = tags.website || tags['contact:website'] || tags.url;

    results.push({
      id: `osm-${el.type}-${el.id}`,
      name: name.trim(),
      categoryLabel:
        tags['healthcare:speciality'] ||
        tags.amenity?.replace(/_/g, ' ') ||
        params.categoryLabel,
      address,
      lat: pLat,
      lon: pLon,
      distanceKm,
      phone,
      website,
      openingHours: tags.opening_hours,
      mapUrl:
        typeof pLat === 'number' && typeof pLon === 'number'
          ? `https://www.openstreetmap.org/?mlat=${pLat}&mlon=${pLon}#map=16/${pLat}/${pLon}`
          : `https://www.openstreetmap.org/search?query=${encodeURIComponent(name)}`,
      source: 'OpenStreetMap',
    });
  }

  const sorted = results.sort((a, b) => (a.distanceKm ?? 999) - (b.distanceKm ?? 999));
  OVERPASS_CACHE.set(cacheKey, { expiresAt: Date.now() + 5 * 60 * 1000, results: sorted });
  return { ok: true, results: sorted };
}

export async function findNearbyPlaces(input: {
  locationText?: string;
  lat?: number;
  lon?: number;
  googleQueryPrefix: string;
  categoryLabel: string;
  buildOverpassFilters: (aroundClause: string) => string;
}): Promise<LocalSearchResponse> {
  let lat = input.lat;
  let lon = input.lon;
  let resolvedLocationLabel = input.locationText?.trim() || 'Shared Coordinates';

  if (typeof lat !== 'number' || typeof lon !== 'number') {
    if (!input.locationText?.trim()) {
      return {
        ok: false,
        providerUsed: 'OpenStreetMap',
        results: [],
        error: 'Enter a city/neighbourhood or allow browser location to search nearby providers.',
      };
    }

    let geo: { lat: number; lon: number; label: string } | null = null;
    try {
      geo = await geocodeLocationText(input.locationText.trim());
    } catch (geoErr) {
      return {
        ok: false,
        providerUsed: 'OpenStreetMap',
        results: [],
        error: geoErr instanceof Error ? geoErr.message : 'Location lookup failed. Please retry.',
      };
    }

    if (!geo) {
      return {
        ok: false,
        providerUsed: 'OpenStreetMap',
        results: [],
        error: `Could not locate "${input.locationText.trim()}". Try entering a fuller city or neighbourhood name.`,
      };
    }
    lat = geo.lat;
    lon = geo.lon;
    resolvedLocationLabel = geo.label;
  }

  const resolvedCenter = { lat, lon };

  const googleKey = process.env.GOOGLE_PLACES_API_KEY?.trim();
  if (googleKey) {
    const textQuery = input.locationText?.trim()
      ? `${input.googleQueryPrefix} in ${input.locationText.trim()}`
      : input.googleQueryPrefix;
    const gpResults = await searchWithGooglePlaces({
      apiKey: googleKey,
      textQuery,
      lat,
      lon,
      categoryLabel: input.categoryLabel,
    });
    if (gpResults) {
      return {
        ok: true,
        providerUsed: 'Google Places',
        resolvedLocationLabel,
        resolvedCenter,
        results: gpResults,
      };
    }
  }

  const around = `(around:12000,${lat},${lon})`;
  const osmQuery = await searchWithOverpass({
    lat,
    lon,
    radiusMeters: 12000,
    overpassFilterBlock: input.buildOverpassFilters(around),
    categoryLabel: input.categoryLabel,
  });

  if (!osmQuery.ok) {
    return {
      ok: false,
      providerUsed: 'OpenStreetMap',
      resolvedLocationLabel,
      resolvedCenter,
      results: [],
      error: osmQuery.rateLimited
        ? 'OpenStreetMap place search is temporarily rate-limited. Wait a few seconds and click Retry.'
        : 'Unable to reach OpenStreetMap Overpass directory right now. Please try again.',
    };
  }

  return {
    ok: true,
    providerUsed: 'OpenStreetMap',
    resolvedLocationLabel,
    resolvedCenter,
    results: osmQuery.results,
    notice: googleKey
      ? 'Server Google Places returned no direct match; showing OpenStreetMap community directory results.'
      : 'Powered by OpenStreetMap Nominatim & Overpass (free open directory; community coverage varies by neighbourhood and does not include unverified user reviews).',
  };
}
