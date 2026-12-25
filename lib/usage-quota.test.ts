import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_MONTHLY_SCRAPE_QUOTA,
  MAX_MONTHLY_SCRAPE_QUOTA,
  parseMonthlyScrapeQuota,
} from './usage-quota';

test('monthly quota defaults to 1,000 when unset or blank', () => {
  assert.equal(parseMonthlyScrapeQuota(undefined), DEFAULT_MONTHLY_SCRAPE_QUOTA);
  assert.equal(parseMonthlyScrapeQuota('  '), DEFAULT_MONTHLY_SCRAPE_QUOTA);
});

test('monthly quota accepts a configured positive whole number', () => {
  assert.equal(parseMonthlyScrapeQuota('2500'), 2500);
  assert.equal(parseMonthlyScrapeQuota('1'), 1);
  assert.equal(parseMonthlyScrapeQuota(String(MAX_MONTHLY_SCRAPE_QUOTA)), MAX_MONTHLY_SCRAPE_QUOTA);
});

test('monthly quota rejects invalid, fractional, zero, negative and excessive values', () => {
  for (const value of ['abc', '1.5', '0', '-1', String(MAX_MONTHLY_SCRAPE_QUOTA + 1)]) {
    assert.throws(() => parseMonthlyScrapeQuota(value), /MONTHLY_SCRAPE_QUOTA/);
  }
});
