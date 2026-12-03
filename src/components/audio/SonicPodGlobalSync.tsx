'use client';

import { useEffect, useRef } from 'react';
import { useAudioPlayer } from '@/context/AudioPlayerContext';
import {
  broadcastSonicPodPatch,
  fetchLyricsForTrack,
  getStoredHostPairing,
} from '@/lib/sonicpod/host-broadcaster';

/**
 * Headless observer that mirrors global AudioPlayerContext playback (Companion previews,
 * Studio tracks, Library playback, etc.) to an actively paired SonicPod Phone Display.
 */
export function SonicPodGlobalSync() {
  const { current, isPlaying, currentTime, duration } = useAudioPlayer();
  const lastTrackKeyRef = useRef<string>('');
  const lastPushTsRef = useRef<number>(0);
  const prevPlayingRef = useRef<boolean>(false);

  useEffect(() => {
    const pairing = getStoredHostPairing();
    if (!pairing || !current) return;

    let title = '';
    let artist = 'SonicForge AI';
    let album: string | undefined;
    let artworkUrl: string | undefined;
    let isPreview = false;
    let userProvidedLyrics: string | undefined;
    let trackKey = '';

    if (current.type === 'track') {
      title = current.item.title || 'Untitled Track';
      artist = current.item.genre || current.item.mood || 'SonicForge Studio';
      userProvidedLyrics = current.item.lyrics;
      isPreview = false;
      trackKey = `track:${current.item.id || title}`;
    } else if (current.type === 'sfx') {
      title = current.item.prompt?.slice(0, 60) || 'Sound Effect';
      artist = 'SonicForge SFX Studio';
      trackKey = `sfx:${current.item.id || title}`;
    } else {
      title = current.title;
      const rawSub = current.subtitle || '';
      artist = rawSub.split('•')[0].trim() || 'SonicForge AI';
      isPreview = /preview/i.test(rawSub);
      trackKey = `raw:${title}|${artist}|${current.audioUrl}`;
    }

    const trackChanged = trackKey !== lastTrackKeyRef.current;
    const playStateChanged = isPlaying !== prevPlayingRef.current;
    const now = Date.now();
    const shouldPushHeartbeat = isPlaying && now - lastPushTsRef.current >= 1500;

    if (!trackChanged && !playStateChanged && !shouldPushHeartbeat) {
      return;
    }

    lastPushTsRef.current = now;
    prevPlayingRef.current = isPlaying;

    const playbackPatch = {
      status: (isPlaying ? 'playing' : 'paused') as 'playing' | 'paused',
      track: {
        title,
        artist,
        album,
        artworkUrl,
        isPreview,
      },
      playback: {
        isPlaying,
        currentTimeSec: currentTime || 0,
        durationSec: duration || (isPreview ? 30 : 0),
        updatedAt: now,
      },
    };

    if (trackChanged) {
      lastTrackKeyRef.current = trackKey;
      // Push track change immediately with lyrics reset, then resolve lyrics asynchronously
      broadcastSonicPodPatch(pairing, {
        ...playbackPatch,
        lyrics: null,
      }).then(async () => {
        if (current.type === 'sfx') return;
        const lyrics = await fetchLyricsForTrack({
          title,
          artist,
          album,
          isPreview,
          userProvidedLyrics,
        });
        const latestPairing = getStoredHostPairing();
        if (latestPairing && lastTrackKeyRef.current === trackKey) {
          await broadcastSonicPodPatch(latestPairing, { lyrics });
        }
      });
    } else {
      broadcastSonicPodPatch(pairing, playbackPatch);
    }
  }, [current, isPlaying, currentTime, duration]);

  return null;
}
