import { describe, expect, it } from 'vitest';

import type { EntityField } from '../../src/types';
import { Sheet, type StoredSheet } from '../../src/workbook/sheet';
import { compareStamps, enteredStamp, momentOf, shownStamp } from '../../src/workbook/stamps';
import { columnsOf, compareCells, same } from '../../src/workbook/values';
import { offsetsOf } from '../../src/workbook/zones';
import { added } from './fixtures';

const HOUR = 3600000;
const LONDON = 'Europe/London';
const NEW_YORK = 'America/New_York';

const field = (name: string, type: string, key = false): EntityField => ({ name, type, key, nullable: !key, since: null });
const column = (type: string) => columnsOf({ fields: [field('at', type)] }, [])[0] as ReturnType<typeof columnsOf>[number];
const TIDE = [field('beach_code', 'TEXT', true), field('at', 'TIMESTAMP WITH TIME ZONE', true), field('tide', 'TEXT'), field('seen', 'TIMESTAMPTZ[]')];
const [BEACH, AT, TIDE_NAME, SEEN] = [0, 1, 2, 3];
const TIDES = [
  { beach_code: 'SANDY_BAY', at: '2027-03-27T23:17:00.000Z', tide: 'High', seen: null },
  { beach_code: 'SANDY_BAY', at: '2027-03-28T05:38:00.000Z', tide: 'Low', seen: ['2027-06-01T08:00:00.000Z', null] },
  { beach_code: 'SANDY_BAY', at: '2027-10-31T01:52:00.000Z', tide: 'Low', seen: [] },
];

function tides(zone = LONDON, records = TIDES) {
  const sheet = new Sheet({ entity: { fields: TIDE }, enums: [], zone });
  sheet.append(records);
  sheet.finish();
  return sheet;
}

const shownAt = (sheet: Sheet) => sheet.rows.map((row) => sheet.value(row, AT));

describe('the offsets a time on the clock has in a zone', () => {
  it.each([
    ['2027-06-01T09:00:00Z', LONDON, [HOUR]],
    ['2027-01-01T09:00:00Z', LONDON, [0]],
    ['2027-03-28T00:59:00Z', LONDON, [0]],
    ['2027-03-28T01:00:00Z', LONDON, []],
    ['2027-03-28T01:59:00Z', LONDON, []],
    ['2027-03-28T02:00:00Z', LONDON, [HOUR]],
    ['2027-10-31T00:59:00Z', LONDON, [HOUR]],
    ['2027-10-31T01:00:00Z', LONDON, [HOUR, 0]],
    ['2027-10-31T01:59:00Z', LONDON, [HOUR, 0]],
    ['2027-10-31T02:00:00Z', LONDON, [0]],
    ['2027-03-14T02:30:00Z', NEW_YORK, []],
    ['2027-11-07T01:30:00Z', NEW_YORK, [-4 * HOUR, -5 * HOUR]],
    ['2027-06-01T09:00:00Z', 'Asia/Kolkata', [5.5 * HOUR]],
    ['2027-06-01T09:00:00Z', 'UTC', [0]],
  ])('are, for %s read as the clock in %s, %j with the earlier moment first', (wall, zone, expected) => {
    expect(offsetsOf(zone, Date.parse(wall))).toEqual(expected);
  });
});

describe('a served date and time', () => {
  it.each([
    ['2027-06-01T08:00:00.000Z', LONDON, '2027-06-01 09:00:00+01:00'],
    ['2027-01-15T08:00:00.000Z', LONDON, '2027-01-15 08:00:00+00:00'],
    ['2027-03-28T00:59:59.000Z', LONDON, '2027-03-28 00:59:59+00:00'],
    ['2027-03-28T01:00:00.000Z', LONDON, '2027-03-28 02:00:00+01:00'],
    ['2027-10-31T00:30:00.000Z', LONDON, '2027-10-31 01:30:00+01:00'],
    ['2027-10-31T01:30:00.000Z', LONDON, '2027-10-31 01:30:00+00:00'],
    ['2027-06-01T08:00:00.000Z', 'UTC', '2027-06-01 08:00:00+00:00'],
    ['2027-06-01T08:00:00.000Z', NEW_YORK, '2027-06-01 04:00:00-04:00'],
    ['2027-01-01T02:00:00.000Z', NEW_YORK, '2026-12-31 21:00:00-05:00'],
    ['2027-06-01T08:00:00.000Z', 'Asia/Kolkata', '2027-06-01 13:30:00+05:30'],
    ['2027-06-01T08:00:00.250Z', LONDON, '2027-06-01 09:00:00.25+01:00'],
    ['2027-06-01T08:00:00.007Z', LONDON, '2027-06-01 09:00:00.007+01:00'],
    ['1971-06-01T12:00:00.000Z', 'Africa/Monrovia', '1971-06-01 11:15:30-00:44:30'],
  ])('%s shows in %s as %s, which is the same moment', (served, zone, expected) => {
    expect(shownStamp(served, zone)).toBe(expected);
    expect(same(column('TIMESTAMPTZ'), served, expected)).toBe(true);
  });

  it.each(['infinity', '-infinity', '-000043-03-15T12:00:00.000Z', '+012027-06-01T08:00:00.000Z', 'soon'])('is left as it was served when it is not a moment the Workbook reads: %j', (served) => {
    expect(shownStamp(served, LONDON)).toBe(served);
  });
});

describe('a date and time she enters', () => {
  it.each([
    ['2027-06-01 09:00', LONDON, '2027-06-01 09:00:00+01:00'],
    ['2027-06-01T09:00:00', LONDON, '2027-06-01 09:00:00+01:00'],
    [' 2027-06-01 9:00 ', LONDON, '2027-06-01 09:00:00+01:00'],
    ['2027-06-01 09:00:15.123456', LONDON, '2027-06-01 09:00:15.123456+01:00'],
    ['2027-06-01', LONDON, '2027-06-01 00:00:00+01:00'],
    ['2027-01-15 09:00', LONDON, '2027-01-15 09:00:00+00:00'],
    ['2027-06-01 09:00', 'UTC', '2027-06-01 09:00:00+00:00'],
    ['2027-06-01 09:00', NEW_YORK, '2027-06-01 09:00:00-04:00'],
    ['2027-06-01 09:00', 'Asia/Kolkata', '2027-06-01 09:00:00+05:30'],
    ['2027-03-28 00:59', LONDON, '2027-03-28 00:59:00+00:00'],
    ['2027-03-28 02:00', LONDON, '2027-03-28 02:00:00+01:00'],
  ])('with no zone, %j, takes the offset of %s at that time: %s', (typed, zone, expected) => {
    expect(enteredStamp(typed, zone)).toEqual({ value: expected });
  });

  it('takes the earlier of the two moments, which is summer time, in the hour the clocks repeat', () => {
    expect(enteredStamp('2027-10-31 01:30', LONDON)).toEqual({ value: '2027-10-31 01:30:00+01:00' });
    expect(enteredStamp('2027-11-07 01:30', NEW_YORK)).toEqual({ value: '2027-11-07 01:30:00-04:00' });
  });

  it.each([
    ['2027-03-28 01:30', LONDON],
    ['2027-03-28 01:00', LONDON],
    ['2027-03-28 01:59:59', LONDON],
    ['2027-03-14 02:30', NEW_YORK],
  ])('is refused when the clocks skip it: %s in %s', (typed, zone) => {
    expect(enteredStamp(typed, zone)).toEqual({ refused: `a valid date and time in ${zone}` });
  });

  it.each(['2027-06-01T09:00:00Z', '2027-06-01 09:00z', '2027-06-01 09:00+01', '2027-06-01 09:00:00+02:00', '2027-06-01T09:00:00-0500', '2027-06-01 09:00 -05:30', '2027-06-01 09:00 UTC', '2027-06-01 09:00 BST', '2027-06-01 09:00 Europe/Paris', '2027-06-01 09:00 America/Argentina/Buenos_Aires', 'infinity', '-infinity', 'Infinity', 'epoch'])('is kept as entered when it names a zone, or needs none: %j', (typed) => {
    expect(enteredStamp(typed, LONDON)).toEqual({ value: typed });
  });

  it.each(['9am tomorrow', '09:00', '2027-02-30 09:00', '2027-06-01 25:00', '2027-13-01', '01/06/2027 09:00', 'now'])('is refused when it names no zone and is not a date and time the Workbook reads: %j', (typed) => {
    expect(enteredStamp(typed, LONDON)).toEqual({ refused: 'a valid date and time' });
  });
});

describe('the moment of a date and time', () => {
  it.each([
    ['2027-06-01 09:00:00+01:00', '2027-06-01T08:00:00Z'],
    ['2027-06-01T09:00:00+0100', '2027-06-01T08:00:00.000Z'],
    ['2027-06-01 09:00+01', '2027-06-01 04:00:00-04:00'],
    ['2027-06-01 09:00:00.5+01:00', '2027-06-01T08:00:00.500Z'],
    ['2027-10-31 01:30:00+01:00', '2027-10-31T00:30:00Z'],
  ])('is the same for %s and %s', (one, other) => {
    expect(momentOf(one)).toEqual(momentOf(other));
    expect(compareStamps(one, other)).toBe(0);
  });

  it('has no reading for a value with no offset, or one the Workbook does not read', () => {
    for (const text of ['2027-06-01 09:00', '2027-06-01 09:00 Europe/Paris', 'infinity', '2027-06-01+01']) expect(momentOf(text), text).toBeUndefined();
  });

  it('orders the hour the clocks repeat by the moment and not by the text', () => {
    const texts = ['2027-10-31 01:30:00+00:00', '2027-10-31 02:10:00+00:00', '2027-10-31 01:30:00+01:00', '2027-10-31 01:10:00+00:00', '2027-10-31 01:30:00.5+01:00'];
    expect(texts.toSorted((a, b) => compareCells(column('TIMESTAMPTZ'), a, b))).toEqual(['2027-10-31 01:30:00+01:00', '2027-10-31 01:30:00.5+01:00', '2027-10-31 01:10:00+00:00', '2027-10-31 01:30:00+00:00', '2027-10-31 02:10:00+00:00']);
  });
});

describe('a sheet with dates and times', () => {
  it('shows each served value, and each value of a list, in its time zone with the offset', () => {
    const sheet = tides();
    expect(shownAt(sheet)).toEqual(['2027-03-27 23:17:00+00:00', '2027-03-28 06:38:00+01:00', '2027-10-31 01:52:00+00:00']);
    expect(sheet.value(1, SEEN)).toBe('{"2027-06-01 09:00:00+01:00",NULL}');
    expect(sheet.value(0, TIDE_NAME)).toBe('High');
  });

  it('gives a typed value its offset at once, in a key, a field and a list', () => {
    const sheet = tides();
    const row = added(sheet, 2, { [BEACH]: 'SANDY_BAY', [AT]: '2027-06-01 09:00', [SEEN]: '{"2027-01-01 10:00",2027-06-01T09:00:00Z,NULL,infinity}' });
    expect(sheet.value(row, AT)).toBe('2027-06-01 09:00:00+01:00');
    expect(sheet.value(row, SEEN)).toBe('{"2027-01-01 10:00:00+00:00",2027-06-01T09:00:00Z,NULL,infinity}');
  });

  it('refuses a time the clocks skip however it arrives, with the cell as it was', () => {
    const sheet = tides();
    const row = added(sheet, 2, { [BEACH]: 'SANDY_BAY' });
    const typed = sheet.edit([{ row, column: AT, value: '2027-03-28 01:30' }]);
    expect(typed.refused).toEqual([{ row, column: AT, reason: 'time', message: "at '2027-03-28 01:30' is not a valid date and time in Europe/London." }]);
    const pasted = sheet.paste({ rows: [row], column: AT }, [['2027-03-28 01:30', 'Low']]);
    expect(pasted.refused).toEqual([{ row, column: AT, reason: 'time', message: "at '2027-03-28 01:30' is not a valid date and time in Europe/London." }]);
    expect(sheet.edit([{ row: 1, column: SEEN, value: '{"2027-06-01 09:00","2027-03-28 01:30"}' }], 'pasted').refused).toHaveLength(1);
    expect([sheet.value(row, AT), sheet.value(row, TIDE_NAME), sheet.value(1, SEEN)]).toEqual([null, 'Low', '{"2027-06-01 09:00:00+01:00",NULL}']);
  });

  it('counts a value as unchanged when it is the moment in force, however it is written', () => {
    const sheet = tides();
    sheet.edit([{ row: 1, column: SEEN, value: '{2027-06-01T08:00:00Z,NULL}' }]);
    expect(sheet.counts.changed).toBe(0);
    sheet.edit([{ row: 1, column: SEEN, value: '{"2027-06-01 09:00",NULL}' }]);
    expect(sheet.counts.changed).toBe(0);
    sheet.edit([{ row: 1, column: SEEN, value: '{"2027-06-01 09:00+00",NULL}' }]);
    expect(sheet.counts.changed).toBe(1);
  });

  it('knows a key she adds as a duplicate by its moment', () => {
    const sheet = tides();
    const row = added(sheet, 2, { [BEACH]: 'SANDY_BAY', [AT]: '2027-03-28T05:38:00Z' });
    expect([sheet.isDuplicate(row), sheet.isDuplicate(1)]).toEqual([true, true]);
    sheet.edit([{ row, column: AT, value: '2027-10-31 01:52' }]);
    expect([sheet.value(row, AT), sheet.isDuplicate(row), sheet.isDuplicate(1), sheet.isDuplicate(2)]).toEqual(['2027-10-31 01:52:00+01:00', false, false, false]);
    sheet.edit([{ row, column: AT, value: '2027-10-31 01:52+00' }]);
    expect([sheet.isDuplicate(row), sheet.isDuplicate(2)]).toEqual([true, true]);
  });

  it('puts added rows in key order by the moment, through the hour the clocks repeat', () => {
    const sheet = tides();
    const later = added(sheet, 2, { [BEACH]: 'SANDY_BAY', [AT]: '2027-10-31 01:55:00+00:00' });
    const earlier = added(sheet, 2, { [BEACH]: 'SANDY_BAY', [AT]: '2027-10-31 01:55' });
    const first = added(sheet, 2, { [BEACH]: 'SANDY_BAY', [AT]: '2027-03-28T01:00:00+02:00' });
    sheet.keyOrder();
    expect(sheet.rows).toEqual([first, 0, 1, earlier, 2, later]);
  });

  it('shows every unedited value in a new time zone, without a change, and leaves what she entered as it was', () => {
    const sheet = tides();
    sheet.edit([{ row: 0, column: SEEN, value: '{"2027-06-01 09:00"}' }]);
    const row = added(sheet, 2, { [BEACH]: 'SANDY_BAY', [AT]: '2027-06-01 09:00' });
    const [counts, version] = [sheet.counts, sheet.version];
    const seen: boolean[] = [];
    sheet.subscribe(({ structure }) => seen.push(structure));

    sheet.rezone(NEW_YORK);
    expect(shownAt(sheet)).toEqual(['2027-03-27 19:17:00-04:00', '2027-03-28 01:38:00-04:00', '2027-10-30 21:52:00-04:00', '2027-06-01 09:00:00+01:00']);
    expect([sheet.value(1, SEEN), sheet.value(0, SEEN)]).toEqual(['{"2027-06-01 04:00:00-04:00",NULL}', '{"2027-06-01 09:00:00+01:00"}']);
    expect(sheet.counts).toEqual(counts);
    expect(sheet.version).toBeGreaterThan(version);
    expect(seen).toEqual([true]);
    expect([0, 1, 2].map((each) => sheet.status(each))).toEqual(['changed', 'inForce', 'inForce']);

    sheet.undo();
    sheet.undo();
    sheet.undo();
    sheet.undo();
    expect([sheet.has(row), sheet.counts, sheet.value(0, SEEN), sheet.canUndo]).toEqual([false, { added: 0, changed: 0, deleted: 0 }, null, false]);

    sheet.rezone('UTC');
    expect(shownAt(sheet)).toEqual(['2027-03-27 23:17:00+00:00', '2027-03-28 05:38:00+00:00', '2027-10-31 01:52:00+00:00']);
    expect(sheet.edit([{ row: 3, column: AT, value: '2027-03-28 01:30' }]).refused).toEqual([]);
  });

  it('does not record a new time zone for undo, and tells nobody when the zone is the one it has', () => {
    const sheet = tides();
    const seen: boolean[] = [];
    sheet.subscribe(({ structure }) => seen.push(structure));
    const { version } = sheet;
    sheet.rezone(LONDON);
    expect([sheet.version, seen]).toEqual([version, [false]]);
    sheet.rezone('UTC');
    expect([sheet.canUndo, sheet.canRedo]).toEqual([false, false]);
  });

  it('gives a value entered after a change of time zone the offset of the new zone', () => {
    const sheet = tides();
    sheet.rezone(NEW_YORK);
    sheet.edit([{ row: 1, column: SEEN, value: '{"2027-06-01 09:00"}' }]);
    expect(sheet.value(1, SEEN)).toBe('{"2027-06-01 09:00:00-04:00"}');
  });

  it('finds the rows of stored work by the moment of their key when it is opened in another time zone', () => {
    const sheet = tides();
    sheet.edit([{ row: 1, column: TIDE_NAME, value: 'High' }]);
    sheet.deleteRows([2]);
    added(sheet, 1, { [BEACH]: 'SANDY_BAY', [AT]: '2027-06-01 09:00' });
    const stored = JSON.parse(JSON.stringify(sheet.stored())) as StoredSheet;
    expect(stored.changed[0]?.key).toEqual(['SANDY_BAY', '2027-03-28 06:38:00+01:00']);

    const reopened = tides(NEW_YORK);
    expect(reopened.restore(stored)).toBe(0);
    expect(reopened.rows.map((row) => [reopened.status(row), reopened.value(row, AT), reopened.value(row, TIDE_NAME)])).toEqual([
      ['inForce', '2027-03-27 19:17:00-04:00', 'High'],
      ['changed', '2027-03-28 01:38:00-04:00', 'High'],
      ['added', '2027-06-01 09:00:00+01:00', null],
      ['deleted', '2027-10-30 21:52:00-04:00', 'Low'],
    ]);
  });

  it('completes work stored before values took their offset on entry, in the time zone it is opened in', () => {
    const sheet = tides();
    const stored: StoredSheet = { changed: [{ key: ['SANDY_BAY', '2027-03-28T05:38:00.000Z'], cells: { seen: '{"2027-06-01 09:00"}' } }], deleted: [], added: [{ after: null, cells: { beach_code: 'SANDY_BAY', at: '2027-06-01 09:00' } }] };
    expect(sheet.restore(stored)).toBe(0);
    expect([sheet.value(1, SEEN), sheet.value(sheet.rows[0] as number, AT)]).toEqual(['{"2027-06-01 09:00:00+01:00"}', '2027-06-01 09:00:00+01:00']);
  });

  it('leaves a field without a time zone as it was served and as she types it', () => {
    const sheet = new Sheet({ entity: { fields: [field('code', 'TEXT', true), field('at', 'TIMESTAMP'), field('day', 'DATE'), field('note', 'TEXT')] }, enums: [], zone: LONDON });
    sheet.append([{ code: 'A', at: '2027-06-01T08:00:00.000Z', day: '2027-06-01', note: '2027-06-01T08:00:00.000Z' }]);
    sheet.finish();
    sheet.edit([{ row: 0, column: 2, value: '2027-03-28 01:30' }]);
    expect(sheet.cells(0)).toEqual(['A', '2027-06-01T08:00:00.000Z', '2027-03-28 01:30', '2027-06-01T08:00:00.000Z']);
  });
});
