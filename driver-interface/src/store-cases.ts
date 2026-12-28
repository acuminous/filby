import assert from 'node:assert/strict';
import type { DeletedSessionRecord, SessionRecord, SessionStore, StoreCase } from './interface.js';

const EARLIER = '2026-12-01T09:00:00.000Z';
const LATER = '2026-12-01T09:10:00.000Z';
const TIME_TO_FIND_A_RECORD_HELD = 100;

function gate() {
  let open = () => {};
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { open, opened };
}

async function holding(store: SessionStore, key: string, work: (record: SessionRecord) => Promise<SessionRecord | undefined>) {
  const entered = gate();
  const release = gate();
  const finished = store.exclusively(key, async (held) => {
    entered.open();
    await release.opened;
    const next = await work(held.record);
    if (next) await held.set(next);
    else await held.delete();
    return 'first';
  });
  await entered.opened;
  return { release: release.open, finished };
}

function byKey(deleted: DeletedSessionRecord[]): DeletedSessionRecord[] {
  return [...deleted].sort((one, other) => one.key.localeCompare(other.key));
}

export const storeCases: StoreCase[] = [
  {
    name: 'A record is read by its key with the value, the expiry and the time of last use it was given',
    async run(fixture) {
      const store = await fixture.create();
      await store.set('a', { value: 'one', expiresAt: LATER });
      await store.set('b', { value: 'two' });
      await store.set('c', { value: 'three', usedAt: EARLIER });
      await store.set('d', { value: 'four', expiresAt: LATER, usedAt: EARLIER });
      assert.deepEqual(await store.get('a'), { value: 'one', expiresAt: LATER });
      assert.deepEqual(await store.get('b'), { value: 'two' });
      assert.deepEqual(await store.get('c'), { value: 'three', usedAt: EARLIER });
      assert.deepEqual(await store.get('d'), { value: 'four', expiresAt: LATER, usedAt: EARLIER });
      assert.equal(await store.get('e'), undefined);
    },
  },
  {
    name: 'Setting a key again replaces its record',
    async run(fixture) {
      const store = await fixture.create();
      await store.set('a', { value: 'one', expiresAt: EARLIER, usedAt: EARLIER });
      await store.set('a', { value: 'two', expiresAt: LATER, usedAt: LATER });
      assert.deepEqual(await store.get('a'), { value: 'two', expiresAt: LATER, usedAt: LATER });
      await store.set('a', { value: 'three' });
      assert.deepEqual(await store.get('a'), { value: 'three' });
    },
  },
  {
    name: 'Deleting a key removes its record and no other, and may be repeated',
    async run(fixture) {
      const store = await fixture.create();
      await store.set('a', { value: 'one' });
      await store.set('b', { value: 'two' });
      await store.delete('a');
      await store.delete('a');
      assert.equal(await store.get('a'), undefined);
      assert.deepEqual(await store.get('b'), { value: 'two' });
    },
  },
  {
    name: 'Removing what expired before a time removes those records, returns each with its key once, and keeps the rest',
    async run(fixture) {
      const store = await fixture.create();
      await store.set('early', { value: 'one', expiresAt: EARLIER });
      await store.set('late', { value: 'two', expiresAt: LATER });
      await store.set('lasting', { value: 'three' });
      await store.set('used early', { value: 'four', usedAt: EARLIER });
      assert.deepEqual(await store.deleteLapsed({ expiredBefore: EARLIER }), []);
      assert.deepEqual(await store.get('early'), { value: 'one', expiresAt: EARLIER });
      assert.deepEqual(await store.deleteLapsed({ expiredBefore: LATER }), [{ key: 'early', record: { value: 'one', expiresAt: EARLIER } }]);
      assert.deepEqual(await store.deleteLapsed({ expiredBefore: LATER }), []);
      assert.equal(await store.get('early'), undefined);
      assert.deepEqual(await store.get('late'), { value: 'two', expiresAt: LATER });
      assert.deepEqual(await store.get('lasting'), { value: 'three' });
      assert.deepEqual(await store.get('used early'), { value: 'four', usedAt: EARLIER });
    },
  },
  {
    name: 'Removing what was last used before a time removes those records, returns each with its key once, and keeps the rest',
    async run(fixture) {
      const store = await fixture.create();
      await store.set('early', { value: 'one', usedAt: EARLIER });
      await store.set('late', { value: 'two', usedAt: LATER });
      await store.set('lasting', { value: 'three' });
      await store.set('expires early', { value: 'four', expiresAt: EARLIER });
      assert.deepEqual(await store.deleteLapsed({ unusedBefore: EARLIER }), []);
      assert.deepEqual(await store.get('early'), { value: 'one', usedAt: EARLIER });
      assert.deepEqual(await store.deleteLapsed({ unusedBefore: LATER }), [{ key: 'early', record: { value: 'one', usedAt: EARLIER } }]);
      assert.deepEqual(await store.deleteLapsed({ unusedBefore: LATER }), []);
      assert.equal(await store.get('early'), undefined);
      assert.deepEqual(await store.get('late'), { value: 'two', usedAt: LATER });
      assert.deepEqual(await store.get('lasting'), { value: 'three' });
      assert.deepEqual(await store.get('expires early'), { value: 'four', expiresAt: EARLIER });
    },
  },
  {
    name: 'Removing by both times removes and returns a record that either one catches, and nothing when neither time is given',
    async run(fixture) {
      const store = await fixture.create();
      await store.set('expired', { value: 'one', expiresAt: EARLIER, usedAt: LATER });
      await store.set('unused', { value: 'two', expiresAt: LATER, usedAt: EARLIER });
      await store.set('neither', { value: 'three', expiresAt: LATER, usedAt: LATER });
      assert.deepEqual(await store.deleteLapsed({}), []);
      assert.deepEqual(await store.get('expired'), { value: 'one', expiresAt: EARLIER, usedAt: LATER });
      assert.deepEqual(await store.get('unused'), { value: 'two', expiresAt: LATER, usedAt: EARLIER });
      assert.deepEqual(byKey(await store.deleteLapsed({ expiredBefore: LATER, unusedBefore: LATER })), [
        { key: 'expired', record: { value: 'one', expiresAt: EARLIER, usedAt: LATER } },
        { key: 'unused', record: { value: 'two', expiresAt: LATER, usedAt: EARLIER } },
      ]);
      assert.equal(await store.get('expired'), undefined);
      assert.equal(await store.get('unused'), undefined);
      assert.deepEqual(await store.get('neither'), { value: 'three', expiresAt: LATER, usedAt: LATER });
    },
  },
  {
    name: 'Work that holds a record is given it, and may replace its value, its expiry and its time of last use',
    async run(fixture) {
      const store = await fixture.create();
      await store.set('a', { value: 'one', expiresAt: EARLIER, usedAt: EARLIER });
      const outcome = await store.exclusively('a', async (held) => {
        assert.deepEqual(held.record, { value: 'one', expiresAt: EARLIER, usedAt: EARLIER });
        await held.set({ value: 'two', expiresAt: LATER, usedAt: LATER });
        return 'done';
      });
      assert.deepEqual(outcome, { held: true, value: 'done' });
      assert.deepEqual(await store.get('a'), { value: 'two', expiresAt: LATER, usedAt: LATER });
    },
  },
  {
    name: 'Work that holds a record may remove it, or leave it as it was',
    async run(fixture) {
      const store = await fixture.create();
      await store.set('a', { value: 'one' });
      assert.deepEqual(await store.exclusively('a', async () => 'left'), { held: true, value: 'left' });
      assert.deepEqual(await store.get('a'), { value: 'one' });
      assert.deepEqual(await store.exclusively('a', async (held) => held.delete()), { held: true, value: undefined });
      assert.equal(await store.get('a'), undefined);
    },
  },
  {
    name: 'Work that fails leaves the record as it was, and its error reaches the caller',
    async run(fixture) {
      const store = await fixture.create();
      await store.set('a', { value: 'one' });
      const failing = store.exclusively('a', async (held) => {
        await held.set({ value: 'two' });
        throw new Error('The work failed');
      });
      await assert.rejects(failing, /The work failed/);
      assert.deepEqual(await store.get('a'), { value: 'one' });
      assert.deepEqual(await store.exclusively('a', async () => 'held again'), { held: true, value: 'held again' });
    },
  },
  {
    name: 'Work is not run for a key that has no record',
    async run(fixture) {
      const store = await fixture.create();
      const outcome = await store.exclusively('a', async () => assert.fail('Expected the work not to run'));
      assert.deepEqual(outcome, { held: false });
    },
  },
  {
    name: 'A caller that asks for a record another holds is given the record its holder left, and its work is not run',
    async run(fixture) {
      const store = await fixture.create();
      await store.set('a', { value: 'one', expiresAt: EARLIER });
      const first = await holding(store, 'a', async () => ({ value: 'two', expiresAt: LATER }));
      const second = store.exclusively('a', async () => assert.fail('Expected the work of the second caller not to run'));
      await new Promise((resolve) => setTimeout(resolve, TIME_TO_FIND_A_RECORD_HELD));
      first.release();
      assert.deepEqual(await first.finished, { held: true, value: 'first' });
      assert.deepEqual(await second, { held: false, record: { value: 'two', expiresAt: LATER } });
    },
  },
  {
    name: 'A caller that asks for a record which its holder then removes is given no record',
    async run(fixture) {
      const store = await fixture.create();
      await store.set('a', { value: 'one' });
      const first = await holding(store, 'a', async () => undefined);
      const second = store.exclusively('a', async () => assert.fail('Expected the work of the second caller not to run'));
      first.release();
      await first.finished;
      assert.deepEqual(await second, { held: false });
    },
  },
  {
    name: 'Two callers that remove what has lapsed at the same moment are given each record once between them',
    async run(fixture) {
      const store = await fixture.create();
      const keys = Array.from({ length: 20 }, (_, index) => `key-${String(index).padStart(2, '0')}`);
      for (const key of keys) await store.set(key, { value: key, usedAt: EARLIER });
      const deleted = await Promise.all([store.deleteLapsed({ unusedBefore: LATER }), store.deleteLapsed({ unusedBefore: LATER }), store.deleteLapsed({ unusedBefore: LATER })]);
      assert.deepEqual(byKey(deleted.flat()).map(({ key }) => key), keys);
    },
  },
  {
    name: 'A record that is held is neither removed nor returned by removing what has lapsed',
    async run(fixture) {
      const store = await fixture.create();
      await store.set('a', { value: 'one', usedAt: EARLIER });
      await store.set('b', { value: 'two', usedAt: EARLIER });
      const first = await holding(store, 'a', async (record) => record);
      assert.deepEqual(await store.deleteLapsed({ unusedBefore: LATER }), [{ key: 'b', record: { value: 'two', usedAt: EARLIER } }]);
      first.release();
      await first.finished;
      assert.deepEqual(await store.get('a'), { value: 'one', usedAt: EARLIER });
    },
  },
  {
    name: 'Holding one record does not stop another from being held',
    async run(fixture) {
      const store = await fixture.create();
      await store.set('a', { value: 'one' });
      await store.set('b', { value: 'two' });
      const first = await holding(store, 'a', async (record) => record);
      assert.deepEqual(await store.exclusively('b', async (held) => held.record.value), { held: true, value: 'two' });
      first.release();
      await first.finished;
    },
  },
  {
    name: 'A record that is deleted while it is held is gone once the holder has finished',
    async run(fixture) {
      const store = await fixture.create();
      await store.set('a', { value: 'one' });
      const first = await holding(store, 'a', async () => ({ value: 'two' }));
      const deleted = store.delete('a');
      first.release();
      await Promise.all([first.finished, deleted]);
      assert.equal(await store.get('a'), undefined);
    },
  },
];
