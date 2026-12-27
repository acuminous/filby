import type { SessionRecord, SessionStore } from './interface.js';

export function createMemorySessionStore(): SessionStore {
  const records = new Map<string, SessionRecord>();
  const holders = new Map<string, Promise<void>>();

  function read(key: string): SessionRecord | undefined {
    const record = records.get(key);
    return record && { ...record };
  }

  async function released(key: string) {
    for (let holder = holders.get(key); holder; holder = holders.get(key)) await holder;
  }

  return {
    async get(key) {
      return read(key);
    },

    async set(key, record) {
      await released(key);
      records.set(key, { ...record });
    },

    async delete(key) {
      await released(key);
      records.delete(key);
    },

    async exclusively(key, work) {
      if (holders.has(key)) {
        await released(key);
        const left = read(key);
        return { held: false, ...(left && { record: left }) };
      }
      const record = read(key);
      if (!record) return { held: false };
      let change = () => {};
      const working = (async () => {
        const value = await work({
          record,
          async set(next) {
            change = () => records.set(key, { ...next });
          },
          async delete() {
            change = () => records.delete(key);
          },
        });
        change();
        return value;
      })();
      const holder = working
        .then(
          () => {},
          () => {},
        )
        .then(() => {
          holders.delete(key);
        });
      holders.set(key, holder);
      return { held: true, value: await working };
    },

    async deleteExpired(before) {
      const limit = Date.parse(before);
      for (const [key, { expiresAt }] of records) if (expiresAt !== undefined && Date.parse(expiresAt) < limit && !holders.has(key)) records.delete(key);
    },
  };
}
