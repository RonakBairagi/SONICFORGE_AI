'use client';

import React, { useState, useRef, useEffect, useCallback } from 'react';
import Link from 'next/link';
import {
  Cpu,
  Mic,
  MicOff,
  Radio,
  Play,
  Pause,
  Square,
  ArrowRight,
  ShieldAlert,
  CheckCircle2,
  Loader2,
  Volume2,
  IndianRupee,
  Wrench,
  ExternalLink,
  AlertTriangle,
  Bluetooth,
  Speaker,
  Smartphone,
  RefreshCw,
  Copy,
  Unplug,
  Keyboard,
} from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { useToast } from '@/context/ToastContext';
import { useAudioPlayer } from '@/context/AudioPlayerContext';
import type { SonicPodResponsePayload } from '@/app/api/sonicpod/command/route';
import type { RankedRecommendation } from '@/lib/companion/types';
import { SUPPORTED_SPEECH_LANGUAGES } from '@/lib/companion/speech-adapter';
import { useVoicePipeline } from '@/lib/companion/useVoicePipeline';
import {
  summarizeMediaDevices,
  shouldAcceptPttMediaKey,
  type AudioDeviceSummary,
} from '@/lib/sonicpod/device-utils';
import type { LyricsLookupResult } from '@/lib/companion/lyrics-lookup';
import {
  acknowledgePhoneDisplayInFirestore,
  publishSonicPodToCloudRelay,
  subscribeSonicPodCloudRelay,
} from '@/lib/sonicpod/cloud-relay';
import {
  broadcastSonicPodPatch,
  fetchLyricsForTrack,
  getStoredHostPairing,
  setStoredHostPairing,
  type ActiveHostPairing,
} from '@/lib/sonicpod/host-broadcaster';
import type { SonicPodDisplayState } from '@/lib/sonicpod/pairing-store';
import { formatTime } from '@/lib/utils';

type AudioWithSinkId = HTMLAudioElement & {
  setSinkId?: (sinkId: string) => Promise<void>;
};

const SAMPLE_VOICE_COMMANDS = [
  'Recommend Bengali songs by Arijit Singh.',
  'Suggest cheerful Hindi songs from the 1990s.',
  'Play my selected track.',
  'Help me practise an alankar.',
  'Open the AI Music Studio.',
];

const HARDWARE_BOM_INR = [
  {
    item: 'ESP32-S3-DevKitC-1 (or N16R8 Dev Board with PSRAM & Wi-Fi/BLE)',
    purpose: 'Core microcontroller handling I2S audio buffering and HTTPS/WebSocket calls to SonicForge',
    estimateInr: '₹650 – ₹1,100',
  },
  {
    item: 'INMP441 I2S Omnidirectional MEMS Microphone Module',
    purpose: 'Captures push-to-talk speech cleanly without noisy analog ADC distortion',
    estimateInr: '₹180 – ₹300',
  },
  {
    item: 'MAX98357A I2S Class-D Amplifier + 3W 4Ω Mini Speaker',
    purpose: 'Plays spoken assistant replies and preview audio clearly',
    estimateInr: '₹280 – ₹480',
  },
  {
    item: 'Tactile Push-to-Talk Button + LED Status Indicator + 220Ω Resistor',
    purpose: 'Explicit physical activation and bright visible recording LED (no hidden mic)',
    estimateInr: '₹40 – ₹80',
  },
  {
    item: '0.96" SSD1306 I2C OLED Display (Optional)',
    purpose: 'Shows Wi-Fi status, "Recording...", and current track title',
    estimateInr: '₹180 – ₹280',
  },
  {
    item: 'Breadboard, Jumper Wires & USB-C Data Cable (Power + Flashing)',
    purpose: 'Solderless prototyping and 5V USB power from laptop/charger',
    estimateInr: '₹250 – ₹400',
  },
];

export default function SonicPodPage() {
  const { success, warning, error, info } = useToast();
  const { resume, current } = useAudioPlayer();

  // Command & Simulator State
  const [commandInput, setCommandInput] = useState('Recommend Bengali songs by Arijit Singh.');
  const [userConsentChecked, setUserConsentChecked] = useState(true);
  const [podState, setPodState] = useState<'idle' | 'listening' | 'processing' | 'responding'>('idle');
  const [result, setResult] = useState<SonicPodResponsePayload | null>(null);
  const [simError, setSimError] = useState<string | null>(null);
  const [isSpeakingReply, setIsSpeakingReply] = useState(false);

  // Audio Input & Output Device Routing (WS-858 / MZ WS-857)
  const [inputDevices, setInputDevices] = useState<AudioDeviceSummary[]>([]);
  const [outputDevices, setOutputDevices] = useState<AudioDeviceSummary[]>([]);
  const [selectedMicId, setSelectedMicId] = useState('');
  const [selectedOutputId, setSelectedOutputId] = useState('');
  const [setSinkSupported, setSetSinkSupported] = useState(false);
  const [sinkError, setSinkError] = useState<string | null>(null);
  const [devicePermissionGranted, setDevicePermissionGranted] = useState(false);
  const [isRefreshingDevices, setIsRefreshingDevices] = useState(false);

  // Optional WS-858 Hardware Media-Key PTT Mapping (Opt-in only)
  const [enableMediaKeyPtt, setEnableMediaKeyPtt] = useState(false);
  const lastMediaKeyTsRef = useRef(0);

  // Dedicated SonicPod Audio Playback State (supports real setSinkId)
  const podAudioRef = useRef<HTMLAudioElement | null>(null);
  const [activeTrack, setActiveTrack] = useState<RankedRecommendation | null>(null);
  const [isTrackPlaying, setIsTrackPlaying] = useState(false);
  const [trackTimeSec, setTrackTimeSec] = useState(0);
  const [trackDurationSec, setTrackDurationSec] = useState(0);
  const [activeLyrics, setActiveLyrics] = useState<LyricsLookupResult | null>(null);

  // Phone Companion Display Pairing State
  const [pairing, setPairing] = useState<ActiveHostPairing | null>(null);
  const [pairModePref, setPairModePref] = useState<'auto' | 'local_lan' | 'cloud'>('auto');
  const [pairingRelayError, setPairingRelayError] = useState<string | null>(null);
  const [isCreatingPair, setIsCreatingPair] = useState(false);
  const pairingRef = useRef<ActiveHostPairing | null>(null);
  pairingRef.current = pairing;
  const lastSyncPushRef = useRef(0);
  const inFlightCommandRef = useRef(false);
  const inFlightPairRef = useRef(false);
  const pairAbortRef = useRef<AbortController | null>(null);

  const selectedOutputLabel =
    outputDevices.find((d) => d.deviceId === selectedOutputId)?.label || 'System Default Speaker';
  const selectedInputLabel =
    inputDevices.find((d) => d.deviceId === selectedMicId)?.label || 'System Default Microphone';

  // Restore active pairing across refreshes & abort pending pairing request on unmount
  useEffect(() => {
    const saved = getStoredHostPairing();
    if (saved) {
      setPairing(saved);
      pairingRef.current = saved;
    }
    return () => {
      pairAbortRef.current?.abort();
    };
  }, []);

  // Sync state snapshot cleanly to any paired Phone Display (LAN, Redis, or Cloud Firestore)
  const pushDisplayUpdate = useCallback(
    async (patch: Partial<SonicPodDisplayState>) => {
      const activePair = pairingRef.current;
      if (!activePair) return;
      const res = await broadcastSonicPodPatch(activePair, patch);
      if (res.sessionGone) {
        setStoredHostPairing(null);
        setPairing(null);
        return;
      }
      if (res.cloudError) {
        setPairingRelayError(res.cloudError);
      } else if (res.ok) {
        setPairingRelayError(null);
      }
      setPairing(res.nextPairing);
    },
    []
  );

  // Command dispatch ref for voice callback stability
  const handleSendCommandRef = useRef<(overrideCommand?: string) => Promise<void>>(async () => {});

  const voice = useVoicePipeline({
    initialLanguage: 'en-IN',
    selectedDeviceId: selectedMicId || undefined,
    autoSubmit: true,
    onFinalTranscript: (transcript) => {
      setCommandInput(transcript);
      handleSendCommandRef.current(transcript);
    },
  });

  // Keep OLED podState synced with voice pipeline
  useEffect(() => {
    if (voice.isListening || voice.state === 'requesting_permission') {
      setPodState('listening');
    } else if (voice.isTranscribing) {
      setPodState('processing');
    } else if (podState === 'listening') {
      setPodState('idle');
    }
  }, [voice.isListening, voice.isTranscribing, voice.state, podState]);

  const refreshAudioDevices = useCallback(async (requestPermissionFirst: boolean) => {
    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.enumerateDevices) {
      warning('Unsupported Browser', 'Media device enumeration is not supported in this browser.');
      return;
    }

    setIsRefreshingDevices(true);
    try {
      if (requestPermissionFirst && navigator.mediaDevices.getUserMedia) {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        for (const track of stream.getTracks()) {
          track.stop();
        }
        setDevicePermissionGranted(true);
      }

      const rawDevices = await navigator.mediaDevices.enumerateDevices();
      const summary = summarizeMediaDevices(rawDevices);
      setInputDevices(summary.inputs);
      setOutputDevices(summary.outputs);

      if (summary.inputs.some((d) => Boolean(d.label) && !d.label.startsWith('Microphone '))) {
        setDevicePermissionGranted(true);
      }

      setSelectedMicId((prev) =>
        prev && summary.inputs.some((i) => i.deviceId === prev) ? prev : summary.suggestedInputId
      );
      setSelectedOutputId((prev) =>
        prev && summary.outputs.some((o) => o.deviceId === prev) ? prev : summary.suggestedOutputId
      );
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        warning(
          'Permission Needed',
          'Microphone permission was denied. Allow mic access in browser settings to see WS-858 and output devices.'
        );
      } else {
        warning('Device Scan Notice', 'Could not enumerate audio devices cleanly.');
      }
    } finally {
      setIsRefreshingDevices(false);
    }
  }, [warning]);

  // Feature-detect setSinkId & listen for Bluetooth/USB plug-unplug changes
  useEffect(() => {
    if (typeof window === 'undefined') return;
    setSetSinkSupported(
      typeof HTMLMediaElement !== 'undefined' &&
        typeof (HTMLMediaElement.prototype as unknown as { setSinkId?: unknown }).setSinkId === 'function'
    );

    refreshAudioDevices(false);
    const onDeviceChange = () => {
      refreshAudioDevices(false);
    };
    navigator.mediaDevices?.addEventListener?.('devicechange', onDeviceChange);
    return () => {
      navigator.mediaDevices?.removeEventListener?.('devicechange', onDeviceChange);
    };
  }, [refreshAudioDevices]);

  // Apply sinkId cleanly onto SonicPod playback element whenever user picks a speaker
  const applyOutputSinkToElement = useCallback(
    async (el: HTMLAudioElement | null, deviceId: string) => {
      if (!el || !deviceId) return;
      const sinkEl = el as AudioWithSinkId;
      if (typeof sinkEl.setSinkId !== 'function') return;
      try {
        await sinkEl.setSinkId(deviceId);
        setSinkError(null);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to switch audio output sink.';
        setSinkError(`Fell back to system default output (${msg})`);
      }
    },
    []
  );

  useEffect(() => {
    if (selectedOutputId && podAudioRef.current) {
      applyOutputSinkToElement(podAudioRef.current, selectedOutputId);
    }
    if (pairing) {
      pushDisplayUpdate({
        outputDeviceLabel: selectedOutputLabel,
        inputDeviceLabel: selectedInputLabel,
      });
    }
  }, [selectedOutputId, selectedOutputLabel, selectedInputLabel, applyOutputSinkToElement, pairing, pushDisplayUpdate]);

  const speakResponse = async (text: string) => {
    setIsSpeakingReply(true);
    try {
      const res = await fetch('/api/voice/speak', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: text.slice(0, 220), speaker: 'astra', lang: 'en' }),
      });
      if (res.ok) {
        const data = (await res.json()) as { audioUrl?: string };
        if (data.audioUrl) {
          const replyAudio = new Audio(data.audioUrl);
          if (selectedOutputId) {
            await applyOutputSinkToElement(replyAudio, selectedOutputId);
          }
          replyAudio.onended = () => setIsSpeakingReply(false);
          replyAudio.onerror = () => setIsSpeakingReply(false);
          await replyAudio.play();
          return;
        }
      }
    } catch {
      // Fallback to SpeechSynthesis below
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      const u = new SpeechSynthesisUtterance(text);
      u.onend = () => setIsSpeakingReply(false);
      window.speechSynthesis.speak(u);
    } else {
      setIsSpeakingReply(false);
    }
  };

  const handleTogglePushToTalk = useCallback(() => {
    if (!userConsentChecked) {
      warning('Consent Required', 'Enable the explicit voice consent switch before activating Push-to-Talk.');
      return;
    }
    if (voice.isListening) {
      voice.stopCapture();
      return;
    }
    setSimError(null);
    voice.startCapture();
  }, [userConsentChecked, voice, warning]);

  // Optional opt-in Hardware Media-Key (WS-858 Play/Pause AVRCP) Push-to-Talk Mapping
  useEffect(() => {
    if (!enableMediaKeyPtt || typeof window === 'undefined') return;

    const onKeyDown = (ev: KeyboardEvent) => {
      if (!shouldAcceptPttMediaKey(ev.key, lastMediaKeyTsRef.current)) return;
      ev.preventDefault();
      ev.stopPropagation();
      lastMediaKeyTsRef.current = Date.now();
      handleTogglePushToTalk();
    };

    window.addEventListener('keydown', onKeyDown, true);

    // Override MediaSession play/pause so WS-858 Play/Pause triggers PTT instead of accidentally toggling music
    const navMedia = typeof navigator !== 'undefined' ? navigator.mediaSession : undefined;
    const handleMediaSessionPtt = () => {
      if (!shouldAcceptPttMediaKey('MediaPlayPause', lastMediaKeyTsRef.current)) return;
      lastMediaKeyTsRef.current = Date.now();
      handleTogglePushToTalk();
    };
    if (navMedia?.setActionHandler) {
      try {
        navMedia.setActionHandler('play', handleMediaSessionPtt);
        navMedia.setActionHandler('pause', handleMediaSessionPtt);
      } catch {
        // some browsers ignore MediaSession override when idle
      }
    }

    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      if (navMedia?.setActionHandler) {
        try {
          navMedia.setActionHandler('play', null);
          navMedia.setActionHandler('pause', null);
        } catch {
          // ignore
        }
      }
    };
  }, [enableMediaKeyPtt, handleTogglePushToTalk]);

  const handlePlayRoutedTrack = async (track: RankedRecommendation) => {
    const audioEl = podAudioRef.current;
    if (!audioEl || !track.previewUrl) {
      warning('No Preview Stream', 'This catalogue item only provides an external listening link.');
      return;
    }

    if (activeTrack?.id === track.id && isTrackPlaying) {
      audioEl.pause();
      setIsTrackPlaying(false);
      pushDisplayUpdate({
        status: 'paused',
        playback: {
          isPlaying: false,
          currentTimeSec: audioEl.currentTime || 0,
          durationSec: audioEl.duration || 30,
          updatedAt: Date.now(),
        },
      });
      return;
    }

    try {
      if (selectedOutputId) {
        await applyOutputSinkToElement(audioEl, selectedOutputId);
      }
      const isNewTrack = activeTrack?.id !== track.id;
      if (isNewTrack) {
        audioEl.src = track.previewUrl;
        setActiveTrack(track);
        setActiveLyrics(null);
      }

      await audioEl.play();
      setIsTrackPlaying(true);

      // Immediately notify paired phone display with track & playback status (never blocked by lyrics fetch)
      const existingLyrics = !isNewTrack ? activeLyrics : null;
      await pushDisplayUpdate({
        status: 'playing',
        outputDeviceLabel: selectedOutputLabel,
        track: {
          title: track.title,
          artist: track.artist,
          album: track.album,
          languageTag: track.languageTag,
          artworkUrl: track.artworkUrl,
          authorizedUrl: track.authorizedUrl,
          isPreview: true,
        },
        playback: {
          isPlaying: true,
          currentTimeSec: audioEl.currentTime || 0,
          durationSec: audioEl.duration || 30,
          updatedAt: Date.now(),
        },
        lyrics: existingLyrics,
      });

      // Resolve verified LRCLIB lyrics asynchronously and push as soon as ready
      if (!existingLyrics) {
        fetchLyricsForTrack({
          title: track.title,
          artist: track.artist,
          album: track.album,
          isPreview: true,
        }).then((fetchedLyrics) => {
          setActiveLyrics(fetchedLyrics);
          pushDisplayUpdate({
            lyrics: fetchedLyrics,
          });
        });
      }
    } catch (playErr) {
      const msg = playErr instanceof Error ? playErr.message : 'Unable to play preview audio.';
      error('Playback Error', msg);
    }
  };

  const handleStopRoutedTrack = () => {
    const audioEl = podAudioRef.current;
    if (!audioEl) return;
    audioEl.pause();
    audioEl.currentTime = 0;
    setIsTrackPlaying(false);
    setTrackTimeSec(0);
    pushDisplayUpdate({
      status: 'stopped',
      playback: {
        isPlaying: false,
        currentTimeSec: 0,
        durationSec: audioEl.duration || 30,
        updatedAt: Date.now(),
      },
    });
  };

  const handleSendCommand = async (overrideCommand?: string) => {
    if (inFlightCommandRef.current) return;
    const activeCommand = (overrideCommand !== undefined ? overrideCommand : commandInput).trim();
    if (!userConsentChecked) {
      setSimError('Please check the explicit voice consent box before simulating a SonicPod request.');
      return;
    }
    if (!activeCommand) {
      setSimError('Enter or select a command first.');
      return;
    }

    inFlightCommandRef.current = true;
    setSimError(null);
    setPodState('processing');

    try {
      const res = await fetch('/api/sonicpod/command', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          command: activeCommand,
          source: 'web_simulator',
          userConsentRecorded: userConsentChecked,
        }),
      });

      const raw = await res.text();
      const data = raw ? JSON.parse(raw) : {};
      if (!res.ok) {
        throw new Error(data.error || `Command failed (HTTP ${res.status})`);
      }

      const payload = data as SonicPodResponsePayload;
      setResult(payload);
      setPodState('responding');

      pushDisplayUpdate({
        assistantMessage: payload.spokenReply,
      });

      if (payload.action === 'play_selected') {
        const playableFirst = payload.recommendations?.find((r) => r.playbackAvailable && r.previewUrl);
        if (activeTrack && podAudioRef.current) {
          await handlePlayRoutedTrack(activeTrack);
        } else if (playableFirst) {
          await handlePlayRoutedTrack(playableFirst);
        } else if (current) {
          resume();
          success('Playback Resumed', 'Resumed your selected track in the global player.');
        } else {
          warning('No Track Selected', 'Select or ask for a track recommendation first.');
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Simulator command failed';
      setSimError(msg);
      setPodState('idle');
      error('Simulator Error', msg);
    } finally {
      inFlightCommandRef.current = false;
    }
  };
  handleSendCommandRef.current = handleSendCommand;

  // Watch phone connection state cleanly via Cloud Firestore or Server polling
  useEffect(() => {
    if (!pairing) return;

    if (pairing.mode === 'cloud_firestore') {
      const unsub = subscribeSonicPodCloudRelay({
        code: pairing.code,
        pairSecret: pairing.pairSecret,
        onSnapshotData: (docData) => {
          if (!docData) return;
          if (docData.disconnected) {
            setStoredHostPairing(null);
            setPairing(null);
            return;
          }
          setPairing((prev) =>
            prev
              ? {
                  ...prev,
                  displayConnected: Boolean(docData.displayConnected),
                  connectedClients: docData.connectedClients || (docData.displayConnected ? 1 : 0),
                }
              : null
          );
        },
        onError: ({ message }) => {
          setPairingRelayError(message);
        },
      });
      return () => {
        unsub?.();
      };
    }

    const id = setInterval(async () => {
      try {
        const res = await fetch(
          `/api/sonicpod/pair?code=${encodeURIComponent(pairing.code)}&k=${encodeURIComponent(pairing.pairSecret)}`,
          { cache: 'no-store' }
        );
        if (res.status === 404) {
          setStoredHostPairing(null);
          setPairing(null);
          return;
        }
        if (!res.ok) return;
        const data = (await res.json()) as {
          session?: { displayConnected?: boolean; connectedClients?: number; disconnected?: boolean };
        };
        if (data.session?.disconnected) {
          setStoredHostPairing(null);
          setPairing(null);
          return;
        }
        if (data.session) {
          setPairing((prev) =>
            prev
              ? {
                  ...prev,
                  displayConnected: Boolean(data.session?.displayConnected),
                  connectedClients: data.session?.connectedClients || 0,
                }
              : null
          );
        }
      } catch {
        // ignore transient network glitches
      }
    }, 2500);
    return () => clearInterval(id);
  }, [pairing?.code, pairing?.pairSecret, pairing?.mode]);

  const handleStartPhonePairing = async () => {
    if (inFlightPairRef.current) return;
    inFlightPairRef.current = true;
    pairAbortRef.current?.abort();

    const controller = new AbortController();
    pairAbortRef.current = controller;
    const timeoutId = setTimeout(() => controller.abort(), 8000);

    setIsCreatingPair(true);
    setPairingRelayError(null);
    try {
      const clientPort =
        typeof window !== 'undefined'
          ? window.location.port || (window.location.protocol === 'https:' ? '443' : '80')
          : undefined;

      const res = await fetch('/api/sonicpod/pair', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          outputDeviceLabel: selectedOutputLabel,
          inputDeviceLabel: selectedInputLabel,
          clientPort,
          mode: pairModePref,
        }),
        signal: controller.signal,
      });

      const rawText = await res.text().catch(() => '');
      let data: {
        success?: boolean;
        hostToken?: string;
        pairSecret?: string;
        pairing?: Omit<ActiveHostPairing, 'hostToken' | 'pairSecret' | 'lastState'> & {
          state: SonicPodDisplayState;
        };
        error?: string;
      } = {};

      if (rawText) {
        try {
          data = JSON.parse(rawText);
        } catch {
          throw new Error(`Invalid JSON returned by /api/sonicpod/pair (HTTP ${res.status}).`);
        }
      }

      if (!res.ok || !data.success || !data.pairing || !data.hostToken || !data.pairSecret) {
        throw new Error(data.error || `Could not start phone pairing (HTTP ${res.status}).`);
      }

      const initialState: SonicPodDisplayState = activeTrack
        ? {
            status: isTrackPlaying ? 'playing' : 'paused',
            outputDeviceLabel: selectedOutputLabel,
            inputDeviceLabel: selectedInputLabel,
            track: {
              title: activeTrack.title,
              artist: activeTrack.artist,
              album: activeTrack.album,
              languageTag: activeTrack.languageTag,
              artworkUrl: activeTrack.artworkUrl,
              authorizedUrl: activeTrack.authorizedUrl,
              isPreview: true,
            },
            playback: {
              isPlaying: isTrackPlaying,
              currentTimeSec: podAudioRef.current?.currentTime || 0,
              durationSec: podAudioRef.current?.duration || 30,
              updatedAt: Date.now(),
            },
            lyrics: activeLyrics,
          }
        : data.pairing.state;

      const nextPairing: ActiveHostPairing = {
        ...data.pairing,
        hostToken: data.hostToken,
        pairSecret: data.pairSecret,
        lastState: initialState,
      };

      if (nextPairing.mode === 'cloud_firestore') {
        const pub = await publishSonicPodToCloudRelay({
          code: nextPairing.code,
          pairSecret: nextPairing.pairSecret,
          hostToken: nextPairing.hostToken,
          createdAt: nextPairing.createdAt,
          expiresAt: nextPairing.expiresAt,
          state: initialState,
          skipProbe: true,
        });
        if (!pub.ok) {
          throw new Error(pub.error || 'Cloud relay initialization failed.');
        }
      } else if (activeTrack) {
        await broadcastSonicPodPatch(nextPairing, initialState);
      }

      setPairing(nextPairing);
      pairingRef.current = nextPairing;
      setStoredHostPairing(nextPairing);
      success('Phone Pairing Ready', 'Scan the QR code or open the link on your phone.');
    } catch (err) {
      const isAbort = err instanceof Error && err.name === 'AbortError';
      const msg = isAbort
        ? 'Pairing request timed out after 8 seconds. Check network/relay availability and click Retry.'
        : err instanceof Error
          ? err.message
          : 'Unable to start pairing.';
      setPairingRelayError(msg);
      error('Pairing Error', msg);
    } finally {
      clearTimeout(timeoutId);
      inFlightPairRef.current = false;
      pairAbortRef.current = null;
      setIsCreatingPair(false);
    }
  };

  const handleDisconnectPairing = async () => {
    if (!pairing) return;
    if (pairing.mode === 'cloud_firestore') {
      await acknowledgePhoneDisplayInFirestore({
        code: pairing.code,
        pairSecret: pairing.pairSecret,
        disconnected: true,
      }).catch(() => {});
    }
    await fetch(
      `/api/sonicpod/pair?code=${encodeURIComponent(pairing.code)}&token=${encodeURIComponent(pairing.hostToken)}`,
      { method: 'DELETE' }
    ).catch(() => {});
    setStoredHostPairing(null);
    setPairing(null);
    setPairingRelayError(null);
    info('Phone Disconnected', 'Companion display pairing session ended.');
  };

  return (
    <AppShell>
      {/* Dedicated Routed Audio Element for MZ WS-857 / Selectable Speaker Sink */}
      <audio
        ref={podAudioRef}
        className="hidden"
        onTimeUpdate={(e) => {
          const el = e.currentTarget;
          setTrackTimeSec(el.currentTime || 0);
          setTrackDurationSec(el.duration || 30);
          const now = Date.now();
          if (pairingRef.current && now - lastSyncPushRef.current > 2000) {
            lastSyncPushRef.current = now;
            pushDisplayUpdate({
              playback: {
                isPlaying: !el.paused,
                currentTimeSec: el.currentTime || 0,
                durationSec: el.duration || 30,
                updatedAt: now,
              },
            });
          }
        }}
        onEnded={() => {
          setIsTrackPlaying(false);
          pushDisplayUpdate({
            status: 'stopped',
            playback: {
              isPlaying: false,
              currentTimeSec: 0,
              durationSec: podAudioRef.current?.duration || 30,
              updatedAt: Date.now(),
            },
          });
        }}
      />

      <div className="space-y-6 max-w-6xl mx-auto">
        {/* Header Hero */}
        <div className="relative rounded-3xl glass-panel-elevated p-6 sm:p-8 overflow-hidden">
          <div className="relative z-10 max-w-3xl space-y-3">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-700 dark:text-amber-300 text-xs font-bold">
              <Cpu className="w-3.5 h-3.5" />
              SonicPod Audio Peripheral Bridge • ESP32-S3 Simulator
            </span>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-charcoal-900 dark:text-white">
              SonicPod AI — Voice, Peripheral &amp; Phone Display Hub
            </h1>
            <p className="text-sm text-muted leading-relaxed">
              Use your Bluetooth microphone (e.g. WS-858), route playback to your selected speaker (e.g. MZ WS-857 via browser audio output routing), and mirror live track info &amp; verified lyrics to your smartphone over your Wi-Fi or HTTPS session.
            </p>
          </div>
        </div>

        {/* Honest Live Connection & Device Status Strip */}
        <div className="p-4 rounded-2xl glass-panel border border-amber-500/30 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-3 font-bold text-charcoal-900 dark:text-amber-200">
            <span className="inline-flex items-center gap-1.5 text-amber-700 dark:text-amber-300">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              ESP32-S3 Hardware: Simulator Mode
            </span>
            <span className="text-muted">•</span>
            <span className="inline-flex items-center gap-1.5">
              <Mic className="w-3.5 h-3.5 text-champagne-500" />
              Mic: {devicePermissionGranted ? selectedInputLabel : 'Permission needed for device names'}
            </span>
            <span className="text-muted">•</span>
            <span className="inline-flex items-center gap-1.5">
              <Speaker className="w-3.5 h-3.5 text-emerald-500" />
              Output: {selectedOutputLabel}
            </span>
          </div>
          <span className="font-mono text-[11px] text-muted">
            {pairing
              ? pairing.displayConnected
                ? `Phone #${pairing.code}: Connected`
                : `Phone #${pairing.code}: Waiting for phone`
              : 'Phone Display: Not paired'}
          </span>
        </div>

        {/* Peripheral Setup: WS-858 Bluetooth Mic, MZ WS-857 Output Routing & Phone Companion Pairing */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          {/* Audio Peripherals Card */}
          <div className="lg:col-span-7 glass-panel rounded-3xl p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-sm font-extrabold text-charcoal-900 dark:text-white flex items-center gap-2">
                <Bluetooth className="w-4 h-4 text-sky-500" />
                Audio Input (WS-858 Mic) &amp; Speaker Output (MZ WS-857)
              </h2>
              <button
                type="button"
                disabled={isRefreshingDevices}
                onClick={() => refreshAudioDevices(true)}
                className="px-3 py-1.5 rounded-xl bg-champagne-500/20 hover:bg-champagne-500/30 text-champagne-700 dark:text-champagne-300 text-xs font-bold inline-flex items-center gap-1.5"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${isRefreshingDevices ? 'animate-spin' : ''}`} />
                <span>{devicePermissionGranted ? 'Refresh Audio Devices' : 'Grant Mic Access & Scan'}</span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              {/* Mic Selector */}
              <div className="space-y-1.5">
                <label htmlFor="sonicpod-mic-select" className="text-[11px] font-bold text-muted block">
                  Microphone Input (`audioinput`)
                </label>
                <select
                  id="sonicpod-mic-select"
                  value={selectedMicId}
                  onChange={(e) => setSelectedMicId(e.target.value)}
                  className="w-full p-2.5 rounded-xl bg-white/80 dark:bg-charcoal-950/70 border border-plum-700/20 dark:border-white/10 text-xs text-charcoal-900 dark:text-white"
                >
                  {inputDevices.length === 0 ? (
                    <option value="">Default System Microphone</option>
                  ) : (
                    inputDevices.map((dev) => (
                      <option key={dev.deviceId} value={dev.deviceId}>
                        {dev.isSuggestedPeripheral ? `★ ${dev.label}` : dev.label}
                      </option>
                    ))
                  )}
                </select>
                <p className="text-[10px] text-muted leading-relaxed">
                  Windows Bluetooth note: pair <strong>WS-858</strong> in Windows Settings &rarr; Bluetooth, then click <strong>Grant Mic Access &amp; Scan</strong>. Some Karaoke mics only expose Bluetooth hands-free mic profiles when connected as Headset/Hands-Free audio.
                </p>
              </div>

              {/* Output Sink Selector */}
              <div className="space-y-1.5">
                <label htmlFor="sonicpod-output-select" className="text-[11px] font-bold text-muted block">
                  Speaker Output (`setSinkId`)
                </label>
                <select
                  id="sonicpod-output-select"
                  value={selectedOutputId}
                  disabled={!setSinkSupported && outputDevices.length <= 1}
                  onChange={(e) => setSelectedOutputId(e.target.value)}
                  className="w-full p-2.5 rounded-xl bg-white/80 dark:bg-charcoal-950/70 border border-plum-700/20 dark:border-white/10 text-xs text-charcoal-900 dark:text-white disabled:opacity-60"
                >
                  {outputDevices.length === 0 ? (
                    <option value="">System Default Speaker</option>
                  ) : (
                    outputDevices.map((dev) => (
                      <option key={dev.deviceId} value={dev.deviceId}>
                        {dev.isSuggestedPeripheral ? `★ ${dev.label}` : dev.label}
                      </option>
                    ))
                  )}
                </select>
                <p className="text-[10px] text-muted leading-relaxed">
                  {setSinkSupported
                    ? 'Plug MZ WS-857 into laptop USB / audio jack and pick it here. SonicForge routes track & reply audio without altering Windows system defaults.'
                    : 'This browser does not expose per-tab audio output routing (setSinkId); playback uses your system default speaker.'}
                </p>
                {sinkError && <p className="text-[10px] text-amber-500 font-semibold">{sinkError}</p>}
              </div>
            </div>

            {/* Optional WS-858 Hardware Media-Key Mapping */}
            <div className="p-3.5 rounded-2xl bg-cream-100/60 dark:bg-charcoal-950/50 border border-plum-700/15 dark:border-white/10 space-y-2">
              <label className="flex items-start gap-2.5 cursor-pointer">
                <input
                  type="checkbox"
                  checked={enableMediaKeyPtt}
                  onChange={(e) => setEnableMediaKeyPtt(e.target.checked)}
                  className="mt-0.5 accent-champagne-500"
                />
                <span className="text-[11px] text-charcoal-800 dark:text-lavender-200 leading-snug">
                  <strong className="inline-flex items-center gap-1">
                    <Keyboard className="w-3.5 h-3.5 text-champagne-500" />
                    Opt-in WS-858 Play/Pause Button &rarr; Push-to-Talk (while this tab is open)
                  </strong>
                </span>
              </label>
              <p className="text-[10px] text-muted leading-relaxed pl-6">
                <strong>Hardware reality note:</strong> On the WS-858 mic, the physical <code>SCAN</code> button switches internal FM/BT/TF hardware modes and is never sent to Windows/browsers. When this toggle is ON, pressing the mic&apos;s Bluetooth <code>Play/Pause</code> AVRCP key (or <code>F8</code>) toggles debounced voice capture instead of triggering track play/pause.
              </p>
            </div>
          </div>

          {/* Phone Companion Display Pairing Card */}
          <div className="lg:col-span-5 glass-panel rounded-3xl p-6 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-extrabold text-charcoal-900 dark:text-white flex items-center gap-2">
                <Smartphone className="w-4 h-4 text-champagne-500" />
                Phone Companion Display
              </h2>
              {pairing && (
                <button
                  type="button"
                  onClick={handleDisconnectPairing}
                  className="text-[11px] font-bold px-2.5 py-1 rounded-xl bg-rose-500/15 text-rose-500 hover:bg-rose-500/25 inline-flex items-center gap-1"
                >
                  <Unplug className="w-3 h-3" />
                  <span>Disconnect</span>
                </button>
              )}
            </div>

            {!pairing ? (
              <div className="space-y-3">
                <p className="text-xs text-muted leading-relaxed">
                  Turn your smartphone into SonicPod&apos;s secondary screen showing live track title, play/pause progress, and verified lyrics from anywhere in SonicForge AI.
                </p>

                <div className="space-y-1">
                  <label htmlFor="sonicpod-relay-mode" className="text-[11px] font-bold text-muted block">
                    Connection Transport Mode
                  </label>
                  <select
                    id="sonicpod-relay-mode"
                    value={pairModePref}
                    onChange={(e) => {
                      setPairModePref(e.target.value as 'auto' | 'local_lan' | 'cloud');
                      setPairingRelayError(null);
                    }}
                    className="w-full p-2 rounded-xl bg-white/80 dark:bg-charcoal-950/70 border border-plum-700/20 dark:border-white/10 text-xs text-charcoal-900 dark:text-white"
                  >
                    <option value="auto">Auto (Cloud Relay on Vercel / Direct Wi-Fi Locally)</option>
                    <option value="local_lan">Local Wi-Fi (LAN Direct HTTP/SSE)</option>
                    <option value="cloud">Cloud Relay (Vercel / Cross-Network Firestore/Redis)</option>
                  </select>
                </div>

                {pairingRelayError && (
                  <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-[11px] text-rose-600 dark:text-rose-300 space-y-2 leading-relaxed">
                    <p>{pairingRelayError}</p>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={handleStartPhonePairing}
                        className="px-3 py-1 rounded-lg bg-rose-600 text-white font-bold text-[11px] hover:bg-rose-500"
                      >
                        Retry
                      </button>
                      <button
                        type="button"
                        onClick={() => setPairingRelayError(null)}
                        className="px-2.5 py-1 rounded-lg bg-white/10 text-muted font-semibold text-[11px]"
                      >
                        Dismiss
                      </button>
                    </div>
                  </div>
                )}

                <button
                  type="button"
                  disabled={isCreatingPair}
                  onClick={handleStartPhonePairing}
                  className="w-full py-3 rounded-2xl bg-gradient-to-r from-plum-600 to-champagne-600 hover:from-plum-500 hover:to-champagne-500 text-white text-xs font-extrabold flex items-center justify-center gap-2 disabled:opacity-60"
                >
                  {isCreatingPair ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Generating Pairing Session...</span>
                    </>
                  ) : (
                    <>
                      <Smartphone className="w-4 h-4" />
                      <span>Pair Phone Companion Display</span>
                    </>
                  )}
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center gap-4">
                  {pairing.qrSvg && (
                    <div
                      className="w-28 h-28 rounded-2xl bg-white p-1.5 shrink-0 border border-white/20 overflow-hidden [&>svg]:w-full [&>svg]:h-full"
                      dangerouslySetInnerHTML={{ __html: pairing.qrSvg }}
                    />
                  )}
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-block text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          pairing.displayConnected
                            ? 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-300'
                            : 'bg-amber-500/20 text-amber-700 dark:text-amber-300'
                        }`}
                      >
                        {pairing.displayConnected ? '● Phone Connected' : '○ Scan QR or Open Link'}
                      </span>
                      <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-cream-100 dark:bg-charcoal-800 text-muted">
                        {pairing.mode === 'local_lan'
                          ? `LAN :${pairing.port}`
                          : pairing.mode === 'cloud_redis'
                            ? 'Cloud Redis'
                            : 'Cloud Firestore'}
                      </span>
                    </div>
                    <p className="text-xl font-black font-mono tracking-widest text-champagne-600 dark:text-champagne-300">
                      {pairing.code}
                    </p>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {pairing.displayUrl && (
                        <>
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard?.writeText(pairing.displayUrl);
                              success('Link Copied', 'Open this full URL (including &k=...) on your phone browser.');
                            }}
                            className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-cream-100 dark:bg-charcoal-800 inline-flex items-center gap-1"
                          >
                            <Copy className="w-3 h-3" />
                            <span>Copy Link</span>
                          </button>
                          <Link
                            href={`/sonicpod/display?code=${encodeURIComponent(pairing.code)}&k=${encodeURIComponent(pairing.pairSecret)}&mode=${
                              pairing.mode === 'local_lan'
                                ? 'lan'
                                : pairing.mode === 'cloud_redis'
                                  ? 'redis'
                                  : 'cloud'
                            }`}
                            target="_blank"
                            className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-champagne-500/20 text-champagne-700 dark:text-champagne-300 inline-flex items-center gap-1"
                          >
                            <span>Test Tab</span>
                            <ExternalLink className="w-3 h-3" />
                          </Link>
                        </>
                      )}
                    </div>
                  </div>
                </div>

                {pairing.displayUrl && (
                  <p className="text-[10px] font-mono text-muted break-all bg-cream-100/50 dark:bg-charcoal-950/60 p-2 rounded-xl border border-white/5">
                    {pairing.displayUrl}
                  </p>
                )}

                {pairingRelayError && (
                  <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-[10px] text-rose-600 dark:text-rose-300 leading-relaxed">
                    <strong>Relay setup notice:</strong> {pairingRelayError}
                  </div>
                )}

                <p className="text-[10px] text-muted leading-relaxed">
                  {pairing.mode === 'local_lan' ? (
                    <>
                      <strong>Local Wi-Fi mode (Port {pairing.port}):</strong> Laptop and phone must share private Wi-Fi. If the phone cannot reach <code>{pairing.lanAddresses[0] || 'LAN IP'}</code>, allow Node.js on TCP port <strong>{pairing.port}</strong> in Windows Defender Firewall (Private networks only — do not disable firewall).
                    </>
                  ) : (
                    <>
                      <strong>Cloud Relay active:</strong> Works across Vercel serverless deployments and mobile networks using real-time Firestore sync (no local port or firewall setup needed).
                    </>
                  )}
                </p>
              </div>
            )}
          </div>
        </div>

        {/* Interactive Console + Protocol Output */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 glass-panel rounded-3xl p-6 space-y-5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-extrabold text-charcoal-900 dark:text-white flex items-center gap-2">
                <Radio className="w-4 h-4 text-champagne-500" />
                SonicPod Voice &amp; OLED Console
              </h2>
              <span
                className={`text-[10px] font-mono font-bold px-2.5 py-0.5 rounded-full uppercase ${
                  podState === 'listening'
                    ? 'bg-rose-500/20 text-rose-500 animate-pulse'
                    : podState === 'processing'
                    ? 'bg-amber-500/20 text-amber-500'
                    : podState === 'responding'
                    ? 'bg-emerald-500/20 text-emerald-500'
                    : 'bg-cream-100 dark:bg-charcoal-800 text-muted'
                }`}
              >
                LED: {podState}
              </span>
            </div>

            {/* Simulated OLED Screen */}
            <div className="p-4 rounded-2xl bg-charcoal-950 border border-white/15 font-mono text-xs text-cyan-300 space-y-1.5 min-h-[112px]">
              <div className="flex justify-between text-[10px] text-slate-400">
                <span>MIC: {selectedInputLabel.slice(0, 18)}</span>
                <span>OUT: {selectedOutputLabel.slice(0, 16)}</span>
              </div>
              <p className="text-white font-bold">
                {voice.state === 'requesting_permission'
                  ? 'Requesting microphone permission...'
                  : podState === 'listening'
                    ? `● LISTENING (${voice.speechLang})`
                    : podState === 'processing'
                      ? '↻ Processing command...'
                      : result
                        ? `ACTION: ${result.action}`
                        : 'READY • Press Push-to-Talk'}
              </p>
              <p className="text-[11px] text-cyan-200/80 line-clamp-2">
                {voice.interimTranscript
                  ? `"${voice.interimTranscript}"`
                  : result
                    ? result.spokenReply
                    : 'Waiting for your voice or text command.'}
              </p>
            </div>

            {/* Spoken Language & STT Engine */}
            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              <select
                aria-label="SonicPod spoken language"
                value={voice.speechLang}
                onChange={(e) => voice.setSpeechLang(e.target.value)}
                className="px-2.5 py-1.5 rounded-xl bg-cream-100 dark:bg-charcoal-800 border border-plum-700/15 dark:border-white/10 text-xs text-charcoal-900 dark:text-white"
              >
                {SUPPORTED_SPEECH_LANGUAGES.map((opt) => (
                  <option key={opt.code} value={opt.code}>
                    {opt.label}
                  </option>
                ))}
              </select>

              {voice.serverStt.configured && (
                <select
                  aria-label="SonicPod STT engine"
                  value={voice.engineMode}
                  onChange={(e) => voice.setEngineMode(e.target.value as 'browser' | 'server')}
                  className="px-2.5 py-1.5 rounded-xl bg-cream-100 dark:bg-charcoal-800 border border-plum-700/15 dark:border-white/10 text-xs text-charcoal-900 dark:text-white"
                >
                  <option value="browser">Browser Speech</option>
                  <option value="server">Server Whisper ({voice.serverStt.activeProvider})</option>
                </select>
              )}
            </div>

            {/* Explicit Consent Toggle */}
            <label className="flex items-start gap-2.5 p-3 rounded-2xl bg-cream-100/60 dark:bg-charcoal-950/50 border border-plum-700/15 dark:border-white/5 cursor-pointer">
              <input
                type="checkbox"
                checked={userConsentChecked}
                onChange={(e) => setUserConsentChecked(e.target.checked)}
                className="mt-0.5 accent-emerald-500"
              />
              <span className="text-[11px] text-charcoal-800 dark:text-lavender-200 leading-snug">
                <strong>Explicit Voice Consent:</strong> Only capture audio when I actively press Push-to-Talk (no background listening).
              </span>
            </label>

            {/* Push-to-Talk & Text Simulation */}
            <div className="space-y-3">
              {(voice.browserSupported || (voice.recorderSupported && voice.serverStt.configured)) && (
                <button
                  type="button"
                  disabled={voice.isTranscribing}
                  onClick={handleTogglePushToTalk}
                  className={`w-full py-3.5 rounded-2xl font-extrabold text-xs flex items-center justify-center gap-2 transition-all disabled:opacity-50 ${
                    voice.isListening
                      ? 'bg-rose-600 text-white animate-pulse'
                      : 'bg-gradient-to-r from-plum-600 to-champagne-600 text-white shadow-lg'
                  }`}
                >
                  {voice.isListening ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                  <span>
                    {voice.state === 'requesting_permission'
                      ? 'Allow Mic Access...'
                      : voice.isListening
                        ? 'Stop Listening'
                        : voice.isTranscribing
                          ? 'Transcribing Audio...'
                          : `Push-to-Talk (${selectedInputLabel.slice(0, 22)})`}
                  </span>
                </button>
              )}

              {voice.errorMessage && (
                <div className="p-2.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-[11px] text-amber-800 dark:text-amber-200 flex items-center justify-between gap-2">
                  <span>{voice.errorMessage}</span>
                  <button type="button" onClick={voice.resetVoiceError} className="underline font-bold shrink-0">
                    Dismiss
                  </button>
                </div>
              )}

              <div className="flex gap-2">
                <input
                  type="text"
                  value={commandInput}
                  onChange={(e) => setCommandInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleSendCommand();
                  }}
                  placeholder="Review transcript or type a voice command..."
                  className="flex-1 px-3.5 py-2.5 rounded-xl bg-white/80 dark:bg-charcoal-950/70 border border-plum-700/20 dark:border-white/10 text-xs text-charcoal-900 dark:text-white"
                />
                <button
                  type="button"
                  disabled={podState === 'processing'}
                  onClick={() => handleSendCommand()}
                  className="px-4 py-2.5 rounded-xl bg-champagne-500 hover:bg-champagne-400 text-charcoal-950 font-extrabold text-xs disabled:opacity-50"
                >
                  {podState === 'processing' ? <Loader2 className="w-4 h-4 animate-spin" /> : 'Send'}
                </button>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {SAMPLE_VOICE_COMMANDS.map((cmd) => (
                  <button
                    key={cmd}
                    type="button"
                    onClick={() => {
                      setCommandInput(cmd);
                      handleSendCommand(cmd);
                    }}
                    className="px-2.5 py-1 rounded-lg text-[10px] font-semibold bg-cream-100/70 dark:bg-charcoal-800/70 hover:bg-champagne-400/20 text-charcoal-800 dark:text-lavender-200 border border-white/5"
                  >
                    &ldquo;{cmd}&rdquo;
                  </button>
                ))}
              </div>

              {simError && (
                <p className="text-xs text-rose-500 font-semibold">{simError}</p>
              )}
            </div>
          </div>

          {/* Output Panel + Routed Mini Player + Matched Tracks */}
          <div className="lg:col-span-7 glass-panel rounded-3xl p-6 space-y-5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <h2 className="text-sm font-extrabold text-charcoal-900 dark:text-white">
                Protocol Response, Routed Playback &amp; Display Sync
              </h2>
              {result && (
                <button
                  type="button"
                  disabled={isSpeakingReply}
                  onClick={() => speakResponse(result.spokenReply)}
                  className="px-3 py-1.5 rounded-xl bg-champagne-400/15 hover:bg-champagne-400/25 text-champagne-700 dark:text-champagne-300 text-xs font-bold flex items-center gap-1.5"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  <span>{isSpeakingReply ? 'Speaking...' : 'Speak Reply'}</span>
                </button>
              )}
            </div>

            {/* Active Routed Speaker Playback Bar (MZ WS-857) */}
            {activeTrack && (
              <div className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs font-extrabold text-charcoal-900 dark:text-white truncate">
                    {activeTrack.title} &mdash; <span className="font-normal text-muted">{activeTrack.artist}</span>
                  </p>
                  <p className="text-[10px] text-emerald-700 dark:text-emerald-300">
                    Routed to: {selectedOutputLabel} • {formatTime(trackTimeSec)} / {formatTime(trackDurationSec || 30)}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => handlePlayRoutedTrack(activeTrack)}
                    className="p-2 rounded-xl bg-emerald-600 text-white"
                    title={isTrackPlaying ? 'Pause' : 'Play'}
                  >
                    {isTrackPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={handleStopRoutedTrack}
                    className="p-2 rounded-xl bg-cream-100 dark:bg-charcoal-800 text-charcoal-900 dark:text-white"
                    title="Stop Playback"
                  >
                    <Square className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            )}

            {!result ? (
              <div className="p-8 rounded-2xl bg-cream-100/40 dark:bg-charcoal-950/40 border border-white/5 text-center text-xs text-muted">
                Send a voice or text command on the left to test SonicPod routing and live Phone Display sync.
              </div>
            ) : (
              <div className="space-y-4">
                <div className="p-4 rounded-2xl bg-cream-100/60 dark:bg-charcoal-950/60 border border-plum-700/15 dark:border-white/10 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-bold text-charcoal-900 dark:text-white">
                      Action: <code className="text-champagne-500">{result.action}</code>
                    </span>
                    <span className="font-mono text-[10px] text-muted">req #{result.requestId}</span>
                  </div>
                  <p className="text-sm text-charcoal-800 dark:text-lavender-100">{result.spokenReply}</p>

                  {result.targetRoute && (
                    <Link
                      href={result.targetRoute}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-gradient-to-r from-plum-600 to-champagne-600 text-white text-xs font-bold mt-1"
                    >
                      <span>Open {result.targetRoute}</span>
                      <ArrowRight className="w-3.5 h-3.5" />
                    </Link>
                  )}
                </div>

                {result.validation?.unverifiedNotice && (
                  <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-800 dark:text-amber-200 flex items-start gap-2">
                    <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5 text-amber-500" />
                    <span>{result.validation.unverifiedNotice}</span>
                  </div>
                )}

                {result.safety?.prioritizeCrisisHelp && (
                  <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 space-y-2 text-xs">
                    <div className="flex items-center gap-2 font-bold text-rose-500">
                      <ShieldAlert className="w-4 h-4" />
                      <span>Crisis Safety Priority Active</span>
                    </div>
                    <p>{result.safety.acknowledgedMessage}</p>
                    <p className="font-bold">India Tele-MANAS: 14416 (or 1800-891-4416) • Emergency: 112</p>
                  </div>
                )}

                {result.recommendations && result.recommendations.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="text-xs font-bold text-muted uppercase tracking-wider">
                      Verified Catalogue Matches (Play to Routed Speaker &amp; Phone Screen)
                    </h3>
                    {result.recommendations.map((rec) => {
                      const isCurrentRec = activeTrack?.id === rec.id && isTrackPlaying;
                      return (
                        <div
                          key={rec.id}
                          className="p-3 rounded-2xl bg-white/70 dark:bg-charcoal-950/60 border border-white/10 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0">
                            <p className="text-xs font-bold text-charcoal-900 dark:text-white truncate">
                              {rec.title} &mdash; <span className="font-normal text-muted">{rec.artist}</span>
                              {rec.languageTag ? (
                                <span className="ml-2 text-[10px] px-1.5 py-0.5 rounded bg-champagne-400/15 text-champagne-700 dark:text-champagne-300">
                                  {rec.languageTag}
                                </span>
                              ) : null}
                            </p>
                            <p className="text-[10px] text-muted truncate">{rec.explanation}</p>
                          </div>
                          <div className="flex items-center gap-2 shrink-0">
                            {rec.playbackAvailable && rec.previewUrl && (
                              <button
                                type="button"
                                onClick={() => handlePlayRoutedTrack(rec)}
                                className={`p-2 rounded-xl transition-colors ${
                                  isCurrentRec
                                    ? 'bg-emerald-600 text-white'
                                    : 'bg-champagne-500/20 text-champagne-600 dark:text-champagne-300'
                                }`}
                                title={isCurrentRec ? 'Pause' : `Play to ${selectedOutputLabel}`}
                              >
                                {isCurrentRec ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                              </button>
                            )}
                            <a
                              href={rec.authorizedUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="p-2 rounded-xl bg-cream-100 dark:bg-charcoal-800 text-muted hover:text-champagne-400"
                              title={rec.authorizedDestinationLabel}
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                            </a>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Budget Hardware Roadmap & Estimated Cost Breakdown (INR) */}
        <div className="glass-panel rounded-3xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2 className="text-base font-extrabold text-charcoal-900 dark:text-white flex items-center gap-2">
                <Wrench className="w-4 h-4 text-champagne-500" />
                Proposed Hardware Proof-of-Concept (ESP32-S3) &amp; Approximate Cost in INR
              </h2>
              <p className="text-xs text-muted mt-0.5">
                Estimated total prototype cost: <strong>₹1,580 – ₹2,640</strong> (student budget friendly, no purchases required to test Stage 1–2 software).
              </p>
            </div>
            <span className="inline-flex items-center gap-1 text-xs font-bold px-3 py-1 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-300">
              <IndianRupee className="w-3.5 h-3.5" />
              Stage 1 Ready • Buy Hardware Later
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {HARDWARE_BOM_INR.map((part) => (
              <div
                key={part.item}
                className="p-4 rounded-2xl bg-cream-100/50 dark:bg-charcoal-950/50 border border-plum-700/15 dark:border-white/5 space-y-1.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <h3 className="text-xs font-extrabold text-charcoal-900 dark:text-white">{part.item}</h3>
                  <span className="text-[11px] font-mono font-bold text-champagne-600 dark:text-champagne-300 shrink-0">
                    {part.estimateInr}
                  </span>
                </div>
                <p className="text-[11px] text-muted leading-relaxed">{part.purpose}</p>
              </div>
            ))}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 pt-2 border-t border-plum-700/15 dark:border-white/10 text-xs">
            {[
              'Stage 1 (Done): Web Simulator + Bluetooth Mic / Output Sink + Phone Display inside SonicForge AI',
              'Stage 2 (Done): Authenticated JSON command protocol (Bearer SONICPOD_DEVICE_TOKEN)',
              'Stage 3 (Next): Wire ESP32-S3 + tactile button + status LED on breadboard',
              'Stage 4: Test INMP441 I2S microphone & MAX98357A speaker separately',
              'Stage 5: Connect ESP32-S3 over Wi-Fi to local laptop/hosted SonicForge endpoint',
              'Stage 6: 3D-printed or cardboard enclosure & field latency testing',
            ].map((stage, i) => (
              <div key={i} className="flex items-start gap-2 text-muted">
                <CheckCircle2
                  className={`w-4 h-4 shrink-0 mt-0.5 ${i < 2 ? 'text-emerald-500' : 'text-slate-400'}`}
                />
                <span>{stage}</span>
              </div>
            ))}
          </div>
        </div>
      </div>
    </AppShell>
  );
}
