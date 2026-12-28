import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { createMemorySessionStore } from '../src/index.js';
import { registerStoreCases } from '../src/node-test.js';

registerStoreCases({ create: async () => createMemorySessionStore() }, 'The in-memory session store');

describe('The in-memory session store', () => {
  it('does not run the work of a caller that finds the record held, and answers it once the holder has finished', async () => {
    const store = createMemorySessionStore();
    await store.set('a', { value: 'one' });
    let release = () => {};
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    const first = store.exclusively('a', async (held) => {
      await released;
      await held.set({ value: 'two' });
    });
    let answered = false;
    const second = store
      .exclusively('a', async () => assert.fail('Expected the work of the second caller not to run'))
      .then((outcome) => {
        answered = true;
        return outcome;
      });
    await store.get('a');
    assert.equal(answered, false);
    release();
    await first;
    assert.deepEqual(await second, { held: false, record: { value: 'two' } });
  });

  it('keeps what a caller reads apart from what it holds', async () => {
    const store = createMemorySessionStore();
    const given = { value: 'one' };
    await store.set('a', given);
    given.value = 'changed after it was set';
    const read = await store.get('a');
    if (read) read.value = 'changed after it was read';
    assert.deepEqual(await store.get('a'), { value: 'one' });
  });
});
