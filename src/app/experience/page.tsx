'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowRight,
  CheckCircle2,
  Loader2,
  LogOut,
  Moon,
  Music2,
  Sparkles,
  Sun,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useTheme } from '@/context/ThemeContext';
import { AnimatedBackground } from '@/components/ui/AnimatedBackground';
import { EXPERIENCE_MODE_META } from '@/components/onboarding/ExperienceModeOnboarding';
import type { ExperienceLevel } from '@/types';

const LEVELS: ExperienceLevel[] = ['beginner', 'intermediate', 'professional'];

export default function ExperienceSelectionPage() {
  const router = useRouter();
  const { user, profile, experienceLevel, completeOnboarding, logout } = useAuth();
  const { theme, toggleTheme } = useTheme();
  const [selected, setSelected] = useState<ExperienceLevel>(experienceLevel);
  const [saving, setSaving] = useState(false);

  const artistName = profile?.displayName || user?.email?.split('@')[0] || 'Music Creator';

  const handleChoose = async (level: ExperienceLevel) => {
    if (saving) return;
    setSelected(level);
    setSaving(true);
    try {
      await completeOnboarding(level);
      router.push('/dashboard');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen relative flex items-center justify-center p-4 sm:p-6 lg:p-10 bg-cream-50/90 dark:bg-charcoal-950/90 transition-colors duration-300">
      <AnimatedBackground />

      {/* Top Bar Controls */}
      <div className="absolute top-5 right-5 z-20 flex items-center gap-2">
        <button
          type="button"
          onClick={toggleTheme}
          className="p-2.5 rounded-2xl glass-panel text-slate-500 hover:text-charcoal-900 dark:text-lavender-300 dark:hover:text-champagne-400 transition-colors"
          title={theme === 'dark' ? 'Switch to Light Theme' : 'Switch to Dark Theme'}
          aria-label="Toggle Theme"
        >
          {theme === 'dark' ? <Sun className="w-4 h-4 text-champagne-400" /> : <Moon className="w-4 h-4 text-plum-600" />}
        </button>

        {user && (
          <button
            type="button"
            onClick={async () => {
              await logout();
              router.replace('/login');
            }}
            className="px-3.5 py-2 rounded-2xl glass-panel text-xs font-bold text-slate-600 dark:text-lavender-200 hover:text-rose-500 inline-flex items-center gap-1.5"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Sign Out</span>
          </button>
        )}
      </div>

      <div className="w-full max-w-5xl relative z-10 space-y-6">
        {/* Header Card */}
        <div className="glass-panel-elevated rounded-3xl p-6 sm:p-8 border border-champagne-400/25 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-plum-600 via-champagne-500 to-plum-400 p-0.5 shadow-lg shadow-plum-950/20">
                <div className="w-full h-full bg-charcoal-950 rounded-[10px] flex items-center justify-center">
                  <Music2 className="w-5 h-5 text-champagne-400" />
                </div>
              </div>
              <div>
                <span className="font-extrabold text-sm tracking-tight text-charcoal-900 dark:text-white">
                  SONICFORGE AI
                </span>
                <p className="text-[10px] text-champagne-600 dark:text-champagne-400 font-bold tracking-wider uppercase">
                  Team Quantum_Neurons
                </p>
              </div>
            </div>

            <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-champagne-400/15 border border-champagne-400/30 text-champagne-700 dark:text-champagne-300 text-xs font-bold">
              <Sparkles className="w-3.5 h-3.5" />
              Step 2 of 2 • Choose Your Workspace
            </span>
          </div>

          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-charcoal-900 dark:text-white">
            Welcome, {artistName}. How would you like to start today?
          </h1>
          <p className="text-xs sm:text-sm text-muted max-w-3xl leading-relaxed">
            Choose the experience level that fits you best right now. Your dashboard highlights the most helpful tools first, while keeping all SonicForge AI features available inside <strong>Explore More</strong> and the sidebar. You can switch anytime.
          </p>
        </div>

        {/* Strictly Three Experience Cards (Beginner, Intermediate, Advanced) */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {LEVELS.map((lvl) => {
            const meta = EXPERIENCE_MODE_META[lvl];
            const Icon = meta.icon;
            const isActive = selected === lvl;
            return (
              <button
                key={lvl}
                type="button"
                disabled={saving}
                onClick={() => handleChoose(lvl)}
                className={`text-left glass-panel rounded-3xl p-6 border transition-all flex flex-col justify-between gap-5 group ${
                  isActive
                    ? 'border-champagne-400 bg-champagne-400/10 shadow-2xl ring-2 ring-champagne-400/40'
                    : 'border-plum-700/15 dark:border-white/10 hover:border-champagne-400/60 hover:shadow-xl'
                } disabled:opacity-60`}
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="w-11 h-11 rounded-2xl bg-gradient-to-tr from-plum-600 to-champagne-500 flex items-center justify-center text-white shadow-md group-hover:scale-105 transition-transform">
                      <Icon className="w-5 h-5" />
                    </div>
                    {isActive && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Current
                      </span>
                    )}
                  </div>

                  <div>
                    <h2 className="text-lg font-extrabold text-charcoal-900 dark:text-white">
                      {meta.title}
                    </h2>
                    <p className="text-xs font-semibold text-champagne-700 dark:text-champagne-300 mt-0.5">
                      {meta.subtitle}
                    </p>
                  </div>

                  <p className="text-xs text-muted leading-relaxed">{meta.description}</p>
                </div>

                <div className="space-y-4">
                  <ul className="space-y-1.5 pt-3 border-t border-plum-700/10 dark:border-white/10 text-[11px] text-charcoal-800 dark:text-lavender-200">
                    {meta.highlights.map((item) => (
                      <li key={item} className="flex items-center gap-2">
                        <span className="w-1.5 h-1.5 rounded-full bg-champagne-500 shrink-0" />
                        <span>{item}</span>
                      </li>
                    ))}
                  </ul>

                  <div className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-plum-600 to-champagne-600 group-hover:from-plum-500 group-hover:to-champagne-500 text-white text-xs font-extrabold flex items-center justify-center gap-2 shadow-md">
                    {saving && selected === lvl ? (
                      <>
                        <Loader2 className="w-4 h-4 animate-spin" />
                        <span>Opening Dashboard...</span>
                      </>
                    ) : (
                      <>
                        <span>Enter {meta.title} Dashboard</span>
                        <ArrowRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
                      </>
                    )}
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        <div className="text-center text-xs text-muted">
          Already picked your layout?{' '}
          <Link href="/dashboard" className="font-bold text-champagne-600 dark:text-champagne-400 hover:underline">
            Go straight to Dashboard
          </Link>
        </div>
      </div>
    </div>
  );
}
