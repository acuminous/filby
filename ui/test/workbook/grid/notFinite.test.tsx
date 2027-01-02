import { act, fireEvent, render, screen, within } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';

import { requestOf } from '../../../src/workbook/check';
import { type Check, SheetView } from '../../../src/workbook/grid';
import { Sheet } from '../../../src/workbook/sheet';
import { ENUMS, FIELDS, NAME, PRICE } from '../fixtures';

const PARK = { name: 'Park', version: 1, fields: FIELDS };
const [DC, GS, PR] = [0, 1, 2];
const PARKS = [
  { Code: 'DC', Season: 2026, Name: 'Devon Cliffs', Grade: 'A', Price: '10.50' },
  { Code: 'GS', Season: 2026, Name: 'Golden Sands', Grade: 'B', Price: 'NaN' },
  { Code: 'PR', Season: 2026, Name: 'Primrose Valley', Grade: 'A', Price: '8.00' },
];
const NOT_FINITE = "Value 'NaN' is not a finite value, which a NUMERIC(10,2) field needs";
const WORKBOOK = { effective: new Date('2027-06-01T00:00:00Z') };

function shown(check?: Check) {
  localStorage.clear();
  const sheet = new Sheet({ entity: PARK, enums: ENUMS });
  sheet.append(PARKS);
  sheet.finish();
  render(<SheetView sheet={sheet} {...(check && { check })} />);
  return sheet;
}

const grid = () => screen.getByRole('grid');
const cell = (row: number, column: number) => grid().querySelector(`td[data-r="${row}"][data-c="${column}"]`) as HTMLElement;
const heading = (name: string) => within(grid()).queryByRole('columnheader', { name });
const active = () => {
  const found = grid().querySelector('td.active') as HTMLElement;
  return `${found.dataset.r}:${found.dataset.c}`;
};
const select = (row: number, column: number, held: MouseEventInit = {}) => fireEvent.mouseDown(cell(row, column), held);
const tool = (name: string) => within(screen.getByRole('toolbar', { name: 'Edit' })).getByRole('button', { name }) as HTMLButtonElement;
const box = () => screen.queryByRole('group', { name: 'Failures' });
const count = () => within(box() as HTMLElement).getByRole('status', { name: 'Failing' }).textContent;
const message = () => within(box() as HTMLElement).getByRole('status', { name: 'Failure' }).textContent;
const next = () => fireEvent.click(within(box() as HTMLElement).getByRole('button', { name: 'Next failure' }));
const invalid = (row: number, column: number) => cell(row, column).getAttribute('aria-invalid') === 'true';

describe('a sheet that holds a value in force that is not finite', () => {
  it('counts the cell as a failure before anything is typed, and goes to it', () => {
    shown();
    expect(count()).toBe('1 failure');
    expect(invalid(GS, PRICE)).toBe(true);
    next();
    expect(active()).toBe(`${GS}:${PRICE}`);
    expect(count()).toBe('1 of 1');
    expect(message()).toBe(NOT_FINITE);
  });

  it('shows every row again to reach the cell while only the changed rows are shown', () => {
    const sheet = shown();
    act(() => void sheet.edit([{ row: DC, column: NAME, value: 'Devon' }]));
    fireEvent.click(screen.getByRole('switch', { name: 'Changed rows only' }));
    expect(grid().getAttribute('aria-rowcount')).toBe('2');
    expect(count()).toBe('1 failure');
    next();
    expect(grid().getAttribute('aria-rowcount')).toBe('4');
    expect(active()).toBe(`${GS}:${PRICE}`);
  });

  it('brings back its column, which she had hidden, to show the cell', () => {
    shown();
    select(DC, PRICE);
    fireEvent.click(screen.getByRole('button', { name: 'Hide column' }));
    expect(heading('Price')).toBeNull();
    expect(count()).toBe('1 failure');
    next();
    expect(heading('Price')).not.toBeNull();
    expect(active()).toBe(`${GS}:${PRICE}`);
  });

  it('stops failing when the value above is filled down over it', () => {
    const sheet = shown();
    select(DC, PRICE);
    select(GS, PRICE, { shiftKey: true });
    fireEvent.click(tool('Fill down'));
    expect(sheet.value(GS, PRICE)).toBe('10.50');
    expect(box()).toBeNull();
  });

  it('is filled down as a value that Check is sent, and still fails where it was', () => {
    const sheet = shown();
    select(GS, PRICE);
    select(PR, PRICE, { shiftKey: true });
    fireEvent.click(tool('Fill down'));
    expect(sheet.value(PR, PRICE)).toBe('NaN');
    expect(invalid(PR, PRICE)).toBe(false);
    expect(invalid(GS, PRICE)).toBe(true);
    expect(sheet.stopping).toBe(0);
    expect(requestOf(sheet, WORKBOOK).body.rows).toEqual([['PR', '2026', 'Primrose Valley', 'A', 'NaN', null, null, null]]);
  });

  it('leaves her where she is after a Check of other rows that found nothing', () => {
    const sheet = shown({ run: vi.fn() });
    select(DC, NAME);
    act(() => void sheet.edit([{ row: DC, column: NAME, value: 'Devon' }]));
    act(() => void sheet.mark([]));
    expect(active()).toBe(`${DC}:${NAME}`);
    expect(count()).toBe('1 failure');
  });

  it('takes her to the cell after a Check that it stopped', () => {
    const sheet = shown({ run: vi.fn() });
    select(DC, NAME);
    act(() => void sheet.edit([{ row: GS, column: NAME, value: 'Sands' }]));
    act(() => void sheet.mark([]));
    expect(active()).toBe(`${GS}:${PRICE}`);
    expect(count()).toBe('1 of 1');
  });

  it('keeps failing when the rows are put in key order', () => {
    const sheet = shown();
    act(() => void sheet.keyOrder());
    expect(invalid(GS, PRICE)).toBe(true);
    expect(count()).toBe('1 failure');
  });
});
