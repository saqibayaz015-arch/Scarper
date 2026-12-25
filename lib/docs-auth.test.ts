import test from 'node:test';
import assert from 'node:assert/strict';
import {
  claimDocsPassword,
  extractBearerToken,
  getDocsAuthStatus,
  issueDocsSessionToken,
  resetDocsAuthStoreForTests,
  revokeDocsSessionToken,
  validateNewPassword,
  verifyDocsPassword,
  verifyDocsSessionToken,
} from './docs-auth';

test('getDocsAuthStatus reflects env variable or first-run claimed password', () => {
  resetDocsAuthStoreForTests();
  const emptyEnv = {} as unknown as NodeJS.ProcessEnv;
  assert.deepEqual(getDocsAuthStatus(emptyEnv), { configured: false });
  assert.deepEqual(getDocsAuthStatus({ DOCS_PASSWORD: 'EnvPassphrase!123' } as unknown as NodeJS.ProcessEnv), {
    configured: true,
  });
});

test('validateNewPassword rejects missing, short, and oversized passwords', () => {
  assert.equal(validateNewPassword(undefined).ok, false);
  assert.equal(validateNewPassword('short').ok, false);
  assert.equal(validateNewPassword('   1234567   ').ok, false);
  assert.equal(validateNewPassword('a'.repeat(257)).ok, false);
  const ok = validateNewPassword('ValidPass!123');
  assert.equal(ok.ok, true);
  if (ok.ok) assert.equal(ok.value, 'ValidPass!123');
});

test('claimDocsPassword works once atomically, locks afterward, and is overridden by DOCS_PASSWORD', () => {
  resetDocsAuthStoreForTests();
  const emptyEnv = {} as unknown as NodeJS.ProcessEnv;

  const first = claimDocsPassword('ClaimedPass!456', emptyEnv);
  assert.equal(first.ok, true);
  assert.equal(getDocsAuthStatus(emptyEnv).configured, true);
  assert.equal(verifyDocsPassword('ClaimedPass!456', emptyEnv), true);
  assert.equal(verifyDocsPassword('WrongPass!456', emptyEnv), false);

  const second = claimDocsPassword('AnotherPass!789', emptyEnv);
  assert.equal(second.ok, false);
  if (!second.ok) assert.equal(second.status, 409);

  // Environment password always overrides claimed fallback and blocks claim attempts
  const envWithSecret = { DOCS_PASSWORD: 'EnvOverride!999' } as unknown as NodeJS.ProcessEnv;
  assert.equal(verifyDocsPassword('EnvOverride!999', envWithSecret), true);
  assert.equal(verifyDocsPassword('ClaimedPass!456', envWithSecret), false);

  resetDocsAuthStoreForTests();
  const blockedWhenEnvSet = claimDocsPassword('FreshPass!111', envWithSecret);
  assert.equal(blockedWhenEnvSet.ok, false);
  if (!blockedWhenEnvSet.ok) assert.equal(blockedWhenEnvSet.status, 409);
});

test('session tokens verify, reject tampering/expiry, rotate with password, and honor revocation', () => {
  resetDocsAuthStoreForTests();
  const env = { DOCS_PASSWORD: 'RotatePass!100' } as unknown as NodeJS.ProcessEnv;
  const now = 1_700_000_000_000;

  const { token } = issueDocsSessionToken(env, now, 60);
  const payload = verifyDocsSessionToken(token, env, now + 10_000);
  assert.ok(payload);
  assert.equal(payload.sub, 'docs');

  // Tampered payload or signature
  const [p, s] = token.split('.');
  const flippedPayload = (p[0] === 'A' ? 'B' : 'A') + p.slice(1);
  assert.equal(verifyDocsSessionToken(`${flippedPayload}.${s}`, env, now + 10_000), null);
  const flippedSig = (s[0] === 'A' ? 'B' : 'A') + s.slice(1);
  assert.equal(verifyDocsSessionToken(`${p}.${flippedSig}`, env, now + 10_000), null);
  assert.equal(verifyDocsSessionToken('not-a-valid-token', env, now), null);

  // Expired token
  assert.equal(verifyDocsSessionToken(token, env, now + 61_000), null);

  // Rotating DOCS_PASSWORD invalidates previous token when DOCS_SESSION_SECRET is unset
  assert.equal(
    verifyDocsSessionToken(token, { DOCS_PASSWORD: 'RotatePass!200' } as unknown as NodeJS.ProcessEnv, now + 10_000),
    null
  );

  // Revocation
  revokeDocsSessionToken(token, env, now + 10_000);
  assert.equal(verifyDocsSessionToken(token, env, now + 15_000), null);
});

test('extractBearerToken extracts well-formed Bearer tokens only', () => {
  assert.equal(extractBearerToken('Bearer abc_123.def-456'), 'abc_123.def-456');
  assert.equal(extractBearerToken('  Bearer   xyz.789  '), 'xyz.789');
  assert.equal(extractBearerToken('Basic abc.def'), null);
  assert.equal(extractBearerToken('Bearer missingdot'), null);
  assert.equal(extractBearerToken('Bearer a.b extra'), null);
  assert.equal(extractBearerToken(null), null);
});
