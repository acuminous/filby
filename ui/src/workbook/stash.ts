import type { Reference } from '../types';
import type { StoredSheet } from './sheet';

export const SHAPE = 2;
export const DAYS_KEPT = 5;

const DATABASE = 'filby-ui';
const RECORDS = 'workbooks';
const PARKED = 'filby-ui:workbook:';
const LEFT = 'filby-ui:workbook-left:';

export type Holder = { scope: string; driver: string; user: string };

export type Owner = Holder & { server: string };

export type Kept = { base: number | null; work: StoredSheet };

export type StoredTab = Reference & { kept?: Kept };

export type Work = { shape: number; edited: number; date: string; time: string; zone: string; description: string; endDate?: string; endTime?: string; active: string | undefined; tabs: StoredTab[] };

export type StoredWorkbook = Work & { stored: number };

export type Key = [scope: string, server: string, driver: string, user: string];

export type Entry = { key: Key; value: unknown };

export type WorkStore = {
  get: (key: Key) => Promise<unknown>;
  put: (key: Key, value: unknown) => Promise<void>;
  delete: (key: Key) => Promise<void>;
  entries: () => Promise<Entry[]>;
};

export type Shelf = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;

export type Stash = {
  enabled: boolean;
  now: () => number;
  read: (owner: Owner) => Promise<StoredWorkbook | undefined>;
  write: (owner: Owner, work: Work) => Promise<void>;
  park: (owner: Owner, work: Work | undefined) => void;
  clear: (owner: Owner) => Promise<void>;
  clearAll: (holder: Holder) => Promise<void>;
  leave: (holder: Holder) => void;
  stay: (holder: Holder) => void;
  rows: (holder: Holder) => Promise<Map<string, number>>;
  sweep: () => Promise<void>;
};

type Parked = { name: string; key: Key | undefined; stored: number; work: Work | null };

export function expiryOf(edited: number) {
  const day = new Date(edited);
  return new Date(day.getFullYear(), day.getMonth(), day.getDate() + DAYS_KEPT + 1).getTime();
}

export function rowsIn({ changed, deleted, added }: StoredSheet) {
  return changed.length + deleted.length + added.length;
}

export function createStash(store: WorkStore | undefined, now: () => number = () => Date.now(), shelf: Shelf | undefined = localShelf()): Stash {
  let last: Promise<unknown> = Promise.resolve();
  let stamped = 0;
  let working = false;
  const queued = <T>(act: (store: WorkStore) => Promise<T>, otherwise: T): Promise<T> => {
    if (!store) return Promise.resolve(otherwise);
    const next = last
      .then(() => act(store))
      .then(
        (result) => {
          working = true;
          return result;
        },
        () => {
          working = false;
          return otherwise;
        },
      );
    last = next;
    return next;
  };
  const stamp = () => {
    stamped = Math.max(now(), stamped + 1);
    return stamped;
  };
  const keyOf = ({ scope, server, driver, user }: Owner): Key => [scope, server, driver, user];
  const nameOf = (key: Key) => `${PARKED}${JSON.stringify(key)}`;
  const leftBy = ({ scope, driver, user }: Holder) => `${LEFT}${JSON.stringify([scope, driver, user])}`;
  const current = (value: unknown): value is StoredWorkbook => isStored(value) && now() < expiryOf(value.edited);
  const heldBy = ({ scope, driver, user }: Holder, key: Key) => key[0] === scope && key[2] === driver && key[3] === user;

  const named = (prefix: string) => {
    try {
      return Array.from({ length: shelf?.length ?? 0 }, (_, index) => shelf?.key(index)).filter((name) => name?.startsWith(prefix)) as string[];
    } catch {
      return [];
    }
  };
  const parked = (): Parked[] => named(PARKED).map((name) => read(name));
  const departures = () =>
    named(LEFT).map((name) => {
      try {
        const [scope, driver, user] = JSON.parse(name.slice(LEFT.length));
        return { name, holder: { scope, driver, user }, stored: Number(JSON.parse(shelf?.getItem(name) ?? '')) };
      } catch {
        return { name, holder: undefined, stored: 0 };
      }
    });
  const forget = (name: string) => {
    try {
      shelf?.removeItem(name);
    } catch {}
  };
  const read = (name: string): Parked => {
    try {
      const key = JSON.parse(name.slice(PARKED.length));
      const { stored, work } = JSON.parse(shelf?.getItem(name) ?? '');
      return { name, key: Array.isArray(key) && typeof stored === 'number' ? (key as Key) : undefined, stored, work: work ?? null };
    } catch {
      return { name, key: undefined, stored: 0, work: null };
    }
  };
  const unpark = (key: Key, upTo = Number.POSITIVE_INFINITY) => {
    try {
      if (shelf?.getItem(nameOf(key)) != null && read(nameOf(key)).stored <= upTo) shelf.removeItem(nameOf(key));
    } catch {}
  };
  const adopt = async (records: WorkStore) => {
    for (const left of departures()) {
      const before = (key: Key | undefined, stored: number) => key !== undefined && left.holder !== undefined && heldBy(left.holder, key) && !(stored > left.stored);
      for (const { key, value } of await records.entries()) if (before(key, isStored(value) ? value.stored : 0)) await records.delete(key);
      for (const { name, key, stored } of parked()) if (before(key, stored)) forget(name);
      forget(left.name);
    }
    for (const { name, key, stored, work } of parked()) {
      const held = key && (await records.get(key));
      const newer = key && !(isStored(held) && held.stored > stored);
      if (newer && work) await records.put(key, { ...work, stored });
      if (newer && !work) await records.delete(key);
      forget(name);
    }
  };

  return {
    enabled: store !== undefined,
    now,
    read: (owner) =>
      queued(async (records) => {
        await adopt(records);
        const value = await records.get(keyOf(owner));
        if (isStored(value)) stamped = Math.max(stamped, value.stored);
        if (current(value)) return value;
        if (value !== undefined) await records.delete(keyOf(owner));
        return undefined;
      }, undefined),
    write: (owner, work) => {
      const stored = stamp();
      return queued(async (records) => {
        await records.put(keyOf(owner), { ...work, stored });
        unpark(keyOf(owner), stored);
      }, undefined);
    },
    park: (owner, work) => {
      if (!working) return;
      try {
        shelf?.setItem(nameOf(keyOf(owner)), JSON.stringify({ stored: stamp(), work: work ?? null }));
      } catch {}
    },
    clear: (owner) => {
      const stored = stamp();
      return queued(async (records) => {
        unpark(keyOf(owner), stored);
        await records.delete(keyOf(owner));
      }, undefined);
    },
    clearAll: (holder) =>
      queued(async (records) => {
        for (const { key } of parked()) if (key && heldBy(holder, key)) unpark(key);
        for (const { key } of await records.entries()) if (heldBy(holder, key)) await records.delete(key);
        forget(leftBy(holder));
      }, undefined),
    leave: (holder) => {
      if (!working) return;
      try {
        shelf?.setItem(leftBy(holder), JSON.stringify(stamp()));
      } catch {}
    },
    stay: (holder) => forget(leftBy(holder)),
    rows: (holder) =>
      queued(async (records) => {
        await adopt(records);
        const rows = new Map<string, number>();
        for (const { key, value } of await records.entries()) {
          if (heldBy(holder, key) && current(value)) rows.set(key[1], value.tabs.reduce((sum, { kept }) => sum + (kept ? rowsIn(kept.work) : 0), 0));
        }
        return rows;
      }, new Map<string, number>()),
    sweep: () =>
      queued(async (records) => {
        await adopt(records);
        for (const { key, value } of await records.entries()) if (!current(value)) await records.delete(key);
      }, undefined),
  };
}

export function indexedDbStore(find: () => IDBFactory | undefined = () => globalThis.indexedDB): WorkStore | undefined {
  let factory: IDBFactory | undefined;
  try {
    factory = find();
  } catch {}
  if (!factory) return undefined;
  const opener = factory;
  let opened: Promise<IDBDatabase> | undefined;
  const open = () => {
    const opening = new Promise<IDBDatabase>((resolve, reject) => {
      const request = opener.open(DATABASE, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(RECORDS);
      request.onblocked = () => reject(new Error('The database is blocked'));
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const database = request.result;
        const forget = () => {
          if (opened === opening) opened = undefined;
        };
        database.onversionchange = () => {
          database.close();
          forget();
        };
        database.onclose = forget;
        resolve(database);
      };
    });
    opened = opening;
    opening.catch(() => {
      if (opened === opening) opened = undefined;
    });
    return opening;
  };
  const within = async <T>(mode: IDBTransactionMode, act: (records: IDBObjectStore) => () => T): Promise<T> => {
    const database = await (opened ?? open());
    return new Promise<T>((resolve, reject) => {
      const transaction = database.transaction(RECORDS, mode);
      const result = act(transaction.objectStore(RECORDS));
      if (mode === 'readwrite') transaction.commit?.();
      transaction.oncomplete = () => resolve(result());
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  };
  return {
    get: (key) =>
      within('readonly', (records) => {
        const request = records.get(key);
        return () => request.result as unknown;
      }),
    put: (key, value) =>
      within('readwrite', (records) => {
        records.put(value, key);
        return () => undefined;
      }),
    delete: (key) =>
      within('readwrite', (records) => {
        records.delete(key);
        return () => undefined;
      }),
    entries: () =>
      within('readonly', (records) => {
        const keys = records.getAllKeys();
        const values = records.getAll();
        return () => keys.result.map((key, index) => ({ key: key as Key, value: values.result[index] as unknown }));
      }),
  };
}

function localShelf(): Shelf | undefined {
  try {
    return globalThis.localStorage;
  } catch {
    return undefined;
  }
}

function isStored(value: unknown): value is StoredWorkbook {
  if (typeof value !== 'object' || value === null) return false;
  const { shape, edited, stored, tabs } = value as Partial<StoredWorkbook>;
  return shape === SHAPE && typeof edited === 'number' && typeof stored === 'number' && Array.isArray(tabs);
}
