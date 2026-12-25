import { NextRequest, NextResponse } from 'next/server';
import {
  getDocsAuthStatus,
  issueDocsSessionToken,
  verifyDocsPassword,
} from '@/lib/docs-auth';
import { getSafeDbErrorInfo } from '@/lib/db';
import { checkRateLimit, getClientIpFromHeaders } from '@/lib/rate-limit';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  const clientIp = getClientIpFromHeaders(req.headers);
  let limit;
  try {
    limit = await checkRateLimit(`docs-auth:${clientIp}`, 10, 5 * 60_000);
  } catch (error) {
    console.error('Distributed rate limiter unavailable:', getSafeDbErrorInfo(error));
    return NextResponse.json(
      { error: 'Rate limiting is temporarily unavailable. Please try again shortly.' },
      { status: 503, headers: { 'Retry-After': '30', 'Cache-Control': 'no-store' } }
    );
  }
  if (!limit.allowed) {
    return NextResponse.json(
      { error: `Too many attempts. Please wait ${limit.retryAfterSec}s before trying again.` },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec), 'Cache-Control': 'no-store' } }
    );
  }

  const { configured } = getDocsAuthStatus();
  if (!configured) {
    return NextResponse.json(
      { error: 'API docs password has not been set up yet.' },
      { status: 409, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  let body: { password?: unknown };
  try {
    body = (await req.json()) as { password?: unknown };
  } catch {
    return NextResponse.json(
      { error: 'Invalid JSON request body.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  if (!verifyDocsPassword(body.password)) {
    return NextResponse.json(
      { error: 'Incorrect password. Please try again.' },
      { status: 401, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const { token, expiresAt } = issueDocsSessionToken();
  return NextResponse.json(
    { token, expiresAt },
    { headers: { 'Cache-Control': 'no-store' } }
  );
}
