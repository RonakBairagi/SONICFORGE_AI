import { NextRequest, NextResponse } from 'next/server';
import {
  getStemBackendResolution,
  resolveActiveLocalServerUrl,
  getStemBackendHeaders,
} from '@/lib/local-stem-config';

export const dynamic = 'force-dynamic';
export const maxDuration = 10;

export async function POST(req: NextRequest) {
  const config = getStemBackendResolution();
  if (!config.isConfigured || !config.url) {
    return NextResponse.json(
      { error: config.error || 'Local Demucs backend unavailable.', code: 'BACKEND_UNAVAILABLE' },
      { status: 503 }
    );
  }

  const activeUrl = await resolveActiveLocalServerUrl();
  if (!activeUrl) {
    return NextResponse.json(
      { error: 'Demucs backend is offline.', code: 'BACKEND_UNAVAILABLE' },
      { status: 503 }
    );
  }

  try {
    const { searchParams } = new URL(req.url);
    const jobId = searchParams.get('jobId') || '';
    if (!jobId) {
      return NextResponse.json({ error: 'jobId is required', code: 'MISSING_JOB_ID' }, { status: 400 });
    }

    const res = await fetch(`${activeUrl}/cancel/${encodeURIComponent(jobId)}`, {
      method: 'POST',
      headers: getStemBackendHeaders(),
      cache: 'no-store',
    });

    const data = await res.json().catch(() => ({}));
    return NextResponse.json(data, { status: res.ok ? 200 : res.status });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : 'Unable to cancel local stem job.' },
      { status: 500 }
    );
  }
}
