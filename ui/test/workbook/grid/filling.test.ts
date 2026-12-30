import { describe, expect, it } from 'vitest';

import { fillEdits, stretched } from '../../../src/workbook/grid/filling';
import { CODE, GRADE, NAME, PRICE, SEASON, added, loadedSheet } from '../fixtures';

const [DC, GS, PR] = [0, 1, 2];
const ALL = [0, 1, 2, 3, 4, 5, 6, 7];
const ONE = { top: 1, bottom: 1, left: 2, right: 2 };

describe('where a drag of the fill handle reaches', () => {
  it('stretches the selection down, up, right or left to the cell under the pointer', () => {
    expect(stretched(ONE, { row: 4, column: 2 })).toEqual({ top: 1, bottom: 4, left: 2, right: 2 });
    expect(stretched(ONE, { row: 0, column: 2 })).toEqual({ top: 0, bottom: 1, left: 2, right: 2 });
    expect(stretched(ONE, { row: 1, column: 5 })).toEqual({ top: 1, bottom: 1, left: 2, right: 5 });
    expect(stretched(ONE, { row: 1, column: 0 })).toEqual({ top: 1, bottom: 1, left: 0, right: 2 });
  });

  it('goes down or up before it goes sideways', () => {
    expect(stretched(ONE, { row: 3, column: 6 })).toEqual({ top: 1, bottom: 3, left: 2, right: 2 });
  });

  it('reaches nowhere while the pointer is inside the selection', () => {
    expect(stretched({ top: 0, bottom: 2, left: 2, right: 4 }, { row: 1, column: 3 })).toBeUndefined();
  });
});

describe('what a fill writes', () => {
  it('repeats the selected rows downward', () => {
    const sheet = loadedSheet([
      { Code: 'A', Season: 1, Name: 'one' },
      { Code: 'B', Season: 1, Name: 'two' },
      { Code: 'C', Season: 1 },
      { Code: 'D', Season: 1 },
      { Code: 'E', Season: 1 },
    ]);
    const edits = fillEdits(sheet, sheet.rows, ALL, { top: 0, bottom: 1, left: NAME, right: NAME }, { top: 0, bottom: 4, left: NAME, right: NAME });
    expect(edits).toEqual([
      { row: 2, column: NAME, value: 'one' },
      { row: 3, column: NAME, value: 'two' },
      { row: 4, column: NAME, value: 'one' },
    ]);
  });

  it('repeats the selected rows upward, so that the row above the selection takes the last of them', () => {
    const sheet = loadedSheet([
      { Code: 'A', Season: 1 },
      { Code: 'B', Season: 1 },
      { Code: 'C', Season: 1, Name: 'one' },
      { Code: 'D', Season: 1, Name: 'two' },
    ]);
    const edits = fillEdits(sheet, sheet.rows, ALL, { top: 2, bottom: 3, left: NAME, right: NAME }, { top: 0, bottom: 3, left: NAME, right: NAME });
    expect(edits.map(({ row, value }) => [row, value])).toEqual([
      [0, 'one'],
      [1, 'two'],
    ]);
  });

  it('repeats the selected columns sideways, counting columns as they are shown', () => {
    const sheet = loadedSheet();
    const shown = [CODE, SEASON, NAME, PRICE];
    expect(fillEdits(sheet, sheet.rows, shown, { top: 0, bottom: 0, left: 2, right: 2 }, { top: 0, bottom: 0, left: 2, right: 3 })).toEqual([{ row: DC, column: PRICE, value: 'Devon Cliffs' }]);
  });

  it('does not write to a key of a row in force or to a deleted row, and does write to the key of an added row', () => {
    const sheet = loadedSheet();
    const row = added(sheet, PR, { [CODE]: 'ZZ' });
    sheet.deleteRows([GS]);
    const edits = fillEdits(sheet, sheet.rows, ALL, { top: 0, bottom: 0, left: CODE, right: GRADE }, { top: 0, bottom: 3, left: CODE, right: GRADE });
    expect(edits.map(({ row, column }) => [row, column])).toEqual([
      [PR, NAME],
      [PR, GRADE],
      [row, CODE],
      [row, SEASON],
      [row, NAME],
      [row, GRADE],
    ]);
  });

  it('fills a NULL as a NULL', () => {
    const sheet = loadedSheet();
    expect(fillEdits(sheet, sheet.rows, ALL, { top: 2, bottom: 2, left: PRICE, right: PRICE }, { top: 1, bottom: 2, left: PRICE, right: PRICE })).toEqual([{ row: GS, column: PRICE, value: null }]);
  });
});
