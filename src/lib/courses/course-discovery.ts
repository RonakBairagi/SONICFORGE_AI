/**
 * Dynamic Gemini-guided Music Course Explorer & Live Retrieval Adapter
 *
 * Architecture:
 * 1. Gemini interprets natural-language learner intent into structured search parameters
 *    (topic, level, online/in-person intent, location, academic & curriculum queries).
 * 2. Live retrieval adapters query real external APIs:
 *    - MIT Open Learning Public API (university courses, OpenCourseWare, MITx)
 *    - YouTube Data API v3 Playlists (structured multi-lesson courses across instruments/DAWs)
 *    - OpenStreetMap Nominatim + Overpass (real local music schools/academies when in-person or location requested)
 * 3. Returned records preserve original verified URLs, source names, retrieval dates, and factual fees
 *    ("Fee not found in source" when omitted — never fabricated).
 * 4. Curated starter directory entries are strictly separated and labelled as fallback references.
 */

import { generateGeminiJson, getGeminiApiKey } from '@/lib/gemini';
import { findNearbyPlaces } from '@/lib/places/local-discovery';

export type CourseFormat = 'Online' | 'In-person' | 'Hybrid';
export type CourseOriginType = 'live_retrieval' | 'starter_fallback';

export interface DiscoveredCourseItem {
  id: string;
  title: string;
  institution: string;
  shortDescription: string;
  category: string;
  learningLevel: string;
  format: CourseFormat;
  location: string;
  duration: string;
  fees: string;
  officialUrl: string;
  sourceName: string;
  originType: CourseOriginType;
  retrievalDate: string;
  aiNote?: string;
}

export interface InterpretedCourseIntent {
  topic: string;
  level: 'Beginner' | 'Intermediate' | 'Advanced' | 'Any';
  deliveryIntent: 'Online' | 'In-person' | 'Both';
  location: string | null;
  mitSearchQuery: string;
  playlistSearchQuery: string;
  shouldSearchAcademic: boolean;
  shouldSearchLocalAcademies: boolean;
}

export interface CourseDiscoveryResponse {
  success: boolean;
  queryUsed: string;
  interpretedIntent: InterpretedCourseIntent;
  geminiStatus: 'active' | 'unavailable' | 'error';
  geminiModel?: string;
  geminiError?: string;
  aiSummary?: string;
  courses: DiscoveredCourseItem[];
  liveSourcesQueried: string[];
  retrievalWarnings: string[];
  fallbackUsed: boolean;
  directoryScopeNotice: string;
  externalDirectoryLinks: Array<{ label: string; url: string }>;
}

const STARTER_CHECKED_DATE = '2026-12-25';

export const VERIFIED_STARTER_DIRECTORY: DiscoveredCourseItem[] = [
  {
    id: 'starter-swayam-hindustani',
    title: 'SWAYAM / NPTEL Performing Arts & Music Courses Directory',
    institution: 'SWAYAM (Ministry of Education, Government of India)',
    shortDescription:
      'National open MOOC portal hosting Indian classical vocal, performing arts, and humanities courses from Indian universities.',
    category: 'Indian classical music',
    learningLevel: 'Beginner to Intermediate',
    format: 'Online',
    location: 'India (Open Online)',
    duration: '8 – 12 Weeks per semester course',
    fees: 'Course audit free on SWAYAM; verify exam certificate fee on portal.',
    officialUrl: 'https://swayam.gov.in/explorer?category=Arts_and_Humanities',
    sourceName: 'Starter Directory (Fallback)',
    originType: 'starter_fallback',
    retrievalDate: STARTER_CHECKED_DATE,
  },
  {
    id: 'starter-prayag-sangeet',
    title: 'Hindustani Vocal, Harmonium & Tabla Examinations (Prabhakar / Sangeet Pravin)',
    institution: 'Prayag Sangeet Samiti, Prayagraj',
    shortDescription:
      'Graded diploma examination syllabus for Hindustani vocal music, harmonium, sitar, and tabla across affiliated music centres.',
    category: 'Harmonium / Vocal / Tabla',
    learningLevel: 'Beginner to Advanced',
    format: 'Hybrid',
    location: 'India (Affiliated Centres)',
    duration: '1 – 6 Year graded examination levels',
    fees: 'Fee not found in directory; contact Prayag Sangeet Samiti directly.',
    officialUrl: 'https://prayagsangeetsamiti.co.in/',
    sourceName: 'Starter Directory (Fallback)',
    originType: 'starter_fallback',
    retrievalDate: STARTER_CHECKED_DATE,
  },
  {
    id: 'starter-abgmvm',
    title: 'Akhil Bharatiya Gandharva Mahavidyalaya Mandal Curriculum',
    institution: 'Akhil Bharatiya Gandharva Mahavidyalaya Mandal (ABGMVM)',
    shortDescription:
      'Structured graded certification path from Prarambhik to Alankar for vocal, harmonium, and classical instruments.',
    category: 'Indian classical music',
    learningLevel: 'Beginner to Advanced',
    format: 'In-person',
    location: 'India & Affiliated Centres',
    duration: 'Annual graded exam cycle',
    fees: 'Fee not found in directory; verify with affiliated music centre.',
    officialUrl: 'https://abgmvm.org/',
    sourceName: 'Starter Directory (Fallback)',
    originType: 'starter_fallback',
    retrievalDate: STARTER_CHECKED_DATE,
  },
  {
    id: 'starter-coursera-edinburgh',
    title: 'Fundamentals of Music Theory',
    institution: 'The University of Edinburgh (via Coursera)',
    shortDescription:
      'Introductory university-taught course covering pitch, scales, intervals, chords, rhythm, and musical notation.',
    category: 'Music theory',
    learningLevel: 'Beginner',
    format: 'Online',
    location: 'United Kingdom (Online Global)',
    duration: 'Approx. 4 – 5 weeks',
    fees: 'Fee not listed here; check Coursera programme page for current audit/certificate pricing.',
    officialUrl: 'https://www.coursera.org/learn/edinburgh-music-theory',
    sourceName: 'Starter Directory (Fallback)',
    originType: 'starter_fallback',
    retrievalDate: STARTER_CHECKED_DATE,
  },
  {
    id: 'starter-berklee',
    title: 'Berklee Music Production, Songwriting & Audio Engineering',
    institution: 'Berklee Online',
    shortDescription:
      'Structured online classes covering DAW mixing, mastering, songwriting, vocal technique, and music production.',
    category: 'Music production & audio engineering',
    learningLevel: 'Beginner to Advanced',
    format: 'Online',
    location: 'United States (Online Global)',
    duration: '12-Week courses or certificates',
    fees: 'Fee not listed here; verify tuition directly on Berklee Online.',
    officialUrl: 'https://online.berklee.edu/courses',
    sourceName: 'Starter Directory (Fallback)',
    originType: 'starter_fallback',
    retrievalDate: STARTER_CHECKED_DATE,
  },
  {
    id: 'starter-trinity',
    title: 'Graded Music Performance & Theory Examinations',
    institution: 'Trinity College London',
    shortDescription:
      'Internationally recognized graded exams across piano, guitar, vocals, rock & pop, and classical theory.',
    category: 'Western classical & contemporary',
    learningLevel: 'Initial to Grade 8',
    format: 'Hybrid',
    location: 'United Kingdom & Global Exam Centres',
    duration: 'Self-paced preparation per grade',
    fees: 'Fee not listed here; check local Trinity exam centre schedule.',
    officialUrl: 'https://www.trinitycollege.com/qualifications/music',
    sourceName: 'Starter Directory (Fallback)',
    originType: 'starter_fallback',
    retrievalDate: STARTER_CHECKED_DATE,
  },
];

const DISCOVERY_CACHE = new Map<string, { expiresAt: number; payload: CourseDiscoveryResponse }>();

export function isSafeHttpUrl(url?: string | null): boolean {
  if (!url) return false;
  try {
    const u = new URL(url.trim());
    return u.protocol === 'https:' || u.protocol === 'http:';
  } catch {
    return false;
  }
}

function decodeHtmlEntities(input?: string | null): string {
  if (!input) return '';
  return input
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function stripMarkup(input?: string | null, maxLen = 200): string {
  if (!input) return '';
  return decodeHtmlEntities(input)
    .replace(/<[^>]+>/g, ' ')
    .replace(/[#*_`>]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function buildFallbackIntent(
  rawQuery: string,
  category: string,
  delivery: string
): InterpretedCourseIntent {
  const combined = `${rawQuery} ${category !== 'Any' ? category : ''}`.trim() || 'music theory fundamentals';
  const lower = combined.toLowerCase();

  let level: InterpretedCourseIntent['level'] = 'Any';
  if (lower.includes('beginner') || lower.includes('basic') || lower.includes('starter')) {
    level = 'Beginner';
  } else if (lower.includes('intermediate')) {
    level = 'Intermediate';
  } else if (lower.includes('advanced') || lower.includes('professional') || lower.includes('masterclass')) {
    level = 'Advanced';
  }

  let deliveryIntent: InterpretedCourseIntent['deliveryIntent'] = 'Both';
  if (delivery.toLowerCase() === 'online' || lower.includes('online') || lower.includes('mooc')) {
    deliveryIntent = 'Online';
  } else if (delivery.toLowerCase() === 'offline' || lower.includes('in-person') || lower.includes('offline') || lower.includes('academy') || lower.includes('near ')) {
    deliveryIntent = 'In-person';
  }

  const locMatch = combined.match(/\bin\s+([a-zA-Z\s,]{2,35})$/i);
  const location = locMatch ? locMatch[1].trim() : null;

  return {
    topic: combined,
    level,
    deliveryIntent,
    location,
    mitSearchQuery: combined
      .replace(/\b(courses?|classes?|training|lessons?|online|offline|in-person|beginner|intermediate|advanced|for|from|in|with)\b/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim() || 'music',
    playlistSearchQuery: `${combined} full course lessons`,
    shouldSearchAcademic: !/harmonium|tabla|tanpura/i.test(lower),
    shouldSearchLocalAcademies: deliveryIntent === 'In-person' || Boolean(location),
  };
}

async function interpretCourseQueryWithGemini(
  rawQuery: string,
  category: string,
  delivery: string
): Promise<{
  intent: InterpretedCourseIntent;
  status: 'active' | 'unavailable' | 'error';
  model?: string;
  error?: string;
}> {
  const fallback = buildFallbackIntent(rawQuery, category, delivery);
  if (!getGeminiApiKey()) {
    return { intent: fallback, status: 'unavailable' };
  }

  const prompt = `Interpret this music-course discovery request into structured search criteria.
User query: "${rawQuery || '(none — browsing category)'}"
Optional subject filter: "${category || 'Any'}"
Optional format filter: "${delivery || 'Any'}"

Return strict JSON:
{
  "topic": "concise normalized subject e.g. 'harmonium' or 'audio mixing and mastering'",
  "level": "Beginner | Intermediate | Advanced | Any",
  "deliveryIntent": "Online | In-person | Both",
  "location": "specific city/country/region mentioned (e.g. 'India', 'Kolkata'), or null if none",
  "mitSearchQuery": "1-3 broad academic English keywords suitable for MIT OpenCourseWare search (e.g. 'music theory', 'sound', 'composition', 'electronic music')",
  "playlistSearchQuery": "focused educational search query for multi-lesson YouTube courses/playlists (include language/region/instrument if relevant)",
  "shouldSearchAcademic": true or false,
  "shouldSearchLocalAcademies": true or false
}`;

  const res = await generateGeminiJson<Partial<InterpretedCourseIntent>>({
    systemInstruction:
      'You are a music-education query planner. Extract accurate search keywords for university course catalogs, structured curriculum playlists, and local academy directories. Output valid JSON only.',
    prompt,
    temperature: 0.15,
    maxOutputTokens: 500,
    timeoutMs: 10000,
  });

  if (!res.ok || !res.data) {
    return {
      intent: fallback,
      status: 'error',
      error: res.error || 'Gemini query interpretation failed; using normalized keyword fallback.',
    };
  }

  const d = res.data;
  const level =
    d.level === 'Beginner' || d.level === 'Intermediate' || d.level === 'Advanced' || d.level === 'Any'
      ? d.level
      : fallback.level;
  const deliveryIntent =
    d.deliveryIntent === 'Online' || d.deliveryIntent === 'In-person' || d.deliveryIntent === 'Both'
      ? d.deliveryIntent
      : fallback.deliveryIntent;

  return {
    intent: {
      topic: (d.topic || fallback.topic).trim(),
      level,
      deliveryIntent,
      location: typeof d.location === 'string' && d.location.trim() ? d.location.trim() : fallback.location,
      mitSearchQuery: (d.mitSearchQuery || fallback.mitSearchQuery).trim(),
      playlistSearchQuery: (d.playlistSearchQuery || fallback.playlistSearchQuery).trim(),
      shouldSearchAcademic:
        typeof d.shouldSearchAcademic === 'boolean' ? d.shouldSearchAcademic : fallback.shouldSearchAcademic,
      shouldSearchLocalAcademies:
        typeof d.shouldSearchLocalAcademies === 'boolean'
          ? d.shouldSearchLocalAcademies
          : Boolean(d.location || deliveryIntent === 'In-person'),
    },
    status: 'active',
    model: res.modelUsed,
  };
}

interface MitLearnResource {
  title?: string;
  url?: string;
  description?: string;
  offered_by?: { name?: string };
  departments?: Array<{ name?: string }>;
  free?: boolean;
  runs?: Array<{
    level?: Array<{ name?: string }>;
    prices?: Array<string | { amount?: number | string; currency?: string }>;
  }>;
}

async function fetchMitOpenLearningCourses(searchQuery: string): Promise<{
  items: DiscoveredCourseItem[];
  warning?: string;
}> {
  const cleanQ = searchQuery.trim() || 'music';
  try {
    const queryCandidates = [cleanQ];
    if (cleanQ.toLowerCase() !== 'music') {
      queryCandidates.push('music');
    }

    let rawResults: MitLearnResource[] = [];
    for (const candidateQ of queryCandidates) {
      const url = new URL('https://api.learn.mit.edu/api/v1/learning_resources_search/');
      url.searchParams.set('q', candidateQ);
      url.searchParams.set('resource_type', 'course');
      url.searchParams.set('limit', '6');

      const res = await fetch(url.toString(), {
        headers: { 'User-Agent': 'SonicForge-AI/1.0' },
        signal: AbortSignal.timeout(7000),
        cache: 'no-store',
      });

      if (!res.ok) {
        return { items: [], warning: `MIT Open Learning API returned HTTP ${res.status}.` };
      }

      const data = (await res.json()) as { results?: MitLearnResource[] };
      rawResults = data.results || [];
      if (rawResults.length > 0) break;
    }

    const date = todayIso();

    const musicTerms = /\b(music|audio|sound|acoust|harmon|vocal|sing|guitar|piano|compos|synth|rhythm|opera|orchestra|jazz|sonic)\b/i;
    const items: DiscoveredCourseItem[] = [];

    for (const r of rawResults) {
      if (!r.title || !isSafeHttpUrl(r.url)) continue;
      const textCheck = `${r.title} ${r.description || ''} ${(r.departments || []).map((d) => d.name).join(' ')}`;
      if (!musicTerms.test(textCheck)) continue;

      const levels = (r.runs?.[0]?.level || [])
        .map((l) => l.name)
        .filter(Boolean)
        .join(' / ');

      const rawPrice = r.runs?.[0]?.prices?.[0];
      let fees = 'Fee not found in source; verify directly with institution.';
      if (r.free === true) {
        fees = 'Free open courseware (MIT Open Learning listing)';
      } else if (typeof rawPrice === 'string' && rawPrice.trim()) {
        fees = `$${rawPrice.trim()} USD (verify on official course page)`;
      } else if (typeof rawPrice === 'object' && rawPrice?.amount) {
        fees = `${rawPrice.amount} ${rawPrice.currency || 'USD'} (verify on official course page)`;
      }

      items.push({
        id: `mit-${Buffer.from(r.url!).toString('base64').slice(0, 14)}`,
        title: r.title.trim(),
        institution: r.offered_by?.name || 'Massachusetts Institute of Technology (MIT)',
        shortDescription:
          stripMarkup(r.description, 200) ||
          'Open academic course syllabus and materials from MIT Open Learning.',
        category:
          (r.departments || []).map((d) => d.name).filter(Boolean).join(', ') || 'Music & Arts',
        learningLevel: levels || 'University / Open',
        format: 'Online',
        location: 'United States (Open Online)',
        duration: 'Self-paced university course materials',
        fees,
        officialUrl: r.url!.trim(),
        sourceName: 'MIT Open Learning API',
        originType: 'live_retrieval',
        retrievalDate: date,
      });
    }

    return { items };
  } catch (err) {
    return {
      items: [],
      warning: `MIT Open Learning retrieval unavailable: ${
        err instanceof Error ? err.message : 'network error'
      }`,
    };
  }
}

async function fetchYouTubeCoursePlaylists(
  playlistQuery: string,
  levelHint: string
): Promise<{
  items: DiscoveredCourseItem[];
  warning?: string;
}> {
  const apiKey = (
    process.env.YOUTUBE_DATA_API_KEY ||
    process.env.YOUTUBE_API_KEY ||
    process.env.GOOGLE_YOUTUBE_API_KEY
  )?.trim();

  if (!apiKey) {
    return {
      items: [],
      warning: 'YOUTUBE_DATA_API_KEY not configured for live YouTube course playlist discovery.',
    };
  }

  try {
    const searchUrl = new URL('https://www.googleapis.com/youtube/v3/search');
    searchUrl.searchParams.set('part', 'snippet');
    searchUrl.searchParams.set('type', 'playlist');
    searchUrl.searchParams.set('maxResults', '6');
    searchUrl.searchParams.set('safeSearch', 'strict');
    searchUrl.searchParams.set('q', playlistQuery);
    searchUrl.searchParams.set('key', apiKey);

    const sRes = await fetch(searchUrl.toString(), {
      signal: AbortSignal.timeout(7000),
      cache: 'no-store',
    });

    if (!sRes.ok) {
      return {
        items: [],
        warning: `YouTube course playlist lookup returned HTTP ${sRes.status}.`,
      };
    }

    const sData = (await sRes.json()) as {
      items?: Array<{
        id?: { playlistId?: string };
        snippet?: { title?: string; channelTitle?: string; description?: string };
      }>;
    };

    const playlistIds = (sData.items || [])
      .map((x) => x.id?.playlistId)
      .filter((id): id is string => Boolean(id));

    if (playlistIds.length === 0) return { items: [] };

    // Fetch playlist details for real itemCount
    const dUrl = new URL('https://www.googleapis.com/youtube/v3/playlists');
    dUrl.searchParams.set('part', 'snippet,contentDetails');
    dUrl.searchParams.set('id', playlistIds.join(','));
    dUrl.searchParams.set('key', apiKey);

    const dRes = await fetch(dUrl.toString(), {
      signal: AbortSignal.timeout(6500),
      cache: 'no-store',
    });

    const detailsMap = new Map<string, number>();
    if (dRes.ok) {
      const dData = (await dRes.json()) as {
        items?: Array<{ id?: string; contentDetails?: { itemCount?: number } }>;
      };
      for (const p of dData.items || []) {
        if (p.id && typeof p.contentDetails?.itemCount === 'number') {
          detailsMap.set(p.id, p.contentDetails.itemCount);
        }
      }
    }

    const date = todayIso();
    const items: DiscoveredCourseItem[] = [];

    for (const pl of sData.items || []) {
      const pid = pl.id?.playlistId;
      const title = decodeHtmlEntities(pl.snippet?.title?.trim());
      if (!pid || !title) continue;
      const count = detailsMap.get(pid);
      if (typeof count === 'number' && count < 2) continue;

      items.push({
        id: `ytpl-${pid}`,
        title,
        institution: decodeHtmlEntities(pl.snippet?.channelTitle) || 'YouTube Educator',
        shortDescription:
          stripMarkup(pl.snippet?.description, 190) ||
          'Structured multi-lesson video course playlist.',
        category: 'Structured Video Curriculum',
        learningLevel: levelHint !== 'Any' ? levelHint : 'Self-paced',
        format: 'Online',
        location: 'Online (YouTube Playlist)',
        duration: typeof count === 'number' ? `${count} video lessons in series` : 'Multi-part video series',
        fees: 'Free to watch on YouTube (verify creator paid tiers separately)',
        officialUrl: `https://www.youtube.com/playlist?list=${encodeURIComponent(pid)}`,
        sourceName: 'YouTube Data API v3 (Structured Playlist)',
        originType: 'live_retrieval',
        retrievalDate: date,
      });
    }

    return { items };
  } catch (err) {
    return {
      items: [],
      warning: `YouTube playlist retrieval failed: ${
        err instanceof Error ? err.message : 'network error'
      }`,
    };
  }
}

async function fetchLocalAcademiesAsCourses(
  location: string,
  topic: string
): Promise<{ items: DiscoveredCourseItem[]; warning?: string }> {
  try {
    const res = await findNearbyPlaces({
      locationText: location,
      googleQueryPrefix: `${topic} music academy conservatory classes`,
      categoryLabel: 'In-Person Music School / Academy',
      buildOverpassFilters: (around) => `
        node["amenity"="music_school"]${around};
        way["amenity"="music_school"]${around};
        node["school"="music"]${around};
        way["school"="music"]${around};
        node["name"~"music|sangeet|academy|vocal|harmonium|tabla|conservatory",i]["amenity"]${around};
      `,
    });

    if (!res.ok) {
      return { items: [], warning: res.error };
    }

    const date = todayIso();
    const items: DiscoveredCourseItem[] = res.results.slice(0, 4).map((p) => ({
      id: `osm-course-${p.id}`,
      title: `${p.name} — In-Person Training`,
      institution: p.name,
      shortDescription: `Listed music education institution in ${
        res.resolvedLocationLabel || location
      }. Contact institution directly for curriculum, batch schedules, and enrolment.`,
      category: p.categoryLabel,
      learningLevel: 'Confirm level with academy',
      format: 'In-person',
      location: p.address,
      duration: 'Duration not listed by source',
      fees: 'Fee not found in directory; contact institution directly.',
      officialUrl: isSafeHttpUrl(p.website) ? p.website! : p.mapUrl,
      sourceName: `${res.providerUsed} Directory`,
      originType: 'live_retrieval',
      retrievalDate: date,
    }));

    return { items };
  } catch (err) {
    return {
      items: [],
      warning: `Local academy lookup unavailable: ${err instanceof Error ? err.message : 'error'}`,
    };
  }
}

async function summarizeCoursesWithGemini(
  rawQuery: string,
  intent: InterpretedCourseIntent,
  courses: DiscoveredCourseItem[],
  fallbackUsed: boolean
): Promise<string | undefined> {
  if (!getGeminiApiKey() || courses.length === 0) return undefined;

  const list = courses
    .slice(0, 8)
    .map(
      (c, i) =>
        `${i + 1}. "${c.title}" | ${c.institution} | Format: ${c.format} | Source: ${c.sourceName} | Fees: ${c.fees}`
    )
    .join('\n');

  const prompt = `Summarize how these retrieved music learning resources match the learner's query.
Query: "${rawQuery}"
Interpreted topic: "${intent.topic}" (Level: ${intent.level}, Format: ${intent.deliveryIntent})
Used starter fallback: ${fallbackUsed ? 'Yes' : 'No'}

Retrieved items:
${list}

Write 2-3 clear sentences helping the learner compare online vs in-person / academic vs playlist formats.
STRICT RULES: Reference ONLY institutions and formats listed above. Do NOT invent tuition prices, emails, phone numbers, ratings, or accreditation.`;

  const res = await generateGeminiJson<{ summary?: string }>({
    systemInstruction:
      'Summarize retrieved music courses concisely and factually. Output JSON: {"summary": "..."} only.',
    prompt,
    temperature: 0.25,
    maxOutputTokens: 350,
    timeoutMs: 8000,
  });

  if (res.ok && res.data?.summary) {
    return res.data.summary.trim();
  }
  return undefined;
}

export async function discoverMusicCourses(input: {
  query?: string;
  category?: string;
  delivery?: string;
}): Promise<CourseDiscoveryResponse> {
  const rawQuery = (input.query || '').trim().slice(0, 160);
  const category = (input.category || 'Any').trim().slice(0, 60);
  const delivery = (input.delivery || 'Any').trim().slice(0, 40);

  const cacheKey = `${rawQuery.toLowerCase()}::${category.toLowerCase()}::${delivery.toLowerCase()}`;
  const cached = DISCOVERY_CACHE.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.payload;
  }

  const externalDirectoryLinks = [
    {
      label: 'Search Class Central Music Courses',
      url: `https://www.classcentral.com/search?q=${encodeURIComponent(rawQuery || category || 'music')}`,
    },
    {
      label: 'Explore MIT OpenCourseWare Music',
      url: `https://ocw.mit.edu/search/?q=${encodeURIComponent(rawQuery || 'music')}&type=course`,
    },
    {
      label: 'Search SWAYAM National MOOCs',
      url: `https://swayam.gov.in/explorer?searchText=${encodeURIComponent(rawQuery || 'music')}`,
    },
  ];

  // Initial browse without a query: show starter directory clearly tagged as starter reference
  if (!rawQuery && category === 'Any' && delivery === 'Any') {
    const initialIntent = buildFallbackIntent('', 'Any', 'Any');
    return {
      success: true,
      queryUsed: '',
      interpretedIntent: initialIntent,
      geminiStatus: getGeminiApiKey() ? 'active' : 'unavailable',
      courses: VERIFIED_STARTER_DIRECTORY,
      liveSourcesQueried: [],
      retrievalWarnings: [],
      fallbackUsed: true,
      directoryScopeNotice:
        'Showing SonicForge AI’s starter directory. Enter any music course query above (e.g. "Beginner harmonium courses in India" or "Online musicology courses") for live Gemini-guided multi-source retrieval.',
      externalDirectoryLinks,
    };
  }

  // Step 1: Gemini query interpretation
  const geminiPlan = await interpretCourseQueryWithGemini(rawQuery, category, delivery);
  const intent = geminiPlan.intent;

  // Step 2: Run live retrieval sources in parallel
  const liveSourcesQueried: string[] = [];
  const retrievalWarnings: string[] = [];
  const tasks: Array<Promise<{ items: DiscoveredCourseItem[]; warning?: string }>> = [];

  if (intent.deliveryIntent !== 'In-person') {
    if (intent.shouldSearchAcademic || /university|theory|musicology|production|engineering|composition/i.test(intent.topic)) {
      liveSourcesQueried.push('MIT Open Learning API');
      tasks.push(fetchMitOpenLearningCourses(intent.mitSearchQuery));
    }
    liveSourcesQueried.push('YouTube Data API v3 (Structured Playlists)');
    tasks.push(fetchYouTubeCoursePlaylists(intent.playlistSearchQuery, intent.level));
  }

  const countryOnly = /^(india|united states|usa|uk|united kingdom|canada|australia)$/i.test(
    intent.location || ''
  );
  if (intent.shouldSearchLocalAcademies && intent.location && !countryOnly) {
    liveSourcesQueried.push('OpenStreetMap Directory');
    tasks.push(fetchLocalAcademiesAsCourses(intent.location, intent.topic));
  } else if (intent.deliveryIntent === 'In-person') {
    if (countryOnly || !intent.location) {
      retrievalWarnings.push(
        'In-person academy lookup requires a specific city or neighbourhood (e.g. "Kolkata" or "Bengaluru") rather than a whole country.'
      );
    } else {
      liveSourcesQueried.push('OpenStreetMap Directory');
      tasks.push(fetchLocalAcademiesAsCourses(intent.location, intent.topic));
    }
  }

  const settled = await Promise.allSettled(tasks);
  let liveCourses: DiscoveredCourseItem[] = [];
  for (const res of settled) {
    if (res.status === 'fulfilled') {
      if (res.value.warning) retrievalWarnings.push(res.value.warning);
      liveCourses.push(...res.value.items);
    } else {
      retrievalWarnings.push(String(res.reason || 'Retrieval source timed out.'));
    }
  }

  // Deduplicate by normalized title + institution and apply explicit delivery filter
  const seenKeys = new Set<string>();
  liveCourses = liveCourses.filter((c) => {
    if (delivery !== 'Any') {
      const want = delivery.toLowerCase();
      if (want === 'offline' && c.format !== 'In-person' && c.format !== 'Hybrid') return false;
      if (want === 'online' && c.format !== 'Online' && c.format !== 'Hybrid') return false;
      if (want === 'hybrid' && c.format !== 'Hybrid') return false;
    }
    const key = `${c.title.toLowerCase()}::${c.institution.toLowerCase()}`;
    if (seenKeys.has(key)) return false;
    seenKeys.add(key);
    return true;
  });

  // Step 3: Supplement or fall back honestly to Starter Directory if live sources yielded <2 entries
  const fallbackMatches = VERIFIED_STARTER_DIRECTORY.filter((c) => {
    if (delivery !== 'Any') {
      const want = delivery.toLowerCase();
      if (want === 'offline' && c.format !== 'In-person' && c.format !== 'Hybrid') return false;
      if (want === 'online' && c.format !== 'Online' && c.format !== 'Hybrid') return false;
    }
    const hay = `${c.title} ${c.institution} ${c.category} ${c.location} ${c.shortDescription}`.toLowerCase();
    const tokens = `${rawQuery} ${category !== 'Any' ? category : ''}`
      .toLowerCase()
      .split(/\s+/)
      .filter((t) => t.length > 2);
    return tokens.length === 0 || tokens.some((tok) => hay.includes(tok));
  });

  const fallbackUsed = liveCourses.length === 0 && fallbackMatches.length > 0;
  const combinedCourses =
    liveCourses.length > 0
      ? liveCourses.slice(0, 10)
      : fallbackMatches;

  const aiSummary = await summarizeCoursesWithGemini(
    rawQuery || category,
    intent,
    combinedCourses,
    fallbackUsed
  );

  const payload: CourseDiscoveryResponse = {
    success: true,
    queryUsed: rawQuery || category,
    interpretedIntent: intent,
    geminiStatus: geminiPlan.status,
    geminiModel: geminiPlan.model,
    geminiError: geminiPlan.error,
    aiSummary,
    courses: combinedCourses,
    liveSourcesQueried,
    retrievalWarnings,
    fallbackUsed,
    directoryScopeNotice: fallbackUsed
      ? 'Live external course sources returned no direct match for this filter; displaying matching entries from SonicForge’s Starter Reference Directory instead (clearly marked below).'
      : 'Live results retrieved dynamically from listed official sources. Fees and schedules are only shown where reported by the source — always confirm on the official portal.',
    externalDirectoryLinks,
  };

  if (combinedCourses.length > 0 && geminiPlan.status !== 'error') {
    DISCOVERY_CACHE.set(cacheKey, {
      expiresAt: Date.now() + 5 * 60 * 1000,
      payload,
    });
  }

  return payload;
}
