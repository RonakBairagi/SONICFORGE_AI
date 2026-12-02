import type {
  CatalogTrack,
  CompanionFeedbackEntry,
  ExtractedMusicPreferences,
  RankedRecommendation,
} from './types';

function tokenize(text: string): string[] {
  return (text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);
}

/**
 * Transparent weighted scoring algorithm for ranking real catalogue tracks.
 * Balances explicit preferences, session feedback, authorised playback availability,
 * and artist/regional diversity.
 */
export function rankCatalogTracks(
  tracks: CatalogTrack[],
  prefs: ExtractedMusicPreferences,
  feedbackHistory: CompanionFeedbackEntry[] = []
): RankedRecommendation[] {
  const artistCounts = new Map<string, number>();

  const likedGenres = new Set(
    feedbackHistory
      .filter((f) => f.feedback === 'helped' && f.genre)
      .map((f) => f.genre.toLowerCase())
  );
  const likedArtists = new Set(
    feedbackHistory
      .filter((f) => f.feedback === 'helped' && f.artist)
      .map((f) => f.artist.toLowerCase())
  );
  const dislikedTrackIds = new Set(
    feedbackHistory
      .filter((f) => f.feedback === 'not_quite_right' || f.feedback === 'try_different')
      .map((f) => f.trackId)
  );
  const dislikedArtists = new Set(
    feedbackHistory
      .filter((f) => f.feedback === 'try_different' && f.artist)
      .map((f) => f.artist.toLowerCase())
  );

  const queryKeywords = tokenize(prefs.searchTerms.join(' ') + ' ' + prefs.moodLabel);

  const scored: RankedRecommendation[] = tracks.map((track) => {
    const searchable = `${track.title} ${track.artist} ${track.album || ''} ${track.genre} ${track.moodTags.join(' ')} ${track.languageTag || ''}`.toLowerCase();

    // 1. Mood / Context Keyword Match (0..30)
    let moodMatch = 0;
    const matchedTerms = queryKeywords.filter((kw) => searchable.includes(kw));
    moodMatch = Math.min(30, matchedTerms.length * 6);
    if (prefs.instrumentalOnly && /\b(instrumental|flute|piano|acoustic|ambient|sitar|lofi|lo-fi|beats)\b/.test(searchable)) {
      moodMatch = Math.min(30, moodMatch + 10);
    }

    // 2. Language Match (0..25)
    let languageMatch = 0;
    if (prefs.language === 'Any') {
      languageMatch = 10;
    } else if (track.languageTag?.toLowerCase() === prefs.language.toLowerCase()) {
      languageMatch = track.languageConfidence === 'provider_metadata' ? 25 : 20;
    } else if (searchable.includes(prefs.language.toLowerCase())) {
      languageMatch = 18;
    } else if (
      (prefs.language === 'Hindi' || prefs.language === 'Bengali') &&
      /\b(bollywood|indian pop|regional indian|devotional|ghazal|rabindra|sangeet)\b/i.test(searchable)
    ) {
      languageMatch = 16;
    }

    // 5. Playback / Authorised Preview Availability (0..14)
    const playbackBonus = track.playbackAvailable ? 14 : 2;

    // 3. Genre Match (0..20)
    let genreMatch = 0;
    if (prefs.genre === 'Any') {
      genreMatch = 8;
    } else {
      const targetGenreWords = tokenize(prefs.genre);
      const trackGenreLower = track.genre.toLowerCase();
      if (trackGenreLower.includes(prefs.genre.toLowerCase())) {
        genreMatch = 20;
      } else if (targetGenreWords.some((gw) => trackGenreLower.includes(gw) || searchable.includes(gw))) {
        genreMatch = 14;
      }
    }

    // 4. Preferred Artist Match (0..15)
    let artistMatch = 0;
    if (prefs.preferredArtist) {
      if (track.artist.toLowerCase().includes(prefs.preferredArtist.toLowerCase())) {
        artistMatch = 15;
      }
    }

    // 6. Session & Saved Feedback Adjustment (-25..+12)
    let feedbackAdjustment = 0;
    if (dislikedTrackIds.has(track.id)) {
      feedbackAdjustment -= 25;
    } else if (dislikedArtists.has(track.artist.toLowerCase())) {
      feedbackAdjustment -= 10;
    }
    if (likedArtists.has(track.artist.toLowerCase())) {
      feedbackAdjustment += 10;
    } else if (likedGenres.has(track.genre.toLowerCase())) {
      feedbackAdjustment += 6;
    }

    // 7. Discovery diversity factor (encourages varied artists/eras rather than repeating 1 artist)
    const primaryArtistKey = track.artist.split(',')[0].trim().toLowerCase();
    const seenCount = artistCounts.get(primaryArtistKey) || 0;
    artistCounts.set(primaryArtistKey, seenCount + 1);
    const discoveryBonus = seenCount === 0 ? 5 : Math.max(-8, -seenCount * 4);

    const totalScore = Math.max(
      0,
      Math.round(
        moodMatch +
          languageMatch +
          genreMatch +
          artistMatch +
          playbackBonus +
          feedbackAdjustment +
          discoveryBonus
      )
    );

    // Build transparent human-readable explanation
    const reasons: string[] = [];
    if (languageMatch >= 20 && prefs.language !== 'Any') {
      reasons.push(`matches your ${prefs.language} language preference`);
    }
    if (genreMatch >= 14 && prefs.genre !== 'Any') {
      reasons.push(`fits the ${prefs.genre} style`);
    }
    if (artistMatch > 0) {
      reasons.push(`features your preferred artist ${prefs.preferredArtist}`);
    }
    if (moodMatch >= 12) {
      reasons.push(`aligns with your ${prefs.moodLabel.toLowerCase()} listening request`);
    }
    if (track.playbackAvailable) {
      reasons.push('includes an authorised 30s audio preview');
    } else {
      reasons.push('provides verified metadata & external listening link');
    }

    const explanation =
      reasons.length > 0
        ? `Selected because this track ${reasons.join(', ')}.`
        : `Included from ${track.attributedSources.join(' + ')} as a diverse discovery match.`;

    return {
      ...track,
      score: totalScore,
      scoreBreakdown: {
        moodMatch,
        languageMatch,
        genreMatch,
        artistMatch,
        playbackBonus,
        feedbackAdjustment,
        discoveryBonus,
      },
      explanation,
    };
  });

  return scored.sort((a, b) => b.score - a.score);
}
