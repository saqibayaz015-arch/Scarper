import { NextRequest, NextResponse } from 'next/server';
import { privateJsonResponse } from '@/lib/http/private-response';
import { getSafeDbErrorInfo } from '@/lib/db';
import { getAuthenticatedUser, unauthorizedResponse } from '@/lib/auth/require-user';
import { saveScrapeReport } from '@/lib/db/repository';
import { getPersonalWorkspaceId } from '@/lib/workspaces/get-personal-workspace-id';
import { checkRateLimit, getClientIpFromHeaders } from '@/lib/rate-limit';
import { reserveMonthlyUsage } from '@/lib/usage-quota';
import {
  formatScrapeError,
  normalizeScrapeOptions,
  scrapeSingleWebsite,
} from '@/lib/scrape-engine';

export const runtime = 'nodejs';
export const maxDuration = 45;

interface RequestPayload {
  url?: unknown;
  crawlSubpages?: unknown;
  maxPages?: unknown;
  scrapeSocials?: unknown;
  forceRefresh?: unknown;
  renderMode?: unknown;
}

export async function POST(req: NextRequest) {
  const user = await getAuthenticatedUser();
  if (!user) return unauthorizedResponse();

  const workspaceId = await getPersonalWorkspaceId(user.id);
  if (!workspaceId) return privateJsonResponse({ error: 'Workspace is unavailable.' }, { status: 503 });

  const clientIp = getClientIpFromHeaders(req.headers);
  let userLimit;
  let limit;
  try {
    userLimit = await checkRateLimit(`single:user:${user.id}`, 15, 60_000);
    limit = await checkRateLimit(`single:ip:${clientIp}`, 25, 60_000);
  } catch (error) {
    console.error('Distributed rate limiter unavailable:', getSafeDbErrorInfo(error));
    return privateJsonResponse(
      { error: 'Rate limiting is temporarily unavailable. Please try again shortly.' },
      { status: 503, headers: { 'Retry-After': '30' } }
    );
  }
  if (!userLimit.allowed) {
    return privateJsonResponse(
      { error: `Your account has reached the single-scrape limit. Please wait ${userLimit.retryAfterSec}s.` },
      { status: 429, headers: { 'Retry-After': String(userLimit.retryAfterSec) } }
    );
  }
  if (!limit.allowed) {
    return privateJsonResponse(
      { error: `Too many requests. Please wait ${limit.retryAfterSec}s before trying again.` },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } }
    );
  }

  let body: RequestPayload;
  try {
    body = (await req.json()) as RequestPayload;
  } catch {
    return privateJsonResponse({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  if (typeof body.url !== 'string' || !body.url.trim()) {
    return privateJsonResponse({ error: 'Please provide a website URL to scrape.' }, { status: 400 });
  }

  let quota;
  try {
    quota = await reserveMonthlyUsage(user.id, 1);
  } catch (error) {
    console.error('Monthly usage reservation unavailable:', getSafeDbErrorInfo(error));
    return privateJsonResponse(
      { error: 'Usage tracking is temporarily unavailable. Please try again shortly.' },
      { status: 503, headers: { 'Retry-After': '30', 'Cache-Control': 'no-store' } }
    );
  }
  if (!quota.allowed) {
    return privateJsonResponse(
      {
        error: 'Your monthly scrape quota has been reached.',
        usage: { used: quota.used, limit: quota.limit, remaining: quota.remaining, resetsAt: quota.resetsAt },
      },
      {
        status: 429,
        headers: {
          'Retry-After': String(Math.max(1, Math.ceil((Date.parse(quota.resetsAt) - Date.now()) / 1000))),
          'X-Usage-Limit': String(quota.limit),
          'X-Usage-Used': String(quota.used),
          'X-Usage-Remaining': String(quota.remaining),
          'Cache-Control': 'no-store',
        },
      }
    );
  }

  const options = normalizeScrapeOptions(body);

  try {
    const result = await scrapeSingleWebsite(body.url, options);
    let savedToDb = false;
    if (!result.cached) {
      try {
        savedToDb = await saveScrapeReport(result, user.id, workspaceId);
      } catch (dbErr) {
        console.error('Failed to persist scrape report to Neon:', getSafeDbErrorInfo(dbErr));
      }
    }
    return privateJsonResponse(result, {
      headers: {
        'X-Cache': result.cached ? 'HIT' : 'MISS',
        'X-DB-Saved': savedToDb ? '1' : '0',
        'X-Engine': result.engineUsed ?? 'http-fast',
      },
    });
  } catch (err) {
    const { message, status } = formatScrapeError(err);
    return privateJsonResponse({ error: message }, { status });
  }
}
