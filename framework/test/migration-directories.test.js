import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { deepEqual as deq } from 'node:assert';
import { describe, it, before, beforeEach, after } from 'node:test';

import { Filby } from '../index.js';
import TestFilby from './TestFilby.js';

const database = { user: 'fby_test', password: 'fby_test' };

describe('Migration Directories', () => {

  let filby;
  const directories = [];

  before(async () => {
    filby = new TestFilby({
      nukeCustomObjects: async (tx) => {
        await tx.query('DROP TABLE IF EXISTS yml_v1');
        await tx.query('DROP FUNCTION IF EXISTS get_yml_v1_aggregate');
        await tx.query('DROP TABLE IF EXISTS csv_v1');
        await tx.query('DROP FUNCTION IF EXISTS get_csv_v1_aggregate');
        await tx.query('DROP TABLE IF EXISTS default_v1');
        await tx.query('DROP FUNCTION IF EXISTS get_default_v1_aggregate');
        await tx.query('DROP TABLE IF EXISTS first_v1');
        await tx.query('DROP FUNCTION IF EXISTS get_first_v1_aggregate');
        await tx.query('DROP TABLE IF EXISTS second_v1');
        await tx.query('DROP FUNCTION IF EXISTS get_second_v1_aggregate');
        await tx.query('DROP TABLE IF EXISTS alpha_v1');
        await tx.query('DROP FUNCTION IF EXISTS get_alpha_v1_aggregate');
        await tx.query('DROP TABLE IF EXISTS beta_v1');
        await tx.query('DROP FUNCTION IF EXISTS get_beta_v1_aggregate');
      },
    });
    await filby.reset();
  });

  beforeEach(async () => {
    await filby.wipe();
  });

  after(async () => {
    await filby.wipe();
    await filby.stop();
    await Promise.all(directories.map((directory) => fs.rm(directory, { recursive: true, force: true })));
  });

  it('should default to ./migrations', async () => {
    const root = await createDirectory({});
    await writeFiles(path.join(root, 'migrations'), {
      '.marvrc': marvrc(),
      '001.add-default.yaml': addEntity('Default'),
    });

    const cwd = process.cwd();
    process.chdir(root);
    try {
      await withFilby({ database }, (instance) => instance.init());
    } finally {
      process.chdir(cwd);
    }

    deq(await getEntityNames(), ['Default']);
  });

  it('should not apply Filby migrations twice when ./migrations is the Filby directory', async () => {
    await withFilby({ database }, (instance) => instance.init());
  });

  it('should load directories sharing the default namespace in level order', async () => {
    const first = await createDirectory({
      '.marvrc': marvrc(),
      '002.add-second.yaml': addEntity('Second'),
    });
    const second = await createDirectory({
      '.marvrc': marvrc(),
      '001.add-first.yaml': addEntity('First'),
    });

    await withFilby({ database, migrations: [first, second] }, (instance) => instance.init());

    deq(await getEntityNames(), ['First', 'Second']);
  });

  it('should load namespaced directories with overlapping levels', async () => {
    const alpha = await createDirectory({
      '.marvrc': marvrc('alpha'),
      '001.add-alpha.yaml': addEntity('Alpha'),
    });
    const beta = await createDirectory({
      '.marvrc': marvrc('beta'),
      '001.add-beta.yaml': addEntity('Beta'),
    });

    await withFilby({ database, migrations: [alpha, beta] }, (instance) => instance.init());

    deq(await getEntityNames(), ['Alpha', 'Beta']);
  });

  it('should apply .yml migrations and ignore files with other extensions', async () => {
    const directory = await createDirectory({
      '.marvrc': marvrc(),
      '0001.notes.yamlx': 'not a migration',
      'README.md': '# Not a migration',
      '001.add-yml.yml': [
        '- operation: ADD_ENTITY',
        '  name: Yml',
        '  version: 1',
        '  fields:',
        '    - name: type',
        '      type: TEXT',
        '  identified_by:',
        '    - type',
      ].join('\n'),
    });

    await withFilby({ database, migrations: [directory] }, (instance) => instance.init());

    deq(await getEntityNames(), ['Yml']);
  });

  it('should not read files that are not migrations', async () => {
    const directory = await createDirectory({
      '.marvrc': marvrc(),
      '001.add-yml.yaml': addEntity('Yml'),
    });
    await fs.symlink(path.join(directory, 'missing'), path.join(directory, 'parks.csv'));
    await fs.symlink(path.join(directory, 'missing'), path.join(directory, '0002.parks.csv'));

    await withFilby({ database, migrations: [directory] }, (instance) => instance.init());

    deq(await getEntityNames(), ['Yml']);
  });

  it('should resolve csv sources relative to the migration file', async () => {
    const directory = await createDirectory({
      '.marvrc': marvrc(),
      '001.add-csv.yaml': [
        '- operation: ADD_ENTITY',
        '  name: Csv',
        '  version: 1',
        '  fields:',
        '    - name: type',
        '      type: TEXT',
        '  identified_by:',
        '    - type',
        '- operation: ADD_CHANGE_SET',
        '  description: Csv data',
        '  effective: 2020-04-05T00:00:00.000Z',
        '  frames:',
        '    - entity: Csv',
        '      version: 1',
        '      source: ./csv/types.csv',
      ].join('\n'),
    });
    await writeFiles(path.join(directory, 'csv'), { 'types.csv': 'fby_action,type\nPOST,standard\n' });
    const elsewhere = await createDirectory({});

    const cwd = process.cwd();
    process.chdir(elsewhere);
    try {
      await withFilby({ database, migrations: [directory] }, (instance) => instance.init());
    } finally {
      process.chdir(cwd);
    }

    const { rows } = await filby.withTransaction((tx) => tx.query('SELECT type FROM csv_v1'));
    deq(rows, [{ type: 'standard' }]);
  });

  async function createDirectory(files) {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'filby-'));
    directories.push(directory);
    await writeFiles(directory, files);
    return directory;
  }

  async function withFilby(config, fn) {
    const instance = new Filby(config);
    try {
      await fn(instance);
    } finally {
      await instance.stop();
    }
  }

  async function getEntityNames() {
    const { rows } = await filby.withTransaction((tx) => tx.query('SELECT name FROM fby_entity ORDER BY id'));
    return rows.map(({ name }) => name);
  }
});

async function writeFiles(directory, files) {
  await fs.mkdir(directory, { recursive: true });
  await Promise.all(Object.entries(files).map(([filename, content]) => fs.writeFile(path.join(directory, filename), content)));
}

function marvrc(namespace) {
  return JSON.stringify({ namespace, directives: { audit: false } });
}

function addEntity(name) {
  return ['- operation: ADD_ENTITY', `  name: ${name}`, '  fields:', '    - name: code', '      type: TEXT', '  identified_by:', '    - code'].join('\n');
}
