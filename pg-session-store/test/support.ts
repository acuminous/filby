import pg from 'pg';

export const connection = { host: 'localhost', port: 5432, user: 'fby_test', database: process.env.PGDATABASE ?? 'fby_test' };

export const PASSWORD = 'fby_test';

export function createPool(): pg.Pool {
  return new pg.Pool({ ...connection, password: PASSWORD });
}
