import { describe, expect, it, vi } from 'vitest';

import { HEAD, RowLines, drawnAt, heightOf, linesIn, linesOf, pageFrom, rowAt, totalOf } from '../../../src/workbook/grid/rows';

const tops = (...lines: number[]) => new RowLines().tops(lines.map((_, row) => row), (row) => lines[row] ?? 1);

describe('the lines of a row', () => {
  it('is one for a row of single lines and of NULL cells', () => {
    expect(linesOf(['DC', null, 'Devon Cliffs'], [0, 1, 2])).toBe(1);
  });

  it('is the most lines held by any cell', () => {
    expect(linesOf(['one\ntwo', 'one\ntwo\nthree', 'one'], [0, 1, 2])).toBe(3);
  });

  it('counts a carriage return with a line feed once, and a line that ends in a line break twice', () => {
    expect(linesOf(['one\r\ntwo'], [0])).toBe(2);
    expect(linesOf(['one\n'], [0])).toBe(2);
  });

  it('counts the line and paragraph separators, which WebKit breaks a line on', () => {
    expect(linesOf(['one\u2028two\u2029three'], [0])).toBe(3);
  });

  it('counts only the columns it is given, so a hidden column or a JSON column on one line does not make a row taller', () => {
    expect(linesOf(['one\ntwo\nthree', 'one\ntwo', 'one'], [1, 2])).toBe(2);
  });
});

describe('row tops', () => {
  it('are a running total of each height, which follows from its lines', () => {
    expect(heightOf(1)).toBe(HEAD);
    expect([...tops(1, 3, 1, 2)]).toEqual([0, 28, 96, 124, 172]);
    expect(totalOf(tops(1, 3, 1, 2))).toBe(172);
    expect(totalOf(tops())).toBe(0);
  });

  it('count the lines of a row once, until the row is forgotten', () => {
    const held = new RowLines();
    const count = vi.fn((_row: number) => 1);
    held.tops([0, 1, 2], count);
    held.tops([2, 1, 0, 3], count);
    expect(count.mock.calls.map(([row]) => row)).toEqual([0, 1, 2, 3]);
    held.forget([1]);
    held.tops([0, 1, 2, 3], count);
    expect(count).toHaveBeenCalledTimes(5);
    held.forget();
    held.tops([0, 1], count);
    expect(count).toHaveBeenCalledTimes(7);
  });

  it('follow a row whose lines change after it is forgotten', () => {
    const held = new RowLines();
    const lines = [1, 1];
    expect([...held.tops([0, 1], (row) => lines[row] ?? 1)]).toEqual([0, 28, 56]);
    lines[0] = 2;
    held.forget([0]);
    expect([...held.tops([0, 1], (row) => lines[row] ?? 1)]).toEqual([0, 48, 76]);
  });
});

describe('the row at a height', () => {
  const mixed = tops(1, 3, 1, 2);

  it('is found from the tops, whatever the heights of the rows above', () => {
    expect([0, 27, 28, 95, 96, 123, 124, 171].map((y) => rowAt(mixed, y))).toEqual([0, 0, 1, 1, 2, 2, 3, 3]);
  });

  it('is the first row above the sheet and the last row below it', () => {
    expect(rowAt(mixed, -50)).toBe(0);
    expect(rowAt(mixed, 5000)).toBe(3);
    expect(rowAt(tops(), 10)).toBe(0);
  });
});

describe('the rows drawn', () => {
  const even = tops(...Array.from({ length: 1000 }, () => 1));

  it('are those in view with a few either side', () => {
    expect(drawnAt(even, 2800, 280, 8)).toEqual({ start: 92, end: 119 });
  });

  it('stop at the first and last rows', () => {
    expect(drawnAt(even, 0, 280, 8)).toEqual({ start: 0, end: 19 });
    expect(drawnAt(even, 27900, 280, 8)).toEqual({ start: 988, end: 1000 });
  });

  it('follow the heights of rows of several lines', () => {
    const tall = tops(...Array.from({ length: 1000 }, (_, row) => (row % 2 === 0 ? 4 : 1)));
    expect(drawnAt(tall, 58 * 100, 116, 0)).toEqual({ start: 100, end: 103 });
  });

  it('are none in a sheet with no rows', () => {
    expect(drawnAt(tops(), 0, 500)).toEqual({ start: 0, end: 0 });
  });
});

describe('a page up or down', () => {
  const even = tops(...Array.from({ length: 100 }, () => 1));

  it('moves by the rows that fit in the height of the view', () => {
    expect(pageFrom(even, 10, 1, 280)).toBe(20);
    expect(pageFrom(even, 50, -1, 280)).toBe(40);
  });

  it('moves by fewer rows where they are taller', () => {
    const tall = tops(...Array.from({ length: 100 }, () => 4));
    expect(pageFrom(tall, 10, 1, 280)).toBe(13);
  });

  it('moves at least one row, and stops at the first and last rows', () => {
    expect(pageFrom(even, 10, 1, 5)).toBe(11);
    expect(pageFrom(even, 10, -1, 5)).toBe(9);
    expect(pageFrom(even, 95, 1, 280)).toBe(99);
    expect(pageFrom(even, 3, -1, 280)).toBe(0);
    expect(pageFrom(tops(), 0, 1, 280)).toBe(0);
  });
});

describe('row heights after an edit', () => {
  const laidOut = (heights: number[]) => {
    const lines = new RowLines();
    lines.tops(
      heights.map((_, row) => row),
      (row) => heights[row] ?? 1,
    );
    return lines;
  };

  it('counts the lines of one cell', () => {
    expect(linesIn(null)).toBe(1);
    expect(linesIn('one')).toBe(1);
    expect(linesIn('one\ntwo\nthree')).toBe(3);
  });

  it('stay as they were when the edited cell has as many lines as its row, without counting the row again', () => {
    const lines = laidOut([1, 3, 1]);
    const inRow = vi.fn(() => 9);
    expect(lines.resized([{ row: 0, column: 2 }], () => 1, inRow)).toBe(false);
    expect(lines.resized([{ row: 1, column: 2 }], () => 3, inRow)).toBe(false);
    expect(inRow).not.toHaveBeenCalled();
  });

  it('grow to the lines of the edited cell, without counting the row again', () => {
    const lines = laidOut([1, 3, 1]);
    const inRow = vi.fn(() => 9);
    expect(lines.resized([{ row: 0, column: 2 }], () => 2, inRow)).toBe(true);
    expect(inRow).not.toHaveBeenCalled();
    expect([...lines.tops([0, 1, 2], () => 9)]).toEqual([0, heightOf(2), heightOf(2) + heightOf(3), heightOf(2) + heightOf(3) + heightOf(1)]);
  });

  it('count the row again when the edited cell has fewer lines than the row had', () => {
    const lines = laidOut([1, 3, 1]);
    expect(lines.resized([{ row: 1, column: 2 }], () => 1, () => 3)).toBe(false);
    expect(lines.resized([{ row: 1, column: 2 }], () => 1, () => 2)).toBe(true);
    expect([...lines.tops([1], () => 9)]).toEqual([0, heightOf(2)]);
  });

  it('ignore a row that has not been laid out', () => {
    const lines = laidOut([1]);
    expect(lines.resized([{ row: 7, column: 0 }], () => 4, () => 4)).toBe(false);
    expect([...lines.tops([7], () => 2)]).toEqual([0, heightOf(2)]);
  });
});
