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


test('resolveSafePublicAddress returns the verified address for public IP literals', async () => {
  const { resolveSafePublicAddress } = await import('./url-safety');
  assert.equal(await resolveSafePublicAddress(new URL('https://93.184.216.34/')), '93.184.216.34');
  await assert.rejects(
    resolveSafePublicAddress(new URL('http://127.0.0.1/')),
    UnsafeUrlError
  );
});

test('resolveSafePublicAddress rejects a hostname with any private DNS answer', async () => {
  const { resolveSafePublicAddress } = await import('./url-safety');
  const mixedAnswerLookup = (async () => [
    { address: '93.184.216.34', family: 4 },
    { address: '10.0.0.8', family: 4 },
  ]) as unknown as typeof import('node:dns/promises').lookup;

  await assert.rejects(
    resolveSafePublicAddress(new URL('https://example.com/'), mixedAnswerLookup),
    UnsafeUrlError
  );
});

test('resolveSafePublicAddress uses the verified public DNS answer', async () => {
  const { resolveSafePublicAddress } = await import('./url-safety');
  let queriedHost = '';
  const publicLookup = (async (hostname: string) => {
    queriedHost = hostname;
    return [{ address: '93.184.216.34', family: 4 }];
  }) as unknown as typeof import('node:dns/promises').lookup;

  assert.equal(
    await resolveSafePublicAddress(new URL('https://example.com/'), publicLookup),
    '93.184.216.34'
  );
  assert.equal(queriedHost, 'example.com');
});
