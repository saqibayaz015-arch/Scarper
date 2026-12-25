import test from 'node:test';
import assert from 'node:assert/strict';
import { getClientIpFromHeaders } from './rate-limit';
import { checkPlacesSearchRateLimits } from './places-rate-limit';

test('getClientIpFromHeaders prefers the platform real IP over forwarded values', () => {
  const headers = new Headers({
    'x-real-ip': '203.0.113.9',
    'x-forwarded-for': '198.51.100.77, 10.0.0.1',
  });
  assert.equal(getClientIpFromHeaders(headers), '203.0.113.9');
});

test('getClientIpFromHeaders uses first forwarded IP only when real IP is absent', () => {
  const headers = new Headers({ 'x-forwarded-for': '203.0.113.1, 10.0.0.1' });
  assert.equal(getClientIpFromHeaders(headers), '203.0.113.1');
});

test('getClientIpFromHeaders falls back to anonymous when no IP headers exist', () => {
  assert.equal(getClientIpFromHeaders(new Headers()), 'anonymous');
});

test('Places search applies independent per-user and per-IP limits', async () => {
  const calls: Array<[string, number, number]> = [];
  const check = async (key: string, maxRequests: number, windowMs: number) => {
    calls.push([key, maxRequests, windowMs]);
    return { allowed: true, retryAfterSec: 0 };
  };

  const result = await checkPlacesSearchRateLimits('user-123', '203.0.113.9', check);

  assert.deepEqual(calls, [
    ['places:user:user-123', 12, 60_000],
    ['places:ip:203.0.113.9', 36, 60_000],
  ]);
  assert.equal(result.userLimit.allowed, true);
  assert.equal(result.ipLimit.allowed, true);
});

test('Places search returns both independent rate-limit decisions', async () => {
  const check = async (key: string) => ({
    allowed: !key.startsWith('places:user:'),
    retryAfterSec: 17,
  });

  const result = await checkPlacesSearchRateLimits('blocked-user', '203.0.113.9', check);
  assert.deepEqual(result.userLimit, { allowed: false, retryAfterSec: 17 });
  assert.deepEqual(result.ipLimit, { allowed: true, retryAfterSec: 17 });
});
