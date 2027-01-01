import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { strictEqual as eq, deepStrictEqual as deq, match, rejects } from 'node:assert';
import { describe, it, before, beforeEach, after } from 'node:test';
import { Client } from 'pg';

import { Filby } from '../index.js';

const run = promisify(execFile);
const cli = path.resolve('bin/filby.js');
const server = { user: 'fby_test', password: 'fby_test' };
const migrateDatabase = `${process.env.PGDATABASE || 'fby_test'}_migrate`;
const database = { ...server, database: migrateDatabase };
const usage = /^Usage: filby <validate\|preview> \[--config <file>\]\n {7}filby migrate --config <file>\n {7}filby export --config <file> --projection <name@version> --out <file>$/m;

describe('Migrate', () => {

  let directory;
  let migrations;

  before(() => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'filby-migrate-'));
  });

  beforeEach(async () => {
    await execute(server.user, `DROP DATABASE IF EXISTS ${migrateDatabase} WITH (FORCE)`);
    await execute(server.user, `CREATE DATABASE ${migrateDatabase}`);
    migrations = fs.mkdtempSync(path.join(directory, 'migrations-'));
  });

  after(async () => {
    await execute(server.user, `DROP DATABASE IF EXISTS ${migrateDatabase} WITH (FORCE)`);
    fs.rmSync(directory, { recursive: true, force: true });
  });

  describe('init({ migrate: false })', () => {

    it('rejects naming the first Filby migration when the database has never been migrated', async () => {
      writeMigration('001.add-park.yaml', addEntity('Park'));

      await rejects(() => withFilby((filby) => filby.init({ migrate: false })), (err) => {
        eq(err.message, "Migration '001.create-fby-entity-relations.sql' in namespace 'filby' has not been applied");
        return true;
      });
      eq(await tableExists('fby_entity'), false);
    });

    it('rejects naming the first pending application migration without applying it', async () => {
      writeMigration('001.add-park.yaml', addEntity('Park'));
      await withFilby((filby) => filby.init());
      writeMigration('002.add-season.yaml', addEntity('Season'));
      writeMigration('003.add-rate.yaml', addEntity('Rate'));

      await rejects(() => withFilby((filby) => filby.init({ migrate: false })), (err) => {
        eq(err.message, "Migration '002.add-season.yaml' in namespace 'default' has not been applied");
        return true;
      });
      deq(await getEntityNames(), ['Park']);
    });

    it('starts when every migration has been applied, while another process holds the migration lock', async () => {
      writeMigration('001.add-park.yaml', addEntity('Park'));
      await withFilby((filby) => filby.init());

      const holder = new Client(database);
      await holder.connect();
      try {
        await holder.query('SELECT pg_advisory_lock($1)', [Filby.MIGRATION_LOCK_KEY]);
        await withFilby(async (filby) => {
          await filby.init({ migrate: false });
          deq(await filby.getProjections(), []);
        });
      } finally {
        await holder.end();
      }
    });

    it('ignores applied migrations that have no file and migrations that are not audited', async () => {
      writeMigration('001.add-park.yaml', addEntity('Park'));
      writeMigration('002.add-season.yaml', addEntity('Season'));
      await withFilby((filby) => filby.init());
      fs.rmSync(path.join(migrations, '002.add-season.yaml'));

      const unaudited = fs.mkdtempSync(path.join(directory, 'unaudited-'));
      fs.writeFileSync(path.join(unaudited, '.marvrc'), JSON.stringify({ namespace: 'unaudited', directives: { audit: false } }));
      fs.writeFileSync(path.join(unaudited, '001.add-rate.yaml'), addEntity('Rate'));

      await withFilby((filby) => filby.init({ migrate: false }), { migrations: [migrations, unaudited] });
      deq(await getEntityNames(), ['Park', 'Season']);
    });
  });

  describe('SQL migrations', () => {

    it('refuses a pending SQL migration by name, after applying the migrations before it', async () => {
      writeMigration('001.add-park.yaml', addEntity('Park'));
      writeMigration('002.add-season.sql', 'SELECT 1;');
      writeMigration('003.add-rate.yaml', addEntity('Rate'));

      await rejects(() => withFilby((filby) => filby.init()), (err) => {
        eq(err.message, '002.add-season.sql: Filby does not apply SQL migrations from your migrations directories. Rewrite it as a YAML or JSON migration, or run it with another tool');
        return true;
      });
      deq(await getEntityNames(), ['Park']);
    });

    it('does not read a SQL migration that has already been applied', async () => {
      writeMigration('001.add-park.yaml', addEntity('Park'));
      await withFilby((filby) => filby.init());
      fs.renameSync(path.join(migrations, '001.add-park.yaml'), path.join(migrations, '001.add-park.sql'));
      writeMigration('002.add-season.yaml', addEntity('Season'));

      await withFilby((filby) => filby.init());

      deq(await getEntityNames(), ['Park', 'Season']);
      await withFilby((filby) => filby.init({ migrate: false }));
    });

    it('exits 1 from filby migrate and names the SQL migration', async () => {
      writeMigration('001.add-park.sql', 'SELECT 1;');
      const { code, stderr } = await fails(['migrate', '--config', writeConfig()]);
      eq(code, 1);
      eq(stderr, '001.add-park.sql: Filby does not apply SQL migrations from your migrations directories. Rewrite it as a YAML or JSON migration, or run it with another tool\n');
    });
  });

  describe('filby migrate', () => {

    it('applies outstanding migrations and exits', async () => {
      writeMigration('001.add-park.yaml', addEntity('Park'));
      const { stdout, stderr } = await run(process.execPath, [cli, 'migrate', '--config', writeConfig()]);
      eq(stdout, '');
      eq(stderr, '');

      writeMigration('002.add-season.yaml', addEntity('Season'));
      await run(process.execPath, [cli, 'migrate', '--config', writeConfig()]);

      deq(await getEntityNames(), ['Park', 'Season']);
      await withFilby((filby) => filby.init({ migrate: false }));
    });

    it('applies migrations from a directory configured with the address its files can be read at', async () => {
      writeMigration('001.add-park.yaml', addEntity('Park'));
      await run(process.execPath, [cli, 'migrate', '--config', writeConfig({ migrations: [{ path: migrations, url: 'https://github.com/acme/refdata/blob/main/migrations' }] })]);

      deq(await getEntityNames(), ['Park']);
    });

    it('exits 1 and reports a migrations address that is not http or https', async () => {
      const { code, stderr } = await fails(['migrate', '--config', writeConfig({ migrations: [{ path: migrations, url: 'migrations' }] })]);
      eq(code, 1);
      match(stderr, /^Invalid config: \/migrations\/0\/url must be an http:\/\/ or https:\/\/ address$/m);
    });

    it('exits 1 and reports a migration that fails', async () => {
      writeMigration('001.broken.yaml', [addEntity('Park'), '- operation: ADD_PROJECTION', '  name: Wombats', '  dependencies:', '    - entity: Park@1', '  query: SELECT * FROM wombat'].join('\n'));
      const { code, stderr } = await fails(['migrate', '--config', writeConfig()]);
      eq(code, 1);
      match(stderr, /relation "wombat" does not exist/);
    });

    it('rejects an unreadable config', async () => {
      const { code, stderr } = await fails(['migrate', '--config', path.join(directory, 'missing.json')]);
      eq(code, 1);
      match(stderr, /^Cannot read config '.*missing\.json': ENOENT/m);
    });

    it('rejects a missing --config', async () => {
      const { code, stderr } = await fails(['migrate']);
      eq(code, 1);
      match(stderr, /^Missing option '--config'$/m);
      match(stderr, usage);
    });
  });

  function writeMigration(filename, script) {
    fs.writeFileSync(path.join(migrations, filename), script);
  }

  function writeConfig(config = {}) {
    const file = path.join(directory, 'filby.json');
    fs.writeFileSync(file, JSON.stringify({ database, migrations: [migrations], ...config }));
    return file;
  }

  async function withFilby(fn, config = {}) {
    const filby = new Filby({ database, migrations: [migrations], ...config });
    try {
      return await fn(filby);
    } finally {
      await filby.stop();
    }
  }

  async function getEntityNames() {
    const { rows } = await execute(migrateDatabase, 'SELECT name FROM fby_entity ORDER BY id');
    return rows.map(({ name }) => name);
  }

  async function tableExists(name) {
    const { rows: [{ exists }] } = await execute(migrateDatabase, 'SELECT to_regclass($1) IS NOT NULL AS exists', [name]);
    return exists;
  }

  async function fails(args) {
    try {
      await run(process.execPath, [cli, ...args]);
    } catch (err) {
      return err;
    }
    throw new Error('Expected the command to fail');
  }
});

function addEntity(name) {
  return ['- operation: ADD_ENTITY', `  name: ${name}`, '  fields:', '    - name: code', '      type: TEXT', '  identified_by:', '    - code'].join('\n');
}

async function execute(name, sql, values) {
  const client = new Client({ ...server, database: name });
  await client.connect();
  try {
    return await client.query(sql, values);
  } finally {
    await client.end();
  }
}
