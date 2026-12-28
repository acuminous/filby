import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

import { createMemorySessionStore } from '@filby/driver-interface';
import parseDuration from 'parse-duration';

export const KEY_VARIABLE = 'FILBY_UI_SESSION_KEY';
export const PREVIOUS_KEY_VARIABLE = 'FILBY_UI_SESSION_KEY_PREVIOUS';
export const SWEEP_INTERVAL = 60000;
export const DEFAULT_IDLE_TIMEOUT = '20m';

const OPERATIONS = ['get', 'set', 'delete', 'exclusively', 'deleteLapsed'];
const VERSION = '1';
const GONE = Symbol('gone');

export function createSessionStores(sessions, { env = process.env, now = Date.now } = {}) {
  const { store: supplied, idleTimeout = DEFAULT_IDLE_TIMEOUT } = sessions ?? {};
  const idleLimit = parseDuration(idleTimeout);
  const at = (time) => new Date(time).toISOString();
  const keys = supplied === undefined ? undefined : readKeys(env);
  const inner = supplied === undefined ? createMemorySessionStore() : build(supplied);
  const swept = [];
  const sweep = async () => {
    await inner.deleteLapsed({ expiredBefore: at(now()), unusedBefore: at(now() - idleLimit) }).catch((err) => console.error('The session store could not remove its expired records', err));
    for (const each of swept) await each().catch((err) => console.error('The sessions that ended could not be signed out', err));
  };
  const timer = setInterval(sweep, SWEEP_INTERVAL);
  timer.unref();
  return {
    idleLimit,
    onSweep: (each) => swept.push(each),
    for: (name) => expiring(keys ? encrypting(inner, keys, name) : prefixed(inner, name), now, idleLimit),
    async ready() {
      if (typeof inner.prepare === 'function') await inner.prepare();
    },
    async close() {
      clearInterval(timer);
      if (typeof inner.close === 'function') await inner.close();
    },
  };
}

function build(supplied) {
  const store = isStore(supplied) ? supplied : create(supplied);
  if (!isStore(store)) throw new Error('The factory of the session store did not return a session store');
  return store;
}

function create(supplied) {
  const { factory, options = {} } = typeof supplied === 'function' ? { factory: supplied } : supplied;
  if (typeof factory !== 'function') throw new Error('The session store was given options and no factory');
  return factory({ options });
}

function isStore(value) {
  return typeof value === 'object' && value !== null && OPERATIONS.every((operation) => typeof value[operation] === 'function');
}

function readKeys(env) {
  if (!env[KEY_VARIABLE]) throw new Error(`A session store is configured, so ${KEY_VARIABLE} must hold the key that encrypts what Filby UI keeps in it. Generate one with 'openssl rand -base64 32'`);
  return [KEY_VARIABLE, PREVIOUS_KEY_VARIABLE].filter((variable) => env[variable]).map((variable) => toKey(variable, env[variable]));
}

function toKey(variable, text) {
  const key = /^[A-Za-z0-9+/]{43}=$/.test(text.trim()) ? Buffer.from(text.trim(), 'base64') : Buffer.alloc(0);
  if (key.length !== 32) throw new Error(`${variable} must be 32 bytes in base64, such as 'openssl rand -base64 32' gives`);
  return key;
}

function encrypt(key, place, text) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(Buffer.from(place));
  const sealed = Buffer.concat([cipher.update(text, 'utf8'), cipher.final()]);
  return [VERSION, iv, cipher.getAuthTag(), sealed].map((part) => (typeof part === 'string' ? part : part.toString('base64url'))).join('.');
}

function decrypt(keys, place, text) {
  const [version, iv, tag, sealed, ...rest] = String(text).split('.');
  if (version !== VERSION || sealed === undefined || rest.length > 0) return undefined;
  for (const key of keys) {
    try {
      const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'));
      decipher.setAAD(Buffer.from(place));
      decipher.setAuthTag(Buffer.from(tag, 'base64url'));
      return Buffer.concat([decipher.update(Buffer.from(sealed, 'base64url')), decipher.final()]).toString('utf8');
    } catch {}
  }
  return undefined;
}

function prefixed(inner, name) {
  const place = (key) => `${name}:${key}`;
  return {
    get: (key) => inner.get(place(key)),
    set: (key, record) => inner.set(place(key), record),
    delete: (key) => inner.delete(place(key)),
    exclusively: (key, work) => inner.exclusively(place(key), work),
    deleteLapsed: (cutOffs) => inner.deleteLapsed(cutOffs),
  };
}

function encrypting(inner, keys, name) {
  const [current] = keys;
  const place = (key) => `${name}:${createHash('sha256').update(key).digest('hex')}`;
  const seal = (placed, record) => ({ ...record, value: encrypt(current, placed, record.value) });
  const open = (placed, record) => {
    const value = record && decrypt(keys, placed, record.value);
    return value === undefined ? undefined : { ...record, value };
  };
  return {
    async get(key) {
      const placed = place(key);
      return open(placed, await inner.get(placed));
    },
    set(key, record) {
      const placed = place(key);
      return inner.set(placed, seal(placed, record));
    },
    delete: (key) => inner.delete(place(key)),
    async exclusively(key, work) {
      const placed = place(key);
      const outcome = await inner.exclusively(placed, async (held) => {
        const record = open(placed, held.record);
        if (!record) {
          await held.delete();
          return GONE;
        }
        return work({ record, set: (next) => held.set(seal(placed, next)), delete: () => held.delete() });
      });
      if (outcome.held) return outcome.value === GONE ? { held: false } : outcome;
      const record = open(placed, outcome.record);
      return { held: false, ...(record && { record }) };
    },
    deleteLapsed: (cutOffs) => inner.deleteLapsed(cutOffs),
  };
}

function expiring(inner, now, idleLimit) {
  const isLive = ({ expiresAt, usedAt }) => (expiresAt === undefined || Date.parse(expiresAt) > now()) && (usedAt === undefined || Date.parse(usedAt) + idleLimit > now());
  const lasting = (record) => (record && isLive(record) ? record : undefined);
  return {
    async get(key) {
      return lasting(await inner.get(key));
    },
    set: (key, record) => inner.set(key, record),
    delete: (key) => inner.delete(key),
    async exclusively(key, work) {
      const outcome = await inner.exclusively(key, async (held) => {
        if (lasting(held.record)) return work(held);
        await held.delete();
        return GONE;
      });
      if (outcome.held) return outcome.value === GONE ? { held: false } : outcome;
      const record = lasting(outcome.record);
      return { held: false, ...(record && { record }) };
    },
    deleteLapsed: (cutOffs) => inner.deleteLapsed(cutOffs),
  };
}
