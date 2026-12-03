import type {
  EnergyPreference,
  EraConstraint,
  ExtractedMusicPreferences,
  IntentAction,
  TempoPreference,
} from './types';

export interface PreferenceExtractionInput {
  query: string;
  explicitMood?: string;
  explicitLanguage?: string;
  explicitGenre?: string;
  explicitTempo?: TempoPreference;
  explicitContext?: string;
  explicitArtist?: string;
  instrumentalOnly?: boolean;
}

const LANGUAGE_RULES: Array<{ language: string; keywords: string[]; scriptRegex?: RegExp }> = [
  {
    language: 'Bengali',
    keywords: ['bengali', 'bangla', 'bong', 'rabindra', 'rabindrasangeet', 'nazrul', 'kolkata', 'baul', 'adhunik'],
    scriptRegex: /[\u0980-\u09FF]/,
  },
  {
    language: 'Hindi',
    keywords: ['hindi', 'bollywood', 'hindustani', 'ghazal', 'sufi', 'desi'],
    scriptRegex: /[\u0900-\u097F]/,
  },
  { language: 'Punjabi', keywords: ['punjabi', 'bhangra', 'gurbani'] },
  { language: 'Tamil', keywords: ['tamil', 'kollywood', 'carnatic'], scriptRegex: /[\u0B80-\u0BFF]/ },
  { language: 'Telugu', keywords: ['telugu', 'tollywood'] },
  { language: 'Marathi', keywords: ['marathi', 'lavani', 'natyageet'] },
  { language: 'Japanese', keywords: ['japanese', 'j-pop', 'jpop', 'anime', 'city pop', 'shibuya'], scriptRegex: /[\u3040-\u30FF]/ },
  { language: 'Korean', keywords: ['korean', 'k-pop', 'kpop', 'k-indie'], scriptRegex: /[\uAC00-\uD7AF]/ },
  { language: 'Spanish', keywords: ['spanish', 'latin', 'flamenco', 'reggaeton', 'bossa'] },
  { language: 'French', keywords: ['french', 'chanson'] },
  { language: 'English', keywords: ['english', 'western', 'hollywood'] },
];

const GENRE_RULES: Array<{ genre: string; keywords: string[] }> = [
  { genre: 'Rabindra Sangeet', keywords: ['rabindra', 'tagore', 'rabindrasangeet'] },
  { genre: 'Indian Classical', keywords: ['classical', 'raga', 'sitar', 'flute', 'bansuri', 'santoor', 'sarod', 'tabla', 'hindustani', 'carnatic'] },
  { genre: 'Acoustic', keywords: ['acoustic', 'unplugged', 'folk', 'guitar', 'piano', 'gentle', 'soft'] },
  { genre: 'Lo-Fi', keywords: ['lo-fi', 'lofi', 'chillhop', 'beats to study', 'study beats'] },
  { genre: 'Ambient', keywords: ['ambient', 'meditation', 'drone', 'sleep', 'spa', 'nature', 'rain'] },
  { genre: 'Indie', keywords: ['indie', 'alternative', 'dream pop'] },
  { genre: 'Bollywood', keywords: ['bollywood', 'filmi'] },
  { genre: 'Jazz', keywords: ['jazz', 'blues', 'soul'] },
  { genre: 'Electronic', keywords: ['electronic', 'edm', 'synthwave', 'house', 'workout', 'gym', 'cardio'] },
  { genre: 'Pop', keywords: ['pop', 'upbeat', 'happy', 'morning', 'cheerful'] },
  { genre: 'Rock', keywords: ['rock', 'metal', 'punk'] },
];

const CONTEXT_RULES: Array<{ context: string; keywords: string[] }> = [
  { context: 'Workout & Movement', keywords: ['workout', 'gym', 'run', 'running', 'exercise', 'cardio', 'training'] },
  { context: 'Studying & Focus', keywords: ['study', 'studying', 'focus', 'homework', 'exam', 'coding', 'reading', 'deep work'] },
  { context: 'Morning Routine', keywords: ['morning', 'sunrise', 'wake up', 'coffee', 'fresh'] },
  { context: 'Relaxation & Rest', keywords: ['relax', 'relaxing', 'relaxation', 'rest', 'sleep', 'bedtime', 'unwind', 'calm down'] },
  { context: 'Evening & Reflection', keywords: ['night', 'midnight', 'rain', 'lonely', 'alone', 'reflect', 'reflection'] },
];

const ARTIST_SPELLING_CANONICAL: Array<{ variants: string[]; canonical: string }> = [
  { variants: ['arjit singh', 'arijeet singh', 'arijit sing', 'arjeet singh'], canonical: 'Arijit Singh' },
  { variants: ['sreya ghosal', 'shreya ghosal', 'sreya ghoshal'], canonical: 'Shreya Ghoshal' },
  { variants: ['anupom roy', 'anupam roi'], canonical: 'Anupam Roy' },
  { variants: ['kishor kumar', 'kishore kumer'], canonical: 'Kishore Kumar' },
  { variants: ['lata mangeskar', 'lata mangeshker'], canonical: 'Lata Mangeshkar' },
  { variants: ['kumar sanu', 'kumaar sanu'], canonical: 'Kumar Sanu' },
  { variants: ['alka yagnik', 'alka yagnick'], canonical: 'Alka Yagnik' },
  { variants: ['udit narayan', 'udit narain'], canonical: 'Udit Narayan' },
  { variants: ['sonu nigam', 'sonu nigham'], canonical: 'Sonu Nigam' },
  { variants: ['ar rahman', 'a r rahman', 'a.r. rahman', 'rehman'], canonical: 'A. R. Rahman' },
  { variants: ['rupam islam', 'rupom islam'], canonical: 'Rupam Islam' },
  { variants: ['nachiketa', 'nachiketa chakraborty'], canonical: 'Nachiketa' },
  { variants: ['fossils'], canonical: 'Fossils' },
];

function containsKeyword(text: string, kw: string): boolean {
  const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`\\b${escaped}\\b`, 'i').test(text);
}

export function normalizeQueryText(raw: string): string {
  return (raw || '')
    .normalize('NFC')
    .replace(/[“”„]/g, '"')
    .replace(/[‘’`]/g, "'")
    .replace(/[—–−]/g, '-')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeArtistSpelling(name: string): string {
  const cleaned = name
    .replace(/['’]s\b/gi, '')
    .replace(/-er\b/gi, '')
    .replace(/\s+/g, ' ')
    .trim();
  const lower = cleaned.toLowerCase();

  for (const entry of ARTIST_SPELLING_CANONICAL) {
    if (entry.variants.includes(lower)) {
      return entry.canonical;
    }
  }
  return cleaned;
}

function extractArtistFromQuery(normalized: string): string {
  const possessiveMatch = normalized.match(
    /(?:^|[\s,])([A-Za-z][A-Za-z.\s]{1,36}?)(?:-er|\s+er|'s)\s+(?:bangla|bengali|hindi|english|punjabi|tamil|telugu|gaan|gaana|song|songs|music|track|tracks|hits)\b/i
  );
  if (possessiveMatch?.[1]) {
    const candidate = possessiveMatch[1]
      .replace(/^(recommend|suggest|play|find|give me|some|peaceful|uplifting|sad|cheerful|best)\s+/i, '')
      .trim();
    if (candidate.length >= 2) {
      return normalizeArtistSpelling(candidate);
    }
  }

  const byMatch = normalized.match(
    /\b(?:by|sung by|from artist|of artist|songs of|tracks of)\s+([A-Za-z][A-Za-z.\s]{1,40}?)(?=\s+(?:in|from|during|for|without|no|not|and|with|released|songs?|music|tracks?|gaan|please|$)|[.,!?]|$)/i
  );
  if (byMatch?.[1]) {
    const candidate = byMatch[1].trim();
    if (
      candidate.length >= 2 &&
      !/^(the\s+)?(19[5-9]0|20[0-2]0|[5-9]0)s?$/i.test(candidate) &&
      !/^(studying|morning|workout|relaxation|me|us)$/i.test(candidate)
    ) {
      return normalizeArtistSpelling(candidate);
    }
  }

  const lower = normalized.toLowerCase();
  for (const entry of ARTIST_SPELLING_CANONICAL) {
    if (containsKeyword(lower, entry.canonical.toLowerCase())) {
      return entry.canonical;
    }
    if (entry.variants.some((v) => containsKeyword(lower, v))) {
      return entry.canonical;
    }
  }

  return '';
}

function extractEraFromQuery(normalized: string): EraConstraint | undefined {
  const fourDigit = normalized.match(/\b(19[5-9]0|20[0-2]0)'?s?\b/i);
  if (fourDigit?.[1]) {
    const startYear = Number(fourDigit[1]);
    return { label: `${startYear}s`, startYear, endYear: startYear + 9 };
  }

  const twoDigit = normalized.match(/\b([5-9]0)'?s\b/i);
  if (twoDigit?.[1]) {
    const startYear = 1900 + Number(twoDigit[1]);
    return { label: `${startYear}s`, startYear, endYear: startYear + 9 };
  }

  return undefined;
}

function extractExclusions(normalized: string): string[] {
  const exclusions: string[] = [];
  const pat = /\b(?:without|no|exclude|excluding|not)\s+(remixes?|lofi|lo-fi|vocals?|lyrics?|sad|melancholic|electronic|edm|metal|rap)\b/gi;
  let m: RegExpExecArray | null;
  while ((m = pat.exec(normalized)) !== null) {
    if (m[1]) {
      const normalizedExcl = m[1]
        .toLowerCase()
        .replace(/(x|ch|sh|ss)es$/, '$1')
        .replace(/s$/, '');
      exclusions.push(normalizedExcl);
    }
  }
  return Array.from(new Set(exclusions));
}

function extractRequestedSongTitle(normalized: string): string | undefined {
  const quoted = normalized.match(/"([^"]{2,60})"/);
  if (quoted?.[1]) return quoted[1].trim();
  const named = normalized.match(
    /\b(?:song|track)\s+(?:called|named|titled)\s+([A-Za-z0-9\s]{2,50}?)(?=\s+(?:by|in|from)|[.,!?]|$)/i
  );
  return named?.[1]?.trim();
}

function detectIntentAction(normalized: string): { action: IntentAction; targetToolRoute?: string } {
  const lower = normalized.toLowerCase();

  if (/\b(alankar|sargam|tanpura|taal|tabla|practi[cs]e)\b/.test(lower)) {
    return { action: 'open_tool', targetToolRoute: '/practice' };
  }
  if (/\b(open.*studio|ai music studio|music studio)\b/.test(lower)) {
    return { action: 'open_tool', targetToolRoute: '/studio' };
  }
  if (/\b(play.*selected|resume track|play my track)\b/.test(lower)) {
    return { action: 'play_existing' };
  }
  if (
    (/\b(create|generate|compose)\b.*\b(track|music|song|instrumental)\b/.test(lower) ||
      /\boriginal\s+(instrumental|track|song|music)\b/.test(lower)) &&
    !/\b(recommend|suggest|find)\b/.test(lower)
  ) {
    return { action: 'generate_original' };
  }
  return { action: 'recommend' };
}

export function extractMusicPreferences(input: PreferenceExtractionInput): ExtractedMusicPreferences {
  const rawQuery = (input.query || '').trim();
  const normalizedQuery = normalizeQueryText(rawQuery);
  const qLower = normalizedQuery.toLowerCase();
  const inferredTags: Array<{ label: string; source: 'explicit' | 'inferred' }> = [];

  const { action: intentAction, targetToolRoute } = detectIntentAction(normalizedQuery);
  const era = extractEraFromQuery(normalizedQuery);
  const exclusions = extractExclusions(normalizedQuery);
  const requestedSongTitle = extractRequestedSongTitle(normalizedQuery);

  const detectedLanguages: string[] = [];
  for (const rule of LANGUAGE_RULES) {
    const matchedKeyword = rule.keywords.some((kw) => containsKeyword(qLower, kw));
    const matchedScript = rule.scriptRegex ? rule.scriptRegex.test(normalizedQuery) : false;
    if (matchedKeyword || matchedScript) {
      detectedLanguages.push(rule.language);
    }
  }

  const explicitLang = (input.explicitLanguage || '').trim();
  const requestedLanguages: string[] = [];
  if (explicitLang && explicitLang !== 'Any') {
    requestedLanguages.push(explicitLang);
    inferredTags.push({ label: `Language: ${explicitLang}`, source: 'explicit' });
    for (const lang of detectedLanguages) {
      if (lang !== explicitLang) requestedLanguages.push(lang);
    }
  } else {
    for (const lang of detectedLanguages) {
      requestedLanguages.push(lang);
      inferredTags.push({ label: `Language: ${lang}`, source: 'inferred' });
    }
  }

  const language = requestedLanguages[0] || 'Any';
  const strictLanguageMatch = requestedLanguages.length > 0;

  if (era) {
    inferredTags.push({ label: `Era: ${era.label}`, source: 'inferred' });
  }

  const instrumentalOnly =
    Boolean(input.instrumentalOnly) ||
    exclusions.includes('vocal') ||
    exclusions.includes('lyric') ||
    /\b(instrumental|no vocals|without lyrics|pure music|piano solo|flute solo|bansuri|lo-?fi beats)\b/i.test(qLower);
  if (instrumentalOnly) {
    inferredTags.push({
      label: 'Instrumental',
      source: input.instrumentalOnly ? 'explicit' : 'inferred',
    });
  }

  let listeningContext = (input.explicitContext || '').trim();
  if (listeningContext && listeningContext !== 'General') {
    inferredTags.push({ label: `Context: ${listeningContext}`, source: 'explicit' });
  } else {
    const matchedCtx = CONTEXT_RULES.find((rule) =>
      rule.keywords.some((kw) => containsKeyword(qLower, kw))
    );
    listeningContext = matchedCtx ? matchedCtx.context : 'General Listening';
    if (matchedCtx) {
      inferredTags.push({ label: `Context: ${listeningContext}`, source: 'inferred' });
    }
  }

  let moodLabel = (input.explicitMood || '').trim();
  let desiredVibe: ExtractedMusicPreferences['desiredVibe'] = 'balanced';
  const moodSourceText = `${moodLabel} ${qLower}`.toLowerCase();

  if (/\b(peaceful|calm|relax|relaxing|relaxation|soothing|serene|sleep|meditat)\b/.test(moodSourceText)) {
    desiredVibe = 'calming';
    if (!moodLabel) moodLabel = 'Peaceful & Calm';
  } else if (/\b(lonely|comfort|comforting|warm|gentle|hug|hope|hopeful)\b/.test(moodSourceText)) {
    desiredVibe = 'comforting';
    if (!moodLabel) moodLabel = 'Comforting & Warm';
  } else if (/\b(uplift|uplifting|happy|joy|cheerful|bright|morning|positive)\b/.test(moodSourceText)) {
    desiredVibe = 'uplifting';
    if (!moodLabel) moodLabel = 'Uplifting & Bright';
  } else if (/\b(energetic|energy|workout|gym|hype|fast|pump|running|dance)\b/.test(moodSourceText)) {
    desiredVibe = 'energetic';
    if (!moodLabel) moodLabel = 'Energetic & Driving';
  } else if (/\b(sad|melanchol|reflective|heartbreak|nostalg)\b/.test(moodSourceText)) {
    desiredVibe = 'melancholic';
    if (!moodLabel) moodLabel = 'Melancholic & Reflective';
  } else if (/\b(study|studying|focus|concentrat|deep work)\b/.test(moodSourceText)) {
    desiredVibe = 'focused';
    if (!moodLabel) moodLabel = 'Focused & Steady';
  } else if (!moodLabel) {
    moodLabel = 'Balanced Discovery';
  }

  inferredTags.push({
    label: `Mood: ${moodLabel}`,
    source: input.explicitMood ? 'explicit' : 'inferred',
  });

  let genre = (input.explicitGenre || '').trim();
  if (genre && genre !== 'Any') {
    inferredTags.push({ label: `Genre: ${genre}`, source: 'explicit' });
  } else {
    const matchedGenre = GENRE_RULES.find((rule) =>
      rule.keywords.some((kw) => containsKeyword(qLower, kw))
    );
    if (matchedGenre) {
      genre = matchedGenre.genre;
      inferredTags.push({ label: `Genre: ${genre}`, source: 'inferred' });
    } else if (desiredVibe === 'calming' || desiredVibe === 'focused') {
      genre = instrumentalOnly ? 'Ambient' : 'Acoustic';
      inferredTags.push({ label: `Genre: ${genre}`, source: 'inferred' });
    } else if (desiredVibe === 'energetic') {
      genre = 'Pop / Electronic';
      inferredTags.push({ label: `Genre: ${genre}`, source: 'inferred' });
    } else {
      genre = 'Any';
    }
  }

  let tempo: TempoPreference = input.explicitTempo || 'any';
  let energy: EnergyPreference = 'any';

  if (tempo === 'any') {
    if (desiredVibe === 'calming' || desiredVibe === 'comforting' || desiredVibe === 'melancholic') {
      tempo = 'slow';
      energy = 'low';
    } else if (desiredVibe === 'energetic') {
      tempo = 'upbeat';
      energy = 'high';
    } else if (desiredVibe === 'uplifting' || desiredVibe === 'focused') {
      tempo = 'medium';
      energy = 'moderate';
    }
  } else {
    energy = tempo === 'slow' ? 'low' : tempo === 'upbeat' ? 'high' : 'moderate';
  }

  const explicitArtistTrimmed = (input.explicitArtist || '').trim();
  const preferredArtist = explicitArtistTrimmed
    ? normalizeArtistSpelling(explicitArtistTrimmed)
    : extractArtistFromQuery(normalizedQuery);

  if (preferredArtist) {
    inferredTags.push({
      label: `Artist: ${preferredArtist}`,
      source: explicitArtistTrimmed ? 'explicit' : 'inferred',
    });
  }

  if (exclusions.length > 0) {
    inferredTags.push({ label: `Exclude: ${exclusions.join(', ')}`, source: 'inferred' });
  }

  const searchTerms: string[] = [];

  if (preferredArtist) {
    if (requestedLanguages.length > 0) {
      for (const reqLang of requestedLanguages.slice(0, 2)) {
        searchTerms.push(`${preferredArtist} ${reqLang}`);
        if (reqLang === 'Bengali') {
          searchTerms.push(`${preferredArtist} Bangla`);
        }
      }
    }
    if (requestedSongTitle) {
      searchTerms.push(`${requestedSongTitle} ${preferredArtist}`);
    }
    if (genre !== 'Any') {
      searchTerms.push(`${preferredArtist} ${genre}`);
    }
    if (!searchTerms.length) {
      searchTerms.push(preferredArtist);
    }
  } else if (requestedSongTitle) {
    searchTerms.push(requestedSongTitle);
  }

  if (!preferredArtist) {
    if (era && language === 'Hindi') {
      searchTerms.push(`${era.label} bollywood hits`);
      searchTerms.push(`${era.label} hindi`);
    } else if (era && language !== 'Any') {
      searchTerms.push(`${era.label} ${language} hits`);
    } else if (language === 'Bengali') {
      if (desiredVibe === 'calming' || desiredVibe === 'focused' || instrumentalOnly) {
        searchTerms.push('rabindra sangeet peaceful');
        searchTerms.push('bengali calm acoustic');
      } else if (desiredVibe === 'uplifting') {
        searchTerms.push('bengali uplifting song');
      } else {
        searchTerms.push('bengali acoustic song');
      }
    } else if (language === 'Hindi') {
      if (desiredVibe === 'uplifting') {
        searchTerms.push('hindi bollywood morning');
        searchTerms.push('hindi feel good bollywood');
      } else if (desiredVibe === 'calming' || desiredVibe === 'comforting') {
        searchTerms.push('hindi acoustic soothing');
        searchTerms.push('hindi peaceful sufi');
      } else if (desiredVibe === 'energetic') {
        searchTerms.push('hindi workout bollywood');
      } else {
        searchTerms.push('hindi acoustic indie');
      }
    }
  }

  const strippedQuery = normalizedQuery
    .replace(
      /\b(i want|please|recommend|find|suggest|give me|some|songs?|music|tracks?|gaan|gaana|koro|daao|sunao|for my|while|i feel|would like|something|create a|make a|from the)\b/gi,
      ' '
    )
    .replace(/\s+/g, ' ')
    .trim();

  if (searchTerms.length === 0 && strippedQuery.length >= 3) {
    searchTerms.push(strippedQuery);
  }

  const attributeQuery = [
    language !== 'Any' ? language : '',
    genre !== 'Any' ? genre : '',
    desiredVibe !== 'balanced' ? desiredVibe : '',
    instrumentalOnly ? 'instrumental' : '',
  ]
    .filter(Boolean)
    .join(' ')
    .trim();

  if (attributeQuery && searchTerms.length < 2 && !searchTerms.includes(attributeQuery)) {
    searchTerms.push(attributeQuery);
  }

  if (searchTerms.length === 0) {
    searchTerms.push('peaceful acoustic instrumental');
  }

  return {
    rawQuery,
    normalizedQuery,
    intentAction,
    targetToolRoute,
    moodLabel,
    desiredVibe,
    language,
    requestedLanguages,
    strictLanguageMatch,
    genre,
    tempo,
    energy,
    listeningContext,
    preferredArtist,
    requestedSongTitle,
    era,
    exclusions,
    instrumentalOnly,
    searchTerms: Array.from(new Set(searchTerms)).slice(0, 3),
    inferredTags,
  };
}
