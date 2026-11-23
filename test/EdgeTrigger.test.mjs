import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EdgeTrigger } from '../src/systems/EdgeTrigger.js';

const run = (t, frames) => frames.map(f => t.update(f));

test('fires once per press, not while held', () => {
    const t = new EdgeTrigger(false);
    assert.deepEqual(run(t, [false, true, true, true, false, true, true]), [false, true, false, false, false, true, false]);
});

test('an input already held when the screen opens must be released before it fires', () => {
    const t = new EdgeTrigger();
    assert.deepEqual(run(t, [true, true, true]), [false, false, false], 'a stuck stick / key never fires');
    assert.deepEqual(run(t, [false, true]), [false, true]);
});

test('reset puts it back to needing a release', () => {
    const t = new EdgeTrigger(false);
    t.reset();
    assert.deepEqual(run(t, [true, false, true]), [false, false, true]);
});
