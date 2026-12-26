import { NextRequest, NextResponse } from 'next/server';
import { trackUnsplashPhotoDownload } from '@/lib/video-creator/unsplash-client';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => null)) as {
      downloadLocation?: string;
      downloadLocations?: string[];
    } | null;

    const locations = new Set<string>();
    if (typeof body?.downloadLocation === 'string' && body.downloadLocation.trim()) {
      locations.add(body.downloadLocation.trim());
    }
    if (Array.isArray(body?.downloadLocations)) {
      for (const loc of body.downloadLocations.slice(0, 20)) {
        if (typeof loc === 'string' && loc.trim()) {
          locations.add(loc.trim());
        }
      }
    }

    if (locations.size === 0) {
      return NextResponse.json(
        { success: false, error: 'At least one Unsplash downloadLocation URL is required.' },
        { status: 400 }
      );
    }

    const tracked: Array<{ downloadLocation: string; ok: boolean; status: number }> = [];
    for (const loc of Array.from(locations)) {
      const res = await trackUnsplashPhotoDownload(loc);
      tracked.push({ downloadLocation: loc, ok: res.ok, status: res.status });
    }

    const anyOk = tracked.some((item) => item.ok);
    return NextResponse.json(
      {
        success: anyOk,
        tracked,
      },
      { status: anyOk ? 200 : tracked[0]?.status === 503 ? 503 : 207 }
    );
  } catch (error) {
    console.error('[Unsplash Track Download API] Error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to trigger Unsplash download tracking.' },
      { status: 500 }
    );
  }
}
