import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { getScrapeEndpoint, scrapeWithFastApi, validateActorInput } from './fastapi-client.js';

test('normalizes bare domains and applies safe defaults', () => {
    assert.deepEqual(validateActorInput({ url: 'example.com' }), {
        url: 'https://example.com/',
        crawl_subpages: true,
        max_pages: 5,
        scrape_socials: true,
        max_socials: 8,
        engine: 'auto',
        force_refresh: false,
    });
});

test('rejects unsafe URL schemes, credentials, ports, and local hosts', () => {
    for (const url of ['file:///etc/passwd', 'https://user:pass@example.com', 'https://example.com:8080', 'http://localhost']) {
        assert.throws(() => validateActorInput({ url }), /Only http|credentials|ports|Local|fully qualified/i);
    }
});

test('validates FastAPI option ranges and types', () => {
    assert.throws(() => validateActorInput({ url: 'example.com', max_pages: 99 }), /max_pages/);
    assert.throws(() => validateActorInput({ url: 'example.com', scrape_socials: 'yes' }), /scrape_socials/);
    assert.throws(() => validateActorInput({ url: 'example.com', engine: 'unknown' }), /engine/);
});

test('builds the FastAPI endpoint and requires HTTPS for remote services', () => {
    assert.equal(getScrapeEndpoint('https://api.example.com/'), 'https://api.example.com/api/scrape');
    assert.equal(getScrapeEndpoint('http://localhost:8000'), 'http://localhost:8000/api/scrape');
    assert.throws(() => getScrapeEndpoint('http://api.example.com'), /HTTPS/);
});

test('sends validated input with the API key in a header, never in the URL', async () => {
    let request;
    const result = await scrapeWithFastApi({ url: 'example.com' }, {
        baseUrl: 'https://api.example.com',
        apiKey: 'test-secret-value',
        fetchImpl: async (url, options) => {
            request = { url, options };
            return { ok: true, json: async () => ({ target_url: 'https://example.com/' }) };
        },
    });
    assert.deepEqual(result, { target_url: 'https://example.com/' });
    assert.equal(request.url, 'https://api.example.com/api/scrape');
    assert.equal(request.options.headers['x-api-key'], 'test-secret-value');
    assert.equal(request.options.redirect, 'error');
    assert.equal(JSON.parse(request.options.body).url, 'https://example.com/');
});

test('fails closed when the API key is missing and reports backend status', async () => {
    await assert.rejects(
        scrapeWithFastApi({ url: 'example.com' }, { baseUrl: 'https://api.example.com', apiKey: '' }),
        /Missing FASTAPI_API_KEY/,
    );
    await assert.rejects(
        scrapeWithFastApi({ url: 'example.com' }, {
            baseUrl: 'https://api.example.com',
            apiKey: 'secret',
            fetchImpl: async () => ({ ok: false, status: 401, text: async () => 'Invalid or missing API key.' }),
        }),
        /HTTP 401/,
    );
});

async function withServer(handler, run) {
    const server = createServer(handler);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
        await run(`http://127.0.0.1:${server.address().port}`);
    } finally {
        server.closeAllConnections();
        await new Promise((resolve) => server.close(resolve));
    }
}

const call = (baseUrl, extra = {}) => scrapeWithFastApi({ url: 'example.com' }, { baseUrl, apiKey: 'test-secret-value', ...extra });

test('reports 4xx and 5xx responses without leaking an echoed key', async () => {
    for (const status of [401, 422, 429, 500, 503]) {
        await withServer((req, res) => {
            res.writeHead(status).end(`rejected key ${req.headers['x-api-key']}`);
        }, async (baseUrl) => {
            await assert.rejects(call(baseUrl), (error) => {
                assert.match(error.message, new RegExp(`HTTP ${status}`));
                assert.doesNotMatch(error.message, /test-secret-value/);
                return true;
            });
        });
    }
});

test('does not follow redirects, so the key never reaches the destination', async () => {
    let followed = 0;
    await withServer((req, res) => { followed += 1; res.end('{}'); }, async (destination) => {
        await withServer((req, res) => {
            res.writeHead(307, { location: `${destination}/api/scrape` }).end();
        }, async (baseUrl) => {
            await assert.rejects(call(baseUrl), /Could not connect/);
        });
    });
    assert.equal(followed, 0);
});

test('reports network failures', async () => {
    await assert.rejects(call('https://api.example.com', {
        fetchImpl: async () => { throw new TypeError('fetch failed'); },
    }), /Could not connect.*fetch failed/);
});

test('times out while waiting for headers or for the body', async () => {
    for (const handler of [() => {}, (req, res) => { res.writeHead(200); res.write('{'); }]) {
        await withServer(handler, async (baseUrl) => {
            await assert.rejects(call(baseUrl, { timeoutMs: 100 }), /timed out/);
        });
    }
});

test('rejects a non-JSON success response', async () => {
    await withServer((req, res) => res.end('<html>'), async (baseUrl) => {
        await assert.rejects(call(baseUrl), /invalid JSON/);
    });
});
