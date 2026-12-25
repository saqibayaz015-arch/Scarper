import test from 'node:test';
import assert from 'node:assert/strict';
import { privateJsonResponse } from './private-response';

test('privateJsonResponse marks successful responses private and non-cacheable', async () => {
  const response = privateJsonResponse({ value: 42 });
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
  assert.deepEqual(await response.json(), { value: 42 });
});

test('privateJsonResponse preserves status and unrelated headers', async () => {
  const response = privateJsonResponse(
    { error: 'Unavailable' },
    { status: 503, headers: { 'Retry-After': '30', 'X-Request-Id': 'req-123' } }
  );

  assert.equal(response.status, 503);
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
  assert.equal(response.headers.get('Retry-After'), '30');
  assert.equal(response.headers.get('X-Request-Id'), 'req-123');
});

test('privateJsonResponse overrides weaker caller cache directives', () => {
  const response = privateJsonResponse(
    { ok: true },
    { headers: { 'Cache-Control': 'public, max-age=3600' } }
  );
  assert.equal(response.headers.get('Cache-Control'), 'private, no-store');
});
