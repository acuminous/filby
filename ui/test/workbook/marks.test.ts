import { describe, expect, it, vi } from 'vitest';

import type { Change } from '../../src/workbook/sheet';
import { CODE, GRADE, NAME, PRICE, SEASON, added, loadedSheet } from './fixtures';

const [DC, GS, PR] = [0, 1, 2];
const typed = (message: string) => ({ kind: 'check', message }) as const;
const TOO_LONG = typed('value too long for type character varying(10)');
const NOT_A_NUMBER = typed("Price 'dear' is not a valid number.");
const ORDER = typed("This row fails the check 'longer_than_wide'.");

describe('the marks that Check leaves', () => {
  it('mark a cell, typed or in force, with the message it was given', () => {
    const sheet = loadedSheet();
    sheet.edit([{ row: DC, column: PRICE, value: 'dear' }]);
    sheet.mark([
      { row: DC, column: PRICE, failure: NOT_A_NUMBER },
      { row: GS, column: NAME, failure: TOO_LONG },
    ]);
    expect(sheet.failure(DC, PRICE)).toEqual(NOT_A_NUMBER);
    expect(sheet.failure(GS, NAME)).toEqual(TOO_LONG);
    expect(sheet.failure(GS, PRICE)).toBeUndefined();
    expect(sheet.failureCount).toBe(2);
  });

  it('mark a row for a failure that names no field', () => {
    const sheet = loadedSheet();
    sheet.edit([{ row: GS, column: PRICE, value: '2' }]);
    sheet.mark([{ row: GS, failure: ORDER }]);
    expect(sheet.rowFailure(GS)).toEqual(ORDER);
    expect(sheet.rowFailure(DC)).toBeUndefined();
    expect(sheet.failure(GS, PRICE)).toBeUndefined();
    expect(sheet.failureCount).toBe(1);
  });

  it('give a row with two such failures both messages, on a line each', () => {
    const sheet = loadedSheet();
    sheet.mark([
      { row: GS, failure: ORDER },
      { row: GS, failure: typed("This row fails the check 'priced'.") },
    ]);
    expect(sheet.rowFailure(GS)).toEqual(typed("This row fails the check 'longer_than_wide'.\nThis row fails the check 'priced'."));
    expect(sheet.failureCount).toBe(1);
  });

  it('give a row with two such failures a line for each, with the check of each that names one', () => {
    const sheet = loadedSheet();
    sheet.mark([
      { row: GS, failure: { ...ORDER, check: 'longer_than_wide' } },
      { row: GS, failure: TOO_LONG },
    ]);
    expect(sheet.rowFailure(GS)).toEqual({
      kind: 'check',
      message: "This row fails the check 'longer_than_wide'.\nvalue too long for type character varying(10)",
      lines: [{ message: "This row fails the check 'longer_than_wide'.", check: 'longer_than_wide' }, { message: 'value too long for type character varying(10)' }],
    });
    expect(sheet.failureCount).toBe(1);
  });

  it('are told to anyone watching the sheet in one change, which is not an edit', () => {
    const sheet = loadedSheet();
    const seen: Change[] = [];
    sheet.subscribe((change) => seen.push(change));
    const version = sheet.version;
    sheet.mark([
      { row: DC, column: PRICE, failure: NOT_A_NUMBER },
      { row: GS, failure: ORDER },
    ]);
    expect(seen).toHaveLength(1);
    expect([...(seen[0]?.rows ?? [])]).toEqual([DC, GS]);
    expect(seen[0]).toMatchObject({ marked: true, cells: [], structure: false });
    expect(sheet.version).toBeGreaterThan(version);
    expect(sheet.canUndo).toBe(false);
    expect(sheet.counts).toEqual({ added: 0, changed: 0, deleted: 0 });
  });

  it('count each time marks are left, so that a view can tell a new Check from the last', () => {
    const sheet = loadedSheet();
    expect(sheet.checks).toBe(0);
    sheet.mark([]);
    sheet.mark([{ row: GS, failure: ORDER }]);
    expect(sheet.checks).toBe(2);
    sheet.edit([{ row: GS, column: NAME, value: 'Sands' }]);
    expect(sheet.checks).toBe(2);
  });

  it('are replaced by the next Check', () => {
    const sheet = loadedSheet();
    sheet.mark([
      { row: DC, column: PRICE, failure: NOT_A_NUMBER },
      { row: GS, failure: ORDER },
    ]);
    const listener = vi.fn();
    sheet.subscribe(listener);
    sheet.mark([{ row: PR, column: NAME, failure: TOO_LONG }]);
    expect(sheet.failure(DC, PRICE)).toBeUndefined();
    expect(sheet.rowFailure(GS)).toBeUndefined();
    expect(sheet.failure(PR, NAME)).toEqual(TOO_LONG);
    expect([...(listener.mock.calls[0]?.[0].rows ?? [])].sort()).toEqual([DC, GS, PR]);
    sheet.mark([]);
    expect(sheet.failureCount).toBe(0);
  });

  it('leave a cell when it changes, and not when another cell of its row does', () => {
    const sheet = loadedSheet();
    sheet.mark([
      { row: DC, column: PRICE, failure: NOT_A_NUMBER },
      { row: DC, column: NAME, failure: TOO_LONG },
    ]);
    sheet.edit([{ row: DC, column: PRICE, value: '12' }]);
    expect(sheet.failure(DC, PRICE)).toBeUndefined();
    expect(sheet.failure(DC, NAME)).toEqual(TOO_LONG);
    expect(sheet.failureCount).toBe(1);
  });

  it('stay on a cell that is given the value it already holds', () => {
    const sheet = loadedSheet();
    sheet.mark([{ row: DC, column: NAME, failure: TOO_LONG }]);
    sheet.edit([{ row: DC, column: NAME, value: 'Devon Cliffs' }]);
    expect(sheet.failure(DC, NAME)).toEqual(TOO_LONG);
  });

  it('leave a row when any cell of it changes', () => {
    const sheet = loadedSheet();
    sheet.mark([
      { row: GS, failure: ORDER },
      { row: DC, failure: ORDER },
    ]);
    sheet.edit([{ row: GS, column: NAME, value: 'Sands' }]);
    expect(sheet.rowFailure(GS)).toBeUndefined();
    expect(sheet.rowFailure(DC)).toEqual(ORDER);
  });

  it('leave when the change is undone, redone, reverted, cleared or pasted over', () => {
    const sheet = loadedSheet();
    const marked = () => {
      sheet.mark([{ row: DC, column: NAME, failure: TOO_LONG }]);
      expect(sheet.failure(DC, NAME)).toEqual(TOO_LONG);
    };
    sheet.edit([{ row: DC, column: NAME, value: 'Devon Cliffs Holiday Park' }]);
    marked();
    sheet.undo();
    expect(sheet.failure(DC, NAME)).toBeUndefined();
    marked();
    sheet.redo();
    expect(sheet.failure(DC, NAME)).toBeUndefined();
    marked();
    sheet.revert({ rows: [DC], columns: [NAME] });
    expect(sheet.failure(DC, NAME)).toBeUndefined();
    marked();
    sheet.clear({ rows: [DC], columns: [NAME] });
    expect(sheet.failure(DC, NAME)).toBeUndefined();
    marked();
    sheet.paste({ rows: [DC], column: NAME }, [['Cliffs']]);
    expect(sheet.failure(DC, NAME)).toBeUndefined();
  });

  it('leave a row that is deleted, and a row she added that is removed', () => {
    const sheet = loadedSheet();
    const row = added(sheet, DC, { [CODE]: 'NQ', [SEASON]: '2026' });
    sheet.mark([
      { row: GS, column: NAME, failure: TOO_LONG },
      { row: GS, failure: ORDER },
      { row, column: NAME, failure: TOO_LONG },
      { row, failure: ORDER },
    ]);
    expect(sheet.failureCount).toBe(4);
    sheet.deleteRows([GS, row]);
    expect(sheet.failureCount).toBe(0);
    expect(sheet.failure(GS, NAME)).toBeUndefined();
    expect(sheet.rowFailure(GS)).toBeUndefined();
    sheet.undo();
    expect(sheet.failureCount).toBe(0);
  });

  it('are not left on a row that has gone, on a cell of a deleted row, or in a column the sheet does not have', () => {
    const sheet = loadedSheet();
    const row = added(sheet, DC, { [CODE]: 'NQ', [SEASON]: '2026' });
    sheet.deleteRows([GS, row]);
    sheet.mark([
      { row, column: NAME, failure: TOO_LONG },
      { row, failure: ORDER },
      { row: GS, column: NAME, failure: TOO_LONG },
      { row: DC, column: 99, failure: TOO_LONG },
      { row: 99, column: NAME, failure: TOO_LONG },
    ]);
    expect(sheet.failureCount).toBe(0);
  });

  it('are left on the whole of a deleted row, and go when the row is brought back', () => {
    const sheet = loadedSheet();
    sheet.deleteRows([GS]);
    sheet.mark([{ row: GS, failure: ORDER }]);
    expect(sheet.rowFailure(GS)).toEqual(ORDER);
    expect(sheet.failureCount).toBe(1);
    sheet.undo();
    expect(sheet.failureCount).toBe(0);
  });
});

describe('the failures of a sheet', () => {
  it('are listed in the order of the rows and then of the columns, with the failure of a whole row after those of its cells', () => {
    const sheet = loadedSheet();
    const row = added(sheet, DC, { [CODE]: 'NQ', [SEASON]: '2026' });
    sheet.paste({ rows: [PR], column: GRADE }, [['Z']]);
    sheet.mark([
      { row: GS, failure: ORDER },
      { row: GS, column: PRICE, failure: NOT_A_NUMBER },
      { row: GS, column: NAME, failure: TOO_LONG },
      { row, column: NAME, failure: TOO_LONG },
    ]);
    expect(sheet.failures().map(({ row, column, failure }) => [row, column, failure.kind])).toEqual([
      [row, NAME, 'check'],
      [GS, NAME, 'check'],
      [GS, PRICE, 'check'],
      [GS, undefined, 'check'],
      [PR, GRADE, 'enum'],
    ]);
    expect(sheet.failureCount).toBe(5);
  });

  it('hold a cell once when Check marked it and it is a duplicate key as well', () => {
    const sheet = loadedSheet();
    sheet.mark([{ row: DC, column: CODE, failure: TOO_LONG }]);
    const copy = added(sheet, DC, { [CODE]: 'DC', [SEASON]: '2026' });
    expect(sheet.failures().map(({ row, column, failure }) => [row, column, failure.kind])).toEqual([
      [DC, CODE, 'check'],
      [DC, SEASON, 'duplicate'],
      [copy, CODE, 'duplicate'],
      [copy, SEASON, 'duplicate'],
    ]);
    expect(sheet.failureCount).toBe(4);
  });

  it('are the same list until the sheet changes', () => {
    const sheet = loadedSheet();
    sheet.mark([{ row: GS, failure: ORDER }]);
    const first = sheet.failures();
    expect(sheet.failures()).toBe(first);
    sheet.edit([{ row: DC, column: NAME, value: 'Cliffs' }]);
    expect(sheet.failures()).not.toBe(first);
    expect(sheet.failures()).toEqual(first);
  });
});
