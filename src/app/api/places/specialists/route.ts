import { NextRequest, NextResponse } from 'next/server';
import { findNearbyPlaces } from '@/lib/places/local-discovery';

export const dynamic = 'force-dynamic';

const SPECIALTY_QUERIES: Record<string, { label: string; googlePrefix: string; osmRegex: string }> = {
  all: {
    label: 'ENT / Audiologist / Voice Clinic',
    googlePrefix: 'ENT specialist audiologist speech therapist',
    osmRegex: '(^|[^a-z])ent([^a-z]|$)|e\\.n\\.t|otolaryngol|ear.*nose.*throat|audiolog|hearing|speech therapy|speech pathology|voice clinic|laryng',
  },
  ent: {
    label: 'ENT Specialist (Otolaryngologist)',
    googlePrefix: 'ENT specialist otolaryngologist doctor',
    osmRegex: '(^|[^a-z])ent([^a-z]|$)|e\\.n\\.t|otolaryngol|ear.*nose.*throat|laryng',
  },
  audiologist: {
    label: 'Audiologist & Hearing Care',
    googlePrefix: 'audiologist hearing clinic',
    osmRegex: 'audiolog|hearing clinic|hearing care|hearing aid',
  },
  speech: {
    label: 'Speech & Voice Therapist',
    googlePrefix: 'speech language pathologist voice therapist',
    osmRegex: 'speech therap|speech pathol|speech clinic|voice therap|phoniatr|logoped',
  },
};

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      location?: string;
      lat?: number;
      lon?: number;
      specialty?: string;
    };

    const spec = SPECIALTY_QUERIES[(body.specialty || 'all').toLowerCase()] || SPECIALTY_QUERIES.all;

    const searchRes = await findNearbyPlaces({
      locationText: body.location,
      lat: typeof body.lat === 'number' ? body.lat : undefined,
      lon: typeof body.lon === 'number' ? body.lon : undefined,
      googleQueryPrefix: spec.googlePrefix,
      categoryLabel: spec.label,
      buildOverpassFilters: (around) => `
        node["healthcare:speciality"~"${spec.osmRegex}",i]${around};
        way["healthcare:speciality"~"${spec.osmRegex}",i]${around};
        node["name"~"${spec.osmRegex}",i]["amenity"~"clinic|doctors|hospital"]${around};
        way["name"~"${spec.osmRegex}",i]["amenity"~"clinic|doctors|hospital"]${around};
        node["name"~"${spec.osmRegex}",i]["healthcare"]${around};
        way["name"~"${spec.osmRegex}",i]["healthcare"]${around};
      `,
    });

    return NextResponse.json(searchRes, { status: searchRes.ok ? 200 : 400 });
  } catch (err) {
    return NextResponse.json(
      {
        ok: false,
        providerUsed: 'OpenStreetMap',
        results: [],
        error: err instanceof Error ? err.message : 'Unable to search nearby specialists right now.',
      },
      { status: 500 }
    );
  }
}
