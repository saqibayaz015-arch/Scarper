import { NextResponse } from 'next/server';

/**
 * Return JSON that must never be stored by a browser or shared cache.
 * Caller-provided headers are preserved, but Cache-Control is always private.
 */
export function privateJsonResponse(body: unknown, init: ResponseInit = {}) {
  const headers = new Headers(init.headers);
  headers.set('Cache-Control', 'private, no-store');
  return NextResponse.json(body, { ...init, headers });
}
