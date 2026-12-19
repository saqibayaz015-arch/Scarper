import * as cheerio from 'cheerio';
import type {
  EmailRecord,
  PhoneRecord,
  SocialPlatform,
  SocialProfileRecord,
  WebsiteLinkRecord,
} from './types';

const INVALID_EMAIL_EXTENSIONS = new Set([
  'png',
  'jpg',
  'jpeg',
  'gif',
  'webp',
  'svg',
  'ico',
  'css',
  'js',
  'json',
  'woff',
  'woff2',
  'ttf',
  'eot',
  'mp4',
  'mp3',
  'pdf',
  'zip',
]);

const IGNORED_EMAIL_DOMAINS = new Set([
  'sentry.io',
  'sentry.wixpress.com',
  'sentry-next.wixpress.com',
  'wixpress.com',
  'example.invalid',
  'schema.org',
  'w3.org',
  'googleapis.com',
]);

export const SOCIAL_PLATFORM_META: Record<
  SocialPlatform,
  { label: string; hosts: string[]; skipSegments: Set<string> }
> = {
  facebook: {
    label: 'Facebook',
    hosts: ['facebook.com', 'fb.com', 'm.facebook.com', 'fb.me'],
    skipSegments: new Set([
      'sharer',
      'sharer.php',
      'share',
      'share.php',
      'dialog',
      'plugins',
      'tr',
      'login',
      'login.php',
      'policies',
      'privacy',
      'help',
      'settings',
      'events',
    ]),
  },
  instagram: {
    label: 'Instagram',
    hosts: ['instagram.com', 'instagr.am'],
    skipSegments: new Set(['p', 'reel', 'reels', 'stories', 'explore', 'accounts', 'about', 'legal']),
  },
  linkedin: {
    label: 'LinkedIn',
    hosts: ['linkedin.com'],
    skipSegments: new Set(['sharearticle', 'sharing', 'feed', 'login', 'signup', 'legal', 'jobs', 'learning']),
  },
  x: {
    label: 'X (Twitter)',
    hosts: ['x.com', 'twitter.com'],
    skipSegments: new Set([
      'intent',
      'share',
      'home',
      'login',
      'signup',
      'search',
      'explore',
      'hashtag',
      'i',
      'privacy',
      'tos',
    ]),
  },
  youtube: {
    label: 'YouTube',
    hosts: ['youtube.com', 'youtu.be'],
    skipSegments: new Set(['watch', 'embed', 'shorts', 'results', 'feed', 'account', 'about', 't', 'playlist']),
  },
  tiktok: {
    label: 'TikTok',
    hosts: ['tiktok.com'],
    skipSegments: new Set(['tag', 'music', 'explore', 'login', 'signup', 'about', 'legal', 'upload']),
  },
  whatsapp: {
    label: 'WhatsApp',
    hosts: ['wa.me', 'api.whatsapp.com', 'chat.whatsapp.com', 'whatsapp.com'],
    skipSegments: new Set(['send', 'download', 'legal', 'privacy', 'about']),
  },
  telegram: {
    label: 'Telegram',
    hosts: ['t.me', 'telegram.me', 'telegram.org'],
    skipSegments: new Set(['share', 'joinchat', 'addstickers', 'login', 'proxy']),
  },
  pinterest: {
    label: 'Pinterest',
    hosts: ['pinterest.com', 'pin.it'],
    skipSegments: new Set(['pin', 'search', 'ideas', 'login', 'about', 'business']),
  },
  github: {
    label: 'GitHub',
    hosts: ['github.com'],
    skipSegments: new Set(['features', 'pricing', 'enterprise', 'explore', 'topics', 'login', 'join', 'about', 'site']),
  },
  discord: {
    label: 'Discord',
    hosts: ['discord.gg', 'discord.com', 'discordapp.com'],
    skipSegments: new Set(['login', 'register', 'download', 'safety', 'terms', 'privacy', 'app']),
  },
  snapchat: {
    label: 'Snapchat',
    hosts: ['snapchat.com'],
    skipSegments: new Set(['scan', 'download', 'support', 'privacy', 'terms', 'about']),
  },
  threads: {
    label: 'Threads',
    hosts: ['threads.net', 'threads.com'],
    skipSegments: new Set(['login', 'about', 'privacy']),
  },
};

export function decodeCloudflareEmail(hex: string): string | null {
  if (!hex || hex.length < 4 || hex.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(hex)) {
    return null;
  }
  const key = Number.parseInt(hex.slice(0, 2), 16);
  let output = '';
  for (let i = 2; i < hex.length; i += 2) {
    const byte = Number.parseInt(hex.slice(i, i + 2), 16) ^ key;
    output += String.fromCharCode(byte);
  }
  return output.includes('@') ? output : null;
}

export function cleanEmail(raw: string): string | null {
  let decoded = raw.trim();
  try {
    decoded = decodeURIComponent(decoded);
  } catch {
    // leave raw if malformed percent-encoding
  }
  decoded = decoded
    .replace(/^mailto:/i, '')
    .split('?')[0]
    .replace(/^[<([{"'`.,;:]+|[>)\]}"'`.,;:]+$/g, '')
    .trim()
    .toLowerCase();

  if (decoded.length < 6 || decoded.length > 254) return null;
  if (!/^[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,15}$/i.test(decoded)) return null;

  const [local, domain] = decoded.split('@');
  if (!local || !domain || domain.startsWith('.') || domain.endsWith('.') || domain.includes('..')) {
    return null;
  }
  if (IGNORED_EMAIL_DOMAINS.has(domain)) return null;
  if (domain.endsWith('.sentry.io')) return null;

  const tld = domain.split('.').pop()?.toLowerCase() ?? '';
  if (INVALID_EMAIL_EXTENSIONS.has(tld)) return null;
  // Filter image retina patterns like hero@2x.png or banner@3x.jpg
  if (/^\d+x\./.test(domain)) return null;
  if (/^[a-f0-9]{32}$/.test(local)) return null; // random error-tracking hashes

  return decoded;
}

export function normalizePhone(raw: string): string | null {
  const trimmed = raw.trim();
  const hasPlus = trimmed.startsWith('+') || trimmed.startsWith('00');
  let digits = trimmed.replace(/\D/g, '');
  if (trimmed.startsWith('00') && digits.startsWith('00')) {
    digits = digits.slice(2);
  }

  // Reject likely non-phone numeric strings (too short or too long)
  if (digits.length < 7 || digits.length > 15) return null;
  // Reject repeated single digits like 00000000 or 11111111
  if (/^(\d)\1{6,}$/.test(digits)) return null;
  // Reject year-like ranges e.g. 20202026 or timestamps
  if (/^(19|20)\d{2}(19|20)\d{2}$/.test(digits)) return null;
  if (!hasPlus && digits.length === 8 && /^(19|20)\d{6}$/.test(digits)) return null;

  return hasPlus ? `+${digits}` : digits;
}

function isLikelyDateOrNoise(raw: string): boolean {
  const t = raw.trim();
  // YYYY-MM-DD or DD-MM-YYYY or YYYY/MM/DD
  if (/^\d{4}[-/.]\d{1,2}[-/.]\d{1,2}$/.test(t)) return true;
  if (/^\d{1,2}[-/.]\d{1,2}[-/.]\d{4}$/.test(t)) return true;
  // Decimal numbers / prices / floats
  if (/^\d+\.\d{2}$/.test(t)) return true;
  // Version strings like 1.2.3.4
  if (/^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(t)) return true;
  return false;
}

const EMAIL_JSON_KEYS = new Set([
  'email',
  'emails',
  'contactemail',
  'supportemail',
  'salesemail',
  'businessemail',
  'business_email',
]);
const PHONE_JSON_KEYS = new Set([
  'telephone',
  'phone',
  'phones',
  'phonenumber',
  'contactnumber',
  'whatsapp',
  'mobile',
  'hotline',
  'supportphone',
]);
const SOCIAL_JSON_KEYS = new Set([
  'sameas',
  'sociallinks',
  'socials',
  'facebook',
  'instagram',
  'linkedin',
  'twitter',
  'youtube',
  'tiktok',
  'telegram',
  'github',
  'discord',
  'threads',
]);

function walkJsonLd(
  node: unknown,
  foundEmails: Set<string>,
  foundPhones: Set<string>,
  foundSameAs: Set<string>,
  depth = 0,
  budget: { remaining: number } = { remaining: 4000 }
): void {
  if (!node || depth > 10 || budget.remaining <= 0) return;
  budget.remaining -= 1;
  if (typeof node === 'string') return;
  if (Array.isArray(node)) {
    for (const item of node) {
      walkJsonLd(item, foundEmails, foundPhones, foundSameAs, depth + 1, budget);
    }
    return;
  }
  if (typeof node !== 'object') return;

  const record = node as Record<string, unknown>;
  for (const [key, value] of Object.entries(record)) {
    const lk = key.toLowerCase().replace(/-/g, '');
    if (EMAIL_JSON_KEYS.has(lk)) {
      if (typeof value === 'string') {
        const cleaned = cleanEmail(value);
        if (cleaned) foundEmails.add(cleaned);
      } else if (Array.isArray(value)) {
        for (const item of value) {
          if (typeof item === 'string') {
            const cleaned = cleanEmail(item);
            if (cleaned) foundEmails.add(cleaned);
          }
        }
      }
    } else if (PHONE_JSON_KEYS.has(lk)) {
      if (typeof value === 'string' && normalizePhone(value)) {
        foundPhones.add(value.trim());
      } else if (Array.isArray(value)) {
        for (const item of value) {
          if (typeof item === 'string' && normalizePhone(item)) {
            foundPhones.add(item.trim());
          }
        }
      }
    } else if (SOCIAL_JSON_KEYS.has(lk)) {
      if (typeof value === 'string' && /^https?:\/\//i.test(value.trim())) {
        foundSameAs.add(value.trim());
      } else if (Array.isArray(value)) {
        for (const item of value) {
          if (typeof item === 'string' && /^https?:\/\//i.test(item.trim())) {
            foundSameAs.add(item.trim());
          }
        }
      } else if (typeof value === 'object' && value !== null) {
        walkJsonLd(value, foundEmails, foundPhones, foundSameAs, depth + 1, budget);
      }
    } else if (typeof value === 'object' && value !== null) {
      walkJsonLd(value, foundEmails, foundPhones, foundSameAs, depth + 1, budget);
    }
  }
}

export function extractStructuredData($: cheerio.CheerioAPI): {
  emails: string[];
  phones: string[];
  sameAs: string[];
} {
  const emails = new Set<string>();
  const phones = new Set<string>();
  const sameAs = new Set<string>();

  $('script[type="application/ld+json"], script#__NEXT_DATA__, script#__NUXT_DATA__').each((_, el) => {
    const raw = $(el).text();
    if (!raw || !raw.trim() || raw.length > 500_000) return;
    try {
      const parsed = JSON.parse(raw);
      walkJsonLd(parsed, emails, phones, sameAs);
    } catch {
      // ignore invalid JSON blocks
    }
  });

  return {
    emails: Array.from(emails),
    phones: Array.from(phones),
    sameAs: Array.from(sameAs),
  };
}

export function deduplicatePhones(items: PhoneRecord[]): PhoneRecord[] {
  const byDigits = new Map<string, PhoneRecord>();
  for (const item of items) {
    const key = item.normalized.replace(/^\+/, '');
    if (!key) continue;
    const existing = byDigits.get(key);
    if (!existing || (item.normalized.startsWith('+') && !existing.normalized.startsWith('+'))) {
      byDigits.set(key, item);
    }
  }

  const byLengthDesc = Array.from(byDigits.values()).sort(
    (a, b) => b.normalized.replace(/^\+/, '').length - a.normalized.replace(/^\+/, '').length
  );
  const deduped: PhoneRecord[] = [];
  const keptDigits: string[] = [];

  for (const phone of byLengthDesc) {
    const digits = phone.normalized.replace(/^\+/, '');
    const isTrailingDuplicate = keptDigits.some(
      (existing) => existing.length > digits.length && existing.endsWith(digits)
    );
    if (!isTrailingDuplicate) {
      deduped.push(phone);
      keptDigits.push(digits);
    }
  }

  return deduped;
}

export function extractEmails(
  html: string,
  $: cheerio.CheerioAPI,
  sourceUrl: string,
  context: 'website' | 'social' = 'website',
  platform?: SocialPlatform
): EmailRecord[] {
  const results = new Map<string, EmailRecord>();
  const add = (raw: string, method: EmailRecord['method']) => {
    const cleaned = cleanEmail(raw);
    if (!cleaned || results.has(cleaned)) return;
    results.set(cleaned, { value: cleaned, sourceUrl, method, context, platform });
  };

  // 1. mailto: links
  $('a[href^="mailto:" i]').each((_, el) => {
    const href = $(el).attr('href');
    if (href) add(href, 'mailto');
  });

  // 2. Cloudflare protected emails
  $('[data-cfemail]').each((_, el) => {
    const hex = $(el).attr('data-cfemail');
    if (hex) {
      const decoded = decodeCloudflareEmail(hex);
      if (decoded) add(decoded, 'obfuscated');
    }
  });

  // 3. JSON-LD structured data
  const structured = extractStructuredData($);
  for (const email of structured.emails) {
    add(email, 'json-ld');
  }

  // 4. Visible text (excluding scripts & styles)
  const clone = cheerio.load(html);
  clone('script, style, noscript, svg').remove();
  const visibleText = clone('body').text() || clone.text();

  const emailRegex = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,15}/g;
  const textMatches = visibleText.match(emailRegex) ?? [];
  for (const match of textMatches) {
    add(match, 'text');
  }

  // 5. Common obfuscated forms: name [at] domain [dot] com
  const obfuscatedRegex =
    /([a-zA-Z0-9._%+-]+)\s*(?:\[at\]|\(at\)|\sat\s)\s*([a-zA-Z0-9-]+(?:\s*(?:\[dot\]|\(dot\)|\.)\s*[a-zA-Z0-9-]+)+)/gi;
  let obfMatch: RegExpExecArray | null;
  while ((obfMatch = obfuscatedRegex.exec(visibleText)) !== null) {
    const reconstructed = `${obfMatch[1]}@${obfMatch[2]
      .replace(/\s*(?:\[dot\]|\(dot\))\s*/gi, '.')
      .replace(/\s+/g, '')}`;
    add(reconstructed, 'obfuscated');
  }

  // 6. Meta tag fallback
  const metaDesc =
    $('meta[name="description"]').attr('content') ||
    $('meta[property="og:description"]').attr('content') ||
    '';
  const metaMatches = metaDesc.match(emailRegex) ?? [];
  for (const match of metaMatches) {
    add(match, 'meta');
  }

  return Array.from(results.values());
}

export function extractPhones(
  html: string,
  $: cheerio.CheerioAPI,
  sourceUrl: string,
  context: 'website' | 'social' = 'website',
  platform?: SocialPlatform
): PhoneRecord[] {
  const results = new Map<string, PhoneRecord>();
  const add = (raw: string, method: PhoneRecord['method']) => {
    const cleanedRaw = raw.replace(/\s+/g, ' ').trim();
    if (!cleanedRaw || isLikelyDateOrNoise(cleanedRaw)) return;
    const normalized = normalizePhone(cleanedRaw);
    if (!normalized) return;
    const key = normalized.replace(/^\+/, '');
    if (results.has(key)) return;
    results.set(key, {
      raw: cleanedRaw,
      normalized,
      sourceUrl,
      method,
      context,
      platform,
    });
  };

  // 1. tel: links
  $('a[href^="tel:" i]').each((_, el) => {
    const href = $(el).attr('href');
    if (href) {
      let stripped = href.replace(/^tel:/i, '').split(/[?;]/)[0];
      try {
        stripped = decodeURIComponent(stripped);
      } catch {
        // keep as-is
      }
      add(stripped, 'tel');
    }
  });

  // 2. WhatsApp links (wa.me / api.whatsapp.com)
  $('a[href]').each((_, el) => {
    const href = $(el).attr('href') ?? '';
    if (!/wa\.me|api\.whatsapp\.com/i.test(href)) return;
    try {
      const parsed = new URL(href, sourceUrl);
      const host = parsed.hostname.toLowerCase();
      if (host === 'wa.me') {
        const segment = parsed.pathname.replace(/^\/+/, '').split('/')[0];
        if (/^\+?\d{7,15}$/.test(segment)) {
          add(`+${segment.replace(/^\+/, '')}`, 'whatsapp');
        }
      } else if (host.includes('whatsapp.com')) {
        const phoneParam = parsed.searchParams.get('phone');
        if (phoneParam && /^\+?\d{7,15}$/.test(phoneParam.replace(/\s+/g, ''))) {
          add(`+${phoneParam.replace(/\D/g, '')}`, 'whatsapp');
        }
      }
    } catch {
      // ignore invalid href
    }
  });

  // 3. JSON-LD structured data
  const structured = extractStructuredData($);
  for (const phone of structured.phones) {
    add(phone, 'json-ld');
  }

  // 4. Visible text phone extraction (strict patterns to minimize false positives)
  const clone = cheerio.load(html);
  clone('script, style, noscript, svg').remove();
  const visibleText = clone('body').text() || clone.text();

  const phonePatterns = [
    // International format starting with + e.g. +1 (415) 555-0199, +92 300 1234567, +44 20 7946 0958
    /(?<!\w)\+\d{1,3}[\s.-]?(?:\(\d{1,5}\)[\s.-]?)?\d{2,5}[\s.-]?\d{2,5}(?:[\s.-]?\d{2,5}){0,2}(?!\d)/g,
    // Parenthesized area code e.g. (415) 555-0199 or (021) 34567890
    /(?<!\w)\(\d{2,5}\)[\s.-]?\d{3,5}[\s.-]?\d{3,5}(?!\d)/g,
    // Hyphenated standard format e.g. 415-555-0199 or 0300-1234567
    /(?<!\d)(?:0\d{2,4}|\d{3})[\s-]\d{3,4}[\s-]\d{4}(?!\d)/g,
  ];

  for (const pattern of phonePatterns) {
    const matches = visibleText.match(pattern) ?? [];
    for (const match of matches) {
      add(match, 'text');
    }
  }

  // 5. Meta descriptions (helpful for social profiles & business cards)
  const metaDesc =
    $('meta[name="description"]').attr('content') ||
    $('meta[property="og:description"]').attr('content') ||
    '';
  for (const pattern of phonePatterns) {
    const matches = metaDesc.match(pattern) ?? [];
    for (const match of matches) {
      add(match, 'meta');
    }
  }

  // Deduplicate shorter substring matches (e.g. "512-555-0199" alongside "+1 512-555-0199")
  const allPhones = Array.from(results.values());
  const byLengthDesc = [...allPhones].sort(
    (a, b) => b.normalized.replace(/^\+/, '').length - a.normalized.replace(/^\+/, '').length
  );
  const deduped: PhoneRecord[] = [];
  const keptDigits: string[] = [];

  for (const phone of byLengthDesc) {
    const digits = phone.normalized.replace(/^\+/, '');
    const isTrailingDuplicate = keptDigits.some(
      (existing) => existing.length > digits.length && existing.endsWith(digits)
    );
    if (!isTrailingDuplicate) {
      deduped.push(phone);
      keptDigits.push(digits);
    }
  }

  return deduped;
}

export function extractLinks(
  $: cheerio.CheerioAPI,
  pageUrl: string,
  baseHostname: string
): WebsiteLinkRecord[] {
  const results = new Map<string, WebsiteLinkRecord>();
  const normalizedBaseHost = baseHostname.replace(/^www\./i, '').toLowerCase();

  $('a[href]').each((_, el) => {
    const rawHref = ($(el).attr('href') ?? '').trim();
    if (
      !rawHref ||
      rawHref.startsWith('#') ||
      /^(javascript|data|mailto|tel|vbscript|blob):/i.test(rawHref)
    ) {
      return;
    }

    let resolved: URL;
    try {
      resolved = new URL(rawHref, pageUrl);
    } catch {
      return;
    }

    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') return;
    resolved.hash = '';
    const finalHref = resolved.toString();

    if (results.has(finalHref)) return;

    const host = resolved.hostname.replace(/^www\./i, '').toLowerCase();
    const isInternal = host === normalizedBaseHost || host.endsWith(`.${normalizedBaseHost}`);

    const anchorText = ($(el).text() || $(el).attr('aria-label') || $(el).attr('title') || '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 120);

    results.set(finalHref, {
      url: finalHref,
      text: anchorText || resolved.pathname || finalHref,
      type: isInternal ? 'internal' : 'external',
      sourceUrl: pageUrl,
    });
  });

  return Array.from(results.values());
}

export function identifySocialUrl(
  rawUrl: string,
  baseUrl?: string
): { platform: SocialPlatform; platformLabel: string; url: string; handle: string } | null {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl, baseUrl);
  } catch {
    return null;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
  const host = parsed.hostname.replace(/^www\./i, '').toLowerCase();

  for (const [platformKey, meta] of Object.entries(SOCIAL_PLATFORM_META) as Array<
    [SocialPlatform, (typeof SOCIAL_PLATFORM_META)[SocialPlatform]]
  >) {
    const matchesHost = meta.hosts.some((h) => host === h || host.endsWith(`.${h}`));
    if (!matchesHost) continue;

    const segments = parsed.pathname
      .split('/')
      .map((s) => s.trim())
      .filter(Boolean);

    if (segments.length === 0) {
      // Allow wa.me/?phone= or api.whatsapp.com/send?phone=
      if (platformKey === 'whatsapp' && parsed.searchParams.get('phone')) {
        const num = parsed.searchParams.get('phone')!.replace(/\D/g, '');
        return {
          platform: 'whatsapp',
          platformLabel: meta.label,
          url: `https://wa.me/${num}`,
          handle: `+${num}`,
        };
      }
      return null;
    }

    const first = segments[0].toLowerCase();
    if (meta.skipSegments.has(first)) {
      if (platformKey === 'whatsapp' && parsed.searchParams.get('phone')) {
        const num = parsed.searchParams.get('phone')!.replace(/\D/g, '');
        return {
          platform: 'whatsapp',
          platformLabel: meta.label,
          url: `https://wa.me/${num}`,
          handle: `+${num}`,
        };
      }
      return null;
    }

    // Ignore file-like or tiny garbage segments
    if (first === 'index.html' || first === 'home.php') return null;

    let handle = segments[0];
    if (
      (platformKey === 'linkedin' && ['company', 'in', 'school', 'showcase'].includes(first)) ||
      (platformKey === 'youtube' && ['channel', 'c', 'user'].includes(first)) ||
      (platformKey === 'facebook' && first === 'pages')
    ) {
      if (!segments[1]) return null;
      handle = segments[1];
    }

    if (platformKey === 'whatsapp' && /^\+?\d{7,15}$/.test(handle)) {
      handle = `+${handle.replace(/^\+/, '')}`;
    }

    parsed.hash = '';
    // Keep clean canonical URL (strip tracking params except profile.php?id=)
    const canonical = new URL(parsed.origin + parsed.pathname);
    if (platformKey === 'facebook' && first === 'profile.php' && parsed.searchParams.get('id')) {
      canonical.searchParams.set('id', parsed.searchParams.get('id')!);
      handle = `id:${parsed.searchParams.get('id')}`;
    }

    return {
      platform: platformKey,
      platformLabel: meta.label,
      url: canonical.toString().replace(/\/+$/, ''),
      handle: handle.startsWith('@') || handle.startsWith('+') || handle.startsWith('id:') ? handle : `@${handle}`,
    };
  }

  return null;
}

export function extractSocialProfiles(
  $: cheerio.CheerioAPI,
  pageUrl: string
): Array<Pick<SocialProfileRecord, 'platform' | 'platformLabel' | 'url' | 'handle' | 'sourceUrl'>> {
  const seen = new Map<
    string,
    Pick<SocialProfileRecord, 'platform' | 'platformLabel' | 'url' | 'handle' | 'sourceUrl'>
  >();

  const candidates: string[] = [];
  $('a[href]').each((_, el) => {
    const href = $(el).attr('href');
    if (href) candidates.push(href);
  });

  const structured = extractStructuredData($);
  for (const sameAsUrl of structured.sameAs) {
    candidates.push(sameAsUrl);
  }

  for (const candidate of candidates) {
    const identified = identifySocialUrl(candidate, pageUrl);
    if (!identified) continue;
    const key = identified.url.toLowerCase();
    if (seen.has(key)) continue;
    seen.set(key, {
      ...identified,
      sourceUrl: pageUrl,
    });
  }

  return Array.from(seen.values());
}

const SUBPAGE_KEYWORDS: Array<{ term: string; score: number }> = [
  { term: 'contact', score: 10 },
  { term: 'contact-us', score: 12 },
  { term: 'contactus', score: 11 },
  { term: 'get-in-touch', score: 10 },
  { term: 'reach-us', score: 9 },
  { term: 'about', score: 8 },
  { term: 'about-us', score: 9 },
  { term: 'support', score: 7 },
  { term: 'locations', score: 7 },
  { term: 'location', score: 6 },
  { term: 'offices', score: 7 },
  { term: 'team', score: 5 },
  { term: 'help', score: 4 },
  { term: 'privacy', score: 3 },
  { term: 'terms', score: 3 },
  { term: 'legal', score: 4 },
  { term: 'impressum', score: 9 },
  { term: 'imprint', score: 8 },
];

const SKIP_SUBPAGE_EXT = /\.(png|jpe?g|gif|webp|svg|pdf|zip|mp4|mp3|css|js|xml|json|ico|csv|docx?)$/i;

export function discoverContactSubpages(
  links: WebsiteLinkRecord[],
  homepageUrl: string,
  maxSubpages: number
): string[] {
  if (maxSubpages <= 0) return [];
  const homeNormalized = homepageUrl.replace(/\/+$/, '').toLowerCase();

  const scored: Array<{ url: string; score: number }> = [];
  const seen = new Set<string>([homeNormalized]);

  for (const link of links) {
    if (link.type !== 'internal') continue;
    const clean = link.url.replace(/\/+$/, '');
    const lower = clean.toLowerCase();
    if (seen.has(lower)) continue;
    if (SKIP_SUBPAGE_EXT.test(lower)) continue;

    let pathPart = '';
    try {
      pathPart = new URL(clean).pathname.toLowerCase();
    } catch {
      continue;
    }

    const combined = `${pathPart} ${link.text.toLowerCase()}`;
    let score = 0;
    for (const kw of SUBPAGE_KEYWORDS) {
      if (pathPart.includes(kw.term)) score += kw.score;
      else if (combined.includes(kw.term)) score += Math.floor(kw.score / 2);
    }

    if (score > 0) {
      // Slightly prefer shorter, cleaner paths
      const depth = pathPart.split('/').filter(Boolean).length;
      if (depth > 3) score -= 2;
      seen.add(lower);
      scored.push({ url: clean, score });
    }
  }

  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, maxSubpages)
    .map((item) => item.url);
}

const COMMON_CONTACT_PATHS = ['/contact', '/contact-us', '/about', '/about-us'] as const;

export function buildCommonContactFallbacks(homepageUrl: string, maxSubpages: number): string[] {
  if (maxSubpages <= 0) return [];
  try {
    const origin = new URL(homepageUrl).origin;
    return COMMON_CONTACT_PATHS.slice(0, maxSubpages).map((p) => `${origin}${p}`);
  } catch {
    return [];
  }
}

const CHALLENGE_MARKERS = [
  'just a moment',
  'attention required',
  'checking your browser',
  'verify you are human',
  'enable javascript and cookies',
  'cf-browser-verification',
  'ddos protection by cloudflare',
  'access denied',
];

const SPA_NOSCRIPT_MARKERS = [
  'enable javascript',
  'you need to enable javascript',
  'javascript is required',
  'please turn on javascript',
  'requires javascript',
];

export function detectSpaShell(
  html: string,
  visibleText: string,
  title: string,
  linkCount: number,
  statusCode = 200
): { likelySpa: boolean; reasons: string[] } {
  const reasons: string[] = [];
  const lowerHtml = html.toLowerCase();
  const lowerTitle = title.toLowerCase();
  const textLen = visibleText.trim().length;

  if ([403, 406, 429, 503, 520, 521, 522, 525].includes(statusCode)) {
    reasons.push(`HTTP ${statusCode} response`);
  }

  const headSlice = lowerHtml.slice(0, 8000);
  if (
    textLen < 1200 &&
    CHALLENGE_MARKERS.some((marker) => lowerTitle.includes(marker) || headSlice.includes(marker))
  ) {
    reasons.push('Bot-challenge or JS verification page');
  }

  if (textLen < 400 && SPA_NOSCRIPT_MARKERS.some((marker) => lowerHtml.includes(marker))) {
    reasons.push('JavaScript-required noscript notice');
  }

  if (
    textLen < 250 &&
    /<div[^>]+id=["'](?:root|app|__next|__nuxt)["'][^>]*>\s*<\/div>/i.test(lowerHtml)
  ) {
    reasons.push('Empty client-side app root container');
  }

  const scriptCount = (lowerHtml.match(/<script\b/g) ?? []).length;
  if (textLen < 180 && scriptCount >= 3 && linkCount <= 2) {
    reasons.push('Minimal HTML text with multiple scripts');
  }

  if (/meta[^>]+http-equiv=["']refresh["']/i.test(headSlice)) {
    reasons.push('Meta refresh redirect detected');
  }

  return { likelySpa: reasons.length > 0, reasons };
}

export interface ExtractedPageBundle {
  title: string;
  description: string;
  visibleText: string;
  emails: EmailRecord[];
  phones: PhoneRecord[];
  links: WebsiteLinkRecord[];
  socials: Array<Pick<SocialProfileRecord, 'platform' | 'platformLabel' | 'url' | 'handle' | 'sourceUrl'>>;
  renderHint: { likelySpa: boolean; reasons: string[] };
  metaRefreshUrl?: string;
}

const TEXT_EMAIL_REGEX = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,15}/g;
const TEXT_PHONE_PATTERNS = [
  /(?<!\w)\+\d{1,3}[\s.-]?(?:\(\d{1,5}\)[\s.-]?)?\d{2,5}[\s.-]?\d{2,5}(?:[\s.-]?\d{2,5}){0,2}(?!\d)/g,
  /(?<!\w)\(\d{2,5}\)[\s.-]?\d{3,5}[\s.-]?\d{3,5}(?!\d)/g,
  /(?<!\d)(?:0\d{2,4}|\d{3})[\s-]\d{3,4}[\s-]\d{4}(?!\d)/g,
];

/**
 * Single-pass HTML extraction (parses DOM once instead of cloning/re-parsing per field).
 */
export function extractPageBundle(
  html: string,
  pageUrl: string,
  baseHostname: string,
  context: 'website' | 'social' = 'website',
  platform?: SocialPlatform,
  statusCode = 200
): ExtractedPageBundle {
  const $ = cheerio.load(html);
  const title = (
    $('title').first().text() ||
    $('meta[property="og:title"]').attr('content') ||
    ''
  )
    .replace(/\s+/g, ' ')
    .trim();
  const description = (
    $('meta[name="description"]').attr('content') ||
    $('meta[property="og:description"]').attr('content') ||
    $('meta[name="twitter:description"]').attr('content') ||
    ''
  )
    .replace(/\s+/g, ' ')
    .trim();

  // Check meta refresh redirect target
  let metaRefreshUrl: string | undefined;
  const refreshContent = $('meta[http-equiv="refresh" i]').first().attr('content');
  if (refreshContent) {
    const match = refreshContent.match(/url\s*=\s*['"]?([^'";\s]+)['"]?/i);
    if (match?.[1]) {
      try {
        const resolved = new URL(match[1], pageUrl);
        if (resolved.protocol === 'http:' || resolved.protocol === 'https:') {
          metaRefreshUrl = resolved.toString();
        }
      } catch {
        // ignore invalid refresh URL
      }
    }
  }

  const emailMap = new Map<string, EmailRecord>();
  const rawPhones: PhoneRecord[] = [];
  const linkMap = new Map<string, WebsiteLinkRecord>();
  const socialMap = new Map<
    string,
    Pick<SocialProfileRecord, 'platform' | 'platformLabel' | 'url' | 'handle' | 'sourceUrl'>
  >();
  const normalizedBaseHost = baseHostname.replace(/^www\./i, '').toLowerCase();

  const addEmail = (raw: string, method: EmailRecord['method']) => {
    const cleaned = cleanEmail(raw);
    if (!cleaned || emailMap.has(cleaned)) return;
    emailMap.set(cleaned, { value: cleaned, sourceUrl: pageUrl, method, context, platform });
  };

  const addPhone = (raw: string, method: PhoneRecord['method']) => {
    const cleanedRaw = raw.replace(/\s+/g, ' ').trim();
    if (!cleanedRaw || isLikelyDateOrNoise(cleanedRaw)) return;
    const normalized = normalizePhone(cleanedRaw);
    if (!normalized) return;
    rawPhones.push({ raw: cleanedRaw, normalized, sourceUrl: pageUrl, method, context, platform });
  };

  // 1. Anchors (mailto, tel, WhatsApp, socials, internal/external links) in one traversal
  $('a[href]').each((_, el) => {
    const rawHref = ($(el).attr('href') ?? '').trim();
    if (!rawHref) return;
    const lowerHref = rawHref.toLowerCase();
    if (lowerHref.startsWith('mailto:')) {
      addEmail(rawHref, 'mailto');
      return;
    }
    if (lowerHref.startsWith('tel:')) {
      let stripped = rawHref.replace(/^tel:/i, '').split(/[?;]/)[0];
      try {
        stripped = decodeURIComponent(stripped);
      } catch {
        // keep as-is
      }
      addPhone(stripped, 'tel');
      return;
    }
    if (rawHref.startsWith('#') || /^(javascript|data|vbscript|blob):/i.test(rawHref)) {
      return;
    }

    let resolved: URL;
    try {
      resolved = new URL(rawHref, pageUrl);
    } catch {
      return;
    }
    if (resolved.protocol !== 'http:' && resolved.protocol !== 'https:') return;

    const identified = identifySocialUrl(resolved.toString());
    if (identified) {
      const sKey = identified.url.toLowerCase();
      if (!socialMap.has(sKey)) {
        socialMap.set(sKey, { ...identified, sourceUrl: pageUrl });
      }
      if (identified.platform === 'whatsapp' && identified.handle.startsWith('+')) {
        addPhone(identified.handle, 'whatsapp');
      }
    }

    resolved.hash = '';
    const finalHref = resolved.toString();
    if (!linkMap.has(finalHref) && linkMap.size < 300) {
      const host = resolved.hostname.replace(/^www\./i, '').toLowerCase();
      const isInternal = host === normalizedBaseHost || host.endsWith(`.${normalizedBaseHost}`);
      const anchorText = ($(el).text() || $(el).attr('aria-label') || $(el).attr('title') || '')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 120);
      linkMap.set(finalHref, {
        url: finalHref,
        text: anchorText || resolved.pathname || finalHref,
        type: isInternal ? 'internal' : 'external',
        sourceUrl: pageUrl,
      });
    }
  });

  // 2. Cloudflare obfuscated emails
  $('[data-cfemail]').each((_, el) => {
    const hex = $(el).attr('data-cfemail');
    if (hex) {
      const decoded = decodeCloudflareEmail(hex);
      if (decoded) addEmail(decoded, 'obfuscated');
    }
  });

  // 3. Explicit microdata & contact data attributes
  $('[data-email], [data-mail], [data-contact-email]').each((_, el) => {
    const node = $(el);
    for (const attr of ['data-email', 'data-mail', 'data-contact-email']) {
      const val = node.attr(attr);
      if (val) addEmail(val, 'meta');
    }
  });
  $('[itemprop="email" i]').each((_, el) => {
    const val = $(el).attr('content') || $(el).text();
    if (val) addEmail(val, 'meta');
  });
  $('[data-phone], [data-tel], [data-whatsapp]').each((_, el) => {
    const node = $(el);
    for (const attr of ['data-phone', 'data-tel', 'data-whatsapp']) {
      const val = node.attr(attr);
      if (val) addPhone(val, 'meta');
    }
  });
  $('[itemprop="telephone" i]').each((_, el) => {
    const val = $(el).attr('content') || $(el).text();
    if (val) addPhone(val, 'meta');
  });

  // 4. Structured JSON-LD and hydration JSON (__NEXT_DATA__ / __NUXT_DATA__) once
  const structured = extractStructuredData($);
  for (const em of structured.emails) addEmail(em, 'json-ld');
  for (const ph of structured.phones) addPhone(ph, 'json-ld');
  for (const sameAsUrl of structured.sameAs) {
    const identified = identifySocialUrl(sameAsUrl, pageUrl);
    if (identified) {
      socialMap.set(identified.url.toLowerCase(), { ...identified, sourceUrl: pageUrl });
    }
  }

  // 5. Strip non-visible tags in-place once (safe because we already extracted structured JSON & links)
  $('script, style, noscript, svg, template').remove();
  const visibleText = ($('body').text() || $.text()).replace(/\s+/g, ' ').trim();

  for (const match of visibleText.match(TEXT_EMAIL_REGEX) ?? []) addEmail(match, 'text');
  for (const match of description.match(TEXT_EMAIL_REGEX) ?? []) addEmail(match, 'meta');

  const obfuscatedRegex =
    /([a-zA-Z0-9._%+-]+)\s*(?:\[at\]|\(at\)|\sat\s)\s*([a-zA-Z0-9-]+(?:\s*(?:\[dot\]|\(dot\)|\.)\s*[a-zA-Z0-9-]+)+)/gi;
  let obfMatch: RegExpExecArray | null;
  while ((obfMatch = obfuscatedRegex.exec(visibleText)) !== null) {
    const reconstructed = `${obfMatch[1]}@${obfMatch[2]
      .replace(/\s*(?:\[dot\]|\(dot\))\s*/gi, '.')
      .replace(/\s+/g, '')}`;
    addEmail(reconstructed, 'obfuscated');
  }

  for (const pattern of TEXT_PHONE_PATTERNS) {
    for (const match of visibleText.match(pattern) ?? []) addPhone(match, 'text');
    for (const match of description.match(pattern) ?? []) addPhone(match, 'meta');
  }

  const links = Array.from(linkMap.values());
  const renderHint = detectSpaShell(html, visibleText, title, links.length, statusCode);

  return {
    title,
    description,
    visibleText,
    emails: Array.from(emailMap.values()),
    phones: deduplicatePhones(rawPhones),
    links,
    socials: Array.from(socialMap.values()),
    renderHint,
    metaRefreshUrl,
  };
}

export function extractSocialProfileDetails(
  html: string,
  profileUrl: string,
  finalUrl: string,
  platform: SocialPlatform
): {
  status: 'extracted' | 'restricted';
  statusNote: string;
  displayName?: string;
  bio?: string;
  emails: string[];
  phones: string[];
  externalLinks: string[];
} {
  const platformHosts = SOCIAL_PLATFORM_META[platform].hosts;
  const bundle = extractPageBundle(html, finalUrl, platformHosts[0], 'social', platform);
  const title = bundle.title;
  const description = bundle.description;

  const lowerFinal = finalUrl.toLowerCase();
  const lowerTitle = title.toLowerCase();
  const isLoginWall =
    lowerFinal.includes('/login') ||
    lowerFinal.includes('/checkpoint') ||
    lowerFinal.includes('/authwall') ||
    lowerFinal.includes('/accounts/login') ||
    lowerTitle === 'log in or sign up to view' ||
    lowerTitle.includes('sign in to linkedin') ||
    lowerTitle.includes('just a moment');

  const emails = bundle.emails.map((e) => e.value);
  const phones = bundle.phones.map((p) => p.normalized);

  // Extract non-platform external links from profile page HTML or bio text
  const externalSet = new Set<string>();

  const maybeAddExternal = (candidate: string) => {
    try {
      const u = new URL(candidate);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return;
      const host = u.hostname.replace(/^www\./i, '').toLowerCase();
      if (platformHosts.some((ph) => host === ph || host.endsWith(`.${ph}`))) return;
      if (
        host.endsWith('.fbcdn.net') ||
        host.endsWith('.cdninstagram.com') ||
        host.endsWith('.licdn.com') ||
        host.endsWith('.twimg.com') ||
        host.endsWith('.ytimg.com') ||
        host.endsWith('.googleapis.com') ||
        host.endsWith('.gstatic.com') ||
        host === 'schema.org' ||
        host === 'w3.org'
      ) {
        return;
      }
      u.hash = '';
      externalSet.add(u.toString());
    } catch {
      // skip invalid
    }
  };

  for (const link of bundle.links) {
    if (link.type === 'external') {
      maybeAddExternal(link.url);
    }
  }

  const urlRegex = /https?:\/\/[^\s"'<>)]+/gi;
  const bioUrls = description.match(urlRegex) ?? [];
  for (const bu of bioUrls) {
    maybeAddExternal(bu.replace(/[.,;]+$/, ''));
  }

  const externalLinks = Array.from(externalSet).slice(0, 12);

  if (isLoginWall && emails.length === 0 && phones.length === 0 && !description) {
    return {
      status: 'restricted',
      statusNote: 'Platform requires sign-in to view profile contact details.',
      displayName: undefined,
      bio: undefined,
      emails: [],
      phones: [],
      externalLinks: [],
    };
  }

  if (isLoginWall) {
    return {
      status: 'restricted',
      statusNote: 'Login wall detected; only limited public metadata was readable.',
      displayName: title || undefined,
      bio: description || undefined,
      emails,
      phones,
      externalLinks,
    };
  }

  const foundCount = emails.length + phones.length + externalLinks.length;
  return {
    status: foundCount > 0 || description ? 'extracted' : 'restricted',
    statusNote:
      foundCount > 0
        ? `Read public profile metadata (${emails.length} email, ${phones.length} phone, ${externalLinks.length} links).`
        : description
          ? 'Public bio read; no email or phone listed publicly on profile.'
          : 'No public contact metadata returned without a full browser session.',
    displayName: title || undefined,
    bio: description || undefined,
    emails,
    phones,
    externalLinks,
  };
}
