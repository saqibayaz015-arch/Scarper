import { sql } from 'drizzle-orm';
import { getDb } from './db';

export const DEFAULT_MONTHLY_SCRAPE_QUOTA = 1_000;

export interface UsageSnapshot {
  used: number;
  limit: number;
  remaining: number;
  periodStart: string;
  resetsAt: string;
}

function getCurrentPeriod(now = new Date()) {
  const start = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const end = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  return { start, end };
}

export async function getMonthlyUsage(
  userId: string,
  limit = DEFAULT_MONTHLY_SCRAPE_QUOTA
): Promise<UsageSnapshot> {
  if (!userId.trim() || !Number.isInteger(limit) || limit < 1) {
    throw new Error('Invalid monthly usage configuration.');
  }
  const db = getDb();
  if (!db) throw new Error('Monthly usage tracking requires DATABASE_URL.');

  const { start, end } = getCurrentPeriod();
  const result = await db.execute(sql`
    SELECT units_used
    FROM monthly_usage
    WHERE user_id = ${userId} AND period_start = ${start.toISOString().slice(0, 10)}::date
    LIMIT 1
  `);
  const used = Math.max(0, Number((result.rows[0] as { units_used?: number } | undefined)?.units_used ?? 0));
  return {
    used,
    limit,
    remaining: Math.max(0, limit - used),
    periodStart: start.toISOString(),
    resetsAt: end.toISOString(),
  };
}

/**
 * Atomically reserves scrape units for the current UTC calendar month.
 * Concurrent requests cannot push a user over their monthly quota.
 * Units represent URLs accepted for processing, including URLs that later fail.
 */
export async function reserveMonthlyUsage(
  userId: string,
  units: number,
  limit = DEFAULT_MONTHLY_SCRAPE_QUOTA
): Promise<{ allowed: boolean } & UsageSnapshot> {
  if (!userId.trim() || !Number.isInteger(units) || units < 1 ||
      !Number.isInteger(limit) || limit < 1 || units > limit) {
    throw new Error('Invalid monthly usage reservation.');
  }
  const db = getDb();
  if (!db) throw new Error('Monthly usage tracking requires DATABASE_URL.');

  const { start, end } = getCurrentPeriod();
  const reserved = await db.execute(sql`
    INSERT INTO monthly_usage (user_id, period_start, units_used, updated_at)
    VALUES (${userId}, ${start.toISOString().slice(0, 10)}::date, ${units}, now())
    ON CONFLICT (user_id, period_start) DO UPDATE SET
      units_used = monthly_usage.units_used + EXCLUDED.units_used,
      updated_at = now()
    WHERE monthly_usage.units_used + EXCLUDED.units_used <= ${limit}
    RETURNING units_used
  `);

  let used: number;
  if (reserved.rows.length > 0) {
    used = Number((reserved.rows[0] as { units_used: number }).units_used);
  } else {
    const current = await db.execute(sql`
      SELECT units_used
      FROM monthly_usage
      WHERE user_id = ${userId} AND period_start = ${start.toISOString().slice(0, 10)}::date
      LIMIT 1
    `);
    used = Math.max(0, Number((current.rows[0] as { units_used?: number } | undefined)?.units_used ?? 0));
  }

  return {
    allowed: reserved.rows.length > 0,
    used,
    limit,
    remaining: Math.max(0, limit - used),
    periodStart: start.toISOString(),
    resetsAt: end.toISOString(),
  };
}
