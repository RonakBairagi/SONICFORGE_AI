'use client';

import {
  doc,
  getDoc,
  onSnapshot,
  setDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import { firestore } from '@/lib/firebase';
import type { SonicPodDisplayState } from './pairing-store';

export type RelayMode = 'local_lan' | 'cloud_firestore' | 'cloud_redis';

export interface CloudPairingDocument {
  code: string;
  hostTokenHash: string;
  createdAt: number;
  expiresAt: number;
  updatedAt: number;
  displayConnected: boolean;
  connectedClients: number;
  disconnected: boolean;
  state: SonicPodDisplayState;
}

export function buildCloudSessionDocId(code: string, pairSecret: string): string {
  const safeCode = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const safeSecret = pairSecret.replace(/[^A-Za-z0-9_-]/g, '');
  return `${safeCode}_${safeSecret}`;
}

export async function sha256HexClient(raw: string): Promise<string> {
  if (typeof window === 'undefined' || !window.crypto?.subtle) {
    // Fallback deterministic non-empty hash when SubtleCrypto unavailable (non-secure HTTP contexts)
    let h = 2166136261;
    for (let i = 0; i < raw.length; i++) {
      h ^= raw.charCodeAt(i);
      h = Math.imul(h, 16777619);
    }
    return `fnv_${(h >>> 0).toString(16)}`;
  }
  const bytes = new TextEncoder().encode(raw);
  const digest = await window.crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function publishSonicPodToCloudRelay(params: {
  code: string;
  pairSecret: string;
  hostToken: string;
  expiresAt: number;
  createdAt?: number;
  disconnected?: boolean;
  displayConnected?: boolean;
  state: SonicPodDisplayState;
}): Promise<{ ok: boolean; errorCode?: string; error?: string }> {
  if (!firestore) {
    return {
      ok: false,
      errorCode: 'FIREBASE_UNAVAILABLE',
      error: 'Firebase Firestore client is not initialized.',
    };
  }

  try {
    const docId = buildCloudSessionDocId(params.code, params.pairSecret);
    const hostTokenHash = await sha256HexClient(params.hostToken);
    const ref = doc(firestore, 'sonicpod_sessions', docId);
    const now = Date.now();

    await setDoc(
      ref,
      {
        code: params.code,
        hostTokenHash,
        createdAt: params.createdAt || now,
        expiresAt: params.expiresAt,
        updatedAt: now,
        displayConnected: params.displayConnected ?? false,
        connectedClients: params.displayConnected ? 1 : 0,
        disconnected: Boolean(params.disconnected),
        state: JSON.parse(JSON.stringify(params.state)),
      },
      { merge: true }
    );

    return { ok: true };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Firestore relay write failed';
    const isPermDenied =
      msg.toLowerCase().includes('permission') ||
      (typeof err === 'object' &&
        err !== null &&
        'code' in err &&
        (err as { code?: string }).code === 'permission-denied');

    return {
      ok: false,
      errorCode: isPermDenied ? 'FIRESTORE_RULES_REQUIRED' : 'FIRESTORE_WRITE_FAILED',
      error: isPermDenied
        ? 'Firebase Firestore blocked the SonicPod relay write. Publish the updated firestore.rules (`sonicpod_sessions`) in Firebase Console or set UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN on Vercel.'
        : msg,
    };
  }
}

export async function acknowledgePhoneDisplayInFirestore(params: {
  code: string;
  pairSecret: string;
  disconnected?: boolean;
}): Promise<boolean> {
  if (!firestore) return false;
  try {
    const docId = buildCloudSessionDocId(params.code, params.pairSecret);
    const ref = doc(firestore, 'sonicpod_sessions', docId);
    const snap = await getDoc(ref);
    if (!snap.exists()) return false;
    const data = snap.data() as CloudPairingDocument;
    await setDoc(
      ref,
      {
        hostTokenHash: data.hostTokenHash,
        displayConnected: params.disconnected ? false : true,
        disconnected: params.disconnected ? true : data.disconnected,
        updatedAt: Date.now(),
      },
      { merge: true }
    );
    return true;
  } catch {
    return false;
  }
}

export function subscribeSonicPodCloudRelay(params: {
  code: string;
  pairSecret: string;
  onSnapshotData: (docData: CloudPairingDocument | null) => void;
  onError: (info: { code: string; message: string }) => void;
}): Unsubscribe | null {
  if (!firestore) {
    params.onError({
      code: 'FIREBASE_UNAVAILABLE',
      message: 'Firebase Firestore client is not available.',
    });
    return null;
  }

  const docId = buildCloudSessionDocId(params.code, params.pairSecret);
  const ref = doc(firestore, 'sonicpod_sessions', docId);

  return onSnapshot(
    ref,
    (snap) => {
      if (!snap.exists()) {
        params.onSnapshotData(null);
        return;
      }
      const data = snap.data() as CloudPairingDocument;
      params.onSnapshotData(data);
    },
    (err) => {
      const code = (err as { code?: string })?.code || 'unknown';
      params.onError({
        code,
        message:
          code === 'permission-denied'
            ? 'Firestore permission denied for `sonicpod_sessions`. Deploy the updated `firestore.rules` in Firebase Console to enable free cloud phone sync on Vercel.'
            : err.message || 'Cloud relay connection interrupted.',
      });
    }
  );
}
