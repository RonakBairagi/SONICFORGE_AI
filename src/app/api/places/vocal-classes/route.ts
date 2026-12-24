import { NextRequest, NextResponse } from 'next/server';
import { findNearbyPlaces } from '@/lib/places/local-discovery';

export const dynamic = 'force-dynamic';

const PREFERENCE_LABELS: Record<string, string> = {
  all: 'singing classes and music academy',
  beginner: 'beginner singing lessons vocal academy',
  classical: 'Indian classical vocal training music school',
  contemporary: 'contemporary singing vocal coach music studio',
  coaching: 'vocal coach voice training classes',
};

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      location?: string;
      lat?: number;
      lon?: number;
      preference?: string;
    };

    const prefKey = (body.preference || 'all').toLowerCase();
    const googleQueryPrefix = PREFERENCE_LABELS[prefKey] || PREFERENCE_LABELS.all;

    const searchRes = await findNearbyPlaces({
      locationText: body.location,
      lat: typeof body.lat === 'number' ? body.lat : undefined,
      lon: typeof body.lon === 'number' ? body.lon : undefined,
      googleQueryPrefix,
      categoryLabel: 'Vocal / Music Academy',
      buildOverpassFilters: (around) => `
        node["amenity"="music_school"]${around};
        way["amenity"="music_school"]${around};
        node["school"="music"]${around};
        way["school"="music"]${around};
        node["name"~"vocal|singing|music academy|sangeet|kala kendra|conservatory",i]["amenity"]${around};
        way["name"~"vocal|singing|music academy|sangeet|kala kendra|conservatory",i]["amenity"]${around};
      `,
    });

    return NextResponse.json(searchRes, { status: searchRes.ok ? 200 : 400 });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        providerUsed: 'OpenStreetMap',
        results: [],
        error: err instanceof Error ? err.message : 'Unable to search nearby vocal classes right now.',
      },
      { status: 500 }
    );
  }
}
