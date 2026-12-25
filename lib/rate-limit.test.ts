import test from 'node:test';
import assert from 'node:assert/strict';
import { getClientIpFromHeaders } from './rate-limit';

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
