'use client';

import React, { useEffect, useMemo, useRef } from 'react';
import {
  CheckCircle2,
  Disc3,
  ExternalLink,
  Loader2,
  Music2,
  Pause,
  Play,
  Radio,
  Square,
} from 'lucide-react';
import type { LyricsLookupResult } from '@/lib/companion/lyrics-lookup';
import type { SonicPodDisplayState } from '@/lib/sonicpod/pairing-store';
import { formatTime } from '@/lib/utils';

export interface SonicPodScreenViewProps {
  state: SonicPodDisplayState | null;
  nowMs: number;
  isLiveConnection: boolean;
  compact?: boolean;
}

/**
 * Reusable display view presenting live song metadata, playback state, progress,
 * and lyrics for both the mobile Phone Companion Display and future embedded SonicPod screens.
 */
export function SonicPodScreenView({
  state,
  nowMs,
  isLiveConnection,
  compact = false,
}: SonicPodScreenViewProps) {
  const activeLyricRef = useRef<HTMLParagraphElement | null>(null);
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

  const playbackStatusLabel =
    state?.status === 'playing' || playback?.isPlaying
      ? 'Playing'
      : state?.status === 'stopped'
        ? 'Stopped'
        : state?.status === 'paused'
          ? 'Paused'
          : 'Waiting';

  return (
    <div className={compact ? 'space-y-3' : 'space-y-4'}>
      {/* Track & Playback Status Card */}
      <div className="rounded-3xl bg-white/5 border border-white/10 p-5 space-y-4 shadow-2xl">
        {track ? (
          <>
            <div className="flex items-center gap-4">
              {!compact && track.artworkUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={track.artworkUrl}
                  alt={track.title}
                  className="w-20 h-20 rounded-2xl object-cover border border-white/15 shrink-0"
                />
              ) : (
                <div
                  className={`${
                    compact ? 'w-14 h-14' : 'w-20 h-20'
                  } rounded-2xl bg-plum-700/30 border border-white/15 flex items-center justify-center shrink-0`}
                >
                  <Disc3
                    className={`${compact ? 'w-7 h-7' : 'w-9 h-9'} text-champagne-300 ${
                      playback?.isPlaying ? 'animate-spin' : ''
                    }`}
                  />
                </div>
              )}

              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-champagne-300">
                  <Radio className="w-3 h-3" />
                  <span>{playbackStatusLabel} on SonicForge</span>
                </div>
                <h2 className={`${compact ? 'text-base' : 'text-lg'} font-black leading-tight truncate`}>
                  {track.title}
                </h2>
                <p className="text-sm text-lavender-200 truncate">{track.artist}</p>
                {!compact && (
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
                )}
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
                  {playbackStatusLabel === 'Playing' ? (
                    <Play className="w-3 h-3 text-emerald-400" />
                  ) : playbackStatusLabel === 'Stopped' ? (
                    <Square className="w-3 h-3 text-slate-400" />
                  ) : (
                    <Pause className="w-3 h-3 text-amber-300" />
                  )}
                  {formatTime(estimatedTimeSec)}
                </span>
                <span>
                  {playback && playback.durationSec > 0 ? formatTime(playback.durationSec) : '--:--'}
                </span>
              </div>
            </div>

            {!compact && (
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
            )}
          </>
        ) : (
          <div className="py-6 text-center space-y-2">
            <Music2 className="w-8 h-8 text-champagne-400 mx-auto" />
            <p className="text-sm font-bold">
              {isLiveConnection ? 'Paired & Waiting for Music' : 'Ready to Pair'}
            </p>
            <p className="text-xs text-slate-300 max-w-xs mx-auto">
              {state?.assistantMessage ||
                'Start a song in SonicPod, Companion, or AI Music Studio on your laptop — title, status, progress, and lyrics will appear here automatically.'}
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
              <div className={`${compact ? 'max-h-40' : 'max-h-72'} overflow-y-auto space-y-2 pr-1`}>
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
            <span>Checking verified lyrics for &ldquo;{track.title}&rdquo;...</span>
          </div>
        ) : (
          <p className="text-xs text-slate-400">
            Start playing a song on SonicForge AI to view available lyrics and live progress.
          </p>
        )}
      </div>
    </div>
  );
}
