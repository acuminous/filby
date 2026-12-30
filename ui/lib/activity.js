export const IDLE_HEADER = 'X-Filby-UI-Idle';

export const WRITES_PER_TIMEOUT = 10;
const REMEMBERED = 1000;

export function createActivity(stores, now = Date.now) {
  const limit = stores.idleLimit;
  const step = limit / WRITES_PER_TIMEOUT;
  const tracked = new Map();
  const isOver = (used) => used + limit <= now();

  function of(id) {
    if (!tracked.has(id)) tracked.set(id, track(`activity/${id}`));
    return tracked.get(id);
  }

  function track(name) {
    const store = stores.for(name);
    const written = new Map();

    async function write(session, used) {
      await store.set(session, { value: session, usedAt: new Date(used).toISOString() });
      remember(session, used);
    }

    function remember(session, used) {
      if (written.size >= REMEMBERED) for (const [key, held] of written) if (isOver(held)) written.delete(key);
      written.set(session, used);
    }

    return {
      begin: (session) => write(session, now()),

      async live(session) {
        return (await store.get(session)) !== undefined;
      },

      async touch(session, idle) {
        const used = now() - idle;
        const last = written.get(session);
        if (isOver(used) || (last !== undefined && used - last < step)) return;
        const outcome = await store.exclusively(session, async (held) => {
          const kept = Date.parse(held.record.usedAt);
          if (used - kept < step) return kept;
          await held.set({ value: session, usedAt: new Date(used).toISOString() });
          return used;
        });
        const kept = outcome.held ? outcome.value : outcome.record && Date.parse(outcome.record.usedAt);
        if (kept === undefined) written.delete(session);
        else remember(session, kept);
      },

      lapsed(removed) {
        const sessions = removed(name).map(({ record }) => record.value);
        for (const session of sessions) written.delete(session);
        return sessions;
      },

      async end(session) {
        written.delete(session);
        await store.delete(session);
      },
    };
  }

  return { of };
}

export function idleOf(request) {
  const text = request.headers.get(IDLE_HEADER);
  return text !== null && /^\d{1,9}$/.test(text) ? Number(text) * 1000 : undefined;
}
