'use client';

import type { LyricsLookupResult } from '@/lib/companion/lyrics-lookup';
import {
  publishSonicPodToCloudRelay,
  type RelayMode,
} from './cloud-relay';
import type { SonicPodDisplayState } from './pairing-store';

export interface ActiveHostPairing {
  code: string;
  pairSecret: string;
  hostToken: string;
  mode: RelayMode;
  port: string;
  isLocalEnvironment: boolean;
  upstashConfigured: boolean;
  lanAddresses: string[];
  displayUrl: string;
  alternateUrls: string[];
  qrSvg: string;
  lanUnavailableReason?: string | null;
  createdAt: number;
  expiresAt: number;
  displayConnected: boolean;
  connectedClients: number;
  lastState: SonicPodDisplayState;
}

const STORAGE_KEY = 'sonicforge_active_sonicpod_pairing_v2';
const EVENT_NAME = 'sonicforge:pairing-updated';

export function getStoredHostPairing(): ActiveHostPairing | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as ActiveHostPairing;
    if (!parsed || !parsed.code || !parsed.hostToken || parsed.expiresAt <= Date.now()) {
      window.localStorage.removeItem(STORAGE_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export function setStoredHostPairing(pairing: ActiveHostPairing | null): void {
  if (typeof window === 'undefined') return;
  try {
    if (!pairing) {
      window.localStorage.removeItem(STORAGE_KEY);
    } else {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(pairing));
    }
    window.dispatchEvent(new CustomEvent(EVENT_NAME, { detail: pairing }));
  } catch {
    // ignore storage quota errors
  }
}

export function subscribeStoredHostPairing(
  cb: (pairing: ActiveHostPairing | null) => void
): () => void {
  if (typeof window === 'undefined') return () => {};
  const handler = (ev: Event) => {
    const custom = ev as CustomEvent<ActiveHostPairing | null>;
    cb(custom.detail ?? getStoredHostPairing());
  };
  const storageHandler = (ev: StorageEvent) => {
    if (ev.key === STORAGE_KEY) {
      cb(getStoredHostPairing());
    }
  };
  window.addEventListener(EVENT_NAME, handler);
  window.addEventListener('storage', storageHandler);
  return () => {
    window.removeEventListener(EVENT_NAME, handler);
    window.removeEventListener('storage', storageHandler);
  };
}

export async function broadcastSonicPodPatch(
  pairing: ActiveHostPairing,
  patch: Partial<SonicPodDisplayState>
): Promise<{
  ok: boolean;
  nextPairing: ActiveHostPairing;
  cloudError?: string;
  cloudErrorCode?: string;
  sessionGone?: boolean;
}> {
  const nextState: SonicPodDisplayState = {
    ...pairing.lastState,
    ...patch,
  };

  const nextPairing: ActiveHostPairing = {
    ...pairing,
    lastState: nextState,
  };
  setStoredHostPairing(nextPairing);

  if (pairing.mode === 'cloud_firestore') {
    const cloudRes = await publishSonicPodToCloudRelay({
      code: pairing.code,
      pairSecret: pairing.pairSecret,
      hostToken: pairing.hostToken,
      createdAt: pairing.createdAt,
      expiresAt: pairing.expiresAt,
      displayConnected: pairing.displayConnected,
      state: nextState,
    });

    // Also attempt best-effort server update when local/redis
    fetch('/api/sonicpod/display', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        code: pairing.code,
        hostToken: pairing.hostToken,
        patch,
      }),
    }).catch(() => {});

    return {
      ok: cloudRes.ok,
      nextPairing,
      cloudError: cloudRes.error,
      cloudErrorCode: cloudRes.errorCode,
    };
  }

  try {
    const res = await fetch('/api/sonicpod/display', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        code: pairing.code,
        hostToken: pairing.hostToken,
        patch,
      }),
    });

    if (res.status === 404 || res.status === 410) {
      return { ok: false, nextPairing, sessionGone: true };
    }
    return { ok: res.ok, nextPairing };
  } catch {
    return { ok: false, nextPairing };
  }
}

export async function fetchLyricsForTrack(params: {
  title: string;
  artist?: string;
  album?: string;
  isPreview: boolean;
  userProvidedLyrics?: string;
}): Promise<LyricsLookupResult | null> {
  try {
    const res = await fetch('/api/companion/lyrics', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(params),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as LyricsLookupResult & { success?: boolean };
    return data.success ? data : null;
  } catch {
    return null;
  }
}
