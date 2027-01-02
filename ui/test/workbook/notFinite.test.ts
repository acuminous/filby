import { describe, expect, it, vi } from 'vitest';

import type { Document, EntityField } from '../../src/types';
import { type Rows, checkSheet, requestOf } from '../../src/workbook/check';
import { Sheet } from '../../src/workbook/sheet';
import { frameOf } from '../../src/workbook/write';

const field = (name: string, type: string, key = false): EntityField => ({ name, type, key, nullable: !key, since: null });

const FIELDS = [field('Code', 'TEXT', true), field('Level', 'REAL'), field('Read', 'TIMESTAMP WITH TIME ZONE'), field('Installed', 'DATE'), field('Levels', 'REAL[]'), field('Name', 'TEXT')];
const [CODE, LEVEL, READ, INSTALLED, LEVELS, NAME] = [0, 1, 2, 3, 4, 5] as const;
const [A, B, C] = [0, 1, 2];
const RECORDS: Document[] = [
  { Code: 'A', Level: 1.5, Read: '2026-03-01T09:00:00.000Z', Installed: '2026-03-01', Levels: [1.5], Name: 'Weir' },
  { Code: 'B', Level: 'NaN', Read: null, Installed: null, Levels: null, Name: 'Lock' },
  { Code: 'C', Level: 2.5, Read: null, Installed: null, Levels: null, Name: 'NaN' },
];
const NOT_FINITE = { kind: 'stored', message: "Value 'NaN' is not a finite value, which a REAL field needs" };
const WORKBOOK = { effective: new Date('2027-06-01T00:00:00Z') };

function sheetOf(records: Document[] = RECORDS, fields = FIELDS) {
  const sheet = new Sheet({ entity: { fields, name: 'Gauge', version: 1 }, enums: [] });
  sheet.append(records);
  sheet.finish();
  return sheet;
}

function holding(values: Partial<Document>) {
  return sheetOf([{ Code: 'B', Level: null, Read: null, Installed: null, Levels: null, Name: null, ...values }]);
}

describe('a value in force that is not finite', () => {
  it('is shown as it was given, and fails from the moment the sheet has loaded', () => {
    const sheet = sheetOf();
    expect(sheet.value(B, LEVEL)).toBe('NaN');
    expect(sheet.failure(B, LEVEL)).toEqual(NOT_FINITE);
    expect(sheet.failures()).toEqual([{ row: B, column: LEVEL, failure: NOT_FINITE }]);
    expect(sheet.failureCount).toBe(1);
  });

  it.each([
    ['Level', 'Infinity', LEVEL, "Value 'Infinity' is not a finite value, which a REAL field needs"],
    ['Level', '-Infinity', LEVEL, "Value '-Infinity' is not a finite value, which a REAL field needs"],
    ['Read', 'infinity', READ, "Value 'infinity' is not a finite value, which a TIMESTAMP WITH TIME ZONE field needs"],
    ['Installed', '-infinity', INSTALLED, "Value '-infinity' is not a finite value, which a DATE field needs"],
    ['Levels', [1.5, 'NaN'], LEVELS, "Value '{1.5,NaN}' is not a finite value, which a REAL[] field needs"],
  ])('fails in %s when it is %j', (name, value, column, message) => {
    expect(holding({ [name]: value }).failure(0, column)).toEqual({ kind: 'stored', message });
  });

  it('does not fail in a field of text, or in a date that is NaN', () => {
    expect(sheetOf().failure(C, NAME)).toBeUndefined();
    expect(holding({ Installed: 'NaN' }).failureCount).toBe(0);
  });

  it('fails in a key field, which cannot be typed over', () => {
    const sheet = sheetOf([{ Code: 'A', Level: 'NaN' }], [field('Code', 'TEXT', true), field('Level', 'REAL', true)]);
    expect(sheet.failure(0, 1)?.kind).toBe('stored');
  });

  it('does not stop a change set made from other rows, and is not written', () => {
    const sheet = sheetOf();
    sheet.edit([{ row: A, column: NAME, value: 'Sluice' }]);
    expect(sheet.check()).toEqual([]);
    expect(sheet.stopping).toBe(0);
    expect(sheet.failureCount).toBe(1);
    expect(frameOf(sheet)?.set).toEqual([['A', '1.5', '2026-03-01 09:00:00+00:00', '2026-03-01', '{1.5}', 'Sluice']]);
    expect(requestOf(sheet, WORKBOOK).rows).toEqual([A]);
  });

  it('passes a Check of other rows, and still fails after it', async () => {
    const sheet = sheetOf();
    sheet.edit([{ row: A, column: NAME, value: 'Sluice' }]);
    const send = vi.fn(async (_: Rows) => ({ failures: [] }));
    expect(await checkSheet(sheet, { ...WORKBOOK, send })).toBe(0);
    expect(send).toHaveBeenCalledTimes(1);
    expect(sheet.failures()).toEqual([{ row: B, column: LEVEL, failure: NOT_FINITE }]);
  });

  it('stops a change set that changes another cell of its row, without asking the server', async () => {
    const sheet = sheetOf();
    sheet.edit([{ row: B, column: NAME, value: 'Sluice' }]);
    const send = vi.fn(async (_: Rows) => ({ failures: [] }));
    expect(sheet.check()).toEqual([{ row: B, column: LEVEL, failure: NOT_FINITE }]);
    expect(sheet.stopping).toBe(1);
    expect(await checkSheet(sheet, { ...WORKBOOK, send })).toBe(1);
    expect(send).not.toHaveBeenCalled();
    expect(sheet.failure(B, LEVEL)).toEqual(NOT_FINITE);
  });

  it('stops failing when a value is typed over it, and is written as that value', () => {
    const sheet = sheetOf();
    sheet.edit([{ row: B, column: LEVEL, value: '3.5' }]);
    expect(sheet.failure(B, LEVEL)).toBeUndefined();
    expect(sheet.failureCount).toBe(0);
    expect(sheet.check()).toEqual([]);
    expect(frameOf(sheet)?.set).toEqual([['B', '3.5', null, null, null, 'Lock']]);
  });

  it('stops failing when it is cleared', () => {
    const sheet = sheetOf();
    sheet.clear({ rows: [B], columns: [LEVEL] });
    expect(sheet.failureCount).toBe(0);
    expect(frameOf(sheet)?.set).toEqual([['B', null, null, null, null, 'Lock']]);
  });

  it('fails again when the value typed over it is undone, and stops when it is redone', () => {
    const sheet = sheetOf();
    sheet.edit([{ row: B, column: LEVEL, value: '3.5' }]);
    sheet.undo();
    expect(sheet.failure(B, LEVEL)).toEqual(NOT_FINITE);
    expect(sheet.stopping).toBe(0);
    sheet.redo();
    expect(sheet.failureCount).toBe(0);
  });

  it('fails again when the value typed over it is reverted', () => {
    const sheet = sheetOf();
    sheet.edit([{ row: B, column: LEVEL, value: '3.5' }]);
    sheet.revert({ rows: [B], columns: 'all' });
    expect(sheet.failures()).toEqual([{ row: B, column: LEVEL, failure: NOT_FINITE }]);
  });

  it('still fails when the same value is typed over it', () => {
    const sheet = sheetOf();
    sheet.edit([{ row: B, column: LEVEL, value: 'NaN' }]);
    expect(sheet.failure(B, LEVEL)).toEqual(NOT_FINITE);
    expect(sheet.counts.changed).toBe(0);
  });

  it('does not stop a change set that deletes its row', () => {
    const sheet = sheetOf();
    sheet.deleteRows([B]);
    expect(sheet.check()).toEqual([]);
    expect(sheet.stopping).toBe(0);
    expect(frameOf(sheet)?.deleted).toEqual([['B']]);
  });

  it('stops a change set that deletes its row when it is in the key', () => {
    const sheet = sheetOf([{ Code: 'A', Level: 'NaN' }], [field('Code', 'TEXT', true), field('Level', 'REAL', true)]);
    sheet.deleteRows([0]);
    expect(sheet.check()).toHaveLength(1);
  });

  it('leaves the failure that Check gave a value pasted over it', () => {
    const sheet = sheetOf();
    sheet.paste({ rows: [B], column: LEVEL }, [['Infinity']]);
    expect(sheet.failure(B, LEVEL)).toBeUndefined();
    sheet.mark([{ row: B, column: LEVEL, failure: { kind: 'check', message: 'refused' } }]);
    expect(sheet.failure(B, LEVEL)).toEqual({ kind: 'check', message: 'refused' });
  });

  it('is copied with its row as a value that Check is sent', () => {
    const sheet = sheetOf();
    const [copy] = sheet.copyRows([B]).added;
    sheet.edit([{ row: copy as number, column: CODE, value: 'D' }]);
    expect(sheet.failure(copy as number, LEVEL)).toBeUndefined();
    expect(sheet.check()).toEqual([]);
    expect(requestOf(sheet, WORKBOOK).body.rows).toEqual([['D', 'NaN', null, null, null, 'Lock']]);
  });

  it('is kept when the time zone of the sheet changes', () => {
    const sheet = holding({ Read: 'infinity' });
    sheet.rezone('Europe/London');
    expect(sheet.value(0, READ)).toBe('infinity');
    expect(sheet.failureCount).toBe(1);
  });
});
