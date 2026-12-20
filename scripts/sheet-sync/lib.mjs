// Pure helpers for the Google Sheet -> LinkScope -> Google Sheet sync.
// No third-party dependencies (Node 18+ only).

export const STATUS = {
  PENDING: 'Pending',
  PROCESSING: 'Processing',
  COMPLETED: 'Completed',
  FAILED: 'Failed',
  SKIPPED: 'Skipped',
};

export const INPUT_STATUS_HEADERS = {
  status: 'Scrape Status',
  processedAt: 'Processed At',
  error: 'Scrape Error',
  attempts: 'Scrape Attempts',
  reportId: 'Report ID',
};

export const OUTPUT_HEADERS = [
  'Scraped At (UTC)', 'Scraped At (PKT)', 'Input Row', 'Business Name',
  'Website URL', 'Domain', 'Site Title', 'Site Description', 'Emails',
  'Phones', 'Facebook', 'Instagram', 'LinkedIn', 'X (Twitter)', 'YouTube',
  'TikTok', 'Other Socials', 'Pages Crawled', 'Engine', 'Scrape Status',
  'Warnings', 'Report ID', 'Address', 'Google Maps',
];

const MAX_CELL_CHARS = 45_000;

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function colLetter(index0) {
  let n = index0 + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

export function quoteSheet(name) {
  return `'${String(name).replace(/'/g, "''")}'`;
}

export function cellText(row, index) {
  if (!row || index == null || index < 0) return '';
  const v = row[index];
  return v == null ? '' : String(v).trim();
}

export function findHeader(headers, wanted) {
  const target = String(wanted).trim().toLowerCase();
  return headers.findIndex((h) => String(h ?? '').trim().toLowerCase() === target);
}

export function validateUrl(raw) {
  const trimmed = String(raw ?? '').trim();
  if (!trimmed) return { ok: false, error: 'Empty URL' };
  if (trimmed.length > 2048) return { ok: false, error: 'URL is too long' };
  if (/\s/.test(trimmed)) return { ok: false, error: 'URL contains whitespace' };
  const withScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  let parsed;
  try { parsed = new URL(withScheme); } catch { return { ok: false, error: 'Invalid URL format' }; }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return { ok: false, error: 'Only http:// and https:// URLs are supported' };
  if (!parsed.hostname.includes('.') || parsed.hostname.endsWith('.')) return { ok: false, error: 'URL must contain a valid domain name' };
  return { ok: true, url: parsed.href };
}

export function normalizeUrlKey(raw) {
  const v = validateUrl(raw);
  if (!v.ok) return String(raw ?? '').trim().toLowerCase();
  const u = new URL(v.url);
  const host = u.hostname.replace(/^www\./i, '').toLowerCase();
  const path = u.pathname.replace(/\/+$/, '');
  return `${host}${path}${u.search}`.toLowerCase();
}

export function truncateCell(value) {
  const s = value == null ? '' : String(value);
  return s.length > MAX_CELL_CHARS ? `${s.slice(0, MAX_CELL_CHARS - 3)}...` : s;
}

export function formatPkt(isoString) {
  const d = new Date(isoString);
  if (Number.isNaN(d.getTime())) return '';
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Karachi', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  }).formatToParts(d);
  const get = (t) => parts.find((p) => p.type === t)?.value ?? '';
  return `${get('year')}-${get('month')}-${get('day')} ${get('hour')}:${get('minute')}:${get('second')}`;
}

function uniq(list) { return [...new Set(list.filter(Boolean))]; }

const MAIN_SOCIALS = {
  facebook: 'Facebook', instagram: 'Instagram', linkedin: 'LinkedIn',
  x: 'X (Twitter)', youtube: 'YouTube', tiktok: 'TikTok',
};

export function buildOutputRecord(result, inputInfo) {
  const emails = uniq((result.emails ?? []).map((e) => String(e.value).toLowerCase()));
  const phones = uniq((result.phones ?? []).map((p) => p.normalized || p.raw));
  const socialsByColumn = {};
  const otherSocials = [];
  for (const s of result.socials ?? []) {
    const column = MAIN_SOCIALS[s.platform];
    if (column) (socialsByColumn[column] ??= []).push(s.url);
    else otherSocials.push(`${s.platformLabel || s.platform}: ${s.url}`);
  }
  const noContacts = emails.length === 0 && phones.length === 0;
  const record = {
    'Scraped At (UTC)': result.scrapedAt ?? '',
    'Scraped At (PKT)': formatPkt(result.scrapedAt),
    'Input Row': inputInfo.row ?? '',
    'Business Name': inputInfo.name ?? '',
    'Website URL': inputInfo.url ?? result.targetUrl ?? '',
    Domain: result.domain ?? '',
    'Site Title': result.siteTitle ?? '',
    'Site Description': result.siteDescription ?? '',
    Emails: emails.join('; '), Phones: phones.join('; '),
    'Other Socials': uniq(otherSocials).join('; '),
    'Pages Crawled': result.summary?.pagesCrawled ?? (result.pages ?? []).length,
    Engine: result.engineUsed ?? '',
    'Scrape Status': noContacts ? 'Success - no emails/phones found' : 'Success',
    Warnings: (result.warnings ?? []).join(' | '),
    'Report ID': result.id ?? '', Address: inputInfo.address ?? '',
    'Google Maps': inputInfo.googleMaps ?? '',
  };
  for (const column of Object.values(MAIN_SOCIALS)) record[column] = uniq(socialsByColumn[column] ?? []).join('; ');
  return record;
}

export function recordToRow(record, headers) {
  return headers.map((h) => truncateCell(record[h] ?? ''));
}

export async function withRetry(fn, opts = {}) {
  const { retries = 3, baseDelayMs = 1000, maxDelayMs = 60_000,
    shouldRetry = () => true, sleepFn = sleep, onRetry = () => {} } = opts;
  let attempt = 0;
  for (;;) {
    attempt += 1;
    try { return await fn(attempt); }
    catch (err) {
      if (attempt >= retries || !shouldRetry(err)) throw err;
      const backoff = Math.min(maxDelayMs, baseDelayMs * 2 ** (attempt - 1));
      const delay = Math.min(maxDelayMs, err?.retryAfterMs ?? backoff + Math.floor(Math.random() * 250));
      onRetry(err, attempt, delay);
      await sleepFn(delay);
    }
  }
}
