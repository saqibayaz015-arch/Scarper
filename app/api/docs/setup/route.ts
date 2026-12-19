import { NextRequest, NextResponse } from 'next/server';
import { claimDocsPassword, issueDocsSessionToken } from '@/lib/docs-auth';
import { checkRateLimit, getClientIpFromHeaders } from '@/lib/rate-limit';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  const clientIp = getClientIpFromHeaders(req.headers);
  const limit = checkRateLimit(`docs-setup:${clientIp}`, 5, 5 * 60_000);
  if (!limit.allowed) {
    return NextResponse.json(
      { error: `Too many setup attempts. Please wait ${limit.retryAfterSec}s.` },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec), 'Cache-Control': 'no-store' } }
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

  const result = claimDocsPassword(body.password);
  if (!result.ok) {
    return NextResponse.json(
      { error: result.error },
      { status: result.status, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const { token, expiresAt } = issueDocsSessionToken();
  return NextResponse.json(
    { token, expiresAt },
    { status: 201, headers: { 'Cache-Control': 'no-store' } }
  );
}
