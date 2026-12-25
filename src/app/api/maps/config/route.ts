import { NextResponse } from 'next/server';

export const dynamic = 'force-dynamic';

/**
 * Exposes ONLY the browser-restricted Google Maps Platform API key (`GOOGLE_MAPS_BROWSER_KEY`)
 * configured by the project owner, so the client can initialize Maps JavaScript API + Places
 * without hardcoding credentials in source code or build artifacts.
 *
 * Security note: GOOGLE_MAPS_BROWSER_KEY must be restricted in Google Cloud Console by
 * HTTP referrers (Vercel domain + localhost) and limited to Maps JavaScript API / Places API.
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
