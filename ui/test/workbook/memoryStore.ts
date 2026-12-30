import type { Entry, WorkStore } from '../../src/workbook/stash';

export function memoryStore(): WorkStore {
  const records = new Map<string, Entry>();
  return {
    get: async (key) => structuredClone(records.get(JSON.stringify(key))?.value),
    put: async (key, value) => {
      records.set(JSON.stringify(key), structuredClone({ key, value }));
    },
    delete: async (key) => {
      records.delete(JSON.stringify(key));
    },
    entries: async () => structuredClone([...records.values()]),
  };
}
