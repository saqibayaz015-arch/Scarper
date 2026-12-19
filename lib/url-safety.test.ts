import test from 'node:test';
import assert from 'node:assert/strict';
import { isPrivateOrReservedIp, normalizeTargetUrl, UnsafeUrlError } from './url-safety';

test('normalizeTargetUrl accepts valid http/https URLs and prepends https', () => {
  assert.equal(normalizeTargetUrl('example.com').toString(), 'https://example.com/');
  assert.equal(normalizeTargetUrl('https://acme.org/contact#top').toString(), 'https://acme.org/contact');
});

test('normalizeTargetUrl rejects unsafe schemes, localhost, credentials, and private IPs', () => {
  assert.throws(() => normalizeTargetUrl(''), UnsafeUrlError);
  assert.throws(() => normalizeTargetUrl('file:///etc/passwd'), UnsafeUrlError);
  assert.throws(() => normalizeTargetUrl('ftp://example.com'), UnsafeUrlError);
  assert.throws(() => normalizeTargetUrl('javascript:alert(1)'), UnsafeUrlError);
  assert.throws(() => normalizeTargetUrl('http://localhost:3000'), UnsafeUrlError);
  assert.throws(() => normalizeTargetUrl('http://localhost./'), UnsafeUrlError);
  assert.throws(() => normalizeTargetUrl('http://127.0.0.1'), UnsafeUrlError);
  assert.throws(() => normalizeTargetUrl('http://[::1]/'), UnsafeUrlError);
  assert.throws(() => normalizeTargetUrl('http://169.254.169.254/latest/meta-data'), UnsafeUrlError);
  assert.throws(() => normalizeTargetUrl('http://user:pass@example.com'), UnsafeUrlError);
  assert.throws(() => normalizeTargetUrl('https://example.com:8443'), UnsafeUrlError);
});

test('isPrivateOrReservedIp flags loopback, private, link-local, and IPv4-mapped IPv6 addresses', () => {
  assert.equal(isPrivateOrReservedIp('127.0.0.1'), true);
  assert.equal(isPrivateOrReservedIp('10.0.0.5'), true);
  assert.equal(isPrivateOrReservedIp('172.16.4.2'), true);
  assert.equal(isPrivateOrReservedIp('192.168.1.10'), true);
  assert.equal(isPrivateOrReservedIp('169.254.169.254'), true);
  assert.equal(isPrivateOrReservedIp('100.64.0.1'), true);
  assert.equal(isPrivateOrReservedIp('::1'), true);
  assert.equal(isPrivateOrReservedIp('::ffff:127.0.0.1'), true);
  assert.equal(isPrivateOrReservedIp('93.184.216.34'), false);
  assert.equal(isPrivateOrReservedIp('8.8.8.8'), false);
});
