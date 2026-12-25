import { NextRequest, NextResponse } from 'next/server';
import { generateGeminiJson, getGeminiApiKey } from '@/lib/gemini';

export const dynamic = 'force-dynamic';

export interface VerifiedMusicCourse {
  id: string;
  title: string;
  institution: string;
  country: string;
  delivery: 'Online' | 'Offline' | 'Hybrid';
  category: string;
  duration: string;
  eligibility: string;
  fees: string;
  officialUrl: string;
  lastChecked: string;
}

const LAST_CHECKED_DATE = '2026-12-24';

/**
 * Curated starter directory of real, established music schools, open university courseware,
 * and national MOOC portals. Fees are marked "Contact the institution for current fees" whenever
 * schedules/tiers vary across intakes or regions.
 */
const VERIFIED_COURSE_DIRECTORY: VerifiedMusicCourse[] = [
  {
    id: 'swayam-hindustani-vocal',
    title: 'SWAYAM / NPTEL Performing Arts & Music Courses Directory',
    institution: 'SWAYAM (Ministry of Education, Government of India)',
    country: 'India',
    delivery: 'Online',
    category: 'Indian classical music',
    duration: '8 – 12 Weeks per semester course',
    eligibility: 'Open learners (optional exam certificate fee per SWAYAM rules)',
    fees: 'Course audit free on SWAYAM; contact SWAYAM portal for current exam certification fees.',
    officialUrl: 'https://swayam.gov.in/explorer?category=Arts_and_Humanities',
    lastChecked: LAST_CHECKED_DATE,
  },
  {
    id: 'prayag-sangeet-diploma',
    title: 'Hindustani Vocal, Harmonium & Tabla Examinations (Prabhakar / Sangeet Pravin)',
    institution: 'Prayag Sangeet Samiti, Prayagraj',
    country: 'India',
    delivery: 'Hybrid',
    category: 'Indian classical music',
    duration: '1 – 6 Year graded certification levels',
    eligibility: 'Grade-based music learners via affiliated centres',
    fees: 'Contact the institution for current fees.',
    officialUrl: 'https://prayagsangeetsamiti.co.in/',
    lastChecked: LAST_CHECKED_DATE,
  },
  {
    id: 'abgmvm-classical',
    title: 'Akhil Bharatiya Gandharva Mahavidyalaya Mandal Graded Music Curriculum',
    institution: 'Akhil Bharatiya Gandharva Mahavidyalaya Mandal (ABGMVM)',
    country: 'India',
    delivery: 'Offline',
    category: 'Singing & vocal training',
    duration: 'Annual graded exams (Prarambhik to Alankar)',
    eligibility: 'Vocal and instrument students enrolled through affiliated music teachers',
    fees: 'Contact the institution for current fees.',
    officialUrl: 'https://abgmvm.org/',
    lastChecked: LAST_CHECKED_DATE,
  },
  {
    id: 'mit-ocw-music',
    title: 'MIT OpenCourseWare — Music & Theater Arts (Harmony, Counterpoint & Musicology)',
    institution: 'Massachusetts Institute of Technology (MIT OCW)',
    country: 'United States (Open Global Access)',
    delivery: 'Online',
    category: 'Music theory',
    duration: 'Self-paced university lecture notes & syllabi',
    eligibility: 'Open self-study for all learners',
    fees: 'Free open educational resource (no certificate issued).',
    officialUrl: 'https://ocw.mit.edu/search/?d=Music%20and%20Theater%20Arts',
    lastChecked: LAST_CHECKED_DATE,
  },
  {
    id: 'edinburgh-coursera-fundamentals',
    title: 'Fundamentals of Music Theory',
    institution: 'The University of Edinburgh (via Coursera)',
    country: 'United Kingdom (Online Global)',
    delivery: 'Online',
    category: 'Music theory',
    duration: 'Approx. 4–5 weeks self-paced',
    eligibility: 'No prior formal theory background required',
    fees: 'Contact the institution for current fees.',
    officialUrl: 'https://www.coursera.org/learn/edinburgh-music-theory',
    lastChecked: LAST_CHECKED_DATE,
  },
  {
    id: 'berklee-songwriting',
    title: 'Berklee Music Production, Songwriting & Audio Engineering Programmes',
    institution: 'Berklee Online',
    country: 'United States (Online Global)',
    delivery: 'Online',
    category: 'Music production',
    duration: '12-Week single courses or multi-term certificates',
    eligibility: 'Open enrollment for adult/music learners; check degree prerequisites',
    fees: 'Contact the institution for current fees.',
    officialUrl: 'https://online.berklee.edu/courses',
    lastChecked: LAST_CHECKED_DATE,
  },
  {
    id: 'kadenze-sound-design',
    title: 'Music Technology, Audio Engineering & Sound Design Courses',
    institution: 'Kadenze Arts & Creative Technology Network',
    country: 'International',
    delivery: 'Online',
    category: 'Music technology',
    duration: '4 – 8 Weeks per course',
    eligibility: 'Beginners and creative technologists',
    fees: 'Contact the institution for current fees.',
    officialUrl: 'https://www.kadenze.com/courses?subject=music-audio',
    lastChecked: LAST_CHECKED_DATE,
  },
  {
    id: 'trinity-abrsm-grades',
    title: 'Graded Classical, Rock & Pop Instrument & Theory Exams',
    institution: 'Trinity College London / ABRSM',
    country: 'United Kingdom & International Centres (incl. India)',
    delivery: 'Hybrid',
    category: 'Western classical music',
    duration: 'Self-paced preparation per Grade (Initial – Grade 8)',
    eligibility: 'Open to instrumentalists and vocalists worldwide',
    fees: 'Contact the institution for current fees.',
    officialUrl: 'https://www.trinitycollege.com/qualifications/music',
    lastChecked: LAST_CHECKED_DATE,
  },
];

export async function POST(req: NextRequest) {
  const body = (await req.json().catch(() => ({}))) as {
    query?: string;
    category?: string;
    delivery?: string;
  };

  const query = (body.query || '').trim().toLowerCase();
  const category = (body.category || 'Any').trim().toLowerCase();
  const delivery = (body.delivery || 'Any').trim().toLowerCase();

  const matches = VERIFIED_COURSE_DIRECTORY.filter((course) => {
    if (category !== 'any' && course.category.toLowerCase() !== category) {
      // Allow loose topic keyword match in title/category too
      if (!`${course.title} ${course.category}`.toLowerCase().includes(category)) {
        return false;
      }
    }
    if (delivery !== 'any' && course.delivery.toLowerCase() !== delivery) {
      return false;
    }
    if (!query) return true;

    const hay = `${course.title} ${course.institution} ${course.category} ${course.country} ${course.delivery}`.toLowerCase();
    const tokens = query.split(/\s+/).filter((t) => t.length > 2);
    if (tokens.length === 0) return hay.includes(query);
    return tokens.some((tok) => hay.includes(tok));
  });

  const externalSearchQuery = [
    body.query?.trim(),
    body.category && body.category !== 'Any' ? body.category : '',
    'official university OR conservatory music course',
  ]
    .filter(Boolean)
    .join(' ');

  let geminiGuidance: {
    overview: string;
    studyTips: string[];
    suggestedKeywords: string[];
    modelUsed?: string;
  } | null = null;

  // Optional Gemini explanation grounded strictly in retrieved catalog programmes
  if (getGeminiApiKey() && (query.length > 0 || category !== 'any')) {
    const groundedList = matches
      .map((c) => `- ${c.title} (${c.institution}, ${c.country}, ${c.delivery}, category: ${c.category})`)
      .join('\n');

    const prompt = `A learner searched for music courses:
Query: "${body.query?.trim() || 'general exploration'}"
Discipline filter: "${body.category || 'Any'}"
Delivery preference: "${body.delivery || 'Any'}"

Retrieved verified institutions from our starter directory:
${groundedList || '(No direct local directory entry matched those exact filters.)'}

Return strict JSON with keys:
{
  "overview": "2-3 concise sentences explaining how these retrieved programmes fit their request, or what to search externally if none matched. NEVER invent tuition fees, phone numbers, accreditation claims, emails, or start dates.",
  "studyTips": ["up to 2 short practical next steps for choosing a level-appropriate course"],
  "suggestedKeywords": ["up to 3 useful search terms for external university/MOOC portals"]
}`;

    const aiRes = await generateGeminiJson<{
      overview?: string;
      studyTips?: string[];
      suggestedKeywords?: string[];
    }>({
      systemInstruction:
        'You are a careful music-education advisor inside SonicForge AI. Base recommendations strictly on the retrieved entries provided in the prompt. Never fabricate fees, phone numbers, emails, seat availability, or accreditation.',
      prompt,
      temperature: 0.25,
      maxOutputTokens: 450,
      timeoutMs: 9000,
    });

    if (aiRes.ok && aiRes.data?.overview) {
      geminiGuidance = {
        overview: aiRes.data.overview,
        studyTips: Array.isArray(aiRes.data.studyTips) ? aiRes.data.studyTips.slice(0, 3) : [],
        suggestedKeywords: Array.isArray(aiRes.data.suggestedKeywords)
          ? aiRes.data.suggestedKeywords.slice(0, 4)
          : [],
        modelUsed: aiRes.modelUsed,
      };
    }
  }

  return NextResponse.json({
    success: true,
    courses: matches,
    geminiGuidance,
    directoryScopeNotice:
      'Showing SonicForge AI’s curated starter directory of verified institutions (not a complete global course database). Verify current intake dates, fees, and contact details directly on each provider’s official portal.',
    externalDirectoryLinks: [
      {
        label: 'Search Class Central Music Directory',
        url: `https://www.classcentral.com/search?q=${encodeURIComponent(body.query || body.category || 'music theory')}`,
      },
      {
        label: 'Web Search Official Institutions',
        url: `https://duckduckgo.com/?q=${encodeURIComponent(externalSearchQuery)}`,
      },
    ],
  });
}
