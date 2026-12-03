'use client';

import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  Disc3,
  ExternalLink,
  Loader2,
  Music2,
  Pause,
  Play,
  Radio,
  Smartphone,
  Unplug,
  Wifi,
  WifiOff,
  CheckCircle2,
  AlertCircle,
  RefreshCw,
} from 'lucide-react';
import type { LyricsLookupResult } from '@/lib/companion/lyrics-lookup';
import type { SonicPodDisplayState } from '@/lib/sonicpod/pairing-store';
import {
  acknowledgePhoneDisplayInFirestore,
  subscribeSonicPodCloudRelay,
} from '@/lib/sonicpod/cloud-relay';
import { formatTime } from '@/lib/utils';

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
  const reconnectTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeLyricRef = useRef<HTMLParagraphElement | null>(null);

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
    if (reconnectTimerRef.current) {
      clearTimeout(reconnectTimerRef.current);
      reconnectTimerRef.current = null;
    }
  }, []);

  const startPolling = useCallback(
    (pairCode: string, pairSecret: string) => {
      if (pollTimerRef.current) clearInterval(pollTimerRef.current);
      setConnectionState('polling');

      const pollOnce = async () => {
        try {
          const qs = new URLSearchParams({ code: pairCode });
          if (pairSecret) qs.set('k', pairSecret);
          const res = await fetch(`/api/sonicpod/display?${qs.toString()}`, {
            cache: 'no-store',
          });
          const data = (await res.json()) as {
            success?: boolean;
            errorCode?: string;
            session?: PublicPairingSnapshot;
            error?: string;
          };

          if (res.status === 404 || data.errorCode === 'SESSION_EXPIRED') {
            setErrorMsg(
              data.error ||
                'This pairing session has expired or was opened on a cloud serverless instance without Redis/Cloud Relay. Generate a fresh pairing QR code on your laptop.'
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
    },
    []
  );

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
          'Security key (`k`) is missing. Please scan the QR code or paste the full Copy Link URL from SonicPod rather than typing the 6-character code alone.'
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

      // Cloud Relay Mode (Vercel / cross-network via Firebase Firestore real-time onSnapshot)
      if (mode === 'cloud') {
        const unsub = subscribeSonicPodCloudRelay({
          code,
          pairSecret: secret,
          onSnapshotData: (docData) => {
            if (!docData) {
              setErrorMsg(
                'Waiting for host session or session expired. Ensure the laptop host opened Pairing in Cloud Relay mode and Firestore rules allow `sonicpod_sessions`.'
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

      // Redis Serverless Polling Mode (Upstash REST on Vercel)
      if (mode === 'redis') {
        startPolling(code, secret);
        return;
      }

      // Local LAN Mode (SSE with polling fallback on same Wi-Fi Next.js server)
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
    // Run on initial query load cleanly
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

  const state = snapshot?.state;
  const track = state?.track || null;
  const playback = state?.playback || null;
  const lyrics: LyricsLookupResult | null = state?.lyrics || null;

  const estimatedTimeSec = useMemo(() => {
    if (!playback) return 0;
    if (!playback.isPlaying) return playback.currentTimeSec;
    const elapsedSec = Math.max(0, (nowMs - playback.updatedAt) / 1000);
    const total = playback.currentTimeSec + elapsedSec;
    return playback.durationSec > 0 ? Math.min(playback.durationSec, total) : total;
  }, [playback, nowMs]);

  const activeLyricIdx = useMemo(() => {
    if (!lyrics || !lyrics.synchronized || !lyrics.lines.length) return -1;
    const currentMs = estimatedTimeSec * 1000;
    let matchIdx = -1;
    for (let i = 0; i < lyrics.lines.length; i++) {
      const t = lyrics.lines[i].timeMs;
      if (t !== null && t <= currentMs) {
        matchIdx = i;
      }
    }
    return matchIdx;
  }, [lyrics, estimatedTimeSec]);

  useEffect(() => {
    if (activeLyricIdx >= 0 && activeLyricRef.current) {
      activeLyricRef.current.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
  }, [activeLyricIdx]);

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

        {/* Now Playing Phone Card */}
        {snapshot && !snapshot.disconnected && (
          <>
            <div className="rounded-3xl bg-white/5 border border-white/10 p-5 space-y-4 shadow-2xl">
              {track ? (
                <>
                  <div className="flex items-center gap-4">
                    {track.artworkUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={track.artworkUrl}
                        alt={track.title}
                        className="w-20 h-20 rounded-2xl object-cover border border-white/15 shrink-0"
                      />
                    ) : (
                      <div className="w-20 h-20 rounded-2xl bg-plum-700/30 border border-white/15 flex items-center justify-center shrink-0">
                        <Disc3 className={`w-9 h-9 text-champagne-300 ${playback?.isPlaying ? 'animate-spin' : ''}`} />
                      </div>
                    )}

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-champagne-300">
                        <Radio className="w-3 h-3" />
                        <span>
                          {playback?.isPlaying ? 'Now Playing on SonicForge' : 'Paused in SonicForge'}
                        </span>
                      </div>
                      <h2 className="text-lg font-black leading-tight truncate">{track.title}</h2>
                      <p className="text-sm text-lavender-200 truncate">{track.artist}</p>
                      <div className="flex flex-wrap gap-1.5 text-[10px] text-slate-300 pt-0.5">
                        {track.album && (
                          <span className="px-2 py-0.5 rounded-full bg-white/10 truncate max-w-[180px]">
                            {track.album}
                          </span>
                        )}
                        {track.languageTag && (
                          <span className="px-2 py-0.5 rounded-full bg-champagne-400/20 text-champagne-200 font-semibold">
                            {track.languageTag}
                          </span>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Playback Progress Bar */}
                  <div className="space-y-1.5">
                    <div className="h-2 rounded-full bg-white/10 overflow-hidden">
                      <div
                        className="h-full bg-gradient-to-r from-plum-400 to-champagne-400 transition-all duration-300"
                        style={{
                          width: `${
                            playback && playback.durationSec > 0
                              ? Math.min(100, (estimatedTimeSec / playback.durationSec) * 100)
                              : 0
                          }%`,
                        }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px] font-mono text-slate-300">
                      <span className="inline-flex items-center gap-1">
                        {playback?.isPlaying ? (
                          <Play className="w-3 h-3 text-emerald-400" />
                        ) : (
                          <Pause className="w-3 h-3 text-slate-400" />
                        )}
                        {formatTime(estimatedTimeSec)}
                      </span>
                      <span>
                        {playback && playback.durationSec > 0 ? formatTime(playback.durationSec) : '--:--'}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-300 pt-1 border-t border-white/10">
                    <span>
                      Output: <strong>{state?.outputDeviceLabel || 'System Default Speaker'}</strong>
                    </span>
                    {track.authorizedUrl && (
                      <a
                        href={track.authorizedUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-champagne-300 font-bold inline-flex items-center gap-1 hover:underline"
                      >
                        <span>Open Source</span>
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    )}
                  </div>
                </>
              ) : (
                <div className="py-6 text-center space-y-2">
                  <Music2 className="w-8 h-8 text-champagne-400 mx-auto" />
                  <p className="text-sm font-bold">Paired &amp; Listening for Playback</p>
                  <p className="text-xs text-slate-300 max-w-xs mx-auto">
                    {state?.assistantMessage ||
                      'Play any track in SonicPod, Companion, or AI Music Studio on your laptop — this screen will update automatically.'}
                  </p>
                </div>
              )}
            </div>

            {/* Lyrics Card */}
            <div className="rounded-3xl bg-white/5 border border-white/10 p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-champagne-300">
                  Lyrics &amp; Reference Text
                </h3>
                {lyrics?.found && (
                  <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-white/10 text-lavender-200 inline-flex items-center gap-1">
                    <CheckCircle2 className="w-3 h-3 text-emerald-400" />
                    <span>
                      {lyrics.synchronized ? 'Live Synced' : 'Reference Text'} ({lyrics.source})
                    </span>
                  </span>
                )}
              </div>

              {lyrics ? (
                <>
                  <p className="text-[11px] text-slate-300 leading-relaxed bg-black/25 px-3 py-2 rounded-xl border border-white/5">
                    {lyrics.syncNotice}
                  </p>

                  {lyrics.found && lyrics.lines.length > 0 ? (
                    <div className="max-h-72 overflow-y-auto space-y-2 pr-1">
                      {lyrics.lines.map((line, idx) => {
                        const isActive = idx === activeLyricIdx;
                        return (
                          <p
                            key={`${idx}-${line.text.slice(0, 12)}`}
                            ref={isActive ? activeLyricRef : null}
                            className={`text-sm leading-relaxed transition-colors rounded-lg px-2 py-1 ${
                              isActive
                                ? 'bg-champagne-400/20 text-champagne-200 font-bold border border-champagne-400/30'
                                : 'text-slate-200/90'
                            }`}
                          >
                            {line.text}
                          </p>
                        );
                      })}
                    </div>
                  ) : null}
                </>
              ) : track ? (
                <div className="flex items-center gap-2 text-xs text-slate-300">
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-champagne-400" />
                  <span>Checking verified lyrics catalog for &ldquo;{track.title}&rdquo;...</span>
                </div>
              ) : (
                <p className="text-xs text-slate-400">
                  Start playing a song on SonicForge AI to view verified lyrics and live playback progress.
                </p>
              )}
            </div>
          </>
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
