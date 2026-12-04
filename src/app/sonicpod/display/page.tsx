'use client';

import React, { Suspense, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  AlertCircle,
  Loader2,
  RefreshCw,
  Smartphone,
  Unplug,
  Wifi,
  WifiOff,
} from 'lucide-react';
import type { SonicPodDisplayState } from '@/lib/sonicpod/pairing-store';
import {
  acknowledgePhoneDisplayInFirestore,
  subscribeSonicPodCloudRelay,
} from '@/lib/sonicpod/cloud-relay';
import { SonicPodScreenView } from '@/components/sonicpod/SonicPodScreenView';

interface PublicPairingSnapshot {
  code: string;
  createdAt: number;
  expiresAt: number;
  updatedAt: number;
  displayConnected: boolean;
  connectedClients: number;
  disconnected: boolean;
  state: SonicPodDisplayState;
}

type ConnectionState =
  | 'idle'
  | 'connecting'
  | 'live_sse'
  | 'live_firestore'
  | 'polling'
  | 'reconnecting'
  | 'expired'
  | 'unauthorized'
  | 'disconnected'
  | 'error';

function parseManualPairInput(rawInput: string): {
  code: string;
  pairSecret?: string;
  mode?: string;
} {
  const trimmed = rawInput.trim();
  if (/^https?:\/\//i.test(trimmed) || trimmed.includes('/sonicpod/display')) {
    try {
      const parsedUrl = new URL(trimmed, 'http://localhost');
      return {
        code: (parsedUrl.searchParams.get('code') || '').toUpperCase().replace(/[^A-Z0-9]/g, ''),
        pairSecret: parsedUrl.searchParams.get('k') || undefined,
        mode: parsedUrl.searchParams.get('mode') || undefined,
      };
    } catch {
      // fall through
    }
  }
  return {
    code: trimmed.toUpperCase().replace(/[^A-Z0-9]/g, ''),
  };
}

function SonicPodPhoneDisplayInner() {
  const searchParams = useSearchParams();
  const urlCode = (searchParams.get('code') || '').trim().toUpperCase();
  const urlSecret = (searchParams.get('k') || '').trim();
  const urlMode = (searchParams.get('mode') || '').trim().toLowerCase();

  const [codeInput, setCodeInput] = useState(urlCode);
  const [activeCode, setActiveCode] = useState(urlCode);
  const [activeSecret, setActiveSecret] = useState(urlSecret);
  const [activeMode, setActiveMode] = useState(urlMode);
  const [snapshot, setSnapshot] = useState<PublicPairingSnapshot | null>(null);
  const [connectionState, setConnectionState] = useState<ConnectionState>(
    urlCode ? 'connecting' : 'idle'
  );
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const eventSourceRef = useRef<EventSource | null>(null);
  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const firestoreUnsubRef = useRef<(() => void) | null>(null);

  useEffect(() => {
    const id = setInterval(() => {
      setNowMs(Date.now());
    }, 300);
    return () => clearInterval(id);
  }, []);

  const cleanupStreams = useCallback(() => {
    if (eventSourceRef.current) {
      eventSourceRef.current.close();
      eventSourceRef.current = null;
    }
    if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    if (firestoreUnsubRef.current) {
      firestoreUnsubRef.current();
      firestoreUnsubRef.current = null;
    }
  }, []);

  const startPolling = useCallback((pairCode: string, pairSecret: string) => {
    if (pollTimerRef.current) clearInterval(pollTimerRef.current);
    setConnectionState('polling');

    const pollOnce = async () => {
      try {
        const qs = new URLSearchParams({ code: pairCode });
        if (pairSecret) qs.set('k', pairSecret);
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 5000);
        const res = await fetch(`/api/sonicpod/display?${qs.toString()}`, {
          cache: 'no-store',
          signal: controller.signal,
        }).finally(() => clearTimeout(timer));

        const data = (await res.json()) as {
          success?: boolean;
          errorCode?: string;
          session?: PublicPairingSnapshot;
          error?: string;
        };

        if (res.status === 404 || data.errorCode === 'SESSION_EXPIRED') {
          setErrorMsg(
            data.error ||
              'This pairing session has expired. Generate a fresh pairing QR code on your laptop.'
          );
          setConnectionState('expired');
          if (pollTimerRef.current) clearInterval(pollTimerRef.current);
          return;
        }

        if (res.status === 403 || data.errorCode === 'UNAUTHORIZED_SESSION') {
          setErrorMsg(
            data.error ||
              'Invalid or missing security key. Please scan the QR code or use the full Copy Link from SonicPod.'
          );
          setConnectionState('unauthorized');
          if (pollTimerRef.current) clearInterval(pollTimerRef.current);
          return;
        }

        if (!res.ok || !data.success || !data.session) {
          setConnectionState('reconnecting');
          return;
        }

        setErrorMsg(null);
        setSnapshot(data.session);
        if (data.session.disconnected) {
          setConnectionState('disconnected');
          if (pollTimerRef.current) clearInterval(pollTimerRef.current);
        } else {
          setConnectionState('polling');
        }
      } catch {
        setConnectionState('reconnecting');
      }
    };

    pollOnce();
    pollTimerRef.current = setInterval(pollOnce, 1400);
  }, []);

  const connectToSession = useCallback(
    (rawCode: string, rawSecret = activeSecret, rawMode = activeMode) => {
      const parsed = parseManualPairInput(rawCode);
      const code = parsed.code;
      const secret = parsed.pairSecret || rawSecret;
      const mode = parsed.mode || rawMode || 'lan';

      cleanupStreams();

      if (!code) {
        setErrorMsg('Enter the pairing code or paste the full pairing link from SonicPod.');
        setConnectionState('error');
        return;
      }

      if (!secret) {
        setErrorMsg(
          'Security key (`k`) is missing. Scan the QR code or paste the full Copy Link URL from SonicPod rather than typing the 6-character code alone.'
        );
        setConnectionState('unauthorized');
        return;
      }

      setActiveCode(code);
      setActiveSecret(secret);
      setActiveMode(mode);
      setCodeInput(code);
      setConnectionState('connecting');
      setErrorMsg(null);

      if (mode === 'cloud') {
        const unsub = subscribeSonicPodCloudRelay({
          code,
          pairSecret: secret,
          onSnapshotData: (docData) => {
            if (!docData) {
              setErrorMsg(
                'Waiting for host session or session expired. Generate a fresh QR code in SonicPod if needed.'
              );
              setConnectionState('reconnecting');
              return;
            }
            if (docData.expiresAt <= Date.now()) {
              setErrorMsg('This pairing session has expired (4-hour limit). Generate a new QR code in SonicPod.');
              setConnectionState('expired');
              return;
            }

            setSnapshot({
              code: docData.code,
              createdAt: docData.createdAt,
              expiresAt: docData.expiresAt,
              updatedAt: docData.updatedAt,
              displayConnected: docData.displayConnected,
              connectedClients: docData.connectedClients,
              disconnected: docData.disconnected,
              state: docData.state,
            });

            if (docData.disconnected) {
              setConnectionState('disconnected');
            } else {
              setErrorMsg(null);
              setConnectionState('live_firestore');
              if (!docData.displayConnected) {
                acknowledgePhoneDisplayInFirestore({ code, pairSecret: secret }).catch(() => {});
              }
            }
          },
          onError: ({ message }) => {
            setErrorMsg(message);
            setConnectionState('error');
          },
        });

        if (unsub) {
          firestoreUnsubRef.current = unsub;
        }
        return;
      }

      if (mode === 'redis') {
        startPolling(code, secret);
        return;
      }

      if (typeof EventSource !== 'undefined') {
        const qs = new URLSearchParams({ code, k: secret, stream: '1' });
        const es = new EventSource(`/api/sonicpod/display?${qs.toString()}`);
        eventSourceRef.current = es;

        es.addEventListener('state', (ev) => {
          try {
            const payload = JSON.parse((ev as MessageEvent<string>).data) as PublicPairingSnapshot;
            setSnapshot(payload);
            if (payload.disconnected) {
              setConnectionState('disconnected');
              es.close();
            } else {
              setConnectionState('live_sse');
              setErrorMsg(null);
            }
          } catch {
            // ignore parse hiccup
          }
        });

        es.onerror = () => {
          es.close();
          if (eventSourceRef.current === es) {
            eventSourceRef.current = null;
          }
          startPolling(code, secret);
        };
      } else {
        startPolling(code, secret);
      }
    },
    [activeMode, activeSecret, cleanupStreams, startPolling]
  );

  useEffect(() => {
    if (urlCode) {
      connectToSession(urlCode, urlSecret, urlMode);
    }
    return () => {
      cleanupStreams();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlCode, urlSecret, urlMode]);

  const handleDisconnect = async () => {
    cleanupStreams();
    if (activeCode && activeSecret) {
      if (activeMode === 'cloud') {
        await acknowledgePhoneDisplayInFirestore({
          code: activeCode,
          pairSecret: activeSecret,
          disconnected: true,
        });
      }
      await fetch(
        `/api/sonicpod/pair?code=${encodeURIComponent(activeCode)}&k=${encodeURIComponent(activeSecret)}`,
        { method: 'DELETE' }
      ).catch(() => {});
    }
    setConnectionState('disconnected');
  };

  const isLive =
    connectionState === 'live_sse' ||
    connectionState === 'live_firestore' ||
    connectionState === 'polling';

  return (
    <div className="min-h-screen bg-gradient-to-b from-charcoal-950 via-[#150f1d] to-charcoal-950 text-white px-4 py-6 sm:py-10">
      <div className="max-w-lg mx-auto space-y-5">
        {/* Top Phone Header */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-2xl bg-champagne-400/20 border border-champagne-400/30 flex items-center justify-center">
              <Smartphone className="w-4 h-4 text-champagne-300" />
            </div>
            <div>
              <h1 className="text-sm font-black tracking-tight">SonicPod Phone Display</h1>
              <p className="text-[11px] text-lavender-300/80">
                {activeMode === 'cloud'
                  ? 'Cloud Relay Sync (Firestore)'
                  : activeMode === 'redis'
                    ? 'Cloud Relay Sync (Redis)'
                    : 'Local Wi-Fi Direct Sync'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {isLive ? (
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-1 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                <Wifi className="w-3 h-3" />
                <span>
                  {connectionState === 'live_firestore'
                    ? 'Cloud Live'
                    : connectionState === 'live_sse'
                      ? 'LAN Live'
                      : 'Synced'}
                </span>
              </span>
            ) : connectionState === 'connecting' || connectionState === 'reconnecting' ? (
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-1 rounded-full bg-amber-500/20 text-amber-200 border border-amber-500/30">
                <Loader2 className="w-3 h-3 animate-spin" />
                <span>{connectionState === 'reconnecting' ? 'Reconnecting...' : 'Connecting...'}</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-1 rounded-full bg-white/10 text-slate-300 border border-white/10">
                <WifiOff className="w-3 h-3" />
                <span>
                  {connectionState === 'expired'
                    ? 'Expired'
                    : connectionState === 'unauthorized'
                      ? 'Key Needed'
                      : 'Disconnected'}
                </span>
              </span>
            )}
          </div>
        </div>

        {/* Session & Actions Card */}
        <div className="rounded-3xl bg-white/5 border border-white/10 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-lavender-300/80">
              Pairing Session {activeCode ? `#${activeCode}` : ''}
            </span>
            <div className="flex items-center gap-2">
              {activeCode && activeSecret && (
                <button
                  type="button"
                  onClick={() => connectToSession(activeCode, activeSecret, activeMode)}
                  className="text-[11px] font-bold px-2.5 py-1 rounded-xl bg-white/10 text-lavender-200 hover:bg-white/15 inline-flex items-center gap-1"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>Reconnect</span>
                </button>
              )}
              {activeCode && isLive && (
                <button
                  type="button"
                  onClick={handleDisconnect}
                  className="text-[11px] font-bold px-2.5 py-1 rounded-xl bg-rose-500/20 text-rose-300 border border-rose-500/30 hover:bg-rose-500/30 inline-flex items-center gap-1"
                >
                  <Unplug className="w-3 h-3" />
                  <span>Disconnect</span>
                </button>
              )}
            </div>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              connectToSession(codeInput, activeSecret, activeMode);
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              value={codeInput}
              onChange={(e) => setCodeInput(e.target.value)}
              placeholder="Paste pairing link or enter code"
              className="flex-1 px-3.5 py-2.5 rounded-2xl bg-charcoal-950/80 border border-white/15 text-xs font-mono text-white placeholder:text-slate-500 focus:outline-none focus:border-champagne-400"
            />
            <button
              type="submit"
              className="px-4 py-2.5 rounded-2xl bg-champagne-500 hover:bg-champagne-400 text-charcoal-950 text-xs font-extrabold transition-colors"
            >
              Connect
            </button>
          </form>

          {errorMsg && (
            <div className="p-3 rounded-2xl bg-rose-500/15 border border-rose-500/30 text-[11px] text-rose-200 flex items-start gap-2 leading-relaxed">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          {connectionState === 'disconnected' && !errorMsg && (
            <p className="text-[11px] text-slate-300">
              Pairing session disconnected. Start a fresh pairing session in SonicPod on your laptop to reconnect.
            </p>
          )}
        </div>

        {/* Reusable Screen View for Song Title, Status, Progress & Lyrics */}
        {snapshot && !snapshot.disconnected && (
          <SonicPodScreenView
            state={snapshot.state}
            nowMs={nowMs}
            isLiveConnection={isLive}
          />
        )}

        <div className="text-center text-[11px] text-slate-400 space-y-1 pt-2">
          <p>
            {activeMode === 'lan'
              ? 'Local Wi-Fi Mode: Keep phone and laptop on the same private Wi-Fi network.'
              : 'Cloud Relay Mode: Works across networks on your deployed HTTPS site.'}
          </p>
          <Link href="/sonicpod" className="text-champagne-300 hover:underline font-semibold">
            Return to SonicPod Host Console
          </Link>
        </div>
      </div>
    </div>
  );
}

export default function SonicPodDisplayPage() {
  return (
    <Suspense
      fallback={
        <div className="min-h-screen bg-charcoal-950 text-white flex items-center justify-center">
          <Loader2 className="w-6 h-6 animate-spin text-champagne-400" />
        </div>
      }
    >
      <SonicPodPhoneDisplayInner />
    </Suspense>
  );
}
