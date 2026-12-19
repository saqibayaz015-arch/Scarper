import test from 'node:test';
import assert from 'node:assert/strict';
import * as cheerio from 'cheerio';
import {
  cleanEmail,
  decodeCloudflareEmail,
  discoverContactSubpages,
  extractEmails,
  extractLinks,
  extractPhones,
  extractSocialProfileDetails,
  extractSocialProfiles,
  identifySocialUrl,
  normalizePhone,
} from './extractors';
import { buildCsv } from './client-utils';
import { SAMPLE_SCRAPE_RESULT } from './sample-data';

test('cleanEmail keeps valid emails and filters image/tracker noise', () => {
  assert.equal(cleanEmail('mailto:Sales@Acme.com?subject=Hi'), 'sales@acme.com');
  assert.equal(cleanEmail('info@domain.pk.'), 'info@domain.pk');
  assert.equal(cleanEmail('hero@2x.png'), null);
  assert.equal(cleanEmail('banner@3x.jpg'), null);
  assert.equal(cleanEmail('abc@sentry.io'), null);
});

test('decodeCloudflareEmail decodes XOR hex email strings', () => {
  // 'hello@acme.com' XORed with key 0x2a
  const key = 0x2a;
  const target = 'hello@acme.com';
  let hex = key.toString(16).padStart(2, '0');
  for (const ch of target) {
    hex += (ch.charCodeAt(0) ^ key).toString(16).padStart(2, '0');
  }
  assert.equal(decodeCloudflareEmail(hex), target);
});

test('extractEmails finds mailto, json-ld, obfuscated, and visible emails', () => {
  const html = `
    <html>
      <head>
        <script type="application/ld+json">
          {"@type":"Organization","email":"jsonld@example.org"}
        </script>
      </head>
      <body>
        <a href="mailto:hello@example.org?subject=Test">Email</a>
        <p>Write to support [at] example [dot] org or sales@example.org</p>
      </body>
    </html>
  `;
  const $ = cheerio.load(html);
  const emails = extractEmails(html, $, 'https://example.org').map((e) => e.value);
  assert.ok(emails.includes('hello@example.org'));
  assert.ok(emails.includes('jsonld@example.org'));
  assert.ok(emails.includes('support@example.org'));
  assert.ok(emails.includes('sales@example.org'));
});

test('normalizePhone and extractPhones handle tel, WhatsApp, international and filter dates', () => {
  assert.equal(normalizePhone('+92 300 1234567'), '+923001234567');
  assert.equal(normalizePhone('0044 20 7946 0958'), '+442079460958');
  assert.equal(normalizePhone('11111111'), null);

  const html = `
    <html>
      <body>
        <a href="tel:+1-415-555-0199">Call us</a>
        <a href="https://wa.me/923005550123">WhatsApp</a>
        <p>Office: +44 20 7946 0958. Updated 2026-12-19.</p>
      </body>
    </html>
  `;
  const $ = cheerio.load(html);
  const phones = extractPhones(html, $, 'https://example.org').map((p) => p.normalized);
  assert.ok(phones.includes('+14155550199'));
  assert.ok(phones.includes('+923005550123'));
  assert.ok(phones.includes('+442079460958'));
  assert.equal(phones.some((p) => p.includes('20261219')), false);
});

test('identifySocialUrl extracts profiles and skips share/intent links', () => {
  assert.equal(identifySocialUrl('https://facebook.com/sharer/sharer.php?u=https://a.com'), null);
  assert.equal(identifySocialUrl('https://twitter.com/intent/tweet?text=hi'), null);

  const fb = identifySocialUrl('https://www.facebook.com/acmecorp?ref=footer');
  assert.equal(fb?.platform, 'facebook');
  assert.equal(fb?.handle, '@acmecorp');

  const li = identifySocialUrl('https://linkedin.com/company/acme-labs');
  assert.equal(li?.platform, 'linkedin');
  assert.equal(li?.handle, '@acme-labs');

  const wa = identifySocialUrl('https://api.whatsapp.com/send?phone=923001234567');
  assert.equal(wa?.platform, 'whatsapp');
  assert.equal(wa?.handle, '+923001234567');
});

test('extractLinks, extractSocialProfiles, and discoverContactSubpages prioritize contact pages', () => {
  const html = `
    <html>
      <body>
        <a href="/blog">Blog</a>
        <a href="/contact-us">Contact Us</a>
        <a href="/about">About</a>
        <a href="https://partner.org">Partner</a>
        <a href="https://instagram.com/acmelabs">IG</a>
        <a href="javascript:void(0)">Skip</a>
      </body>
    </html>
  `;
  const $ = cheerio.load(html);
  const links = extractLinks($, 'https://acmelabs.com', 'acmelabs.com');
  assert.equal(links.some((l) => l.url.startsWith('javascript:')), false);
  const subpages = discoverContactSubpages(links, 'https://acmelabs.com', 2);
  assert.equal(subpages[0], 'https://acmelabs.com/contact-us');
  assert.equal(subpages[1], 'https://acmelabs.com/about');

  const socials = extractSocialProfiles($, 'https://acmelabs.com');
  assert.equal(socials.length, 1);
  assert.equal(socials[0].platform, 'instagram');
});

test('extractSocialProfileDetails extracts public bio contacts and detects login wall', () => {
  const publicHtml = `
    <html>
      <head>
        <meta property="og:title" content="Acme Corp" />
        <meta property="og:description" content="Email team@acme.co or call +1 512-555-0199. Site: https://acme.co" />
      </head>
      <body></body>
    </html>
  `;
  const details = extractSocialProfileDetails(
    publicHtml,
    'https://facebook.com/acmecorp',
    'https://facebook.com/acmecorp',
    'facebook'
  );
  assert.equal(details.status, 'extracted');
  assert.deepEqual(details.emails, ['team@acme.co']);
  assert.deepEqual(details.phones, ['+15125550199']);
  assert.ok(details.externalLinks.includes('https://acme.co/'));

  const wallDetails = extractSocialProfileDetails(
    '<html><head><title>Log in or sign up to view</title></head><body></body></html>',
    'https://instagram.com/acmecorp',
    'https://instagram.com/accounts/login/',
    'instagram'
  );
  assert.equal(wallDetails.status, 'restricted');
});

test('buildCsv exports headers and neutralizes formula injection', () => {
  const mutated = {
    ...SAMPLE_SCRAPE_RESULT,
    links: [
      {
        url: 'https://example.com',
        text: '=SUM(A1:A2)',
        type: 'external' as const,
        sourceUrl: 'https://northstar-commerce.example',
      },
    ],
  };
  const csv = buildCsv(mutated);
  assert.ok(csv.startsWith('"Category","Value"'));
  assert.ok(csv.includes('"\'=SUM(A1:A2)"'));
});
