import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

/**
 * Runtime configuration endpoint for the browser-side Google Maps JavaScript API key.
 * Uses the repository's existing `GOOGLE_MAPS_BROWSER_KEY` environment variable name
 * (with optional `NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY` alias).
 */
export async function GET() {
  const browserApiKey = (
    process.env.GOOGLE_MAPS_BROWSER_KEY ||
    process.env.NEXT_PUBLIC_GOOGLE_MAPS_BROWSER_KEY
  )?.trim();

  return NextResponse.json(
    {
      mapsEnabled: Boolean(browserApiKey),
      browserApiKey: browserApiKey || null,
    },
    {
      headers: {
        'Cache-Control': 'no-store',
      },
    }
  );
}
