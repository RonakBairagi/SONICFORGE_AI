import { NextResponse } from 'next/server';
import {
  getPairingSession,
  subscribeToPairing,
  toPublicPairingSnapshot,
  touchDisplayPoll,
  updatePairingState,
  type SonicPodDisplayState,
} from '@/lib/sonicpod/pairing-store';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const url = new URL(req.url);
  const code = (url.searchParams.get('code') || '').trim();
  const wantsStream = url.searchParams.get('stream') === '1';
  const markConnected = url.searchParams.get('client') !== 'host';

  if (!code) {
    return NextResponse.json(
      { success: false, error: 'Pairing code is required.' },
      { status: 400 }
    );
  }

  const session = markConnected ? touchDisplayPoll(code) : getPairingSession(code);
  if (!session) {
    return NextResponse.json(
      { success: false, error: 'Pairing code is invalid or expired. Generate a new code in SonicPod.' },
      { status: 404 }
    );
  }

  if (!wantsStream) {
    return NextResponse.json({
      success: true,
      session: toPublicPairingSnapshot(session),
    });
  }

  const encoder = new TextEncoder();
  let cleanup: (() => void) | null = null;
  let keepAliveTimer: ReturnType<typeof setInterval> | null = null;

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const sendSnapshot = (targetSession: typeof session) => {
        try {
          const payload = JSON.stringify(toPublicPairingSnapshot(targetSession));
          controller.enqueue(encoder.encode(`event: state\ndata: ${payload}\n\n`));
        } catch {
          // ignore enqueue on closed stream
        }
      };

      sendSnapshot(session);
      cleanup = subscribeToPairing(code, (updated) => {
        sendSnapshot(updated);
      });

      keepAliveTimer = setInterval(() => {
        try {
          controller.enqueue(encoder.encode(`: ping ${Date.now()}\n\n`));
        } catch {
          // ignore
        }
      }, 15_000);
    },
    cancel() {
      if (keepAliveTimer) clearInterval(keepAliveTimer);
      if (cleanup) cleanup();
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
    },
  });
}

export async function POST(req: Request) {
  try {
    const body = (await req.json()) as {
      code?: string;
      hostToken?: string;
      patch?: Partial<SonicPodDisplayState>;
    };

    if (!body.code || !body.hostToken || !body.patch) {
      return NextResponse.json(
        { success: false, error: '`code`, `hostToken`, and `patch` are required.' },
        { status: 400 }
      );
    }

    const updated = updatePairingState(body.code, body.hostToken, body.patch);
    if (!updated.ok || !updated.session) {
      return NextResponse.json(
        { success: false, error: updated.error || 'Failed to update display state.' },
        { status: updated.status }
      );
    }

    return NextResponse.json({
      success: true,
      session: toPublicPairingSnapshot(updated.session),
    });
  } catch (error) {
    console.error('[SonicPod Display API] POST Error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to update companion phone display.' },
      { status: 500 }
    );
  }
}
