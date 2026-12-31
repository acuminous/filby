import { describe, expect, it } from 'vitest';

import { crosses, hiddenRows, listed, refusal } from '../../../src/workbook/grid/hiding';
import { NAME, loadedSheet } from '../fixtures';

const [DC, GS, PR] = [0, 1, 2];

describe('listed', () => {
  it('gives every row of the sheet while nothing is hidden', () => {
    const sheet = loadedSheet();
    sheet.deleteRows([GS]);
    expect(listed(sheet, false, false)).toBe(sheet.rows);
    expect(listed(sheet, true, false)).toBe(sheet.changedRows());
  });

  it('leaves out the deleted rows when they are hidden', () => {
    const sheet = loadedSheet();
    sheet.deleteRows([GS]);
    expect(listed(sheet, false, true)).toEqual([DC, PR]);
  });

  it('leaves out the deleted rows of the changed rows too', () => {
    const sheet = loadedSheet();
    sheet.deleteRows([GS]);
    sheet.edit([{ row: PR, column: NAME, value: 'Primrose Valley' }]);
    const [added] = sheet.addRows(DC).added;
    expect(listed(sheet, true, true)).toEqual([added, PR]);
  });

  it('gives the same list until the sheet changes', () => {
    const sheet = loadedSheet();
    sheet.deleteRows([GS]);
    const before = listed(sheet, false, true);
    expect(listed(sheet, false, true)).toBe(before);
    sheet.deleteRows([DC]);
    expect(listed(sheet, false, true)).toEqual([PR]);
    sheet.undo();
    expect(listed(sheet, false, true)).toEqual([DC, PR]);
  });

  it('gives the rows of the sheet when none is deleted', () => {
    const sheet = loadedSheet();
    expect(listed(sheet, false, true)).toBe(sheet.rows);
  });
});

describe('hiddenRows', () => {
  const every = [10, 11, 12, 13, 14, 15];
  const shown = [10, 12, 15];

  it('counts the hidden rows between the first and the last row of a span', () => {
    expect(hiddenRows(every, shown, { top: 0, bottom: 1 }, false)).toBe(1);
    expect(hiddenRows(every, shown, { top: 1, bottom: 2 }, false)).toBe(2);
    expect(hiddenRows(every, shown, { top: 0, bottom: 2 }, false)).toBe(3);
  });

  it('counts none within one row, or beyond the last row', () => {
    expect(hiddenRows(every, shown, { top: 1, bottom: 1 }, false)).toBe(0);
    expect(hiddenRows(every, shown, { top: 2, bottom: 5 }, false)).toBe(0);
    expect(hiddenRows(every, shown, { top: 3, bottom: 4 }, false)).toBe(0);
  });

  it('counts every hidden row for a whole column', () => {
    expect(hiddenRows([9, ...every], shown, { top: 0, bottom: 2 }, true)).toBe(4);
  });

  it('counts none while no row is hidden', () => {
    expect(hiddenRows(every, every, { top: 0, bottom: 5 }, true)).toBe(0);
  });
});

describe('refusal', () => {
  it('counts the hidden columns, the hidden rows, or both', () => {
    expect(refusal({ did: 'pasted', cells: 3, hidden: { columns: 1, rows: 0 } })).toBe('0 of 3 cells pasted · 1 hidden column');
    expect(refusal({ did: 'filled', cells: 1, hidden: { columns: 0, rows: 2 } })).toBe('0 of 1 cell filled · 2 hidden rows');
    expect(refusal({ did: 'cleared', cells: 1200, hidden: { columns: 2, rows: 1 } })).toBe('0 of 1,200 cells cleared · 2 hidden columns · 1 hidden row');
  });

  it('is called for by a hidden column or a hidden row', () => {
    expect(crosses({ columns: 0, rows: 0 })).toBe(false);
    expect(crosses({ columns: 1, rows: 0 })).toBe(true);
    expect(crosses({ columns: 0, rows: 1 })).toBe(true);
  });
});
