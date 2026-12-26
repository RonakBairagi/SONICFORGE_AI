'use client';

import React from 'react';
import { Type, Sparkles } from 'lucide-react';
import { CAPTION_PRESET_LIST, getCaptionPreset } from '@/lib/video-creator/caption-styles';
import type { CaptionAnimation, CaptionPosition, CaptionStyleConfig } from '@/lib/video-creator/types';

interface CaptionStyleCustomizerProps {
  style: CaptionStyleConfig;
  onChange: (next: CaptionStyleConfig) => void;
}

export function CaptionStyleCustomizer({ style, onChange }: CaptionStyleCustomizerProps) {
  return (
    <div className="space-y-4">
      <div>
        <h3 className="text-sm font-semibold text-slate-100 flex items-center gap-2">
          <Type className="w-4 h-4 text-amber-400" />
          Curated Lyric Caption Presets
        </h3>
        <p className="text-xs text-slate-400">
          Pick a musical typography aesthetic, then fine-tune contrast, animation, and placement.
        </p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
        {CAPTION_PRESET_LIST.map((preset) => {
          const selected = preset.presetId === style.presetId;
          return (
            <button
              key={preset.presetId}
              type="button"
              onClick={() => onChange(getCaptionPreset(preset.presetId))}
              className={`text-left rounded-xl p-3 border transition space-y-1 ${
                selected
                  ? 'bg-plum-900/45 border-amber-400 shadow'
                  : 'bg-black/25 border-white/10 hover:border-white/25'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-100">{preset.label}</span>
                {selected && <Sparkles className="w-3.5 h-3.5 text-amber-400" />}
              </div>
              <p className="text-[11px] text-slate-400 line-clamp-2">{preset.description}</p>
            </button>
          );
        })}
      </div>

      <div className="rounded-xl bg-black/25 border border-white/10 p-3.5 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        <label className="space-y-1 text-xs">
          <span className="text-slate-300 font-medium block">Animation Style</span>
          <select
            value={style.animation}
            onChange={(e) => onChange({ ...style, animation: e.target.value as CaptionAnimation })}
            className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-white/15 text-xs text-slate-100"
          >
            <option value="fade">Smooth Fade</option>
            <option value="slide-up">Gentle Slide-Up</option>
            <option value="karaoke-highlight">Word Highlight (Karaoke)</option>
            <option value="typewriter">Typewriter Reveal</option>
            <option value="zoom-pop">Beat Zoom Pop</option>
            <option value="glow">Soft Glow Highlight</option>
          </select>
        </label>

        <label className="space-y-1 text-xs">
          <span className="text-slate-300 font-medium block">Screen Placement</span>
          <select
            value={style.position}
            onChange={(e) => onChange({ ...style, position: e.target.value as CaptionPosition })}
            className="w-full px-3 py-2 rounded-lg bg-slate-900 border border-white/15 text-xs text-slate-100"
          >
            <option value="bottom">Lower Third (Cinema Safe)</option>
            <option value="center">Center Stage</option>
            <option value="top">Upper Frame</option>
          </select>
        </label>

        <label className="space-y-1 text-xs">
          <span className="text-slate-300 font-medium block">
            Font Size Scale ({style.fontSizeScale.toFixed(2)}x)
          </span>
          <input
            type="range"
            min={0.75}
            max={1.45}
            step={0.05}
            value={style.fontSizeScale}
            onChange={(e) => onChange({ ...style, fontSizeScale: Number.parseFloat(e.target.value) })}
            className="w-full accent-amber-400"
          />
        </label>

        <label className="space-y-1 text-xs">
          <span className="text-slate-300 font-medium block">
            Backdrop Pill Contrast ({Math.round(style.backgroundOpacity * 100)}%)
          </span>
          <input
            type="range"
            min={0}
            max={0.85}
            step={0.05}
            value={style.backgroundOpacity}
            onChange={(e) => onChange({ ...style, backgroundOpacity: Number.parseFloat(e.target.value) })}
            className="w-full accent-amber-400"
          />
        </label>

        <div className="flex items-center gap-4">
          <label className="flex items-center gap-2 text-xs text-slate-300">
            <span>Text</span>
            <input
              type="color"
              value={style.textColor}
              onChange={(e) => onChange({ ...style, textColor: e.target.value })}
              className="w-7 h-7 rounded cursor-pointer bg-transparent border-0"
            />
          </label>
          <label className="flex items-center gap-2 text-xs text-slate-300">
            <span>Highlight</span>
            <input
              type="color"
              value={style.accentColor}
              onChange={(e) => onChange({ ...style, accentColor: e.target.value })}
              className="w-7 h-7 rounded cursor-pointer bg-transparent border-0"
            />
          </label>
        </div>

        <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
          <input
            type="checkbox"
            checked={style.uppercase}
            onChange={(e) => onChange({ ...style, uppercase: e.target.checked })}
            className="rounded border-white/20 accent-amber-400"
          />
          Display Uppercase Typography
        </label>
      </div>
    </div>
  );
}
