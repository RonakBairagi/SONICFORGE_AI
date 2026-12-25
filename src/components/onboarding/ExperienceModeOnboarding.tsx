'use client';

import React, { useState } from 'react';
import { GraduationCap, Sliders, Disc3, Sparkles, CheckCircle2, ArrowRight } from 'lucide-react';
import type { ExperienceLevel } from '@/types';

export const EXPERIENCE_MODE_META: Record<
  ExperienceLevel,
  {
    title: string;
    subtitle: string;
    description: string;
    highlights: string[];
    icon: React.ComponentType<{ className?: string }>;
  }
> = {
  beginner: {
    title: 'Beginner',
    subtitle: 'Starting your musical journey & learning core basics',
    description:
      'For people starting their music journey, exploring instruments, learning basic musical concepts, or enjoying accessible music-creation tools.',
    highlights: [
      'AI Music Studio & Songwriting',
      'SonicTune Tuner & Sonic Harmonium',
      'Basic Pitch Coaching & Rhythm Practice',
    ],
    icon: GraduationCap,
  },
  intermediate: {
    title: 'Intermediate',
    subtitle: 'Practising independently & deepening theory & chords',
    description:
      'For learners who understand basic musical concepts and want to improve their skills, explore chords and scales, and learn with guided lessons.',
    highlights: [
      'Instrument Tuning, Harmonium & Taal',
      'Pitch Coaching, Chords & Scale Explorer',
      'Music Learning Hub (YouTube) & Virtual Instruments',
    ],
    icon: Sliders,
  },
  professional: {
    title: 'Advanced',
    subtitle: 'Full multi-track production, stems, mastering & SonicPod',
    description:
      'For experienced musicians, producers, singers, and creators seeking full production, stem separation, DSP mastering, and personalised listening.',
    highlights: [
      'AI Music Studio, Custom Lyrics & SFX',
      'Neural Stem Lab, Loop Lab & Mastering Suite',
      'Wellbeing Companion & SonicPod Companion',
    ],
    icon: Disc3,
  },
};

export function ExperienceModeSelector({
  value,
  onChange,
  compact = false,
}: {
  value: ExperienceLevel;
  onChange: (level: ExperienceLevel) => void;
  compact?: boolean;
}) {
  const levels: ExperienceLevel[] = ['beginner', 'intermediate', 'professional'];

  if (compact) {
    return (
      <div
        role="group"
        aria-label="Experience Mode Switcher"
        className="inline-flex flex-wrap items-center gap-1 p-1 rounded-2xl bg-cream-100/80 dark:bg-charcoal-900/80 border border-plum-700/15 dark:border-white/10"
      >
        {levels.map((lvl) => {
          const meta = EXPERIENCE_MODE_META[lvl];
          const Icon = meta.icon;
          const active = value === lvl;
          return (
            <button
              key={lvl}
              type="button"
              onClick={() => onChange(lvl)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all ${
                active
                  ? 'bg-gradient-to-r from-plum-600 to-champagne-600 text-white shadow-sm'
                  : 'text-muted hover:text-charcoal-900 dark:hover:text-white'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{meta.title}</span>
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
      {levels.map((lvl) => {
        const meta = EXPERIENCE_MODE_META[lvl];
        const Icon = meta.icon;
        const active = value === lvl;
        return (
          <button
            key={lvl}
            type="button"
            onClick={() => onChange(lvl)}
            className={`text-left p-4 rounded-2xl border transition-all flex flex-col justify-between gap-3 ${
              active
                ? 'bg-champagne-400/15 border-champagne-400 shadow-lg ring-1 ring-champagne-400/40'
                : 'bg-white/70 dark:bg-charcoal-950/60 border-plum-700/15 dark:border-white/10 hover:border-champagne-400/40'
            }`}
          >
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-plum-600 to-champagne-500 flex items-center justify-center text-white">
                  <Icon className="w-4 h-4" />
                </div>
                {active && <CheckCircle2 className="w-4 h-4 text-emerald-500" />}
              </div>
              <div>
                <h3 className="text-sm font-extrabold text-charcoal-900 dark:text-white">
                  {meta.title}
                </h3>
                <p className="text-[11px] font-semibold text-champagne-700 dark:text-champagne-300">
                  {meta.subtitle}
                </p>
              </div>
              <p className="text-[11px] text-muted leading-relaxed">{meta.description}</p>
            </div>
            <ul className="space-y-1 pt-2 border-t border-plum-700/10 dark:border-white/5 text-[10px] text-charcoal-800 dark:text-lavender-200">
              {meta.highlights.map((item) => (
                <li key={item} className="flex items-center gap-1.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-champagne-500 shrink-0" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </button>
        );
      })}
    </div>
  );
}

export function ExperienceModeOnboardingModal({
  currentLevel,
  onSelectComplete,
}: {
  currentLevel: ExperienceLevel;
  onSelectComplete: (level: ExperienceLevel) => Promise<void> | void;
}) {
  const [selected, setSelected] = useState<ExperienceLevel>(currentLevel);
  const [saving, setSaving] = useState(false);

  const handleConfirm = async () => {
    setSaving(true);
    try {
      await onSelectComplete(selected);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-3xl glass-panel-elevated p-6 sm:p-8 border border-champagne-400/40 space-y-5 shadow-2xl">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1.5 max-w-2xl">
          <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-champagne-400/15 border border-champagne-400/30 text-champagne-700 dark:text-champagne-300 text-xs font-bold">
            <Sparkles className="w-3.5 h-3.5" />
            Personalise SonicForge AI
          </span>
          <h2 className="text-xl sm:text-2xl font-extrabold text-charcoal-900 dark:text-white">
            How do you plan to use SonicForge AI?
          </h2>
          <p className="text-xs sm:text-sm text-muted leading-relaxed">
            Pick your starting workspace layout. All features—including Learning Tools, AI Music Studio, Mastering, Wellbeing Companion, and SonicPod—remain accessible anytime and you can switch levels later in Settings.
          </p>
        </div>
      </div>

      <ExperienceModeSelector value={selected} onChange={setSelected} />

      <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
        <button
          type="button"
          disabled={saving}
          onClick={handleConfirm}
          className="px-5 py-2.5 rounded-xl bg-gradient-to-r from-plum-600 to-champagne-600 hover:from-plum-500 hover:to-champagne-500 text-white text-xs font-extrabold flex items-center gap-2 shadow-lg disabled:opacity-60"
        >
          <span>Continue in {EXPERIENCE_MODE_META[selected].title} Mode</span>
          <ArrowRight className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
