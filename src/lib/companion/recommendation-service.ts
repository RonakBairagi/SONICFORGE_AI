import { assessSafetyAndSupport } from './wellbeing-safety';
import { extractMusicPreferences } from './preference-extractor';
import { searchGlobalCatalog } from './catalog-providers';
import { validateAndRankCatalogTracks } from './ranker';
import type {
  CompanionFeedbackEntry,
  ExtractedMusicPreferences,
  ProviderQueryStatus,
  RankedRecommendation,
  SafetyAssessment,
  TempoPreference,
  ValidationSummary,
} from './types';

export interface CompanionRecommendationRequest {
  query: string;
  mood?: string;
  language?: string;
  genre?: string;
  tempo?: TempoPreference;
  listeningContext?: string;
  preferredArtist?: string;
  instrumentalOnly?: boolean;
  feedbackHistory?: CompanionFeedbackEntry[];
  limit?: number;
}

export interface CompanionRecommendationResult {
  safety: SafetyAssessment;
  preferences: ExtractedMusicPreferences | null;
  recommendations: RankedRecommendation[];
  validation: ValidationSummary | null;
  providerStatuses: ProviderQueryStatus[];
}

/**
 * Shared reusable recommendation service used by both the Wellbeing Companion and SonicPod.
 * Preserves explicit language/artist/era constraints across every stage.
 */
export async function runSharedRecommendationService(
  input: CompanionRecommendationRequest
): Promise<CompanionRecommendationResult> {
  const safety = assessSafetyAndSupport(input.query, input.mood);
  if (safety.prioritizeCrisisHelp) {
    return {
      safety,
      preferences: null,
      recommendations: [],
      validation: null,
      providerStatuses: [],
    };
  }

  const preferences = extractMusicPreferences({
    query: input.query,
    explicitMood: input.mood,
    explicitLanguage: input.language,
    explicitGenre: input.genre,
    explicitTempo: input.tempo,
    explicitContext: input.listeningContext,
    explicitArtist: input.preferredArtist,
    instrumentalOnly: input.instrumentalOnly,
  });

  const { tracks, providerStatuses } = await searchGlobalCatalog(preferences);
  const { recommendations, validation } = validateAndRankCatalogTracks(
    tracks,
    preferences,
    input.feedbackHistory || []
  );

  return {
    safety,
    preferences,
    recommendations: recommendations.slice(0, input.limit || 12),
    validation,
    providerStatuses,
  };
}
