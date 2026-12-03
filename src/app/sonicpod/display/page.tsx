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
} from 'lucide-react';
import type { LyricsLookupResult } from '@/lib/companion/lyrics-lookup';
import type { SonicPodDisplayState } from '@/lib/sonicpod/pairing-store';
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

function SonicPodPhoneDisplayInner() {
  const searchParams = useSearchParams();
  const urlCode = (searchParams.get('code') || '').trim().toUpperCase();

  const [codeInput, setCodeInput] = useState(urlCode);
  const [activeCode, setActiveCode] = useState(urlCode);
  const [snapshot, setSnapshot] = useState<PublicPairingSnapshot | null>(null);
  const [connectionState, setConnectionState] = useState<
    'idle' | 'connecting' | 'live_sse' | 'polling' | 'disconnected' | 'error'
  >(urlCode ? 'connecting' : 'idle');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const eventSourceRef = useRef<EventSource | null>(null);
  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Smooth local progress interpolation between SSE updates
  useEffect(() => {
    const id = setInterval(() => {
      setNowMs(Date.now());
    }, 350);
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
  }, []);

  const startPollingFallback = useCallback(
    (pairCode: string) => {
      if (pollTimerRef.current) clearInterval(pollTimerRef.current);
      setConnectionState('polling');

      const pollOnce = async () => {
        try {
          const res = await fetch(
            `/api/sonicpod/display?code=${encodeURIComponent(pairCode)}`,
            { cache: 'no-store' }
          );
          const data = (await res.json()) as {
            success?: boolean;
            session?: PublicPairingSnapshot;
            error?: string;
          };
          if (!res.ok || !data.success || !data.session) {
            setErrorMsg(data.error || 'Pairing session expired.');
            setConnectionState('error');
            if (pollTimerRef.current) clearInterval(pollTimerRef.current);
            return;
          }
          setSnapshot(data.session);
          if (data.session.disconnected) {
            setConnectionState('disconnected');
            if (pollTimerRef.current) clearInterval(pollTimerRef.current);
          }
        } catch {
          // transient network hiccup; keep polling cleanly
        }
      };

      pollOnce();
      pollTimerRef.current = setInterval(pollOnce, 2000);
    },
    []
  );

  const connectToSession = useCallback(
    (targetCode: string) => {
      const normalized = targetCode.toUpperCase().replace(/[^A-Z0-9]/g, '').trim();
      cleanupStreams();
      if (!normalized) {
        setErrorMsg('Enter the 6-character pairing code shown in SonicPod.');
        return;
      }

      setActiveCode(normalized);
      setConnectionState('connecting');
      setErrorMsg(null);

      if (typeof EventSource !== 'undefined') {
        const es = new EventSource(
          `/api/sonicpod/display?code=${encodeURIComponent(normalized)}&stream=1`
        );
        eventSourceRef.current = es;

        es.addEventListener('state', (ev) => {
          try {
            const parsed = JSON.parse((ev as MessageEvent<string>).data) as PublicPairingSnapshot;
            setSnapshot(parsed);
            if (parsed.disconnected) {
              setConnectionState('disconnected');
              es.close();
            } else {
              setConnectionState('live_sse');
              setErrorMsg(null);
            }
          } catch {
            // ignore malformed event
          }
        });

        es.onerror = () => {
          es.close();
          if (eventSourceRef.current === es) {
            eventSourceRef.current = null;
          }
          startPollingFallback(normalized);
        };
      } else {
        startPollingFallback(normalized);
      }
    },
    [cleanupStreams, startPollingFallback]
  );

  useEffect(() => {
    if (urlCode) {
      connectToSession(urlCode);
    }
    return () => {
      cleanupStreams();
    };
  }, [urlCode, connectToSession, cleanupStreams]);

  const handleDisconnect = async () => {
    cleanupStreams();
    if (activeCode) {
      await fetch(`/api/sonicpod/pair?code=${encodeURIComponent(activeCode)}`, {
        method: 'DELETE',
      }).catch(() => {});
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

  return (
    <div className="min-h-screen bg-gradient-to-b from-charcoal-950 via-[#150f1d] to-charcoal-950 text-white px-4 py-6 sm:py-10">
      <div className="max-w-lg mx-auto space-y-5">
        {/* Top Phone Bar */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-2xl bg-champagne-400/20 border border-champagne-400/30 flex items-center justify-center">
              <Smartphone className="w-4 h-4 text-champagne-300" />
            </div>
            <div>
              <h1 className="text-sm font-black tracking-tight">SonicPod Phone Display</h1>
              <p className="text-[11px] text-lavender-300/80">
                SonicForge AI Companion Screen
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {connectionState === 'live_sse' || connectionState === 'polling' ? (
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-1 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                <Wifi className="w-3 h-3" />
                <span>{connectionState === 'live_sse' ? 'Live Connected' : 'Synced (Poll)'}</span>
              </span>
            ) : connectionState === 'connecting' ? (
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-1 rounded-full bg-amber-500/20 text-amber-200 border border-amber-500/30">
                <Loader2 className="w-3 h-3 animate-spin" />
                <span>Connecting...</span>
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-[11px] font-bold px-2.5 py-1 rounded-full bg-white/10 text-slate-300 border border-white/10">
                <WifiOff className="w-3 h-3" />
                <span>Disconnected</span>
              </span>
            )}
          </div>
        </div>

        {/* Manual Code Pair Card */}
        <div className="rounded-3xl bg-white/5 border border-white/10 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-lavender-300/80">
              Pairing Session {activeCode ? `#${activeCode}` : ''}
            </span>
            {activeCode && (connectionState === 'live_sse' || connectionState === 'polling') && (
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

          <form
            onSubmit={(e) => {
              e.preventDefault();
              connectToSession(codeInput);
            }}
            className="flex gap-2"
          >
            <input
              type="text"
              value={codeInput}
              onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
              placeholder="Enter 6-char code (e.g. X7K9M2)"
              maxLength={8}
              className="flex-1 px-3.5 py-2.5 rounded-2xl bg-charcoal-950/80 border border-white/15 text-sm font-mono tracking-widest text-white placeholder:text-slate-500 focus:outline-none focus:border-champagne-400"
            />
            <button
              type="submit"
              className="px-4 py-2.5 rounded-2xl bg-champagne-500 hover:bg-champagne-400 text-charcoal-950 text-xs font-extrabold transition-colors"
            >
              Pair
            </button>
          </form>

          {errorMsg && (
            <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-[11px] text-rose-200 flex items-center gap-2">
              <AlertCircle className="w-3.5 h-3.5 shrink-0" />
              <span>{errorMsg}</span>
            </div>
          )}

          {connectionState === 'disconnected' && !errorMsg && (
            <p className="text-[11px] text-slate-300">
              Display session ended. Generate a new pairing code in SonicPod on your laptop to reconnect.
            </p>
          )}
        </div>

        {/* Now Playing Phone View */}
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
                          {playback?.isPlaying ? 'Playing on SonicPod' : 'Loaded in SonicPod'}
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
                  <p className="text-sm font-bold">Paired &amp; Ready</p>
                  <p className="text-xs text-slate-300 max-w-xs mx-auto">
                    {state?.assistantMessage ||
                      'Trigger playback on your laptop SonicPod console to display live track metadata and lyrics here.'}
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
                      {lyrics.synchronized ? 'Synced LRC' : 'Unsynced Reference'} ({lyrics.source})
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
              ) : (
                <p className="text-xs text-slate-400">
                  Play a song on SonicPod to fetch verified LRCLIB reference lyrics automatically.
                </p>
              )}
            </div>
          </>
        )}

        <div className="text-center text-[11px] text-slate-400 space-y-1 pt-2">
          <p>
            Host &amp; Phone must stay on the same Wi-Fi (when running locally) or access the same HTTPS deployment URL.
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
