import assert from 'node:assert/strict';
import { after, beforeEach, describe, it } from 'node:test';
import { registerStoreCases } from '@filby/driver-interface/node-test';
import { createFilbySessionStore, createSessionStore } from '../src/index.js';
import { connection, createPool, PASSWORD } from './support.js';

const TABLE = 'filby_ui_session_test';
const pool = createPool();

async function fresh() {
  await pool.query(`DROP TABLE IF EXISTS ${TABLE}`);
}

async function waiting(): Promise<void> {
  for (;;) {
    const { rows } = await pool.query<{ waiting: number }>("SELECT count(*)::int AS waiting FROM pg_stat_activity WHERE datname = current_database() AND wait_event_type = 'Lock'");
    if ((rows[0]?.waiting ?? 0) > 0) return;
  }
}

after(() => pool.end());

registerStoreCases(
  {
    async create() {
      await fresh();
      return createSessionStore({ table: TABLE }, { pool });
    },
  },
  'The PostgreSQL session store',
);

describe('The PostgreSQL session store, between instances', () => {
  beforeEach(fresh);

  it('creates its table when two instances start at the same moment', async () => {
    const stores = [createSessionStore({ table: TABLE }, { pool }), createSessionStore({ table: TABLE }, { pool })];
    await Promise.all(stores.map((store, index) => store.set(`key-${index}`, { value: `value-${index}` })));
    assert.deepEqual(await stores[0]?.get('key-1'), { value: 'value-1' });
    assert.deepEqual(await stores[1]?.get('key-0'), { value: 'value-0' });
  });

  it('does not run the work of an instance that finds the record held by another, and answers it once the holder has finished', async () => {
    const [first, second] = [createSessionStore({ table: TABLE }, { pool }), createSessionStore({ table: TABLE }, { pool })] as const;
    await first.set('a', { value: 'one' });
    let release = () => {};
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    let entered = () => {};
    const holding = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const winner = first.exclusively('a', async (held) => {
      entered();
      await released;
      await held.set({ value: 'two', expiresAt: '2026-12-01T09:10:00.000Z' });
    });
    await holding;
    let answered = false;
    const loser = second
      .exclusively('a', async () => assert.fail('Expected the work of the second instance not to run'))
      .then((outcome) => {
        answered = true;
        return outcome;
      });
    await waiting();
    assert.equal(answered, false);
    assert.deepEqual(await second.get('a'), { value: 'one' });
    release();
    await winner;
    assert.deepEqual(await loser, { held: false, record: { value: 'two', expiresAt: '2026-12-01T09:10:00.000Z' } });
  });

  it('keeps its records when another instance starts', async () => {
    await createSessionStore({ table: TABLE }, { pool }).set('a', { value: 'one' });
    assert.deepEqual(await createSessionStore({ table: TABLE }, { pool }).get('a'), { value: 'one' });
  });
});

describe('The factory that Filby UI calls', () => {
  const rejects = (options: unknown, message: RegExp) => assert.throws(() => createFilbySessionStore({ options } as never), (error: Error) => error.message.startsWith('The configuration of the PostgreSQL session store is not valid: ') && message.test(error.message));

  it('connects with the options it is given and the password in the environment, and closes its connections', async () => {
    await fresh();
    const before = process.env.PGPASSWORD;
    process.env.PGPASSWORD = PASSWORD;
    try {
      const store = createSessionStore({ ...connection, table: TABLE });
      await store.set('a', { value: 'one' });
      assert.deepEqual(await store.get('a'), { value: 'one' });
      await store.close();
      await assert.rejects(store.get('a'));
    } finally {
      if (before === undefined) delete process.env.PGPASSWORD;
      else process.env.PGPASSWORD = before;
    }
  });

  it('leaves a pool it was given open when it is closed', async () => {
    await fresh();
    const store = createSessionStore({ table: TABLE }, { pool });
    await store.close();
    await store.set('a', { value: 'one' });
    assert.deepEqual(await store.get('a'), { value: 'one' });
  });

  it('refuses options that are misspelt or of the wrong kind', () => {
    rejects([], /the options must be an object/);
    rejects({ schema: 'filby' }, /the options hold 'schema', which the store does not read/);
    rejects({ host: 7 }, /host must be text/);
    rejects({ port: '5432' }, /port must be a whole number from 1 to 65535/);
    rejects({ table: 'sessions; DROP TABLE users' }, /table must be a name/);
    rejects({ table: 'Sessions' }, /table must be a name/);
  });

  it('refuses anything that looks like a secret', () => {
    for (const key of ['password', 'connectionString', 'token']) rejects({ [key]: 'x' }, new RegExp(`the options hold '${key}'\\. Give the password in the PGPASSWORD environment variable`));
  });
});
