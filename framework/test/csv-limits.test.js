import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { strictEqual as eq, deepStrictEqual as deq, match, throws, rejects, doesNotThrow } from 'node:assert';
import { describe, it, before, beforeEach, after, afterEach } from 'node:test';

import { Filby, renderMigrationFile } from '../index.js';
import { resolveCsvLimits } from '../lib/migrations/csv-limits.js';
import { checkMigration, renderMigration } from '../lib/migrations/render-migration.js';
import TestFilby from './TestFilby.js';

const run = promisify(execFile);
const cli = path.resolve('bin/filby.js');

const ADD_ENTITY = [
  '- operation: ADD_ENTITY',
  '  name: VAT Rate',
  '  fields:',
  '    type: TEXT',
  '    rate: TEXT',
  '  key:',
  '    - type',
].join('\n');

const ADD_CHANGE_SET = [
  '- operation: ADD_CHANGE_SET',
  '  description: 2024 Rates',
  '  effective: 2024-04-05T00:00:00Z',
  '  changes:',
  '    - entity: VAT Rate@1',
  '      source: ./rates.csv',
].join('\n');

const THREE_ROWS = 'fby_action,type,rate\nSET,standard,0.20\nSET,reduced,0.05\nSET,zero,0\n';

const MANY_FIELDS = Array.from({ length: 19 }, (_, i) => `field_${i + 1}`);
const ADD_MANY = ['- operation: ADD_ENTITY', '  name: Thing', '  fields:', '    code: TEXT', ...MANY_FIELDS.map((name) => `    ${name}: TEXT`), '  key:', '    - code'].join('\n');
const ADD_MANY_ROWS = ['- operation: ADD_CHANGE_SET', '  description: Things', '  effective: 2024-04-05T00:00:00Z', '  changes:', '    - entity: Thing@1', '      source: ./things.csv'].join('\n');
const ROWS = 2500;
const MANY_ROWS = `fby_action,code,${MANY_FIELDS.join(',')}\n${Array.from({ length: ROWS }, (_, i) => `POST,${String(i).padStart(8, '0')}${',a'.repeat(19)}\n`).join('')}`;

describe('CSV limits', () => {

  let directory;

  beforeEach(() => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'filby-csv-rows-'));
  });

  afterEach(() => {
    fs.rmSync(directory, { recursive: true, force: true });
  });

  function write(files) {
    for (const [name, content] of Object.entries(files)) fs.writeFileSync(path.join(directory, name), content);
  }

  function rowsOf(sql) {
    return sql.match(/"action":/g).length;
  }

  describe('renderMigrationFile', () => {

    it('should render a csv file with as many rows as the limit', () => {
      write({ 'rates.yaml': ADD_CHANGE_SET, 'rates.csv': THREE_ROWS });
      eq(rowsOf(renderMigrationFile(directory, 'rates.yaml', { csv: { rowLimit: 3 } })), 3);
    });

    it('should refuse a csv file with more rows than the limit', () => {
      write({ 'rates.yaml': ADD_CHANGE_SET, 'rates.csv': THREE_ROWS });
      throws(() => renderMigrationFile(directory, 'rates.yaml', { csv: { rowLimit: 2 } }), { message: 'rates.yaml: ./rates.csv has 3 rows. The limit is 2 (csv.rowLimit)' });
    });

    it('should count each csv file of a change set by itself', () => {
      write({ 'rates.yaml': `${ADD_CHANGE_SET}\n    - entity: VAT Rate@1\n      source: ./more.csv`, 'rates.csv': THREE_ROWS, 'more.csv': THREE_ROWS });
      eq(rowsOf(renderMigrationFile(directory, 'rates.yaml', { csv: { rowLimit: 3 } })), 6);
    });

    it('should name the csv file that has too many rows', () => {
      write({ 'rates.yaml': `${ADD_CHANGE_SET}\n    - entity: VAT Rate@1\n      source: ./more.csv`, 'rates.csv': THREE_ROWS, 'more.csv': `${THREE_ROWS}SET,higher,0.25\n` });
      throws(() => renderMigrationFile(directory, 'rates.yaml', { csv: { rowLimit: 3 } }), { message: 'rates.yaml: ./more.csv has 4 rows. The limit is 3 (csv.rowLimit)' });
    });

    it('should not count rows written in the migration', () => {
      const inline = ['    - entity: VAT Rate@1', '      action: SET', '      data:', '        - type: higher', '        - type: lower', '        - type: none'].join('\n');
      write({ 'rates.yaml': `${ADD_CHANGE_SET}\n${inline}`, 'rates.csv': THREE_ROWS });
      eq(rowsOf(renderMigrationFile(directory, 'rates.yaml', { csv: { rowLimit: 3 } })), 6);
    });

    const SHAPES = {
      'a cell with line breaks': 'fby_action,type,rate\nSET,"standard\nrate\r\nof VAT",0.20\nSET,reduced,0.05\nSET,zero,0\n',
      'a cell with quotes': 'fby_action,type,rate\nSET,"the ""standard""\n"",rate",0.20\nSET,"""",0.05\nSET,"",0\n',
      'a quote inside a cell that is not quoted': 'fby_action,type,rate\nSET,5" pipe,0.20\nSET,6" pipe,0.05\nSET,zero,0\n',
      'windows line endings': 'fby_action,type,rate\r\nSET,standard,0.20\r\nSET,reduced,0.05\r\nSET,zero,0\r\n',
      'classic mac line endings': 'fby_action,type,rate\rSET,standard,0.20\rSET,reduced,0.05\rSET,zero,0\r',
      'blank lines': '\nfby_action,type,rate\n\nSET,standard,0.20\n\n\nSET,reduced,0.05\n""\nSET,zero,0\n\n',
      'no final line break': 'fby_action,type,rate\nSET,standard,0.20\nSET,reduced,0.05\nSET,zero,0',
      'a byte order mark': '\ufeff"fby_action",type,rate\nSET,standard,0.20\nSET,reduced,0.05\nSET,zero,0\n',
      'characters of several bytes': 'fby_action,type,rate\nSET,stándard — “quoted”,0.20\nSET,réduit,0.05\nSET,零,0\n',
    };

    for (const [shape, csv] of Object.entries(SHAPES)) {
      it(`should count the rows of a csv file with ${shape} as it reads them`, () => {
        write({ 'rates.yaml': ADD_CHANGE_SET, 'rates.csv': csv });
        eq(rowsOf(renderMigrationFile(directory, 'rates.yaml', { csv: { rowLimit: 3 } })), 3);
        throws(() => renderMigrationFile(directory, 'rates.yaml', { csv: { rowLimit: 2 } }), { message: 'rates.yaml: ./rates.csv has 3 rows. The limit is 2 (csv.rowLimit)' });
      });
    }

    it('should count the rows of a tsv file as it reads them', () => {
      write({ 'rates.yaml': ADD_CHANGE_SET.replace('rates.csv', 'rates.tsv'), 'rates.tsv': 'fby_action\ttype\trate\nSET\t"standard\n\trate"\t0.20\nSET\treduced,"\t0.05\nSET\tzero\t0\n' });
      eq(rowsOf(renderMigrationFile(directory, 'rates.yaml', { csv: { rowLimit: 3 } })), 3);
      throws(() => renderMigrationFile(directory, 'rates.yaml', { csv: { rowLimit: 2 } }), { message: 'rates.yaml: ./rates.tsv has 3 rows. The limit is 2 (csv.rowLimit)' });
    });

    it('should count no rows in a csv file with only a header', () => {
      write({ 'rates.yaml': ADD_CHANGE_SET, 'rates.csv': 'fby_action,type,rate\n' });
      match(renderMigrationFile(directory, 'rates.yaml', { csv: { rowLimit: 1 } }), /INSERT INTO fby_change_set/);
    });
  });

  describe('renderMigrationFile byte limit', () => {

    const SIZE = Buffer.byteLength(THREE_ROWS);

    it('should render a csv file of fewer bytes than the limit', () => {
      write({ 'rates.yaml': ADD_CHANGE_SET, 'rates.csv': THREE_ROWS });
      eq(rowsOf(renderMigrationFile(directory, 'rates.yaml', { csv: { byteLimit: SIZE + 1 } })), 3);
    });

    it('should render a csv file of as many bytes as the limit', () => {
      write({ 'rates.yaml': ADD_CHANGE_SET, 'rates.csv': THREE_ROWS });
      eq(rowsOf(renderMigrationFile(directory, 'rates.yaml', { csv: { byteLimit: SIZE } })), 3);
    });

    it('should refuse a csv file of more bytes than the limit', () => {
      write({ 'rates.yaml': ADD_CHANGE_SET, 'rates.csv': THREE_ROWS });
      throws(() => renderMigrationFile(directory, 'rates.yaml', { csv: { byteLimit: SIZE - 1 } }), { message: `rates.yaml: ./rates.csv is ${SIZE} bytes. The limit is ${SIZE - 1} (csv.byteLimit)` });
    });

    it('should measure a csv file in bytes and not in characters', () => {
      write({ 'rates.yaml': ADD_CHANGE_SET, 'rates.csv': 'fby_action,type,rate\nSET,réduit,0.05\n' });
      throws(() => renderMigrationFile(directory, 'rates.yaml', { csv: { byteLimit: 37 } }), { message: 'rates.yaml: ./rates.csv is 38 bytes. The limit is 37 (csv.byteLimit)' });
    });

    it('should report the bytes of a csv file that is over both limits', () => {
      write({ 'rates.yaml': ADD_CHANGE_SET, 'rates.csv': THREE_ROWS });
      throws(() => renderMigrationFile(directory, 'rates.yaml', { csv: { byteLimit: SIZE - 1, rowLimit: 2 } }), { message: `rates.yaml: ./rates.csv is ${SIZE} bytes. The limit is ${SIZE - 1} (csv.byteLimit)` });
    });

    it('should refuse a csv file of more rows than the limit that is within the byte limit', () => {
      write({ 'rates.yaml': ADD_CHANGE_SET, 'rates.csv': THREE_ROWS });
      throws(() => renderMigrationFile(directory, 'rates.yaml', { csv: { byteLimit: SIZE, rowLimit: 2 } }), { message: 'rates.yaml: ./rates.csv has 3 rows. The limit is 2 (csv.rowLimit)' });
    });

    it('should refuse a tsv file of more bytes than the limit', () => {
      const tsv = THREE_ROWS.replaceAll(',', '\t');
      write({ 'rates.yaml': ADD_CHANGE_SET.replace('rates.csv', 'rates.tsv'), 'rates.tsv': tsv });
      eq(rowsOf(renderMigrationFile(directory, 'rates.yaml', { csv: { byteLimit: SIZE } })), 3);
      throws(() => renderMigrationFile(directory, 'rates.yaml', { csv: { byteLimit: SIZE - 1 } }), { message: `rates.yaml: ./rates.tsv is ${SIZE} bytes. The limit is ${SIZE - 1} (csv.byteLimit)` });
    });

    it('should measure each csv file of a change set by itself', () => {
      write({ 'rates.yaml': `${ADD_CHANGE_SET}\n    - entity: VAT Rate@1\n      source: ./more.csv`, 'rates.csv': THREE_ROWS, 'more.csv': THREE_ROWS });
      eq(rowsOf(renderMigrationFile(directory, 'rates.yaml', { csv: { byteLimit: SIZE } })), 6);
    });

  });

  describe('defaults', () => {

    it('should limit a csv file to 2000000 rows and 134217728 bytes', () => {
      deq(resolveCsvLimits(), { rowLimit: 2000000, byteLimit: 134217728 });
      deq(resolveCsvLimits({}), { rowLimit: 2000000, byteLimit: 134217728 });
      deq(resolveCsvLimits({ csv: {} }), { rowLimit: 2000000, byteLimit: 134217728 });
    });

    it('should keep the default row limit when only the byte limit is given', () => {
      deq(resolveCsvLimits({ csv: { byteLimit: 38 } }), { rowLimit: 2000000, byteLimit: 38 });
    });

    it('should keep the default byte limit when only the row limit is given', () => {
      deq(resolveCsvLimits({ csv: { rowLimit: 3 } }), { rowLimit: 3, byteLimit: 134217728 });
    });

    it('should use both limits when both are given', () => {
      deq(resolveCsvLimits({ csv: { rowLimit: 3, byteLimit: 38 } }), { rowLimit: 3, byteLimit: 38 });
    });
  });

  describe('SQL too long for one string', () => {

    function things({ keep } = {}) {
      write({ '001.things.yaml': `${ADD_MANY}\n${ADD_MANY_ROWS}`, ...(keep ? {} : { 'things.csv': MANY_ROWS }) });
      return { directory, filename: '001.things.yaml', script: fs.readFileSync(path.join(directory, '001.things.yaml'), 'utf8') };
    }

    function lengthOf(migration) {
      let length = 0;
      for (const statement of checkMigration(migration)) length += statement.length;
      return length;
    }

    it('should return sql exactly as long as one string may be', () => {
      const migration = things();
      eq(renderMigration(migration, undefined, undefined, lengthOf(migration)).length, lengthOf(migration));
    });

    it('should refuse to return sql longer than one string may be', () => {
      const migration = things();
      throws(() => renderMigration(migration, undefined, undefined, 1000), { name: 'Error', message: '001.things.yaml: The SQL is longer than the longest string JavaScript allows (1000 characters). Split the data into smaller files' });
      throws(() => renderMigration(migration, undefined, undefined, lengthOf(migration) - 1), /The SQL is longer than the longest string JavaScript allows/);
    });

    it('should refuse as soon as the sql is too long, without reading the rest of the file', () => {
      write({ 'things.csv': `${MANY_ROWS}POST,short\n` });
      const migration = things({ keep: 'things.csv' });
      throws(() => lengthOf(migration), /This row has 2 values/);
      throws(() => renderMigration(migration, undefined, undefined, 1000), /The SQL is longer than the longest string JavaScript allows \(1000 characters\)/);
    });

    it('should go on checking a migration whose sql is longer than one string may be', () => {
      const migration = things();
      eq([...checkMigration(migration)].filter((statement) => statement.includes('"action":')).length, 3);
    });

    for (const command of ['validate', 'preview']) {
      it(`${command} accepts a migration that renderMigration refuses`, async () => {
        const migration = things();
        throws(() => renderMigration(migration, undefined, undefined, 1000), /The SQL is longer than the longest string JavaScript allows \(1000 characters\)/);
        const config = `${directory}.json`;
        fs.writeFileSync(config, JSON.stringify({ migrations: [directory] }));
        try {
          const { stdout, stderr } = await run(process.execPath, [cli, command, '--config', config]);
          eq(stderr, '');
          if (command === 'preview') eq(stdout.match(/"action":/g).length, ROWS);
        } finally {
          fs.rmSync(config);
        }
      });
    }
  });

  describe('migrations', () => {

    let filby;

    before(async () => {
      filby = new TestFilby({
        nukeCustomObjects: async (tx) => {
          await tx.query('DROP TABLE IF EXISTS vat_rate_v1');
          await tx.query('DROP FUNCTION IF EXISTS get_vat_rate_v1_aggregate');
          await tx.query('DROP TABLE IF EXISTS thing_v1');
          await tx.query('DROP FUNCTION IF EXISTS get_thing_v1_aggregate');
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
    });

    async function migrate(config) {
      write({ '.marvrc': JSON.stringify({ directives: { audit: false } }) });
      const instance = new Filby({ database: filby.config.database, migrations: [directory], ...config });
      try {
        await instance.init();
      } finally {
        await instance.stop();
      }
    }

    async function countEntities() {
      const { rows: [{ count }] } = await filby.withTransaction((tx) => tx.query('SELECT count(*)::INT AS count FROM fby_entity'));
      return count;
    }

    it('should refuse a migration with a csv file of more rows than the configured limit, and apply none of it', async () => {
      write({ '001.rates.yaml': `${ADD_ENTITY}\n${ADD_CHANGE_SET}`, 'rates.csv': THREE_ROWS });
      await rejects(() => migrate({ csv: { rowLimit: 2 } }), { message: '001.rates.yaml: ./rates.csv has 3 rows. The limit is 2 (csv.rowLimit)' });
      eq(await countEntities(), 0);
    });

    it('should refuse a migration with a csv file of more bytes than the configured limit, and apply none of it', async () => {
      write({ '001.rates.yaml': `${ADD_ENTITY}\n${ADD_CHANGE_SET}`, 'rates.csv': THREE_ROWS });
      await rejects(() => migrate({ csv: { byteLimit: 10 } }), { message: `001.rates.yaml: ./rates.csv is ${Buffer.byteLength(THREE_ROWS)} bytes. The limit is 10 (csv.byteLimit)` });
      eq(await countEntities(), 0);
    });

    it('should apply a migration with a csv file of as many bytes as the configured limit', async () => {
      write({ '001.rates.yaml': `${ADD_ENTITY}\n${ADD_CHANGE_SET}`, 'rates.csv': THREE_ROWS });
      await migrate({ csv: { byteLimit: Buffer.byteLength(THREE_ROWS) } });
      const { rows } = await filby.withTransaction((tx) => tx.query('SELECT type FROM vat_rate_v1 ORDER BY type'));
      eq(rows.map(({ type }) => type).join(), 'reduced,standard,zero');
    });

    it('should apply a migration with a csv file of as many rows as the configured limit', async () => {
      write({ '001.rates.yaml': `${ADD_ENTITY}\n${ADD_CHANGE_SET}`, 'rates.csv': THREE_ROWS });
      await migrate({ csv: { rowLimit: 3 } });
      const { rows } = await filby.withTransaction((tx) => tx.query('SELECT type FROM vat_rate_v1 ORDER BY type'));
      eq(rows.map(({ type }) => type).join(), 'reduced,standard,zero');
    });
  });

  describe('config', () => {

    it('should accept either csv limit without the other', () => {
      doesNotThrow(() => new Filby({ csv: { rowLimit: 1 } }));
      doesNotThrow(() => new Filby({ csv: { byteLimit: 1 } }));
      doesNotThrow(() => new Filby({ csv: {} }));
    });

    it('should reject unknown csv keys', () => {
      throws(() => new Filby({ csv: { limit: 1000 } }), { message: "Invalid config: /csv must NOT have additional property 'limit'" });
    });

    it('should reject a csv row limit that is not a whole number above zero', () => {
      throws(() => new Filby({ csv: { rowLimit: '500000' } }), { message: 'Invalid config: /csv/rowLimit must be integer' });
      throws(() => new Filby({ csv: { rowLimit: 1.5 } }), { message: 'Invalid config: /csv/rowLimit must be integer' });
      throws(() => new Filby({ csv: { rowLimit: 0 } }), { message: 'Invalid config: /csv/rowLimit must be >= 1' });
    });

    it('should reject a csv byte limit that is not a whole number above zero', () => {
      throws(() => new Filby({ csv: { byteLimit: '50MB' } }), { message: 'Invalid config: /csv/byteLimit must be integer' });
      throws(() => new Filby({ csv: { byteLimit: 1.5 } }), { message: 'Invalid config: /csv/byteLimit must be integer' });
      throws(() => new Filby({ csv: { byteLimit: 0 } }), { message: 'Invalid config: /csv/byteLimit must be >= 1' });
    });
  });

  describe('CLI', () => {

    async function fails(args) {
      return run(process.execPath, [cli, ...args]).then(() => {
        throw new Error('Expected the command to fail');
      }, (err) => err);
    }

    function writeConfig(config) {
      const file = path.join(directory, 'filby.json');
      fs.writeFileSync(file, JSON.stringify({ migrations: ['test/cli/csv-rows'], ...config }));
      return file;
    }

    for (const command of ['validate', 'preview']) {

      it(`${command} accepts a csv file within the default limit`, async () => {
        const { stderr } = await run(process.execPath, [cli, command, '--config', writeConfig({})]);
        eq(stderr, '');
      });

      it(`${command} exits 1 and prints no SQL for a csv file with more rows than the configured csv.rowLimit`, async () => {
        const { code, stdout, stderr } = await fails([command, '--config', writeConfig({ csv: { rowLimit: 2 } })]);
        eq(code, 1);
        eq(stdout, '');
        eq(stderr, 'test/cli/csv-rows/001.rates.yaml: ./rates.csv has 3 rows. The limit is 2 (csv.rowLimit)\n');
      });

      it(`${command} accepts a csv file with as many rows as the configured csv.rowLimit`, async () => {
        const { stderr } = await run(process.execPath, [cli, command, '--config', writeConfig({ csv: { rowLimit: 3 } })]);
        eq(stderr, '');
      });

      it(`${command} exits 1 and prints no SQL for a csv file with more bytes than the configured csv.byteLimit`, async () => {
        const { code, stdout, stderr } = await fails([command, '--config', writeConfig({ csv: { byteLimit: 66 } })]);
        eq(code, 1);
        eq(stdout, '');
        eq(stderr, 'test/cli/csv-rows/001.rates.yaml: ./rates.csv is 67 bytes. The limit is 66 (csv.byteLimit)\n');
      });

      it(`${command} accepts a csv file with as many bytes as the configured csv.byteLimit`, async () => {
        const { stderr } = await run(process.execPath, [cli, command, '--config', writeConfig({ csv: { byteLimit: 67 } })]);
        eq(stderr, '');
      });

      it(`${command} exits 1 for a configured csv.byteLimit that is not a whole number above zero`, async () => {
        for (const value of [0, '50MB', 1.5]) {
          const { code, stderr } = await fails([command, '--config', writeConfig({ csv: { byteLimit: value } })]);
          eq(code, 1);
          match(stderr, /^Invalid config: \/csv\/byteLimit must be /);
        }
      });

      it(`${command} exits 1 for a configured csv.rowLimit that is not a whole number above zero`, async () => {
        for (const value of [0, 'many', 1.5]) {
          const { code, stderr } = await fails([command, '--config', writeConfig({ csv: { rowLimit: value } })]);
          eq(code, 1);
          match(stderr, /^Invalid config: \/csv\/rowLimit must be /);
        }
      });
    }
  });
});
