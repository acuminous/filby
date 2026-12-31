import marvPgDriver from 'marv-pg-driver';

import { renderMigration } from './render-migration.js';

export function marvFilbyDriver(config) {
  const pgDriver = marvPgDriver({ connection: config.database });

  function connect(cb) {
    pgDriver.connect((err) => {
      if (!err) return cb();
      pgDriver.disconnect(() => cb(err));
    });
  }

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
    let script;
    try {
      script = renderMigration(migration, { csvRowLimit: config.csvRowLimit, csvByteLimit: config.csvByteLimit });
    } catch (err) {
      return cb(err);
    }
    pgDriver.runMigration({ ...migration, script }, cb);
  }

  return { ...pgDriver, connect, getMigrations, runMigration };
}
