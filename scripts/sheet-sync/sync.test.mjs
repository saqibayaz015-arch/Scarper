import test from 'node:test';
import assert from 'node:assert/strict';
import { colLetter, findHeader, normalizeUrlKey, validateUrl, formatPkt, buildOutputRecord } from './lib.mjs';
import { loadConfig } from './run.mjs';

test('column letters convert indexes', () => {
  assert.equal(colLetter(0), 'A');
  assert.equal(colLetter(25), 'Z');
  assert.equal(colLetter(26), 'AA');
});
test('URL validation accepts domains and rejects unsafe schemes', () => {
  assert.equal(validateUrl('example.com').url, 'https://example.com/');
  assert.equal(validateUrl('ftp://example.com').ok, false);
  assert.equal(validateUrl('not a url').ok, false);
});
test('URL keys normalize www, scheme and trailing slash', () => {
  assert.equal(normalizeUrlKey('https://www.example.com/'), normalizeUrlKey('http://example.com'));
});
test('header lookup ignores case and whitespace', () => {
  assert.equal(findHeader(['Website','Name'], ' website '), 0);
});
test('PKT time formatting returns a local timestamp', () => {
  assert.match(formatPkt('2026-12-20T00:00:00.000Z'), /^2026-12-20 05:00:00$/);
});
test('output record maps emails and socials', () => {
  const row = buildOutputRecord({id:'r1',scrapedAt:'2026-12-20T00:00:00Z',emails:[{value:'A@EXAMPLE.COM'}],phones:[],socials:[{platform:'facebook',url:'https://facebook.com/x'}]}, {row:2,url:'https://example.com'});
  assert.equal(row.Emails,'a@example.com');
  assert.equal(row.Facebook,'https://facebook.com/x');
  assert.equal(row['Report ID'],'r1');
});
test('configuration requires WIF access token and never asks for a service-account key', () => {
  const cfg=loadConfig({});
  assert.deepEqual(cfg.missing,['GOOGLE_SHEET_ID','GOOGLE_ACCESS_TOKEN','LINKSCOPE_API_URL']);
});
