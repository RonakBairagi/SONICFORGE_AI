import { NextRequest, NextResponse } from 'next/server';
import {
  getUnsplashConfigStatus,
  searchUnsplashPhotos,
} from '@/lib/video-creator/unsplash-client';
import type { VideoAspectRatio } from '@/lib/video-creator/types';

export async function GET() {
  const status = getUnsplashConfigStatus();
  return NextResponse.json({
    success: true,
    ...status,
  });
}

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => null)) as {
      query?: string;
      page?: number;
      perPage?: number;
      aspectRatio?: VideoAspectRatio;
    } | null;

    if (!body || typeof body.query !== 'string') {
      return NextResponse.json(
        { success: false, error: 'Search query string is required.' },
        { status: 400 }
      );
    }

    const result = await searchUnsplashPhotos({
      query: body.query,
      page: body.page,
      perPage: body.perPage,
      aspectRatio: body.aspectRatio,
    });

    if (!result.ok) {
      return NextResponse.json(
        {
          success: false,
          errorCode: result.errorCode,
          error: result.error,
          photos: [],
          total: 0,
          totalPages: 0,
        },
        { status: result.status }
      );
    }

    return NextResponse.json({
      success: true,
      photos: result.photos,
      total: result.total,
      totalPages: result.totalPages,
      cached: Boolean(result.cached),
      rateLimitRemaining: result.rateLimitRemaining ?? null,
    });
  } catch (error) {
    console.error('[Unsplash Search API] Error:', error);
    return NextResponse.json(
      {
        success: false,
        error: 'Unable to search Unsplash photography right now.',
      },
      { status: 500 }
    );
  }
}
