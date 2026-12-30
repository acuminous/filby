import path from 'node:path';
import { type DriverSetup, type SessionRecord, type SessionStore, createMemorySessionStore, interfaceVersion } from '@filby/driver-interface';
import { describe, expect, it, vi } from 'vitest';

import { createUi } from '../lib/index.js';
import { KEY_VARIABLE } from '../lib/session-stores.js';
import { ADA, PASSWORD, type StubDriver, stubDriver } from './stubDriver.js';
import { instance } from './upstream.js';

type Ui = ReturnType<typeof createUi>;

const DIST = path.resolve('test/fixtures/dist');
const ORIGIN = 'http://ui.test';
const OWN_PAGE = { 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json' };
const COOKIE = 'filby-ui-session-example-repository';
const MINUTE = 60_000;
const START = Date.parse('2026-12-01T09:00:00Z');
const KEY = Buffer.alloc(32, 7).toString('base64');
const NOT_SIGNED_IN = { ok: false, refusal: { reason: 'NOT_SIGNED_IN', message: 'Nobody is signed in' } };

const spaces = [
  { name: 'Parks', source: { driver: '@example/repository' }, environments: [{ name: 'Staging', filby: instance(), branch: 'main' }] },
  { name: 'Demo', environments: [{ name: 'Local', filby: instance() }] },
];

function keeping() {
  const driver = stubDriver(interfaceVersion);
  const stores: SessionStore[] = [];
  const sessions = new Set<string>();
  const drivers = ({ sessionStore }: DriverSetup): StubDriver => {
    const store = sessionStore as SessionStore;
    stores.push(store);
    return {
      ...driver,
      async signIn(request) {
        const result = await driver.signIn(request);
        if (result.ok && result.value.status === 'SIGNED_IN') {
          sessions.add(result.value.session);
          await store.set(result.value.session, { value: `the tokens of ${result.value.session}` });
        }
        return result;
      },
      async signOut(request) {
        await driver.signOut(request);
        await store.delete(request.session);
      },
    };
  };
  const records = async () => (await Promise.all([...sessions].map((session) => stores.at(-1)?.get(session)))).filter((record) => record !== undefined);
  return { driver, drivers, records };
}

function world<Supplied extends StubDriver | ((setup: DriverSetup) => StubDriver) = StubDriver>(sessions?: { idleTimeout?: string; store?: SessionStore }, driver = stubDriver(interfaceVersion) as Supplied, clock = { now: START }) {
  const ui = createUi({ dist: DIST, spaces, drivers: { '@example/repository': driver }, sessions: { idleTimeout: '10m', ...sessions } } as never, { now: () => clock.now, env: { [KEY_VARIABLE]: KEY } });
  return { ui, driver, clock };
}

async function signedIn(ui: Ui) {
  const response = await ui.fetch(new Request(`${ORIGIN}/drivers/example-repository/sign-in`, { method: 'POST', headers: OWN_PAGE, body: JSON.stringify({ userName: ADA.id, password: PASSWORD }) }));
  return (response.headers.get('Set-Cookie') ?? '').split('; ')[0] ?? '';
}

function ask(ui: Ui, route: string, cookie: string, idle?: number) {
  return ui.fetch(new Request(`${ORIGIN}${route}`, { headers: { Cookie: cookie, ...(idle !== undefined && { 'X-Filby-UI-Idle': String(idle) }) } }));
}

async function user(ui: Ui, cookie: string, idle?: number) {
  return (await ask(ui, '/drivers/example-repository/user', cookie, idle)).json();
}

describe('a session that is not used', () => {
  it('lasts twenty minutes when the configuration gives no idle timeout', async () => {
    const clock = { now: START };
    const ui = createUi({ dist: DIST, spaces, drivers: { '@example/repository': stubDriver(interfaceVersion) } } as never, { now: () => clock.now });
    const cookie = await signedIn(ui);
    clock.now = START + 20 * MINUTE - 1;
    expect(await user(ui, cookie)).toEqual({ ok: true, value: ADA });
    clock.now = START + 20 * MINUTE;
    expect(await user(ui, cookie)).toEqual(NOT_SIGNED_IN);
    await ui.close();
  });

  it('lasts for the idle timeout from the sign-in when the browser says nothing of how long the user has been idle', async () => {
    const { ui, clock } = world();
    const cookie = await signedIn(ui);
    clock.now = START + 10 * MINUTE - 1;
    expect(await user(ui, cookie)).toEqual({ ok: true, value: ADA });
    clock.now = START + 10 * MINUTE;
    expect(await user(ui, cookie)).toEqual(NOT_SIGNED_IN);
    await ui.close();
  });

  it('ends after the idle timeout when every request since was made by a page that refreshed by itself', async () => {
    const { ui, clock, driver } = world();
    const cookie = await signedIn(ui);
    for (let minute = 1; minute < 10; minute += 1) {
      clock.now = START + minute * MINUTE;
      expect(await user(ui, cookie, minute * 60)).toEqual({ ok: true, value: ADA });
      expect(await (await ask(ui, '/servers/parks-staging/access', cookie, minute * 60)).json()).toEqual(['READ_CHANGES', 'READ_DRAFTS']);
    }
    clock.now = START + 10 * MINUTE;
    driver.calls.length = 0;
    expect(await (await ask(ui, '/servers/parks-staging/access', cookie, 600)).json()).toEqual(['READ_CHANGES']);
    expect(driver.calls).toEqual([
      { operation: 'signOut', request: { session: 'session 1;=' } },
      { operation: 'access', request: { server: 'parks-staging' } },
    ]);
    const response = await ask(ui, '/drivers/example-repository/user', cookie, 600);
    expect(await response.json()).toEqual(NOT_SIGNED_IN);
    expect(response.headers.get('Set-Cookie')).toBe(`${COOKIE}=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax`);
    await ui.close();
  });

  it('is not revived by a user who comes back after it has ended', async () => {
    const { ui, clock } = world();
    const cookie = await signedIn(ui);
    clock.now = START + 11 * MINUTE;
    expect(await user(ui, cookie, 0)).toEqual(NOT_SIGNED_IN);
    expect(await user(ui, cookie, 0)).toEqual(NOT_SIGNED_IN);
    await ui.close();
  });

  it('ends after a longer idle timeout that the configuration gives', async () => {
    const { ui, clock } = world({ idleTimeout: '1h' });
    const cookie = await signedIn(ui);
    clock.now = START + 59 * MINUTE;
    expect(await user(ui, cookie)).toEqual({ ok: true, value: ADA });
    clock.now = START + 60 * MINUTE;
    expect(await user(ui, cookie)).toEqual(NOT_SIGNED_IN);
    await ui.close();
  });

  it('is refused all the same when the driver fails to sign it out, and the cause is logged', async () => {
    const driver = stubDriver(interfaceVersion);
    const { ui, clock } = world(undefined, driver);
    const cookie = await signedIn(ui);
    driver.signOut = async () => {
      throw new Error('The repository is down');
    };
    clock.now = START + 10 * MINUTE;
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await user(ui, cookie)).toEqual(NOT_SIGNED_IN);
    expect(logged).toHaveBeenCalledTimes(1);
    logged.mockRestore();
    await ui.close();
  });
});

describe('a session that nobody returns to', () => {
  it('is signed out at the driver within a minute of the idle timeout', async () => {
    vi.useFakeTimers();
    try {
      const { ui, clock, driver } = world();
      await signedIn(ui);
      driver.calls.length = 0;
      clock.now = START + 10 * MINUTE;
      await vi.advanceTimersByTimeAsync(MINUTE);
      expect(driver.calls).toEqual([]);
      clock.now = START + 10 * MINUTE + 1;
      await vi.advanceTimersByTimeAsync(MINUTE);
      expect(driver.calls).toEqual([{ operation: 'signOut', request: { session: 'session 1;=' } }]);
      await vi.advanceTimersByTimeAsync(5 * MINUTE);
      expect(driver.calls).toHaveLength(1);
      await ui.close();
    } finally {
      vi.useRealTimers();
    }
  });

  for (const [title, sessions] of [
    ['with a session store configured', () => ({ store: createMemorySessionStore() })],
    ['with no session store configured', () => undefined],
  ] as const) {
    it(`is signed out once, and leaves no record of itself, ${title}`, async () => {
      vi.useFakeTimers();
      try {
        const { driver, drivers, records } = keeping();
        const { ui, clock } = world(sessions(), drivers);
        await signedIn(ui);
        expect(await records()).toEqual([{ value: 'the tokens of session 1;=' }]);
        driver.calls.length = 0;
        clock.now = START + 10 * MINUTE + 1;
        await vi.advanceTimersByTimeAsync(5 * MINUTE);
        expect(driver.calls).toEqual([{ operation: 'signOut', request: { session: 'session 1;=' } }]);
        expect(await records()).toEqual([]);
        await ui.close();
      } finally {
        vi.useRealTimers();
      }
    });
  }

  it('is signed out once by another instance, which leaves no record of it, when the instance that started it has closed', async () => {
    vi.useFakeTimers();
    try {
      const inner = createMemorySessionStore();
      const placed = new Set<string>();
      const store = watched(inner, (key) => placed.add(key));
      const { driver, drivers, records } = keeping();
      const clock = { now: START };
      const first = world({ store }, drivers, clock).ui;
      await signedIn(first);
      await first.close();
      expect(placed.size).toBe(2);
      const second = world({ store }, drivers, clock).ui;
      driver.calls.length = 0;
      clock.now = START + 60 * MINUTE;
      await vi.advanceTimersByTimeAsync(5 * MINUTE);
      expect(driver.calls).toEqual([{ operation: 'signOut', request: { session: 'session 1;=' } }]);
      expect(await records()).toEqual([]);
      expect(await Promise.all([...placed].map((key) => inner.get(key)))).toEqual([undefined, undefined]);
      await second.close();
    } finally {
      vi.useRealTimers();
    }
  });

  it('is signed out by another instance when the user last used it some time after signing in', async () => {
    vi.useFakeTimers();
    try {
      const store = createMemorySessionStore();
      const { driver, drivers, records } = keeping();
      const clock = { now: START };
      const first = world({ store }, drivers, clock).ui;
      const cookie = await signedIn(first);
      clock.now = START + 5 * MINUTE;
      expect(await user(first, cookie, 0)).toEqual({ ok: true, value: ADA });
      await first.close();
      const second = world({ store }, drivers, clock).ui;
      driver.calls.length = 0;
      clock.now = START + 14 * MINUTE;
      await vi.advanceTimersByTimeAsync(MINUTE);
      expect(driver.calls).toEqual([]);
      clock.now = START + 15 * MINUTE + 1;
      await vi.advanceTimersByTimeAsync(MINUTE);
      expect(driver.calls).toEqual([{ operation: 'signOut', request: { session: 'session 1;=' } }]);
      expect(await records()).toEqual([]);
      await second.close();
    } finally {
      vi.useRealTimers();
    }
  });

  it('is signed out once when two instances look for sessions that have ended at the same moment', async () => {
    vi.useFakeTimers();
    try {
      const store = createMemorySessionStore();
      const { driver, drivers, records } = keeping();
      const clock = { now: START };
      const [first, second] = [world({ store }, drivers, clock).ui, world({ store }, drivers, clock).ui];
      await signedIn(first);
      driver.calls.length = 0;
      clock.now = START + 10 * MINUTE + 1;
      await vi.advanceTimersByTimeAsync(5 * MINUTE);
      expect(driver.calls).toEqual([{ operation: 'signOut', request: { session: 'session 1;=' } }]);
      expect(await records()).toEqual([]);
      await Promise.all([first.close(), second.close()]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('is signed out though the driver could not sign out another that ended with it, and the cause is logged', async () => {
    vi.useFakeTimers();
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      const { driver, drivers } = keeping();
      const { ui, clock } = world(undefined, drivers);
      await signedIn(ui);
      await signedIn(ui);
      const { signOut } = driver;
      driver.signOut = async (request) => {
        await signOut(request);
        if (request.session === 'session 1;=') throw new Error('The repository is down');
      };
      driver.calls.length = 0;
      clock.now = START + 10 * MINUTE + 1;
      await vi.advanceTimersByTimeAsync(MINUTE);
      expect(driver.calls.map(({ request }) => request)).toEqual(expect.arrayContaining([{ session: 'session 1;=' }, { session: 'session 2;=' }]));
      expect(driver.calls).toHaveLength(2);
      expect(logged).toHaveBeenCalledTimes(1);
      await ui.close();
    } finally {
      logged.mockRestore();
      vi.useRealTimers();
    }
  });

  it('is left alone while the user keeps it alive on another instance', async () => {
    vi.useFakeTimers();
    try {
      const store = createMemorySessionStore();
      const driver = stubDriver(interfaceVersion);
      const clock = { now: START };
      const [first, second] = [world({ store }, driver, clock).ui, world({ store }, driver, clock).ui];
      const cookie = await signedIn(first);
      clock.now = START + 9 * MINUTE;
      expect(await user(second, cookie, 0)).toEqual({ ok: true, value: ADA });
      driver.calls.length = 0;
      clock.now = START + 11 * MINUTE;
      await vi.advanceTimersByTimeAsync(MINUTE);
      expect(driver.calls).toEqual([]);
      expect(await user(first, cookie)).toEqual({ ok: true, value: ADA });
      await Promise.all([first.close(), second.close()]);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('a session that the user keeps using', () => {
  it('stays alive while the user acts within each idle timeout, whichever page the request came from', async () => {
    const { ui, clock } = world();
    const cookie = await signedIn(ui);
    for (let minute = 9; minute <= 90; minute += 9) {
      clock.now = START + minute * MINUTE;
      const route = minute % 2 === 0 ? '/drivers/example-repository/user' : '/config.json';
      expect((await ask(ui, route, cookie, 0)).status).toBe(200);
    }
    expect(await user(ui, cookie)).toEqual({ ok: true, value: ADA });
    clock.now = START + 100 * MINUTE;
    expect(await user(ui, cookie)).toEqual(NOT_SIGNED_IN);
    await ui.close();
  });

  it('ends the idle timeout after the user last acted, however often the page refreshed by itself since', async () => {
    const { ui, clock } = world();
    const cookie = await signedIn(ui);
    clock.now = START + 8 * MINUTE;
    expect(await user(ui, cookie, 180)).toEqual({ ok: true, value: ADA });
    clock.now = START + 15 * MINUTE - 1;
    expect(await user(ui, cookie, 600)).toEqual({ ok: true, value: ADA });
    clock.now = START + 15 * MINUTE;
    expect(await user(ui, cookie, 600)).toEqual(NOT_SIGNED_IN);
    await ui.close();
  });

  it('ignores an idle time that is not a whole number of seconds', async () => {
    const { ui, clock } = world();
    const cookie = await signedIn(ui);
    clock.now = START + 9 * MINUTE;
    for (const idle of ['-5', '1.5', 'soon', '']) await ui.fetch(new Request(`${ORIGIN}/drivers/example-repository/user`, { headers: { Cookie: cookie, 'X-Filby-UI-Idle': idle } }));
    clock.now = START + 10 * MINUTE;
    expect(await user(ui, cookie)).toEqual(NOT_SIGNED_IN);
    await ui.close();
  });

  it('writes to the store at most once for each tenth of the idle timeout, and reads it no more often for pages that need no session', async () => {
    const inner = createMemorySessionStore();
    let written = 0;
    let read = 0;
    const store: SessionStore = {
      ...watched(inner, () => {
        written += 1;
      }),
      get(key) {
        read += 1;
        return inner.get(key);
      },
    };
    const { exclusively } = store;
    store.exclusively = (key, work) => {
      read += 1;
      return exclusively(key, work);
    };
    const { ui, clock } = world({ store });
    const cookie = await signedIn(ui);
    expect(written).toBe(1);
    read = 0;
    for (let second = 10; second <= 300; second += 10) {
      clock.now = START + second * 1000;
      await ask(ui, '/config.json', cookie, 0);
    }
    expect(written).toBe(6);
    expect(read).toBe(5);
    clock.now = START + 300_000 + 10 * MINUTE - 1;
    expect(await user(ui, cookie)).toEqual({ ok: true, value: ADA });
    await ui.close();
  });
});

function watched(inner: SessionStore, wrote: (key: string, record: SessionRecord) => void): SessionStore {
  return {
    ...inner,
    set(key, record) {
      wrote(key, record);
      return inner.set(key, record);
    },
    exclusively: (key, work) =>
      inner.exclusively(key, (held) =>
        work({
          ...held,
          set(next) {
            wrote(key, next);
            return held.set(next);
          },
        }),
      ),
  };
}

describe('a session that outlives a restart of Filby UI', () => {
  function restarting(idleTimeout: string) {
    const inner = createMemorySessionStore();
    const used: (string | undefined)[] = [];
    const store = watched(inner, (key, record) => {
      if (key.startsWith('activity/')) used.push(record.usedAt);
    });
    const driver = stubDriver(interfaceVersion);
    const clock = { now: START };
    const start = (timeout: string) => world({ store, idleTimeout: timeout }, driver, clock).ui;
    return { clock, driver, used, start, ui: start(idleTimeout) };
  }

  it('is refused at once, and signed out at the driver, when it has been idle for longer than a shorter idle timeout that the restart brought', async () => {
    const { clock, driver, start, ui } = restarting('20m');
    const cookie = await signedIn(ui);
    clock.now = START + 6 * MINUTE;
    expect(await user(ui, cookie)).toEqual({ ok: true, value: ADA });
    await ui.close();
    const restarted = start('5m');
    driver.calls.length = 0;
    expect(await user(restarted, cookie, 0)).toEqual(NOT_SIGNED_IN);
    expect(driver.calls).toEqual([
      { operation: 'signOut', request: { session: 'session 1;=' } },
      { operation: 'whoAmI', request: {} },
    ]);
    await restarted.close();
  });

  it('carries on under a shorter idle timeout while it has been idle for less than that', async () => {
    const { clock, start, ui } = restarting('20m');
    const cookie = await signedIn(ui);
    clock.now = START + 4 * MINUTE;
    await ui.close();
    const restarted = start('5m');
    expect(await user(restarted, cookie)).toEqual({ ok: true, value: ADA });
    clock.now = START + 5 * MINUTE;
    expect(await user(restarted, cookie)).toEqual(NOT_SIGNED_IN);
    await restarted.close();
  });

  it('follows a longer idle timeout that the restart brought while the store still holds its record', async () => {
    const { clock, start, ui } = restarting('5m');
    const cookie = await signedIn(ui);
    clock.now = START + 6 * MINUTE;
    await ui.close();
    const restarted = start('20m');
    expect(await user(restarted, cookie)).toEqual({ ok: true, value: ADA });
    clock.now = START + 20 * MINUTE;
    expect(await user(restarted, cookie)).toEqual(NOT_SIGNED_IN);
    await restarted.close();
  });

  it('is not revived by a longer idle timeout once its record has been removed', async () => {
    vi.useFakeTimers();
    try {
      const { clock, driver, start, ui } = restarting('5m');
      const cookie = await signedIn(ui);
      clock.now = START + 6 * MINUTE;
      await vi.advanceTimersByTimeAsync(MINUTE);
      await ui.close();
      const restarted = start('20m');
      expect(await user(restarted, cookie, 0)).toEqual(NOT_SIGNED_IN);
      expect(driver.calls.at(-1)).toEqual({ operation: 'whoAmI', request: {} });
      await restarted.close();
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps the time it was last used, which requests that a page makes by itself do not move', async () => {
    const { clock, used, ui } = restarting('10m');
    const cookie = await signedIn(ui);
    for (let minute = 1; minute < 10; minute += 1) {
      clock.now = START + minute * MINUTE;
      expect(await user(ui, cookie, minute * 60)).toEqual({ ok: true, value: ADA });
    }
    expect(used).toEqual(['2026-12-01T09:00:00.000Z']);
    expect(await user(ui, cookie, 120)).toEqual({ ok: true, value: ADA });
    expect(used).toEqual(['2026-12-01T09:00:00.000Z', '2026-12-01T09:07:00.000Z']);
    await ui.close();
  });
});

describe('two instances of Filby UI that share a session store', () => {
  function pair() {
    const store = createMemorySessionStore();
    const driver = stubDriver(interfaceVersion);
    const clock = { now: START };
    return { clock, driver, store, first: world({ store }, driver, clock).ui, second: world({ store }, driver, clock).ui };
  }

  it('each keep alive a session that the user uses on the other, and both end it the idle timeout after the last use', async () => {
    const { clock, first, second } = pair();
    const cookie = await signedIn(first);
    clock.now = START + 6 * MINUTE;
    expect(await user(second, cookie, 0)).toEqual({ ok: true, value: ADA });
    clock.now = START + 12 * MINUTE;
    expect(await user(first, cookie, 0)).toEqual({ ok: true, value: ADA });
    clock.now = START + 22 * MINUTE - 1;
    expect(await user(second, cookie, 600)).toEqual({ ok: true, value: ADA });
    clock.now = START + 22 * MINUTE;
    expect(await user(second, cookie, 600)).toEqual(NOT_SIGNED_IN);
    expect(await user(first, cookie, 600)).toEqual(NOT_SIGNED_IN);
    await Promise.all([first.close(), second.close()]);
  });

  it('each refuse a session once the user has signed out on the other', async () => {
    const { driver, first, second } = pair();
    const cookie = await signedIn(first);
    expect(await user(second, cookie)).toEqual({ ok: true, value: ADA });
    await first.fetch(new Request(`${ORIGIN}/drivers/example-repository/sign-out`, { method: 'POST', headers: { ...OWN_PAGE, Cookie: cookie }, body: '{}' }));
    driver.calls.length = 0;
    expect(await user(second, cookie, 0)).toEqual(NOT_SIGNED_IN);
    expect(driver.calls.at(-1)).toEqual({ operation: 'whoAmI', request: {} });
    await Promise.all([first.close(), second.close()]);
  });

  it('keep nothing in the store that names the session', async () => {
    const inner = createMemorySessionStore();
    const kept: string[] = [];
    const store: SessionStore = {
      ...inner,
      set(key, record) {
        kept.push(key, record.value);
        return inner.set(key, record);
      },
    };
    const { ui } = world({ store });
    await signedIn(ui);
    expect(kept).toHaveLength(2);
    for (const text of kept) expect(text).not.toContain('session 1');
    expect(kept[0]).toMatch(/^activity\/example-repository:[0-9a-f]{64}$/);
    await ui.close();
  });
});
