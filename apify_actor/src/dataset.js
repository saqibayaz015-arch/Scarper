/**
 * Maps a FastAPI /api/scrape response to one Apify Dataset record.
 * Only data present in the response is copied; `scraped_at` is the single
 * field added by the Actor.
 */
const ENGINES = { 'fastapi-http': 'http', 'fastapi-playwright': 'browser' };

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const list = (value) => (Array.isArray(value) ? value.filter(isObject) : []);
const unique = (values) => [...new Set(values.filter((value) => typeof value === 'string' && value))];

// Drops null, empty strings, empty arrays and empty objects. Keeps 0 and false.
function compact(value) {
    if (Array.isArray(value)) {
        const items = value.map(compact).filter((item) => item !== undefined);
        return items.length ? items : undefined;
    }
    if (isObject(value)) {
        const entries = Object.entries(value)
            .map(([key, item]) => [key, compact(item)])
            .filter(([, item]) => item !== undefined);
        return entries.length ? Object.fromEntries(entries) : undefined;
    }
    return value === null || value === '' ? undefined : value;
}

/**
 * Throws when the response does not describe a successful scrape, so that a
 * failed scrape never produces a Dataset record.
 */
export function buildDatasetRecord(requestedUrl, response, scrapedAt = new Date().toISOString()) {
    if (!isObject(response) || typeof response.target_url !== 'string' || !response.target_url
        || !Array.isArray(response.pages)) {
        throw new Error('Scarper FastAPI returned an unexpected or empty response.');
    }

    const pages = list(response.pages);
    // The backend answers HTTP 200 even when the website itself could not be read.
    if (!pages.some((page) => page.ok === true)) {
        const status = pages[0]?.status;
        throw new Error(`The website could not be scraped${status ? ` (HTTP ${status})` : ''}.`);
    }

    const emails = list(response.emails);
    const phones = list(response.phones);
    const socials = list(response.socials);

    return compact({
        status: 'success',
        url: requestedUrl,
        final_url: response.target_url,
        domain: response.domain,
        title: response.site_title,
        description: response.site_description,
        http_status: pages[0].status,
        scraped_at: scrapedAt,
        engine: ENGINES[response.engine_used],
        cached: response.cached,
        duration_ms: response.duration_ms,
        emails: unique(emails.map((item) => item.value)),
        phones: unique(phones.map((item) => item.normalized)),
        social_profiles: unique(socials.map((item) => item.url)),
        email_details: emails,
        phone_details: phones,
        social_details: socials,
        links: list(response.links),
        pages,
        summary: response.summary,
        render_hint: response.render_hint,
        warnings: response.warnings,
    });
}
