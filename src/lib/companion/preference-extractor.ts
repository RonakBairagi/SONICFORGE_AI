import type {
  EnergyPreference,
  ExtractedMusicPreferences,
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

const LANGUAGE_RULES: Array<{ language: string; keywords: string[] }> = [
  { language: 'Bengali', keywords: ['bengali', 'bangla', 'rabindra', 'rabindrasangeet', 'nazrul', 'kolkata', 'baul', 'adhunik'] },
  { language: 'Hindi', keywords: ['hindi', 'bollywood', 'hindustani', 'ghazal', 'sufi', 'desi'] },
  { language: 'Punjabi', keywords: ['punjabi', 'bhangra', 'gurbani'] },
  { language: 'Tamil', keywords: ['tamil', 'kollywood', 'carnatic'] },
  { language: 'Telugu', keywords: ['telugu', 'tollywood'] },
  { language: 'Marathi', keywords: ['marathi', 'lavani', 'natyageet'] },
  { language: 'Japanese', keywords: ['japanese', 'j-pop', 'jpop', 'anime', 'city pop', 'shibuya'] },
  { language: 'Korean', keywords: ['korean', 'k-pop', 'kpop', 'k-indie'] },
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
  { genre: 'Pop', keywords: ['pop', 'upbeat', 'happy', 'morning'] },
  { genre: 'Rock', keywords: ['rock', 'metal', 'punk'] },
];

const CONTEXT_RULES: Array<{ context: string; keywords: string[] }> = [
  { context: 'Workout & Movement', keywords: ['workout', 'gym', 'run', 'running', 'exercise', 'cardio', 'training'] },
  { context: 'Studying & Focus', keywords: ['study', 'studying', 'focus', 'homework', 'exam', 'coding', 'reading', 'deep work'] },
  { context: 'Morning Routine', keywords: ['morning', 'sunrise', 'wake up', 'coffee', 'fresh'] },
  { context: 'Relaxation & Rest', keywords: ['relax', 'relaxing', 'relaxation', 'rest', 'sleep', 'bedtime', 'unwind', 'calm down'] },
  { context: 'Evening & Reflection', keywords: ['night', 'midnight', 'rain', 'lonely', 'alone', 'reflect', 'reflection'] },
];

function containsKeyword(text: string, kw: string): boolean {
  const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`\\b${escaped}\\b`, 'i').test(text);
}

export function extractMusicPreferences(input: PreferenceExtractionInput): ExtractedMusicPreferences {
  const query = (input.query || '').trim();
  const qLower = query.toLowerCase();
  const inferredTags: Array<{ label: string; source: 'explicit' | 'inferred' }> = [];

  // 1. Language (explicit selector always wins)
  let language = (input.explicitLanguage || '').trim();
  if (language && language !== 'Any') {
    inferredTags.push({ label: `Language: ${language}`, source: 'explicit' });
  } else {
    const matchedLang = LANGUAGE_RULES.find((rule) =>
      rule.keywords.some((kw) => containsKeyword(qLower, kw))
    );
    if (matchedLang) {
      language = matchedLang.language;
      inferredTags.push({ label: `Language: ${language}`, source: 'inferred' });
    } else {
      language = 'Any';
    }
  }

  // 2. Instrumental preference
  const instrumentalOnly =
    Boolean(input.instrumentalOnly) ||
    /\b(instrumental|no vocals|without lyrics|pure music|piano solo|flute solo|bansuri|lo-?fi beats)\b/i.test(qLower);
  if (instrumentalOnly) {
    inferredTags.push({
      label: 'Instrumental',
      source: input.instrumentalOnly ? 'explicit' : 'inferred',
    });
  }

  // 3. Context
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

  // 4. Mood / Desired Vibe (user-selected preference only, never clinical)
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

  // 5. Genre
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

  // 6. Tempo & Energy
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

  const preferredArtist = (input.explicitArtist || '').trim();

  // 7. Build clean multi-query search terms for real catalogues
  const searchTerms: string[] = [];
  if (preferredArtist) {
    searchTerms.push(
      [preferredArtist, language !== 'Any' ? language : '', genre !== 'Any' ? genre : '']
        .filter(Boolean)
        .join(' ')
        .trim()
    );
  }

  // Targeted regional & mood query combinations so Bengali/Hindi/global songs return genuine results
  if (language === 'Bengali') {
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

  // Clean natural query without conversational filler words
  const strippedQuery = query
    .replace(/\b(i want|please|recommend|find|suggest|give me|some|songs?|music|tracks?|for my|while|i feel|would like|something|create a|make a)\b/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (strippedQuery.length >= 3) {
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

  if (attributeQuery && !searchTerms.includes(attributeQuery)) {
    searchTerms.push(attributeQuery);
  }

  if (searchTerms.length === 0) {
    searchTerms.push('peaceful acoustic instrumental');
  }

  return {
    rawQuery: query,
    moodLabel,
    desiredVibe,
    language,
    genre,
    tempo,
    energy,
    listeningContext,
    preferredArtist,
    instrumentalOnly,
    searchTerms: Array.from(new Set(searchTerms)).slice(0, 3),
    inferredTags,
  };
}
