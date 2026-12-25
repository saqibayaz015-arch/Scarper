import { describe, expect, test } from 'bun:test';
import { checkRateLimit, getClientIpFromHeaders } from './rate-limit';

describe('checkRateLimit', () => {
  test('allows requests up to the configured limit, then blocks', () => {
    const key = `unit-test:${crypto.randomUUID()}`;
    expect(checkRateLimit(key, 2, 60_000).allowed).toBe(true);
    expect(checkRateLimit(key, 2, 60_000).allowed).toBe(true);
    const blocked = checkRateLimit(key, 2, 60_000);
    expect(blocked.allowed).toBe(false);
    expect(blocked.retryAfterSec).toBeGreaterThan(0);
  });

  test('keeps separate user buckets isolated', () => {
    const first = `user-a:${crypto.randomUUID()}`;
    const second = `user-b:${crypto.randomUUID()}`;
    expect(checkRateLimit(first, 1, 60_000).allowed).toBe(true);
    expect(checkRateLimit(first, 1, 60_000).allowed).toBe(false);
    expect(checkRateLimit(second, 1, 60_000).allowed).toBe(true);
  });
});

describe('getClientIpFromHeaders', () => {
  test('uses the first forwarded IP', () => {
    const headers = new Headers({ 'x-forwarded-for': '203.0.113.1, 10.0.0.1' });
    expect(getClientIpFromHeaders(headers)).toBe('203.0.113.1');
  });

  test('falls back to real IP then anonymous', () => {
    expect(getClientIpFromHeaders(new Headers({ 'x-real-ip': '203.0.113.2' }))).toBe('203.0.113.2');
    expect(getClientIpFromHeaders(new Headers())).toBe('anonymous');
  });
});
