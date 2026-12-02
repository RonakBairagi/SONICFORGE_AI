import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { assessSafetyAndSupport } from '@/lib/companion/wellbeing-safety';
import { extractMusicPreferences } from '@/lib/companion/preference-extractor';
import { searchGlobalCatalog } from '@/lib/companion/catalog-providers';
import { rankCatalogTracks } from '@/lib/companion/ranker';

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
  recommendations?: ReturnType<typeof rankCatalogTracks>;
  safety?: ReturnType<typeof assessSafetyAndSupport>;
  protocolVersion: '1.0-draft';
}

/**
 * Stage 1 & 2 SonicPod AI Command Interpreter & Proposed Hardware Protocol Endpoint.
 * - Simulated hardware interactions inside the website run with source="web_simulator".
 * - Future ESP32-S3 hardware requests must include Authorization: Bearer <SONICPOD_DEVICE_TOKEN>.
 */
export async function POST(req: NextRequest) {
  const requestId = crypto.randomUUID().slice(0, 8);

  try {
    const body = (await req.json()) as {
      command?: string;
      source?: 'web_simulator' | 'hardware_device';
      userConsentRecorded?: boolean;
    };

    const source = body.source === 'hardware_device' ? 'hardware_device' : 'web_simulator';

    // Stage 2 documented authentication check for hardware_device calls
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

    // 1. Safety check first
    const safety = assessSafetyAndSupport(command);
    if (safety.prioritizeCrisisHelp) {
      const payload: SonicPodResponsePayload = {
        requestId,
        mode: source,
        hardwareConnected: false,
        action: 'crisis_support',
        spokenReply:
          'You matter, and help is available right now. In India, please call Tele-MANAS at 14416 for free 24/7 support, or call 112 in immediate danger.',
        safety,
        protocolVersion: '1.0-draft',
      };
      return NextResponse.json(payload);
    }

    const lower = command.toLowerCase();

    // 2. Intent routing
    if (/\b(alankar|sargam|tanpura|taal|tabla|practi[cs]e)\b/.test(lower)) {
      const payload: SonicPodResponsePayload = {
        requestId,
        mode: source,
        hardwareConnected: false,
        action: 'open_practice_alankar',
        targetRoute: '/practice',
        spokenReply:
          'Opening the Sargam and Rhythm Practice studio so you can practise alankars with Tanpura and Tabla accompaniment.',
        protocolVersion: '1.0-draft',
      };
      return NextResponse.json(payload);
    }

    if (/\b(open.*studio|ai music studio|music studio)\b/.test(lower)) {
      const payload: SonicPodResponsePayload = {
        requestId,
        mode: source,
        hardwareConnected: false,
        action: 'open_music_studio',
        targetRoute: '/studio',
        spokenReply: 'Opening the AI Music Studio workspace in SonicForge AI.',
        protocolVersion: '1.0-draft',
      };
      return NextResponse.json(payload);
    }

    if (/\b(play.*selected|play track|resume|play my track)\b/.test(lower)) {
      const payload: SonicPodResponsePayload = {
        requestId,
        mode: source,
        hardwareConnected: false,
        action: 'play_selected',
        spokenReply: 'Playing your currently selected preview track if audio playback is available.',
        protocolVersion: '1.0-draft',
      };
      return NextResponse.json(payload);
    }

    if (/\b(create|generate|compose)\b.*\b(instrumental|relaxing|track|music|song)\b/.test(lower)) {
      const payload: SonicPodResponsePayload = {
        requestId,
        mode: source,
        hardwareConnected: false,
        action: 'prepare_instrumental',
        targetRoute: '/companion',
        spokenReply:
          'Preparing an instrumental generation prompt in the Wellbeing Companion. Click Generate Original Music to check provider credit availability.',
        protocolVersion: '1.0-draft',
      };
      return NextResponse.json(payload);
    }

    // Default: Recommend music from real permitted catalogues
    const prefs = extractMusicPreferences({ query: command });
    const { tracks } = await searchGlobalCatalog(prefs);
    const ranked = rankCatalogTracks(tracks, prefs).slice(0, 5);

    const topSummary =
      ranked.length > 0
        ? `I found ${ranked.length} real matches for ${prefs.moodLabel.toLowerCase()}, starting with "${ranked[0].title}" by ${ranked[0].artist}.`
        : 'I could not find matching catalogue entries for that query right now. Try adjusting your language or genre keywords.';

    const payload: SonicPodResponsePayload = {
      requestId,
      mode: source,
      hardwareConnected: false,
      action: 'recommend_music',
      spokenReply: topSummary,
      recommendations: ranked,
      safety,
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
