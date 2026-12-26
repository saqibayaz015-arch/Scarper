const DEFAULT_TIMEOUT_MS = 120_000;

export function validateActorInput(input) {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
        throw new Error('Actor input must be a JSON object.');
    }

    if (typeof input.url !== 'string' || input.url.trim().length < 3 || input.url.trim().length > 2048) {
        throw new Error('Input "url" must be a non-empty website URL (maximum 2048 characters).');
    }

    const candidate = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(input.url.trim())
        ? input.url.trim()
        : `https://${input.url.trim()}`;

    let parsed;
    try {
        parsed = new URL(candidate);
    } catch {
        throw new Error('Input "url" must be a valid http or https URL.');
    }

    if (!['http:', 'https:'].includes(parsed.protocol)) {
        throw new Error('Only http:// and https:// website URLs are supported.');
    }
    if (parsed.username || parsed.password) {
        throw new Error('Website URLs must not contain embedded credentials.');
    }
    if (parsed.port && !['80', '443'].includes(parsed.port)) {
        throw new Error('Only standard web ports 80 and 443 are supported.');
    }
    if (!parsed.hostname || !parsed.hostname.includes('.')) {
        throw new Error('A fully qualified public website hostname is required.');
    }
    if (['localhost', 'metadata', 'metadata.google.internal'].includes(parsed.hostname.toLowerCase())
        || ['.local', '.internal', '.localhost', '.home.arpa'].some((suffix) => parsed.hostname.toLowerCase().endsWith(suffix))) {
        throw new Error('Local or internal hostnames cannot be scraped.');
    }

    const bool = (name, fallback) => {
        if (input[name] === undefined) return fallback;
        if (typeof input[name] !== 'boolean') throw new Error(`Input "${name}" must be a boolean.`);
        return input[name];
    };
    const integer = (name, fallback, min, max) => {
        if (input[name] === undefined) return fallback;
        if (!Number.isInteger(input[name]) || input[name] < min || input[name] > max) {
            throw new Error(`Input "${name}" must be an integer between ${min} and ${max}.`);
        }
        return input[name];
    };

    const engine = input.engine ?? 'auto';
    if (!['auto', 'fast', 'browser'].includes(engine)) {
        throw new Error('Input "engine" must be one of: auto, fast, browser.');
    }

    return {
        url: parsed.toString(),
        crawl_subpages: bool('crawl_subpages', true),
        max_pages: integer('max_pages', 5, 1, 8),
        scrape_socials: bool('scrape_socials', true),
        max_socials: integer('max_socials', 8, 0, 12),
        engine,
        force_refresh: bool('force_refresh', false),
    };
}

export function getScrapeEndpoint(baseUrl) {
    if (typeof baseUrl !== 'string' || !baseUrl.trim()) {
        throw new Error('Missing SCARPER_FASTAPI_URL environment variable.');
    }
    let base;
    try {
        base = new URL(baseUrl.trim());
    } catch {
        throw new Error('SCARPER_FASTAPI_URL must be a valid service URL.');
    }
    if (!['https:', 'http:'].includes(base.protocol) || base.username || base.password || base.search || base.hash) {
        throw new Error('SCARPER_FASTAPI_URL must be an http(s) URL without credentials, query, or fragment.');
    }
    const local = ['localhost', '127.0.0.1', '::1'].includes(base.hostname);
    if (base.protocol !== 'https:' && !local) {
        throw new Error('SCARPER_FASTAPI_URL must use HTTPS outside local development.');
    }
    const path = base.pathname.replace(/\/+$/, '');
    base.pathname = path.endsWith('/api/scrape') ? path : `${path}/api/scrape`;
    return base.toString();
}

export async function scrapeWithFastApi(input, {
    baseUrl = process.env.SCARPER_FASTAPI_URL || process.env.FASTAPI_SCRAPER_URL,
    apiKey = process.env.FASTAPI_API_KEY,
    fetchImpl = globalThis.fetch,
    timeoutMs = DEFAULT_TIMEOUT_MS,
} = {}) {
    const payload = validateActorInput(input);
    const endpoint = getScrapeEndpoint(baseUrl);
    if (typeof apiKey !== 'string' || !apiKey.trim()) {
        throw new Error('Missing FASTAPI_API_KEY secret. Configure it as a protected Actor environment variable.');
    }
    if (typeof fetchImpl !== 'function') throw new Error('Fetch is unavailable in this Node.js runtime.');

    // Error text ends up in run logs, so strip the secret even if a server echoes it.
    const redact = (text) => String(text).replaceAll(apiKey, '[REDACTED]');
    const timedOut = (error) => error?.name === 'TimeoutError' || error?.name === 'AbortError';
    const timeoutError = () => new Error(`Scarper FastAPI request timed out after ${timeoutMs}ms.`);

    let response;
    try {
        response = await fetchImpl(endpoint, {
            method: 'POST',
            redirect: 'error',
            headers: {
                'content-type': 'application/json',
                'accept': 'application/json',
                'x-api-key': apiKey,
            },
            body: JSON.stringify(payload),
            signal: AbortSignal.timeout(timeoutMs),
        });
    } catch (error) {
        if (timedOut(error)) throw timeoutError();
        throw new Error(redact(`Could not connect to Scarper FastAPI: ${error?.message || 'network error'}`));
    }

    if (!response.ok) {
        const detail = await response.text().catch(() => '');
        const safeDetail = redact(detail).replace(/[\r\n\t]+/g, ' ').slice(0, 300);
        throw new Error(`Scarper FastAPI returned HTTP ${response.status}.${safeDetail ? ` ${safeDetail}` : ''}`);
    }

    try {
        return await response.json();
    } catch (error) {
        if (timedOut(error)) throw timeoutError();
        throw new Error('Scarper FastAPI returned an invalid JSON response.');
    }
}
