/**
 * Shared single-session idempotent Google Maps JavaScript API loader, error classifier,
 * and Places API (New) helper. Kept strictly client-safe; reads only the public browser
 * Maps key via `/api/maps/config` (`GOOGLE_MAPS_BROWSER_KEY`).
 */

import type { LocalPlaceResult } from '@/lib/places/local-discovery';

/* eslint-disable @typescript-eslint/no-explicit-any */
export type GoogleMapsErrorKind =
  | 'missing_key'
  | 'billing_disabled'
  | 'referer_not_allowed'
  | 'api_disabled'
  | 'invalid_key'
  | 'quota_exceeded'
  | 'network_error'
  | 'auth_failed';

export interface GoogleMapsLoadOutcome {
  ok: boolean;
  errorKind?: GoogleMapsErrorKind;
  errorMessage?: string;
}

export interface SharedMapsLoaderState {
  apiKey: string;
  promise?: Promise<GoogleMapsLoadOutcome>;
  outcome?: GoogleMapsLoadOutcome;
  lastErrorCode?: GoogleMapsErrorKind;
}

declare global {
  interface Window {
    google?: any;
    gm_authFailure?: () => void;
    __sonicforgeGoogleMapsState?: SharedMapsLoaderState;
  }
}

export interface BrowserMapsConfig {
  mapsEnabled: boolean;
  browserApiKey: string | null;
}

export async function fetchBrowserMapsConfig(): Promise<BrowserMapsConfig> {
  try {
    const res = await fetch('/api/maps/config', { cache: 'no-store' });
    if (!res.ok) return { mapsEnabled: false, browserApiKey: null };
    return (await res.json()) as BrowserMapsConfig;
  } catch {
    return { mapsEnabled: false, browserApiKey: null };
  }
}

export function classifyGoogleMapsErrorText(text: string): GoogleMapsErrorKind | undefined {
  if (/BillingNotEnabledMapError/i.test(text)) return 'billing_disabled';
  if (/RefererNotAllowedMapError|UnauthorizedURLForClientIdMapError/i.test(text)) {
    return 'referer_not_allowed';
  }
  if (/ApiNotActivatedMapError|ApiProjectMapError/i.test(text)) return 'api_disabled';
  if (/InvalidKeyMapError|ExpiredKeyMapError/i.test(text)) return 'invalid_key';
  if (/OverQueryLimitMapError|QuotaExceeded/i.test(text)) return 'quota_exceeded';
  return undefined;
}

export function describeGoogleMapsError(kind?: GoogleMapsErrorKind): string {
  const origin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'this origin';

  switch (kind) {
    case 'missing_key':
      return 'GOOGLE_MAPS_BROWSER_KEY is not configured in Vercel / .env.local. Directory results below remain active.';
    case 'billing_disabled':
      return 'Google Maps JavaScript API requires Billing to be enabled on the Google Cloud project (BillingNotEnabledMapError). Enable Billing in Google Cloud Console; directory results below remain active.';
    case 'referer_not_allowed':
      return `Google Maps API key HTTP referrer restrictions do not authorize "${origin}" (RefererNotAllowedMapError). Add "${origin}/*" to Google Cloud Console credentials; directory results below remain active.`;
    case 'api_disabled':
      return 'Maps JavaScript API is disabled for this Google Cloud project (ApiNotActivatedMapError). Enable Maps JavaScript API and Places API (New) in Google Cloud Console.';
    case 'invalid_key':
      return 'The configured GOOGLE_MAPS_BROWSER_KEY was rejected as invalid (InvalidKeyMapError). Verify the key value in Vercel Environment Variables.';
    case 'quota_exceeded':
      return 'Google Maps JavaScript API quota limit was reached temporarily. Directory results below remain active.';
    case 'network_error':
      return 'Unable to reach maps.googleapis.com. Check network connectivity and click Retry.';
    case 'auth_failed':
    default:
      return `Google Maps JavaScript API could not authorize "${origin}" or this API key. Check Billing, Maps JavaScript API enablement, and HTTP referrer restrictions in Google Cloud Console. Directory results below remain active.`;
  }
}

export function resetGoogleMapsLoader() {
  if (typeof window === 'undefined') return;
  delete window.__sonicforgeGoogleMapsState;
  const existing = document.getElementById('sonicforge-google-maps-js');
  if (existing && existing.parentNode) {
    existing.parentNode.removeChild(existing);
  }
}

export function loadGoogleMapsScript(apiKey: string): Promise<GoogleMapsLoadOutcome> {
  if (typeof window === 'undefined') {
    return Promise.resolve({ ok: false, errorKind: 'network_error' });
  }
  const cleanKey = apiKey.trim();
  if (!cleanKey) {
    return Promise.resolve({
      ok: false,
      errorKind: 'missing_key',
      errorMessage: describeGoogleMapsError('missing_key'),
    });
  }

  const state = window.__sonicforgeGoogleMapsState;
  if (state && state.apiKey === cleanKey) {
    if (state.outcome) {
      if (!state.outcome.ok || window.google?.maps?.Map || window.google?.maps?.importLibrary) {
        return Promise.resolve(state.outcome);
      }
    }
    if (state.promise) {
      return state.promise;
    }
  }

  if (
    window.google?.maps &&
    (window.google.maps.Map || window.google.maps.importLibrary) &&
    state?.lastErrorCode === undefined &&
    document.getElementById('sonicforge-google-maps-js')
  ) {
    const okOutcome: GoogleMapsLoadOutcome = { ok: true };
    window.__sonicforgeGoogleMapsState = { apiKey: cleanKey, outcome: okOutcome };
    return Promise.resolve(okOutcome);
  }

  const nextState: SharedMapsLoaderState = { apiKey: cleanKey };
  window.__sonicforgeGoogleMapsState = nextState;

  nextState.promise = new Promise<GoogleMapsLoadOutcome>((resolve) => {
    let settled = false;
    let authWatchTimer: number | null = null;
    const origConsoleError = console.error;

    const cleanupHooks = () => {
      console.error = origConsoleError;
      if (authWatchTimer !== null) {
        window.clearTimeout(authWatchTimer);
        authWatchTimer = null;
      }
    };

    const finish = (outcome: GoogleMapsLoadOutcome) => {
      if (settled) return;
      settled = true;
      cleanupHooks();
      nextState.outcome = outcome;
      nextState.promise = undefined;
      resolve(outcome);
    };

    console.error = (...args: unknown[]) => {
      origConsoleError.apply(console, args);
      const joined = args.map((a) => String(a ?? '')).join(' ');
      const detected = classifyGoogleMapsErrorText(joined);
      if (detected) {
        nextState.lastErrorCode = detected;
        finish({
          ok: false,
          errorKind: detected,
          errorMessage: describeGoogleMapsError(detected),
        });
      }
    };

    const prevAuthFail = window.gm_authFailure;
    window.gm_authFailure = () => {
      if (typeof prevAuthFail === 'function') prevAuthFail();
      const kind = nextState.lastErrorCode || 'auth_failed';
      nextState.lastErrorCode = kind;
      finish({
        ok: false,
        errorKind: kind,
        errorMessage: describeGoogleMapsError(kind),
      });
    };

    const verifySdkReady = async () => {
      try {
        if (!window.google?.maps) {
          finish({
            ok: false,
            errorKind: nextState.lastErrorCode || 'network_error',
            errorMessage: describeGoogleMapsError(nextState.lastErrorCode || 'network_error'),
          });
          return;
        }
        if (window.google.maps.importLibrary) {
          await window.google.maps.importLibrary('maps');
        }
        authWatchTimer = window.setTimeout(() => {
          const kind = nextState.lastErrorCode;
          if (kind) {
            finish({ ok: false, errorKind: kind, errorMessage: describeGoogleMapsError(kind) });
          } else {
            finish({ ok: true });
          }
        }, 350);
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err || '');
        const kind = classifyGoogleMapsErrorText(msg) || nextState.lastErrorCode || 'auth_failed';
        finish({ ok: false, errorKind: kind, errorMessage: describeGoogleMapsError(kind) });
      }
    };

    const existing = document.getElementById('sonicforge-google-maps-js') as HTMLScriptElement | null;
    if (existing) {
      if (window.google?.maps) {
        void verifySdkReady();
      } else {
        existing.addEventListener('load', () => void verifySdkReady(), { once: true });
        existing.addEventListener(
          'error',
          () =>
            finish({
              ok: false,
              errorKind: 'network_error',
              errorMessage: describeGoogleMapsError('network_error'),
            }),
          { once: true }
        );
      }
      return;
    }

    const script = document.createElement('script');
    script.id = 'sonicforge-google-maps-js';
    script.src = `https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(
      cleanKey
    )}&libraries=places&v=weekly`;
    script.async = true;
    script.defer = true;
    script.onload = () => void verifySdkReady();
    script.onerror = () =>
      finish({
        ok: false,
        errorKind: 'network_error',
        errorMessage: describeGoogleMapsError('network_error'),
      });
    document.head.appendChild(script);
  });

  return nextState.promise;
}

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return Number((2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a))).toFixed(1));
}

export async function searchGooglePlacesInBrowser(params: {
  apiKey: string;
  textQuery: string;
  lat?: number;
  lon?: number;
  categoryLabel: string;
}): Promise<{ results: LocalPlaceResult[]; centerLat?: number; centerLon?: number } | null> {
  const loaded = await loadGoogleMapsScript(params.apiKey);
  if (!loaded.ok || !window.google?.maps) return null;

  try {
    const placesLib = window.google.maps.importLibrary
      ? await window.google.maps.importLibrary('places')
      : window.google.maps.places;

    let biasLat = params.lat;
    let biasLon = params.lon;

    if (placesLib?.Place?.searchByText) {
      const request: Record<string, unknown> = {
        textQuery: params.textQuery,
        fields: [
          'id',
          'displayName',
          'formattedAddress',
          'location',
          'rating',
          'userRatingCount',
          'nationalPhoneNumber',
          'websiteURI',
          'googleMapsURI',
        ],
        maxResultCount: 10,
      };
      if (typeof biasLat === 'number' && typeof biasLon === 'number') {
        request.locationBias = {
          center: { lat: biasLat, lng: biasLon },
          radius: 12000,
        };
      }

      const { places } = await placesLib.Place.searchByText(request);
      if (Array.isArray(places) && places.length > 0) {
        const mapped: LocalPlaceResult[] = places.map((p: any, idx: number) => {
          const pLat = typeof p.location?.lat === 'function' ? p.location.lat() : p.location?.lat;
          const pLon = typeof p.location?.lng === 'function' ? p.location.lng() : p.location?.lng;
          if (typeof biasLat !== 'number' && typeof pLat === 'number') biasLat = pLat;
          if (typeof biasLon !== 'number' && typeof pLon === 'number') biasLon = pLon;
          const dist =
            typeof params.lat === 'number' &&
            typeof params.lon === 'number' &&
            typeof pLat === 'number' &&
            typeof pLon === 'number'
              ? haversineKm(params.lat, params.lon, pLat, pLon)
              : undefined;

          return {
            id: p.id || `gmaps-js-${idx}`,
            name: p.displayName || 'Unnamed Listing',
            categoryLabel: params.categoryLabel,
            address: p.formattedAddress || 'Address not published',
            lat: typeof pLat === 'number' ? pLat : undefined,
            lon: typeof pLon === 'number' ? pLon : undefined,
            distanceKm: dist,
            phone: p.nationalPhoneNumber || undefined,
            website: p.websiteURI || undefined,
            rating: typeof p.rating === 'number' ? p.rating : undefined,
            reviewCount: typeof p.userRatingCount === 'number' ? p.userRatingCount : undefined,
            ratingSource: typeof p.rating === 'number' ? 'Google Places' : undefined,
            mapUrl:
              p.googleMapsURI ||
              `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(
                `${p.displayName || ''} ${p.formattedAddress || ''}`
              )}`,
            source: 'Google Places',
          };
        });
        return { results: mapped, centerLat: biasLat, centerLon: biasLon };
      }
    }
    return null;
  } catch {
    return null;
  }
}
