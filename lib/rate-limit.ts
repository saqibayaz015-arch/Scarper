import { createHash } from 'node:crypto';
import { sql } from 'drizzle-orm';
import { getDb } from './db';

export interface RateLimitDecision {
  allowed: boolean;
  retryAfterSec: number;
}

export function getClientIpFromHeaders(headers: Headers): string {
  // On Vercel, x-real-ip is the platform-provided client address.
  // Prefer it over x-forwarded-for, whose left-most value can be supplied by a client.
  const realIp = headers.get('x-real-ip')?.trim();
  if (realIp) return realIp;

  const forwarded = headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  return 'anonymous';
}

function hashBucketKey(key: string): string {
  return createHash('sha256').update(key).digest('hex');
}

/**
 * Shared fixed-window rate limit backed by Postgres.
 * A single atomic upsert coordinates requests across Vercel instances.
 * Fail closed if the database is unavailable.
 */
export async function checkRateLimit(
  key: string,
  maxRequests: number,
  windowMs: number
): Promise<RateLimitDecision> {
  if (!key.trim() || !Number.isInteger(maxRequests) || maxRequests < 1 ||
      !Number.isFinite(windowMs) || windowMs < 1) {
    throw new Error('Invalid rate limit configuration.');
  }

  const db = getDb();
  if (!db) throw new Error('Distributed rate limiting requires DATABASE_URL.');

  const windowSeconds = Math.max(1, Math.ceil(windowMs / 1000));
  const bucketKey = hashBucketKey(key);
  const result = await db.execute(sql`
    INSERT INTO rate_limit_buckets (bucket_key, window_started_at, request_count, updated_at)
    VALUES (${bucketKey}, now(), 1, now())
    ON CONFLICT (bucket_key) DO UPDATE SET
      window_started_at = CASE
        WHEN rate_limit_buckets.window_started_at <= now() - make_interval(secs => ${windowSeconds})
        THEN now()
        ELSE rate_limit_buckets.window_started_at
      END,
      request_count = CASE
        WHEN rate_limit_buckets.window_started_at <= now() - make_interval(secs => ${windowSeconds})
        THEN 1
        ELSE rate_limit_buckets.request_count + 1
      END,
      updated_at = now()
    RETURNING
      request_count,
      GREATEST(1, CEIL(EXTRACT(EPOCH FROM (
        window_started_at + make_interval(secs => ${windowSeconds}) - now()
      ))))::integer AS retry_after_sec
  `);

  const row = result.rows[0] as
    | { request_count: number; retry_after_sec: number }
    | undefined;
  if (!row) throw new Error('Rate limit database query returned no decision.');

  const allowed = Number(row.request_count) <= maxRequests;
  return {
    allowed,
    retryAfterSec: allowed ? 0 : Math.max(1, Number(row.retry_after_sec) || 1),
  };
}
