import { lookup } from 'node:dns/promises';
import { request as httpRequest } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { Readable } from 'node:stream';
import net from 'node:net';

export class UnsafeUrlError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'UnsafeUrlError';
  }
}

const BLOCKED_HOSTNAMES = new Set([
  'localhost',
  'localhost.localdomain',
  'ip6-localhost',
  'ip6-loopback',
  'metadata.google.internal',
  'metadata',
]);

export function normalizeTargetUrl(rawInput: string): URL {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    throw new UnsafeUrlError('Please enter a website URL.');
  }

  const hasScheme = /^[a-z][a-z0-9+.-]*:\/\//i.test(trimmed) || /^(javascript|data|vbscript|file):/i.test(trimmed);
  const withScheme = hasScheme ? trimmed : `https://${trimmed}`;

  let parsed: URL;
  try {
    parsed = new URL(withScheme);
  } catch {
    throw new UnsafeUrlError('That does not look like a valid website URL.');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new UnsafeUrlError('Only http:// and https:// website links are supported.');
  }

  if (parsed.username || parsed.password) {
    throw new UnsafeUrlError('URLs with embedded credentials are not allowed.');
  }

  if (parsed.port && parsed.port !== '80' && parsed.port !== '443') {
    throw new UnsafeUrlError('Only standard web ports (80 and 443) are supported.');
  }

  const rawHostname = parsed.hostname.toLowerCase().replace(/\.+$/, '');
  const unwrappedIp =
    rawHostname.startsWith('[') && rawHostname.endsWith(']')
      ? rawHostname.slice(1, -1)
      : rawHostname;

  if (!rawHostname || BLOCKED_HOSTNAMES.has(rawHostname)) {
    throw new UnsafeUrlError('Private or local addresses cannot be scraped.');
  }

  if (
    rawHostname.endsWith('.local') ||
    rawHostname.endsWith('.internal') ||
    rawHostname.endsWith('.localhost') ||
    rawHostname.endsWith('.home.arpa')
  ) {
    throw new UnsafeUrlError('Private or local network hostnames cannot be scraped.');
  }

  if (net.isIP(unwrappedIp)) {
    if (isPrivateOrReservedIp(unwrappedIp)) {
      throw new UnsafeUrlError('Private, loopback, or reserved IP addresses cannot be scraped.');
    }
  } else if (!rawHostname.includes('.')) {
    throw new UnsafeUrlError('Private or local addresses cannot be scraped.');
  }

  parsed.hash = '';
  return parsed;
}

export function isPrivateOrReservedIp(ip: string): boolean {
  const family = net.isIP(ip);
  if (family === 4) {
    return isPrivateIPv4(ip);
  }
  if (family === 6) {
    return isPrivateIPv6(ip);
  }
  return true;
}

function isPrivateIPv4(ip: string): boolean {
  const parts = ip.split('.').map((n) => Number.parseInt(n, 10));
  if (parts.length !== 4 || parts.some((n) => Number.isNaN(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b, c] = parts;

  if (a === 0) return true; // 0.0.0.0/8
  if (a === 10) return true; // 10.0.0.0/8
  if (a === 100 && b >= 64 && b <= 127) return true; // 100.64.0.0/10 (CGNAT)
  if (a === 127) return true; // 127.0.0.0/8 loopback
  if (a === 169 && b === 254) return true; // 169.254.0.0/16 link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true; // 172.16.0.0/12
  if (a === 192 && b === 0 && c === 0) return true; // 192.0.0.0/24
  if (a === 192 && b === 0 && c === 2) return true; // TEST-NET-1
  if (a === 192 && b === 88 && c === 99) return true; // deprecated 6to4 relay anycast
  if (a === 192 && b === 168) return true; // 192.168.0.0/16
  if (a === 198 && (b === 18 || b === 19)) return true; // 198.18.0.0/15 benchmarking
  if (a === 198 && b === 51 && c === 100) return true; // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // TEST-NET-3
  if (a >= 224) return true; // multicast & reserved

  return false;
}

function ipv6ToBigInt(ip: string): bigint {
  let normalized = ip.toLowerCase().split('%')[0];

  // Convert an IPv4 tail (for example ::ffff:192.0.2.1) into two
  // hexadecimal 16-bit groups before expanding the IPv6 notation.
  if (normalized.includes('.')) {
    const match = normalized.match(/(\d{1,3}(?:\.\d{1,3}){3})$/);
    if (!match) return 0n;
    const octets = match[1].split('.').map(Number);
    if (octets.length !== 4 || octets.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return 0n;
    const high = ((octets[0] << 8) | octets[1]).toString(16);
    const low = ((octets[2] << 8) | octets[3]).toString(16);
    normalized = normalized.replace(/\d{1,3}(?:\.\d{1,3}){3}$/, `${high}:${low}`);
  }

  const halves = normalized.split('::');
  if (halves.length > 2) return 0n;
  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const missing = 8 - left.length - right.length;
  if ((halves.length === 1 && missing !== 0) || (halves.length === 2 && missing < 1)) return 0n;

  const groups = halves.length === 2
    ? [...left, ...Array(missing).fill('0'), ...right]
    : left;
  if (groups.length !== 8 || groups.some((group) => !/^[0-9a-f]{1,4}$/.test(group))) return 0n;

  return groups.reduce((value, group) => (value << 16n) | BigInt(`0x${group}`), 0n);
}

function isInIPv6Prefix(address: bigint, prefix: bigint, prefixLength: number): boolean {
  const shift = BigInt(128 - prefixLength);
  return (address >> shift) === (prefix >> shift);
}

function isPrivateIPv6(ip: string): boolean {
  const address = ipv6ToBigInt(ip);

  // IPv4-mapped IPv6 (::ffff:0:0/96): apply the IPv4 policy to its embedded address.
  if ((address >> 32n) === 0xffffn) {
    const embedded = Number(address & 0xffffffffn);
    const ipv4 = [24, 16, 8, 0].map((shift) => (embedded >>> shift) & 255).join('.');
    return isPrivateIPv4(ipv4);
  }

  // Only global-unicast 2000::/3 is eligible. This rejects unspecified,
  // loopback, link-local, ULA, multicast, IPv4-compatible, NAT64 and other
  // non-global address space by default.
  if (!isInIPv6Prefix(address, 0x20000000000000000000000000000000n, 3)) return true;

  // Exclude IANA special-purpose/documentation/transition allocations within
  // global-unicast space. Blocking all 2001::/23 is intentionally conservative.
  if (isInIPv6Prefix(address, 0x20010000000000000000000000000000n, 23)) return true;
  if (isInIPv6Prefix(address, 0x20010db8000000000000000000000000n, 32)) return true; // documentation (2001:db8::/32)
  if (isInIPv6Prefix(address, 0x20020000000000000000000000000000n, 16)) return true; // 6to4
  if (isInIPv6Prefix(address, 0x3fff0000000000000000000000000000n, 20)) return true; // documentation

  return false;
}

/**
 * Resolve a hostname once, reject mixed public/private answers, and return one
 * verified address for the actual socket connection. The request must use this
 * address through its custom lookup callback rather than resolving the hostname
 * a second time.
 */
export async function resolveSafePublicAddress(
  url: URL,
  dnsLookup: typeof lookup = lookup
): Promise<string> {
  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw new UnsafeUrlError('Only http:// and https:// website links are supported.');
  }

  if (url.username || url.password) {
    throw new UnsafeUrlError('URLs with embedded credentials are not allowed.');
  }
  if (url.port && url.port !== '80' && url.port !== '443') {
    throw new UnsafeUrlError('Only standard web ports (80 and 443) are supported.');
  }

  const hostname = url.hostname.toLowerCase().replace(/\.+$/, '');
  const unwrappedIp = hostname.startsWith('[') && hostname.endsWith(']')
    ? hostname.slice(1, -1)
    : hostname;

  if (net.isIP(unwrappedIp)) {
    if (isPrivateOrReservedIp(unwrappedIp)) {
      throw new UnsafeUrlError('Private, loopback, or reserved IP addresses cannot be scraped.');
    }
    return unwrappedIp;
  }

  if (
    !hostname ||
    BLOCKED_HOSTNAMES.has(hostname) ||
    hostname.endsWith('.local') ||
    hostname.endsWith('.internal') ||
    hostname.endsWith('.localhost') ||
    hostname.endsWith('.home.arpa') ||
    !hostname.includes('.')
  ) {
    throw new UnsafeUrlError('Private or local addresses cannot be scraped.');
  }

  let records: Array<{ address: string; family: number }>;
  try {
    // Resolve on every request; do not rely on a cache that can outlive DNS changes.
    records = await dnsLookup(hostname, { all: true, verbatim: true });
  } catch {
    throw new UnsafeUrlError(`Could not resolve domain "${hostname}". Please verify the website link.`);
  }

  if (!records || records.length === 0) {
    throw new UnsafeUrlError(`No DNS records found for "${hostname}".`);
  }

  // Reject the entire hostname if any answer is private or reserved.
  for (const record of records) {
    if (isPrivateOrReservedIp(record.address)) {
      throw new UnsafeUrlError('This domain resolves to a private or restricted IP address and cannot be scraped.');
    }
  }

  return records[0].address;
}

/** Compatibility validation API; safeFetchHtml uses the returned IP directly. */
export async function assertSafePublicUrl(url: URL): Promise<void> {
  await resolveSafePublicAddress(url);
}

export async function requestPinned(
  url: URL,
  address: string,
  options: { timeoutMs: number; userAgent: string }
): Promise<Response> {
  return new Promise((resolve, reject) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), options.timeoutMs);
    const hostname = url.hostname.replace(/^\[|\]$/g, '');
    const requestFn = url.protocol === 'https:' ? httpsRequest : httpRequest;

    const request = requestFn({
      protocol: url.protocol,
      hostname,
      port: url.port || undefined,
      path: `${url.pathname}${url.search}`,
      method: 'GET',
      signal: controller.signal,
      // Preserve the original hostname for HTTP Host and TLS SNI/certificate checks,
      // but force the socket to the address already checked above.
      lookup: (_host, lookupOptions, callback) => {
        const family = net.isIP(address);
        // Node can invoke the legacy (hostname, callback) overload or the
        // options overload. Preserve both callback signatures.
        if (typeof (lookupOptions as unknown) === 'function') {
          const legacyCallback = lookupOptions as unknown as (
            error: NodeJS.ErrnoException | null,
            resolvedAddress: string,
            resolvedFamily: number
          ) => void;
          legacyCallback(null, address, family);
          return;
        }
        if (lookupOptions?.all) {
          callback(null, [{ address, family }]);
        } else {
          callback(null, address, family);
        }
      },
      headers: {
        'User-Agent': options.userAgent,
        Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.9',
        'Accept-Encoding': 'identity',
        'Upgrade-Insecure-Requests': '1',
        'Sec-Fetch-Dest': 'document',
        'Sec-Fetch-Mode': 'navigate',
        'Sec-Fetch-Site': 'none',
      },
    }, (incoming) => {
      incoming.once('end', () => clearTimeout(timer));
      incoming.once('close', () => clearTimeout(timer));

      const headers = new Headers();
      for (const [key, value] of Object.entries(incoming.headers)) {
        if (typeof value === 'string') headers.set(key, value);
        else if (Array.isArray(value)) headers.set(key, value.join(', '));
      }

      const status = incoming.statusCode ?? 502;
      const body = status === 204 || status === 304
        ? null
        : Readable.toWeb(incoming) as ReadableStream<Uint8Array>;
      if (body === null) incoming.resume();
      resolve(new Response(body, { status, headers }));
    });

    request.once('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    request.end();
  });
}

export interface SafeFetchResult {
  finalUrl: string;
  status: number;
  contentType: string;
  html: string;
}

export async function safeFetchHtml(
  initialUrl: string,
  options?: {
    timeoutMs?: number;
    maxBytes?: number;
    maxRedirects?: number;
    retries?: number;
    userAgent?: string;
  }
): Promise<SafeFetchResult> {
  const timeoutMs = options?.timeoutMs ?? 7000;
  const maxBytes = options?.maxBytes ?? 2_000_000; // 2 MB cap
  const maxRedirects = options?.maxRedirects ?? 4;
  const retries = options?.retries ?? 1;
  const userAgent =
    options?.userAgent ??
    'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

  let lastError: unknown;
  for (let attempt = 0; attempt <= retries; attempt += 1) {
    try {
      const result = await safeFetchHtmlOnce(initialUrl, {
        timeoutMs,
        maxBytes,
        maxRedirects,
        userAgent,
      });
      // Retry only on transient 502/503/504 responses
      if (
        attempt < retries &&
        (result.status === 502 || result.status === 503 || result.status === 504)
      ) {
        await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
        continue;
      }
      return result;
    } catch (err) {
      if (err instanceof UnsafeUrlError) throw err;
      lastError = err;
      if (attempt < retries) {
        await new Promise((r) => setTimeout(r, 250 * (attempt + 1)));
        continue;
      }
      throw err;
    }
  }
  throw lastError instanceof Error ? lastError : new Error('Failed to fetch URL.');
}

async function safeFetchHtmlOnce(
  initialUrl: string,
  options: { timeoutMs: number; maxBytes: number; maxRedirects: number; userAgent: string }
): Promise<SafeFetchResult> {
  const { timeoutMs, maxBytes, maxRedirects, userAgent } = options;

  let currentUrl = new URL(initialUrl);

  for (let hop = 0; hop <= maxRedirects; hop += 1) {
    const pinnedAddress = await resolveSafePublicAddress(currentUrl);
    const response = await requestPinned(currentUrl, pinnedAddress, { timeoutMs, userAgent });

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location');
      if (!location) {
        await response.body?.cancel();
        return {
          finalUrl: currentUrl.toString(),
          status: response.status,
          contentType: response.headers.get('content-type') ?? '',
          html: '',
        };
      }
      if (hop === maxRedirects) {
        await response.body?.cancel();
        throw new Error('Too many redirects while loading page.');
      }
      await response.body?.cancel();
      currentUrl = new URL(location, currentUrl);
      continue;
    }

    const contentType = response.headers.get('content-type') ?? '';
    const isTextLike =
      contentType === '' ||
      contentType.includes('text/') ||
      contentType.includes('application/xhtml') ||
      contentType.includes('application/xml') ||
      contentType.includes('application/json');

    if (!isTextLike) {
      await response.body?.cancel();
      return {
        finalUrl: currentUrl.toString(),
        status: response.status,
        contentType,
        html: '',
      };
    }

    const reader = response.body?.getReader();
    if (!reader) {
      return {
        finalUrl: currentUrl.toString(),
        status: response.status,
        contentType,
        html: '',
      };
    }

    const chunks: Uint8Array[] = [];
    let totalBytes = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        totalBytes += value.byteLength;
        if (totalBytes > maxBytes) {
          chunks.push(value.subarray(0, maxBytes - (totalBytes - value.byteLength)));
          await reader.cancel();
          break;
        }
        chunks.push(value);
      }
    }

    const charsetMatch = contentType.match(/charset=([^\s;]+)/i);
    const requestedCharset = charsetMatch?.[1]?.replace(/["']/g, '').trim().toLowerCase() || 'utf-8';
    let decoder: TextDecoder;
    try {
      decoder = new TextDecoder(requestedCharset, { fatal: false });
    } catch {
      decoder = new TextDecoder('utf-8', { fatal: false });
    }
    const merged = new Uint8Array(chunks.reduce((sum, c) => sum + c.byteLength, 0));
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }

    return {
      finalUrl: currentUrl.toString(),
      status: response.status,
      contentType,
      html: decoder.decode(merged),
    };
  }

  throw new Error('Redirect limit reached.');
}

export function sanitizeHref(raw: string): string {
  try {
    const u = new URL(raw);
    if (u.protocol === 'http:' || u.protocol === 'https:' || u.protocol === 'mailto:' || u.protocol === 'tel:') {
      return u.toString();
    }
    return '#';
  } catch {
    return '#';
  }
}
