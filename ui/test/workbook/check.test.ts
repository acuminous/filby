import { describe, expect, it, vi } from 'vitest';

import type { EntityField } from '../../src/types';
import { type Rows, checkSheet, requestOf, sent } from '../../src/workbook/check';
import { Sheet } from '../../src/workbook/sheet';
import { columnsOf } from '../../src/workbook/values';
import { CODE, ENUMS, GRADE, NAME, PRICE, SEASON, TAGS, added, loadedSheet } from './fixtures';

const [DC, GS, PR] = [0, 1, 2];
const LONDON = { zone: 'Europe/London', effective: new Date('2027-06-01T00:00:00+01:00') };
const WINTER = { zone: 'Europe/London', effective: new Date('2027-01-01T00:00:00Z') };
const KOLKATA = { zone: 'Asia/Kolkata', effective: new Date('2027-01-01T00:00:00Z') };
const NEW_YORK = { zone: 'America/New_York', effective: new Date('2027-01-01T00:00:00Z') };

const field = (name: string, type: string, key = false): EntityField => ({ name, type, key, nullable: !key, since: null });
const column = (type: string) => columnsOf({ fields: [field('at', type)] }, ENUMS)[0] as ReturnType<typeof columnsOf>[number];
const passing = () => vi.fn(async (_: Rows) => ({ failures: [] }));

describe('what a cell sends', () => {
  it.each([
    ['TEXT', 'Devon Cliffs', 'Devon Cliffs'],
    ['TEXT', '2027-06-01 09:00', '2027-06-01 09:00'],
    ['INTEGER', ' 12', ' 12'],
    ['JSONB', '{"a":1}', '{"a":1}'],
    ['TIMESTAMP', '2027-06-01 09:00', '2027-06-01 09:00'],
    ['TIMESTAMP WITHOUT TIME ZONE', '2027-06-01 09:00', '2027-06-01 09:00'],
    ['TIME', '09:00', '09:00'],
    ['DATE', '2027-06-01', '2027-06-01'],
  ])('is the text of a %s cell as it stands: %j', (type, text, expected) => {
    expect(sent(column(type), text, LONDON)).toBe(expected);
  });

  it('is nothing for a blank cell of any type', () => {
    for (const type of ['TEXT', 'TEXT[]', 'TIMESTAMP WITH TIME ZONE', 'TIMETZ']) expect(sent(column(type), null, LONDON)).toBeNull();
  });

  it.each([
    ['2027-06-01 09:00', '2027-06-01 09:00 Europe/London'],
    ['2027-06-01T09:00:00', '2027-06-01T09:00:00 Europe/London'],
    ['2027-06-01T09:00:00.250', '2027-06-01T09:00:00.250 Europe/London'],
    ['2027-06-01', '2027-06-01 Europe/London'],
    ['1 June 2027 09:00', '1 June 2027 09:00 Europe/London'],
    ['2027-06-01 9:00 PM', '2027-06-01 9:00 PM Europe/London'],
    ['2027-06-01 09:00 ', '2027-06-01 09:00 Europe/London'],
  ])('has the time zone of the workbook after a value for a field with a time zone that names none: %j', (text, expected) => {
    for (const type of ['TIMESTAMP WITH TIME ZONE', 'timestamp with time zone', 'TIMESTAMPTZ', 'TIMESTAMP(3) WITH TIME ZONE', 'timestamptz(0)']) expect(sent(column(type), text, LONDON), type).toBe(expected);
  });

  it.each(['2027-06-01T09:00:00Z', '2027-06-01T09:00:00.000Z', '2027-06-01 09:00z', '2027-06-01 09:00+01', '2027-06-01 09:00:00+01:00', '2027-06-01T09:00:00-0500', '2027-06-01 09:00 -05:30', '2027-06-01 09:00 UTC', '2027-06-01 09:00 utc', '2027-06-01 09:00 BST', '2027-06-01 09:00 Europe/London', '2027-06-01 09:00 America/Argentina/Buenos_Aires', '2027-06-01 09:00 Etc/GMT+5', 'infinity', '-infinity', 'Infinity', 'epoch'])('leaves a value that names a zone, or needs none, as it stands: %j', (text) => {
    expect(sent(column('TIMESTAMP WITH TIME ZONE'), text, LONDON)).toBe(text);
  });

  it.each([
    ['09:00', LONDON, '09:00 +01:00'],
    ['09:00:30.5', LONDON, '09:00:30.5 +01:00'],
    ['09:00', WINTER, '09:00 +00:00'],
    ['09:00', KOLKATA, '09:00 +05:30'],
    ['09:00', NEW_YORK, '09:00 -05:00'],
    ['9:00 PM', NEW_YORK, '9:00 PM -05:00'],
  ])('has the offset of the workbook at its effective date after a time of day that names none, because PostgreSQL takes no named zone there: %j', (text, workbook, expected) => {
    for (const type of ['TIME WITH TIME ZONE', 'TIMETZ', 'time(3) with time zone']) expect(sent(column(type), text, workbook), type).toBe(expected);
  });

  it.each(['09:00+01', '09:00:00-05:30', '09:00Z', '09:00 UTC', '09:00 PST'])('leaves a time of day that names a zone as it stands: %j', (text) => {
    expect(sent(column('TIMETZ'), text, LONDON)).toBe(text);
  });

  it.each(['TSTZRANGE', 'TSTZMULTIRANGE'])('leaves a range of %s for the server to refuse', (type) => {
    expect(sent(column('TSTZRANGE'), '[2027-06-01 09:00,2027-06-02 09:00)', LONDON)).toBe('[2027-06-01 09:00,2027-06-02 09:00)');
    expect(sent(column(type), '2027-06-01 09:00', LONDON)).not.toContain('Europe/London');
  });

  it('gives each value of a list of timestamps or times of day the zone it lacks', () => {
    expect(sent(column('TIMESTAMP WITH TIME ZONE[]'), '{"2027-06-01 09:00","2027-06-01 09:00+02",NULL,infinity}', LONDON)).toBe('{"2027-06-01 09:00 Europe/London","2027-06-01 09:00+02",NULL,infinity}');
    expect(sent(column('TIMETZ[]'), '{09:00,10:00Z}', LONDON)).toBe('{"09:00 +01:00",10:00Z}');
    expect(sent(column('TIMESTAMPTZ[]'), '{}', LONDON)).toBe('{}');
  });

  it.each(['{sea,cliff}', '{"a \\"quoted\\" value","back\\\\slash","a,b"}', '{"NULL",NULL,""}', '{}'])('is a list as the sheet holds it, which is how PostgreSQL writes an array: %j', (text) => {
    expect(sent(column('TEXT[]'), text, LONDON)).toBe(text);
    expect(sent(column('grade[]'), text, LONDON)).toBe(text);
  });
});

describe('the rows that Check sends', () => {
  it('are the added and changed rows, whole, under the names of their fields, with nothing compared', () => {
    const sheet = loadedSheet();
    sheet.edit([{ row: GS, column: NAME, value: 'Sands' }]);
    const row = added(sheet, PR, { [CODE]: 'NQ', [SEASON]: '2027', [TAGS]: '{sea,"surf, wind"}' });
    expect(requestOf(sheet, LONDON)).toEqual({
      rows: [GS, row],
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

  it('leave out a deleted row', () => {
    const sheet = loadedSheet();
    sheet.edit([{ row: GS, column: NAME, value: 'Sands' }]);
    sheet.deleteRows([DC, GS]);
    expect(requestOf(sheet, LONDON)).toMatchObject({ rows: [], body: { rows: [] } });
  });

  it('carry the time zone of the workbook on a value that names none', () => {
    const sheet = new Sheet({ entity: { fields: [field('code', 'TEXT', true), field('opens', 'TIMESTAMP WITH TIME ZONE'), field('daily', 'TIMETZ')] }, enums: [] });
    sheet.append([{ code: 'DC', opens: '2027-03-01T09:00:00.000Z', daily: '09:00:00+00' }]);
    sheet.finish();
    added(sheet, DC, { 0: 'GS', 1: '2027-03-01 09:00', 2: '10:00' });
    sheet.edit([{ row: DC, column: 2, value: '08:30' }]);
    expect(requestOf(sheet, LONDON).body.rows).toEqual([
      ['DC', '2027-03-01T09:00:00.000Z', '08:30 +01:00'],
      ['GS', '2027-03-01 09:00 Europe/London', '10:00 +01:00'],
    ]);
  });
});

describe('Check', () => {
  it('sends nothing when nothing has been added or changed, and finds no failures', async () => {
    const sheet = loadedSheet();
    sheet.deleteRows([PR]);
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
    expect(sheet.failure(row, SEASON)).toEqual({ kind: 'nullKey', message: 'Season is empty' });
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
      { row: 0, field: 'Price', message: 'invalid input syntax for type numeric: "dear"' },
      { row: 0, field: 'Name', message: 'value too long' },
      { row: 1, message: "Fails the check 'named'" },
    ];
    expect(await checkSheet(sheet, { ...LONDON, send: async () => ({ failures }) })).toBe(3);
    expect(sheet.failure(GS, PRICE)).toEqual({ kind: 'check', message: 'invalid input syntax for type numeric: "dear"' });
    expect(sheet.failure(GS, NAME)).toEqual({ kind: 'check', message: 'value too long' });
    expect(sheet.rowFailure(row)).toEqual({ kind: 'check', message: "Fails the check 'named'" });
    expect(sheet.failure(DC, PRICE)).toBeUndefined();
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
    await checkSheet(sheet, { ...LONDON, send: async () => ({ failures: [{ row: 0, field: 'Width', message: 'A value is required' }] }) });
    expect(sheet.rowFailure(GS)).toEqual({ kind: 'check', message: 'A value is required' });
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
