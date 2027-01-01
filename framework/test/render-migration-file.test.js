import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { match, ok, throws } from 'node:assert';
import { describe, it, beforeEach, afterEach } from 'node:test';

import pg from 'pg';

import { renderMigrationFile } from '../index.js';

const CHANGE_SET = [
  '- operation: ADD_CHANGE_SET',
  '  description: 2024 Rates',
  '  effective: 2024-04-05T00:00:00Z',
  '  changes:',
  '    - entity: VAT Rate@1',
  '      source: ./rates.csv',
].join('\n');

describe('renderMigrationFile', () => {

  let directory;

  beforeEach(() => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'filby-render-'));
  });

  afterEach(() => {
    fs.rmSync(directory, { recursive: true, force: true });
  });

  function write(files) {
    for (const [name, content] of Object.entries(files)) fs.writeFileSync(path.join(directory, name), content);
  }

  it('should render a change set with the rows of its csv file', () => {
    write({ 'rates.yaml': CHANGE_SET, 'rates.csv': 'fby_action,type,rate\nSET,standard,0.20\nDELETE,reduced,\n' });
    const sql = renderMigrationFile(directory, 'rates.yaml');
    match(sql, /"action":"SET","data":\{"type":"standard","rate":"0.20"\}/);
    match(sql, /"action":"DELETE","data":\{"type":"reduced","rate":null\}/);
  });

  it('should escape the rows of a csv file as node-pg does', () => {
    write({ 'rates.yaml': CHANGE_SET, 'rates.csv': 'fby_action,type,rate\nSET,"it\'s a ""quoted"" \\ value",0.20\n' });
    const rows = [{ action: 'SET', data: { type: 'it\'s a "quoted" \\ value', rate: '0.20' }, location: 2 }];
    ok(renderMigrationFile(directory, 'rates.yaml').includes(`v_rows CONSTANT json := ${pg.escapeLiteral(JSON.stringify(rows))};`));
  });

  it('should render a file that refers to an entity no other file is there to declare', () => {
    write({ 'pitches.yaml': "- operation: ADD_ENTITY\n  name: Pitch\n  fields:\n    Code: TEXT\n    Park Code:\n      type: TEXT\n      references: Park@1\n  key:\n    - Code\n" });
    match(renderMigrationFile(directory, 'pitches.yaml'), /fby_add_entity_reference\('pitches\.yaml', e\.id, 'Park', '1'/);
  });

  it('should refuse a sql migration', () => {
    write({ 'custom.sql': 'DELETE FROM vat_rate_v1;' });
    throws(() => renderMigrationFile(directory, 'custom.sql'), { message: 'custom.sql: Filby does not apply SQL migrations from your migrations directories. Rewrite it as a YAML or JSON migration, or run it with another tool' });
  });

  it('should reject a migration the schema refuses', () => {
    write({ 'rates.yaml': CHANGE_SET.replace('  effective: 2024-04-05T00:00:00Z\n', '') });
    throws(() => renderMigrationFile(directory, 'rates.yaml'), { message: "rates.yaml: /0 must have required property 'effective'" });
  });

  it('should reject a csv file with a row of too few fields', () => {
    write({ 'rates.yaml': CHANGE_SET, 'rates.csv': 'fby_action,type,rate\nSET,standard\n' });
    throws(() => renderMigrationFile(directory, 'rates.yaml'), { message: `Error parsing ${path.join(directory, 'rates.csv')}:2 - Too few fields: expected 3 fields but parsed 2` });
  });

  it('should reject a csv file with no action', () => {
    write({ 'rates.yaml': CHANGE_SET, 'rates.csv': 'type,rate\nstandard,0.20\n' });
    throws(() => renderMigrationFile(directory, 'rates.yaml'), { message: `Frame for entity 'VAT Rate v1' does not specify an action and ${path.join(directory, 'rates.csv')} has no fby_action column` });
  });

  it('should reject a csv file that is missing', () => {
    write({ 'rates.yaml': CHANGE_SET });
    throws(() => renderMigrationFile(directory, 'rates.yaml'), /ENOENT/);
  });
});
