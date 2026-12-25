import { describe, expect, test } from 'bun:test';
import { getClientIpFromHeaders } from './rate-limit';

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
