import path from 'node:path';

import marvPgDriver from 'marv-pg-driver';

import { renderMigration } from './render-migration.js';

export const FILBY_MIGRATIONS = path.join(import.meta.dirname, '..', '..', 'migrations');

export function marvFilbyDriver(config) {
  const pgDriver = marvPgDriver({ connection: config.database });

  function getMigrations(cb) {
    pgDriver.getMigrations((err, migrations) => {
      if (err) return cb(err);
      cb(null, migrations.map(hideUserChecksum));
    });
  }

  function hideUserChecksum(migration) {
    return migration.namespace === 'filby' ? migration : { ...migration, checksum: null };
  }

  function runMigration(migration, cb) {
    if (migration.directory === FILBY_MIGRATIONS) return pgDriver.runMigration(migration, cb);
    let script;
    try {
      script = renderMigration(migration, { csv: config.csv });
    } catch (err) {
      return cb(err);
    }
    pgDriver.runMigration({ ...migration, script }, cb);
  }

  return { ...pgDriver, getMigrations, runMigration };
}
