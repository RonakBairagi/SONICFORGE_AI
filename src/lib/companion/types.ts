export type SafetyTier = 'standard' | 'supportive' | 'crisis';

export interface HelplineResource {
  id: string;
  country: string;
  name: string;
  phone: string;
  alternatePhone?: string;
  availability: string;
  description: string;
  officialSourceUrl: string;
}

export interface SafetyAssessment {
  tier: SafetyTier;
  acknowledgedMessage: string;
  wellbeingSuggestions: string[];
  helplines: HelplineResource[];
  emergencyNotice?: string;
  disclaimer: string;
  prioritizeCrisisHelp: boolean;
  allowMusicDiscovery: boolean;
  allowSadMusicChoice: boolean;
}

export type TempoPreference = 'slow' | 'medium' | 'upbeat' | 'any';
export type EnergyPreference = 'low' | 'moderate' | 'high' | 'any';
export type IntentAction =
  | 'recommend'
  | 'play_existing'
  | 'generate_original'
  | 'open_tool'
  | 'support_only';

export interface EraConstraint {
  label: string;
  startYear: number;
  endYear: number;
}

export interface ExtractedMusicPreferences {
  rawQuery: string;
  normalizedQuery: string;
  intentAction: IntentAction;
  targetToolRoute?: string;
  moodLabel: string;
  desiredVibe: 'calming' | 'comforting' | 'uplifting' | 'energetic' | 'melancholic' | 'focused' | 'balanced';
  language: string;
  requestedLanguages: string[];
  strictLanguageMatch: boolean;
  genre: string;
  tempo: TempoPreference;
  energy: EnergyPreference;
  listeningContext: string;
  preferredArtist: string;
  requestedSongTitle?: string;
  era?: EraConstraint;
  exclusions: string[];
  instrumentalOnly: boolean;
  searchTerms: string[];
  inferredTags: Array<{ label: string; source: 'explicit' | 'inferred' }>;
}

export type CatalogProviderName = 'itunes' | 'musicbrainz' | 'spotify';

export interface CatalogTrack {
  id: string;
  provider: CatalogProviderName;
  providerTrackId: string;
  isrc?: string;
  mbid?: string;
  title: string;
  artist: string;
  album?: string;
  releaseYear?: number;
  languageTag?: string;
  languageConfidence: 'explicit' | 'provider_metadata' | 'inferred';
  genre: string;
  moodTags: string[];
  moodTagsSource: 'provider_metadata' | 'inferred';
  durationMs?: number;
  artworkUrl?: string;
  previewUrl?: string | null;
  playbackAvailable: boolean;
  authorizedUrl: string;
  authorizedDestinationLabel: string;
  attributedSources: CatalogProviderName[];
}

export interface RankedRecommendation extends CatalogTrack {
  score: number;
  scoreBreakdown: {
    moodMatch: number;
    languageMatch: number;
    genreMatch: number;
    artistMatch: number;
    playbackBonus: number;
    feedbackAdjustment: number;
    discoveryBonus: number;
  };
  explanation: string;
}

export interface ValidationSummary {
  passedHardConstraints: boolean;
  filteredOutCount: number;
  verifiedMatchCount: number;
  unverifiedNotice?: string;
}

export interface ProviderQueryStatus {
  provider: CatalogProviderName;
  status: 'ok' | 'rate_limited' | 'unconfigured' | 'error';
  resultCount: number;
  message?: string;
}

export type CompanionFeedbackType = 'helped' | 'not_quite_right' | 'try_different';

export interface CompanionFeedbackEntry {
  id: string;
  userId: string;
  trackId: string;
  trackTitle: string;
  artist: string;
  genre: string;
  languageTag?: string;
  moodLabel: string;
  feedback: CompanionFeedbackType;
  createdAt: number;
}

export interface CompanionPreferencesProfile {
  userId: string;
  savePreferencesOptIn: boolean;
  preferredLanguages: string[];
  preferredGenres: string[];
  preferredArtists: string[];
  defaultMood: string;
  defaultTempo: TempoPreference;
  updatedAt: number;
}
