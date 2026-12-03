import { NextResponse } from 'next/server';
import QRCode from 'qrcode';
import {
  createPairingSession,
  detectLocalLanCandidates,
  disconnectPairingSession,
  getPairingSession,
  toPublicPairingSnapshot,
} from '@/lib/sonicpod/pairing-store';

async function buildPairingBundle(session: ReturnType<typeof createPairingSession>, req: Request) {
  const url = new URL(req.url);
  const hostHeader = req.headers.get('host');
  const lan = detectLocalLanCandidates(hostHeader);

  const originBase = lan.recommendedBaseUrl || `${url.protocol}//${hostHeader || url.host}`;
  const displayUrl = `${originBase}/sonicpod/display?code=${encodeURIComponent(session.code)}`;
  const alternateUrls = lan.lanAddresses.slice(0, 3).map((ip) => `http://${ip}:${lan.port}/sonicpod/display?code=${encodeURIComponent(session.code)}`);

  let qrSvg = '';
  try {
    qrSvg = await QRCode.toString(displayUrl, {
      type: 'svg',
      margin: 1,
      width: 200,
      color: {
        dark: '#1f1629',
        light: '#ffffff',
      },
    });
  } catch {
    qrSvg = '';
  }

  return {
    ...toPublicPairingSnapshot(session),
    displayUrl,
    alternateUrls,
    lanAddresses: lan.lanAddresses,
    qrSvg,
  };
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const code = (url.searchParams.get('code') || '').trim();
  if (!code) {
    return NextResponse.json(
      { success: false, error: 'Query parameter `code` is required.' },
      { status: 400 }
    );
  }

  const session = getPairingSession(code);
  if (!session) {
    return NextResponse.json(
      { success: false, error: 'Pairing code not found or expired.' },
      { status: 404 }
    );
  }

  return NextResponse.json({
    success: true,
    session: toPublicPairingSnapshot(session),
  });
}

export async function POST(req: Request) {
  try {
    const body = (await req.json().catch(() => ({}))) as {
      outputDeviceLabel?: string;
      inputDeviceLabel?: string;
    };

    const session = createPairingSession({
      outputDeviceLabel: body.outputDeviceLabel,
      inputDeviceLabel: body.inputDeviceLabel,
    });

    const bundle = await buildPairingBundle(session, req);

    return NextResponse.json({
      success: true,
      hostToken: session.hostToken,
      pairing: bundle,
    });
  } catch (error) {
    console.error('[SonicPod Pair API] POST Error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to create phone companion pairing session.' },
      { status: 500 }
    );
  }
}

export async function DELETE(req: Request) {
  try {
    const url = new URL(req.url);
    const code = (url.searchParams.get('code') || '').trim();
    const hostToken = url.searchParams.get('token') || undefined;

    if (!code) {
      return NextResponse.json(
        { success: false, error: 'Pairing code is required.' },
        { status: 400 }
      );
    }

    const res = disconnectPairingSession(code, hostToken);
    if (!res.ok) {
      return NextResponse.json({ success: false, error: res.error }, { status: res.status });
    }

    return NextResponse.json({ success: true, disconnected: true });
  } catch (error) {
    console.error('[SonicPod Pair API] DELETE Error:', error);
    return NextResponse.json(
      { success: false, error: 'Failed to disconnect pairing session.' },
      { status: 500 }
    );
  }
}
