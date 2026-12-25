'use client';

import React, { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  CheckCircle2,
  Cpu,
  FolderOpen,
  Globe,
  Loader2,
  Play,
  RefreshCw,
  Square,
  Terminal,
  WifiOff,
  X,
  AlertCircle,
} from 'lucide-react';
import type { DesktopInfo, DesktopStemManagerState } from '@/types/desktop';

export function DesktopBridgePanel() {
  const router = useRouter();
  const [isDesktop, setIsDesktop] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [isOffline, setIsOffline] = useState(false);
  const [info, setInfo] = useState<DesktopInfo | null>(null);
  const [stemState, setStemState] = useState<DesktopStemManagerState | null>(null);
  const [logs, setLogs] = useState<string[]>([]);
  const [showLogs, setShowLogs] = useState(false);

  const [cloudUrlInput, setCloudUrlInput] = useState('');
  const [cloudSaveMsg, setCloudSaveMsg] = useState<string | null>(null);
  const [busyAction, setBusyAction] = useState(false);

  useEffect(() => {
    const bridge = typeof window !== 'undefined' ? window.sonicforgeDesktop : undefined;
    if (!bridge?.isDesktop) return;

    setIsDesktop(true);
    setIsOffline(typeof navigator !== 'undefined' ? !navigator.onLine : false);

    const onOnline = () => setIsOffline(false);
    const onOffline = () => setIsOffline(true);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);

    window.__openSonicForgeDesktopPanel = () => setPanelOpen(true);

    bridge.getInfo().then((res) => {
      setInfo(res);
      setCloudUrlInput(res.cloudBackendUrl || '');
    });
    bridge.getStemStatus().then((st) => setStemState(st));

    const unsubStem = bridge.onStemStatusChange((st) => setStemState(st));
    const unsubNav = bridge.onNavigate((route) => {
      if (typeof route === 'string' && route.startsWith('/')) {
        router.push(route);
      }
    });
    const unsubToggle = bridge.onTogglePanel(() => setPanelOpen((v) => !v));

    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      delete window.__openSonicForgeDesktopPanel;
      unsubStem();
      unsubNav();
      unsubToggle();
    };
  }, [router]);

  if (!isDesktop) {
    return null;
  }

  const refreshLogs = async () => {
    if (!window.sonicforgeDesktop) return;
    const entries = await window.sonicforgeDesktop.getStemLogs();
    setLogs(entries);
  };

  const handleStartStem = async () => {
    if (!window.sonicforgeDesktop || busyAction) return;
    setBusyAction(true);
    try {
      const next = await window.sonicforgeDesktop.startStemServer();
      setStemState(next);
      await refreshLogs();
    } finally {
      setBusyAction(false);
    }
  };

  const handleStopStem = async () => {
    if (!window.sonicforgeDesktop || busyAction) return;
    setBusyAction(true);
    try {
      const next = await window.sonicforgeDesktop.stopStemServer();
      setStemState(next);
      await refreshLogs();
    } finally {
      setBusyAction(false);
    }
  };

  const handleCheckStem = async () => {
    if (!window.sonicforgeDesktop || busyAction) return;
    setBusyAction(true);
    try {
      const next = await window.sonicforgeDesktop.checkStemEnv();
      setStemState(next);
      await refreshLogs();
    } finally {
      setBusyAction(false);
    }
  };

  const handleSaveCloudUrl = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!window.sonicforgeDesktop) return;
    const res = await window.sonicforgeDesktop.saveCloudConfig({
      cloudBackendUrl: cloudUrlInput,
    });
    if (res.ok) {
      setCloudSaveMsg(
        res.cloudBackendUrl
          ? `Saved cloud relay URL: ${res.cloudBackendUrl}`
          : 'Cleared cloud relay URL (local-only mode).'
      );
    } else {
      setCloudSaveMsg(res.error || 'Invalid URL.');
    }
  };

  const stemOnline = stemState?.status === 'running' || stemState?.status === 'external';

  return (
    <>
      {/* Offline Banner inside Desktop Mode */}
      {isOffline && (
        <div className="fixed bottom-24 right-4 z-50 max-w-sm rounded-2xl bg-amber-950/95 border border-amber-400/40 text-amber-100 p-3.5 shadow-2xl text-xs flex items-start gap-2.5">
          <WifiOff className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
          <div>
            <p className="font-extrabold">Offline Desktop Mode</p>
            <p className="text-[11px] text-amber-200/85 mt-0.5">
              Harmonium, Tuner, Practice, Mastering, Loop Lab, and Local Demucs Stems stay active offline. Cloud AI APIs &amp; Google Sign-In require internet access.
            </p>
          </div>
        </div>
      )}

      {/* Desktop Engine & Cloud Settings Drawer */}
      {panelOpen && (
        <div
          role="dialog"
          aria-label="SonicForge Desktop Engine Manager"
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-sm flex items-center justify-center p-4"
        >
          <div className="w-full max-w-2xl rounded-3xl bg-charcoal-950 border border-champagne-400/30 text-lavender-50 shadow-2xl overflow-hidden flex flex-col max-h-[88vh]">
            <div className="px-6 py-4 border-b border-white/10 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <Cpu className="w-5 h-5 text-champagne-400" />
                <div>
                  <h2 className="text-sm font-extrabold text-white">
                    SonicForge AI Desktop Engine Manager
                  </h2>
                  <p className="text-[11px] text-lavender-300/75">
                    v{info?.version || '0.1.0'} • {info?.platform}/{info?.arch} • Ctrl/Cmd+Shift+D
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPanelOpen(false)}
                className="p-1.5 rounded-lg bg-white/10 hover:bg-white/20 text-white"
                aria-label="Close Desktop Manager"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-5 overflow-y-auto text-xs">
              {/* Section 1: Managed Local Neural Stem Lab Service */}
              <div className="p-4 rounded-2xl bg-white/5 border border-white/10 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-extrabold text-sm text-white">
                      Local Neural Stem Engine (Demucs)
                    </span>
                    {stemOnline ? (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 text-[10px] font-bold">
                        <CheckCircle2 className="w-3 h-3" />
                        Online (127.0.0.1:{stemState?.port})
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-amber-500/20 text-amber-300 text-[10px] font-bold capitalize">
                        {stemState?.status || 'stopped'}
                      </span>
                    )}
                  </div>

                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={handleCheckStem}
                    className="px-2.5 py-1 rounded-lg bg-white/10 hover:bg-white/20 text-[11px] font-bold inline-flex items-center gap-1"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Probe Env</span>
                  </button>
                </div>

                <div className="text-[11px] text-lavender-200/80 space-y-1">
                  <p>
                    <strong>Python:</strong>{' '}
                    {stemState?.pythonVersion
                      ? `${stemState.pythonVersion} (${stemState.pythonExecutable})`
                      : 'Not detected yet — install Python 3.10+ for local Demucs separation'}
                  </p>
                  <p>
                    <strong>Jobs Storage:</strong>{' '}
                    <span className="font-mono text-[10px]">{info?.stemStorageDir || 'User Data'}</span>
                  </p>
                </div>

                {stemState?.error && (
                  <div className="p-2.5 rounded-xl bg-rose-500/15 border border-rose-500/30 text-rose-200 text-[11px] flex items-start gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-400" />
                    <span>{stemState.error}</span>
                  </div>
                )}

                <div className="flex flex-wrap gap-2 pt-1">
                  {!stemOnline ? (
                    <button
                      type="button"
                      disabled={busyAction || stemState?.status === 'starting'}
                      onClick={handleStartStem}
                      className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
                    >
                      {stemState?.status === 'starting' || busyAction ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Play className="w-3.5 h-3.5" />
                      )}
                      <span>Start Local Demucs</span>
                    </button>
                  ) : (
                    stemState?.managed && (
                      <button
                        type="button"
                        disabled={busyAction}
                        onClick={handleStopStem}
                        className="px-3.5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-bold inline-flex items-center gap-1.5 disabled:opacity-50"
                      >
                        <Square className="w-3.5 h-3.5" />
                        <span>Stop Managed Process</span>
                      </button>
                    )
                  )}

                  <button
                    type="button"
                    onClick={() => window.sonicforgeDesktop?.openFolder('storage')}
                    className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 font-bold inline-flex items-center gap-1.5"
                  >
                    <FolderOpen className="w-3.5 h-3.5" />
                    <span>Open Jobs Folder</span>
                  </button>

                  <button
                    type="button"
                    onClick={async () => {
                      await refreshLogs();
                      setShowLogs((v) => !v);
                    }}
                    className="px-3 py-2 rounded-xl bg-white/10 hover:bg-white/20 font-bold inline-flex items-center gap-1.5"
                  >
                    <Terminal className="w-3.5 h-3.5" />
                    <span>{showLogs ? 'Hide Logs' : 'View Logs'}</span>
                  </button>
                </div>

                {showLogs && (
                  <pre className="p-3 rounded-xl bg-black/60 border border-white/10 text-[10px] font-mono text-lavender-200 max-h-40 overflow-y-auto whitespace-pre-wrap">
                    {logs.length > 0 ? logs.join('\n') : 'No local Demucs logs recorded yet.'}
                  </pre>
                )}
              </div>

              {/* Section 2: Secure Cloud Backend Relay (Zero Secrets Bundled in Binary) */}
              <form
                onSubmit={handleSaveCloudUrl}
                className="p-4 rounded-2xl bg-white/5 border border-white/10 space-y-3"
              >
                <div className="flex items-center gap-2 font-extrabold text-sm text-white">
                  <Globe className="w-4 h-4 text-champagne-400" />
                  <span>SonicForge Cloud API Backend URL (Vercel)</span>
                </div>
                <p className="text-[11px] text-lavender-200/80 leading-relaxed">
                  Private provider API keys (ElevenLabs, RimeTTS, Gemini, YouTube Data API) stay strictly on your Vercel server and are never bundled inside desktop installers. Enter your deployed SonicForge Vercel URL below to enable cloud AI studio &amp; learning features inside the desktop app:
                </p>
                <div className="flex gap-2">
                  <input
                    type="url"
                    value={cloudUrlInput}
                    onChange={(e) => setCloudUrlInput(e.target.value)}
                    placeholder="https://your-sonicforge-app.vercel.app"
                    className="flex-1 px-3 py-2 rounded-xl bg-black/40 border border-white/15 text-xs text-white"
                  />
                  <button
                    type="submit"
                    className="px-4 py-2 rounded-xl bg-champagne-500 text-charcoal-950 font-extrabold"
                  >
                    Save
                  </button>
                </div>
                {cloudSaveMsg && (
                  <p className="text-[11px] text-emerald-300 font-semibold">{cloudSaveMsg}</p>
                )}
              </form>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
