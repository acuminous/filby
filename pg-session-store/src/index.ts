import type { Exclusive, HeldSessionRecord, SessionRecord, SessionStore, SessionStoreFactory } from '@filby/driver-interface';
import pg from 'pg';

export type FactoryOptions = {
  host?: string;
  port?: number;
  database?: string;
  user?: string;
  table?: string;
  pool?: PoolOptions;
};

export type PoolOptions = {
  max?: number;
  idleTimeoutMillis?: number;
  connectionTimeoutMillis?: number;
};

export const PASSWORD_VARIABLE = 'FILBY_PG_SESSION_STORE_PASSWORD';

export type Environment = {
  password?: string;
  pool?: pg.Pool;
};

export type PgSessionStore = SessionStore & { prepare(): Promise<void>; close(): Promise<void> };

type Row = { value: string; expires_at: Date | null; used_at: Date | null };

const DEFAULT_TABLE = 'filby_ui_session';
const DEFAULT_CONNECTION_TIMEOUT = 10000;
const LOCK_NOT_AVAILABLE = '55P03';
const known = ['host', 'port', 'database', 'user', 'table', 'pool'];
const pooling: Record<keyof PoolOptions, number> = { max: 1, idleTimeoutMillis: 0, connectionTimeoutMillis: 0 };
const secrets = /secret|token|private|password|connectionstring/i;

function invalid(message: string): never {
  throw new Error(`The configuration of the PostgreSQL session store is not valid: ${message}`);
}

function sized(pool: unknown): PoolOptions {
  if (pool === undefined) return {};
  if (typeof pool !== 'object' || pool === null || Array.isArray(pool)) invalid('pool must be an object');
  for (const [name, value] of Object.entries(pool)) {
    const least = pooling[name as keyof PoolOptions];
    if (!Object.hasOwn(pooling, name)) invalid(`pool holds '${name}', which the store does not read`);
    if (!Number.isInteger(value) || value < least) invalid(`pool.${name} must be a whole number, ${least} or more`);
  }
  return pool;
}

function configure(options: unknown): { table: string; connection: pg.PoolConfig } {
  if (typeof options !== 'object' || options === null || Array.isArray(options)) invalid('the options must be an object');
  for (const key of Object.keys(options)) {
    if (secrets.test(key)) invalid(`the options hold '${key}'. Give the password in the ${PASSWORD_VARIABLE} environment variable, or in PGPASSWORD, and not in a configuration file`);
    if (!known.includes(key)) invalid(`the options hold '${key}', which the store does not read`);
  }
  const { host, port, database, user, table = DEFAULT_TABLE, pool } = options as FactoryOptions;
  for (const [name, value] of Object.entries({ host, database, user })) if (value !== undefined && (typeof value !== 'string' || value.trim() === '')) invalid(`${name} must be text`);
  if (port !== undefined && (!Number.isInteger(port) || port < 1 || port > 65535)) invalid('port must be a whole number from 1 to 65535');
  if (typeof table !== 'string' || !/^[a-z_][a-z0-9_]{0,62}$/.test(table)) invalid('table must be a name in lower case letters, digits and underscores that does not start with a digit');
  return { table, connection: { ...(host !== undefined && { host }), ...(port !== undefined && { port }), ...(database !== undefined && { database }), ...(user !== undefined && { user }), connectionTimeoutMillis: DEFAULT_CONNECTION_TIMEOUT, ...sized(pool) } };
}

function toRecord({ value, expires_at, used_at }: Row): SessionRecord {
  return { value, ...(expires_at !== null && { expiresAt: expires_at.toISOString() }), ...(used_at !== null && { usedAt: used_at.toISOString() }) };
}

function toDate(time: string | undefined): Date | null {
  return time === undefined ? null : new Date(time);
}

type Connected = (error: Error | null) => void;

class IsoDateClient extends pg.Client {
  override connect(): Promise<pg.Client>;
  override connect(callback: Connected): void;
  override connect(callback?: Connected): Promise<pg.Client> | undefined {
    if (!callback) {
      return new Promise((resolve, reject) => {
        this.connect((error) => (error ? reject(error) : resolve(this)));
      });
    }
    super.connect((error: Error | null) => {
      if (error) return callback(error);
      this.query('SET datestyle = ISO', (failure) => {
        if (!failure) return callback(null);
        this.end(() => callback(failure));
      });
    });
    return undefined;
  }
}

export function createSessionStore(options: FactoryOptions = {}, environment: Environment = {}): PgSessionStore {
  const { table, connection } = configure(options);
  const pool = environment.pool ?? new pg.Pool({ ...connection, ...(typeof environment.password === 'string' && environment.password.trim() !== '' && { password: environment.password }), Client: IsoDateClient }).on('error', (error) => console.error('The PostgreSQL session store lost a connection', error));
  let prepared: Promise<void> | undefined;

  async function prepare() {
    const client = await pool.connect();
    try {
      await client.query('SELECT pg_advisory_lock(hashtext($1))', [table]);
      try {
        await client.query(`CREATE TABLE IF NOT EXISTS ${table} (key TEXT PRIMARY KEY, value TEXT NOT NULL, expires_at TIMESTAMPTZ, used_at TIMESTAMPTZ)`);
        await client.query(`CREATE INDEX IF NOT EXISTS ${table}_expires_at ON ${table} (expires_at)`);
        await client.query(`CREATE INDEX IF NOT EXISTS ${table}_used_at ON ${table} (used_at)`);
      } finally {
        await client.query('SELECT pg_advisory_unlock(hashtext($1))', [table]);
      }
    } finally {
      client.release();
    }
  }

  function ready(): Promise<void> {
    prepared ??= prepare().catch((error) => {
      prepared = undefined;
      throw error;
    });
    return prepared;
  }

  async function get(key: string): Promise<SessionRecord | undefined> {
    await ready();
    const { rows } = await pool.query<Row>(`SELECT value, expires_at, used_at FROM ${table} WHERE key = $1`, [key]);
    return rows[0] && toRecord(rows[0]);
  }

  async function left(key: string): Promise<SessionRecord | undefined> {
    const { rows } = await pool.query<Row>(`SELECT value, expires_at, used_at FROM ${table} WHERE key = $1 FOR SHARE`, [key]);
    return rows[0] && toRecord(rows[0]);
  }

  async function hold(client: pg.PoolClient, key: string): Promise<Row | undefined | 'HELD'> {
    try {
      const { rows } = await client.query<Row>(`SELECT value, expires_at, used_at FROM ${table} WHERE key = $1 FOR UPDATE NOWAIT`, [key]);
      return rows[0];
    } catch (error) {
      if ((error as { code?: string }).code === LOCK_NOT_AVAILABLE) return 'HELD';
      throw error;
    }
  }

  async function exclusively<Value>(key: string, work: (held: HeldSessionRecord) => Promise<Value>): Promise<Exclusive<Value>> {
    await ready();
    const outcome = await attempt(key, work);
    if (outcome !== 'HELD') return outcome;
    const record = await left(key);
    return { held: false, ...(record && { record }) };
  }

  async function attempt<Value>(key: string, work: (held: HeldSessionRecord) => Promise<Value>): Promise<Exclusive<Value> | 'HELD'> {
    const client = await pool.connect();
    let broken: Error | undefined;
    try {
      await client.query('BEGIN');
      const row = await hold(client, key);
      if (row === undefined || row === 'HELD') {
        await client.query('ROLLBACK');
        return row ?? { held: false };
      }
      const value = await work({
        record: toRecord(row),
        async set(next) {
          await client.query(`UPDATE ${table} SET value = $2, expires_at = $3, used_at = $4 WHERE key = $1`, [key, next.value, toDate(next.expiresAt), toDate(next.usedAt)]);
        },
        async delete() {
          await client.query(`DELETE FROM ${table} WHERE key = $1`, [key]);
        },
      });
      await client.query('COMMIT');
      return { held: true, value };
    } catch (error) {
      await client.query('ROLLBACK').catch((failure: Error) => {
        broken = failure;
      });
      throw error;
    } finally {
      client.release(broken);
    }
  }

  return {
    get,
    exclusively,
    prepare: ready,

    async set(key, record) {
      await ready();
      await pool.query(`INSERT INTO ${table} (key, value, expires_at, used_at) VALUES ($1, $2, $3, $4) ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, expires_at = EXCLUDED.expires_at, used_at = EXCLUDED.used_at`, [key, record.value, toDate(record.expiresAt), toDate(record.usedAt)]);
    },

    async delete(key) {
      await ready();
      await pool.query(`DELETE FROM ${table} WHERE key = $1`, [key]);
    },

    async deleteLapsed({ expiredBefore, unusedBefore }) {
      await ready();
      const { rows } = await pool.query<Row & { key: string }>(`DELETE FROM ${table} WHERE key IN (SELECT key FROM ${table} WHERE expires_at < $1 OR used_at < $2 FOR UPDATE SKIP LOCKED) RETURNING key, value, expires_at, used_at`, [toDate(expiredBefore), toDate(unusedBefore)]);
      return rows.map((row) => ({ key: row.key, record: toRecord(row) }));
    },

    async close() {
      if (!environment.pool) await pool.end();
    },
  };
}

export const createFilbySessionStore: SessionStoreFactory<FactoryOptions> = ({ options }) => createSessionStore(options, { password: process.env[PASSWORD_VARIABLE] });
