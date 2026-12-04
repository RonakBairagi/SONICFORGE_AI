'use client';

import {
  doc,
  getDoc,
  onSnapshot,
  setDoc,
  type Unsubscribe,
} from 'firebase/firestore';
import { firebaseConfig, firestore } from '@/lib/firebase';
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

const FIRESTORE_TIMEOUT_MS = 5000;

export function buildCloudSessionDocId(code: string, pairSecret: string): string {
  const safeCode = code.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const safeSecret = pairSecret.replace(/[^A-Za-z0-9_-]/g, '');
  return `${safeCode}_${safeSecret}`;
}

export async function sha256HexClient(raw: string): Promise<string> {
  if (typeof window === 'undefined' || !window.crypto?.subtle) {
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

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error(`${label} timed out after ${Math.round(ms / 1000)}s.`));
    }, ms);
    promise.then(
      (val) => {
        clearTimeout(timer);
        resolve(val);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

/**
 * Fast REST check before invoking Firebase Web SDK `setDoc`, because Firebase SDK v10
 * silently queues writes forever if the `(default)` Firestore database has not been created.
 */
async function probeFirestoreDatabase(timeoutMs = 3500): Promise<{
  reachable: boolean;
  errorCode?: string;
  error?: string;
}> {
  const projectId = firebaseConfig?.projectId;
  if (!projectId) {
    return {
      reachable: false,
      errorCode: 'FIREBASE_UNAVAILABLE',
      error: 'Firebase project configuration is missing.',
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const probeUrl = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      projectId
    )}/databases/(default)/documents/sonicpod_sessions/_healthcheck`;
    const res = await fetch(probeUrl, {
      method: 'GET',
      signal: controller.signal,
      cache: 'no-store',
    });

    // If database doesn't exist, Google returns 404 with message mentioning "does not exist"
    if (res.status === 404) {
      const bodyText = await res.text().catch(() => '');
      if (/does not exist|datastore\/setup|NOT_FOUND/i.test(bodyText) && bodyText.includes('database (default)')) {
        return {
          reachable: false,
          errorCode: 'FIRESTORE_DATABASE_MISSING',
          error: `Cloud Firestore database is not created yet for Firebase project "${projectId}". Enable Firestore in Firebase Console (and publish firestore.rules), add free Upstash Redis keys on Vercel, or switch to Local Wi-Fi mode locally.`,
        };
      }
      // 404 for the dummy document itself (when DB exists & rules permit get on null) means DB IS live!
      return { reachable: true };
    }

    if (res.status === 403) {
      return {
        reachable: false,
        errorCode: 'FIRESTORE_RULES_REQUIRED',
        error:
          'Cloud Firestore is active, but security rules blocked `sonicpod_sessions`. Publish the updated `firestore.rules` in Firebase Console to allow pairing sessions.',
      };
    }

    return { reachable: true };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      reachable: false,
      errorCode: isAbort ? 'FIRESTORE_TIMEOUT' : 'FIRESTORE_NETWORK_ERROR',
      error: isAbort
        ? 'Could not reach Cloud Firestore in time. Check internet access or switch to Local Wi-Fi mode.'
        : 'Network error reaching Cloud Firestore.',
    };
  } finally {
    clearTimeout(timer);
  }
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
  skipProbe?: boolean;
}): Promise<{ ok: boolean; errorCode?: string; error?: string }> {
  if (!firestore) {
    return {
      ok: false,
      errorCode: 'FIREBASE_UNAVAILABLE',
      error: 'Firebase Firestore client is not initialized.',
    };
  }

  if (!params.skipProbe) {
    const probe = await probeFirestoreDatabase();
    if (!probe.reachable) {
      return {
        ok: false,
        errorCode: probe.errorCode,
        error: probe.error,
      };
    }
  }

  try {
    const docId = buildCloudSessionDocId(params.code, params.pairSecret);
    const hostTokenHash = await sha256HexClient(params.hostToken);
    const ref = doc(firestore, 'sonicpod_sessions', docId);
    const now = Date.now();

    await withTimeout(
      setDoc(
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
      ),
      FIRESTORE_TIMEOUT_MS,
      'Cloud Firestore write'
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
      errorCode: isPermDenied
        ? 'FIRESTORE_RULES_REQUIRED'
        : msg.includes('timed out')
          ? 'FIRESTORE_TIMEOUT'
          : 'FIRESTORE_WRITE_FAILED',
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
    const snap = await withTimeout(getDoc(ref), 4000, 'Firestore session check');
    if (!snap.exists()) return false;
    const data = snap.data() as CloudPairingDocument;
    await withTimeout(
      setDoc(
        ref,
        {
          hostTokenHash: data.hostTokenHash,
          displayConnected: params.disconnected ? false : true,
          disconnected: params.disconnected ? true : data.disconnected,
          updatedAt: Date.now(),
        },
        { merge: true }
      ),
      4000,
      'Firestore acknowledge'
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
