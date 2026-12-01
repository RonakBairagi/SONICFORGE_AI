import test from 'node:test';
import assert from 'node:assert/strict';

const { parseElevenLabsError } = await import('../src/lib/elevenlabs.ts');

test('parseElevenLabsError detects 401 quota_exceeded and avoids misreporting as invalid API key', () => {
  const body = JSON.stringify({
    detail: {
      type: 'invalid_request',
      code: 'quota_exceeded',
      message:
        'This request exceeds your quota of 10000. You have 5 credits remaining, while 20 credits are required for this request.',
      status: 'quota_exceeded',
    },
  });

  const parsed = parseElevenLabsError(401, body);
  assert.equal(parsed.code, 'QUOTA_EXCEEDED');
  assert.equal(parsed.status, 402);
  assert.equal(parsed.isQuotaExceeded, true);
  assert.match(parsed.message, /quota exceeded/i);
  assert.match(parsed.message, /5 credits remaining/i);
});

test('parseElevenLabsError detects 402 paid_plan_required without marking quota_exceeded', () => {
  const body = JSON.stringify({
    detail: {
      type: 'payment_required',
      code: 'paid_plan_required',
      message: 'Music API is not available for free users. Please upgrade to a paid plan to use the API.',
      status: 'limited_access',
    },
  });

  const parsed = parseElevenLabsError(402, body);
  assert.equal(parsed.code, 'PAID_PLAN_REQUIRED');
  assert.equal(parsed.status, 402);
  assert.equal(parsed.isPaidPlanRequired, true);
  assert.equal(parsed.isQuotaExceeded, false);
});

test('parseElevenLabsError reports true 401 authentication failure as UNAUTHORIZED', () => {
  const body = JSON.stringify({
    detail: {
      status: 'invalid_api_key',
      message: 'Invalid API key provided.',
    },
  });

  const parsed = parseElevenLabsError(401, body);
  assert.equal(parsed.code, 'UNAUTHORIZED');
  assert.equal(parsed.status, 401);
  assert.equal(parsed.isQuotaExceeded, false);
  assert.match(parsed.message, /Invalid API key/i);
});

test('parseElevenLabsError handles 429 rate limit and non-JSON gateway responses cleanly', () => {
  const rate = parseElevenLabsError(429, JSON.stringify({ detail: 'Too many requests' }));
  assert.equal(rate.code, 'RATE_LIMIT_EXCEEDED');
  assert.equal(rate.status, 429);

  const htmlErr = parseElevenLabsError(502, '<html><body>Bad Gateway</body></html>');
  assert.equal(htmlErr.status, 502);
  assert.equal(htmlErr.code, 'PROVIDER_ERROR');
  assert.match(htmlErr.message, /status 502/i);
});
