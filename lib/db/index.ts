import { neon } from '@neondatabase/serverless';
import { drizzle, type NeonHttpDatabase } from 'drizzle-orm/neon-http';
import * as schema from './schema';

export type AppDatabase = NeonHttpDatabase<typeof schema>;

let cachedDb: AppDatabase | null = null;
let cachedUrl: string | null = null;
let warnedInvalidUrl = false;

export function getDatabaseUrl(): string | null {
  const raw = process.env.DATABASE_URL?.trim();
  if (!raw) return null;
  const unquoted =
    (raw.startsWith('"') && raw.endsWith('"')) || (raw.startsWith("'") && raw.endsWith("'"))
      ? raw.slice(1, -1).trim()
      : raw;
  if (!unquoted) return null;

  try {
    const parsed = new URL(unquoted);
    if (
      (parsed.protocol !== 'postgres:' && parsed.protocol !== 'postgresql:') ||
      !parsed.hostname
    ) {
      if (!warnedInvalidUrl) {
        warnedInvalidUrl = true;
        console.warn(
          'DATABASE_URL is set but does not appear to be a valid PostgreSQL connection URL (expected postgresql://USER:PASSWORD@HOST/DB). Falling back to local history.'
        );
      }
      return null;
    }
    return unquoted;
  } catch {
    if (!warnedInvalidUrl) {
      warnedInvalidUrl = true;
      console.warn(
        'DATABASE_URL is set but is not a valid URL (expected full postgresql://USER:PASSWORD@HOST/DB connection string). Falling back to local history.'
      );
    }
    return null;
  }
}

export function isDatabaseConfigured(): boolean {
  return Boolean(getDatabaseUrl());
}

export function getDb(): AppDatabase | null {
  const url = getDatabaseUrl();
  if (!url) return null;

  if (cachedDb && cachedUrl === url) {
    return cachedDb;
  }

  const sql = neon(url);
  cachedDb = drizzle(sql, { schema });
  cachedUrl = url;
  return cachedDb;
}

export function getSafeDbErrorInfo(err: unknown): {
  name?: string;
  code?: string;
  message: string;
  severity?: string;
  detail?: string;
  hint?: string;
} {
  const redact = (text: string) =>
    text
      .replace(/postgres(?:ql)?:\/\/[^\s'")]+/gi, '[REDACTED_DATABASE_URL]')
      .replace(/\(connection string:\s*[^)]*\)/gi, '(connection string: [REDACTED])');

  const target =
    err && typeof err === 'object' && 'cause' in err && err.cause && typeof err.cause === 'object'
      ? (err.cause as Record<string, unknown>)
      : err && typeof err === 'object'
        ? (err as Record<string, unknown>)
        : null;

  if (!target) {
    return { message: redact(String(err)) };
  }

  const name = typeof target.name === 'string' ? target.name : undefined;
  const code = typeof target.code === 'string' ? target.code : undefined;
  const severity = typeof target.severity === 'string' ? target.severity : undefined;
  const detail = typeof target.detail === 'string' ? redact(target.detail) : undefined;
  const hint = typeof target.hint === 'string' ? redact(target.hint) : undefined;
  const message =
    typeof target.message === 'string' ? redact(target.message) : redact(String(err));

  return { name, code, message, severity, detail, hint };
}
