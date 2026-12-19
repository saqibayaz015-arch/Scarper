import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBatchCsv,
  extractDomainLabel,
  mapWithConcurrency,
  parseUrlInput,
  summarizeBatch,
} from './batch-utils';
import { checkRateLimit } from './rate-limit';
import { SAMPLE_SCRAPE_RESULT } from './sample-data';
import type { BatchItemResult } from './types';

test('parseUrlInput handles newlines, commas, duplicates, and max limit', () => {
  const parsed = parseUrlInput(
    'https://example.com\nexample.com/, https://www.EXAMPLE.com\nhttps://iana.org\nhttps://a.org, https://b.org',
    3
  );
  assert.deepEqual(parsed.urls, ['https://example.com', 'https://iana.org', 'https://a.org']);
  assert.equal(parsed.ignoredDuplicates, 2);
  assert.equal(parsed.truncated, 1);
});

test('extractDomainLabel strips scheme and www cleanly', () => {
  assert.equal(extractDomainLabel('https://www.Example.COM/contact'), 'example.com');
  assert.equal(extractDomainLabel('acme.org'), 'acme.org');
});

test('mapWithConcurrency bounds active workers and preserves result order', async () => {
  let active = 0;
  let maxObserved = 0;

  const out = await mapWithConcurrency([10, 20, 30, 40, 50], 2, async (n) => {
    active += 1;
    maxObserved = Math.max(maxObserved, active);
    await new Promise((r) => setTimeout(r, 15));
    active -= 1;
    return n * 2;
  });

  assert.deepEqual(out, [20, 40, 60, 80, 100]);
  assert.equal(maxObserved, 2);
});

test('summarizeBatch and buildBatchCsv combine succeeded and failed items safely', () => {
  const items: BatchItemResult[] = [
    {
      index: 0,
      url: 'https://northstar-commerce.example',
      domain: 'northstar-commerce.example',
      status: 'done',
      cached: true,
      durationMs: 12,
      result: { ...SAMPLE_SCRAPE_RESULT, cached: true },
    },
    {
      index: 1,
      url: 'http://127.0.0.1',
      domain: '127.0.0.1',
      status: 'error',
      durationMs: 5,
      error: '=DANGER() blocked',
    },
  ];

  const summary = summarizeBatch(items, 120);
  assert.equal(summary.total, 2);
  assert.equal(summary.completed, 2);
  assert.equal(summary.succeeded, 1);
  assert.equal(summary.failed, 1);
  assert.equal(summary.cachedCount, 1);
  assert.equal(summary.totalEmails, SAMPLE_SCRAPE_RESULT.summary.totalEmails);

  const csv = buildBatchCsv(items);
  assert.ok(csv.startsWith('"Website","Category","Value"'));
  assert.ok(csv.includes('northstar-commerce.example'));
  assert.ok(csv.includes('"\'=DANGER() blocked"'));
});

test('checkRateLimit enforces window limit and returns retryAfterSec', () => {
  const key = `unit-test-${Date.now()}`;
  assert.equal(checkRateLimit(key, 2, 1000).allowed, true);
  assert.equal(checkRateLimit(key, 2, 1000).allowed, true);
  const blocked = checkRateLimit(key, 2, 1000);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSec >= 1);
});
