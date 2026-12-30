import { describe, expect, it } from 'vitest';

import { landing } from '../../../src/workbook/grid/landing';
import { CODE, GRADE, NAME, PRICE, added, loadedSheet } from '../fixtures';

const [DC, GS, PR] = [0, 1, 2];
const ALL = [0, 1, 2, 3, 4, 5, 6, 7];
const HERE = { row: 2, column: PRICE };

describe('where the selection lands after a change', () => {
  it('stays where it is when nothing changed', () => {
    const sheet = loadedSheet();
    const before = sheet.rows;
    expect(landing(sheet, sheet.undo(), before, sheet.rows, ALL, HERE)).toBeUndefined();
  });

  it('covers the cells that changed, from the first row and column to the last', () => {
    const sheet = loadedSheet();
    sheet.edit([
      { row: GS, column: PRICE, value: '9' },
      { row: DC, column: NAME, value: 'Devon' },
    ]);
    const before = sheet.rows;
    expect(landing(sheet, sheet.undo(), before, sheet.rows, ALL, HERE)).toEqual({ kind: 'cells', anchor: { row: 1, column: PRICE }, focus: { row: 0, column: NAME } });
  });

  it('counts columns as they are shown', () => {
    const sheet = loadedSheet();
    const change = sheet.edit([{ row: GS, column: PRICE, value: '9' }]);
    expect(landing(sheet, change, sheet.rows, sheet.rows, [CODE, PRICE], HERE)).toEqual({ kind: 'cells', anchor: { row: 1, column: 1 }, focus: { row: 1, column: 1 } });
  });

  it('covers the whole row when the cells that changed are in hidden columns', () => {
    const sheet = loadedSheet();
    const change = sheet.edit([{ row: GS, column: PRICE, value: '9' }]);
    expect(landing(sheet, change, sheet.rows, sheet.rows, [CODE, NAME], HERE)).toEqual({ kind: 'rows', anchor: { row: 1, column: 0 }, focus: { row: 1, column: 0 } });
  });

  it('covers the rows that were added', () => {
    const sheet = loadedSheet();
    const before = sheet.rows;
    const change = sheet.addRows(DC, 2);
    expect(landing(sheet, change, before, sheet.rows, ALL, HERE)).toEqual({ kind: 'rows', anchor: { row: 2, column: 0 }, focus: { row: 1, column: 0 } });
  });

  it('covers a copy and not the row it duplicates', () => {
    const sheet = loadedSheet();
    const row = added(sheet, PR, { [CODE]: 'DC', 1: '2026' });
    sheet.deleteRows([row]);
    const before = sheet.rows;
    expect(landing(sheet, sheet.undo(), before, sheet.rows, ALL, HERE)).toEqual({ kind: 'rows', anchor: { row: 3, column: 0 }, focus: { row: 3, column: 0 } });
  });

  it('goes to where a removed row was, and keeps the column', () => {
    const sheet = loadedSheet();
    const row = added(sheet, DC, { [CODE]: 'PR', 1: '2026' });
    const before = sheet.rows;
    const change = sheet.deleteRows([row]);
    expect(landing(sheet, change, before, sheet.rows, ALL, HERE)).toEqual({ kind: 'cells', anchor: { row: 1, column: PRICE }, focus: { row: 1, column: PRICE } });
  });

  it('goes to the last row when the removed row was the last', () => {
    const sheet = loadedSheet();
    const row = added(sheet, PR);
    const before = sheet.rows;
    const change = sheet.deleteRows([row]);
    expect(landing(sheet, change, before, sheet.rows, ALL, HERE)?.focus).toEqual({ row: 2, column: PRICE });
  });

  it('covers the rows whose deletion was set or lifted', () => {
    const sheet = loadedSheet();
    sheet.deleteRows([GS, PR]);
    const before = sheet.rows;
    expect(landing(sheet, sheet.undo(), before, sheet.rows, ALL, HERE)).toEqual({ kind: 'rows', anchor: { row: 2, column: 0 }, focus: { row: 1, column: 0 } });
  });

  it('goes to where a row was in the list of changed rows once it has left that list', () => {
    const sheet = loadedSheet();
    sheet.edit([{ row: DC, column: NAME, value: 'Devon' }]);
    sheet.edit([{ row: PR, column: GRADE, value: 'A' }]);
    const before = sheet.changedRows();
    const change = sheet.revert({ rows: [PR], columns: 'all' });
    expect(before).toEqual([DC, PR]);
    expect(landing(sheet, change, before, sheet.changedRows(), ALL, { row: 1, column: GRADE })?.focus).toEqual({ row: 0, column: GRADE });
  });
});
