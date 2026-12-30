import { describe, expect, it, vi } from 'vitest';

import { boxOf, fitted, markerWidth, offScreen, revealed, shapeOf, turned, widestLine } from '../../../src/workbook/grid/columns';
import { RowLines } from '../../../src/workbook/grid/rows';

const WIDTHS = [100, 100, 200, 150, 150, 300];
const frozen = shapeOf(WIDTHS, 2, 10);
const loose = shapeOf(WIDTHS, 0, 10);

describe('the shape of the columns', () => {
  it('starts after the row numbers and gives each column its place', () => {
    expect(frozen.marker).toBe(44);
    expect(frozen.lefts).toEqual([44, 144, 244, 444, 594, 744]);
    expect(frozen.total).toBe(1044);
  });

  it('ends the frozen part after the key columns, or after the row numbers when keys are not frozen', () => {
    expect(frozen.edge).toBe(244);
    expect(loose.edge).toBe(44);
  });

  it('widens the row numbers for a sheet of many rows', () => {
    expect(markerWidth(999)).toBe(44);
    expect(markerWidth(100_000)).toBe(56);
    expect(shapeOf(WIDTHS, 2, 100_000).lefts[0]).toBe(56);
  });
});

describe('the count of columns off screen', () => {
  it('is nothing when every column is in view', () => {
    expect(offScreen(frozen, { left: 0, width: 1044 })).toEqual({ left: 0, right: 0 });
  });

  it('counts only columns that are completely out of view to the right', () => {
    expect(offScreen(frozen, { left: 0, width: 600 })).toEqual({ left: 0, right: 1 });
    expect(offScreen(frozen, { left: 0, width: 594 })).toEqual({ left: 0, right: 2 });
    expect(offScreen(frozen, { left: 0, width: 300 })).toEqual({ left: 0, right: 3 });
  });

  it('counts only columns that are completely behind the frozen keys to the left', () => {
    expect(offScreen(frozen, { left: 190, width: 600 })).toEqual({ left: 0, right: 0 });
    expect(offScreen(frozen, { left: 200, width: 600 })).toEqual({ left: 1, right: 0 });
    expect(offScreen(frozen, { left: 444, width: 600 })).toEqual({ left: 2, right: 0 });
  });

  it('never counts a frozen key, and counts a key once keys are not frozen', () => {
    expect(offScreen(frozen, { left: 150, width: 300 }).left).toBe(0);
    expect(offScreen(loose, { left: 150, width: 300 }).left).toBe(1);
  });
});

describe('a click on an arrow', () => {
  it('moves one column to the right, so the next column starts at the frozen keys', () => {
    expect(turned(frozen, { left: 0, width: 600 }, 1)).toBe(200);
    expect(turned(frozen, { left: 200, width: 600 }, 1)).toBe(350);
    expect(turned(frozen, { left: 250, width: 600 }, 1)).toBe(350);
  });

  it('moves one column to the left', () => {
    expect(turned(frozen, { left: 350, width: 600 }, -1)).toBe(200);
    expect(turned(frozen, { left: 250, width: 600 }, -1)).toBe(200);
    expect(turned(frozen, { left: 200, width: 600 }, -1)).toBe(0);
  });

  it('moves nowhere from the first column', () => {
    expect(turned(frozen, { left: 0, width: 600 }, -1)).toBeUndefined();
  });
});

describe('bringing a column into view', () => {
  it('leaves a column in view where it is', () => {
    expect(revealed(frozen, 2, { left: 0, width: 600 })).toBe(0);
  });

  it('never scrolls for a frozen key', () => {
    expect(revealed(frozen, 0, { left: 300, width: 600 })).toBe(300);
  });

  it('scrolls a column behind the frozen keys to their edge', () => {
    expect(revealed(frozen, 2, { left: 300, width: 600 })).toBe(0);
    expect(revealed(frozen, 3, { left: 300, width: 600 })).toBe(200);
  });

  it('scrolls a column past the right edge until its end is in view', () => {
    expect(revealed(frozen, 5, { left: 0, width: 600 })).toBe(444);
  });

  it('shows the start of a column that is wider than the view', () => {
    expect(revealed(frozen, 5, { left: 0, width: 400 })).toBe(500);
  });
});

describe('the box of a cell', () => {
  it('is worked out from the row tops and the column widths, below the headings', () => {
    const tops = new RowLines().tops([0, 1, 2], (row) => (row === 1 ? 3 : 1));
    expect(boxOf(frozen, tops, 1, 2)).toEqual({ left: 244, top: 56, width: 200, height: 68 });
  });
});

describe('fitting a column to its contents', () => {
  const measure = (line: string) => line.length * 7;

  it('takes the widest line of any cell, with NULL cells ignored', () => {
    expect(widestLine(['short', null, 'the longest line\nshort', 'longer'], measure)).toBe(112);
  });

  it('is never narrower than its heading', () => {
    expect(widestLine(['a'], measure, 90)).toBe(90);
  });

  it('goes by the width of the letters and not their number', () => {
    const wide = (line: string) => [...line].reduce((sum, letter) => sum + (letter === 'W' ? 12 : 3), 0);
    expect(widestLine(['iiiiiiiiii', 'WWWW'], wide)).toBe(48);
  });

  it('measures each letter once and only the likeliest lines whole, however many rows there are', () => {
    const counted = vi.fn(measure);
    const texts = Array.from({ length: 5000 }, (_, row) => `row ${row}`);
    expect(widestLine([...texts, 'the widest line of all'], counted)).toBe(154);
    expect(counted.mock.calls.length).toBeLessThan(60);
  });

  it('leaves room for the padding, and stays between the narrowest and widest a fit allows', () => {
    expect(fitted(112.4)).toBe(133);
    expect(fitted(3)).toBe(48);
    expect(fitted(5000)).toBe(640);
  });
});
