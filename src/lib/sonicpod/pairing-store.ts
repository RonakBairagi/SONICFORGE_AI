import crypto from 'node:crypto';
import os from 'node:os';
import type { LyricsLookupResult } from '../companion/lyrics-lookup';

export interface SonicPodTrackSummary {
  title: string;
  artist: string;
  album?: string;
  languageTag?: string;
  artworkUrl?: string;
  authorizedUrl?: string;
  isPreview: boolean;
}

export interface SonicPodPlaybackSnapshot {
  isPlaying: boolean;
  currentTimeSec: number;
  durationSec: number;
  updatedAt: number;
}

export interface SonicPodDisplayState {
  status: 'idle' | 'listening' | 'playing' | 'paused' | 'error';
  assistantMessage?: string;
  outputDeviceLabel?: string;
  inputDeviceLabel?: string;
  track: SonicPodTrackSummary | null;
  playback: SonicPodPlaybackSnapshot | null;
  lyrics: LyricsLookupResult | null;
}

export interface PairingSession {
  code: string;
  hostToken: string;
  createdAt: number;
  expiresAt: number;
  updatedAt: number;
  connectedClients: number;
  displayConnected: boolean;
  disconnected: boolean;
  state: SonicPodDisplayState;
}

type SessionListener = (session: PairingSession) => void;

const globalStore = globalThis as unknown as {
  __sonicpodPairings?: Map<string, PairingSession>;
  __sonicpodListeners?: Map<string, Set<SessionListener>>;
};

function getPairingsMap(): Map<string, PairingSession> {
  if (!globalStore.__sonicpodPairings) {
    globalStore.__sonicpodPairings = new Map();
  }
  return globalStore.__sonicpodPairings;
}

function getListenersMap(): Map<string, Set<SessionListener>> {
  if (!globalStore.__sonicpodListeners) {
    globalStore.__sonicpodListeners = new Map();
  }
  return globalStore.__sonicpodListeners;
}

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const SESSION_TTL_MS = 4 * 60 * 60 * 1000; // 4 hours

export function generatePairingCode(length = 6): string {
  const bytes = crypto.randomBytes(length);
  let code = '';
  for (let i = 0; i < length; i++) {
    code += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return code;
}

export function normalizePairingCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
}

export function purgeExpiredPairings(now = Date.now()): void {
  const map = getPairingsMap();
  const listeners = getListenersMap();
  Array.from(map.entries()).forEach(([code, session]) => {
    if (session.expiresAt <= now) {
      map.delete(code);
      listeners.delete(code);
    }
  });
}

function notifyListeners(code: string, session: PairingSession): void {
  const subs = getListenersMap().get(code);
  if (!subs) return;
  Array.from(subs).forEach((listener) => {
    try {
      listener(session);
    } catch {
      // ignore closed listener
    }
  });
}

export function createPairingSession(initialState?: Partial<SonicPodDisplayState>): PairingSession {
  purgeExpiredPairings();
  const map = getPairingsMap();

  let code = generatePairingCode(6);
  while (map.has(code)) {
    code = generatePairingCode(6);
  }

  const now = Date.now();
  const session: PairingSession = {
    code,
    hostToken: crypto.randomBytes(16).toString('hex'),
    createdAt: now,
    expiresAt: now + SESSION_TTL_MS,
    updatedAt: now,
    connectedClients: 0,
    displayConnected: false,
    disconnected: false,
    state: {
      status: initialState?.status || 'idle',
      assistantMessage: initialState?.assistantMessage || 'Connected to SonicPod Host. Waiting for playback or voice commands.',
      outputDeviceLabel: initialState?.outputDeviceLabel,
      inputDeviceLabel: initialState?.inputDeviceLabel,
      track: initialState?.track || null,
      playback: initialState?.playback || null,
      lyrics: initialState?.lyrics || null,
    },
  };

  map.set(code, session);
  return session;
}

export function getPairingSession(rawCode: string): PairingSession | null {
  purgeExpiredPairings();
  const code = normalizePairingCode(rawCode);
  if (!code) return null;
  return getPairingsMap().get(code) || null;
}

export function subscribeToPairing(codeRaw: string, listener: SessionListener): () => void {
  const code = normalizePairingCode(codeRaw);
  const listeners = getListenersMap();
  let set = listeners.get(code);
  if (!set) {
    set = new Set();
    listeners.set(code, set);
  }
  set.add(listener);

  const session = getPairingSession(code);
  if (session) {
    session.connectedClients = set.size;
    session.displayConnected = set.size > 0 && !session.disconnected;
    notifyListeners(code, session);
  }

  return () => {
    const currentSet = listeners.get(code);
    if (!currentSet) return;
    currentSet.delete(listener);
    const active = getPairingSession(code);
    if (active) {
      active.connectedClients = currentSet.size;
      active.displayConnected = currentSet.size > 0 && !active.disconnected;
      notifyListeners(code, active);
    }
    if (currentSet.size === 0) {
      listeners.delete(code);
    }
  };
}

export function touchDisplayPoll(codeRaw: string): PairingSession | null {
  const session = getPairingSession(codeRaw);
  if (!session || session.disconnected) return session;
  if (!session.displayConnected) {
    session.displayConnected = true;
    session.connectedClients = Math.max(1, session.connectedClients);
    session.updatedAt = Date.now();
    notifyListeners(session.code, session);
  }
  return session;
}

export function updatePairingState(
  codeRaw: string,
  hostToken: string,
  patch: Partial<SonicPodDisplayState>
): { ok: boolean; status: number; session?: PairingSession; error?: string } {
  const session = getPairingSession(codeRaw);
  if (!session) {
    return { ok: false, status: 404, error: 'Pairing code expired or does not exist.' };
  }
  if (session.hostToken !== hostToken) {
    return { ok: false, status: 403, error: 'Invalid host token for this pairing session.' };
  }
  if (session.disconnected) {
    return { ok: false, status: 410, error: 'Pairing session was disconnected.' };
  }

  session.state = {
    ...session.state,
    ...patch,
  };
  session.updatedAt = Date.now();
  notifyListeners(session.code, session);
  return { ok: true, status: 200, session };
}

export function disconnectPairingSession(
  codeRaw: string,
  hostToken?: string
): { ok: boolean; status: number; error?: string } {
  const session = getPairingSession(codeRaw);
  if (!session) {
    return { ok: false, status: 404, error: 'Pairing session not found.' };
  }
  // Allow either the laptop host (with token) or the paired phone display (holding the session code) to disconnect cleanly.
  if (hostToken && session.hostToken !== hostToken) {
    return { ok: false, status: 403, error: 'Invalid host token.' };
  }

  session.disconnected = true;
  session.displayConnected = false;
  session.updatedAt = Date.now();
  session.state = {
    ...session.state,
    status: 'idle',
    assistantMessage: 'Pairing disconnected.',
    playback: session.state.playback ? { ...session.state.playback, isPlaying: false } : null,
  };
  notifyListeners(session.code, session);
  return { ok: true, status: 200 };
}

export function toPublicPairingSnapshot(session: PairingSession) {
  return {
    code: session.code,
    createdAt: session.createdAt,
    expiresAt: session.expiresAt,
    updatedAt: session.updatedAt,
    displayConnected: session.displayConnected,
    connectedClients: session.connectedClients,
    disconnected: session.disconnected,
    state: session.state,
  };
}

export function detectLocalLanCandidates(hostHeader?: string | null): {
  lanAddresses: string[];
  recommendedBaseUrl: string | null;
  port: string;
} {
  const parsedPort = hostHeader?.includes(':')
    ? hostHeader.split(':').pop() || process.env.PORT || '3000'
    : process.env.PORT || '3000';
  const port = /^\d+$/.test(parsedPort) ? parsedPort : '3000';

  const interfaces = os.networkInterfaces();
  const ipv4Candidates: string[] = [];

  for (const [ifaceName, addrs] of Object.entries(interfaces)) {
    if (!addrs) continue;
    // Deprioritize virtual adapters like vEthernet / VMware / VirtualBox when possible
    const isVirtual = /vethernet|vmware|virtualbox|vbox|wsl|loopback|tailscale|docker/i.test(ifaceName);
    for (const addr of addrs) {
      if (addr.family !== 'IPv4' || addr.internal) continue;
      if (addr.address.startsWith('169.254.')) continue; // link-local apipa
      if (!isVirtual) {
        ipv4Candidates.unshift(addr.address);
      } else {
        ipv4Candidates.push(addr.address);
      }
    }
  }

  // Sort RFC1918 home/college Wi-Fi addresses first (192.168.*, then 10.*, then 172.*)
  const unique = Array.from(new Set(ipv4Candidates)).sort((a, b) => {
    const rank = (ip: string) =>
      ip.startsWith('192.168.') ? 0 : ip.startsWith('10.') ? 1 : ip.startsWith('172.') ? 2 : 3;
    return rank(a) - rank(b);
  });

  const isLocalRequest =
    !hostHeader ||
    hostHeader.startsWith('localhost') ||
    hostHeader.startsWith('127.0.0.1') ||
    /^(192\.168\.|10\.|172\.)/.test(hostHeader);

  const recommendedBaseUrl =
    isLocalRequest && unique.length > 0 ? `http://${unique[0]}:${port}` : null;

  return {
    lanAddresses: unique,
    recommendedBaseUrl,
    port,
  };
}
