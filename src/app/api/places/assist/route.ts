import { NextRequest, NextResponse } from 'next/server';
import { generateGeminiJson, getGeminiApiKey } from '@/lib/gemini';

export const dynamic = 'force-dynamic';

/**
 * Uses Gemini strictly for intent extraction & practical guidance when searching for
 * singing classes / music academies — NEVER invents places, phone numbers, fees, or ratings.
 */
export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as {
    naturalQuery?: string;
    location?: string;
    preference?: string;
  };

  const naturalQuery = (body.naturalQuery || '').trim().slice(0, 300);
  if (!naturalQuery && !body.location?.trim()) {
    return NextResponse.json(
      { ok: false, error: 'Describe what kind of singing class or location you are looking for.' },
      { status: 400 }
    );
  }

  if (!getGeminiApiKey()) {
    return NextResponse.json({
      ok: true,
      provider: 'heuristic',
      extractedLocation: body.location?.trim() || naturalQuery,
      suggestedPreference: body.preference || 'all',
      searchAdvice:
        'Search using your neighbourhood or city name and contact listed academies directly to confirm batch timings, teacher credentials, and current tuition fees.',
    });
  }

  const prompt = `A user wants to find singing classes or a music academy:
Request: "${naturalQuery || 'General singing class search'}"
Manual location field: "${body.location || ''}"
Selected preference id: "${body.preference || 'all'}"

Return strict JSON:
{
  "extractedLocation": "city, locality, or neighbourhood extracted from request or manual field (empty string if none mentioned)",
  "suggestedPreference": "one of: all | beginner | classical | contemporary | coaching",
  "googlePlacesQuery": "clean factual search phrase like 'Hindustani classical singing classes' without inventing business names",
  "searchAdvice": "2 concise practical tips (e.g., questions to ask an academy about demo classes, batch size, and vocal fundamentals). NEVER invent specific school names, fees, ratings, or phone numbers."
}`;

  const res = await generateGeminiJson<{
    extractedLocation?: string;
    suggestedPreference?: string;
    googlePlacesQuery?: string;
    searchAdvice?: string;
  }>({
    systemInstruction:
      'You are a structured music-education search helper. Extract location and singing style intent accurately. Never fabricate academy names, reviews, fees, addresses, or "best" rankings.',
    prompt,
    temperature: 0.2,
    maxOutputTokens: 700,
    timeoutMs: 12000,
  });

  if (!res.ok || !res.data) {
    return NextResponse.json({
      ok: true,
      provider: 'fallback',
      extractedLocation: body.location?.trim() || '',
      suggestedPreference: body.preference || 'all',
      searchAdvice:
        'Use your city or area name to search verified local map listings, and call or visit the official website before enrolling.',
    });
  }

  const allowedPrefs = new Set(['all', 'beginner', 'classical', 'contemporary', 'coaching']);
  const suggestedPref = allowedPrefs.has(res.data.suggestedPreference || '')
    ? res.data.suggestedPreference
    : body.preference || 'all';

  return NextResponse.json({
    ok: true,
    provider: 'gemini',
    modelUsed: res.modelUsed,
    extractedLocation: res.data.extractedLocation?.trim() || body.location?.trim() || '',
    suggestedPreference: suggestedPref,
    googlePlacesQuery: res.data.googlePlacesQuery?.trim() || undefined,
    searchAdvice:
      res.data.searchAdvice?.trim() ||
      'Contact academies directly to confirm trial lessons, vocal trainer background, and current fees.',
  });
}
