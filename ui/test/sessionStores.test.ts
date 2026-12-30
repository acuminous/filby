import { spawn } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { type SessionStore, createMemorySessionStore, interfaceVersion, storeCases } from '@filby/driver-interface';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { load } from '../lib/config.js';
import { createUi } from '../lib/index.js';
import { createActivity } from '../lib/activity.js';
import { KEY_VARIABLE, PREVIOUS_KEY_VARIABLE, SWEEP_INTERVAL, createSessionStores } from '../lib/session-stores.js';
import { instance } from './upstream.js';

const DIST = path.resolve('test/fixtures/dist');
const START = Date.parse('2026-12-01T08:00:00Z');
const KEY = randomBytes(32).toString('base64');
const OTHER_KEY = randomBytes(32).toString('base64');
const SECRET = 'the access token of a user';
const SESSION = 'the session id that a cookie holds';

function recording() {
  const inner = createMemorySessionStore();
  const written: { key: string; value: string }[] = [];
  const set: SessionStore['set'] = (key, record) => {
    written.push({ key, value: record.value });
    return inner.set(key, record);
  };
  return { inner, written, store: { ...inner, set } };
}

function stores(inner: SessionStore | undefined, env: Record<string, string> = { [KEY_VARIABLE]: KEY }, clock = { now: START }, idleTimeout?: string) {
  return createSessionStores({ store: inner, idleTimeout }, { env, now: () => clock.now });
}

describe('the session stores that Filby UI gives to drivers', () => {
  const made: { close(): Promise<void> }[] = [];
  const open = (...args: Parameters<typeof stores>) => {
    const opened = stores(...args);
    made.push(opened);
    return opened;
  };

  afterEach(async () => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    await Promise.all(made.splice(0).map((each) => each.close()));
  });

  describe('with no store configured', () => {
    for (const each of storeCases) it(each.name, () => each.run({ create: async () => open(undefined, {}).for('driver/example') }));

    it('needs no key, and keeps what each driver holds apart', async () => {
      const opened = open(undefined, {});
      await opened.for('driver/one').set('a', { value: 'one' });
      expect(await opened.for('driver/one').get('a')).toEqual({ value: 'one' });
      expect(await opened.for('driver/two').get('a')).toBeUndefined();
    });
  });

  describe('with a store configured', () => {
    for (const each of storeCases) it(each.name, () => each.run({ create: async () => open(createMemorySessionStore()).for('driver/example') }));

    it('encrypts each value before it reaches the store, differently each time, and keeps the key it is filed under from naming the session', async () => {
      const { store, written, inner } = recording();
      const wrapped: SessionStore = open(store).for('driver/example');
      await wrapped.set(SESSION, { value: SECRET, expiresAt: '2026-12-01T09:00:00.000Z' });
      await wrapped.set(SESSION, { value: SECRET, expiresAt: '2026-12-01T09:00:00.000Z' });
      await wrapped.exclusively(SESSION, (held) => held.set({ value: `${SECRET} renewed` }));
      expect(await wrapped.get(SESSION)).toEqual({ value: `${SECRET} renewed` });
      const [first, second] = written;
      expect(written).toHaveLength(2);
      expect(first?.value).not.toBe(second?.value);
      const [key] = [...new Set(written.map((each) => each.key))];
      const held = await inner.get(key as string);
      for (const text of [first?.value, second?.value, held?.value, key]) {
        expect(text).not.toContain(SECRET);
        expect(text).not.toContain(SESSION);
        expect(Buffer.from(String(text), 'base64url').toString('latin1')).not.toContain(SECRET);
      }
      expect(held?.value).not.toBe(second?.value);
    });

    it('leaves the expiry readable to the store', async () => {
      const { store, inner, written } = recording();
      await open(store).for('driver/example').set(SESSION, { value: SECRET, expiresAt: '2026-12-01T09:00:00.000Z' });
      expect((await inner.get(written[0]?.key as string))?.expiresAt).toBe('2026-12-01T09:00:00.000Z');
    });

    it('keeps what each driver holds apart', async () => {
      const inner = createMemorySessionStore();
      const opened = open(inner);
      await opened.for('driver/one').set('a', { value: 'one' });
      expect(await opened.for('driver/two').get('a')).toBeUndefined();
    });

    it('reads what the previous key wrote, and writes with the current key', async () => {
      const inner = createMemorySessionStore();
      await open(inner, { [KEY_VARIABLE]: OTHER_KEY }).for('driver/example').set(SESSION, { value: SECRET });
      const replaced: SessionStore = open(inner, { [KEY_VARIABLE]: KEY, [PREVIOUS_KEY_VARIABLE]: OTHER_KEY }).for('driver/example');
      expect(await replaced.get(SESSION)).toEqual({ value: SECRET });
      expect(await replaced.exclusively(SESSION, async (held) => held.set({ value: `${held.record.value} renewed` }))).toEqual({ held: true, value: undefined });
      expect(await open(inner, { [KEY_VARIABLE]: KEY }).for('driver/example').get(SESSION)).toEqual({ value: `${SECRET} renewed` });
    });

    it('treats a value that no key it holds can read as absent, and removes it when it is asked to hold it', async () => {
      const { store, inner, written } = recording();
      await open(store, { [KEY_VARIABLE]: OTHER_KEY }).for('driver/example').set(SESSION, { value: SECRET });
      const later = open(inner, { [KEY_VARIABLE]: KEY }).for('driver/example');
      expect(await later.get(SESSION)).toBeUndefined();
      expect(await later.exclusively(SESSION, async () => expect.unreachable())).toEqual({ held: false });
      expect(await inner.get(written[0]?.key as string)).toBeUndefined();
    });

    it('cannot read a value that was moved to the key of another record', async () => {
      const { store, inner, written } = recording();
      const wrapped = open(store).for('driver/example');
      await wrapped.set('one', { value: SECRET });
      await wrapped.set('two', { value: 'another' });
      const [one, two] = written;
      await inner.set(two?.key as string, { value: one?.value as string });
      expect(await wrapped.get('two')).toBeUndefined();
      expect(await wrapped.get('one')).toEqual({ value: SECRET });
    });

    it('cannot read a value whose authentication tag was cut short', async () => {
      const { store, inner, written } = recording();
      const wrapped = open(store).for('driver/example');
      await wrapped.set(SESSION, { value: SECRET });
      const [version, iv, tag, sealed] = String(written[0]?.value).split('.');
      const cut = Buffer.from(String(tag), 'base64url').subarray(0, 12).toString('base64url');
      await inner.set(written[0]?.key as string, { value: [version, iv, cut, sealed].join('.') });
      expect(await wrapped.get(SESSION)).toBeUndefined();
    });

    it('refuses to start without a key, or with a key that is not 32 bytes in base64', () => {
      expect(() => stores(createMemorySessionStore(), {})).toThrow(`A session store is configured, so ${KEY_VARIABLE} must hold the key that encrypts what Filby UI keeps in it`);
      for (const key of ['short', randomBytes(16).toString('base64'), randomBytes(32).toString('hex')]) expect(() => stores(createMemorySessionStore(), { [KEY_VARIABLE]: key })).toThrow(`${KEY_VARIABLE} must be 32 bytes in base64`);
      expect(() => stores(createMemorySessionStore(), { [KEY_VARIABLE]: KEY, [PREVIOUS_KEY_VARIABLE]: 'short' })).toThrow(`${PREVIOUS_KEY_VARIABLE} must be 32 bytes in base64`);
    });

    it('creates the store from a factory and its options, and refuses a factory that returns something else', async () => {
      const inner = createMemorySessionStore();
      const factory = vi.fn(() => inner);
      await open({ factory, options: { table: 'sessions' } } as never).for('driver/example').set('a', { value: 'one' });
      expect(factory).toHaveBeenCalledWith({ options: { table: 'sessions' } });
      expect(() => stores({ factory: () => ({}) } as never)).toThrow('The factory of the session store did not return a session store');
      expect(() => stores({ options: {} } as never)).toThrow('The session store was given options and no factory');
    });
  });

  describe('expiry', () => {
    it('treats a record as absent from the moment it expires, though the store still holds it', async () => {
      const clock = { now: START };
      const wrapped = open(createMemorySessionStore(), { [KEY_VARIABLE]: KEY }, clock).for('driver/example');
      await wrapped.set('a', { value: 'one', expiresAt: new Date(START + 600_000).toISOString() });
      await wrapped.set('lasting', { value: 'two' });
      clock.now = START + 599_999;
      expect(await wrapped.get('a')).toMatchObject({ value: 'one' });
      clock.now = START + 600_000;
      expect(await wrapped.get('a')).toBeUndefined();
      expect(await wrapped.exclusively('a', async () => expect.unreachable())).toEqual({ held: false });
      clock.now = START + 86_400_000;
      expect(await wrapped.get('lasting')).toEqual({ value: 'two' });
    });

    it('treats a record as absent once the idle timeout has passed since it was last used, though the store still holds it', async () => {
      const clock = { now: START };
      const wrapped = open(createMemorySessionStore(), { [KEY_VARIABLE]: KEY }, clock, '5m').for('driver/example');
      await wrapped.set('a', { value: 'one', usedAt: new Date(START).toISOString(), expiresAt: new Date(START + 3_600_000).toISOString() });
      clock.now = START + 299_999;
      expect(await wrapped.get('a')).toMatchObject({ value: 'one' });
      clock.now = START + 300_000;
      expect(await wrapped.get('a')).toBeUndefined();
      expect(await wrapped.exclusively('a', async () => expect.unreachable())).toEqual({ held: false });
    });

    it('measures the time since a record was last used against the idle timeout in force now, whatever it was when the record was written', async () => {
      const inner = createMemorySessionStore();
      const clock = { now: START };
      const record = { value: 'one', usedAt: new Date(START).toISOString() };
      await open(inner, { [KEY_VARIABLE]: KEY }, clock, '20m').for('driver/example').set('a', record);
      clock.now = START + 600_000;
      expect(await open(inner, { [KEY_VARIABLE]: KEY }, clock, '20m').for('driver/example').get('a')).toEqual(record);
      expect(await open(inner, { [KEY_VARIABLE]: KEY }, clock, '5m').for('driver/example').get('a')).toBeUndefined();
      clock.now = START + 1_800_000;
      expect(await open(inner, { [KEY_VARIABLE]: KEY }, clock, '20m').for('driver/example').get('a')).toBeUndefined();
      expect(await open(inner, { [KEY_VARIABLE]: KEY }, clock, '1h').for('driver/example').get('a')).toEqual(record);
    });

    it('tells the store to remove what was last used longer ago than the idle timeout, and what has expired', async () => {
      vi.useFakeTimers();
      const clock = { now: START };
      const opened = open(undefined, {}, clock, '5m');
      const wrapped = opened.for('driver/example');
      await wrapped.set('unused', { value: 'one', usedAt: new Date(START - 270_000).toISOString() });
      await wrapped.set('used', { value: 'two', usedAt: new Date(START).toISOString() });
      await wrapped.set('expired', { value: 'three', expiresAt: new Date(START + 30_000).toISOString(), usedAt: new Date(START + 30_000).toISOString() });
      clock.now = START + 60_000;
      await vi.advanceTimersByTimeAsync(60_000);
      clock.now = START;
      expect(await wrapped.get('unused')).toBeUndefined();
      expect(await wrapped.get('expired')).toBeUndefined();
      expect(await wrapped.get('used')).toMatchObject({ value: 'two' });
    });

    it('does not give a caller that waited for a record one that expired meanwhile', async () => {
      const clock = { now: START };
      const wrapped = open(undefined, {}, clock).for('driver/example');
      await wrapped.set('a', { value: 'one', expiresAt: new Date(START + 600_000).toISOString() });
      let release = () => {};
      const first = wrapped.exclusively('a', () => new Promise<void>((resolve) => (release = resolve)));
      const second = wrapped.exclusively('a', async () => expect.unreachable());
      clock.now = START + 600_000;
      release();
      await first;
      expect(await second).toEqual({ held: false });
    });

    it('tells the store every minute to remove what has expired, until it is closed, and closes the store', async () => {
      vi.useFakeTimers();
      const clock = { now: START };
      const inner = { ...createMemorySessionStore(), close: vi.fn(async () => {}) };
      const removed = vi.spyOn(inner, 'deleteLapsed');
      const opened = stores(inner, { [KEY_VARIABLE]: KEY }, clock);
      const wrapped = opened.for('driver/example');
      await wrapped.set('a', { value: 'one', expiresAt: new Date(START + 30_000).toISOString() });
      await wrapped.set('b', { value: 'two', expiresAt: new Date(START + 90_000).toISOString() });
      expect(SWEEP_INTERVAL).toBe(60_000);
      clock.now = START + 60_000;
      await vi.advanceTimersByTimeAsync(60_000);
      expect(removed.mock.calls).toEqual([[{ expiredBefore: '2026-12-01T08:01:00.000Z', unusedBefore: '2026-12-01T07:41:00.000Z' }]]);
      expect(await wrapped.get('b')).toMatchObject({ value: 'two' });
      clock.now = START;
      expect(await wrapped.get('a')).toBeUndefined();
      clock.now = START + 120_000;
      await vi.advanceTimersByTimeAsync(60_000);
      expect(removed).toHaveBeenCalledTimes(2);
      await opened.close();
      await vi.advanceTimersByTimeAsync(600_000);
      expect(removed).toHaveBeenCalledTimes(2);
      expect(inner.close).toHaveBeenCalledTimes(1);
    });

    it('removes what has expired from the store it keeps in memory when none is configured', async () => {
      vi.useFakeTimers();
      const clock = { now: START };
      const opened = stores(undefined, {}, clock);
      const wrapped = opened.for('driver/example');
      await wrapped.set('a', { value: 'one', expiresAt: new Date(START + 30_000).toISOString() });
      clock.now = START + 60_000;
      await vi.advanceTimersByTimeAsync(60_000);
      clock.now = START;
      expect(await wrapped.get('a')).toBeUndefined();
      await opened.close();
    });

    for (const [title, inner, env] of [
      ['with a store configured', () => createMemorySessionStore(), { [KEY_VARIABLE]: KEY }],
      ['with no store configured', () => undefined, {}],
    ] as const) {
      it(`gives whoever asked the records it removed under their name, and those under every name to whoever listens for them, ${title}`, async () => {
        const clock = { now: START };
        const opened = open(inner(), env, clock);
        const removed: { key: string; record: { value: string } }[][] = [];
        opened.onSweep(async (under: (name: string) => { key: string; record: { value: string } }[]) => void removed.push(under('activity/example'), under('activity/exam'), under('driver/example')));
        await opened.for('activity/example').set(SESSION, { value: 'one', usedAt: '2026-12-01T07:00:00.000Z' });
        await opened.for('driver/example').set('a:b', { value: 'two', expiresAt: '2026-12-01T07:00:00.000Z' });
        await opened.for('driver/example').set('lasting', { value: 'three' });
        expect(await opened.for('driver/example').deleteLapsed({ expiredBefore: '2026-12-01T08:00:00.000Z', unusedBefore: '2026-12-01T08:00:00.000Z' })).toEqual([{ key: 'a:b', record: { value: 'two', expiresAt: '2026-12-01T07:00:00.000Z' } }]);
        expect(removed).toEqual([[{ key: SESSION, record: { value: 'one', usedAt: '2026-12-01T07:00:00.000Z' } }], [], [{ key: 'a:b', record: { value: 'two', expiresAt: '2026-12-01T07:00:00.000Z' } }]]);
      });
    }

    it('leaves out a record it removed that no key it holds can read', async () => {
      const inner = createMemorySessionStore();
      await open(inner, { [KEY_VARIABLE]: OTHER_KEY }).for('driver/example').set('a', { value: 'one', expiresAt: '2026-12-01T07:00:00.000Z' });
      const later = open(inner).for('driver/example');
      await later.set('b', { value: 'two', expiresAt: '2026-12-01T07:00:00.000Z' });
      expect(await later.deleteLapsed({ expiredBefore: '2026-12-01T08:00:00.000Z' })).toEqual([{ key: 'b', record: { value: 'two', expiresAt: '2026-12-01T07:00:00.000Z' } }]);
    });

    it('logs that a store which does not return the records it removed cannot be used to end sessions', async () => {
      vi.useFakeTimers();
      const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
      const inner = createMemorySessionStore();
      inner.deleteLapsed = (async () => {}) as never;
      const opened = stores(inner);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(logged).toHaveBeenCalledTimes(1);
      expect(String(logged.mock.calls[0]?.[1])).toContain('The session store did not return the records it removed');
      await opened.close();
    });

    it('carries on when the store cannot remove what has expired, and logs the cause', async () => {
      vi.useFakeTimers();
      const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
      const inner = createMemorySessionStore();
      inner.deleteLapsed = async () => {
        throw new Error('The database is down');
      };
      const opened = stores(inner);
      await vi.advanceTimersByTimeAsync(120_000);
      expect(logged).toHaveBeenCalledTimes(2);
      await opened.close();
    });

    it('does not keep the process running for its timer', () => {
      const unref = vi.fn();
      vi.spyOn(globalThis, 'setInterval').mockReturnValue({ unref } as never);
      stores(undefined, {});
      expect(unref).toHaveBeenCalledTimes(1);
    });
  });
});

describe('recording that a session was used', () => {
  const MINUTE = 60_000;

  function activity(inner: SessionStore, clock: { now: number }) {
    const made = stores(inner, undefined, clock, '20m');
    return { made, key: `activity/example:${createHash('sha256').update(SESSION).digest('hex')}`, tracker: createActivity(made, () => clock.now).of('example') };
  }

  it('does not bring back a record that another instance removes while the use is being recorded', async () => {
    const inner = createMemorySessionStore();
    const clock = { now: START };
    const { made, key, tracker } = activity(inner, clock);
    await tracker.begin(SESSION);
    let release = () => {};
    const removing = inner.exclusively(key, async (held) => {
      await new Promise<void>((resolve) => {
        release = resolve;
      });
      await held.delete();
    });
    clock.now += 10 * MINUTE;
    const touching = tracker.touch(SESSION, 0);
    release();
    await Promise.all([removing, touching]);
    expect(await inner.get(key)).toBeUndefined();
    expect(await tracker.live(SESSION)).toBe(false);
    await made.close();
  });

  it('moves the time of last use forward while the record is held by nobody else', async () => {
    const inner = createMemorySessionStore();
    const clock = { now: START };
    const { made, key, tracker } = activity(inner, clock);
    await tracker.begin(SESSION);
    clock.now += 10 * MINUTE;
    await tracker.touch(SESSION, 0);
    expect((await inner.get(key))?.usedAt).toBe(new Date(START + 10 * MINUTE).toISOString());
    await made.close();
  });
});

describe('the session store that a configuration names', () => {
  const STORE = `
const records = new Map();
export function createFilbySessionStore({ options }) {
  return {
    options,
    get: async (key) => records.get(key),
    set: async (key, record) => void records.set(key, record),
    delete: async (key) => void records.delete(key),
    exclusively: async () => ({ held: false }),
    deleteLapsed: async () => [],
  };
}
`;
  const DRIVER = `
export function createFilbyDriver({ sessionStore }) {
  return {
    interfaceVersion: process.env.EXAMPLE_INTERFACE_VERSION,
    capabilities: async () => ({ name: 'Example', signIn: 'PASSWORD' }),
    whoAmI: async () => {
      await sessionStore.set('a', { value: 'the value a driver keeps' });
      return { ok: true, value: { id: 'ada', name: (await sessionStore.get('a')).value } };
    },
  };
}
`;
  const PREPARED = `
export function createFilbySessionStore() {
  return {
    get: async () => undefined,
    set: async () => {},
    delete: async () => {},
    exclusively: async () => ({ held: false }),
    deleteLapsed: async () => [],
    prepare: async () => {
      if (process.env.EXAMPLE_PREPARE === 'fails') throw new Error('the database refused the connection');
      console.log('prepared');
    },
    close: async () => void process.stderr.write('closed\\n'),
  };
}
`;
  let directory: string;

  async function collect(stream: NodeJS.ReadableStream, until = (_: string) => false) {
    let text = '';
    for await (const chunk of stream) {
      text += chunk;
      if (until(text)) break;
    }
    return text;
  }

  function command(file: string, prepare: string) {
    const env = { PATH: process.env.PATH, PORT: '0', [KEY_VARIABLE]: KEY, EXAMPLE_INTERFACE_VERSION: interfaceVersion, EXAMPLE_PREPARE: prepare };
    return spawn(process.execPath, [path.resolve('bin/filby-ui.js'), '--config', file], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  }

  function install(name: string, source: string) {
    const home = path.join(directory, 'node_modules', name);
    fs.mkdirSync(home, { recursive: true });
    fs.writeFileSync(path.join(home, 'package.json'), JSON.stringify({ name, version: '1.0.0', type: 'module', main: 'index.js' }));
    fs.writeFileSync(path.join(home, 'index.js'), source);
  }

  function configuration(file: string, sessions: unknown) {
    const location = path.join(directory, file);
    fs.writeFileSync(location, JSON.stringify({ spaces: [{ name: 'Parks', source: { driver: 'example-driver' }, environments: [{ name: 'Production', url: 'https://filby.example.com', branch: 'main' }] }], sessions }));
    return location;
  }

  beforeAll(() => {
    directory = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'filby-ui-sessions-'));
    install('example-session-store', STORE);
    install('example-driver', DRIVER);
    install('prepared-store', PREPARED);
    install('not-a-store', 'export const createStore = () => ({});\n');
    process.env.EXAMPLE_INTERFACE_VERSION = interfaceVersion;
  });

  afterAll(() => {
    fs.rmSync(directory, { recursive: true });
    delete process.env.EXAMPLE_INTERFACE_VERSION;
  });

  it('is imported from beside the file and paired with its options, and holds what a driver keeps in it, encrypted', async () => {
    const options = await load(configuration('store.json', { store: { package: 'example-session-store', options: { table: 'sessions' } } }));
    expect(options.sessions.store).toEqual({ factory: expect.any(Function), options: { table: 'sessions' } });
    const made = options.sessions.store.factory({ options: {} });
    const ui = createUi({ ...options, sessions: { store: made }, dist: DIST }, { env: { [KEY_VARIABLE]: KEY } });
    expect(await (await ui.fetch(new Request('http://ui.test/drivers/example-driver/user'))).json()).toEqual({ ok: true, value: { id: 'ada', name: 'the value a driver keeps' } });
    const held = await made.get(`driver/example-driver:${createHash('sha256').update('a').digest('hex')}`);
    expect(held.value).toMatch(/^1\.[\w-]+\.[\w-]+\.[\w-]+$/);
    expect(held.value).not.toContain('the value a driver keeps');
    await ui.close();
  });

  it('gives a store with no options an empty object, and keeps the idle timeout beside it', async () => {
    const options = await load(configuration('bare.json', { idleTimeout: '30m', store: { package: 'example-session-store' } }));
    expect(options.sessions).toEqual({ idleTimeout: '30m', store: { factory: expect.any(Function), options: {} } });
  });

  it('stops with the commands that install a package that is missing, and when a package does not export the factory', async () => {
    const missing = configuration('missing.json', { store: { package: '@example/missing-store' } });
    await expect(load(missing)).rejects.toThrow(`The session store '@example/missing-store' is not installed. Install it beside Filby UI with 'npm install @example/missing-store', or add it when starting with npx: npx -p @filby/ui -p @example/missing-store filby-ui --config ${missing}`);
    await expect(load(configuration('other.json', { store: { package: 'not-a-store' } }))).rejects.toThrow("The package 'not-a-store' does not export createFilbySessionStore, so it cannot be loaded as a session store");
  });

  it('is refused when the file gives a store no package, something the store setting does not hold, or an idle timeout that is not a positive duration', async () => {
    await expect(load(configuration('nameless.json', { store: { options: {} } }))).rejects.toThrow("Invalid config: /sessions/store must have required property 'package'");
    await expect(load(configuration('keyed.json', { store: { package: 'example-session-store', key: 'x' } }))).rejects.toThrow("Invalid config: /sessions/store must NOT have additional property 'key'");
    await expect(load(configuration('never.json', { idleTimeout: '0s' }))).rejects.toThrow('Invalid config: /sessions/idleTimeout');
    await expect(load(configuration('unknown.json', { timeout: '10m' }))).rejects.toThrow("Invalid config: /sessions must NOT have additional property 'timeout'");
  });

  it('stops Filby UI from starting when no key is set', async () => {
    const options = await load(configuration('unkeyed.json', { store: { package: 'example-session-store' } }));
    expect(() => createUi({ ...options, dist: DIST }, { env: {} })).toThrow(`A session store is configured, so ${KEY_VARIABLE} must hold the key`);
  });

  it('is prepared before the command listens', async () => {
    const child = command(configuration('prepared.json', { store: { package: 'prepared-store' } }), 'works');
    const stdout = await collect(child.stdout, (text) => text.includes('listening'));
    child.kill();
    await once(child, 'exit');
    expect(stdout).toMatch(/^prepared\nfilby-ui listening on /);
  });

  it.each(['SIGTERM', 'SIGINT'] as const)('is closed, after the command has stopped listening, when the command is stopped with %s', async (signal) => {
    const child = command(configuration('stopped.json', { store: { package: 'prepared-store' } }), 'works');
    const exited = once(child, 'exit');
    const stderr = collect(child.stderr);
    await collect(child.stdout, (text) => text.includes('listening'));
    child.kill(signal);
    expect(await exited).toEqual([0, null]);
    expect(await stderr).toBe('closed\n');
  });

  it('stops the command, which closes the store and does not listen, when it cannot be prepared', async () => {
    const child = command(configuration('unprepared.json', { store: { package: 'prepared-store' } }), 'fails');
    const [stdout, stderr, [code]] = await Promise.all([collect(child.stdout), collect(child.stderr), once(child, 'exit')]);
    expect({ code, stdout, stderr }).toEqual({ code: 1, stdout: '', stderr: 'The session store could not be prepared: the database refused the connection\nclosed\n' });
  });

  it('is ready at once when it needs no preparing, as is Filby UI with no store', async () => {
    const options = await load(configuration('lazy.json', { store: { package: 'example-session-store' } }));
    for (const ui of [createUi({ ...options, dist: DIST }, { env: { [KEY_VARIABLE]: KEY } }), createUi({ spaces: [{ name: 'Parks', environments: [{ name: 'Production', filby: instance() }] }], dist: DIST }, { env: {} })]) {
      await expect(ui.ready()).resolves.toBeUndefined();
      await ui.close();
    }
  });

  it('is not needed, and nor is a key, when the file names none', async () => {
    const ui = createUi({ spaces: [{ name: 'Parks', environments: [{ name: 'Production', filby: instance() }] }], dist: DIST }, { env: {} });
    expect((await ui.fetch(new Request('http://ui.test/config.json'))).status).toBe(200);
    await ui.close();
  });
});
