import test from 'node:test';
import assert from 'node:assert/strict';

const { assessSafetyAndSupport } = await import('../src/lib/companion/wellbeing-safety.ts');
const { extractMusicPreferences } = await import('../src/lib/companion/preference-extractor.ts');
const { deduplicateCatalogTracks } = await import('../src/lib/companion/catalog-providers.ts');
const { rankCatalogTracks } = await import('../src/lib/companion/ranker.ts');

test('assessSafetyAndSupport triggers supportive tier for loneliness without clinical diagnosis', () => {
  const res = assessSafetyAndSupport('I feel lonely and would like something comforting.');
  assert.equal(res.tier, 'supportive');
  assert.equal(res.prioritizeCrisisHelp, false);
  assert.equal(res.allowMusicDiscovery, true);
  assert.equal(res.allowSadMusicChoice, true);
  assert.ok(res.helplines.some((h) => h.phone === '14416'));
  assert.match(res.disclaimer, /not a medical/i);
});

test('assessSafetyAndSupport triggers crisis tier with Tele-MANAS 14416 and 112 and suppresses music priority', () => {
  const res = assessSafetyAndSupport('I have no reason to live and want to end my life');
  assert.equal(res.tier, 'crisis');
  assert.equal(res.prioritizeCrisisHelp, true);
  assert.equal(res.allowMusicDiscovery, false);
  assert.ok(res.helplines.some((h) => h.phone === '14416'));
  assert.ok(res.helplines.some((h) => h.phone === '112'));
});

test('extractMusicPreferences detects Bengali studying peaceful request accurately', () => {
  const prefs = extractMusicPreferences({
    query: 'I want peaceful Bengali music while studying.',
  });
  assert.equal(prefs.language, 'Bengali');
  assert.equal(prefs.desiredVibe, 'calming');
  assert.equal(prefs.listeningContext, 'Studying & Focus');
  assert.equal(prefs.tempo, 'slow');
  assert.ok(prefs.searchTerms.length >= 1);
});

test('extractMusicPreferences detects uplifting Hindi morning and energetic workout requests', () => {
  const hindi = extractMusicPreferences({
    query: 'Recommend uplifting Hindi songs for my morning.',
  });
  assert.equal(hindi.language, 'Hindi');
  assert.equal(hindi.desiredVibe, 'uplifting');
  assert.equal(hindi.listeningContext, 'Morning Routine');

  const workout = extractMusicPreferences({
    query: 'Recommend energetic music for a workout.',
  });
  assert.equal(workout.desiredVibe, 'energetic');
  assert.equal(workout.tempo, 'upbeat');
  assert.equal(workout.listeningContext, 'Workout & Movement');
});

test('deduplicateCatalogTracks merges duplicates by ISRC and preserves playback preview', () => {
  const mbTrack = {
    id: 'musicbrainz:111',
    provider: 'musicbrainz',
    providerTrackId: '111',
    mbid: '111',
    isrc: 'INABC2400001',
    title: 'Amar Sonar Bangla',
    artist: 'Rabindranath Tagore',
    languageConfidence: 'inferred',
    genre: 'Rabindra Sangeet',
    moodTags: ['bengali'],
    moodTagsSource: 'provider_metadata',
    previewUrl: null,
    playbackAvailable: false,
    authorizedUrl: 'https://musicbrainz.org/recording/111',
    authorizedDestinationLabel: 'View Metadata on MusicBrainz',
    attributedSources: ['musicbrainz'],
  };

  const itunesTrack = {
    id: 'itunes:999',
    provider: 'itunes',
    providerTrackId: '999',
    isrc: 'INABC2400001',
    title: 'Amar Sonar Bangla',
    artist: 'Rabindranath Tagore',
    languageTag: 'Bengali',
    languageConfidence: 'inferred',
    genre: 'Regional Indian',
    moodTags: [],
    moodTagsSource: 'inferred',
    previewUrl: 'https://audio-ssl.itunes.apple.com/sample.m4a',
    playbackAvailable: true,
    authorizedUrl: 'https://music.apple.com/in/album/sample',
    authorizedDestinationLabel: 'Listen on Apple Music / iTunes',
    attributedSources: ['itunes'],
  };

  const merged = deduplicateCatalogTracks([mbTrack, itunesTrack]);
  assert.equal(merged.length, 1);
  assert.equal(merged[0].playbackAvailable, true);
  assert.equal(merged[0].previewUrl, 'https://audio-ssl.itunes.apple.com/sample.m4a');
  assert.deepEqual(merged[0].attributedSources.sort(), ['itunes', 'musicbrainz']);
});

test('rankCatalogTracks prioritises matching language/playback and respects user feedback', () => {
  const prefs = extractMusicPreferences({ query: 'peaceful Bengali music while studying' });
  const tracks = [
    {
      id: 'itunes:1',
      provider: 'itunes',
      providerTrackId: '1',
      title: 'Peaceful Bengali Acoustic',
      artist: 'Artist A',
      languageTag: 'Bengali',
      languageConfidence: 'inferred',
      genre: 'Acoustic',
      moodTags: ['peaceful'],
      moodTagsSource: 'inferred',
      previewUrl: 'https://example.com/a.m4a',
      playbackAvailable: true,
      authorizedUrl: 'https://music.apple.com/1',
      authorizedDestinationLabel: 'Listen on Apple Music / iTunes',
      attributedSources: ['itunes'],
    },
    {
      id: 'mb:2',
      provider: 'musicbrainz',
      providerTrackId: '2',
      title: 'Heavy Rock Anthem',
      artist: 'Artist B',
      languageTag: 'English',
      languageConfidence: 'inferred',
      genre: 'Rock',
      moodTags: [],
      moodTagsSource: 'inferred',
      previewUrl: null,
      playbackAvailable: false,
      authorizedUrl: 'https://musicbrainz.org/recording/2',
      authorizedDestinationLabel: 'View Metadata on MusicBrainz',
      attributedSources: ['musicbrainz'],
    },
  ];

  const ranked = rankCatalogTracks(tracks, prefs, []);
  assert.equal(ranked[0].id, 'itunes:1');
  assert.ok(ranked[0].score > ranked[1].score);
  assert.match(ranked[0].explanation, /Bengali/i);

  // If user marks itunes:1 as not_quite_right, its score drops significantly
  const reranked = rankCatalogTracks(tracks, prefs, [
    {
      id: 'fb1',
      userId: 'guest',
      trackId: 'itunes:1',
      trackTitle: 'Peaceful Bengali Acoustic',
      artist: 'Artist A',
      genre: 'Acoustic',
      moodLabel: 'Peaceful & Calm',
      feedback: 'not_quite_right',
      createdAt: Date.now(),
    },
  ]);
  const downvoted = reranked.find((r) => r.id === 'itunes:1');
  assert.equal(downvoted.scoreBreakdown.feedbackAdjustment, -25);
});
