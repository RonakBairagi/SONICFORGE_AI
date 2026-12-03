'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  isDuplicateTranscript,
  normalizeVoiceTranscript,
} from '@/lib/companion/speech-adapter';

export type VoicePipelineState =
  | 'idle'
  | 'requesting_permission'
  | 'listening'
  | 'transcribing'
  | 'ready_to_review'
  | 'permission_denied'
  | 'timeout'
  | 'error';

export type VoiceEngineMode = 'browser' | 'server';

export interface ServerSttStatus {
  configured: boolean;
  activeProvider: string | null;
}

export interface UseVoicePipelineOptions {
  initialLanguage?: string;
  selectedDeviceId?: string;
  silenceTimeoutMs?: number;
  autoSubmit?: boolean;
  onFinalTranscript?: (transcript: string, meta: { engine: VoiceEngineMode; language: string }) => void;
}

interface SpeechRecognitionAlternativeLike {
  transcript?: string;
}

interface SpeechRecognitionResultLike {
  isFinal?: boolean;
  0?: SpeechRecognitionAlternativeLike;
}

interface SpeechRecognitionEventLike {
  resultIndex: number;
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionErrorEventLike {
  error?: string;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: SpeechRecognitionErrorEventLike) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
}

function getSpeechRecognitionCtor(): (new () => SpeechRecognitionLike) | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as Record<string, unknown>;
  const ctor = win.SpeechRecognition || win.webkitSpeechRecognition;
  return typeof ctor === 'function' ? (ctor as new () => SpeechRecognitionLike) : null;
}

export function useVoicePipeline(options: UseVoicePipelineOptions = {}) {
  const {
    initialLanguage = 'en-IN',
    selectedDeviceId,
    silenceTimeoutMs = 12_000,
    autoSubmit = false,
    onFinalTranscript,
  } = options;

  const [browserSupported, setBrowserSupported] = useState(false);
  const [recorderSupported, setRecorderSupported] = useState(false);
  const [serverStt, setServerStt] = useState<ServerSttStatus>({
    configured: false,
    activeProvider: null,
  });
  const [engineMode, setEngineMode] = useState<VoiceEngineMode>('browser');
  const [speechLang, setSpeechLang] = useState(initialLanguage);
  const [state, setState] = useState<VoicePipelineState>('idle');
  const [interimTranscript, setInterimTranscript] = useState('');
  const [finalTranscript, setFinalTranscript] = useState('');
  const [rawTranscript, setRawTranscript] = useState('');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [permissionState, setPermissionState] = useState<'unknown' | 'granted' | 'denied'>('unknown');

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const silenceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSubmittedRef = useRef<{ text: string; ts: number }>({ text: '', ts: 0 });
  const mountedRef = useRef(true);
  const onFinalRef = useRef(onFinalTranscript);
  onFinalRef.current = onFinalTranscript;

  const clearSilenceTimer = useCallback(() => {
    if (silenceTimerRef.current) {
      clearTimeout(silenceTimerRef.current);
      silenceTimerRef.current = null;
    }
  }, []);

  const stopMediaTracks = useCallback(() => {
    if (mediaStreamRef.current) {
      for (const track of mediaStreamRef.current.getTracks()) {
        try {
          track.stop();
        } catch {
          // ignore
        }
      }
      mediaStreamRef.current = null;
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    setBrowserSupported(getSpeechRecognitionCtor() !== null);
    setRecorderSupported(
      typeof window !== 'undefined' &&
        typeof navigator !== 'undefined' &&
        Boolean(navigator.mediaDevices?.getUserMedia) &&
        typeof MediaRecorder !== 'undefined'
    );

    fetch('/api/companion/transcribe')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!mountedRef.current || !data) return;
        setServerStt({
          configured: Boolean(data.configured),
          activeProvider: typeof data.activeProvider === 'string' ? data.activeProvider : null,
        });
      })
      .catch(() => {
        // optional endpoint check
      });

    return () => {
      mountedRef.current = false;
      clearSilenceTimer();
      try {
        recognitionRef.current?.abort?.();
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
      try {
        if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
          mediaRecorderRef.current.stop();
        }
      } catch {
        // ignore
      }
      stopMediaTracks();
    };
  }, [clearSilenceTimer, stopMediaTracks]);

  const emitFinal = useCallback(
    (rawText: string, mode: VoiceEngineMode) => {
      const normalized = normalizeVoiceTranscript(rawText);
      if (!normalized) {
        setState('timeout');
        setErrorMessage('No clear speech was detected. Please try speaking closer to the mic or type your request.');
        return;
      }

      const now = Date.now();
      const elapsed = now - lastSubmittedRef.current.ts;
      const isDup = isDuplicateTranscript(lastSubmittedRef.current.text, normalized, elapsed);

      setRawTranscript(rawText);
      setFinalTranscript(normalized);
      setInterimTranscript('');
      setState('ready_to_review');
      setErrorMessage(null);

      if (autoSubmit && !isDup && onFinalRef.current) {
        lastSubmittedRef.current = { text: normalized, ts: now };
        onFinalRef.current(normalized, { engine: mode, language: speechLang });
      } else if (!autoSubmit && onFinalRef.current && !isDup) {
        onFinalRef.current(normalized, { engine: mode, language: speechLang });
      }
    },
    [autoSubmit, speechLang]
  );

  const stopCapture = useCallback(() => {
    clearSilenceTimer();

    if (recognitionRef.current) {
      try {
        recognitionRef.current.stop();
      } catch {
        // ignore
      }
      recognitionRef.current = null;
    }

    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      try {
        mediaRecorderRef.current.stop();
      } catch {
        stopMediaTracks();
      }
    } else {
      stopMediaTracks();
      setState((prev) => (prev === 'listening' || prev === 'requesting_permission' ? 'idle' : prev));
    }
  }, [clearSilenceTimer, stopMediaTracks]);

  const startCapture = useCallback(
    async (overrideMode?: VoiceEngineMode) => {
      const mode = overrideMode || engineMode;
      setErrorMessage(null);
      setInterimTranscript('');

      if (state === 'listening' || state === 'requesting_permission') {
        stopCapture();
        return;
      }

      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setState('error');
        setErrorMessage('Microphone capture is not available in this browser context (HTTPS or localhost required).');
        return;
      }

      setState('requesting_permission');

      // Acquire microphone permission & bind to the selected Bluetooth/system mic first.
      let stream: MediaStream;
      try {
        const audioConstraints: MediaTrackConstraints = selectedDeviceId
          ? { deviceId: { exact: selectedDeviceId } }
          : { echoCancellation: true, noiseSuppression: true };
        stream = await navigator.mediaDevices.getUserMedia({ audio: audioConstraints });
        setPermissionState('granted');
      } catch (err) {
        const errName = err instanceof Error ? err.name : '';
        if (errName === 'NotAllowedError' || errName === 'PermissionDeniedError') {
          setPermissionState('denied');
          setState('permission_denied');
          setErrorMessage(
            'Microphone permission was denied. Allow microphone access in browser site settings, or type your request directly.'
          );
        } else if (errName === 'NotFoundError' || errName === 'OverconstrainedError') {
          setState('error');
          setErrorMessage(
            'Selected microphone is not currently available. Check Bluetooth connection or switch to Default Microphone.'
          );
        } else {
          setState('error');
          setErrorMessage(err instanceof Error ? err.message : 'Unable to access the microphone.');
        }
        return;
      }

      mediaStreamRef.current = stream;

      if (mode === 'server') {
        if (!serverStt.configured) {
          stopMediaTracks();
          setState('error');
          setErrorMessage(
            'Server Whisper STT is not configured yet (no GROQ_API_KEY / OPENAI_API_KEY / DEEPGRAM_API_KEY). Switch to Browser Voice or type your request.'
          );
          return;
        }
        if (typeof MediaRecorder === 'undefined') {
          stopMediaTracks();
          setState('error');
          setErrorMessage('MediaRecorder is not supported in this browser.');
          return;
        }

        chunksRef.current = [];
        const mimeType = MediaRecorder.isTypeSupported('audio/webm;codecs=opus')
          ? 'audio/webm;codecs=opus'
          : MediaRecorder.isTypeSupported('audio/webm')
            ? 'audio/webm'
            : '';
        const recorder = mimeType ? new MediaRecorder(stream, { mimeType }) : new MediaRecorder(stream);
        mediaRecorderRef.current = recorder;

        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) {
            chunksRef.current.push(ev.data);
          }
        };

        recorder.onstop = async () => {
          clearSilenceTimer();
          stopMediaTracks();
          const recordedBlob = new Blob(chunksRef.current, { type: mimeType || 'audio/webm' });
          chunksRef.current = [];
          mediaRecorderRef.current = null;

          if (!mountedRef.current) return;
          if (recordedBlob.size < 400) {
            setState('timeout');
            setErrorMessage('Recording was too short. Hold or speak for at least 1 second.');
            return;
          }

          setState('transcribing');
          try {
            const fd = new FormData();
            fd.append('audio', recordedBlob, 'sonicforge-voice.webm');
            fd.append('language', speechLang);

            const res = await fetch('/api/companion/transcribe', {
              method: 'POST',
              body: fd,
            });
            const data = (await res.json()) as {
              success?: boolean;
              transcript?: string;
              error?: string;
            };

            if (!mountedRef.current) return;
            if (!res.ok || !data.success || !data.transcript) {
              setState('error');
              setErrorMessage(data.error || 'Server transcription could not detect speech.');
              return;
            }
            emitFinal(data.transcript, 'server');
          } catch (uploadErr) {
            if (!mountedRef.current) return;
            setState('error');
            setErrorMessage(
              uploadErr instanceof Error ? uploadErr.message : 'Failed to upload voice recording.'
            );
          }
        };

        setState('listening');
        recorder.start(250);
        silenceTimerRef.current = setTimeout(() => {
          if (mediaRecorderRef.current && mediaRecorderRef.current.state === 'recording') {
            mediaRecorderRef.current.stop();
          }
        }, silenceTimeoutMs);
        return;
      }

      // Browser Web Speech API mode
      const SpeechCtor = getSpeechRecognitionCtor();
      if (!SpeechCtor) {
        stopMediaTracks();
        setState('error');
        setErrorMessage(
          'Browser SpeechRecognition is unavailable (try Chrome or Edge on desktop, or configure Server Whisper).'
        );
        return;
      }

      // Note: Web Speech API manages its own OS default/selected mic stream; release getUserMedia probe stream cleanly.
      stopMediaTracks();

      const rec = new SpeechCtor();
      rec.lang = speechLang === 'auto' ? 'en-IN' : speechLang;
      rec.interimResults = true;
      rec.continuous = false;
      rec.maxAlternatives = 1;
      recognitionRef.current = rec;

      let settledText = '';
      let hadError = false;

      rec.onstart = () => {
        if (!mountedRef.current) return;
        setState('listening');
        clearSilenceTimer();
        silenceTimerRef.current = setTimeout(() => {
          try {
            rec.stop();
          } catch {
            // ignore
          }
        }, silenceTimeoutMs);
      };

      rec.onresult = (event) => {
        if (!mountedRef.current) return;
        clearSilenceTimer();
        silenceTimerRef.current = setTimeout(() => {
          try {
            rec.stop();
          } catch {
            // ignore
          }
        }, silenceTimeoutMs);

        let interim = '';
        let finals = '';
        for (let i = 0; i < event.results.length; i++) {
          const item = event.results[i];
          const text = item?.[0]?.transcript || '';
          if (item?.isFinal) {
            finals += ` ${text}`;
          } else {
            interim += ` ${text}`;
          }
        }
        settledText = finals.trim();
        setInterimTranscript(interim.trim());
        if (settledText) {
          setRawTranscript(settledText);
        }
      };

      rec.onerror = (ev) => {
        hadError = true;
        clearSilenceTimer();
        if (!mountedRef.current) return;
        const code = ev.error || 'unknown';
        if (code === 'not-allowed' || code === 'service-not-allowed') {
          setPermissionState('denied');
          setState('permission_denied');
          setErrorMessage('Microphone or speech permission was blocked by the browser.');
        } else if (code === 'no-speech') {
          setState('timeout');
          setErrorMessage('No speech heard before timeout. Try again or adjust your microphone.');
        } else if (code === 'network') {
          setState('error');
          setErrorMessage(
            'Browser speech recognition service needs an active internet connection in Chrome/Edge. You can still type directly.'
          );
        } else if (code !== 'aborted') {
          setState('error');
          setErrorMessage(`Voice capture issue (${code}). Please retry or type directly.`);
        } else {
          setState('idle');
        }
      };

      rec.onend = () => {
        clearSilenceTimer();
        recognitionRef.current = null;
        if (!mountedRef.current || hadError) return;
        const combined = normalizeVoiceTranscript(settledText || interimTranscript);
        if (combined) {
          emitFinal(combined, 'browser');
        } else {
          setState('timeout');
          setErrorMessage('Voice capture ended without detecting words. Please try again.');
        }
      };

      try {
        rec.start();
      } catch (startErr) {
        setState('error');
        setErrorMessage(
          startErr instanceof Error ? startErr.message : 'Unable to start speech recognition.'
        );
      }
    },
    [
      clearSilenceTimer,
      emitFinal,
      engineMode,
      interimTranscript,
      selectedDeviceId,
      serverStt.configured,
      silenceTimeoutMs,
      speechLang,
      state,
      stopCapture,
      stopMediaTracks,
    ]
  );

  const resetVoiceError = useCallback(() => {
    setErrorMessage(null);
    if (state !== 'listening' && state !== 'transcribing') {
      setState('idle');
    }
  }, [state]);

  return {
    browserSupported,
    recorderSupported,
    serverStt,
    engineMode,
    setEngineMode,
    speechLang,
    setSpeechLang,
    state,
    isListening: state === 'listening',
    isTranscribing: state === 'transcribing',
    interimTranscript,
    finalTranscript,
    setFinalTranscript,
    rawTranscript,
    errorMessage,
    permissionState,
    startCapture,
    stopCapture,
    resetVoiceError,
  };
}
