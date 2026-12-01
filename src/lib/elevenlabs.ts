/**
 * Shared server-side helpers for ElevenLabs API integrations.
 * Never import this module from client components.
 */

export interface ParsedProviderError {
  status: number;
  code: string;
  message: string;
  isPaidPlanRequired: boolean;
  isQuotaExceeded: boolean;
}

export function getElevenLabsApiKey(): string | null {
  const key = (process.env.ELEVENLABS_API_KEY || process.env.ELEVEN_LABS_API_KEY)?.trim();
  return key && key.length > 0 ? key : null;
}

/**
 * Parses ElevenLabs HTTP error responses accurately.
 * Note: ElevenLabs frequently returns HTTP 401 with detail.code === "quota_exceeded"
 * when account credits run out, which must not be misreported as an invalid API key.
 */
export function parseElevenLabsError(status: number, rawBody: string): ParsedProviderError {
  let detailCode = '';
  let detailStatus = '';
  let detailMessage = '';

  try {
    const parsed = JSON.parse(rawBody) as {
      detail?: string | { code?: string; status?: string; message?: string; type?: string };
      error?: string;
      message?: string;
    };

    if (typeof parsed.detail === 'string') {
      detailMessage = parsed.detail;
    } else if (parsed.detail && typeof parsed.detail === 'object') {
      detailCode = parsed.detail.code || '';
      detailStatus = parsed.detail.status || '';
      detailMessage = parsed.detail.message || '';
    } else if (typeof parsed.error === 'string') {
      detailMessage = parsed.error;
    } else if (typeof parsed.message === 'string') {
      detailMessage = parsed.message;
    }
  } catch {
    // Raw text fallback when provider or gateway returns non-JSON
  }

  const combinedLower = `${detailCode} ${detailStatus} ${detailMessage} ${rawBody}`.toLowerCase();

  const isPaidPlanRequired =
    status === 402 ||
    detailCode === 'paid_plan_required' ||
    combinedLower.includes('paid plan') ||
    combinedLower.includes('paid_plan_required');

  const isQuotaExceeded =
    detailCode === 'quota_exceeded' ||
    detailStatus === 'quota_exceeded' ||
    combinedLower.includes('quota_exceeded') ||
    combinedLower.includes('credits remaining') ||
    combinedLower.includes('exceeds your quota');

  if (isQuotaExceeded) {
    return {
      status: 402,
      code: 'QUOTA_EXCEEDED',
      message: detailMessage
        ? `ElevenLabs credit quota exceeded: ${detailMessage}`
        : 'ElevenLabs account credits are exhausted. Please top up credits or switch to an account with available quota.',
      isPaidPlanRequired,
      isQuotaExceeded: true,
    };
  }

  if (isPaidPlanRequired) {
    return {
      status: 402,
      code: 'PAID_PLAN_REQUIRED',
      message: detailMessage || 'This ElevenLabs Music model requires a paid ElevenLabs plan.',
      isPaidPlanRequired: true,
      isQuotaExceeded: false,
    };
  }

  if (status === 401) {
    return {
      status: 401,
      code: 'UNAUTHORIZED',
      message:
        detailMessage ||
        'Invalid or unauthorized ElevenLabs API key. Please verify ELEVENLABS_API_KEY in your server environment.',
      isPaidPlanRequired: false,
      isQuotaExceeded: false,
    };
  }

  if (status === 403) {
    return {
      status: 403,
      code: 'FORBIDDEN',
      message: detailMessage || 'ElevenLabs API key lacks permission for this endpoint.',
      isPaidPlanRequired: false,
      isQuotaExceeded: false,
    };
  }

  if (status === 429) {
    return {
      status: 429,
      code: 'RATE_LIMIT_EXCEEDED',
      message: detailMessage || 'ElevenLabs rate limit reached. Please wait 60 seconds before retrying.',
      isPaidPlanRequired: false,
      isQuotaExceeded: false,
    };
  }

  return {
    status: status >= 400 ? status : 502,
    code: detailCode ? detailCode.toUpperCase() : 'PROVIDER_ERROR',
    message: detailMessage || `ElevenLabs API returned status ${status}: ${rawBody.slice(0, 200)}`,
    isPaidPlanRequired: false,
    isQuotaExceeded: false,
  };
}

/**
 * Emits safe server-side diagnostic logs without secrets or full user lyrics.
 */
export function logProviderEvent(params: {
  requestId: string;
  route: string;
  provider: string;
  status: number;
  elapsedMs: number;
  code?: string;
  modelId?: string;
}): void {
  const { requestId, route, provider, status, elapsedMs, code, modelId } = params;
  console.info(
    `[AudioAPI][${requestId}] route=${route} provider=${provider} status=${status} elapsedMs=${elapsedMs}${
      modelId ? ` model=${modelId}` : ''
    }${code ? ` code=${code}` : ''}`
  );
}
