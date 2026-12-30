import { describe, expect, it } from 'vitest';

import { beside, hiddenWithout, indexAt } from '../../../src/workbook/grid/failures';
import type { Failed } from '../../../src/workbook/sheet';
import { CODE, GRADE, NAME, PRICE, SEASON, added, loadedSheet } from '../fixtures';

const [DC, GS, PR] = [0, 1, 2];
const check = (message: string) => ({ kind: 'check', message }) as const;

function failing() {
  const sheet = loadedSheet();
  const row = added(sheet, DC, { [CODE]: 'NQ', [SEASON]: '2027' });
  sheet.mark([
    { row: DC, column: NAME, failure: check('one') },
    { row: DC, column: PRICE, failure: check('two') },
    { row: DC, failure: check('three') },
    { row: GS, failure: check('four') },
    { row: PR, column: GRADE, failure: check('five') },
  ]);
  return { sheet, row, failures: sheet.failures() };
}

const said = (failed: Failed | undefined) => failed?.failure.message;

describe('the failure she is on', () => {
  it('is that of the cell she is on', () => {
    const { failures } = failing();
    expect(indexAt(failures, { row: DC, column: PRICE, whole: false })).toBe(1);
    expect(indexAt(failures, { row: PR, column: GRADE, whole: false })).toBe(4);
  });

  it('is that of the row, on a cell of it that has none of its own', () => {
    const { failures } = failing();
    expect(indexAt(failures, { row: DC, column: GRADE, whole: false })).toBe(2);
    expect(indexAt(failures, { row: GS, column: NAME, whole: false })).toBe(3);
  });

  it('is that of the row when she has selected the whole row', () => {
    const { failures } = failing();
    expect(indexAt(failures, { row: DC, column: NAME, whole: true })).toBe(2);
    expect(indexAt(failures, { row: PR, column: GRADE, whole: true })).toBe(-1);
  });

  it('is none on a cell and a row that pass, or with no cell', () => {
    const { failures, row } = failing();
    expect(indexAt(failures, { row, column: NAME, whole: false })).toBe(-1);
    expect(indexAt(failures, { row: PR, column: NAME, whole: false })).toBe(-1);
    expect(indexAt(failures, { row: undefined, column: undefined, whole: false })).toBe(-1);
  });
});

describe('stepping through the failures', () => {
  it('goes from a failure to the next and the one before, in the order of the sheet, and round from either end', () => {
    const { sheet, failures } = failing();
    const from = (row: number, column: number | undefined, direction: 1 | -1, whole = false) => said(beside(sheet, failures, { row, column, whole }, direction));
    expect(from(DC, NAME, 1)).toBe('two');
    expect(from(DC, PRICE, 1)).toBe('three');
    expect(from(DC, NAME, 1, true)).toBe('four');
    expect(from(GS, NAME, 1)).toBe('five');
    expect(from(PR, GRADE, 1)).toBe('one');
    expect(from(DC, NAME, -1)).toBe('five');
    expect(from(PR, GRADE, -1)).toBe('four');
    expect(from(DC, PRICE, -1)).toBe('one');
  });

  it('goes from a cell that passes to the nearest failure in that direction', () => {
    const { sheet, row, failures } = failing();
    const from = (at: number, column: number, direction: 1 | -1) => said(beside(sheet, failures, { row: at, column, whole: false }, direction));
    expect(from(row, NAME, 1)).toBe('four');
    expect(from(row, NAME, -1)).toBe('three');
    expect(from(PR, NAME, 1)).toBe('five');
    expect(from(PR, NAME, -1)).toBe('four');
    expect(from(PR, PRICE, 1)).toBe('one');
    expect(from(PR, PRICE, -1)).toBe('five');
  });

  it('starts at the first failure, or the last, with no cell', () => {
    const { sheet, failures } = failing();
    expect(said(beside(sheet, failures, { row: undefined, column: undefined, whole: false }, 1))).toBe('one');
    expect(said(beside(sheet, failures, { row: undefined, column: undefined, whole: false }, -1))).toBe('five');
  });

  it('goes nowhere when nothing fails', () => {
    const sheet = loadedSheet();
    expect(beside(sheet, sheet.failures(), { row: DC, column: NAME, whole: false }, 1)).toBeUndefined();
  });
});

describe('the hidden columns after a Check', () => {
  it('are those with no failing cell', () => {
    const { sheet, failures } = failing();
    expect(hiddenWithout(sheet, ['Name', 'Open', 'Grade', 'Tags'], failures)).toEqual(['Open', 'Tags']);
  });

  it('are the same list when none of them has a failing cell', () => {
    const { sheet, failures } = failing();
    const hidden = ['Open', 'Tags'];
    expect(hiddenWithout(sheet, hidden, failures)).toBe(hidden);
  });
});
