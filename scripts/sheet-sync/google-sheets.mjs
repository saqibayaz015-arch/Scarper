// Google Sheets REST client using a short-lived OAuth access token from GitHub OIDC/WIF.
import { withRetry } from './lib.mjs';

const DEFAULT_BASE_URL = 'https://sheets.googleapis.com/v4/spreadsheets';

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
  constructor(spreadsheetId, accessToken, opts = {}) {
    if (!accessToken) throw new Error('GOOGLE_ACCESS_TOKEN is empty or not set.');
    this.spreadsheetId = spreadsheetId; this.accessToken = accessToken;
    this.fetchImpl = opts.fetchImpl ?? fetch; this.baseUrl = opts.baseUrl ?? DEFAULT_BASE_URL;
    this.sleepFn = opts.sleepFn; this.log = opts.log ?? (() => {});
    this.timeoutMs = opts.timeoutMs ?? 30_000;
  }

  async getAccessToken() { return this.accessToken; }

  async request(method, path, { query, body, idempotent = true } = {}) {
    return withRetry(async () => {
      const token = await this.getAccessToken();
      const qs = query ? `?${new URLSearchParams(query)}` : '';
      const res = await this.fetchImpl(`${this.baseUrl}/${this.spreadsheetId}/${path}${qs}`, {
        method, headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) },
        body: body ? JSON.stringify(body) : undefined, signal: AbortSignal.timeout(this.timeoutMs),
      });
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
