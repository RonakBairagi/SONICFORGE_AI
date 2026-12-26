/**
 * Shared catalog of SonicForge AI workspaces organized by experience level.
 * Note: internal ExperienceLevel preserves 'professional' for Firestore backwards-compatibility,
 * displayed in the UI as "Advanced".
 */

import type { ExperienceLevel } from '@/types';

export type DisplayExperienceTag = 'beginner' | 'intermediate' | 'advanced';

export interface StudioToolItem {
  id: string;
  title: string;
  desc: string;
  href: string;
  badge: string;
  color: string;
  iconKey:
    | 'music'
    | 'volume'
    | 'disc'
    | 'layers'
    | 'sliders'
    | 'book'
    | 'gamepad'
    | 'piano'
    | 'radio'
    | 'activity'
    | 'sparkles'
    | 'map'
    | 'heart_pulse'
    | 'heart_handshake'
    | 'cpu'
    | 'bot'
    | 'clapperboard';
  /** Order of relevance for primary dashboard modes; non-listed tools appear inside Explore More. */
  featuredIn: ExperienceLevel[];
  tags: DisplayExperienceTag[];
  category: 'Create & Produce' | 'Learn & Practice' | 'Instruments' | 'Wellness & Local' | 'Companion & Hardware';
}

export function experienceDisplayName(level: ExperienceLevel): 'Beginner' | 'Intermediate' | 'Advanced' {
  if (level === 'beginner') return 'Beginner';
  if (level === 'intermediate') return 'Intermediate';
  return 'Advanced';
}

export function experienceTagFromLevel(level: ExperienceLevel): DisplayExperienceTag {
  return level === 'professional' ? 'advanced' : level;
}

export const STUDIO_TOOLS: StudioToolItem[] = [
  {
    id: 'studio',
    title: 'AI Music Studio & Songwriting',
    desc: 'Turn an idea into lyrics, melodies, or instrumental compositions with optional vocal styling.',
    href: '/studio',
    badge: 'Studio',
    color: 'from-plum-600 to-plum-800',
    iconKey: 'music',
    featuredIn: ['beginner', 'professional'],
    tags: ['beginner', 'intermediate', 'advanced'],
    category: 'Create & Produce',
  },
  {
    id: 'tuner',
    title: 'SonicTune Instrument Tuner',
    desc: 'Real-time microphone pitch detection for guitar, bass, ukulele, and tuning checks.',
    href: '/tuner',
    badge: 'Tuner',
    color: 'from-champagne-500 to-champagne-700',
    iconKey: 'radio',
    featuredIn: ['beginner', 'intermediate'],
    tags: ['beginner', 'intermediate'],
    category: 'Learn & Practice',
  },
  {
    id: 'harmonium',
    title: 'Sonic Harmonium',
    desc: 'Interactive acoustic harmonium with Sargam labels, drone reeds, and keyboard control.',
    href: '/harmonium',
    badge: 'Sargam',
    color: 'from-plum-800 to-plum-950',
    iconKey: 'piano',
    featuredIn: ['beginner', 'intermediate'],
    tags: ['beginner', 'intermediate'],
    category: 'Instruments',
  },
  {
    id: 'vocal-coach',
    title: 'Vocal Pitch Coach',
    desc: 'Real-time vocal pitch contour practice with reference notes and stability feedback.',
    href: '/vocal-coach',
    badge: 'Pitch',
    color: 'from-emerald-600 to-teal-700',
    iconKey: 'sparkles',
    featuredIn: ['beginner', 'intermediate'],
    tags: ['beginner', 'intermediate'],
    category: 'Learn & Practice',
  },
  {
    id: 'practice',
    title: 'Rhythm & Taal Practice',
    desc: 'Metronome, Indian classical Tanpura drone, and Hindustani Taal cycle practice.',
    href: '/practice',
    badge: 'Taal',
    color: 'from-amber-600 to-orange-700',
    iconKey: 'activity',
    featuredIn: ['beginner', 'intermediate'],
    tags: ['beginner', 'intermediate'],
    category: 'Learn & Practice',
  },
  {
    id: 'chords',
    title: 'Music Learning Hub & YouTube',
    desc: 'Chord & Scale Explorer, embedded YouTube video lessons, and guided course finder.',
    href: '/chords',
    badge: 'Hub',
    color: 'from-emerald-600 to-indigo-700',
    iconKey: 'book',
    featuredIn: ['intermediate', 'beginner'],
    tags: ['beginner', 'intermediate', 'advanced'],
    category: 'Learn & Practice',
  },
  {
    id: 'instruments',
    title: 'Virtual Piano & Gesture Synth',
    desc: 'Gesture Synth integration, OnlinePianist link, and browser touch/webcam chord synth.',
    href: '/instruments',
    badge: 'Play',
    color: 'from-indigo-600 to-plum-700',
    iconKey: 'gamepad',
    featuredIn: ['intermediate'],
    tags: ['beginner', 'intermediate'],
    category: 'Instruments',
  },
  {
    id: 'sfx',
    title: 'Sound Effects Studio',
    desc: 'Generate foley, risers, atmospheric impacts, and custom cinematic sound effects.',
    href: '/sfx',
    badge: 'SFX',
    color: 'from-plum-700 to-champagne-600',
    iconKey: 'volume',
    featuredIn: ['professional'],
    tags: ['intermediate', 'advanced'],
    category: 'Create & Produce',
  },
  {
    id: 'stems',
    title: 'Neural Stem Lab',
    desc: 'Separate audio into Vocals, Drums, Bass, and Other stems via local Demucs or gateway.',
    href: '/stems',
    badge: 'Stems',
    color: 'from-champagne-600 to-plum-700',
    iconKey: 'disc',
    featuredIn: ['professional'],
    tags: ['intermediate', 'advanced'],
    category: 'Create & Produce',
  },
  {
    id: 'loop-lab',
    title: 'Sonic Loop Lab',
    desc: 'Multi-track timeline arrangement, loop layering, pan/volume mixing, and WAV export.',
    href: '/loop-lab',
    badge: 'Mixer',
    color: 'from-plum-600 to-indigo-700',
    iconKey: 'layers',
    featuredIn: ['professional'],
    tags: ['intermediate', 'advanced'],
    category: 'Create & Produce',
  },
  {
    id: 'mastering',
    title: 'Sonic Mastering Suite',
    desc: 'Client-side Web Audio DSP: EQ, dynamics, M/S width, A/B compare, and 16-bit WAV export.',
    href: '/mastering',
    badge: 'DSP',
    color: 'from-champagne-500 to-plum-600',
    iconKey: 'sliders',
    featuredIn: ['professional'],
    tags: ['advanced'],
    category: 'Create & Produce',
  },
  {
    id: 'video-creator',
    title: 'SonicForge AI Video Creator',
    desc: 'Turn vocal or instrumental recordings into synced lyric music videos using Whisper, Unsplash, and FFmpeg MP4 export.',
    href: '/video-creator',
    badge: 'Video',
    color: 'from-plum-600 to-amber-500',
    iconKey: 'clapperboard',
    featuredIn: ['beginner', 'intermediate', 'professional'],
    tags: ['beginner', 'intermediate', 'advanced'],
    category: 'Create & Produce',
  },
  {
    id: 'companion',
    title: 'Wellbeing Companion',
    desc: 'Mood-responsive multilingual music discovery (Bengali, Hindi, English) with non-clinical support.',
    href: '/companion',
    badge: 'Listen',
    color: 'from-emerald-600 to-plum-700',
    iconKey: 'heart_handshake',
    featuredIn: ['professional'],
    tags: ['beginner', 'intermediate', 'advanced'],
    category: 'Companion & Hardware',
  },
  {
    id: 'sonicpod',
    title: 'SonicPod Companion',
    desc: 'Voice control, Bluetooth/USB speaker routing, and phone companion live lyrics display.',
    href: '/sonicpod',
    badge: 'Pod',
    color: 'from-amber-500 to-plum-700',
    iconKey: 'cpu',
    featuredIn: ['professional'],
    tags: ['beginner', 'intermediate', 'advanced'],
    category: 'Companion & Hardware',
  },
  {
    id: 'vocal-classes',
    title: 'Vocal Class Finder',
    desc: 'Discover nearby singing classes & music academies on an interactive Google Map.',
    href: '/vocal-classes',
    badge: 'Map',
    color: 'from-sky-600 to-indigo-700',
    iconKey: 'map',
    featuredIn: ['intermediate'],
    tags: ['beginner', 'intermediate'],
    category: 'Wellness & Local',
  },
  {
    id: 'health',
    title: 'Music Health & Vocal Care',
    desc: 'Non-diagnostic vocal & ear hygiene guidance, Gemini Q&A, break timer, and ENT clinic map.',
    href: '/health',
    badge: 'Care',
    color: 'from-rose-600 to-plum-700',
    iconKey: 'heart_pulse',
    featuredIn: [],
    tags: ['beginner', 'intermediate', 'advanced'],
    category: 'Wellness & Local',
  },
  {
    id: 'assistant',
    title: 'Sonic Assistant',
    desc: 'AI lyric writer & audio engineering copilot with optional RimeTTS voice output.',
    href: '/assistant',
    badge: 'Copilot',
    color: 'from-plum-600 to-indigo-600',
    iconKey: 'bot',
    featuredIn: [],
    tags: ['beginner', 'intermediate', 'advanced'],
    category: 'Companion & Hardware',
  },
];

export function getFeaturedToolsForLevel(level: ExperienceLevel): StudioToolItem[] {
  return STUDIO_TOOLS.filter((t) => t.featuredIn.includes(level)).sort((a, b) => {
    const aPos = a.featuredIn.indexOf(level);
    const bPos = b.featuredIn.indexOf(level);
    return aPos - bPos;
  });
}

export function getExploreMoreToolsForLevel(level: ExperienceLevel): StudioToolItem[] {
  return STUDIO_TOOLS.filter((t) => !t.featuredIn.includes(level));
}
