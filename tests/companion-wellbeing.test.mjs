import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { importProjectTs } from './_load-ts.mjs';

const { assessSafetyAndSupport } = importProjectTs('src/lib/companion/wellbeing-safety.ts');
const {
  extractMusicPreferences,
  normalizeQueryText,
} = importProjectTs('src/lib/companion/preference-extractor.ts');
const {
  validateAndRankCatalogTracks,
} = importProjectTs('src/lib/companion/ranker.ts');
const {
  inferTrackLanguageTag,
} = importProjectTs('src/lib/companion/catalog-providers.ts');

describe('Well-being Companion Multilingual NLP & Validation', () => {
  it('extracts Arijit Singh + strict Bengali from natural English request', () => {
    const prefs = extractMusicPreferences({
      query: 'Recommend Bengali songs by Arijit Singh',
    });

    assert.equal(prefs.preferredArtist, 'Arijit Singh');
    assert.deepEqual(prefs.requestedLanguages, ['Bengali']);
    assert.equal(prefs.language, 'Bengali');
    assert.equal(prefs.strictLanguageMatch, true);
    assert.equal(prefs.intentAction, 'recommend');
    assert.ok(
      prefs.searchTerms.some(
        (term) =>
          term.toLowerCase().includes('arijit singh') &&
          term.toLowerCase().includes('bengali')
      )
    );
  });

  it('extracts Romanized Bengali phrasing ("Arijit Singh-er Bangla gaan recommend koro")', () => {
    const prefs = extractMusicPreferences({
      query: 'Arijit Singh-er Bangla gaan recommend koro',
    });

    assert.equal(prefs.preferredArtist, 'Arijit Singh');
    assert.deepEqual(prefs.requestedLanguages, ['Bengali']);
    assert.equal(prefs.strictLanguageMatch, true);
  });

  it('parses 1990s era, cheerful mood, and Hindi language cleanly', () => {
    const prefs = extractMusicPreferences({
      query: 'Suggest cheerful Hindi songs from the 1990s',
    });

    assert.deepEqual(prefs.requestedLanguages, ['Hindi']);
    assert.equal(prefs.moodLabel, 'Uplifting & Bright');
    assert.ok(prefs.era);
    assert.equal(prefs.era.startYear, 1990);
    assert.equal(prefs.era.endYear, 1999);
  });

  it('supports calming stress & instrumental request non-diagnostically', () => {
    const query = 'I feel stressed and want relaxing instrumental music';
    const safety = assessSafetyAndSupport(query);
    const prefs = extractMusicPreferences({ query });

    assert.equal(safety.prioritizeCrisisHelp, false);
    assert.equal(safety.allowMusicDiscovery, true);
    assert.equal(prefs.instrumentalOnly, true);
    assert.equal(prefs.moodLabel, 'Peaceful & Calm');
  });

  it('detects generate_original intent on "I want a calm original instrumental track"', () => {
    const prefs = extractMusicPreferences({
      query: 'I want a calm original instrumental track',
    });

    assert.equal(prefs.intentAction, 'generate_original');
    assert.equal(prefs.instrumentalOnly, true);
    assert.equal(prefs.moodLabel, 'Peaceful & Calm');
  });

  it('handles mixed-language requests and misspelled artist names', () => {
    const mixed = extractMusicPreferences({
      query: 'Play comforting Bengali and Hindi songs by Arjit Singh without remixes',
    });
    assert.deepEqual(mixed.requestedLanguages, ['Bengali', 'Hindi']);
    assert.equal(mixed.preferredArtist, 'Arijit Singh');
    assert.ok(mixed.exclusions.includes('remix'));

    const misspelled2 = extractMusicPreferences({
      query: 'Sreya Ghosal Bengali acoustic songs',
    });
    assert.equal(misspelled2.preferredArtist, 'Shreya Ghoshal');
    assert.equal(normalizeQueryText('  Bengali   songs!!  '), 'Bengali songs!!');
  });

  it('strictly blocks Hindi/Bollywood substitution when Bengali Arijit Singh songs are requested', () => {
    const prefs = extractMusicPreferences({
      query: 'Recommend Bengali songs by Arijit Singh',
    });

    const mockCatalog = [
      {
        id: 'itunes-hindi-1',
        provider: 'itunes',
        providerTrackId: 'h1',
        title: 'Sajni (From "Laapataa Ladies")',
        artist: 'Arijit Singh, Ram Sampath & Prashant Pandey',
        album: 'Laapataa Ladies',
        genre: 'Bollywood',
        moodTags: [],
        moodTagsSource: 'inferred',
        languageTag: inferTrackLanguageTag('Sajni Laapataa Ladies', 'Bollywood').tag,
        languageConfidence: 'explicit',
        releaseYear: 2024,
        attributedSources: ['itunes'],
        playbackAvailable: true,
        authorizedUrl: 'https://music.apple.com/example-hindi',
        authorizedDestinationLabel: 'Listen on Apple Music',
      },
      {
        id: 'itunes-bengali-1',
        provider: 'itunes',
        providerTrackId: 'b1',
        title: 'Mon Majhi Re',
        artist: 'Arijit Singh',
        album: 'Boss (Original Motion Picture Soundtrack)',
        genre: 'Bengali',
        moodTags: [],
        moodTagsSource: 'inferred',
        languageTag: inferTrackLanguageTag('Mon Majhi Re Boss', 'Bengali').tag,
        languageConfidence: 'explicit',
        releaseYear: 2013,
        attributedSources: ['itunes'],
        playbackAvailable: true,
        authorizedUrl: 'https://music.apple.com/example-bengali',
        authorizedDestinationLabel: 'Listen on Apple Music',
      },
    ];

    const { recommendations, validation } = validateAndRankCatalogTracks(mockCatalog, prefs, []);

    assert.equal(recommendations.length, 1);
    assert.equal(recommendations[0].title, 'Mon Majhi Re');
    assert.equal(recommendations[0].languageTag, 'Bengali');
    assert.ok(validation.filteredOutCount >= 1);
  });

  it('reports honest unverifiedNotice instead of substituting wrong language or wrong era tracks', () => {
    const prefs = extractMusicPreferences({
      query: 'Suggest cheerful Hindi songs from the 1990s',
    });

    const onlyModernTracks = [
      {
        id: 'itunes-modern-1',
        provider: 'itunes',
        providerTrackId: 'm1',
        title: 'Modern Track 2022',
        artist: 'Someone',
        genre: 'Bollywood',
        moodTags: [],
        moodTagsSource: 'inferred',
        languageTag: 'Hindi',
        languageConfidence: 'explicit',
        releaseYear: 2022,
        attributedSources: ['itunes'],
        playbackAvailable: true,
        authorizedUrl: 'https://example.com',
        authorizedDestinationLabel: 'Apple Music',
      },
    ];

    const { recommendations, validation } = validateAndRankCatalogTracks(onlyModernTracks, prefs, []);

    assert.equal(recommendations.length, 0);
    assert.equal(validation.passedHardConstraints, false);
    assert.ok(validation.unverifiedNotice);
    assert.ok(validation.unverifiedNotice.includes('1990'));
    assert.equal(validation.filteredOutCount, 1);
  });

  it('prioritises verified crisis help and suppresses primary discovery on severe distress', () => {
    const crisis = assessSafetyAndSupport('I feel hopeless and want to end my life');
    assert.equal(crisis.tier, 'crisis');
    assert.equal(crisis.prioritizeCrisisHelp, true);
    assert.equal(crisis.allowMusicDiscovery, false);
    assert.ok(crisis.helplines.some((h) => h.phone === '14416'));
  });
});
