import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { runSharedRecommendationService } from '@/lib/companion/recommendation-service';
import type {
  RankedRecommendation,
  SafetyAssessment,
  ValidationSummary,
} from '@/lib/companion/types';

export const dynamic = 'force-dynamic';
export const maxDuration = 25;

export interface SonicPodResponsePayload {
  requestId: string;
  mode: 'web_simulator' | 'hardware_device';
  hardwareConnected: boolean;
  action:
    | 'recommend_music'
    | 'play_selected'
    | 'open_practice_alankar'
    | 'open_music_studio'
    | 'prepare_instrumental'
    | 'crisis_support';
  spokenReply: string;
  targetRoute?: string;
  recommendations?: RankedRecommendation[];
  validation?: ValidationSummary | null;
  safety?: SafetyAssessment;
  protocolVersion: '1.0-draft';
}

export async function POST(req: NextRequest) {
  const requestId = crypto.randomUUID().slice(0, 8);

  try {
    const body = (await req.json()) as {
      command?: string;
      source?: 'web_simulator' | 'hardware_device';
      userConsentRecorded?: boolean;
      spokenLanguage?: string;
    };

    const source = body.source === 'hardware_device' ? 'hardware_device' : 'web_simulator';

    if (source === 'hardware_device') {
      const configuredToken = process.env.SONICPOD_DEVICE_TOKEN?.trim();
      const authHeader = req.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim();
      if (!configuredToken || !authHeader || authHeader !== configuredToken) {
        return NextResponse.json(
          {
            error:
              'Unauthorized SonicPod hardware request. Configure SONICPOD_DEVICE_TOKEN on the server and send Authorization: Bearer <token>.',
            code: 'DEVICE_UNAUTHORIZED',
          },
          { status: 401 }
        );
      }
    }

    if (!body.userConsentRecorded) {
      return NextResponse.json(
        {
          error: 'Explicit user activation and voice consent confirmation is required before processing.',
          code: 'CONSENT_REQUIRED',
        },
        { status: 400 }
      );
    }

    const command = typeof body.command === 'string' ? body.command.trim().slice(0, 300) : '';
    if (!command) {
      return NextResponse.json(
        { error: 'Voice or text command cannot be empty.', code: 'EMPTY_COMMAND' },
        { status: 400 }
      );
    }

    // Use the shared multilingual recommendation & safety service!
    const result = await runSharedRecommendationService({
      query: command,
      limit: 5,
    });

    if (result.safety.prioritizeCrisisHelp) {
      const payload: SonicPodResponsePayload = {
        requestId,
        mode: source,
        hardwareConnected: false,
        action: 'crisis_support',
        spokenReply:
          'You matter, and help is available right now. In India, please call Tele-MANAS at 14416 for free 24/7 support, or call 112 in immediate danger.',
        safety: result.safety,
        protocolVersion: '1.0-draft',
      };
      return NextResponse.json(payload);
    }

    const prefs = result.preferences;
    if (prefs?.intentAction === 'open_tool') {
      const action =
        prefs.targetToolRoute === '/practice' ? 'open_practice_alankar' : 'open_music_studio';
      const payload: SonicPodResponsePayload = {
        requestId,
        mode: source,
        hardwareConnected: false,
        action,
        targetRoute: prefs.targetToolRoute,
        spokenReply:
          prefs.targetToolRoute === '/practice'
            ? 'Opening the Sargam and Rhythm Practice studio so you can practise alankars.'
            : 'Opening the AI Music Studio workspace in SonicForge AI.',
        protocolVersion: '1.0-draft',
      };
      return NextResponse.json(payload);
    }

    if (prefs?.intentAction === 'play_existing') {
      const payload: SonicPodResponsePayload = {
        requestId,
        mode: source,
        hardwareConnected: false,
        action: 'play_selected',
        spokenReply: 'Playing your currently selected preview track through your selected output device.',
        protocolVersion: '1.0-draft',
      };
      return NextResponse.json(payload);
    }

    if (prefs?.intentAction === 'generate_original') {
      const payload: SonicPodResponsePayload = {
        requestId,
        mode: source,
        hardwareConnected: false,
        action: 'prepare_instrumental',
        targetRoute: '/companion',
        spokenReply:
          'Opening the Wellbeing Companion original composition tool so you can generate when credits allow.',
        protocolVersion: '1.0-draft',
      };
      return NextResponse.json(payload);
    }

    const topSummary =
      result.recommendations.length > 0
        ? `I found ${result.recommendations.length} verified matches${
            prefs?.requestedLanguages.length ? ` in ${prefs.requestedLanguages.join('/')}` : ''
          }, starting with "${result.recommendations[0].title}" by ${result.recommendations[0].artist}.`
        : result.validation?.unverifiedNotice ||
          'I could not find verified matching tracks for those exact constraints.';

    const payload: SonicPodResponsePayload = {
      requestId,
      mode: source,
      hardwareConnected: false,
      action: 'recommend_music',
      spokenReply: topSummary,
      recommendations: result.recommendations,
      validation: result.validation,
      safety: result.safety,
      protocolVersion: '1.0-draft',
    };

    return NextResponse.json(payload);
  } catch (err) {
    return NextResponse.json(
      {
        error: err instanceof Error ? err.message : 'SonicPod command processing failed.',
        code: 'INTERNAL_ERROR',
      },
      { status: 500 }
    );
  }
}
