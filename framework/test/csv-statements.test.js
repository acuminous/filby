import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { deepStrictEqual as deq, strictEqual as eq, rejects, throws } from 'node:assert';
import { describe, it, before, beforeEach, after, afterEach } from 'node:test';

import { Filby, renderMigrationFile } from '../index.js';
import { BLOCK_SIZE } from '../lib/migrations/csv-reader.js';
import { renderMigrationStatements } from '../lib/migrations/render-migration.js';
import TestFilby from './TestFilby.js';

const ADD_ENTITY = [
  '- operation: ADD_ENTITY',
  '  name: VAT Rate',
  '  fields:',
  '    type: TEXT',
  '    rate:',
  '      type: NUMERIC',
  '      json: string',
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

const ADD_LATER_CHANGE_SET = [
  '- operation: ADD_CHANGE_SET',
  '  description: 2025 Rates',
  '  effective: 2025-04-05T00:00:00Z',
  '  changes:',
  '    - entity: VAT Rate@1',
  '      source: ./later.csv',
  '    - entity: VAT Rate@1',
  '      action: SET',
  '      data:',
  '        - type: inline',
  '          rate: 1',
].join('\n');

describe('CSV statements', () => {

  let directory;

  beforeEach(() => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'filby-csv-statements-'));
  });

  afterEach(() => {
    fs.rmSync(directory, { recursive: true, force: true });
  });

  function write(files) {
    for (const [name, content] of Object.entries(files)) fs.writeFileSync(path.join(directory, name), content);
  }

  function csv(count, { from = 0, rate = (i) => i } = {}) {
    return ['fby_action,type,rate'].concat(Array.from({ length: count }, (_, i) => `SET,type-${from + i},${rate(from + i)}`)).join('\n');
  }

  function statements(filename) {
    return [...renderMigrationStatements({ directory, filename, script: fs.readFileSync(path.join(directory, filename), 'utf8') })];
  }

  function rowsOf(sql) {
    return [...sql.matchAll(/v_rows CONSTANT json := ( E)?'(.*)';\n/g)].flatMap(([, escaped, literal]) => {
      const json = literal.replaceAll("''", "'");
      return JSON.parse(escaped ? json.replaceAll('\\\\', '\\') : json);
    });
  }

  describe('rendering', () => {

    it('should render each 1,000 rows of a csv file as a statement of its own', () => {
      write({ 'rates.yaml': ADD_CHANGE_SET, 'rates.csv': csv(2500) });
      const [begin, changeSet, ...rest] = statements('rates.yaml');
      const end = rest.pop();
      const check = rest.pop();
      eq(begin, 'START TRANSACTION;\n');
      eq(rowsOf(changeSet).length, 0);
      deq(rest.map((statement) => rowsOf(statement).length), [1000, 1000, 500]);
      eq(check, "SELECT fby_check_references(ARRAY[current_setting('fby.change_set_id')::INTEGER], current_setting('fby.change_set_id')::INTEGER);\n\n");
      eq(end, 'SELECT fby_reissue_change_sets();\nEND TRANSACTION;');
    });

    it('should number the rows of every statement from the start of the csv file', () => {
      write({ 'rates.yaml': ADD_CHANGE_SET, 'rates.csv': csv(2500) });
      deq(rowsOf(statements('rates.yaml').join('')).map(({ location }) => location), Array.from({ length: 2500 }, (_, i) => i + 2));
    });

    it('should notify of the change set once, after the last rows of a csv file', () => {
      write({ 'rates.yaml': ADD_CHANGE_SET, 'rates.csv': csv(2500) });
      deq(statements('rates.yaml').map((statement) => statement.includes('fby_notify_add_change_set')), [false, false, false, false, true, false, false]);
    });

    it('should render a statement for a csv file with no rows', () => {
      write({ 'rates.yaml': ADD_CHANGE_SET, 'rates.csv': 'fby_action,type,rate\n' });
      deq(statements('rates.yaml').map((statement) => statement.includes('fby_notify_add_change_set')), [false, false, true, false, false]);
    });

    it('should render the same sql as a whole as it does statement by statement', () => {
      write({ 'rates.yaml': ADD_CHANGE_SET, 'rates.csv': csv(2500) });
      eq(renderMigrationFile(directory, 'rates.yaml'), statements('rates.yaml').join(''));
    });

    it('should close each statement with a tag that its own rows do not hold', () => {
      write({ 'rates.yaml': ADD_CHANGE_SET, 'rates.csv': csv(2500, { rate: (i) => (i < 1000 ? '$$' : i < 2000 ? '$fby$' : i) }) });
      const tags = statements('rates.yaml').slice(2, 5).map((statement) => /^DO (\$[^$]*\$)\n/.exec(statement)[1]);
      deq(tags, ['$fby$', '$$', '$$']);
    });
  });

  describe('reading', () => {

    function edgeRows(edges, eol = '\n') {
      const lines = ['fby_action,type,rate'];
      let size = Buffer.byteLength(lines[0] + eol);
      const expected = [];
      edges.forEach(({ written, read = written, before = 1 }, index) => {
        const target = BLOCK_SIZE * (index + 1) - before;
        while (size + 400 < target) {
          const line = `SET,filler-${lines.length},${'x'.repeat(100)}`;
          lines.push(line);
          size += Buffer.byteLength(line + eol);
        }
        const prefix = `SET,edge-${index},"`;
        const padding = 'p'.repeat(target - size - prefix.length);
        const line = `${prefix}${padding}${written}"`;
        lines.push(line);
        size += Buffer.byteLength(line + eol);
        expected.push({ action: 'SET', data: { type: `edge-${index}`, rate: `${padding}${read}` }, location: lines.length });
      });
      lines.push('SET,last,1');
      return { text: `${lines.join(eol)}${eol}`, expected, count: lines.length - 1 };
    }

    it('should read cells that lie across the blocks a csv file is read in', () => {
      const edges = [{ written: '€uro' }, { written: '\r\nbreak' }, { written: '""quoted""', read: '"quoted"' }];
      const { text, expected, count } = edgeRows(edges);
      write({ 'rates.yaml': ADD_CHANGE_SET, 'rates.csv': text });
      const rows = rowsOf(renderMigrationFile(directory, 'rates.yaml'));
      eq(rows.length, count);
      deq(rows.filter(({ data }) => data.type.startsWith('edge-')), expected);
      deq(rows.at(-1), { action: 'SET', data: { type: 'last', rate: '1' }, location: count + 1 });
    });

    it('should read a quoted cell whose line ending lies across the blocks a csv file is read in', () => {
      const { text, expected, count } = edgeRows([{ written: '', before: 2 }], '\r\n');
      write({ 'rates.yaml': ADD_CHANGE_SET, 'rates.csv': text });
      const rows = rowsOf(renderMigrationFile(directory, 'rates.yaml'));
      eq(rows.length, count);
      deq(rows.filter(({ data }) => data.type.startsWith('edge-')), expected);
    });

    it('should number a faulty row that lies beyond the first block of a csv file', () => {
      const { text, count } = edgeRows([{ written: 'x' }]);
      write({ 'rates.yaml': ADD_CHANGE_SET, 'rates.csv': `${text}SET,short\n` });
      throws(() => renderMigrationFile(directory, 'rates.yaml'), { message: `Error parsing ${path.join(directory, 'rates.csv')}:${count + 2} - Too few fields: expected 3 fields but parsed 2` });
    });

    it('should report a malformed quote late in a csv file before a row of the wrong length early in it', () => {
      const { text, count } = edgeRows([{ written: 'x' }]);
      write({ 'rates.yaml': ADD_CHANGE_SET, 'rates.csv': `fby_action,type,rate\nSET,short\n${text.slice(text.indexOf('\n') + 1)}SET,late,"bad"quote"\n` });
      throws(() => renderMigrationFile(directory, 'rates.yaml'), { message: `Error parsing ${path.join(directory, 'rates.csv')}:${count + 3} - Trailing quote on quoted field is malformed` });
    });

    it('should report a row of the wrong length late in a csv file before a missing action early in it', () => {
      write({ 'rates.yaml': ADD_CHANGE_SET, 'rates.csv': `fby_action,type,rate\n,standard,1\n${csv(1500).slice(csv(0).length + 1)}\nSET,short\n` });
      throws(() => renderMigrationFile(directory, 'rates.yaml'), { message: `Error parsing ${path.join(directory, 'rates.csv')}:1503 - Too few fields: expected 3 fields but parsed 2` });
    });

    it('should report a missing action beyond the first statement of a csv file', () => {
      write({ 'rates.yaml': ADD_CHANGE_SET, 'rates.csv': `${csv(1500)}\n,standard,1\n` });
      throws(() => renderMigrationFile(directory, 'rates.yaml'), { message: `Error parsing ${path.join(directory, 'rates.csv')}:1502 - Missing action` });
    });

    it('should read a csv file that begins with a byte order mark and ends its lines with a carriage return and line feed', () => {
      write({ 'rates.yaml': ADD_CHANGE_SET, 'rates.csv': '\ufefffby_action,type,rate\r\nSET,standard,"0\r\n.20"\r\n\r\nSET,reduced,0.05\r\n' });
      deq(rowsOf(renderMigrationFile(directory, 'rates.yaml')), [
        { action: 'SET', data: { type: 'standard', rate: '0\r\n.20' }, location: 2 },
        { action: 'SET', data: { type: 'reduced', rate: '0.05' }, location: 4 },
      ]);
    });
  });

  describe('migrations', () => {

    let filby;

    before(async () => {
      filby = new TestFilby({
        nukeCustomObjects: async (tx) => {
          await tx.query('DROP TABLE IF EXISTS vat_rate_v1');
          await tx.query('DROP FUNCTION IF EXISTS get_vat_rate_v1_aggregate');
          await tx.query('DROP TABLE IF EXISTS vat_note_v1');
          await tx.query('DROP FUNCTION IF EXISTS get_vat_note_v1_aggregate');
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

    async function migrate(directives) {
      write({ '.marvrc': JSON.stringify({ directives: { audit: false, ...directives } }) });
      const instance = new Filby({ database: filby.config.database, migrations: [directory] });
      try {
        await instance.init();
      } finally {
        await instance.stop();
      }
    }

    async function query(text) {
      const { rows } = await filby.withTransaction((tx) => tx.query(text));
      return rows;
    }

    it('should apply every row of a csv file of several thousand rows to its change set', async () => {
      write({ '001.rates.yaml': `${ADD_ENTITY}\n${ADD_CHANGE_SET}`, 'rates.csv': csv(2500) });
      await migrate();
      deq(await query('SELECT c.description, count(*)::INT AS rows, min(r.rate) AS lowest, max(r.rate) AS highest FROM vat_rate_v1 r JOIN fby_change_set c ON c.id = r.fby_change_set_id GROUP BY c.description'), [
        { description: '2024 Rates', rows: 2500, lowest: '0', highest: '2499' },
      ]);
    });

    it('should apply the rows of each change set of a migration to that change set', async () => {
      write({ '001.rates.yaml': `${ADD_ENTITY}\n${ADD_CHANGE_SET}\n${ADD_LATER_CHANGE_SET}`, 'rates.csv': csv(1500), 'later.csv': csv(1200, { from: 5000 }) });
      await migrate();
      deq(await query('SELECT c.description, count(*)::INT AS rows FROM vat_rate_v1 r JOIN fby_change_set c ON c.id = r.fby_change_set_id GROUP BY c.description ORDER BY c.description'), [
        { description: '2024 Rates', rows: 1500 },
        { description: '2025 Rates', rows: 1201 },
      ]);
    });

    it('should apply none of a migration when a late row of a csv file is refused, and all of it once the row is corrected', async () => {
      write({ '001.rates.yaml': `${ADD_ENTITY}\n${ADD_CHANGE_SET}`, 'rates.csv': csv(2500, { rate: (i) => (i === 2400 ? 'lots' : i) }) });
      await rejects(() => migrate(), { message: '001.rates.yaml: ./rates.csv:2402 - invalid input syntax for type numeric: "lots"' });
      deq(await query('SELECT (SELECT count(*)::INT FROM fby_entity) AS entities, (SELECT count(*)::INT FROM fby_change_set) AS change_sets'), [{ entities: 0, change_sets: 0 }]);

      write({ 'rates.csv': csv(2500) });
      await migrate();
      deq(await query('SELECT count(*)::INT AS rows FROM vat_rate_v1'), [{ rows: 2500 }]);
    });

    it('should apply a migration that declares a reference and loads a csv file of several thousand rows', async () => {
      const addNote = ['- operation: ADD_ENTITY', '  name: VAT Note', '  fields:', '    type:', '      type: TEXT', '      references: VAT Rate@1', '    note: TEXT', '  key:', '    - type'].join('\n');
      write({ '001.rates.yaml': `${ADD_ENTITY}\n${addNote}\n${ADD_CHANGE_SET}`, 'rates.csv': csv(2500) });
      await migrate();
      deq(await query('SELECT (SELECT count(*)::INT FROM vat_rate_v1) AS rows, (SELECT count(*)::INT FROM fby_entity_reference) AS entity_references'), [{ rows: 2500, entity_references: 1 }]);
    });

    it('should warn of an unsupported directive once for a migration of many statements', async (t) => {
      const warn = t.mock.method(console, 'warn', () => {});
      write({ '001.rates.yaml': `${ADD_ENTITY}\n${ADD_CHANGE_SET}`, 'rates.csv': csv(2500) });
      await migrate({ colour: 'blue' });
      eq(warn.mock.calls.filter(({ arguments: [message] }) => message.startsWith('Ignoring unsupported directives')).length, 1);
    });

    it('should report a fault in the last csv file of a migration before a row that the database refuses in the first', async () => {
      write({ '001.rates.yaml': `${ADD_ENTITY}\n${ADD_CHANGE_SET}\n${ADD_LATER_CHANGE_SET}`, 'rates.csv': csv(3, { rate: () => 'lots' }), 'later.csv': `${csv(1500)}\nSET,short\n` });
      await rejects(() => migrate(), { message: `Error parsing ${path.join(directory, 'later.csv')}:1502 - Too few fields: expected 3 fields but parsed 2` });
    });
  });
});
