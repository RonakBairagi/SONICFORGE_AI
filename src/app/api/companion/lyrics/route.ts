import { NextResponse } from 'next/server';
import { lookupLegitimateLyrics } from '@/lib/companion/lyrics-lookup';

export async function GET(req: Request) {
  try {
    const url = new URL(req.url);
    const title = (url.searchParams.get('title') || '').trim();
    const artist = (url.searchParams.get('artist') || '').trim();
    const album = (url.searchParams.get('album') || '').trim();
    const isPreview = url.searchParams.get('preview') !== 'false';

    if (!title) {
      return NextResponse.json(
        { success: false, error: 'Query parameter `title` is required.' },
        { status: 400 }
      );
    }

    const result = await lookupLegitimateLyrics({
      title,
      artist: artist || undefined,
      album: album || undefined,
      isPreview,
    });

    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch (error) {
    console.error('[Companion Lyrics API] Error:', error);
    return NextResponse.json(
      { success: false, error: 'Unable to look up lyrics right now.' },
      { status: 500 }
    );
  }
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      title?: string;
      artist?: string;
      album?: string;
      isPreview?: boolean;
      userProvidedLyrics?: string;
    };

    const title = (body.title || '').trim();
    if (!title) {
      return NextResponse.json(
        { success: false, error: 'Track title is required.' },
        { status: 400 }
      );
    }

    const result = await lookupLegitimateLyrics({
      title,
      artist: body.artist,
      album: body.album,
      isPreview: body.isPreview ?? true,
      userProvidedLyrics: body.userProvidedLyrics,
    });

    return NextResponse.json({
      success: true,
      ...result,
    });
  } catch (error) {
    console.error('[Companion Lyrics API] POST Error:', error);
    return NextResponse.json(
      { success: false, error: 'Unable to look up lyrics right now.' },
      { status: 500 }
    );
  }
}
