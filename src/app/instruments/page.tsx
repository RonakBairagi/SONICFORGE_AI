'use client';

import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Camera,
  CameraOff,
  ExternalLink,
  Gamepad2,
  Hand,
  Loader2,
  Piano,
  ShieldCheck,
  Volume2,
  AlertCircle,
} from 'lucide-react';
import * as Tone from 'tone';
import { AppShell } from '@/components/layout/AppShell';
import { useToast } from '@/context/ToastContext';

interface ChordPadItem {
  label: string;
  keyHint: string;
  notes: string[];
}

function buildScaleChords(octave: number): ChordPadItem[] {
  return [
    { label: 'C Maj', keyHint: 'A', notes: [`C${octave}`, `E${octave}`, `G${octave}`] },
    { label: 'D Min', keyHint: 'S', notes: [`D${octave}`, `F${octave}`, `A${octave}`] },
    { label: 'E Min', keyHint: 'D', notes: [`E${octave}`, `G${octave}`, `B${octave}`] },
    { label: 'F Maj', keyHint: 'F', notes: [`F${octave}`, `A${octave}`, `C${octave + 1}`] },
    { label: 'G Maj', keyHint: 'G', notes: [`G${octave}`, `B${octave}`, `D${octave + 1}`] },
    { label: 'A Min', keyHint: 'H', notes: [`A${octave}`, `C${octave + 1}`, `E${octave + 1}`] },
    { label: 'G7', keyHint: 'J', notes: [`G${octave}`, `B${octave}`, `D${octave + 1}`, `F${octave + 1}`] },
  ];
}

export default function VirtualInstrumentsPage() {
  const { warning, error, info } = useToast();

  // Synth Parameters
  const [octave, setOctave] = useState(4);
  const [waveform, setWaveform] = useState<'triangle' | 'sine' | 'sawtooth'>('triangle');
  const [synthVolumeDb, setSynthVolumeDb] = useState(-10);
  const [activePadIndex, setActivePadIndex] = useState<number | null>(null);
  const [showGestureSynthEmbed, setShowGestureSynthEmbed] = useState(false);
  const [embedLoaded, setEmbedLoaded] = useState(false);

  // Optional Webcam Hand-Tracking State (NEVER requested on page load)
  const [cameraState, setCameraState] = useState<
    'idle' | 'loading_model' | 'active' | 'permission_denied' | 'error'
  >('idle');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [handDetected, setHandDetected] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const polySynthRef = useRef<Tone.PolySynth | null>(null);
  const filterRef = useRef<Tone.Filter | null>(null);
  const lastGesturePadRef = useRef<number>(-1);
  const cameraActiveRef = useRef<boolean>(false);

  const pads = buildScaleChords(octave);

  const ensureSynth = useCallback(async () => {
    await Tone.start();
    if (!filterRef.current) {
      filterRef.current = new Tone.Filter(2200, 'lowpass').toDestination();
    }
    if (!polySynthRef.current) {
      polySynthRef.current = new Tone.PolySynth(Tone.Synth, {
        oscillator: { type: waveform },
        envelope: { attack: 0.04, decay: 0.35, sustain: 0.55, release: 0.8 },
      }).connect(filterRef.current);
    }
    polySynthRef.current.set({ oscillator: { type: waveform } });
    polySynthRef.current.volume.value = synthVolumeDb;
    return { synth: polySynthRef.current, filter: filterRef.current };
  }, [waveform, synthVolumeDb]);

  const triggerChordIndex = useCallback(
    async (index: number, brightnessNorm = 0.6) => {
      if (index < 0 || index >= pads.length) return;
      const { synth, filter } = await ensureSynth();
      filter.frequency.rampTo(500 + brightnessNorm * 3800, 0.08);
      synth.triggerAttackRelease(pads[index].notes, '4n');
      setActivePadIndex(index);
      setTimeout(() => {
        setActivePadIndex((curr) => (curr === index ? null : curr));
      }, 280);
    },
    [ensureSynth, pads]
  );

  // Clean keyboard shortcuts (A S D F G H J) for zero-camera Accessibility Mode
  useEffect(() => {
    const keyMap: Record<string, number> = {
      KeyA: 0,
      KeyS: 1,
      KeyD: 2,
      KeyF: 3,
      KeyG: 4,
      KeyH: 5,
      KeyJ: 6,
    };
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.repeat) return;
      const tag = (ev.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (ev.code in keyMap) {
        triggerChordIndex(keyMap[ev.code], 0.7);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [triggerChordIndex]);

  const stopCameraTracking = useCallback(() => {
    cameraActiveRef.current = false;
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        try {
          track.stop();
        } catch {
          // ignore
        }
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    lastGesturePadRef.current = -1;
    setHandDetected(false);
    setCameraState('idle');
  }, []);

  useEffect(() => {
    return () => {
      stopCameraTracking();
      try {
        polySynthRef.current?.dispose();
        filterRef.current?.dispose();
      } catch {
        // ignore
      }
    };
  }, [stopCameraTracking]);

  const startCameraTracking = async () => {
    if (cameraActiveRef.current) {
      stopCameraTracking();
      return;
    }

    if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
      setCameraState('error');
      setCameraError('Webcam capture requires a modern browser on HTTPS or localhost.');
      return;
    }

    setCameraError(null);
    setCameraState('loading_model');

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'user', width: { ideal: 640 }, height: { ideal: 480 } },
        audio: false,
      });
    } catch (err) {
      const name = err instanceof Error ? err.name : '';
      if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
        setCameraState('permission_denied');
        setCameraError(
          'Camera permission was denied. Allow camera access in browser site settings to track gestures, or use the Touch/Keyboard Synth Pads below.'
        );
      } else {
        setCameraState('error');
        setCameraError('No webcam detected or camera is in use by another app.');
      }
      return;
    }

    streamRef.current = stream;
    if (videoRef.current) {
      videoRef.current.srcObject = stream;
      await videoRef.current.play().catch(() => {});
    }

    try {
      const vision = await import('@mediapipe/tasks-vision');
      const fileset = await vision.FilesetResolver.forVisionTasks(
        'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22/wasm'
      );
      const handLandmarker = await vision.HandLandmarker.createFromOptions(fileset, {
        baseOptions: {
          modelAssetPath:
            'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task',
        },
        runningMode: 'VIDEO',
        numHands: 1,
      });

      cameraActiveRef.current = true;
      setCameraState('active');
      info('Hand Tracking Active', 'Move your hand left/right to switch chords cleanly.');

      let lastTs = -1;
      const detectLoop = () => {
        if (!cameraActiveRef.current || !videoRef.current) return;
        const video = videoRef.current;
        if (video.readyState >= 2 && video.currentTime !== lastTs) {
          lastTs = video.currentTime;
          const result = handLandmarker.detectForVideo(video, performance.now());
          const landmarks = result.landmarks?.[0];
          if (landmarks && landmarks.length >= 9) {
            setHandDetected(true);
            // Index fingertip x controls chord zone (mirrored horizontally for natural feedback)
            const x = 1 - Math.max(0, Math.min(1, landmarks[8].x));
            const y = Math.max(0, Math.min(1, 1 - landmarks[8].y));
            const padIdx = Math.min(pads.length - 1, Math.floor(x * pads.length));

            if (padIdx !== lastGesturePadRef.current) {
              lastGesturePadRef.current = padIdx;
              triggerChordIndex(padIdx, y);
            }
          } else {
            setHandDetected(false);
            lastGesturePadRef.current = -1;
          }
        }
        rafRef.current = requestAnimationFrame(detectLoop);
      };

      rafRef.current = requestAnimationFrame(detectLoop);
    } catch (modelErr) {
      stopCameraTracking();
      const msg =
        modelErr instanceof Error
          ? modelErr.message
          : 'Could not load MediaPipe HandLandmarker model (check network connection).';
      setCameraState('error');
      setCameraError(`${msg} Use Touch / Keyboard Synth Pads below in the meantime.`);
      warning('Hand Tracking Unavailable', 'Touch & Keyboard Gesture Synth remains ready.');
    }
  };

  return (
    <AppShell>
      <div className="max-w-6xl mx-auto space-y-6">
        {/* Hero */}
        <div className="relative rounded-3xl glass-panel-elevated p-6 sm:p-8 overflow-hidden">
          <div className="relative z-10 max-w-3xl space-y-2.5">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-champagne-400/15 border border-champagne-400/30 text-champagne-700 dark:text-champagne-300 text-xs font-bold">
              <Gamepad2 className="w-3.5 h-3.5" />
              External Provider Cards + Original Web Audio Synth
            </span>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-charcoal-900 dark:text-white">
              Virtual Piano &amp; Gesture Synth
            </h1>
            <p className="text-sm text-muted leading-relaxed">
              Launch third-party instruments cleanly in compliance with their terms of service, or play SonicForge AI’s original Web Audio Touch &amp; Webcam Hand-Gesture Synthesizer right in your browser.
            </p>
          </div>
        </div>

        {/* External Provider Launch Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* OnlinePianist Card — Explicitly external, respects ToS */}
          <div className="glass-panel rounded-3xl p-6 space-y-4 flex flex-col justify-between border border-plum-700/20 dark:border-white/10">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-champagne-600 dark:text-champagne-300">
                  <Piano className="w-4 h-4" />
                  External Provider • Not Owned by SonicForge AI
                </span>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-cream-100 dark:bg-charcoal-800 text-muted">
                  onlinepianist.com
                </span>
              </div>
              <h2 className="text-lg font-extrabold text-charcoal-900 dark:text-white">
                OnlinePianist Virtual Piano
              </h2>
              <p className="text-xs text-muted leading-relaxed">
                OnlinePianist’s Terms of Service explicitly restrict framing or embedding their interactive virtual piano inside external iframes without prior written permission. Open their official player directly in a new desktop or mobile tab:
              </p>
            </div>

            <a
              href="https://www.onlinepianist.com/virtual-piano"
              target="_blank"
              rel="noopener noreferrer"
              className="w-full py-3 px-4 rounded-2xl bg-gradient-to-r from-plum-600 to-champagne-600 hover:from-plum-500 hover:to-champagne-500 text-white text-xs font-extrabold flex items-center justify-center gap-2 shadow-lg"
            >
              <span>Open Official OnlinePianist Virtual Piano</span>
              <ExternalLink className="w-4 h-4" />
            </a>
          </div>

          {/* Official Gesture Synth (gesturesynth.com) Card */}
          <div className="glass-panel rounded-3xl p-6 space-y-4 flex flex-col justify-between border border-plum-700/20 dark:border-white/10">
            <div className="space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-extrabold text-sky-600 dark:text-sky-300">
                  <Hand className="w-4 h-4" />
                  External Web Instrument • Attribution &amp; Link Preserved
                </span>
                <span className="text-[10px] font-mono px-2 py-0.5 rounded-full bg-cream-100 dark:bg-charcoal-800 text-muted">
                  gesturesynth.com
                </span>
              </div>
              <h2 className="text-lg font-extrabold text-charcoal-900 dark:text-white">
                Gesture Synth (gesturesynth.com)
              </h2>
              <p className="text-xs text-muted leading-relaxed">
                External webcam hand-tracked chord synthesizer &amp; theremin (hosted at{' '}
                <code className="text-[10px]">https://gesturesynth.com/</code>, repository{' '}
                <code className="text-[10px]">github.com/Ekmand/gesture-synth</code>). Because it carries no standalone permissive license for copying code, SonicForge links and optionally embeds it directly from its origin—alongside SonicForge’s original synth below.
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              <a
                href="https://gesturesynth.com/"
                target="_blank"
                rel="noopener noreferrer"
                className="flex-1 min-w-[170px] py-3 px-4 rounded-2xl bg-gradient-to-r from-sky-600 to-indigo-600 hover:from-sky-500 hover:to-indigo-500 text-white text-xs font-extrabold flex items-center justify-center gap-2 shadow-md"
              >
                <span>Open gesturesynth.com</span>
                <ExternalLink className="w-4 h-4" />
              </a>

              <button
                type="button"
                onClick={() => {
                  setEmbedLoaded(false);
                  setShowGestureSynthEmbed((v) => !v);
                }}
                className="px-4 py-3 rounded-2xl bg-cream-100 dark:bg-charcoal-800 hover:bg-champagne-400/20 text-charcoal-900 dark:text-white border border-plum-700/20 dark:border-white/10 text-xs font-extrabold"
              >
                {showGestureSynthEmbed ? 'Hide Embed' : 'Preview Embedded'}
              </button>
            </div>
          </div>
        </div>

        {showGestureSynthEmbed && (
          <div className="glass-panel rounded-3xl overflow-hidden border border-sky-500/30 space-y-0">
            <div className="px-5 py-3 bg-charcoal-900 text-white flex flex-wrap items-center justify-between gap-2 text-xs border-b border-white/10">
              <span>
                Embedded third-party origin: <strong>https://gesturesynth.com/</strong> — if your browser restricts webcam access inside cross-origin frames, use{' '}
                <a
                  href="https://gesturesynth.com/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="underline text-sky-300"
                >
                  Open in New Tab
                </a>
                .
              </span>
              <button
                type="button"
                onClick={() => setShowGestureSynthEmbed(false)}
                className="px-3 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-bold"
              >
                Close Preview
              </button>
            </div>
            <div className="relative w-full h-[540px] bg-charcoal-950">
              {!embedLoaded && (
                <div className="absolute inset-0 flex items-center justify-center text-xs text-lavender-200 gap-2 pointer-events-none">
                  <Loader2 className="w-4 h-4 animate-spin text-sky-400" />
                  <span>Loading https://gesturesynth.com/...</span>
                </div>
              )}
              <iframe
                src="https://gesturesynth.com/"
                title="Gesture Synth (External Instrument)"
                className="w-full h-full border-0"
                allow="camera; autoplay"
                onLoad={() => setEmbedLoaded(true)}
              />
            </div>
          </div>
        )}

        {/* Original SonicForge AI Gesture & Touch Web Audio Synth */}
        <div className="glass-panel rounded-3xl p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-extrabold text-charcoal-900 dark:text-white flex items-center gap-2">
                <Volume2 className="w-4 h-4 text-champagne-500" />
                SonicForge Hand-Gesture &amp; Touch Chord Synth
              </h2>
              <p className="text-xs text-muted mt-0.5">
                Play instantly using Touch, Mouse, or Keys <code>A S D F G H J</code>—or opt into local browser webcam hand tracking.
              </p>
            </div>

            <div className="flex items-center gap-2 text-[11px] text-emerald-600 dark:text-emerald-300 font-semibold">
              <ShieldCheck className="w-4 h-4" />
              <span>Camera frames stay local in your browser</span>
            </div>
          </div>

          {/* Tone & Synth Controls */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 p-4 rounded-2xl bg-cream-100/50 dark:bg-charcoal-950/50 border border-plum-700/15 dark:border-white/5 text-xs">
            <div>
              <label className="font-bold text-muted block mb-1">Octave ({octave})</label>
              <div className="flex gap-1.5">
                {[3, 4, 5].map((oct) => (
                  <button
                    key={oct}
                    type="button"
                    onClick={() => setOctave(oct)}
                    className={`flex-1 py-1.5 rounded-lg font-bold ${
                      octave === oct
                        ? 'bg-champagne-500 text-charcoal-950'
                        : 'bg-white/70 dark:bg-charcoal-800 text-muted'
                    }`}
                  >
                    Oct {oct}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <label className="font-bold text-muted block mb-1">Oscillator Tone</label>
              <select
                aria-label="Oscillator waveform"
                value={waveform}
                onChange={(e) => setWaveform(e.target.value as 'triangle' | 'sine' | 'sawtooth')}
                className="w-full p-2 rounded-xl bg-white/80 dark:bg-charcoal-900 border border-white/10 text-xs"
              >
                <option value="triangle">Warm Triangle</option>
                <option value="sine">Smooth Pure Sine</option>
                <option value="sawtooth">Rich Synth Saw</option>
              </select>
            </div>

            <div>
              <label className="font-bold text-muted block mb-1">
                Output Level ({synthVolumeDb} dB)
              </label>
              <input
                type="range"
                min={-28}
                max={-2}
                step={1}
                value={synthVolumeDb}
                onChange={(e) => setSynthVolumeDb(Number(e.target.value))}
                className="w-full accent-champagne-500 mt-1.5"
              />
            </div>
          </div>

          {/* Interactive Chord & Gesture Pad Grid (Touch / Mouse / Keyboard / Webcam Highlight) */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
            {pads.map((pad, idx) => {
              const isActive = activePadIndex === idx;
              return (
                <button
                  key={pad.label}
                  type="button"
                  onMouseDown={() => triggerChordIndex(idx, 0.75)}
                  onTouchStart={(e) => {
                    e.preventDefault();
                    triggerChordIndex(idx, 0.75);
                  }}
                  className={`p-4 rounded-2xl border text-center transition-all select-none ${
                    isActive
                      ? 'bg-gradient-to-br from-champagne-500 to-plum-600 text-white border-champagne-300 scale-95 shadow-lg'
                      : 'bg-white/75 dark:bg-charcoal-950/60 border-plum-700/15 dark:border-white/10 hover:border-champagne-400/50'
                  }`}
                >
                  <div className="text-[10px] font-mono opacity-75">Key [{pad.keyHint}]</div>
                  <div className="text-base font-black my-1">{pad.label}</div>
                  <div className="text-[10px] opacity-80">{pad.notes.join(' ')}</div>
                </button>
              );
            })}
          </div>

          {/* Optional Opt-In Camera Hand Tracking Control */}
          <div className="p-4 rounded-2xl bg-cream-100/60 dark:bg-charcoal-950/50 border border-plum-700/15 dark:border-white/10 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-xs font-extrabold text-charcoal-900 dark:text-white">
                  Optional Camera Hand Tracking (MediaPipe HandLandmarker — Apache 2.0)
                </h3>
                <p className="text-[11px] text-muted">
                  Camera permission is only requested when you click Start. No video is recorded or uploaded.
                </p>
              </div>

              <button
                type="button"
                disabled={cameraState === 'loading_model'}
                onClick={startCameraTracking}
                className={`px-4 py-2.5 rounded-xl text-xs font-extrabold inline-flex items-center gap-2 ${
                  cameraState === 'active'
                    ? 'bg-rose-600 text-white'
                    : 'bg-champagne-500 hover:bg-champagne-400 text-charcoal-950'
                }`}
              >
                {cameraState === 'loading_model' ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Loading Hand Model...</span>
                  </>
                ) : cameraState === 'active' ? (
                  <>
                    <CameraOff className="w-4 h-4" />
                    <span>Stop Camera</span>
                  </>
                ) : (
                  <>
                    <Camera className="w-4 h-4" />
                    <span>Start Camera Hand Tracking</span>
                  </>
                )}
              </button>
            </div>

            {cameraError && (
              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-800 dark:text-amber-200 flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0" />
                <span>{cameraError}</span>
              </div>
            )}

            <div className={cameraState === 'active' ? 'block space-y-2' : 'hidden'}>
              <div className="relative rounded-2xl overflow-hidden bg-black max-w-md border border-white/15">
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  className="w-full h-56 object-cover -scale-x-100"
                />
                <span
                  className={`absolute top-2.5 left-2.5 text-[10px] font-bold px-2.5 py-1 rounded-full ${
                    handDetected
                      ? 'bg-emerald-500/90 text-white'
                      : 'bg-black/70 text-slate-200'
                  }`}
                >
                  {handDetected ? '● Hand Detected' : 'Show hand in frame'}
                </span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
