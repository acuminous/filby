import { describe, expect, it } from 'vitest';

import { EVERYTHING, START, type Move, type Pressed, type Selected, cellAt, clamped, columnsAt, holds, isMac, moveFor, moved, rangeOf, rowsAt, toSheet } from '../../../src/workbook/grid/selection';

const BOUNDS = { rows: 100, columns: 8 };
const page = (row: number, direction: 1 | -1) => row + direction * 10;
const at = (row: number, column: number) => cellAt({ row, column });
const key = (name: string, held: Partial<Pressed> = {}): Pressed => ({ key: name, shiftKey: false, metaKey: false, ctrlKey: false, altKey: false, ...held });
const press = (selected: Selected, name: string, held: Partial<Pressed> = {}, mac = true) => moved(selected, moveFor(key(name, held), mac) as Move, BOUNDS, page);

describe('the platform', () => {
  it('is a Mac when the browser says so', () => {
    expect(isMac('MacIntel')).toBe(true);
    expect(isMac('Win32')).toBe(false);
    expect(isMac('Linux x86_64')).toBe(false);
  });
});

describe('selecting with the mouse', () => {
  it('selects one cell', () => {
    expect(rangeOf(at(4, 2), BOUNDS)).toEqual({ top: 4, bottom: 4, left: 2, right: 2 });
  });

  it('selects a range from the cell selected before, with Shift or a drag', () => {
    expect(rangeOf(cellAt({ row: 2, column: 5 }, at(4, 2)), BOUNDS)).toEqual({ top: 2, bottom: 4, left: 2, right: 5 });
  });

  it('selects a whole row, and the rows between with Shift', () => {
    expect(rangeOf(rowsAt(7), BOUNDS)).toEqual({ top: 7, bottom: 7, left: 0, right: 7 });
    expect(rangeOf(rowsAt(3, rowsAt(7)), BOUNDS)).toEqual({ top: 3, bottom: 7, left: 0, right: 7 });
    expect(rangeOf(rowsAt(9, at(4, 2)), BOUNDS)).toEqual({ top: 4, bottom: 9, left: 0, right: 7 });
  });

  it('selects a whole column, and the columns between with Shift', () => {
    expect(rangeOf(columnsAt(3), BOUNDS)).toEqual({ top: 0, bottom: 99, left: 3, right: 3 });
    expect(rangeOf(columnsAt(6, columnsAt(3)), BOUNDS)).toEqual({ top: 0, bottom: 99, left: 3, right: 6 });
  });

  it('selects the whole sheet', () => {
    expect(rangeOf(EVERYTHING, BOUNDS)).toEqual({ top: 0, bottom: 99, left: 0, right: 7 });
  });

  it('holds the cells inside its range and no others', () => {
    const range = rangeOf(cellAt({ row: 2, column: 5 }, at(4, 2)), BOUNDS);
    expect(holds(range, 3, 3)).toBe(true);
    expect(holds(range, 4, 5)).toBe(true);
    expect(holds(range, 5, 3)).toBe(false);
    expect(holds(range, 3, 1)).toBe(false);
  });

  it('holds nothing in a sheet with no rows', () => {
    expect(holds(rangeOf(START, { rows: 0, columns: 8 }), 0, 0)).toBe(false);
  });

  it('stays inside a sheet that has lost rows or columns', () => {
    expect(clamped(cellAt({ row: 500, column: 20 }, at(4, 2)), BOUNDS)).toEqual({ kind: 'cells', anchor: { row: 4, column: 2 }, focus: { row: 99, column: 7 } });
  });
});

describe('moving with the keyboard', () => {
  it('moves one cell with an arrow key', () => {
    expect(press(at(4, 2), 'ArrowDown')).toEqual(at(5, 2));
    expect(press(at(4, 2), 'ArrowUp')).toEqual(at(3, 2));
    expect(press(at(4, 2), 'ArrowRight')).toEqual(at(4, 3));
    expect(press(at(4, 2), 'ArrowLeft')).toEqual(at(4, 1));
  });

  it('stops at the edges of the sheet', () => {
    expect(press(at(0, 0), 'ArrowUp')).toEqual(at(0, 0));
    expect(press(at(0, 0), 'ArrowLeft')).toEqual(at(0, 0));
    expect(press(at(99, 7), 'ArrowDown')).toEqual(at(99, 7));
    expect(press(at(99, 7), 'ArrowRight')).toEqual(at(99, 7));
  });

  it('extends the range with Shift and an arrow key, and gives it up on the next plain move', () => {
    const extended = press(press(at(4, 2), 'ArrowDown', { shiftKey: true }), 'ArrowRight', { shiftKey: true });
    expect(rangeOf(extended, BOUNDS)).toEqual({ top: 4, bottom: 5, left: 2, right: 3 });
    expect(press(extended, 'ArrowDown')).toEqual(at(6, 3));
  });

  it('moves right with Tab and left with Shift and Tab', () => {
    expect(press(at(4, 2), 'Tab')).toEqual(at(4, 3));
    expect(press(at(4, 2), 'Tab', { shiftKey: true })).toEqual(at(4, 1));
  });

  it('moves down with Return and up with Shift and Return', () => {
    expect(press(at(4, 2), 'Enter')).toEqual(at(5, 2));
    expect(press(at(4, 2), 'Enter', { shiftKey: true })).toEqual(at(3, 2));
  });

  it('moves to the start and the end of the row with Home and End', () => {
    expect(press(at(4, 2), 'Home')).toEqual(at(4, 0));
    expect(press(at(4, 2), 'End')).toEqual(at(4, 7));
    expect(rangeOf(press(at(4, 2), 'End', { shiftKey: true }), BOUNDS)).toEqual({ top: 4, bottom: 4, left: 2, right: 7 });
  });

  it('moves by a page with Page Up and Page Down', () => {
    expect(press(at(40, 2), 'PageDown')).toEqual(at(50, 2));
    expect(press(at(40, 2), 'PageUp')).toEqual(at(30, 2));
    expect(press(at(95, 2), 'PageDown')).toEqual(at(99, 2));
    expect(rangeOf(press(at(40, 2), 'PageDown', { shiftKey: true }), BOUNDS)).toEqual({ top: 40, bottom: 50, left: 2, right: 2 });
  });

  it('moves to the edge of the data with Cmd and an arrow key on a Mac', () => {
    expect(press(at(4, 2), 'ArrowDown', { metaKey: true })).toEqual(at(99, 2));
    expect(press(at(4, 2), 'ArrowUp', { metaKey: true })).toEqual(at(0, 2));
    expect(press(at(4, 2), 'ArrowRight', { metaKey: true })).toEqual(at(4, 7));
    expect(press(at(4, 2), 'ArrowLeft', { metaKey: true })).toEqual(at(4, 0));
    expect(rangeOf(press(at(4, 2), 'ArrowDown', { metaKey: true, shiftKey: true }), BOUNDS)).toEqual({ top: 4, bottom: 99, left: 2, right: 2 });
  });

  it('moves to the last cell with Cmd and End, and to the first with Cmd and Home', () => {
    expect(press(at(4, 2), 'End', { metaKey: true })).toEqual(at(99, 7));
    expect(press(at(4, 2), 'Home', { metaKey: true })).toEqual(at(0, 0));
  });

  it('uses Ctrl in place of Cmd on Windows and Linux', () => {
    expect(press(at(4, 2), 'ArrowDown', { ctrlKey: true }, false)).toEqual(at(99, 2));
    expect(press(at(4, 2), 'End', { ctrlKey: true }, false)).toEqual(at(99, 7));
    expect(press(at(4, 2), 'Home', { ctrlKey: true }, false)).toEqual(at(0, 0));
    expect(press(at(4, 2), 'a', { ctrlKey: true }, false)).toEqual(EVERYTHING);
  });

  it('leaves the other platform’s combination, and anything with Alt, to the browser', () => {
    expect(moveFor(key('ArrowDown', { ctrlKey: true }), true)).toBeUndefined();
    expect(moveFor(key('ArrowDown', { metaKey: true }), false)).toBeUndefined();
    expect(moveFor(key('ArrowDown', { altKey: true }), true)).toBeUndefined();
    expect(moveFor(key('a'), true)).toBeUndefined();
    expect(moveFor(key('r', { metaKey: true }), true)).toBeUndefined();
  });

  it('selects the whole sheet with Cmd and A', () => {
    expect(press(at(4, 2), 'a', { metaKey: true })).toEqual(EVERYTHING);
  });

  it('extends whole rows down and whole columns across, and never the other way', () => {
    expect(rangeOf(press(rowsAt(7), 'ArrowDown', { shiftKey: true }), BOUNDS)).toEqual({ top: 7, bottom: 8, left: 0, right: 7 });
    expect(press(rowsAt(7), 'ArrowRight', { shiftKey: true })).toEqual(rowsAt(7));
    expect(rangeOf(press(columnsAt(3), 'ArrowRight', { shiftKey: true }), BOUNDS)).toEqual({ top: 0, bottom: 99, left: 3, right: 4 });
    expect(press(columnsAt(3), 'ArrowDown', { shiftKey: true })).toEqual(columnsAt(3));
    expect(press(EVERYTHING, 'ArrowDown', { shiftKey: true })).toEqual(EVERYTHING);
  });

  it('moves from the first cell of a whole row or column', () => {
    expect(press(rowsAt(7), 'ArrowDown')).toEqual(at(8, 0));
    expect(press(columnsAt(3), 'ArrowRight')).toEqual(at(0, 4));
  });
});

describe('the selection as the model takes it', () => {
  const rows = [10, 11, -1, 12];
  const columns = [0, 1, 3, 4];

  it('names the rows and the columns of a range, skipping hidden columns', () => {
    expect(toSheet(cellAt({ row: 2, column: 3 }, at(1, 1)), rows, columns, true)).toEqual({ rows: [11, -1], columns: [1, 3, 4] });
  });

  it('gives every column for whole rows, so that hidden columns are included', () => {
    expect(toSheet(rowsAt(2, rowsAt(1)), rows, columns, true)).toEqual({ rows: [11, -1], columns: 'all' });
  });

  it('gives every row for whole columns', () => {
    expect(toSheet(columnsAt(2), rows, columns, true)).toEqual({ rows: 'all', columns: [3] });
    expect(toSheet(EVERYTHING, rows, columns, true)).toEqual({ rows: 'all', columns: 'all' });
  });

  it('names the rows shown when the sheet shows changed rows only', () => {
    expect(toSheet(EVERYTHING, rows, columns, false)).toEqual({ rows: [10, 11, -1, 12], columns: 'all' });
  });
});
