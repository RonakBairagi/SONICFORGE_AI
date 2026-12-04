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

async function checkFirestoreDbExists(): Promise<{
  ok: boolean;
  errorCode?: string;
  error?: string;
}> {
  const projectId = process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID?.trim() || 'sonicforge-ai';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3500);
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      projectId
    )}/databases/(default)/documents/sonicpod_sessions/_probe`;
    const res = await fetch(url, { signal: controller.signal, cache: 'no-store' });
    if (res.status === 404) {
      const text = await res.text().catch(() => '');
      if (text.includes('database (default)') && /does not exist|NOT_FOUND/i.test(text)) {
        return {
          ok: false,
          errorCode: 'CLOUD_RELAY_UNCONFIGURED',
          error: `Cloud Relay requires either Cloud Firestore to be enabled in Firebase project "${projectId}" (plus publishing firestore.rules) or setting free Upstash Redis keys (UPSTASH_REDIS_REST_URL & UPSTASH_REDIS_REST_TOKEN) in Vercel.`,
        };
      }
      return { ok: true };
    }
    if (res.status === 403) {
      return {
        ok: false,
        errorCode: 'FIRESTORE_RULES_REQUIRED',
        error: `Cloud Firestore exists on "${projectId}", but Firestore security rules currently block "sonicpod_sessions". Publish the updated firestore.rules in Firebase Console, or add free Upstash Redis keys in Vercel.`,
      };
    }
    return { ok: true };
  } catch (err) {
    const isAbort = err instanceof Error && err.name === 'AbortError';
    return {
      ok: false,
      errorCode: isAbort ? 'CLOUD_RELAY_TIMEOUT' : 'CLOUD_RELAY_UNREACHABLE',
      error: isAbort
        ? 'Cloud Relay check timed out reaching Firestore.'
        : 'Unable to reach Cloud Relay service.',
    };
  } finally {
    clearTimeout(timer);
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

    const requestedMode = body.mode || 'auto';
    const isCloudEnvironment = !lan.isLocalEnvironment;
    const activeMode: 'local_lan' | 'cloud_redis' | 'cloud_firestore' =
      requestedMode === 'cloud' || (requestedMode === 'auto' && isCloudEnvironment)
        ? redisEnabled
          ? 'cloud_redis'
          : 'cloud_firestore'
        : 'local_lan';

    // Validate transport prerequisites BEFORE returning a broken session
    if (activeMode === 'local_lan' && lan.lanAddresses.length === 0) {
      return NextResponse.json(
        {
          success: false,
          errorCode: 'LAN_UNAVAILABLE',
          mode: activeMode,
          error: isCloudEnvironment
            ? 'Local Wi-Fi (LAN Direct) cannot be hosted from Vercel because the cloud server cannot access your laptop’s private Wi-Fi IP. Choose Cloud Relay or run SonicForge locally (`npm run dev`).'
            : 'No reachable private Wi-Fi/LAN IPv4 address was detected on this laptop. Connect to Wi-Fi on the same network as your phone, then click Retry.',
        },
        { status: 422 }
      );
    }

    if (activeMode === 'cloud_firestore') {
      const dbStatus = await checkFirestoreDbExists();
      if (!dbStatus.ok) {
        return NextResponse.json(
          {
            success: false,
            errorCode: dbStatus.errorCode || 'CLOUD_RELAY_UNCONFIGURED',
            mode: activeMode,
            error: dbStatus.error,
          },
          { status: 503 }
        );
      }
    }

    const session = await createPairingSessionAsync({
      outputDeviceLabel: body.outputDeviceLabel,
      inputDeviceLabel: body.inputDeviceLabel,
    });

    const selectedLanIp =
      body.preferredLanIp && lan.lanAddresses.includes(body.preferredLanIp)
        ? body.preferredLanIp
        : lan.lanAddresses[0] || '';

    const protocol =
      req.headers.get('x-forwarded-proto') ||
      url.protocol.replace(':', '') ||
      (isCloudEnvironment ? 'https' : 'http');

    const localLanBaseUrl = selectedLanIp ? `http://${selectedLanIp}:${lan.port}` : '';
    const cloudBaseUrl = `${protocol}://${hostHeader}`;

    const modeParam =
      activeMode === 'local_lan'
        ? 'lan'
        : activeMode === 'cloud_redis'
          ? 'redis'
          : 'cloud';

    const targetBaseUrl =
      activeMode === 'local_lan' ? localLanBaseUrl : cloudBaseUrl;

    const displayUrl = `${targetBaseUrl}/sonicpod/display?code=${encodeURIComponent(session.code)}&k=${encodeURIComponent(session.pairSecret)}&mode=${modeParam}`;

    const alternateUrls =
      activeMode === 'local_lan'
        ? lan.lanAddresses.map(
            (ip) =>
              `http://${ip}:${lan.port}/sonicpod/display?code=${encodeURIComponent(session.code)}&k=${encodeURIComponent(session.pairSecret)}&mode=lan`
          )
        : [];

    const qrSvg = await renderQrSvg(displayUrl);
    if (!qrSvg) {
      return NextResponse.json(
        {
          success: false,
          errorCode: 'QR_GENERATION_FAILED',
          error: 'Could not render pairing QR code.',
        },
        { status: 500 }
      );
    }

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
        lanUnavailableReason: null,
      },
    });
  } catch (error) {
    console.error('[SonicPod Pair API] POST Error:', error);
    return NextResponse.json(
      { success: false, errorCode: 'PAIR_INTERNAL_ERROR', error: 'Failed to create phone companion pairing session.' },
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
