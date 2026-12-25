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
const {
  buildFallbackIntent,
  isSafeHttpUrl,
  VERIFIED_STARTER_DIRECTORY,
} = importProjectTs('src/lib/courses/course-discovery.ts');
const {
  classifyGoogleMapsErrorText,
  describeGoogleMapsError,
} = importProjectTs('src/lib/maps/google-maps-loader.ts');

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
    assert.ok(GEMINI_FREE_TIER_FALLBACKS.includes('gemini-3.6-flash'));

    const prev = process.env.GEMINI_MODEL;
    try {
      delete process.env.GEMINI_MODEL;
      assert.equal(getConfiguredGeminiModel(), 'gemini-3.5-flash-lite');
      process.env.GEMINI_MODEL = 'gemini-3.8-flash';
      assert.equal(getConfiguredGeminiModel(), 'gemini-3.8-flash');
    } finally {
      if (prev === undefined) delete process.env.GEMINI_MODEL;
      else process.env.GEMINI_MODEL = prev;
    }
  });

  it('interprets diverse music course intents cleanly and validates starter fallback safety', () => {
    const harmoniumIntent = buildFallbackIntent('Beginner harmonium courses in India', 'Any', 'Any');
    assert.equal(harmoniumIntent.level, 'Beginner');
    assert.equal(harmoniumIntent.location, 'India');
    assert.equal(harmoniumIntent.shouldSearchLocalAcademies, true);

    const onlineIntent = buildFallbackIntent('Online musicology courses from universities', 'Any', 'Online');
    assert.equal(onlineIntent.deliveryIntent, 'Online');
    assert.equal(onlineIntent.shouldSearchAcademic, true);

    assert.equal(isSafeHttpUrl('https://ocw.mit.edu/courses/'), true);
    assert.equal(isSafeHttpUrl('javascript:alert(1)'), false);

    assert.ok(VERIFIED_STARTER_DIRECTORY.length > 0);
    for (const item of VERIFIED_STARTER_DIRECTORY) {
      assert.equal(item.originType, 'starter_fallback');
      assert.equal(isSafeHttpUrl(item.officialUrl), true);
    }
  });

  it('classifies actionable Google Maps error messages cleanly', () => {
    assert.equal(classifyGoogleMapsErrorText('Google Maps JavaScript API error: BillingNotEnabledMapError'), 'billing_disabled');
    assert.equal(classifyGoogleMapsErrorText('Google Maps JavaScript API error: RefererNotAllowedMapError'), 'referer_not_allowed');
    assert.match(describeGoogleMapsError('missing_key'), /GOOGLE_MAPS_BROWSER_KEY/);
    assert.match(describeGoogleMapsError('billing_disabled'), /BillingNotEnabledMapError/);
    assert.match(describeGoogleMapsError('referer_not_allowed'), /RefererNotAllowedMapError/);
    assert.match(describeGoogleMapsError('api_disabled'), /ApiNotActivatedMapError/);
    assert.match(describeGoogleMapsError('invalid_key'), /InvalidKeyMapError/);
    assert.match(describeGoogleMapsError('quota_exceeded'), /quota/i);
  });
});
