import type { BatchItemResult, BatchSummary } from './types';

export const MAX_BATCH_URLS = 10;

export interface ParsedUrlBatch {
  urls: string[];
  ignoredDuplicates: number;
  truncated: number;
}

export function parseUrlInput(raw: string, maxUrls: number = MAX_BATCH_URLS): ParsedUrlBatch {
  const tokens = raw
    .split(/[\r\n,;]+|\s+/)
    .map((t) => t.trim())
    .filter(Boolean);

  const seen = new Set<string>();
  const unique: string[] = [];
  let ignoredDuplicates = 0;

  for (const token of tokens) {
    const key = token
      .replace(/^https?:\/\//i, '')
      .replace(/^www\./i, '')
      .replace(/\/+$/, '')
      .toLowerCase();

    if (!key) continue;
    if (seen.has(key)) {
      ignoredDuplicates += 1;
      continue;
    }
    seen.add(key);
    unique.push(token);
  }

  const truncated = Math.max(0, unique.length - maxUrls);
  return {
    urls: unique.slice(0, maxUrls),
    ignoredDuplicates,
    truncated,
  };
}

export function extractDomainLabel(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  const withScheme = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
  try {
    return new URL(withScheme).hostname.replace(/^www\./i, '').toLowerCase();
  } catch {
    return trimmed;
  }
}

export async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T, index: number) => Promise<R>
): Promise<R[]> {
  if (items.length === 0) return [];
  const concurrency = Math.max(1, Math.min(limit, items.length));
  const results = new Array<R>(items.length);
  let nextIndex = 0;

  const runWorker = async () => {
    while (nextIndex < items.length) {
      const current = nextIndex;
      nextIndex += 1;
      results[current] = await worker(items[current], current);
    }
  };

  await Promise.all(Array.from({ length: concurrency }, () => runWorker()));
  return results;
}

export function summarizeBatch(items: BatchItemResult[], totalDurationMs = 0): BatchSummary {
  let completed = 0;
  let succeeded = 0;
  let failed = 0;
  let cachedCount = 0;
  let totalEmails = 0;
  let totalPhones = 0;
  let totalSocials = 0;
  let totalLinks = 0;

  for (const item of items) {
    if (item.status === 'done') {
      completed += 1;
      succeeded += 1;
      if (item.cached || item.result?.cached) cachedCount += 1;
      if (item.result) {
        totalEmails += item.result.summary.totalEmails;
        totalPhones += item.result.summary.totalPhones;
        totalSocials += item.result.summary.socialProfiles;
        totalLinks += item.result.links.length;
      }
    } else if (item.status === 'error') {
      completed += 1;
      failed += 1;
    }
  }

  return {
    total: items.length,
    completed,
    succeeded,
    failed,
    cachedCount,
    totalEmails,
    totalPhones,
    totalSocials,
    totalLinks,
    totalDurationMs,
  };
}

function escapeCsvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function buildBatchCsv(items: BatchItemResult[]): string {
  const rows: string[][] = [
    [
      'Website',
      'Category',
      'Value',
      'Normalized / Handle',
      'Source',
      'Platform',
      'Method / Status',
      'Source URL',
    ],
  ];

  for (const item of items) {
    if (item.status === 'error') {
      rows.push([item.domain, 'Error', item.error ?? 'Failed to scrape', '', '', 'error', '', item.url]);
      continue;
    }
    const r = item.result;
    if (!r) continue;

    for (const email of r.emails) {
      rows.push([r.domain, 'Email', email.value, email.value, email.context, email.platform ?? '', email.method, email.sourceUrl]);
    }
    for (const phone of r.phones) {
      rows.push([r.domain, 'Phone', phone.raw, phone.normalized, phone.context, phone.platform ?? '', phone.method, phone.sourceUrl]);
    }
    for (const social of r.socials) {
      rows.push([r.domain, 'Social Profile', social.url, social.handle, 'website', social.platformLabel, social.status, social.sourceUrl]);
      for (const se of social.emails) {
        rows.push([r.domain, 'Social Email', se, se, 'social', social.platformLabel, social.status, social.url]);
      }
      for (const sp of social.phones) {
        rows.push([r.domain, 'Social Phone', sp, sp, 'social', social.platformLabel, social.status, social.url]);
      }
      for (const sl of social.externalLinks) {
        rows.push([r.domain, 'Social External Link', sl, '', 'social', social.platformLabel, social.status, social.url]);
      }
    }
    for (const link of r.links) {
      rows.push([r.domain, link.type === 'internal' ? 'Internal Link' : 'External Link', link.url, link.text, 'website', '', '', link.sourceUrl]);
    }
  }

  return rows.map((row) => row.map(escapeCsvCell).join(',')).join('\n');
}
