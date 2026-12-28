import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const configDir = new URL('../.actor/', import.meta.url);
const readJson = (name) => JSON.parse(readFileSync(new URL(name, configDir), 'utf8'));
const actor = readJson('actor.json');

test('every file referenced by actor.json exists', () => {
    for (const path of [actor.dockerfile, actor.input, actor.output, actor.storages.dataset]) {
        assert.ok(existsSync(fileURLToPath(new URL(path, configDir))), path);
    }
    readJson(actor.input);
    readJson(actor.output);
    readJson(actor.storages.dataset);
});

test('memory limits are powers of two and consistent', () => {
    const { minMemoryMbytes: min, defaultMemoryMbytes: def, maxMemoryMbytes: max } = actor;
    for (const value of [min, def, max]) {
        assert.ok(value >= 128 && Number.isInteger(Math.log2(value)), String(value));
    }
    assert.ok(min <= def && def <= max);
});

test('secrets and the backend URL are not Actor inputs', () => {
    const names = Object.keys(readJson(actor.input).properties);
    assert.deepEqual(names.filter((name) => /key|token|secret|password|fastapi/i.test(name)), []);
});

test('actor.json holds no environment variable values', () => {
    assert.equal(actor.environmentVariables, undefined);
});
