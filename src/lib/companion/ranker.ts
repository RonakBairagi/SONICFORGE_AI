import type {
  CatalogTrack,
  CompanionFeedbackEntry,
  ExtractedMusicPreferences,
  RankedRecommendation,
  ValidationSummary,
} from './types';

function tokenize(text: string): string[] {
  return (text || '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 2);
}

function levenshteinDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;

  const dp: number[] = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i++) {
    let prev = i - 1;
    dp[0] = i;
    for (let j = 1; j <= n; j++) {
      const temp = dp[j];
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + cost);
      prev = temp;
    }
  }
  return dp[n];
}

export function computeStringSimilarity(a: string, b: string): number {
  const s1 = a.toLowerCase().replace(/[^a-z0-9\s]/g, '').trim();
  const s2 = b.toLowerCase().replace(/[^a-z0-9\s]/g, '').trim();
  if (!s1 || !s2) return 0;
  if (s1 === s2) return 1;
  if (s1.includes(s2) || s2.includes(s1)) return 0.92;

  const maxLen = Math.max(s1.length, s2.length);
  return 1 - levenshteinDistance(s1, s2) / maxLen;
}

export function matchesRequestedArtist(trackArtist: string, requestedArtist: string): boolean {
  if (!requestedArtist.trim()) return true;
  const reqLower = requestedArtist.toLowerCase().trim();
  const trackLower = trackArtist.toLowerCase();
  if (trackLower.includes(reqLower)) return true;

  const segments = trackArtist
    .split(/[,&]|feat\.?|ft\.?/i)
    .map((s) => s.trim())
    .filter(Boolean);

  return segments.some((seg) => computeStringSimilarity(seg, requestedArtist) >= 0.78);
}

export function validateCatalogResults(
  tracks: CatalogTrack[],
  prefs: ExtractedMusicPreferences
): { validated: CatalogTrack[]; summary: ValidationSummary } {
  let candidates = tracks;
  let filteredOutCount = 0;

  if (prefs.exclusions.length > 0) {
    const afterExcl = candidates.filter((t) => {
      const blob = `${t.title} ${t.album || ''} ${t.genre} ${t.moodTags.join(' ')}`.toLowerCase();
      return !prefs.exclusions.some((ex) => blob.includes(ex));
    });
    filteredOutCount += candidates.length - afterExcl.length;
    candidates = afterExcl;
  }

  if (prefs.preferredArtist) {
    const artistMatched = candidates.filter((t) => matchesRequestedArtist(t.artist, prefs.preferredArtist));
    filteredOutCount += candidates.length - artistMatched.length;
    candidates = artistMatched;

    if (candidates.length === 0) {
      return {
        validated: [],
        summary: {
          passedHardConstraints: false,
          filteredOutCount,
          verifiedMatchCount: 0,
          unverifiedNotice: `No verified tracks by "${prefs.preferredArtist}" were found in the connected catalogues${
            prefs.requestedLanguages.length > 0 ? ` for ${prefs.requestedLanguages.join('/')}` : ''
          }.`,
        },
      };
    }
  }

  if (prefs.era) {
    const eraMatched = candidates.filter(
      (t) =>
        typeof t.releaseYear === 'number' &&
        t.releaseYear >= prefs.era!.startYear &&
        t.releaseYear <= prefs.era!.endYear
    );
    filteredOutCount += candidates.length - eraMatched.length;
    candidates = eraMatched;

    if (candidates.length === 0) {
      return {
        validated: [],
        summary: {
          passedHardConstraints: false,
          filteredOutCount,
          verifiedMatchCount: 0,
          unverifiedNotice: `No verified ${prefs.era.label} releases matched those filters in the connected catalogues.`,
        },
      };
    }
  }

  if (prefs.strictLanguageMatch && prefs.requestedLanguages.length > 0) {
    const allowedSet = new Set(prefs.requestedLanguages.map((l) => l.toLowerCase()));

    const nonConflicting = candidates.filter((t) => {
      if (!t.languageTag) return true;
      return allowedSet.has(t.languageTag.toLowerCase());
    });

    const verifiedMatches = nonConflicting.filter(
      (t) => t.languageTag && allowedSet.has(t.languageTag.toLowerCase())
    );

    if (verifiedMatches.length > 0) {
      filteredOutCount += candidates.length - verifiedMatches.length;
      return {
        validated: verifiedMatches,
        summary: {
          passedHardConstraints: true,
          filteredOutCount,
          verifiedMatchCount: verifiedMatches.length,
        },
      };
    }

    filteredOutCount += candidates.length;
    return {
      validated: [],
      summary: {
        passedHardConstraints: false,
        filteredOutCount,
        verifiedMatchCount: 0,
        unverifiedNotice: `Could not verify ${prefs.requestedLanguages.join(' / ')} tracks${
          prefs.preferredArtist ? ` by ${prefs.preferredArtist}` : ''
        } in the connected metadata sources right now. Other languages (such as Hindi/Bollywood) were filtered out rather than substituted.`,
      },
    };
  }

  return {
    validated: candidates,
    summary: {
      passedHardConstraints: true,
      filteredOutCount,
      verifiedMatchCount: candidates.length,
    },
  };
}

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

    let moodMatch = 0;
    const matchedTerms = queryKeywords.filter((kw) => searchable.includes(kw));
    moodMatch = Math.min(30, matchedTerms.length * 6);
    if (
      prefs.instrumentalOnly &&
      /\b(instrumental|flute|piano|acoustic|ambient|sitar|lofi|lo-fi|beats)\b/.test(searchable)
    ) {
      moodMatch = Math.min(30, moodMatch + 10);
    }

    let languageMatch = 0;
    if (prefs.language === 'Any') {
      languageMatch = 10;
    } else if (
      track.languageTag &&
      prefs.requestedLanguages.some((l) => l.toLowerCase() === track.languageTag?.toLowerCase())
    ) {
      languageMatch = track.languageConfidence === 'provider_metadata' ? 25 : 20;
    }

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

    let artistMatch = 0;
    if (prefs.preferredArtist && matchesRequestedArtist(track.artist, prefs.preferredArtist)) {
      artistMatch = 15;
    }
    if (prefs.requestedSongTitle && computeStringSimilarity(track.title, prefs.requestedSongTitle) >= 0.75) {
      artistMatch += 5;
    }

    const playbackBonus = track.playbackAvailable ? 14 : 2;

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

    const reasons: string[] = [];
    if (languageMatch >= 20 && prefs.language !== 'Any') {
      reasons.push(`verified ${track.languageTag || prefs.language} match`);
    }
    if (artistMatch >= 15 && prefs.preferredArtist) {
      reasons.push(`features ${prefs.preferredArtist}`);
    }
    if (prefs.era && track.releaseYear) {
      reasons.push(`released in ${track.releaseYear} (${prefs.era.label})`);
    }
    if (genreMatch >= 14 && prefs.genre !== 'Any') {
      reasons.push(`fits ${prefs.genre}`);
    }
    if (moodMatch >= 12) {
      reasons.push(`matches your ${prefs.moodLabel.toLowerCase()} preference`);
    }
    if (track.playbackAvailable) {
      reasons.push('includes an authorised 30s audio preview');
    } else {
      reasons.push('provides verified catalogue metadata & listening link');
    }

    const explanation = `Selected because this track ${reasons.join(', ')}.`;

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

export function validateAndRankCatalogTracks(
  tracks: CatalogTrack[],
  prefs: ExtractedMusicPreferences,
  feedbackHistory: CompanionFeedbackEntry[] = []
): { recommendations: RankedRecommendation[]; validation: ValidationSummary } {
  const { validated, summary } = validateCatalogResults(tracks, prefs);
  const ranked = rankCatalogTracks(validated, prefs, feedbackHistory);
  return { recommendations: ranked, validation: summary };
}
