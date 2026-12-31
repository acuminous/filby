import path from 'node:path';
import { promisify } from 'node:util';

import marvPgDriver from 'marv-pg-driver';

import { checkMigration, renderMigrationStatements } from './render-migration.js';

export const FILBY_MIGRATIONS = path.join(import.meta.dirname, '..', '..', 'migrations');

export function marvFilbyDriver(config) {
  const pgDriver = marvPgDriver({ connection: config.database });
  const run = promisify(pgDriver.runMigration);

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
    runStatements(migration).then(() => cb(), cb);
  }

  async function runStatements(migration) {
    const limits = { csv: config.csv };
    checkMigration(migration, limits);
    let script;
    for (const statement of renderMigrationStatements(migration, limits)) {
      if (script !== undefined) await run({ ...migration, script, directives: { ...migration.directives, audit: 'false' } });
      script = statement;
    }
    await run({ ...migration, script });
  }

  return { ...pgDriver, getMigrations, runMigration };
}
