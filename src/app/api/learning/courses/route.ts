import { NextRequest, NextResponse } from 'next/server';
import { discoverMusicCourses } from '@/lib/courses/course-discovery';

export const dynamic = 'force-dynamic';

export type { DiscoveredCourseItem as VerifiedMusicCourse } from '@/lib/courses/course-discovery';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      query?: string;
      category?: string;
      delivery?: string;
    };

    const result = await discoverMusicCourses({
      query: body.query,
      category: body.category,
      delivery: body.delivery,
    });

    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      {
        success: false,
        error:
          err instanceof Error
            ? err.message
            : 'Unable to run course discovery right now. Please retry.',
        courses: [],
      },
      { status: 500 }
    );
  }
}
