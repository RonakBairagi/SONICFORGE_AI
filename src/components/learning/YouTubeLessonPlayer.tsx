'use client';

import React, { useEffect, useId, useRef, useState } from 'react';
import {
  AlertCircle,
  ExternalLink,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  X,
} from 'lucide-react';
import { formatTime } from '@/lib/utils';

interface YTPlayerInstance {
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead: boolean) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  destroy: () => void;
}

declare global {
  interface Window {
    YT?: {
      Player: new (
        elementId: string | HTMLElement,
        options: {
          videoId: string;
          playerVars?: Record<string, string | number>;
          events?: {
            onReady?: () => void;
            onStateChange?: (event: { data: number }) => void;
            onError?: (event: { data: number }) => void;
          };
        }
      ) => YTPlayerInstance;
    };
    onYouTubeIframeAPIReady?: () => void;
    __sonicforgeYtCallbacks?: Array<() => void>;
  }
}

function loadYouTubeIframeApi(): Promise<void> {
  return new Promise((resolve, reject) => {
    if (typeof window === 'undefined') {
      reject(new Error('Browser only'));
      return;
    }
    if (window.YT?.Player) {
      resolve();
      return;
    }
    if (!window.__sonicforgeYtCallbacks) {
      window.__sonicforgeYtCallbacks = [];
    }
    window.__sonicforgeYtCallbacks.push(resolve);

    const existing = document.getElementById('sonicforge-youtube-iframe-api');
    if (!existing) {
      const prevReady = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => {
        if (typeof prevReady === 'function') prevReady();
        const queue = window.__sonicforgeYtCallbacks || [];
        window.__sonicforgeYtCallbacks = [];
        queue.forEach((cb) => cb());
      };
      const tag = document.createElement('script');
      tag.id = 'sonicforge-youtube-iframe-api';
      tag.src = 'https://www.youtube.com/iframe_api';
      tag.async = true;
      tag.onerror = () => reject(new Error('Failed to load YouTube IFrame Player API.'));
      document.body.appendChild(tag);
    }
  });
}

const STATE_LABELS: Record<number, string> = {
  [-1]: 'Ready',
  0: 'Ended',
  1: 'Playing',
  2: 'Paused',
  3: 'Buffering',
  5: 'Cued',
};

export function YouTubeLessonPlayer({
  videoId,
  title,
  watchUrl,
  onClose,
}: {
  videoId: string;
  title?: string;
  watchUrl: string;
  onClose: () => void;
}) {
  const containerId = useId().replace(/:/g, '_');
  const mountRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<YTPlayerInstance | null>(null);

  const [ready, setReady] = useState(false);
  const [playerState, setPlayerState] = useState<number>(-1);
  const [currentTimeSec, setCurrentTimeSec] = useState(0);
  const [durationSec, setDurationSec] = useState(0);
  const [embedError, setEmbedError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setReady(false);
    setEmbedError(null);
    setCurrentTimeSec(0);
    setDurationSec(0);

    loadYouTubeIframeApi()
      .then(() => {
        if (cancelled || !mountRef.current || !window.YT?.Player) return;

        // Destroy any existing player before creating a fresh instance
        if (playerRef.current) {
          try {
            playerRef.current.destroy();
          } catch {
            // ignore
          }
          playerRef.current = null;
        }

        playerRef.current = new window.YT.Player(mountRef.current, {
          videoId,
          playerVars: {
            rel: 0,
            modestbranding: 1,
            playsinline: 1,
            origin: window.location.origin,
          },
          events: {
            onReady: () => {
              if (cancelled) return;
              setReady(true);
              try {
                const dur = playerRef.current?.getDuration() || 0;
                if (dur > 0) setDurationSec(dur);
              } catch {
                // ignore
              }
            },
            onStateChange: (ev) => {
              if (cancelled) return;
              setPlayerState(ev.data);
              try {
                const dur = playerRef.current?.getDuration() || 0;
                if (dur > 0) setDurationSec(dur);
              } catch {
                // ignore
              }
            },
            onError: (ev) => {
              if (cancelled) return;
              const code = ev.data;
              if (code === 101 || code === 150) {
                setEmbedError(
                  'This lesson owner disabled embedded playback outside youtube.com. Watch it directly on YouTube.'
                );
              } else {
                setEmbedError(
                  `YouTube player reported error code ${code}. You can open this lesson directly on YouTube.`
                );
              }
            },
          },
        });
      })
      .catch((err) => {
        if (!cancelled) {
          setEmbedError(err instanceof Error ? err.message : 'Unable to initialize YouTube Player.');
        }
      });

    return () => {
      cancelled = true;
      if (playerRef.current) {
        try {
          playerRef.current.destroy();
        } catch {
          // ignore
        }
        playerRef.current = null;
      }
    };
  }, [videoId]);

  useEffect(() => {
    if (!ready || playerState !== 1) return;
    const id = window.setInterval(() => {
      try {
        if (playerRef.current) {
          setCurrentTimeSec(playerRef.current.getCurrentTime() || 0);
          const dur = playerRef.current.getDuration() || 0;
          if (dur > 0) setDurationSec(dur);
        }
      } catch {
        // ignore
      }
    }, 500);
    return () => window.clearInterval(id);
  }, [ready, playerState]);

  const togglePlay = () => {
    if (!playerRef.current || !ready) return;
    if (playerState === 1) {
      playerRef.current.pauseVideo();
    } else {
      playerRef.current.playVideo();
    }
  };

  const seekBy = (delta: number) => {
    if (!playerRef.current || !ready) return;
    const next = Math.max(0, (playerRef.current.getCurrentTime() || 0) + delta);
    playerRef.current.seekTo(next, true);
    setCurrentTimeSec(next);
  };

  return (
    <div className="rounded-2xl overflow-hidden border border-white/15 bg-slate-950 max-w-2xl shadow-xl">
      <div className="px-4 py-2.5 flex items-center justify-between gap-2 bg-slate-900 border-b border-white/10 text-xs text-white">
        <div className="min-w-0">
          <p className="font-bold truncate">{title || 'YouTube Educational Lesson'}</p>
          <p className="text-[10px] text-slate-400">
            YouTube IFrame API • {STATE_LABELS[playerState] || 'Loading'}
            {durationSec > 0
              ? ` • ${formatTime(Math.floor(currentTimeSec))} / ${formatTime(Math.floor(durationSec))}`
              : ''}
          </p>
        </div>

        <button
          type="button"
          onClick={onClose}
          className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-slate-200 shrink-0"
          aria-label="Close lesson player"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {embedError ? (
        <div className="p-6 text-center space-y-3 bg-slate-950 text-xs text-amber-200">
          <AlertCircle className="w-6 h-6 text-amber-400 mx-auto" />
          <p>{embedError}</p>
          <a
            href={watchUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 text-white font-bold"
          >
            <span>Open Lesson on YouTube</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      ) : (
        <>
          <div className="aspect-video w-full bg-black relative">
            <div id={containerId} ref={mountRef} className="w-full h-full" />
          </div>

          <div className="px-4 py-2 bg-slate-900 border-t border-white/10 flex flex-wrap items-center justify-between gap-2 text-[11px] text-white">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={!ready}
                onClick={() => seekBy(-10)}
                className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-40 inline-flex items-center gap-1"
              >
                <RotateCcw className="w-3 h-3" />
                <span>-10s</span>
              </button>
              <button
                type="button"
                disabled={!ready}
                onClick={togglePlay}
                className="px-3 py-1 rounded-lg bg-rose-600 hover:bg-rose-500 disabled:opacity-40 font-bold inline-flex items-center gap-1"
              >
                {playerState === 1 ? <Pause className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                <span>{playerState === 1 ? 'Pause' : 'Play'}</span>
              </button>
              <button
                type="button"
                disabled={!ready}
                onClick={() => seekBy(10)}
                className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 disabled:opacity-40 inline-flex items-center gap-1"
              >
                <RotateCw className="w-3 h-3" />
                <span>+10s</span>
              </button>
            </div>

            <a
              href={watchUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="text-slate-300 hover:text-white inline-flex items-center gap-1"
            >
              <span>Watch on YouTube</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </>
      )}
    </div>
  );
}
