// Minimal Google Sheets REST client authenticated with a service account.
import { createSign } from 'node:crypto';
import { withRetry } from './lib.mjs';

const SCOPE = 'https://www.googleapis.com/auth/spreadsheets';
const DEFAULT_TOKEN_URL = 'https://oauth2.googleapis.com/token';
const DEFAULT_BASE_URL = 'https://sheets.googleapis.com/v4/spreadsheets';
function b64url(input) { return Buffer.from(input).toString('base64url'); }

export function parseServiceAccount(raw) {
  if (!raw || !String(raw).trim()) throw new Error('GOOGLE_SERVICE_ACCOUNT_JSON is empty or not set.');
  let text = String(raw).trim();
  if (!text.startsWith('{')) {
    try { text = Buffer.from(text, 'base64').toString('utf8'); } catch {}
  }
  let json;
  try { json = JSON.parse(text); } catch { throw new Error('GOOGLE_SERVICE_ACCOUNT_JSON is not valid JSON.'); }
  if (!json.client_email || !json.private_key) throw new Error('GOOGLE_SERVICE_ACCOUNT_JSON must contain client_email and private_key.');
  return {
    client_email: json.client_email,
    private_key: String(json.private_key).replace(/\\n/g, '\n'),
    token_uri: json.token_uri || DEFAULT_TOKEN_URL,
  };
}

class HttpError extends Error {
  constructor(message, status, retryAfterMs) { super(message); this.name = 'HttpError'; this.status = status; this.retryAfterMs = retryAfterMs; }
}
const MAYBE_APPLIED_STATUS = new Set([408, 500, 502, 503, 504]);
function retryClass(err) {
  if (err instanceof HttpError) {
    if (err.status === 429 || err.status === 401) return 'safe';
    return MAYBE_APPLIED_STATUS.has(err.status) ? 'maybe' : null;
  }
  return 'maybe';
}

export class SheetsClient {
  constructor(spreadsheetId, serviceAccount, opts = {}) {
    this.spreadsheetId = spreadsheetId; this.account = serviceAccount;
    this.fetchImpl = opts.fetchImpl ?? fetch; this.baseUrl = opts.baseUrl ?? DEFAULT_BASE_URL;
    this.sleepFn = opts.sleepFn; this.log = opts.log ?? (() => {});
    this.timeoutMs = opts.timeoutMs ?? 30_000; this.token = null; this.tokenExpiresAt = 0;
  }

  async getAccessToken() {
    if (this.token && Date.now() < this.tokenExpiresAt - 60_000) return this.token;
    const iat = Math.floor(Date.now() / 1000);
    const header = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
    const claims = b64url(JSON.stringify({ iss: this.account.client_email, scope: SCOPE, aud: this.account.token_uri, iat, exp: iat + 3600 }));
    const signer = createSign('RSA-SHA256'); signer.update(`${header}.${claims}`);
    const assertion = `${header}.${claims}.${signer.sign(this.account.private_key).toString('base64url')}`;
    const res = await this.fetchImpl(this.account.token_uri, {
      method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
      signal: AbortSignal.timeout(this.timeoutMs),
    });
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new HttpError(`Google auth failed (${res.status}): ${text.slice(0, 300)}`, res.status);
    }
    const data = await res.json(); this.token = data.access_token;
    this.tokenExpiresAt = Date.now() + (Number(data.expires_in) || 3600) * 1000;
    return this.token;
  }

  async request(method, path, { query, body, idempotent = true } = {}) {
    return withRetry(async () => {
      const token = await this.getAccessToken();
      const qs = query ? `?${new URLSearchParams(query)}` : '';
      const res = await this.fetchImpl(`${this.baseUrl}/${this.spreadsheetId}/${path}${qs}`, {
        method, headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(this.timeoutMs),
      });
      if (res.status === 401) this.token = null;
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        const retryAfter = Number(res.headers.get('retry-after'));
        const retryAfterMs = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : res.status === 429 ? 20_000 : undefined;
        throw new HttpError(`Sheets API ${method} ${path.split('?')[0]} failed (${res.status}): ${text.slice(0, 300)}`, res.status, retryAfterMs);
      }
      return res.json();
    }, {
      retries: 5, baseDelayMs: 2000,
      shouldRetry: (err) => { const c = retryClass(err); return idempotent ? c !== null : c === 'safe'; },
      sleepFn: this.sleepFn,
      onRetry: (err, attempt, delay) => this.log(`Sheets API retry ${attempt} in ${delay}ms: ${err.message}`),
    });
  }

  async getValues(range) {
    const data = await this.request('GET', `values/${encodeURIComponent(range)}`, { query: { majorDimension: 'ROWS' } });
    return data.values ?? [];
  }
  async updateValues(range, values) {
    return this.request('PUT', `values/${encodeURIComponent(range)}`, {
      query: { valueInputOption: 'RAW' }, body: { range, majorDimension: 'ROWS', values },
    });
  }
  async batchUpdateValues(data) {
    if (data.length === 0) return null;
    return this.request('POST', 'values:batchUpdate', {
      body: { valueInputOption: 'RAW', data: data.map((d) => ({ range: d.range, majorDimension: 'ROWS', values: d.values })) },
    });
  }
  async appendValues(range, values) {
    return this.request('POST', `values/${encodeURIComponent(range)}:append`, {
      query: { valueInputOption: 'RAW', insertDataOption: 'INSERT_ROWS' },
      body: { majorDimension: 'ROWS', values }, idempotent: false,
    });
  }
}
