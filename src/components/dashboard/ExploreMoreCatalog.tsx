'use client';

import React, { useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, ChevronDown, ChevronUp, Compass, Search } from 'lucide-react';
import {
  STUDIO_TOOLS,
  type DisplayExperienceTag,
} from '@/lib/tool-catalog';
import type { ExperienceLevel } from '@/types';
import { ToolIcon } from './ToolIcon';

export function ExploreMoreCatalog({
  currentLevel,
  defaultExpanded = false,
}: {
  currentLevel: ExperienceLevel;
  defaultExpanded?: boolean;
}) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const [search, setSearch] = useState('');
  const [levelFilter, setLevelFilter] = useState<'all' | DisplayExperienceTag>('all');

  const filteredTools = useMemo(() => {
    const q = search.trim().toLowerCase();
    return STUDIO_TOOLS.filter((tool) => {
      if (levelFilter !== 'all' && !tool.tags.includes(levelFilter)) {
        return false;
      }
      if (!q) return true;
      return `${tool.title} ${tool.desc} ${tool.category} ${tool.badge}`
        .toLowerCase()
        .includes(q);
    });
  }, [search, levelFilter]);

  return (
    <section
      aria-label="Explore More SonicForge AI Workspaces"
      className="glass-panel rounded-3xl p-5 sm:p-6 space-y-4 border border-plum-700/15 dark:border-white/10"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="space-y-0.5">
          <h2 className="text-base sm:text-lg font-extrabold tracking-tight text-charcoal-900 dark:text-white flex items-center gap-2">
            <Compass className="w-5 h-5 text-champagne-500" />
            <span>Explore More SonicForge AI Tools</span>
          </h2>
          <p className="text-xs text-muted">
            Every workspace across AI creation, learning, wellness, and SonicPod stays accessible anytime—regardless of starting mode.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setExpanded((v) => !v)}
          className="px-4 py-2 rounded-xl bg-cream-100 dark:bg-charcoal-800 hover:bg-champagne-400/20 text-xs font-bold text-charcoal-900 dark:text-white inline-flex items-center gap-1.5 border border-plum-700/15 dark:border-white/10"
        >
          <span>{expanded ? 'Hide Full Directory' : `Browse All ${STUDIO_TOOLS.length} Features`}</span>
          {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </button>
      </div>

      {expanded && (
        <div className="space-y-4 pt-2 border-t border-plum-700/10 dark:border-white/10">
          <div className="flex flex-col md:flex-row gap-3">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search tools (e.g. harmonium, stems, youtube, health, mastering, bengali)..."
                className="w-full pl-10 pr-4 py-2.5 rounded-2xl bg-white/80 dark:bg-charcoal-950/70 border border-plum-700/15 dark:border-white/10 text-xs text-charcoal-900 dark:text-white"
              />
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { id: 'all', label: 'All Levels' },
                  { id: 'beginner', label: 'Beginner' },
                  { id: 'intermediate', label: 'Intermediate' },
                  { id: 'advanced', label: 'Advanced' },
                ] as const
              ).map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setLevelFilter(chip.id)}
                  className={`px-3 py-1.5 rounded-xl text-[11px] font-bold transition-all ${
                    levelFilter === chip.id
                      ? 'bg-gradient-to-r from-plum-600 to-champagne-600 text-white shadow-sm'
                      : 'bg-cream-100 dark:bg-charcoal-800 text-muted hover:text-charcoal-900 dark:hover:text-white'
                  }`}
                >
                  {chip.label}
                </button>
              ))}
            </div>
          </div>

          {filteredTools.length === 0 ? (
            <p className="text-xs text-muted py-4 text-center">
              No workspaces matched that filter. Try clearing the search box.
            </p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {filteredTools.map((tool) => {
                const isFeatured = tool.featuredIn.includes(currentLevel);
                return (
                  <Link
                    key={tool.id}
                    href={tool.href}
                    className="p-4 rounded-2xl bg-white/60 dark:bg-charcoal-950/60 border border-plum-700/15 dark:border-white/10 hover:border-champagne-400/50 transition-all flex flex-col justify-between gap-2 group"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <div
                            className={`w-8 h-8 rounded-xl bg-gradient-to-tr ${tool.color} flex items-center justify-center text-white shrink-0`}
                          >
                            <ToolIcon iconKey={tool.iconKey} className="w-4 h-4 text-champagne-300" />
                          </div>
                          <span className="text-xs font-extrabold text-charcoal-900 dark:text-white truncate">
                            {tool.title}
                          </span>
                        </div>
                        {isFeatured && (
                          <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 shrink-0">
                            In Your Mode
                          </span>
                        )}
                      </div>
                      <p className="text-[11px] text-muted leading-relaxed">{tool.desc}</p>
                    </div>

                    <div className="flex items-center justify-between pt-2 border-t border-plum-700/10 dark:border-white/5 text-[10px]">
                      <span className="text-muted capitalize">{tool.tags.join(' • ')}</span>
                      <span className="font-bold text-champagne-600 dark:text-champagne-400 inline-flex items-center gap-1">
                        Open <ArrowRight className="w-3 h-3 group-hover:translate-x-0.5 transition-transform" />
                      </span>
                    </div>
                  </Link>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
