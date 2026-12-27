import parseDuration from 'parse-duration';

export const IDLE_HEADER = 'X-Filby-UI-Idle';

const DEFAULT_IDLE_TIMEOUT = '10m';
const WRITES_PER_TIMEOUT = 10;
const REMEMBERED = 1000;

export function createActivity(stores, { idleTimeout = DEFAULT_IDLE_TIMEOUT } = {}, now = Date.now) {
  const limit = parseDuration(idleTimeout);
  const step = limit / WRITES_PER_TIMEOUT;
  const tracked = new Map();

  function of(id) {
    if (!tracked.has(id)) tracked.set(id, track(stores.for(`activity/${id}`)));
    return tracked.get(id);
  }

  function track(store) {
    const written = new Map();

    async function write(session, expiry) {
      await store.set(session, { value: '', expiresAt: new Date(expiry).toISOString() });
      remember(session, expiry);
    }

    function remember(session, expiry) {
      if (written.size >= REMEMBERED) for (const [key, held] of written) if (held <= now()) written.delete(key);
      written.set(session, expiry);
    }

    return {
      begin: (session) => write(session, now() + limit),

      async live(session) {
        return (await store.get(session)) !== undefined;
      },

      async touch(session, idle) {
        const expiry = now() - idle + limit;
        const last = written.get(session);
        if (expiry <= now() || (last !== undefined && expiry - last < step)) return;
        const record = await store.get(session);
        if (!record) return void written.delete(session);
        const held = Date.parse(record.expiresAt);
        if (expiry - held >= step) await write(session, expiry);
        else remember(session, held);
      },

      async lapsed() {
        const gone = [];
        for (const [session, expiry] of written) {
          if (expiry > now()) continue;
          written.delete(session);
          if (!(await store.get(session))) gone.push(session);
        }
        return gone;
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
