import { NextRequest, NextResponse } from 'next/server';
import { generateGroundedVideoPlan } from '@/lib/video-creator/planner';
import type { AudioAnalysisSummary, EditingStyleId, LyricSegment } from '@/lib/video-creator/types';

export async function POST(req: NextRequest) {
  try {
    const body = (await req.json().catch(() => null)) as {
      fileName?: string;
      creativeDirection?: string;
      preferredMood?: string;
      editingStyle?: EditingStyleId;
      analysis?: AudioAnalysisSummary;
      segments?: LyricSegment[];
    } | null;

    if (!body || !body.analysis || !Number.isFinite(body.analysis.durationSec) || body.analysis.durationSec <= 0) {
      return NextResponse.json(
        {
          success: false,
          error: 'Valid analyzed audio metadata (durationSec > 0) is required to build a video plan.',
        },
        { status: 400 }
      );
    }

    const plan = await generateGroundedVideoPlan({
      fileName: body.fileName,
      creativeDirection: body.creativeDirection,
      preferredMood: body.preferredMood,
      editingStyle: body.editingStyle,
      analysis: body.analysis,
      segments: Array.isArray(body.segments) ? body.segments : [],
    });

    return NextResponse.json({
      success: true,
      plan,
    });
  } catch (error) {
    console.error('[Video Creator Plan API] Error:', error);
    return NextResponse.json(
      {
        success: false,
        error: error instanceof Error ? error.message : 'Unable to generate video plan.',
      },
      { status: 500 }
    );
  }
}
