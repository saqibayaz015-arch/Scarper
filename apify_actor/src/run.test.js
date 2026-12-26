import test from 'node:test';
import assert from 'node:assert/strict';
import { runActor } from './run.js';

function fakeActor(input) {
    const calls = { values: {}, logs: [], failed: null, exited: false };
    const record = (...args) => calls.logs.push(JSON.stringify(args));
    return {
        calls,
        init: async () => {},
        getInput: async () => input,
        setValue: async (key, value) => { calls.values[key] = value; },
        fail: async (message) => { calls.failed = message; },
        exit: async () => { calls.exited = true; },
        log: { info: record, error: record },
    };
}

test('stores the raw response and exits successfully', async () => {
    const actor = fakeActor({ url: 'example.com' });
    const response = { target_url: 'https://example.com/', summary: { pages_crawled: 1 } };
    await runActor(actor, async () => response);
    assert.deepEqual(actor.calls.values.SCRAPE_RESULT, response);
    assert.equal(actor.calls.exited, true);
    assert.equal(actor.calls.failed, null);
});

test('marks the run as failed and stores nothing when scraping fails', async () => {
    const actor = fakeActor({ url: 'example.com' });
    await runActor(actor, async () => { throw new Error('Scarper FastAPI returned HTTP 500.'); });
    assert.match(actor.calls.failed, /HTTP 500/);
    assert.equal(actor.calls.exited, false);
    assert.deepEqual(actor.calls.values, {});
});

test('marks the run as failed when input is missing', async () => {
    const actor = fakeActor(null);
    await runActor(actor, async () => assert.fail('must not scrape'));
    assert.match(actor.calls.failed, /input is required/);
});
