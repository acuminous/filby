import { describe, expect, it, vi } from 'vitest';

import type { EntityField } from '../../src/types';
import { type Rows, checkSheet, requestOf } from '../../src/workbook/check';
import { Sheet } from '../../src/workbook/sheet';
import { CODE, GRADE, NAME, PRICE, SEASON, TAGS, added, loadedSheet } from './fixtures';

const [DC, GS, PR] = [0, 1, 2];
const LONDON = { zone: 'Europe/London', effective: new Date('2027-06-01T00:00:00+01:00') };

const field = (name: string, type: string, key = false): EntityField => ({ name, type, key, nullable: !key, since: null });
const passing = () => vi.fn(async (_: Rows) => ({ failures: [] }));

describe('the rows that Check sends', () => {
  it('are the added and changed rows, whole, under the names of their fields, with nothing compared', () => {
    const sheet = loadedSheet();
    sheet.edit([{ row: GS, column: NAME, value: 'Sands' }]);
    const row = added(sheet, PR, { [CODE]: 'NQ', [SEASON]: '2027', [TAGS]: '{sea,"surf, wind"}' });
    expect(requestOf(sheet, LONDON)).toEqual({
      rows: [GS, row],
      restored: [GS, row],
      body: {
        effective: '2027-05-31T23:00:00.000Z',
        compare: false,
        fields: ['Code', 'Season', 'Name', 'Grade', 'Price', 'Open', 'Details', 'Tags'],
        rows: [
          ['GS', '2026', 'Sands', 'B', '8.00', 'false', null, '{}'],
          ['NQ', '2027', null, null, null, null, null, '{sea,"surf, wind"}'],
        ],
      },
    });
  });

  it('give the key of each deleted row, after the rows that are set', () => {
    const sheet = loadedSheet();
    sheet.edit([{ row: GS, column: NAME, value: 'Sands' }]);
    sheet.deleteRows([DC, GS]);
    expect(requestOf(sheet, LONDON)).toMatchObject({ rows: [DC, GS], body: { rows: [], deleted: [['DC', '2026'], ['GS', '2026']] } });
  });

  it('give what the change set that ends the change would put back and delete, when the change ends', () => {
    const sheet = loadedSheet();
    sheet.edit([{ row: GS, column: NAME, value: 'Sands' }]);
    sheet.deleteRows([DC]);
    const row = added(sheet, PR, { [CODE]: 'NQ', [SEASON]: '2027' });
    const other = loadedSheet();
    other.edit([{ row: PR, column: NAME, value: 'Rose' }]);
    const until = { effective: new Date('2027-09-01T00:00:00+01:00'), description: 'Summer expiry' };
    const request = requestOf(sheet, { ...LONDON, until, others: [Object.assign(other, { entity: { name: 'Beach', version: 1 } })] });
    expect(request.restored).toEqual([DC, GS, row]);
    expect(request.body.until).toMatchObject({ effective: '2027-08-31T23:00:00.000Z', description: 'Summer expiry', deleted: [['NQ', '2027']] });
    expect(request.body.until?.rows.map((cells) => cells.slice(0, 3))).toEqual([
      ['DC', '2026', 'Devon Cliffs'],
      ['GS', '2026', 'Golden Sands'],
    ]);
    expect(request.body.others?.[0]?.until?.rows.map((cells) => cells.slice(0, 3))).toEqual([['PR', '2026', null]]);
    expect(requestOf(sheet, LONDON).body.until).toBeUndefined();
  });

  it('carry each date and time as its cell shows it, with its offset', () => {
    const sheet = new Sheet({ entity: { fields: [field('code', 'TEXT', true), field('opens', 'TIMESTAMP WITH TIME ZONE'), field('name', 'TEXT')] }, enums: [], zone: 'Europe/London' });
    sheet.append([
      { code: 'DC', opens: '2027-03-01T09:00:00.000Z', name: 'Devon Cliffs' },
      { code: 'PR', opens: '2027-06-01T08:00:00.000Z', name: 'Primrose' },
    ]);
    sheet.finish();
    added(sheet, 1, { 0: 'GS', 1: '2027-06-01 09:00' });
    sheet.edit([
      { row: 0, column: 1, value: '2027-03-02T09:00:00Z' },
      { row: 1, column: 2, value: 'Primrose Valley' },
    ]);
    expect(requestOf(sheet, LONDON).body.rows).toEqual([
      ['DC', '2027-03-02T09:00:00Z', 'Devon Cliffs'],
      ['PR', '2027-06-01 09:00:00+01:00', 'Primrose Valley'],
      ['GS', '2027-06-01 09:00:00+01:00', null],
    ]);
  });
});

describe('Check', () => {
  it('sends nothing when nothing has been added, changed or deleted, and finds no failures', async () => {
    const sheet = loadedSheet();
    const send = passing();
    expect(await checkSheet(sheet, { ...LONDON, send })).toBe(0);
    expect(send).not.toHaveBeenCalled();
    expect(sheet.checks).toBe(1);
  });

  it('sends the rows when the checks the browser makes pass, and finds no failures when the server finds none', async () => {
    const sheet = loadedSheet();
    sheet.edit([{ row: GS, column: NAME, value: 'Sands' }]);
    const send = passing();
    expect(await checkSheet(sheet, { ...LONDON, send })).toBe(0);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]?.[0]).toEqual(requestOf(sheet, LONDON).body);
    expect(sheet.failureCount).toBe(0);
  });

  it.each([
    ['a value outside the list of an enum', (sheet: Sheet) => sheet.paste({ rows: [GS], column: GRADE }, [['Z']]), 1],
    ['a duplicate key', (sheet: Sheet) => added(sheet, DC, { [CODE]: 'DC', [SEASON]: '2026' }), 4],
  ])('does not send the rows while the sheet has %s', async (_, spoil, count) => {
    const sheet = loadedSheet();
    spoil(sheet);
    const send = passing();
    expect(await checkSheet(sheet, { ...LONDON, send })).toBe(count);
    expect(send).not.toHaveBeenCalled();
  });

  it('marks the empty key of a row she added, and does not send the rows', async () => {
    const sheet = loadedSheet();
    const row = added(sheet, DC, { [CODE]: 'NQ' });
    const send = passing();
    expect(await checkSheet(sheet, { ...LONDON, send })).toBe(1);
    expect(send).not.toHaveBeenCalled();
    expect(sheet.failure(row, SEASON)).toEqual({ kind: 'nullKey', message: 'Season needs a value.' });
    sheet.edit([{ row, column: SEASON, value: '2027' }]);
    expect(sheet.failure(row, SEASON)).toBeUndefined();
    expect(await checkSheet(sheet, { ...LONDON, send })).toBe(0);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('marks each cell the server fails with its message, and each row the server fails as a whole', async () => {
    const sheet = loadedSheet();
    sheet.edit([{ row: GS, column: PRICE, value: 'dear' }]);
    const row = added(sheet, PR, { [CODE]: 'NQ', [SEASON]: '2027' });
    const failures = [
      { row: 0, field: 'Price', message: "Price 'dear' is not a valid number." },
      { row: 0, field: 'Name', message: 'value too long' },
      { row: 1, message: "This row fails the check 'named'." },
    ];
    expect(await checkSheet(sheet, { ...LONDON, send: async () => ({ failures }) })).toBe(3);
    expect(sheet.failure(GS, PRICE)).toEqual({ kind: 'check', message: "Price 'dear' is not a valid number." });
    expect(sheet.failure(GS, NAME)).toEqual({ kind: 'check', message: 'value too long' });
    expect(sheet.rowFailure(row)).toEqual({ kind: 'check', message: "This row fails the check 'named'." });
    expect(sheet.failure(DC, PRICE)).toBeUndefined();
  });

  it('marks a failure with the check the server names for it', async () => {
    const sheet = loadedSheet();
    const row = added(sheet, PR, { [CODE]: 'NQ', [SEASON]: '2027' });
    const failures = [{ row: 0, message: "This row fails the check 'named'.", check: 'named' }];
    expect(await checkSheet(sheet, { ...LONDON, send: async () => ({ failures }) })).toBe(1);
    expect(sheet.rowFailure(row)).toEqual({ kind: 'check', message: "This row fails the check 'named'.", check: 'named' });
  });

  it('removes the marks of the Check before', async () => {
    const sheet = loadedSheet();
    sheet.edit([{ row: GS, column: PRICE, value: '9' }]);
    await checkSheet(sheet, { ...LONDON, send: async () => ({ failures: [{ row: 0, field: 'Price', message: 'too dear' }] }) });
    expect(sheet.failureCount).toBe(1);
    expect(await checkSheet(sheet, { ...LONDON, send: passing() })).toBe(0);
    expect(sheet.failure(GS, PRICE)).toBeUndefined();
  });

  it('marks the whole row for a failure in a field the sheet does not have', async () => {
    const sheet = loadedSheet();
    sheet.edit([{ row: GS, column: PRICE, value: '9' }]);
    await checkSheet(sheet, { ...LONDON, send: async () => ({ failures: [{ row: 0, field: 'Width', message: 'Width needs a value.' }] }) });
    expect(sheet.rowFailure(GS)).toEqual({ kind: 'check', message: 'Width needs a value.' });
  });

  it('sends the rows again when the sheet changed while the server was checking, and marks what the second answer says', async () => {
    const sheet = loadedSheet();
    sheet.edit([{ row: GS, column: PRICE, value: 'dear' }]);
    const send = vi.fn(async ({ rows }: Rows) => {
      if (send.mock.calls.length === 1) added(sheet, DC, { [CODE]: 'AA', [SEASON]: '2027', [PRICE]: 'cheap' });
      return { failures: rows.map((_, row) => ({ row, field: 'Price', message: `Row ${row} of ${rows.length}` })) };
    });
    expect(await checkSheet(sheet, { ...LONDON, send })).toBe(2);
    expect(send).toHaveBeenCalledTimes(2);
    expect(sheet.failure(GS, PRICE)).toEqual({ kind: 'check', message: 'Row 1 of 2' });
  });

  it('leaves the sheet as it was when the request fails', async () => {
    const sheet = loadedSheet();
    sheet.edit([{ row: GS, column: PRICE, value: 'dear' }]);
    await checkSheet(sheet, { ...LONDON, send: async () => ({ failures: [{ row: 0, field: 'Price', message: 'too dear' }] }) });
    const failing = async () => {
      throw new Error('The server could not be reached');
    };
    await expect(checkSheet(sheet, { ...LONDON, send: failing })).rejects.toThrow('The server could not be reached');
    expect(sheet.failure(GS, PRICE)).toEqual({ kind: 'check', message: 'too dear' });
  });

  it('refuses an answer that is not a list of failures', async () => {
    const sheet = loadedSheet();
    sheet.edit([{ row: GS, column: PRICE, value: 'dear' }]);
    for (const answer of [{}, { failures: 'none' }, { failures: [{ row: 'first', message: 'No' }] }, { failures: [{ row: 0 }] }, null]) {
      await expect(checkSheet(sheet, { ...LONDON, send: async () => answer as never })).rejects.toThrow('The answer is not a list of failures');
    }
    expect(sheet.failureCount).toBe(0);
  });

  it('does not check a sheet that is still loading', async () => {
    const sheet = new Sheet({ entity: { fields: [field('code', 'TEXT', true)] }, enums: [] });
    await expect(checkSheet(sheet, { ...LONDON, send: passing() })).rejects.toThrow('still loading');
  });
});
