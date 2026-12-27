import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildDatasetRecord } from './dataset.js';
import { validateActorInput } from './fastapi-client.js';
import { runActor } from './run.js';

const AT = '2026-01-01T00:00:00.000Z';
const page = (over = {}) => ({ url: 'https://example.com/', title: 'Example', status: 200, ok: true, error: null, emails_found: 1, phones_found: 1, links_found: 0, ...over });
const full = () => ({
    target_url: 'https://www.example.com/',
    domain: 'example.com',
    site_title: 'Example',
    site_description: 'Demo',
    engine_used: 'fastapi-playwright',
    cached: false,
    duration_ms: 0,
    pages: [page()],
    emails: [{ value: 'a@example.com', source_url: 'https://example.com/', method: 'mailto', context: 'website', platform: null }],
    phones: [
        { raw: '+1 555', normalized: '+1555', source_url: 'x', method: 'tel', context: 'website' },
        { raw: '+1-555', normalized: '+1555', source_url: 'y', method: 'text', context: 'website' },
    ],
    links: [{ url: 'https://example.com/about', text: '', type: 'internal', source_url: 'https://example.com/' }],
    socials: [{ platform: 'x', url: 'https://x.com/example', bio: null, emails: [] }],
    summary: { pages_crawled: 1, total_emails: 1, social_emails: 0 },
    render_hint: { likely_spa: false, reasons: [] },
    warnings: [],
});

test('maps a full response', () => {
    const record = buildDatasetRecord('https://example.com/', full(), AT);
    assert.equal(record.status, 'success');
    assert.equal(record.url, 'https://example.com/');
    assert.equal(record.final_url, 'https://www.example.com/');
    assert.equal(record.title, 'Example');
    assert.equal(record.description, 'Demo');
    assert.equal(record.http_status, 200);
    assert.equal(record.engine, 'browser');
    assert.equal(record.scraped_at, AT);
    assert.deepEqual(record.emails, ['a@example.com']);
    assert.deepEqual(record.social_profiles, ['https://x.com/example']);
    assert.equal(record.email_details[0].method, 'mailto');
    assert.equal(record.links.length, 1);
});

test('de-duplicates flat values but keeps every detail item', () => {
    const record = buildDatasetRecord('https://example.com/', full(), AT);
    assert.deepEqual(record.phones, ['+1555']);
    assert.equal(record.phone_details.length, 2);
});

test('omits empty values but keeps zero and false', () => {
    const record = buildDatasetRecord('https://example.com/', full(), AT);
    assert.equal(record.cached, false);
    assert.equal(record.duration_ms, 0);
    assert.equal(record.summary.social_emails, 0);
    assert.ok(!('warnings' in record));
    assert.ok(!('platform' in record.email_details[0]));
    assert.ok(!('bio' in record.social_details[0]));
    assert.ok(!('text' in record.links[0]));
    assert.ok(!('error' in record.pages[0]));
});

test('handles missing optional fields', () => {
    const record = buildDatasetRecord('https://example.com/', { target_url: 'https://example.com/', pages: [page()] }, AT);
    assert.deepEqual(Object.keys(record), ['status', 'url', 'final_url', 'http_status', 'scraped_at', 'pages']);
});

test('record survives a JSON round trip', () => {
    const record = buildDatasetRecord('https://example.com/', full(), AT);
    assert.deepEqual(JSON.parse(JSON.stringify(record)), record);
});

for (const [name, response] of [
    ['undefined', undefined],
    ['null', null],
    ['an array', []],
    ['an empty object', {}],
    ['an error body', { detail: 'nope' }],
]) {
    test(`rejects ${name} response`, () => {
        assert.throws(() => buildDatasetRecord('https://example.com/', response), /unexpected or empty/);
    });
}

test('rejects a response in which no page was read', () => {
    const response = { ...full(), pages: [page({ ok: false, status: 403 })] };
    assert.throws(() => buildDatasetRecord('https://example.com/', response), /HTTP 403/);
    assert.throws(() => buildDatasetRecord('https://example.com/', { ...full(), pages: [] }), /could not be scraped/);
});

function fakeActor(input) {
    const calls = { values: {}, items: [], failed: null, exited: false };
    return {
        calls,
        init: async () => {},
        getInput: async () => input,
        setValue: async (key, value) => { calls.values[key] = value; },
        pushData: async (item) => { calls.items.push(item); },
        fail: async (message) => { calls.failed = message; },
        exit: async () => { calls.exited = true; },
    };
}
const quiet = { info() {}, error() {} };

test('a successful run stores the raw response and pushes exactly one record', async () => {
    const actor = fakeActor({ url: 'example.com' });
    const response = full();
    await runActor(actor, quiet, async () => response);
    assert.deepEqual(actor.calls.values.SCRAPE_RESULT, full());
    assert.equal(actor.calls.items.length, 1);
    assert.equal(actor.calls.items[0].url, 'https://example.com/');
    assert.equal(actor.calls.exited, true);
});

test('an unreadable website keeps the raw response, pushes nothing and fails', async () => {
    const actor = fakeActor({ url: 'example.com' });
    const response = { ...full(), pages: [page({ ok: false, status: 500 })] };
    await runActor(actor, quiet, async () => response);
    assert.deepEqual(actor.calls.values.SCRAPE_RESULT, response);
    assert.deepEqual(actor.calls.items, []);
    assert.match(actor.calls.failed, /HTTP 500/);
    assert.equal(actor.calls.exited, false);
});

test('an empty response stores and pushes nothing', async () => {
    const actor = fakeActor({ url: 'example.com' });
    await runActor(actor, quiet, async () => null);
    assert.deepEqual(actor.calls.values, {});
    assert.deepEqual(actor.calls.items, []);
    assert.match(actor.calls.failed, /unexpected or empty/);
});

test('a failed request (invalid URL, HTTP error, bad JSON) pushes nothing', async () => {
    for (const message of ['Input "url" must be a valid http or https URL.', 'Scarper FastAPI returned HTTP 422.', 'Scarper FastAPI returned an invalid JSON response.']) {
        const actor = fakeActor({ url: 'example.com' });
        await runActor(actor, quiet, async () => { throw new Error(message); });
        assert.deepEqual(actor.calls.items, []);
        assert.equal(actor.calls.failed, message);
    }
});

test('a Dataset push error fails the run', async () => {
    const actor = fakeActor({ url: 'example.com' });
    actor.pushData = async () => { throw new Error('Dataset unavailable'); };
    await runActor(actor, quiet, async () => full());
    assert.equal(actor.calls.failed, 'Dataset unavailable');
    assert.equal(actor.calls.exited, false);
});

test('the input form pattern agrees with the Actor validation', () => {
    const schema = JSON.parse(readFileSync(new URL('../.actor/input_schema.json', import.meta.url)));
    const pattern = new RegExp(schema.properties.url.pattern);
    for (const url of ['example.com', 'https://example.com', 'HTTP://Example.com/a?b=1', 'https://example.com:443/x', '  example.com  ']) {
        assert.ok(pattern.test(url), url);
        assert.doesNotThrow(() => validateActorInput({ url }), url);
    }
    for (const url of ['ftp://example.com', 'file:///etc/passwd', 'http://user:pw@example.com', 'localhost', 'not a url']) {
        assert.ok(!pattern.test(url), url);
    }
});

test('input form defaults match the Actor defaults', () => {
    const { properties } = JSON.parse(readFileSync(new URL('../.actor/input_schema.json', import.meta.url)));
    const applied = validateActorInput({ url: 'example.com' });
    assert.deepEqual(Object.keys(properties).sort(), Object.keys(applied).sort());
    for (const [name, field] of Object.entries(properties)) {
        if (name !== 'url') assert.equal(applied[name], field.default, name);
    }
});
