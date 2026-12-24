'use client';

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import {
  User,
  browserLocalPersistence,
  setPersistence,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  signOut as fbSignOut,
  sendPasswordResetEmail,
  updateProfile,
} from 'firebase/auth';
import { auth, googleProvider } from '@/lib/firebase';
import { saveUserProfile, getUserProfile } from '@/lib/firestore-service';
import type { ExperienceLevel, UserProfile } from '@/types';

const EXPERIENCE_STORAGE_KEY = 'sonicforge_experience_level';
const ONBOARDING_STORAGE_KEY = 'sonicforge_onboarding_completed';

interface AuthContextType {
  user: User | null;
  profile: UserProfile | null;
  loading: boolean;
  experienceLevel: ExperienceLevel;
  onboardingCompleted: boolean;
  redirectError: string | null;
  setExperienceLevel: (level: ExperienceLevel) => Promise<void>;
  completeOnboarding: (level: ExperienceLevel) => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  signInWithGoogleRedirect: () => Promise<void>;
  loginWithEmail: (email: string, pass: string) => Promise<void>;
  registerWithEmail: (email: string, pass: string, name?: string) => Promise<void>;
  sendResetEmail: (email: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextType | undefined>(undefined);

function readStoredExperienceLevel(): ExperienceLevel {
  if (typeof window === 'undefined') return 'beginner';
  const raw = window.localStorage.getItem(EXPERIENCE_STORAGE_KEY);
  if (raw === 'beginner' || raw === 'intermediate' || raw === 'professional') {
    return raw;
  }
  return 'beginner';
}

function readStoredOnboardingCompleted(): boolean {
  if (typeof window === 'undefined') return false;
  return window.localStorage.getItem(ONBOARDING_STORAGE_KEY) === 'true';
}

export function formatFirebaseAuthError(err: unknown): {
  code: string;
  message: string;
  unauthorizedDomain?: string;
  cancelled?: boolean;
} {
  const fbErr = err as { code?: string; message?: string };
  const code = fbErr?.code || '';

  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return {
      code,
      message: 'Google sign-in popup was closed before completing.',
      cancelled: true,
    };
  }
  if (code === 'auth/unauthorized-domain') {
    const hostname = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
    return {
      code,
      unauthorizedDomain: hostname,
      message: `Google Sign-In is blocked because "${hostname}" is not listed under Firebase Authentication → Settings → Authorized domains.`,
    };
  }
  if (code === 'auth/operation-not-allowed') {
    return {
      code,
      message:
        'Google Sign-In is not enabled in Firebase Console yet. Enable the Google provider under Authentication → Sign-in method.',
    };
  }
  if (code === 'auth/popup-blocked') {
    return {
      code,
      message:
        'Your browser blocked the Google Sign-In popup. Allow popups for this site or use the redirect button below.',
    };
  }
  if (code === 'auth/account-exists-with-different-credential') {
    return {
      code,
      message:
        'An account already exists with this email using email & password sign-in. Sign in with your password instead.',
    };
  }
  if (code === 'auth/network-request-failed') {
    return {
      code,
      message: 'Network error reaching Firebase Authentication. Check your internet connection and retry.',
    };
  }

  return {
    code,
    message: err instanceof Error ? err.message : 'Google authentication failed.',
  };
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [experienceLevel, setExperienceState] = useState<ExperienceLevel>('beginner');
  const [onboardingCompleted, setOnboardingCompletedState] = useState<boolean>(false);
  const [redirectError, setRedirectError] = useState<string | null>(null);

  const syncedUidRef = useRef<string | null>(null);
  const googleAuthBusyRef = useRef<boolean>(false);

  const syncSignedInUserProfile = useCallback(async (fbUser: User, explicitProvider?: string) => {
    if (syncedUidRef.current === fbUser.uid) {
      const existing = await getUserProfile(fbUser.uid).catch(() => null);
      if (existing) {
        setProfile(existing);
        if (existing.preferences?.experienceLevel) {
          setExperienceState(existing.preferences.experienceLevel);
          if (typeof window !== 'undefined') {
            window.localStorage.setItem(EXPERIENCE_STORAGE_KEY, existing.preferences.experienceLevel);
          }
        }
        if (typeof existing.preferences?.onboardingCompleted === 'boolean') {
          setOnboardingCompletedState(existing.preferences.onboardingCompleted);
          if (typeof window !== 'undefined') {
            window.localStorage.setItem(
              ONBOARDING_STORAGE_KEY,
              String(existing.preferences.onboardingCompleted)
            );
          }
        }
        return existing;
      }
    }

    syncedUidRef.current = fbUser.uid;
    const existing = await getUserProfile(fbUser.uid).catch(() => null);
    const localExp = readStoredExperienceLevel();
    const localDone = readStoredOnboardingCompleted();

    const merged: UserProfile = existing
      ? {
          ...existing,
          email: fbUser.email || existing.email,
          displayName: fbUser.displayName || existing.displayName,
          photoURL: fbUser.photoURL ?? existing.photoURL,
          lastLoginAt: Date.now(),
          preferences: {
            ...existing.preferences,
            experienceLevel: existing.preferences?.experienceLevel || localExp,
            onboardingCompleted:
              existing.preferences?.onboardingCompleted ?? localDone,
          },
        }
      : {
          uid: fbUser.uid,
          email: fbUser.email,
          displayName:
            fbUser.displayName || fbUser.email?.split('@')[0] || 'Producer',
          photoURL: fbUser.photoURL,
          createdAt: Date.now(),
          lastLoginAt: Date.now(),
          providerId: explicitProvider || fbUser.providerData[0]?.providerId || 'password',
          preferences: {
            experienceLevel: localExp,
            onboardingCompleted: localDone,
          },
        };

    await saveUserProfile(merged);
    setProfile(merged);
    if (merged.preferences?.experienceLevel) {
      setExperienceState(merged.preferences.experienceLevel);
    }
    if (typeof merged.preferences?.onboardingCompleted === 'boolean') {
      setOnboardingCompletedState(merged.preferences.onboardingCompleted);
    }
    return merged;
  }, []);

  useEffect(() => {
    setExperienceState(readStoredExperienceLevel());
    setOnboardingCompletedState(readStoredOnboardingCompleted());

    if (!auth) {
      setLoading(false);
      return;
    }

    setPersistence(auth, browserLocalPersistence).catch(() => {});

    // Handle redirect sign-in returns gracefully and expose real errors
    getRedirectResult(auth)
      .then(async (result) => {
        if (result?.user) {
          await syncSignedInUserProfile(result.user, 'google.com');
        }
      })
      .catch((err) => {
        const parsed = formatFirebaseAuthError(err);
        if (!parsed.cancelled) {
          setRedirectError(parsed.message);
        }
      });

    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      setUser(currentUser);
      if (currentUser) {
        try {
          await syncSignedInUserProfile(currentUser);
        } catch (e) {
          console.warn('Error loading user profile:', e);
        }
      } else {
        syncedUidRef.current = null;
        setProfile(null);
      }
      setLoading(false);
    });

    return () => unsubscribe();
  }, [syncSignedInUserProfile]);

  const refreshProfile = async () => {
    if (user) {
      const p = await getUserProfile(user.uid);
      if (p) {
        setProfile(p);
        if (p.preferences?.experienceLevel) {
          setExperienceState(p.preferences.experienceLevel);
        }
        if (typeof p.preferences?.onboardingCompleted === 'boolean') {
          setOnboardingCompletedState(p.preferences.onboardingCompleted);
        }
      }
    }
  };

  const setExperienceLevel = async (level: ExperienceLevel) => {
    setExperienceState(level);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(EXPERIENCE_STORAGE_KEY, level);
    }
    if (profile) {
      const updated: UserProfile = {
        ...profile,
        preferences: {
          ...profile.preferences,
          experienceLevel: level,
        },
      };
      setProfile(updated);
      await saveUserProfile(updated);
    }
  };

  const completeOnboarding = async (level: ExperienceLevel) => {
    setExperienceState(level);
    setOnboardingCompletedState(true);
    if (typeof window !== 'undefined') {
      window.localStorage.setItem(EXPERIENCE_STORAGE_KEY, level);
      window.localStorage.setItem(ONBOARDING_STORAGE_KEY, 'true');
    }
    if (profile) {
      const updated: UserProfile = {
        ...profile,
        preferences: {
          ...profile.preferences,
          experienceLevel: level,
          onboardingCompleted: true,
        },
      };
      setProfile(updated);
      await saveUserProfile(updated);
    }
  };

  const signInWithGoogle = async () => {
    if (!auth || !googleProvider) throw new Error('Firebase Auth is not initialized.');
    if (googleAuthBusyRef.current) return;
    googleAuthBusyRef.current = true;
    setRedirectError(null);
    try {
      await setPersistence(auth, browserLocalPersistence).catch(() => {});
      const result = await signInWithPopup(auth, googleProvider);
      if (result.user) {
        await syncSignedInUserProfile(result.user, 'google.com');
      }
    } catch (err: unknown) {
      const fbErr = err as { code?: string };
      // Only auto-redirect if the browser actively blocked the popup — never redirect on user close/cancel!
      if (fbErr?.code === 'auth/popup-blocked') {
        await signInWithRedirect(auth, googleProvider);
        return;
      }
      throw err;
    } finally {
      googleAuthBusyRef.current = false;
    }
  };

  const signInWithGoogleRedirect = async () => {
    if (!auth || !googleProvider) throw new Error('Firebase Auth is not initialized.');
    if (googleAuthBusyRef.current) return;
    googleAuthBusyRef.current = true;
    setRedirectError(null);
    try {
      await setPersistence(auth, browserLocalPersistence).catch(() => {});
      await signInWithRedirect(auth, googleProvider);
    } finally {
      googleAuthBusyRef.current = false;
    }
  };

  const loginWithEmail = async (email: string, pass: string) => {
    if (!auth) throw new Error('Firebase Auth is not initialized');
    await setPersistence(auth, browserLocalPersistence).catch(() => {});
    await signInWithEmailAndPassword(auth, email, pass);
  };

  const registerWithEmail = async (email: string, pass: string, name?: string) => {
    if (!auth) throw new Error('Firebase Auth is not initialized');
    await setPersistence(auth, browserLocalPersistence).catch(() => {});
    const res = await createUserWithEmailAndPassword(auth, email, pass);
    if (res.user && name) {
      await updateProfile(res.user, { displayName: name });
    }
    await syncSignedInUserProfile(res.user, 'password');
  };

  const sendResetEmail = async (email: string) => {
    if (!auth) throw new Error('Firebase Auth is not initialized');
    await sendPasswordResetEmail(auth, email);
  };

  const logout = async () => {
    syncedUidRef.current = null;
    if (auth) {
      await fbSignOut(auth);
    }
    setUser(null);
    setProfile(null);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        loading,
        experienceLevel,
        onboardingCompleted,
        redirectError,
        setExperienceLevel,
        completeOnboarding,
        signInWithGoogle,
        signInWithGoogleRedirect,
        loginWithEmail,
        registerWithEmail,
        sendResetEmail,
        logout,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
}
