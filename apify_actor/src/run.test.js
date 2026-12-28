import test from 'node:test';
import assert from 'node:assert/strict';
import { runActor } from './run.js';

function fakeActor(input) {
    const calls = { values: {}, items: [], logs: [], failed: null, exited: false };
    const record = (...args) => calls.logs.push(JSON.stringify(args));
    return {
        calls,
        init: async () => {},
        getInput: async () => input,
        setValue: async (key, value) => { calls.values[key] = value; },
        pushData: async (item) => { calls.items.push(item); },
        fail: async (message) => { calls.failed = message; },
        exit: async (message) => { calls.exited = true; calls.exitMessage = message; },
        logger: { info: record, error: record },
    };
}

test('stores the raw response and exits successfully', async () => {
    const actor = fakeActor({ url: 'example.com' });
    const response = {
        target_url: 'https://example.com/',
        pages: [{ url: 'https://example.com/', status: 200, ok: true }],
        summary: { pages_crawled: 1 },
    };
    await runActor(actor, actor.logger, async () => response);
    assert.deepEqual(actor.calls.values.SCRAPE_RESULT, response);
    assert.equal(actor.calls.exited, true);
    assert.equal(actor.calls.failed, null);
    assert.match(actor.calls.exitMessage, /1 page\(s\), 0 email\(s\)/);
});

test('marks the run as failed and stores nothing when scraping fails', async () => {
    const actor = fakeActor({ url: 'example.com' });
    await runActor(actor, actor.logger, async () => { throw new Error('Scarper FastAPI returned HTTP 500.'); });
    assert.match(actor.calls.failed, /HTTP 500/);
    assert.equal(actor.calls.exited, false);
    assert.deepEqual(actor.calls.values, {});
});

test('marks the run as failed when input is missing', async () => {
    const actor = fakeActor(null);
    await runActor(actor, actor.logger, async () => assert.fail('must not scrape'));
    assert.match(actor.calls.failed, /input is required/);
});

// The fakes above cannot catch a wrong SDK call, so check the real exports.
// CI installs dependencies; the test is skipped where they are not installed.
const sdk = await import('apify').catch(() => null);

test('the Apify SDK exports everything the Actor calls', { skip: !sdk && 'apify is not installed' }, () => {
    for (const name of ['init', 'getInput', 'setValue', 'pushData', 'fail', 'exit']) assert.equal(typeof sdk.Actor[name], 'function', name);
    for (const name of ['info', 'error']) assert.equal(typeof sdk.log[name], 'function', name);
});
