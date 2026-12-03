import { NextResponse } from 'next/server';
import QRCode from 'qrcode';
import {
  createPairingSessionAsync,
  detectLocalLanCandidates,
  disconnectPairingSessionAsync,
  getPairingSessionAsync,
  hasUpstashRedisConfig,
  toPublicPairingSnapshot,
  verifySessionAccess,
} from '@/lib/sonicpod/pairing-store';

async function renderQrSvg(url: string): Promise<string> {
  try {
    return await QRCode.toString(url, {
      type: 'svg',
      margin: 1,
      width: 220,
      color: {
        dark: '#1f1629',
        light: '#ffffff',
      },
    });
  } catch {
    return '';
  }
}

export async function GET(req: Request) {
  const url = new URL(req.url);
  const code = (url.searchParams.get('code') || '').trim();
  const pairSecret = (url.searchParams.get('k') || '').trim();
  const hostToken = (url.searchParams.get('token') || '').trim();

  if (!code) {
    return NextResponse.json(
      { success: false, error: 'Query parameter `code` is required.' },
      { status: 400 }
    );
  }

  const session = await getPairingSessionAsync(code);
  if (!session) {
    return NextResponse.json(
      { success: false, error: 'Pairing code not found or expired.' },
      { status: 404 }
    );
  }

  if (!verifySessionAccess(session, pairSecret, hostToken)) {
    return NextResponse.json(
      { success: false, error: 'Missing or invalid pairing security key (`k`).' },
      { status: 403 }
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
      clientPort?: string;
      preferredLanIp?: string;
      mode?: 'auto' | 'local_lan' | 'cloud';
    };

    const url = new URL(req.url);
    const forwardedHost = req.headers.get('x-forwarded-host');
    const hostHeader = forwardedHost || req.headers.get('host') || url.host;
    const lan = detectLocalLanCandidates(hostHeader, body.clientPort);
    const redisEnabled = hasUpstashRedisConfig();

    const session = await createPairingSessionAsync({
      outputDeviceLabel: body.outputDeviceLabel,
      inputDeviceLabel: body.inputDeviceLabel,
    });

    const requestedMode = body.mode || 'auto';
    const isCloudEnvironment = !lan.isLocalEnvironment;
    const activeMode: 'local_lan' | 'cloud_redis' | 'cloud_firestore' =
      requestedMode === 'cloud' || (requestedMode === 'auto' && isCloudEnvironment)
        ? redisEnabled
          ? 'cloud_redis'
          : 'cloud_firestore'
        : 'local_lan';

    const selectedLanIp =
      body.preferredLanIp && lan.lanAddresses.includes(body.preferredLanIp)
        ? body.preferredLanIp
        : lan.lanAddresses[0] || '';

    const protocol =
      req.headers.get('x-forwarded-proto') ||
      url.protocol.replace(':', '') ||
      (isCloudEnvironment ? 'https' : 'http');

    const localLanBaseUrl = selectedLanIp ? `http://${selectedLanIp}:${lan.port}` : null;
    const cloudBaseUrl = `${protocol}://${hostHeader}`;

    const modeParam =
      activeMode === 'local_lan'
        ? 'lan'
        : activeMode === 'cloud_redis'
          ? 'redis'
          : 'cloud';

    const targetBaseUrl =
      activeMode === 'local_lan' ? localLanBaseUrl || '' : cloudBaseUrl;

    const displayUrl = targetBaseUrl
      ? `${targetBaseUrl}/sonicpod/display?code=${encodeURIComponent(session.code)}&k=${encodeURIComponent(session.pairSecret)}&mode=${modeParam}`
      : '';

    const alternateUrls =
      activeMode === 'local_lan'
        ? lan.lanAddresses.map(
            (ip) =>
              `http://${ip}:${lan.port}/sonicpod/display?code=${encodeURIComponent(session.code)}&k=${encodeURIComponent(session.pairSecret)}&mode=lan`
          )
        : [];

    const qrSvg = displayUrl ? await renderQrSvg(displayUrl) : '';

    return NextResponse.json({
      success: true,
      hostToken: session.hostToken,
      pairSecret: session.pairSecret,
      pairing: {
        ...toPublicPairingSnapshot(session),
        mode: activeMode,
        port: lan.port,
        isLocalEnvironment: lan.isLocalEnvironment,
        upstashConfigured: redisEnabled,
        lanAddresses: lan.lanAddresses,
        displayUrl,
        alternateUrls,
        qrSvg,
        lanUnavailableReason:
          activeMode === 'local_lan' && !localLanBaseUrl
            ? 'No reachable private Wi-Fi/LAN IPv4 address was detected on this machine. Connect your laptop and phone to the same Wi-Fi network, or switch to Cloud Relay mode.'
            : null,
      },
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
    const pairSecret = url.searchParams.get('k') || undefined;

    if (!code) {
      return NextResponse.json(
        { success: false, error: 'Pairing code is required.' },
        { status: 400 }
      );
    }

    const res = await disconnectPairingSessionAsync(code, hostToken, pairSecret);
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
