import test from 'node:test';
import assert from 'node:assert/strict';
import { getClientIpFromHeaders } from './rate-limit';

test('getClientIpFromHeaders uses the first forwarded IP', () => {
  const headers = new Headers({ 'x-forwarded-for': '203.0.113.1, 10.0.0.1' });
  assert.equal(getClientIpFromHeaders(headers), '203.0.113.1');
});

test('getClientIpFromHeaders falls back to real IP then anonymous', () => {
  assert.equal(
    getClientIpFromHeaders(new Headers({ 'x-real-ip': '203.0.113.2' })),
    '203.0.113.2'
  );
  assert.equal(getClientIpFromHeaders(new Headers()), 'anonymous');
});
