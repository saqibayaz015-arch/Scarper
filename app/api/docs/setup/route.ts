import { NextRequest } from 'next/server';
import { privateJsonResponse } from '@/lib/http/private-response';
import { claimDocsPassword, issueDocsSessionToken } from '@/lib/docs-auth';
import { getSafeDbErrorInfo } from '@/lib/db';
import { checkRateLimit, getClientIpFromHeaders } from '@/lib/rate-limit';

export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  const clientIp = getClientIpFromHeaders(req.headers);
  let limit;
  try {
    limit = await checkRateLimit(`docs-setup:${clientIp}`, 5, 5 * 60_000);
  } catch (error) {
    console.error('Distributed rate limiter unavailable:', getSafeDbErrorInfo(error));
    return privateJsonResponse(
      { error: 'Rate limiting is temporarily unavailable. Please try again shortly.' },
      { status: 503, headers: { 'Retry-After': '30', 'Cache-Control': 'no-store' } }
    );
  }
  if (!limit.allowed) {
    return privateJsonResponse(
      { error: `Too many setup attempts. Please wait ${limit.retryAfterSec}s.` },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec), 'Cache-Control': 'no-store' } }
    );
  }

  let body: { password?: unknown };
  try {
    body = (await req.json()) as { password?: unknown };
  } catch {
    return privateJsonResponse(
      { error: 'Invalid JSON request body.' },
      { status: 400, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const result = claimDocsPassword(body.password);
  if (!result.ok) {
    return privateJsonResponse(
      { error: result.error },
      { status: result.status, headers: { 'Cache-Control': 'no-store' } }
    );
  }

  const { token, expiresAt } = issueDocsSessionToken();
  return privateJsonResponse(
    { token, expiresAt },
    { status: 201, headers: { 'Cache-Control': 'no-store' } }
  );
}
