import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { deepEqual as deq } from 'node:assert';
import { describe, it, before, beforeEach, after } from 'node:test';

import { Filby } from '../index.js';
import TestFilby from './TestFilby.js';

const database = { user: 'fby_test', password: 'fby_test' };

const REFDATA = 'https://github.com/acme/refdata/blob/4f2a9c1/migrations';
const SCHEMA = 'https://git.example.com/schema/tree/main/migrations';
const ROUTES = ['/projections/VAT%20Rates/v1/change-sets', '/entities/VAT%20Rate/v1/change-sets'];

const ADD_SCHEMA = [
  '- operation: ADD_ENTITY',
  '  name: VAT Rate',
  '  fields:',
  '    type: TEXT',
  '    rate:',
  '      type: NUMERIC',
  '      json: string',
  '  key:',
  '    - type',
  '- operation: ADD_PROJECTION',
  '  name: VAT Rates',
  '  root: VAT Rate@1',
].join('\n');

describe('Migration Sources', () => {

  let filby;
  const directories = [];

  before(async () => {
    filby = new TestFilby({
      nukeCustomObjects: async (tx) => {
        await tx.query('DROP FUNCTION IF EXISTS get_vat_rates_v1');
        await tx.query('DROP TABLE IF EXISTS vat_rate_v1');
        await tx.query('DROP FUNCTION IF EXISTS get_vat_rate_v1_aggregate');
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

  it('should link a change set to its file, with the name encoded, when the directory has an address', async () => {
    const directory = await createDirectory({
      '001.schema.yaml': ADD_SCHEMA,
      '002.rates 2020 #1.yaml': addChangeSet('2020 VAT Rates', '2020-04-05T00:00:00Z'),
    });

    await withFilby({ database, migrations: [{ path: directory, url: REFDATA }] }, async (instance) => {
      await instance.init();
      for (const route of ROUTES) {
        deq(await getMigrations(instance, route), [
          { description: '2020 VAT Rates', migration: { name: '002.rates 2020 #1.yaml', url: `${REFDATA}/002.rates%202020%20%231.yaml` } },
        ], route);
      }
    });
  });

  it('should not double the slash when the address of a directory ends with one', async () => {
    const directory = await createDirectory({
      '001.schema.yaml': ADD_SCHEMA,
      '002.rates-2020.yaml': addChangeSet('2020 VAT Rates', '2020-04-05T00:00:00Z'),
    });

    await withFilby({ database, migrations: [{ path: directory, url: `${REFDATA}//` }] }, async (instance) => {
      await instance.init();
      deq(await getMigrations(instance, ROUTES[0]), [
        { description: '2020 VAT Rates', migration: { name: '002.rates-2020.yaml', url: `${REFDATA}/002.rates-2020.yaml` } },
      ]);
    });
  });

  it('should link each change set into its own directory, and give no address for a directory that has none', async () => {
    const schema = await createDirectory({
      '001.schema.yaml': ADD_SCHEMA,
      '002.rates-2020.yaml': addChangeSet('2020 VAT Rates', '2020-04-05T00:00:00Z'),
    });
    const refdata = await createDirectory({
      '003.rates-2021.yaml': addChangeSet('2021 VAT Rates', '2021-04-05T00:00:00Z'),
    });
    const local = await createDirectory({
      '004.rates-2022.yaml': addChangeSet('2022 VAT Rates', '2022-04-05T00:00:00Z'),
    });

    await withFilby({ database, migrations: [{ path: schema, url: SCHEMA }, local, { path: refdata, url: REFDATA }] }, async (instance) => {
      await instance.init();
      for (const route of ROUTES) {
        deq(await getMigrations(instance, route), [
          { description: '2020 VAT Rates', migration: { name: '002.rates-2020.yaml', url: `${SCHEMA}/002.rates-2020.yaml` } },
          { description: '2021 VAT Rates', migration: { name: '003.rates-2021.yaml', url: `${REFDATA}/003.rates-2021.yaml` } },
          { description: '2022 VAT Rates', migration: { name: '004.rates-2022.yaml', url: null } },
        ], route);
      }
    });
  });

  it('should give no address for a file name that two directories hold', async () => {
    const schema = await createDirectory({
      '001.rates.yaml': [ADD_SCHEMA, addChangeSet('2020 VAT Rates', '2020-04-05T00:00:00Z')].join('\n'),
      '002.rates-2022.yaml': addChangeSet('2022 VAT Rates', '2022-04-05T00:00:00Z'),
    }, 'schema');
    const refdata = await createDirectory({
      '001.rates.yaml': addChangeSet('2021 VAT Rates', '2021-04-05T00:00:00Z'),
    }, 'refdata');

    await withFilby({ database, migrations: [{ path: schema, url: SCHEMA }, { path: refdata, url: REFDATA }] }, async (instance) => {
      await instance.init();
      for (const route of ROUTES) {
        deq(await getMigrations(instance, route), [
          { description: '2020 VAT Rates', migration: { name: '001.rates.yaml', url: null } },
          { description: '2021 VAT Rates', migration: { name: '001.rates.yaml', url: null } },
          { description: '2022 VAT Rates', migration: { name: '002.rates-2022.yaml', url: `${SCHEMA}/002.rates-2022.yaml` } },
        ], route);
      }
    });
  });

  it('should give no address for a file that is in none of the directories', async () => {
    const applied = await createDirectory({
      '001.schema.yaml': ADD_SCHEMA,
      '002.rates-2020.yaml': addChangeSet('2020 VAT Rates', '2020-04-05T00:00:00Z'),
    });
    const other = await createDirectory({});
    await withFilby({ database, migrations: [{ path: applied, url: REFDATA }] }, (instance) => instance.init());

    await withFilby({ database, migrations: [{ path: other, url: SCHEMA }] }, async (instance) => {
      await instance.init();
      for (const route of ROUTES) {
        deq(await getMigrations(instance, route), [
          { description: '2020 VAT Rates', migration: { name: '002.rates-2020.yaml', url: null } },
        ], route);
      }
    });
  });

  it('should link a change set to its file on an instance that starts without applying migrations', async () => {
    const directory = await createDirectory({
      '001.schema.yaml': ADD_SCHEMA,
      '002.rates-2020.yaml': addChangeSet('2020 VAT Rates', '2020-04-05T00:00:00Z'),
    });
    const migrations = [{ path: directory, url: REFDATA }];
    await withFilby({ database, migrations }, (instance) => instance.init());

    await withFilby({ database, migrations }, async (instance) => {
      await instance.init({ migrate: false });
      deq(await getMigrations(instance, ROUTES[0]), [
        { description: '2020 VAT Rates', migration: { name: '002.rates-2020.yaml', url: `${REFDATA}/002.rates-2020.yaml` } },
      ]);
    });
  });

  async function createDirectory(files, namespace) {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'filby-'));
    directories.push(directory);
    await Promise.all(Object.entries({ '.marvrc': JSON.stringify({ namespace, directives: { audit: false } }), ...files }).map(([filename, content]) => fs.writeFile(path.join(directory, filename), content)));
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

  async function getMigrations(instance, route) {
    const response = await instance.fetchAdmin(new Request(`http://localhost${route}`));
    const changeSets = await response.json();
    return changeSets.map(({ description, migration }) => ({ description, migration }));
  }
});

function addChangeSet(description, effective) {
  return [
    '- operation: ADD_CHANGE_SET',
    `  description: ${description}`,
    `  effective: ${effective}`,
    '  changes:',
    '    - entity: VAT Rate@1',
    '      action: SET',
    '      data:',
    '        - type: standard',
    '          rate: 0.10',
  ].join('\n');
}
