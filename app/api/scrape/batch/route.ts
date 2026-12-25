import { NextRequest, NextResponse } from 'next/server';
import { privateJsonResponse } from '@/lib/http/private-response';
import {
  extractDomainLabel,
  mapWithConcurrency,
  MAX_BATCH_URLS,
  parseUrlInput,
} from '@/lib/batch-utils';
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
export const maxDuration = 60;

const BATCH_CONCURRENCY = 4;

interface BatchRequestPayload {
  urls?: unknown;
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

  const startedAt = Date.now();
  const clientIp = getClientIpFromHeaders(req.headers);
  let userLimit;
  let limit;
  try {
    userLimit = await checkRateLimit(`batch:user:${user.id}`, 5, 60_000);
    limit = await checkRateLimit(`batch:ip:${clientIp}`, 10, 60_000);
  } catch (error) {
    console.error('Distributed rate limiter unavailable:', getSafeDbErrorInfo(error));
    return privateJsonResponse(
      { error: 'Rate limiting is temporarily unavailable. Please try again shortly.' },
      { status: 503, headers: { 'Retry-After': '30' } }
    );
  }
  if (!userLimit.allowed) {
    return privateJsonResponse(
      { error: `Your account has reached the batch-scrape limit. Please wait ${userLimit.retryAfterSec}s.` },
      { status: 429, headers: { 'Retry-After': String(userLimit.retryAfterSec) } }
    );
  }
  if (!limit.allowed) {
    return privateJsonResponse(
      { error: `Too many batch requests. Please wait ${limit.retryAfterSec}s before trying again.` },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSec) } }
    );
  }

  let body: BatchRequestPayload;
  try {
    body = (await req.json()) as BatchRequestPayload;
  } catch {
    return privateJsonResponse({ error: 'Invalid JSON request body.' }, { status: 400 });
  }

  let rawUrls: string[] = [];
  if (Array.isArray(body.urls)) {
    const joined = body.urls
      .filter((u): u is string => typeof u === 'string' && u.trim().length > 0)
      .join('\n');
    rawUrls = parseUrlInput(joined, MAX_BATCH_URLS).urls;
  } else if (typeof body.urls === 'string') {
    rawUrls = parseUrlInput(body.urls, MAX_BATCH_URLS).urls;
  }

  if (rawUrls.length === 0) {
    return privateJsonResponse(
      { error: 'Please provide at least one website URL to scrape.' },
      { status: 400 }
    );
  }

  let quota;
  try {
    quota = await reserveMonthlyUsage(user.id, rawUrls.length);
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
        error: 'Your monthly scrape quota does not have enough remaining units for this batch.',
        usage: {
          requested: rawUrls.length,
          used: quota.used,
          limit: quota.limit,
          remaining: quota.remaining,
          resetsAt: quota.resetsAt,
        },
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
  const wantsJsonOnly = req.nextUrl.searchParams.get('stream') === 'false';

  if (wantsJsonOnly) {
    const items = await mapWithConcurrency(rawUrls, BATCH_CONCURRENCY, async (url, index) => {
      const itemStart = Date.now();
      try {
        const result = await scrapeSingleWebsite(url, options);
        if (!result.cached) {
          await saveScrapeReport(result, user.id, workspaceId).catch((dbErr) =>
            console.error('Failed to persist batch report to Neon:', getSafeDbErrorInfo(dbErr))
          );
        }
        return {
          index,
          url,
          domain: result.domain,
          status: 'done' as const,
          cached: Boolean(result.cached),
          engineUsed: result.engineUsed ?? 'http-fast',
          durationMs: Date.now() - itemStart,
          result,
        };
      } catch (err) {
        const { message } = formatScrapeError(err);
        return {
          index,
          url,
          domain: extractDomainLabel(url),
          status: 'error' as const,
          durationMs: Date.now() - itemStart,
          error: message,
        };
      }
    });

    return privateJsonResponse({
      total: items.length,
      succeeded: items.filter((i) => i.status === 'done').length,
      failed: items.filter((i) => i.status === 'error').length,
      totalDurationMs: Date.now() - startedAt,
      items,
    });
  }

  // Progressive NDJSON stream: each website streams to the UI the instant it completes
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    async start(controller) {
      const send = (payload: unknown) => {
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(payload)}\n`));
        } catch {
          // client disconnected
        }
      };

      send({
        type: 'start',
        total: rawUrls.length,
        urls: rawUrls.map((url, index) => ({
          index,
          url,
          domain: extractDomainLabel(url),
        })),
      });

      let succeeded = 0;
      let failed = 0;

      await mapWithConcurrency(rawUrls, BATCH_CONCURRENCY, async (url, index) => {
        const itemStart = Date.now();
        const domain = extractDomainLabel(url);
        send({ type: 'progress', index, url, domain, status: 'scanning' });

        try {
          const result = await scrapeSingleWebsite(url, options);
          if (!result.cached) {
            await saveScrapeReport(result, user.id, workspaceId).catch((dbErr) =>
              console.error('Failed to persist streamed batch report to Neon:', getSafeDbErrorInfo(dbErr))
            );
          }
          succeeded += 1;
          send({
            type: 'item',
            index,
            url,
            domain: result.domain,
            status: 'done',
            cached: Boolean(result.cached),
            engineUsed: result.engineUsed ?? 'http-fast',
            durationMs: Date.now() - itemStart,
            result,
          });
        } catch (err) {
          failed += 1;
          const { message } = formatScrapeError(err);
          send({
            type: 'item',
            index,
            url,
            domain,
            status: 'error',
            durationMs: Date.now() - itemStart,
            error: message,
          });
        }
      });

      send({
        type: 'done',
        total: rawUrls.length,
        succeeded,
        failed,
        totalDurationMs: Date.now() - startedAt,
      });

      try {
        controller.close();
      } catch {
        // already closed
      }
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'application/x-ndjson; charset=utf-8',
      'Cache-Control': 'private, no-store, no-transform',
      Connection: 'keep-alive',
    },
  });
}
