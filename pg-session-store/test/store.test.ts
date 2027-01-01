import assert from 'node:assert/strict';
import { after, afterEach, beforeEach, describe, it } from 'node:test';
import pg from 'pg';
import { registerStoreCases } from '@filby/driver-interface/node-test';
import { createFilbySessionStore, createSessionStore, PASSWORD_VARIABLE, type PgSessionStore } from '../src/index.js';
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

  it('gives each record that has lapsed to one of two instances that remove them at the same moment', async () => {
    const [first, second] = [createSessionStore({ table: TABLE }, { pool }), createSessionStore({ table: TABLE }, { pool })] as const;
    const keys = Array.from({ length: 50 }, (_, index) => `key-${String(index).padStart(2, '0')}`);
    for (const key of keys) await first.set(key, { value: key, usedAt: '2026-12-01T09:00:00.000Z' });
    const deleted = await Promise.all([first.deleteLapsed({ unusedBefore: '2026-12-01T09:10:00.000Z' }), second.deleteLapsed({ unusedBefore: '2026-12-01T09:10:00.000Z' })]);
    assert.deepEqual(deleted.flat().map(({ key }) => key).sort(), keys);
    assert.equal(await first.get('key-00'), undefined);
  });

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

  it('can be prepared before its first use, and says so when the database cannot be reached', async () => {
    await fresh();
    const store = createSessionStore({ table: TABLE }, { pool });
    await store.prepare();
    assert.equal(await store.get('a'), undefined);
    const unreachable = createSessionStore({ ...connection, host: '192.0.2.1', table: TABLE, pool: { connectionTimeoutMillis: 200 } });
    await assert.rejects(unreachable.prepare());
    await unreachable.close();
  });

  describe('given a password of its own', () => {
    const before = process.env.PGPASSWORD;
    const works = async (password: string | undefined) => {
      const store = createSessionStore({ ...connection, table: TABLE }, { password });
      try {
        await store.set('a', { value: 'one' });
        return await store.get('a');
      } finally {
        await store.close();
      }
    };

    beforeEach(fresh);

    afterEach(() => {
      if (before === undefined) delete process.env.PGPASSWORD;
      else process.env.PGPASSWORD = before;
    });

    it('connects with it, whatever PGPASSWORD holds', async () => {
      process.env.PGPASSWORD = 'not the password';
      assert.deepEqual(await works(PASSWORD), { value: 'one' });
      delete process.env.PGPASSWORD;
      assert.deepEqual(await works(PASSWORD), { value: 'one' });
    });

    it('connects with PGPASSWORD when its own is not set or is blank', async () => {
      process.env.PGPASSWORD = PASSWORD;
      assert.deepEqual(await works(undefined), { value: 'one' });
      assert.deepEqual(await works('  '), { value: 'one' });
    });

    it('reads its own from the environment variable that the refusal of a secret names', async () => {
      const saved = process.env[PASSWORD_VARIABLE];
      process.env[PASSWORD_VARIABLE] = PASSWORD;
      process.env.PGPASSWORD = 'not the password';
      const store = createFilbySessionStore({ options: { ...connection, table: TABLE } }) as PgSessionStore;
      try {
        await store.prepare();
      } finally {
        await store.close();
        if (saved === undefined) delete process.env[PASSWORD_VARIABLE];
        else process.env[PASSWORD_VARIABLE] = saved;
      }
    });
  });

  describe('given a session that writes dates in another style', () => {
    const before = process.env.PGOPTIONS;

    beforeEach(fresh);

    afterEach(() => {
      if (before === undefined) delete process.env.PGOPTIONS;
      else process.env.PGOPTIONS = before;
    });

    for (const style of ['German,DMY', 'SQL,MDY', 'Postgres,DMY']) {
      it(`reads when a record expires and was last used with ${style}`, async () => {
        process.env.PGOPTIONS = `-c datestyle=${style}`;
        const store = createSessionStore({ ...connection, table: TABLE }, { password: PASSWORD });
        const record = { value: 'one', expiresAt: '2026-02-03T04:05:06.000Z', usedAt: '2026-02-01T04:05:06.000Z' };
        try {
          await store.set('a', record);
          assert.deepEqual(await store.get('a'), record);
        } finally {
          await store.close();
        }
      });
    }

    it('reports an error and keeps no connection whose style of dates it could not set', async () => {
      process.env.PGOPTIONS = '-c datestyle=German,DMY';
      const store = createSessionStore({ ...connection, table: TABLE, pool: { max: 1 } }, { password: PASSWORD });
      const record = { value: 'one', expiresAt: '2026-02-03T04:05:06.000Z', usedAt: '2026-02-01T04:05:06.000Z' };
      const query = pg.Client.prototype.query;
      try {
        pg.Client.prototype.query = function (this: pg.Client, ...args: unknown[]) {
          if (!/datestyle/i.test(String(args[0]))) return Reflect.apply(query, this, args);
          const [failure, callback] = [new Error('The style was not set'), args.at(-1)];
          return typeof callback === 'function' ? callback(failure) : Promise.reject(failure);
        } as never;
        await assert.rejects(store.set('a', record), /The style was not set/);
        pg.Client.prototype.query = query;
        await store.set('a', record);
        assert.deepEqual(await store.get('a'), record);
      } finally {
        pg.Client.prototype.query = query;
        await store.close();
      }
    });
  });

  it('leaves a pool it was given open when it is closed', async () => {
    await fresh();
    const store = createSessionStore({ table: TABLE }, { pool });
    await store.close();
    await store.set('a', { value: 'one' });
    assert.deepEqual(await store.get('a'), { value: 'one' });
  });

  describe('with a pool configured', () => {
    const before = process.env.PGPASSWORD;
    const open = (sizing: Record<string, number>) => createSessionStore({ ...connection, table: TABLE, pool: sizing });
    const holdBoth = async (store: ReturnType<typeof open>) => {
      await store.set('a', { value: 'one' });
      await store.set('b', { value: 'two' });
      return store.exclusively('a', () => store.exclusively('b', async () => 'both held'));
    };
    const connections = async () => (await pool.query<{ open: number }>('SELECT count(*)::int AS open FROM pg_stat_activity WHERE datname = current_database()')).rows[0]?.open;

    beforeEach(async () => {
      await fresh();
      process.env.PGPASSWORD = PASSWORD;
    });

    afterEach(() => {
      if (before === undefined) delete process.env.PGPASSWORD;
      else process.env.PGPASSWORD = before;
    });

    it('opens no more connections than the most it is given, and waits for one no longer than it is told to', async () => {
      const store = open({ max: 1, connectionTimeoutMillis: 100 });
      await assert.rejects(holdBoth(store), /timeout/i);
      await store.close();
    });

    it('waits ten seconds for a connection when it is not told how long to wait, and then reports an error', async () => {
      const store = open({ max: 1 });
      const started = Date.now();
      await assert.rejects(holdBoth(store), /timeout/i);
      const waited = Date.now() - started;
      assert.ok(waited >= 9900 && waited < 15000, `Expected to wait about ten seconds, and waited ${waited}ms`);
      await store.close();
    });

    it('opens as many connections as the most it is given allows', async () => {
      const store = open({ max: 2, connectionTimeoutMillis: 100 });
      assert.deepEqual(await holdBoth(store), { held: true, value: { held: true, value: 'both held' } });
      await store.close();
    });

    it('closes a connection that has been idle for as long as it is told to', async () => {
      const idle = await connections();
      const store = open({ idleTimeoutMillis: 20 });
      await store.set('a', { value: 'one' });
      const deadline = Date.now() + 5000;
      while ((await connections()) !== idle && Date.now() < deadline) await new Promise((resolve) => setTimeout(resolve, 20));
      assert.equal(await connections(), idle);
      await store.close();
    });
  });

  it('refuses options that are misspelt or of the wrong kind', () => {
    rejects([], /the options must be an object/);
    rejects({ schema: 'filby' }, /the options hold 'schema', which the store does not read/);
    rejects({ host: 7 }, /host must be text/);
    rejects({ port: '5432' }, /port must be a whole number from 1 to 65535/);
    rejects({ table: 'sessions; DROP TABLE users' }, /table must be a name/);
    rejects({ table: 'Sessions' }, /table must be a name/);
    rejects({ pool: 20 }, /pool must be an object/);
    rejects({ pool: [] }, /pool must be an object/);
    rejects({ pool: { min: 2 } }, /pool holds 'min', which the store does not read/);
    rejects({ pool: { max: 0 } }, /pool\.max must be a whole number, 1 or more/);
    rejects({ pool: { max: '20' } }, /pool\.max must be a whole number, 1 or more/);
    rejects({ pool: { idleTimeoutMillis: -1 } }, /pool\.idleTimeoutMillis must be a whole number, 0 or more/);
    rejects({ pool: { connectionTimeoutMillis: 1.5 } }, /pool\.connectionTimeoutMillis must be a whole number, 0 or more/);
  });

  it('refuses anything that looks like a secret', () => {
    for (const key of ['password', 'connectionString', 'token']) rejects({ [key]: 'x' }, new RegExp(`the options hold '${key}'\\. Give the password in the FILBY_PG_SESSION_STORE_PASSWORD environment variable, or in PGPASSWORD`));
  });
});
