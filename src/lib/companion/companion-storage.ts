import {
  doc,
  setDoc,
  getDoc,
  collection,
  query,
  where,
  getDocs,
  deleteDoc,
} from 'firebase/firestore';
import { firestore } from '@/lib/firebase';
import {
  CompanionFeedbackEntry,
  CompanionPreferencesProfile,
} from './types';

const PREFS_CACHE_PREFIX = 'sonicforge_companion_prefs_';
const FEEDBACK_CACHE_PREFIX = 'sonicforge_companion_feedback_';

function withTimeout<T>(promise: Promise<T>, ms = 3000): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) =>
      setTimeout(() => reject(new Error(`Firestore timeout after ${ms}ms`)), ms)
    ),
  ]);
}

/**
 * Loads user-consented music preferences.
 * Note: Sensitive emotional disclosures are NEVER stored here by default.
 */
export async function getCompanionPreferences(
  userId: string
): Promise<CompanionPreferencesProfile | null> {
  if (typeof window !== 'undefined') {
    try {
      const raw = localStorage.getItem(`${PREFS_CACHE_PREFIX}${userId}`);
      if (raw) return JSON.parse(raw) as CompanionPreferencesProfile;
    } catch {
      // ignore parse errors
    }
  }

  if (!firestore || !userId || userId === 'guest') return null;

  try {
    const ref = doc(firestore, 'companion_preferences', userId);
    const snap = await withTimeout(getDoc(ref), 2500);
    if (snap.exists()) {
      const data = snap.data() as CompanionPreferencesProfile;
      if (typeof window !== 'undefined' && data.savePreferencesOptIn) {
        localStorage.setItem(`${PREFS_CACHE_PREFIX}${userId}`, JSON.stringify(data));
      }
      return data;
    }
  } catch (err) {
    console.warn('Companion preferences load notice:', err);
  }
  return null;
}

export async function saveCompanionPreferences(
  profile: CompanionPreferencesProfile
): Promise<void> {
  if (!profile.savePreferencesOptIn) {
    // Respect opt-out: do not persist preferences when opt-in is false
    return;
  }

  if (typeof window !== 'undefined') {
    localStorage.setItem(`${PREFS_CACHE_PREFIX}${profile.userId}`, JSON.stringify(profile));
  }

  if (firestore && profile.userId && profile.userId !== 'guest') {
    try {
      await withTimeout(
        setDoc(doc(firestore, 'companion_preferences', profile.userId), profile, { merge: true }),
        3000
      );
    } catch (err) {
      console.warn('Firestore companion_preferences save notice:', err);
    }
  }
}

export async function deleteCompanionPreferences(userId: string): Promise<void> {
  if (typeof window !== 'undefined') {
    localStorage.removeItem(`${PREFS_CACHE_PREFIX}${userId}`);
  }
  if (firestore && userId && userId !== 'guest') {
    try {
      await withTimeout(deleteDoc(doc(firestore, 'companion_preferences', userId)), 2500);
    } catch (err) {
      console.warn('Firestore companion_preferences delete notice:', err);
    }
  }
}

export async function getCompanionFeedback(
  userId: string
): Promise<CompanionFeedbackEntry[]> {
  let localItems: CompanionFeedbackEntry[] = [];
  if (typeof window !== 'undefined') {
    try {
      const raw = localStorage.getItem(`${FEEDBACK_CACHE_PREFIX}${userId}`);
      if (raw) localItems = JSON.parse(raw) as CompanionFeedbackEntry[];
    } catch {
      localItems = [];
    }
  }

  if (!firestore || !userId || userId === 'guest') return localItems;

  try {
    const q = query(
      collection(firestore, 'companion_feedback'),
      where('userId', '==', userId)
    );
    const snap = await withTimeout(getDocs(q), 3000);
    if (!snap.empty) {
      const remote: CompanionFeedbackEntry[] = [];
      snap.forEach((docSnap) => remote.push(docSnap.data() as CompanionFeedbackEntry));
      remote.sort((a, b) => b.createdAt - a.createdAt);
      if (typeof window !== 'undefined') {
        localStorage.setItem(`${FEEDBACK_CACHE_PREFIX}${userId}`, JSON.stringify(remote.slice(0, 40)));
      }
      return remote;
    }
  } catch (err) {
    console.warn('Firestore companion_feedback load notice:', err);
  }

  return localItems;
}

export async function saveCompanionFeedback(
  entry: CompanionFeedbackEntry,
  persistOptIn: boolean
): Promise<void> {
  if (!persistOptIn) return;

  if (typeof window !== 'undefined') {
    const current = await getCompanionFeedback(entry.userId).catch(() => []);
    const next = [entry, ...current.filter((f) => f.id !== entry.id)].slice(0, 40);
    localStorage.setItem(`${FEEDBACK_CACHE_PREFIX}${entry.userId}`, JSON.stringify(next));
  }

  if (firestore && entry.userId && entry.userId !== 'guest') {
    try {
      await withTimeout(
        setDoc(doc(firestore, 'companion_feedback', entry.id), entry),
        3000
      );
    } catch (err) {
      console.warn('Firestore companion_feedback save notice:', err);
    }
  }
}

export async function clearAllCompanionFeedback(userId: string): Promise<void> {
  if (typeof window !== 'undefined') {
    localStorage.removeItem(`${FEEDBACK_CACHE_PREFIX}${userId}`);
  }
  if (firestore && userId && userId !== 'guest') {
    try {
      const q = query(
        collection(firestore, 'companion_feedback'),
        where('userId', '==', userId)
      );
      const snap = await withTimeout(getDocs(q), 3000);
      await Promise.all(snap.docs.map((d) => deleteDoc(d.ref)));
    } catch (err) {
      console.warn('Firestore companion_feedback clear notice:', err);
    }
  }
}
