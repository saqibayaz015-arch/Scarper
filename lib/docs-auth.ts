import crypto from 'node:crypto';

export const MIN_DOCS_PASSWORD_LENGTH = 8;
export const MAX_DOCS_PASSWORD_LENGTH = 256;
export const DOCS_SESSION_TTL_SECONDS = 8 * 60 * 60; // 8 hours
const MAX_REVOKED_TOKENS = 500;
const SCRYPT_KEYLEN = 64;

interface DocsAuthStore {
  claimedHash: string | null;
  ephemeralSigningKey: Buffer;
  revokedJtis: Map<string, number>; // jti -> expiresAtSec
}

declare global {
  var __linkscopeDocsAuth: DocsAuthStore | undefined;
}

function getStore(): DocsAuthStore {
  if (!globalThis.__linkscopeDocsAuth) {
    globalThis.__linkscopeDocsAuth = {
      claimedHash: null,
      ephemeralSigningKey: crypto.randomBytes(32),
      revokedJtis: new Map<string, number>(),
    };
  }
  return globalThis.__linkscopeDocsAuth;
}

export function resetDocsAuthStoreForTests(): void {
  globalThis.__linkscopeDocsAuth = {
    claimedHash: null,
    ephemeralSigningKey: crypto.randomBytes(32),
    revokedJtis: new Map<string, number>(),
  };
}

function getEnvDocsPassword(env: NodeJS.ProcessEnv = process.env): string | null {
  const raw = env.DOCS_PASSWORD?.trim();
  if (!raw) return null;
  return raw;
}

export function getDocsAuthStatus(env: NodeJS.ProcessEnv = process.env): {
  configured: boolean;
} {
  if (getEnvDocsPassword(env)) {
    return { configured: true };
  }
  return { configured: getStore().claimedHash !== null };
}

export function validateNewPassword(password: unknown): { ok: true; value: string } | { ok: false; error: string } {
  if (typeof password !== 'string') {
    return { ok: false, error: 'Password is required.' };
  }
  const trimmed = password.trim();
  if (trimmed.length < MIN_DOCS_PASSWORD_LENGTH) {
    return {
      ok: false,
      error: `Password must be at least ${MIN_DOCS_PASSWORD_LENGTH} characters long.`,
    };
  }
  if (trimmed.length > MAX_DOCS_PASSWORD_LENGTH) {
    return { ok: false, error: 'Password is too long.' };
  }
  return { ok: true, value: trimmed };
}

function hashPasswordScrypt(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, SCRYPT_KEYLEN).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

function verifyPasswordScrypt(password: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const expected = Buffer.from(expectedHex, 'hex');
    const actual = crypto.scryptSync(password, salt, expected.length);
    if (actual.length !== expected.length) return false;
    return crypto.timingSafeEqual(actual, expected);
  } catch {
    return false;
  }
}

function constantTimeStringEqual(a: string, b: string): boolean {
  // Compare fixed-length SHA-256 digests so timing does not leak password length.
  const digestA = crypto.createHash('sha256').update(a, 'utf8').digest();
  const digestB = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(digestA, digestB);
}

/**
 * Atomically claims the first-run docs password when DOCS_PASSWORD is unset and no hash exists yet.
 * A configured DOCS_PASSWORD environment variable always blocks and overrides this fallback.
 */
export function claimDocsPassword(
  password: unknown,
  env: NodeJS.ProcessEnv = process.env
): { ok: true } | { ok: false; status: number; error: string } {
  const checked = validateNewPassword(password);
  if (!checked.ok) {
    return { ok: false, status: 400, error: checked.error };
  }
  const store = getStore();
  if (getEnvDocsPassword(env) || store.claimedHash !== null) {
    return { ok: false, status: 409, error: 'API docs password is already configured.' };
  }
  store.claimedHash = hashPasswordScrypt(checked.value);
  return { ok: true };
}

export function verifyDocsPassword(
  candidate: unknown,
  env: NodeJS.ProcessEnv = process.env
): boolean {
  if (typeof candidate !== 'string') return false;
  const trimmed = candidate.trim();
  if (!trimmed || trimmed.length > MAX_DOCS_PASSWORD_LENGTH) return false;

  const envPassword = getEnvDocsPassword(env);
  if (envPassword) {
    return constantTimeStringEqual(trimmed, envPassword);
  }

  const storedHash = getStore().claimedHash;
  if (!storedHash) return false;
  return verifyPasswordScrypt(trimmed, storedHash);
}

function getSigningKey(env: NodeJS.ProcessEnv = process.env): Buffer {
  const explicit = env.DOCS_SESSION_SECRET?.trim();
  if (explicit) {
    return crypto.createHash('sha256').update(explicit, 'utf8').digest();
  }
  const envPassword = getEnvDocsPassword(env);
  if (envPassword) {
    // Derive a deterministic key across serverless instances; rotating DOCS_PASSWORD invalidates prior tokens.
    return crypto.createHmac('sha256', envPassword).update('linkscope-docs-session-v1').digest();
  }
  return getStore().ephemeralSigningKey;
}

function pruneRevokedTokens(nowSec: number): void {
  const { revokedJtis } = getStore();
  for (const [jti, exp] of revokedJtis.entries()) {
    if (exp <= nowSec) revokedJtis.delete(jti);
  }
  while (revokedJtis.size > MAX_REVOKED_TOKENS) {
    const oldest = revokedJtis.keys().next().value;
    if (!oldest) break;
    revokedJtis.delete(oldest);
  }
}

interface DocsTokenPayload {
  sub: 'docs';
  iat: number;
  exp: number;
  jti: string;
}

export function issueDocsSessionToken(
  env: NodeJS.ProcessEnv = process.env,
  nowMs = Date.now(),
  ttlSeconds = DOCS_SESSION_TTL_SECONDS
): { token: string; expiresAt: number } {
  const nowSec = Math.floor(nowMs / 1000);
  const exp = nowSec + ttlSeconds;
  const payload: DocsTokenPayload = {
    sub: 'docs',
    iat: nowSec,
    exp,
    jti: crypto.randomUUID(),
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const signature = crypto
    .createHmac('sha256', getSigningKey(env))
    .update(encodedPayload)
    .digest('base64url');
  return {
    token: `${encodedPayload}.${signature}`,
    expiresAt: exp * 1000,
  };
}

export function verifyDocsSessionToken(
  token: string | null | undefined,
  env: NodeJS.ProcessEnv = process.env,
  nowMs = Date.now()
): DocsTokenPayload | null {
  if (!token || typeof token !== 'string' || token.length > 1024) return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [encodedPayload, encodedSig] = parts;
  if (!encodedPayload || !encodedSig) return null;

  try {
    const expectedSig = crypto
      .createHmac('sha256', getSigningKey(env))
      .update(encodedPayload)
      .digest();
    const providedSig = Buffer.from(encodedSig, 'base64url');
    if (providedSig.length !== expectedSig.length) return null;
    if (!crypto.timingSafeEqual(providedSig, expectedSig)) return null;

    const decoded = JSON.parse(Buffer.from(encodedPayload, 'base64url').toString('utf8')) as Partial<DocsTokenPayload>;
    if (
      decoded.sub !== 'docs' ||
      typeof decoded.exp !== 'number' ||
      typeof decoded.iat !== 'number' ||
      typeof decoded.jti !== 'string' ||
      !decoded.jti
    ) {
      return null;
    }

    const nowSec = Math.floor(nowMs / 1000);
    if (decoded.exp <= nowSec) return null;

    pruneRevokedTokens(nowSec);
    if (getStore().revokedJtis.has(decoded.jti)) return null;

    return decoded as DocsTokenPayload;
  } catch {
    return null;
  }
}

export function revokeDocsSessionToken(
  token: string | null | undefined,
  env: NodeJS.ProcessEnv = process.env,
  nowMs = Date.now()
): void {
  const payload = verifyDocsSessionToken(token, env, nowMs);
  if (!payload) return;
  const nowSec = Math.floor(nowMs / 1000);
  pruneRevokedTokens(nowSec);
  getStore().revokedJtis.set(payload.jti, payload.exp);
}

export function extractBearerToken(authHeader: string | null | undefined): string | null {
  if (!authHeader || typeof authHeader !== 'string') return null;
  const match = authHeader.trim().match(/^Bearer\s+([A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)$/);
  return match ? match[1] : null;
}

export function isAuthorizedDocsRequest(headers: Headers): boolean {
  const token = extractBearerToken(headers.get('authorization'));
  return verifyDocsSessionToken(token) !== null;
}
