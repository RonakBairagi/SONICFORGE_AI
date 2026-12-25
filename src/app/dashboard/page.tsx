'use client';

import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  Sparkles,
  Music2,
  FolderKanban,
  Library,
  Activity,
  ArrowRight,
  Play,
  Pause,
  Clock,
  Disc3,
  Download,
  Radio,
  Piano,
  BookOpen,
  Zap,
  HeartHandshake,
  Cpu,
  SlidersHorizontal,
  Gamepad2,
} from 'lucide-react';
import { AppShell } from '@/components/layout/AppShell';
import { useAuth } from '@/context/AuthContext';
import { useAudioPlayer } from '@/context/AudioPlayerContext';
import { ExperienceModeSelector } from '@/components/onboarding/ExperienceModeOnboarding';
import { ExploreMoreCatalog } from '@/components/dashboard/ExploreMoreCatalog';
import { ToolIcon } from '@/components/dashboard/ToolIcon';
import {
  experienceDisplayName,
  getFeaturedToolsForLevel,
} from '@/lib/tool-catalog';
import {
  getUserTracks,
  getUserSoundEffects,
  getUserProjects,
} from '@/lib/firestore-service';
import { GeneratedTrack, GeneratedSoundEffect, StudioProject } from '@/types';
import { formatDate, downloadAudioFile } from '@/lib/utils';

export default function DashboardPage() {
  const { user, profile, experienceLevel, setExperienceLevel } = useAuth();
  const { play, pause, current, isPlaying } = useAudioPlayer();

  const [recentTracks, setRecentTracks] = useState<GeneratedTrack[]>([]);
  const [recentSfx, setRecentSfx] = useState<GeneratedSoundEffect[]>([]);
  const [projects, setProjects] = useState<StudioProject[]>([]);
  const [activeTab, setActiveTab] = useState<'tracks' | 'sfx'>('tracks');

  const [stats, setStats] = useState({
    tracksCount: 0,
    sfxCount: 0,
    projectsCount: 0,
    totalMinutes: 0,
  });

  const uid = user ? user.uid : 'guest';

  useEffect(() => {
    Promise.all([
      getUserTracks(uid),
      getUserProjects(uid),
      getUserSoundEffects(uid),
    ]).then(([tracks, projs, sfx]) => {
      setRecentTracks(tracks.slice(0, 5));
      setRecentSfx(sfx.slice(0, 5));
      setProjects(projs.slice(0, 4));

      const tracksMs = tracks.reduce((acc, t) => acc + (t.durationMs || 30000), 0);
      const sfxSec = sfx.reduce((acc, s) => acc + (s.durationSeconds || 4), 0);
      const totalMin = Number(((tracksMs / 60000) + (sfxSec / 60)).toFixed(1));

      setStats({
        tracksCount: tracks.length,
        sfxCount: sfx.length,
        projectsCount: projs.length,
        totalMinutes: totalMin,
      });
    });
  }, [uid]);

  const artistName = profile?.displayName || user?.email?.split('@')[0] || 'Studio Artist';
  const featuredTools = getFeaturedToolsForLevel(experienceLevel);
  const displayMode = experienceDisplayName(experienceLevel);

  const modeHeroDescription =
    experienceLevel === 'beginner'
      ? 'Beginner Workspace — Start comfortably with AI Music Studio & Songwriting, SonicTune Tuner, Harmonium, Pitch Coach, and Rhythm Practice.'
      : experienceLevel === 'intermediate'
        ? 'Intermediate Workspace — Practice tuning, harmonium, rhythm & taal, vocal pitch, Chord & Scale Hub, YouTube lessons, and virtual instruments.'
        : 'Advanced Workspace — Direct access to AI Music Studio, Sound Effects Studio, Neural Stem Lab, Sonic Loop Lab, Mastering Suite, Wellbeing & SonicPod.';

  return (
    <AppShell>
      <div className="space-y-8">
        {/* Tailored Welcome Hero */}
        <div className="relative rounded-3xl glass-panel-elevated p-6 sm:p-8 overflow-hidden">
          <div className="relative z-10 max-w-4xl space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-champagne-400/15 border border-champagne-400/30 text-champagne-700 dark:text-champagne-300 text-xs font-bold">
                <Sparkles className="w-3.5 h-3.5" />
                SonicForge AI • {displayMode} Dashboard
              </span>

              <div className="flex flex-wrap items-center gap-2">
                <ExperienceModeSelector value={experienceLevel} onChange={setExperienceLevel} compact />
                <Link
                  href="/experience"
                  className="px-3 py-1.5 rounded-xl bg-white/70 dark:bg-charcoal-900/70 border border-plum-700/15 dark:border-white/10 text-[11px] font-bold text-charcoal-800 dark:text-lavender-100 hover:border-champagne-400/40"
                >
                  Selection Screen
                </Link>
              </div>
            </div>

            <h1 className="text-3xl sm:text-4xl font-extrabold tracking-tight text-charcoal-900 dark:text-white">
              Welcome, <span className="bg-gradient-to-r from-plum-600 via-champagne-500 to-plum-400 bg-clip-text text-transparent">{artistName}</span>
            </h1>

            <p className="text-sm text-muted max-w-2xl leading-relaxed">
              {modeHeroDescription}
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              {experienceLevel === 'beginner' && (
                <>
                  <Link
                    href="/studio"
                    className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-plum-600 via-plum-700 to-champagne-600 hover:from-plum-500 hover:to-champagne-500 text-white font-extrabold text-xs shadow-lg shadow-plum-950/20 flex items-center gap-2 transition-all"
                  >
                    <Zap className="w-4 h-4 text-champagne-300" />
                    <span>Open AI Music Studio</span>
                  </Link>
                  <Link
                    href="/harmonium"
                    className="px-4 py-2.5 rounded-xl glass-panel text-xs font-bold text-charcoal-800 dark:text-lavender-100 hover:border-champagne-400/40 flex items-center gap-2 transition-all"
                  >
                    <Piano className="w-4 h-4 text-champagne-500" />
                    <span>Play Sonic Harmonium</span>
                  </Link>
                  <Link
                    href="/tuner"
                    className="px-4 py-2.5 rounded-xl glass-panel text-xs font-bold text-charcoal-800 dark:text-lavender-100 hover:border-champagne-400/40 flex items-center gap-2 transition-all"
                  >
                    <Radio className="w-4 h-4 text-emerald-500" />
                    <span>Tune Instrument</span>
                  </Link>
                </>
              )}
              {experienceLevel === 'intermediate' && (
                <>
                  <Link
                    href="/chords"
                    className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-plum-600 via-plum-700 to-champagne-600 hover:from-plum-500 hover:to-champagne-500 text-white font-extrabold text-xs shadow-lg shadow-plum-950/20 flex items-center gap-2 transition-all"
                  >
                    <BookOpen className="w-4 h-4 text-champagne-300" />
                    <span>Open Learning Hub &amp; Chords</span>
                  </Link>
                  <Link
                    href="/practice"
                    className="px-4 py-2.5 rounded-xl glass-panel text-xs font-bold text-charcoal-800 dark:text-lavender-100 hover:border-champagne-400/40 flex items-center gap-2 transition-all"
                  >
                    <Activity className="w-4 h-4 text-amber-500" />
                    <span>Rhythm &amp; Taal Practice</span>
                  </Link>
                  <Link
                    href="/instruments"
                    className="px-4 py-2.5 rounded-xl glass-panel text-xs font-bold text-charcoal-800 dark:text-lavender-100 hover:border-champagne-400/40 flex items-center gap-2 transition-all"
                  >
                    <Gamepad2 className="w-4 h-4 text-indigo-400" />
                    <span>Virtual Instruments</span>
                  </Link>
                </>
              )}
              {experienceLevel === 'professional' && (
                <>
                  <Link
                    href="/studio"
                    className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-plum-600 via-plum-700 to-champagne-600 hover:from-plum-500 hover:to-champagne-500 text-white font-extrabold text-xs shadow-lg shadow-plum-950/20 flex items-center gap-2 transition-all"
                  >
                    <Zap className="w-4 h-4 text-champagne-300" />
                    <span>Create New Track</span>
                  </Link>
                  <Link
                    href="/stems"
                    className="px-4 py-2.5 rounded-xl glass-panel text-xs font-bold text-charcoal-800 dark:text-lavender-100 hover:border-champagne-400/40 flex items-center gap-2 transition-all"
                  >
                    <Disc3 className="w-4 h-4 text-champagne-500" />
                    <span>Split Stems</span>
                  </Link>
                  <Link
                    href="/mastering"
                    className="px-4 py-2.5 rounded-xl glass-panel text-xs font-bold text-charcoal-800 dark:text-lavender-100 hover:border-champagne-400/40 flex items-center gap-2 transition-all"
                  >
                    <SlidersHorizontal className="w-4 h-4 text-plum-500 dark:text-lavender-300" />
                    <span>Mastering Suite</span>
                  </Link>
                  <Link
                    href="/companion"
                    className="px-4 py-2.5 rounded-xl glass-panel text-xs font-bold text-charcoal-800 dark:text-lavender-100 hover:border-champagne-400/40 flex items-center gap-2 transition-all"
                  >
                    <HeartHandshake className="w-4 h-4 text-emerald-500" />
                    <span>Wellbeing Companion</span>
                  </Link>
                  <Link
                    href="/sonicpod"
                    className="px-4 py-2.5 rounded-xl glass-panel text-xs font-bold text-charcoal-800 dark:text-lavender-100 hover:border-champagne-400/40 flex items-center gap-2 transition-all"
                  >
                    <Cpu className="w-4 h-4 text-amber-500" />
                    <span>SonicPod Companion</span>
                  </Link>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Prioritized Workspace Grid */}
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-lg font-extrabold tracking-tight text-charcoal-900 dark:text-white flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-champagne-500" />
              <span>Recommended for {displayMode} Mode</span>
            </h2>
            <span className="text-xs text-muted">{featuredTools.length} core workspaces</span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {featuredTools.map((tool) => (
              <Link
                key={tool.id}
                href={tool.href}
                className="glass-panel p-5 rounded-3xl flex flex-col justify-between hover:border-champagne-400/40 hover:shadow-lg transition-all group relative overflow-hidden"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <div className={`w-10 h-10 rounded-2xl bg-gradient-to-tr ${tool.color} flex items-center justify-center text-white shadow-md shadow-plum-950/20 group-hover:scale-110 transition-transform`}>
                      <ToolIcon iconKey={tool.iconKey} className="w-5 h-5 text-champagne-300" />
                    </div>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-champagne-400/15 border border-champagne-400/25 text-champagne-700 dark:text-champagne-300">
                      {tool.badge}
                    </span>
                  </div>

                  <div>
                    <h3 className="font-extrabold text-sm text-charcoal-900 dark:text-white group-hover:text-champagne-600 dark:group-hover:text-champagne-300 transition-colors">
                      {tool.title}
                    </h3>
                    <p className="text-xs text-muted mt-1 leading-relaxed">
                      {tool.desc}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1 text-[11px] font-bold text-champagne-600 dark:text-champagne-400 pt-4">
                  <span>Open Workspace</span>
                  <ArrowRight className="w-3.5 h-3.5 group-hover:translate-x-1 transition-transform" />
                </div>
              </Link>
            ))}
          </div>
        </div>

        {/* Searchable Explore More Directory */}
        <ExploreMoreCatalog currentLevel={experienceLevel} />

        {/* Studio Production Summary & Recent Generations */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
          {/* Left 2 Cols: Recent Audio Tracks */}
          <div className="lg:col-span-2 glass-panel rounded-3xl p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-plum-700/15 dark:border-white/10 pb-3">
              <div className="flex items-center gap-2">
                <Music2 className="w-4 h-4 text-champagne-500" />
                <h3 className="font-extrabold text-sm text-charcoal-900 dark:text-white">
                  Recent Studio Generations
                </h3>
              </div>

              <div className="flex items-center gap-1 p-0.5 rounded-xl bg-cream-100/70 dark:bg-charcoal-800/70 border border-plum-700/15 dark:border-white/5 text-[11px]">
                <button
                  onClick={() => setActiveTab('tracks')}
                  className={`px-3 py-1 rounded-lg font-bold transition-all ${
                    activeTab === 'tracks'
                      ? 'bg-white dark:bg-charcoal-900 text-charcoal-900 dark:text-white shadow-xs'
                      : 'text-muted'
                  }`}
                >
                  Songs ({recentTracks.length})
                </button>
                <button
                  onClick={() => setActiveTab('sfx')}
                  className={`px-3 py-1 rounded-lg font-bold transition-all ${
                    activeTab === 'sfx'
                      ? 'bg-white dark:bg-charcoal-900 text-charcoal-900 dark:text-white shadow-xs'
                      : 'text-muted'
                  }`}
                >
                  SFX ({recentSfx.length})
                </button>
              </div>
            </div>

            {/* List */}
            {activeTab === 'tracks' ? (
              recentTracks.length > 0 ? (
                <div className="space-y-2">
                  {recentTracks.map((track) => {
                    const isTrackPlaying = isPlaying && current?.type === 'track' && current.item.id === track.id;
                    return (
                      <div
                        key={track.id}
                        className="p-3 rounded-2xl bg-white/40 dark:bg-charcoal-950/40 border border-plum-700/15 dark:border-white/5 flex items-center justify-between gap-3 hover:border-champagne-400/30 transition-all"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <button
                            onClick={() => {
                              if (isTrackPlaying) pause();
                              else {
                                play({ type: 'track', item: track });
                              }
                            }}
                            className="w-8 h-8 rounded-xl bg-champagne-400/20 border border-champagne-400/30 flex items-center justify-center text-champagne-600 dark:text-champagne-300 shrink-0"
                          >
                            {isTrackPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
                          </button>

                          <div className="min-w-0">
                            <p className="font-bold text-xs text-charcoal-900 dark:text-white truncate">
                              {track.prompt || 'AI Audio Composition'}
                            </p>
                            <p className="text-[10px] text-muted truncate">
                              {formatDate(track.createdAt)} • {((track.durationMs || 30000) / 1000).toFixed(0)}s
                            </p>
                          </div>
                        </div>

                        <button
                          onClick={() => downloadAudioFile(track.audioUrl, `sonicforge_${track.id.slice(0, 8)}.mp3`)}
                          className="p-1.5 rounded-lg text-muted hover:text-champagne-500 transition-colors"
                          title="Download MP3"
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="text-center py-8 space-y-2">
                  <p className="text-xs text-muted">No songs generated yet.</p>
                  <Link
                    href="/studio"
                    className="inline-flex items-center gap-1.5 text-xs font-bold text-champagne-600 dark:text-champagne-400"
                  >
                    <span>Open AI Music Studio</span>
                    <ArrowRight className="w-3.5 h-3.5" />
                  </Link>
                </div>
              )
            ) : recentSfx.length > 0 ? (
              <div className="space-y-2">
                {recentSfx.map((sfx) => {
                  const isSfxPlaying = isPlaying && current?.type === 'sfx' && current.item.id === sfx.id;
                  return (
                    <div
                      key={sfx.id}
                      className="p-3 rounded-2xl bg-white/40 dark:bg-charcoal-950/40 border border-plum-700/15 dark:border-white/5 flex items-center justify-between gap-3 hover:border-champagne-400/30 transition-all"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <button
                          onClick={() => {
                            if (isSfxPlaying) pause();
                            else {
                              play({ type: 'sfx', item: sfx });
                            }
                          }}
                          className="w-8 h-8 rounded-xl bg-champagne-400/20 border border-champagne-400/30 flex items-center justify-center text-champagne-600 dark:text-champagne-300 shrink-0"
                        >
                          {isSfxPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 ml-0.5" />}
                        </button>

                        <div className="min-w-0">
                          <p className="font-bold text-xs text-charcoal-900 dark:text-white truncate">
                            {sfx.prompt || 'Sound Effect'}
                          </p>
                          <p className="text-[10px] text-muted truncate">
                            {formatDate(sfx.createdAt)} • {(sfx.durationSeconds || 4).toFixed(1)}s
                          </p>
                        </div>
                      </div>

                      <button
                        onClick={() => downloadAudioFile(sfx.audioUrl, `sfx_${sfx.id.slice(0, 8)}.mp3`)}
                        className="p-1.5 rounded-lg text-muted hover:text-champagne-500 transition-colors"
                        title="Download MP3"
                      >
                        <Download className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="text-center py-8 space-y-2">
                <p className="text-xs text-muted">No sound effects generated yet.</p>
                <Link
                  href="/sfx"
                  className="inline-flex items-center gap-1.5 text-xs font-bold text-champagne-600 dark:text-champagne-400"
                >
                  <span>Open Sound Effects Lab</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            )}
          </div>

          {/* Right Col: Studio Vault & Status */}
          <div className="glass-panel rounded-3xl p-6 space-y-4 flex flex-col justify-between">
            <div className="space-y-4">
              <div className="flex items-center justify-between border-b border-plum-700/15 dark:border-white/10 pb-3">
                <h3 className="font-extrabold text-sm text-charcoal-900 dark:text-white flex items-center gap-2">
                  <FolderKanban className="w-4 h-4 text-champagne-500" />
                  Projects Vault
                </h3>
                <Link
                  href="/projects"
                  className="text-[11px] font-bold text-champagne-600 dark:text-champagne-400 hover:underline"
                >
                  View All
                </Link>
              </div>

              {projects.length > 0 ? (
                <div className="space-y-2">
                  {projects.map((proj) => (
                    <div
                      key={proj.id}
                      className="p-3 rounded-2xl bg-white/40 dark:bg-charcoal-950/40 border border-plum-700/15 dark:border-white/5"
                    >
                      <p className="font-bold text-xs text-charcoal-900 dark:text-white truncate">
                        {proj.name}
                      </p>
                      <p className="text-[10px] text-muted truncate">
                        {formatDate(proj.createdAt)}
                      </p>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="p-4 rounded-2xl bg-cream-50/50 dark:bg-charcoal-950/50 border border-plum-700/15 dark:border-white/5 text-center space-y-2">
                  <p className="text-xs text-muted">Vault ready for your creative arrangements.</p>
                  <Link
                    href="/projects"
                    className="inline-block text-[11px] font-bold text-champagne-600 dark:text-champagne-400"
                  >
                    + Create Studio Project
                  </Link>
                </div>
              )}
            </div>

            {/* Quick Engine Telemetry */}
            <div className="pt-4 border-t border-plum-700/15 dark:border-white/10 space-y-1.5 text-[11px]">
              <div className="flex items-center justify-between text-muted">
                <span>ElevenLabs Engine</span>
                <span className="font-bold text-emerald-600 dark:text-emerald-400">Verified Active</span>
              </div>
              <div className="flex items-center justify-between text-muted">
                <span>Neural Analog Stem Isolation</span>
                <span className="font-bold text-champagne-600 dark:text-champagne-400">Online (RoFormer)</span>
              </div>
              <div className="flex items-center justify-between text-muted">
                <span>Rime Voice Synthesis</span>
                <span className="font-bold text-emerald-600 dark:text-emerald-400">760ms Latency</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </AppShell>
  );
}
