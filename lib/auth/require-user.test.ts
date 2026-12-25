import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveAuthenticatedUser } from './require-user';

test('returns the authenticated session user', async () => {
  const user = { id: 'user-123', email: 'user@example.com' };
  const result = await resolveAuthenticatedUser(async () => ({
    data: { user },
    error: null,
  }));
  assert.deepEqual(result, user);
});

test('fails closed when Neon Auth returns a session error', async () => {
  const result = await resolveAuthenticatedUser(async () => ({
    data: { user: { id: 'user-123' } },
    error: new Error('session verification failed'),
  }));
  assert.equal(result, null);
});

test('fails closed when the session has no user', async () => {
  const result = await resolveAuthenticatedUser(async () => ({
    data: { user: null },
    error: null,
  }));
  assert.equal(result, null);
});

test('fails closed when session verification throws', async () => {
  const originalError = console.error;
  console.error = () => {};
  try {
    const result = await resolveAuthenticatedUser(async () => {
      throw new Error('auth service unavailable');
    });
    assert.equal(result, null);
  } finally {
    console.error = originalError;
  }
});
