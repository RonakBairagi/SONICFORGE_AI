import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { importProjectTs } from './_load-ts.mjs';

const {
  STUDIO_TOOLS,
  experienceDisplayName,
  getFeaturedToolsForLevel,
  getExploreMoreToolsForLevel,
} = importProjectTs('src/lib/tool-catalog.ts');
const {
  DEFAULT_GEMINI_MODEL,
  GEMINI_FREE_TIER_FALLBACKS,
  getConfiguredGeminiModel,
} = importProjectTs('src/lib/gemini.ts');

describe('Experience Selection, Dashboard Catalog & Gemini Config', () => {
  it('displays Advanced for professional internal mode without changing stored enum', () => {
    assert.equal(experienceDisplayName('beginner'), 'Beginner');
    assert.equal(experienceDisplayName('intermediate'), 'Intermediate');
    assert.equal(experienceDisplayName('professional'), 'Advanced');
  });

  it('tailors Beginner, Intermediate, and Advanced dashboards while keeping full catalog in Explore More', () => {
    const beg = getFeaturedToolsForLevel('beginner').map((t) => t.id);
    const inter = getFeaturedToolsForLevel('intermediate').map((t) => t.id);
    const adv = getFeaturedToolsForLevel('professional').map((t) => t.id);

    assert.ok(beg.includes('studio') && beg.includes('tuner') && beg.includes('harmonium'));
    assert.ok(beg.includes('vocal-coach') && beg.includes('practice'));
    assert.ok(inter.includes('chords') && inter.includes('instruments') && inter.includes('tuner'));
    assert.ok(adv.includes('studio') && adv.includes('sfx') && adv.includes('stems') && adv.includes('mastering'));
    assert.ok(adv.includes('companion') && adv.includes('sonicpod'));

    // Explore More + Featured together always account for every catalog workspace cleanly
    for (const lvl of ['beginner', 'intermediate', 'professional']) {
      const f = getFeaturedToolsForLevel(lvl);
      const e = getExploreMoreToolsForLevel(lvl);
      assert.equal(f.length + e.length, STUDIO_TOOLS.length);
    }
  });

  it('defaults Gemini model to verified free-tier model and respects GEMINI_MODEL env var', () => {
    assert.equal(DEFAULT_GEMINI_MODEL, 'gemini-3.5-flash-lite');
    assert.ok(GEMINI_FREE_TIER_FALLBACKS.includes('gemini-3.5-flash-lite'));
    assert.ok(GEMINI_FREE_TIER_FALLBACKS.includes('gemini-2.5-flash-lite'));

    const prev = process.env.GEMINI_MODEL;
    try {
      delete process.env.GEMINI_MODEL;
      assert.equal(getConfiguredGeminiModel(), 'gemini-3.5-flash-lite');
      process.env.GEMINI_MODEL = 'gemini-2.5-flash-lite';
      assert.equal(getConfiguredGeminiModel(), 'gemini-2.5-flash-lite');
    } finally {
      if (prev === undefined) delete process.env.GEMINI_MODEL;
      else process.env.GEMINI_MODEL = prev;
    }
  });
});
