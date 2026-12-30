import { describe, expect, it } from 'vitest';

import { type Owner, SHAPE, type Shelf, type Work, type WorkStore, createStash, expiryOf, indexedDbStore } from '../../src/workbook/stash';
import { memoryStore } from './memoryStore';

const ROSE: Owner = { scope: '', server: 'park-db-staging', driver: 'in-memory', user: 'rose' };
const THURSDAY = new Date(2027, 2, 25, 17, 30).getTime();

function work(rows = 1, edited = THURSDAY): Work {
  const changed = Array.from({ length: rows }, (_, index) => ({ key: [`P${index}`], cells: { name: 'Typed' } }));
  return { shape: SHAPE, edited, date: '2027-06-01', time: '00:00', zone: 'Europe/London', description: 'Prices', active: 'Park@1', tabs: [{ name: 'Park', version: 1, kept: { base: 8, work: { changed, deleted: [], added: [] } } }] };
}

function clock(time = THURSDAY) {
  const held = { time };
  return { now: () => held.time, set: (next: Date) => (held.time = next.getTime()) };
}

function shelfOf(items = new Map<string, string>()): Shelf & { items: Map<string, string> } {
  return {
    items,
    get length() {
      return items.size;
    },
    key: (index) => [...items.keys()][index] ?? null,
    getItem: (name) => items.get(name) ?? null,
    setItem: (name, value) => void items.set(name, value),
    removeItem: (name) => void items.delete(name),
  };
}

function refusing(): WorkStore {
  const refuse = async () => {
    throw new Error('The browser keeps nothing');
  };
  return { get: refuse, put: refuse, delete: refuse, entries: refuse };
}

describe('how long work is kept', () => {
  it('keeps work left on the Thursday before Easter until the Tuesday ends', () => {
    expect(new Date(expiryOf(THURSDAY))).toEqual(new Date(2027, 2, 31));
  });

  it('counts from the day of the last edit, whatever the time of day', () => {
    expect(expiryOf(new Date(2027, 2, 25, 0, 0).getTime())).toBe(expiryOf(new Date(2027, 2, 25, 23, 59).getTime()));
  });

  it('gives back work until the fifth day after the last edit has ended, and clears it then', async () => {
    const time = clock();
    const store = memoryStore();
    const stash = createStash(store, time.now);
    await stash.write(ROSE, work());
    time.set(new Date(2027, 2, 30, 23, 59));
    expect(await stash.read(ROSE)).toMatchObject(work());
    time.set(new Date(2027, 2, 31, 0, 0));
    expect(await stash.read(ROSE)).toBeUndefined();
    expect(await store.entries()).toEqual([]);
  });

  it('clears the expired work of every user when it sweeps, and leaves the rest', async () => {
    const time = clock();
    const store = memoryStore();
    const stash = createStash(store, time.now);
    await stash.write(ROSE, work());
    await stash.write({ ...ROSE, user: 'donna' }, work(1, new Date(2027, 2, 28, 9).getTime()));
    time.set(new Date(2027, 2, 31, 8));
    await stash.sweep();
    expect((await store.entries()).map(({ key }) => key[3])).toEqual(['donna']);
  });
});

describe('whose work it is', () => {
  it('gives work back only to the user, driver, server and base path it was stored for', async () => {
    const stash = createStash(memoryStore(), clock().now);
    await stash.write(ROSE, work());
    expect(await stash.read({ ...ROSE, user: 'donna' })).toBeUndefined();
    expect(await stash.read({ ...ROSE, driver: 'github' })).toBeUndefined();
    expect(await stash.read({ ...ROSE, server: 'park-db-production' })).toBeUndefined();
    expect(await stash.read({ ...ROSE, scope: '/filby' })).toBeUndefined();
    expect(await stash.read(ROSE)).toMatchObject(work());
  });

  it('counts the changed rows a user has stored for each server of a driver', async () => {
    const stash = createStash(memoryStore(), clock().now);
    await stash.write(ROSE, work(3));
    await stash.write({ ...ROSE, server: 'vat-staging' }, work(2));
    await stash.write({ ...ROSE, user: 'donna' }, work(7));
    await stash.write({ ...ROSE, driver: 'github' }, work(11));
    expect([...(await stash.rows(ROSE))]).toEqual([
      ['park-db-staging', 3],
      ['vat-staging', 2],
    ]);
  });

  it('clears everything a user has stored through a driver, and nothing else', async () => {
    const store = memoryStore();
    const stash = createStash(store, clock().now);
    await stash.write(ROSE, work());
    await stash.write({ ...ROSE, server: 'vat-staging' }, work());
    await stash.write({ ...ROSE, user: 'donna' }, work());
    await stash.write({ ...ROSE, driver: 'github' }, work());
    await stash.clearAll(ROSE);
    expect((await store.entries()).map(({ key }) => key.slice(1))).toEqual([
      ['park-db-staging', 'in-memory', 'donna'],
      ['park-db-staging', 'github', 'rose'],
    ]);
  });
});

describe('what is written', () => {
  it('replaces the stored work whole, so the last write wins', async () => {
    const stash = createStash(memoryStore(), clock().now);
    await Promise.all([stash.write(ROSE, work(1)), stash.write(ROSE, work(4)), stash.write(ROSE, work(2))]);
    expect(await stash.read(ROSE)).toMatchObject(work(2));
  });

  it('clears after a write that was asked for first', async () => {
    const stash = createStash(memoryStore(), clock().now);
    const written = stash.write(ROSE, work());
    await stash.clear(ROSE);
    await written;
    expect(await stash.read(ROSE)).toBeUndefined();
  });

  it.each([
    ['an older shape', { ...work(), stored: THURSDAY, shape: SHAPE - 1 }],
    ['no time of the last edit', { ...work(), stored: THURSDAY, edited: undefined }],
    ['something else', 'workbook'],
  ])('clears stored work with %s without giving it back', async (_, value) => {
    const store = memoryStore();
    await store.put(['', ROSE.server, ROSE.driver, ROSE.user], value);
    const stash = createStash(store, clock().now);
    expect(await stash.read(ROSE)).toBeUndefined();
    expect(await store.entries()).toEqual([]);
  });
});

describe('work parked as the page is left', () => {
  const setup = async () => {
    const [time, store, shelf] = [clock(), memoryStore(), shelfOf()];
    const stash = createStash(store, time.now, shelf);
    await stash.sweep();
    return { time, store, shelf, stash, other: createStash(store, time.now, shelf) };
  };

  it('is given back by the next read, and moved out of where it was parked', async () => {
    const { stash, other, store, shelf } = await setup();
    await stash.write(ROSE, work(1));
    stash.park(ROSE, work(2));
    expect([...shelf.items.keys()]).toEqual(['filby-ui:workbook:["","park-db-staging","in-memory","rose"]']);
    expect(await other.read(ROSE)).toMatchObject(work(2));
    expect(shelf.items.size).toBe(0);
    expect(await store.entries()).toMatchObject([{ value: work(2) }]);
  });

  it('is dropped by the write that follows it', async () => {
    const { stash, shelf } = await setup();
    stash.park(ROSE, work(2));
    await stash.write(ROSE, work(3));
    expect(shelf.items.size).toBe(0);
    expect(await stash.read(ROSE)).toMatchObject(work(3));
  });

  it('gives way to work that another tab stored later', async () => {
    const [store, shelf] = [memoryStore(), shelfOf()];
    const [left, later] = [createStash(store, clock().now, shelf), createStash(store, clock(THURSDAY + 1000).now, shelf)];
    await left.sweep();
    left.park(ROSE, work(2));
    const [parked] = [...shelf.items];
    await later.write(ROSE, work(4));
    expect(shelf.items.size).toBe(0);
    shelf.items.set(...(parked as [string, string]));
    expect(await later.read(ROSE)).toMatchObject(work(4));
    expect(shelf.items.size).toBe(0);
  });

  it('clears the stored work when the workbook had been discarded and the page was left before that was stored', async () => {
    const { stash, other, store, shelf } = await setup();
    await stash.write(ROSE, work(1));
    const [record] = await store.entries();
    const cleared = stash.clear(ROSE);
    stash.park(ROSE, undefined);
    await cleared;
    expect(shelf.items.size).toBe(1);
    await store.put(['', ROSE.server, ROSE.driver, ROSE.user], record?.value);
    expect(await other.read(ROSE)).toBeUndefined();
    expect(await store.entries()).toEqual([]);
    expect(shelf.items.size).toBe(0);
  });

  it('counts towards the rows a user would lose', async () => {
    const { stash, other } = await setup();
    stash.park(ROSE, work(6));
    expect([...(await other.rows(ROSE))]).toEqual([['park-db-staging', 6]]);
  });

  it('is cleared with the rest of what a user has stored through a driver', async () => {
    const { stash, other, shelf } = await setup();
    stash.park(ROSE, work(1));
    stash.park({ ...ROSE, user: 'donna' }, work(1));
    await other.clearAll(ROSE);
    expect([...shelf.items.keys()]).toEqual(['filby-ui:workbook:["","park-db-staging","in-memory","donna"]']);
    expect(await other.read(ROSE)).toBeUndefined();
  });

  it('is cleared by the sweep once it has expired, whoever left it', async () => {
    const { stash, other, store, shelf, time } = await setup();
    stash.park(ROSE, work(1));
    stash.park({ ...ROSE, user: 'donna' }, work(1, new Date(2027, 2, 28, 9).getTime()));
    time.set(new Date(2027, 2, 31, 8));
    await other.sweep();
    expect(shelf.items.size).toBe(0);
    expect((await store.entries()).map(({ key }) => key[3])).toEqual(['donna']);
  });

  it('is thrown away when it cannot be read', async () => {
    const { other, shelf } = await setup();
    shelf.items.set('filby-ui:workbook:["","park-db-staging","in-memory","rose"]', '{');
    shelf.items.set('filby-ui:workbook:rose', JSON.stringify({ stored: THURSDAY, work: work(1) }));
    shelf.items.set('filby-ui:menu-collapsed', 'true');
    expect(await other.read(ROSE)).toBeUndefined();
    expect([...shelf.items.keys()]).toEqual(['filby-ui:menu-collapsed']);
  });

  it('is not parked when the browser refuses, and nothing else is disturbed', async () => {
    const refuse = () => {
      throw new Error('The quota has been exceeded');
    };
    const store = memoryStore();
    const stash = createStash(store, clock().now, { ...shelfOf(), setItem: refuse, getItem: refuse, key: refuse });
    await stash.write(ROSE, work(1));
    stash.park(ROSE, work(2));
    await stash.clear({ ...ROSE, user: 'donna' });
    expect(await stash.read(ROSE)).toMatchObject(work(1));
  });

  it('is not parked when nothing is stored at all', () => {
    const shelf = shelfOf();
    createStash(undefined, clock().now, shelf).park(ROSE, work(1));
    expect(shelf.items.size).toBe(0);
  });

  it('is not parked while the store refuses every request', async () => {
    const shelf = shelfOf();
    const stash = createStash(refusing(), clock().now, shelf);
    await stash.sweep();
    stash.park(ROSE, work(1));
    expect(shelf.items.size).toBe(0);
  });
});

describe('a sign-out chosen as the page is left', () => {
  const setup = async () => {
    const [time, store, shelf] = [clock(), memoryStore(), shelfOf()];
    const stash = createStash(store, time.now, shelf);
    await stash.write(ROSE, work());
    await stash.write({ ...ROSE, server: 'vat-staging' }, work());
    await stash.write({ ...ROSE, user: 'donna' }, work());
    return { time, store, shelf, stash, next: () => createStash(store, clock(THURSDAY + 1000).now, shelf) };
  };
  const servers = async (store: WorkStore) => (await store.entries()).map(({ key }) => key.slice(1).join(' '));

  it('clears what she had stored and parked when a page is next opened, although the page went before it was cleared', async () => {
    const { store, shelf, stash, next } = await setup();
    stash.park(ROSE, work(4));
    stash.leave(ROSE);
    await next().sweep();
    expect(await servers(store)).toEqual(['park-db-staging in-memory donna']);
    expect(shelf.items.size).toBe(0);
  });

  it('leaves work she stores after signing in again', async () => {
    const { store, stash, next } = await setup();
    stash.leave(ROSE);
    const later = next();
    await later.write(ROSE, work(2));
    expect(await later.read(ROSE)).toMatchObject(work(2));
    expect(await servers(store)).toEqual(['park-db-staging in-memory rose', 'park-db-staging in-memory donna']);
  });

  it('clears nothing when she was not signed out after all', async () => {
    const { store, shelf, stash, next } = await setup();
    stash.leave(ROSE);
    stash.stay(ROSE);
    await next().sweep();
    expect(await servers(store)).toHaveLength(3);
    expect(shelf.items.size).toBe(0);
  });

  it('is forgotten once everything of hers has been cleared', async () => {
    const { shelf, stash } = await setup();
    stash.leave(ROSE);
    await stash.clearAll(ROSE);
    expect(shelf.items.size).toBe(0);
  });
});

describe('a browser that keeps nothing', () => {
  it('stores nothing and gives nothing back when there is no store', async () => {
    const stash = createStash(undefined);
    expect(stash.enabled).toBe(false);
    await stash.write(ROSE, work());
    await stash.sweep();
    await stash.clearAll(ROSE);
    expect(await stash.read(ROSE)).toBeUndefined();
    expect(await stash.rows(ROSE)).toEqual(new Map());
  });

  it('carries on when the store refuses every request', async () => {
    const stash = createStash(refusing());
    await stash.write(ROSE, work());
    await stash.clear(ROSE);
    await stash.clearAll(ROSE);
    await stash.sweep();
    expect(await stash.read(ROSE)).toBeUndefined();
    expect(await stash.rows(ROSE)).toEqual(new Map());
  });

  it('has no store when the browser has no IndexedDB, or refuses to say', () => {
    expect(indexedDbStore(() => undefined)).toBeUndefined();
    expect(
      indexedDbStore(() => {
        throw new Error('The operation is insecure');
      }),
    ).toBeUndefined();
  });

  it.each([
    [
      'throws when the database is opened',
      () => {
        throw new Error('The operation is insecure');
      },
    ],
    [
      'fails to open the database',
      () => {
        const request = { error: new Error('A mutation operation was attempted on a database that did not allow mutations') } as unknown as IDBOpenDBRequest;
        queueMicrotask(() => request.onerror?.(new Event('error')));
        return request;
      },
    ],
    [
      'is blocked from opening the database',
      () => {
        const request = {} as unknown as IDBOpenDBRequest;
        queueMicrotask(() => request.onblocked?.(new Event('blocked') as IDBVersionChangeEvent));
        return request;
      },
    ],
  ])('gives nothing back when IndexedDB %s', async (_, open) => {
    const stash = createStash(indexedDbStore(() => ({ open }) as unknown as IDBFactory));
    await stash.write(ROSE, work());
    expect(await stash.read(ROSE)).toBeUndefined();
  });
});
