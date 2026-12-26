'use client';

import React from 'react';
import {
  Music2,
  Volume2,
  Disc3,
  Layers,
  SlidersHorizontal,
  BookOpen,
  Gamepad2,
  Piano,
  Radio,
  Activity,
  Sparkles,
  MapPin,
  HeartPulse,
  HeartHandshake,
  Cpu,
  BotMessageSquare,
  Clapperboard,
} from 'lucide-react';
import type { StudioToolItem } from '@/lib/tool-catalog';

export function ToolIcon({
  iconKey,
  className = 'w-5 h-5',
}: {
  iconKey: StudioToolItem['iconKey'];
  className?: string;
}) {
  switch (iconKey) {
    case 'music':
      return <Music2 className={className} />;
    case 'volume':
      return <Volume2 className={className} />;
    case 'disc':
      return <Disc3 className={className} />;
    case 'layers':
      return <Layers className={className} />;
    case 'sliders':
      return <SlidersHorizontal className={className} />;
    case 'book':
      return <BookOpen className={className} />;
    case 'gamepad':
      return <Gamepad2 className={className} />;
    case 'piano':
      return <Piano className={className} />;
    case 'radio':
      return <Radio className={className} />;
    case 'activity':
      return <Activity className={className} />;
    case 'sparkles':
      return <Sparkles className={className} />;
    case 'map':
      return <MapPin className={className} />;
    case 'heart_pulse':
      return <HeartPulse className={className} />;
    case 'heart_handshake':
      return <HeartHandshake className={className} />;
    case 'cpu':
      return <Cpu className={className} />;
    case 'clapperboard':
      return <Clapperboard className={className} />;
    case 'bot':
    default:
      return <BotMessageSquare className={className} />;
  }
}
