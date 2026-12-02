'use client';

import React, { useState, useRef, useEffect } from 'react';
import Link from 'next/link';
import {
  Cpu,
  Mic,
  MicOff,
  Radio,
  Play,
  ArrowRight,
  ShieldAlert,
  CheckCircle2,
  Loader2,
  Volume2,
  IndianRupee,
  Wrench,
  ExternalLink,
  AlertTriangle,
} from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { useToast } from '@/context/ToastContext';
import { useAudioPlayer } from '@/context/AudioPlayerContext';
import type { SonicPodResponsePayload } from '@/app/api/sonicpod/command/route';

const SAMPLE_VOICE_COMMANDS = [
  'Recommend peaceful music.',
  'Play my selected track.',
  'Help me practise an alankar.',
  'Open the AI Music Studio.',
  'Create a relaxing instrumental.',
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
  const { play, resume, current } = useAudioPlayer();

  const [commandInput, setCommandInput] = useState('Recommend peaceful music.');
  const [userConsentChecked, setUserConsentChecked] = useState(true);
  const [podState, setPodState] = useState<'idle' | 'listening' | 'processing' | 'responding'>('idle');
  const [isMicSupported, setIsMicSupported] = useState(false);
  const [result, setResult] = useState<SonicPodResponsePayload | null>(null);
  const [simError, setSimError] = useState<string | null>(null);
  const [isSpeakingReply, setIsSpeakingReply] = useState(false);

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const recognitionRef = useRef<any>(null);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const SpeechRec = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
    if (SpeechRec) {
      setIsMicSupported(true);
      const rec = new SpeechRec();
      rec.continuous = false;
      rec.interimResults = false;
      rec.lang = 'en-IN';
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      rec.onresult = (event: any) => {
        const transcript = event.results?.[0]?.[0]?.transcript || '';
        setPodState('idle');
        if (transcript) {
          setCommandInput(transcript);
          handleSendCommand(transcript);
        }
      };
      rec.onerror = () => {
        setPodState('idle');
        warning('Mic Notice', 'Could not capture voice. Type a simulated command below.');
      };
      rec.onend = () => {
        setPodState((prev) => (prev === 'listening' ? 'idle' : prev));
      };
      recognitionRef.current = rec;
    }
    return () => {
      try {
        recognitionRef.current?.stop();
      } catch {
        // ignore
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleTogglePushToTalk = () => {
    if (!userConsentChecked) {
      warning('Consent Required', 'Enable the explicit voice consent switch before activating the simulated mic.');
      return;
    }
    if (!isMicSupported || !recognitionRef.current) {
      info('Text Simulation Mode', 'Browser voice capture is unavailable here — click "Send Simulated Command" instead.');
      return;
    }
    if (podState === 'listening') {
      recognitionRef.current.stop();
      setPodState('idle');
      return;
    }
    setSimError(null);
    setPodState('listening');
    recognitionRef.current.start();
  };

  const speakResponse = async (text: string) => {
    setIsSpeakingReply(true);
    try {
      const res = await fetch('/api/voice/speak', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text: text.slice(0, 220), speaker: 'astra', lang: 'en' }),
      });
      if (res.ok) {
        const data = await res.json();
        if (data.audioUrl) {
          const audio = new Audio(data.audioUrl);
          audio.onended = () => setIsSpeakingReply(false);
          audio.onerror = () => setIsSpeakingReply(false);
          await audio.play();
          return;
        }
      }
    } catch {
      // Fallback to browser SpeechSynthesis below
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      const u = new SpeechSynthesisUtterance(text);
      u.onend = () => setIsSpeakingReply(false);
      window.speechSynthesis.speak(u);
    } else {
      setIsSpeakingReply(false);
    }
  };

  const handleSendCommand = async (overrideCommand?: string) => {
    const activeCommand = (overrideCommand !== undefined ? overrideCommand : commandInput).trim();
    if (!userConsentChecked) {
      setSimError('Please check the explicit voice consent box before simulating a SonicPod request.');
      return;
    }
    if (!activeCommand) {
      setSimError('Enter or select a command first.');
      return;
    }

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

      if (payload.action === 'play_selected') {
        if (current) {
          resume();
          success('Playback Resumed', 'Resumed your selected track in the global player.');
        } else {
          warning('No Track Selected', 'Select a preview track from recommendations or Studio first.');
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Simulator command failed';
      setSimError(msg);
      setPodState('idle');
      error('Simulator Error', msg);
    }
  };

  return (
    <AppShell>
      <div className="space-y-6 max-w-6xl mx-auto">
        {/* Header Hero — Explicitly marks proposed status */}
        <div className="relative rounded-3xl glass-panel-elevated p-6 sm:p-8 overflow-hidden">
          <div className="relative z-10 max-w-3xl space-y-3">
            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-amber-500/15 border border-amber-500/30 text-amber-700 dark:text-amber-300 text-xs font-bold">
              <Cpu className="w-3.5 h-3.5" />
              Stage 1–2 Software Simulator • Hardware Not Built Yet
            </span>
            <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-charcoal-900 dark:text-white">
              SonicPod AI — Proposed Physical Companion
            </h1>
            <p className="text-sm text-muted leading-relaxed">
              Test SonicPod AI’s push-to-talk command protocol right inside your browser before purchasing an ESP32-S3 board. Physical hardware acts as a thin audio I/O bridge to SonicForge AI — never storing secret keys or running large neural models locally on the microcontroller.
            </p>
          </div>
        </div>

        {/* Status Bar: Explicitly Not Connected */}
        <div className="p-4 rounded-2xl glass-panel border border-amber-500/30 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 font-bold text-amber-700 dark:text-amber-300">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>Physical Hardware Status: Not Connected (Running Stage 1 Web Simulator)</span>
          </div>
          <span className="font-mono text-[11px] text-muted">
            Protocol v1.0-draft • Endpoint: POST /api/sonicpod/command
          </span>
        </div>

        {/* Stage 1 Interactive Web Simulator */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
          <div className="lg:col-span-5 glass-panel rounded-3xl p-6 space-y-5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-extrabold text-charcoal-900 dark:text-white flex items-center gap-2">
                <Radio className="w-4 h-4 text-champagne-500" />
                Virtual SonicPod Device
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
            <div className="p-4 rounded-2xl bg-charcoal-950 border border-white/15 font-mono text-xs text-cyan-300 space-y-1.5 min-h-[108px]">
              <div className="flex justify-between text-[10px] text-slate-400">
                <span>SONICPOD SIMULATOR</span>
                <span>WI-FI: WEB</span>
              </div>
              <p className="text-white font-bold">
                {podState === 'listening'
                  ? '● RECORDING ACTIVE (Tap Stop to end)'
                  : podState === 'processing'
                  ? '↻ Routing command to SonicForge...'
                  : result
                  ? `ACTION: ${result.action}`
                  : 'READY • Press Push-to-Talk'}
              </p>
              <p className="text-[11px] text-cyan-200/80 line-clamp-2">
                {result ? result.spokenReply : 'Waiting for your voice or text command.'}
              </p>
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
              {isMicSupported && (
                <button
                  type="button"
                  onClick={handleTogglePushToTalk}
                  className={`w-full py-3.5 rounded-2xl font-extrabold text-xs flex items-center justify-center gap-2 transition-all ${
                    podState === 'listening'
                      ? 'bg-rose-600 text-white animate-pulse'
                      : 'bg-gradient-to-r from-plum-600 to-champagne-600 text-white shadow-lg'
                  }`}
                >
                  {podState === 'listening' ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
                  <span>
                    {podState === 'listening' ? 'Stop Simulated Recording' : 'Push-to-Talk (Browser Mic)'}
                  </span>
                </button>
              )}

              <div className="flex gap-2">
                <input
                  type="text"
                  value={commandInput}
                  onChange={(e) => setCommandInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') handleSendCommand();
                  }}
                  placeholder="Type a simulated voice command..."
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

          {/* Simulator Output Panel */}
          <div className="lg:col-span-7 glass-panel rounded-3xl p-6 space-y-5">
            <div className="flex items-center justify-between">
              <h2 className="text-sm font-extrabold text-charcoal-900 dark:text-white">
                Protocol Response &amp; Action Output
              </h2>
              {result && (
                <button
                  type="button"
                  disabled={isSpeakingReply}
                  onClick={() => speakResponse(result.spokenReply)}
                  className="px-3 py-1.5 rounded-xl bg-champagne-400/15 hover:bg-champagne-400/25 text-champagne-700 dark:text-champagne-300 text-xs font-bold flex items-center gap-1.5"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  <span>{isSpeakingReply ? 'Speaking...' : 'Play Spoken Reply'}</span>
                </button>
              )}
            </div>

            {!result ? (
              <div className="p-8 rounded-2xl bg-cream-100/40 dark:bg-charcoal-950/40 border border-white/5 text-center text-xs text-muted">
                Send a simulated command on the left to inspect the structured SonicPod JSON action and audio output.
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
                      Returned Real Catalogue Matches
                    </h3>
                    {result.recommendations.map((rec) => (
                      <div
                        key={rec.id}
                        className="p-3 rounded-2xl bg-white/70 dark:bg-charcoal-950/60 border border-white/10 flex items-center justify-between gap-3"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-bold text-charcoal-900 dark:text-white truncate">
                            {rec.title} — <span className="font-normal text-muted">{rec.artist}</span>
                          </p>
                          <p className="text-[10px] text-muted truncate">{rec.explanation}</p>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          {rec.playbackAvailable && rec.previewUrl && (
                            <button
                              type="button"
                              onClick={() =>
                                play({
                                  type: 'raw',
                                  title: rec.title,
                                  subtitle: `${rec.artist} • SonicPod Preview`,
                                  audioUrl: rec.previewUrl!,
                                })
                              }
                              className="p-2 rounded-xl bg-champagne-500/20 text-champagne-600 dark:text-champagne-300"
                              title="Play 30s Preview"
                            >
                              <Play className="w-3.5 h-3.5" />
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
                    ))}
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
              'Stage 1 (Done): Web Simulator inside SonicForge AI',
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
