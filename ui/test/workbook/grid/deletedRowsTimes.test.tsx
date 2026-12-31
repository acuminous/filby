import { fireEvent, render, screen, within } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';

import type { EntityField } from '../../../src/types';
import { SheetView } from '../../../src/workbook/grid';
import { STAMP_WIDTH, WIDTH } from '../../../src/workbook/grid/columns';
import { Sheet } from '../../../src/workbook/sheet';

const field = (name: string, type: string, key = false): EntityField => ({ name, type, key, nullable: !key, since: null });

const [CODE, OPENS] = [0, 1];
const [AYR, BAY, COVE, DUNE] = [0, 1, 2, 3];
const BEACHES = [
  { code: 'AYR', opens: '2027-06-01T08:00:00.000Z' },
  { code: 'BAY', opens: '2027-10-31T00:52:00.000Z' },
  { code: 'COVE', opens: '2027-10-31T01:52:00.000Z' },
  { code: 'DUNE', opens: '2027-12-01T09:00:00.000Z' },
];

function shown() {
  localStorage.clear();
  const sheet = new Sheet({ entity: { name: 'Beach', version: 1, fields: [field('code', 'TEXT', true), field('opens', 'TIMESTAMP WITH TIME ZONE')] }, enums: [], zone: 'Europe/London' });
  sheet.append(BEACHES);
  sheet.finish();
  render(<SheetView sheet={sheet} />);
  return sheet;
}

const grid = () => screen.getByRole('grid');
const cell = (row: number, column: number) => grid().querySelector(`td[data-r="${row}"][data-c="${column}"]`) as HTMLElement;
const codes = () => [...grid().querySelectorAll<HTMLElement>(`td[data-c="${CODE}"]`)].map((found) => found.textContent);
const times = (sheet: Sheet) => sheet.rows.map((row) => sheet.value(row, OPENS));
const select = (row: number, column: number) => fireEvent.mouseDown(cell(row, column));
const canvas = () => (document.querySelector('.sheet-canvas') as HTMLElement).style.width;
const pasted = () => screen.queryByRole('status', { name: 'Pasted' })?.textContent;
const refused = () => screen.queryByRole('status', { name: 'Refused' })?.textContent;
const hide = () => fireEvent.click(screen.getByRole('button', { name: /^Hide \d+ deleted rows?$/ }));
const bar = () => screen.getByRole('search', { name: 'Find and replace' });
const findBox = () => within(bar()).getByRole('textbox', { name: 'Find' }) as HTMLInputElement;
const matches = () => within(bar()).getByRole('status', { name: 'Matches' }).textContent;

function remove(row: number) {
  select(row, OPENS);
  fireEvent.click(within(screen.getByRole('toolbar', { name: 'Edit' })).getByRole('button', { name: 'Delete row' }));
}

function paste(text: string) {
  const event = new Event('paste', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', { value: { types: ['text/plain'], getData: () => text } });
  fireEvent(grid(), event);
}

function look(text: string) {
  fireEvent.keyDown(grid(), { key: 'f', ctrlKey: true });
  fireEvent.input(findBox(), { target: { value: text } });
}

describe('A column of dates and times, with deleted rows hidden', () => {
  it('keeps its width, which shows the offset', () => {
    shown();
    const before = canvas();
    expect(Number.parseInt(before, 10)).toBeGreaterThanOrEqual(WIDTH + STAMP_WIDTH);
    remove(BAY);
    hide();
    expect(codes()).toEqual(['AYR', 'COVE', 'DUNE']);
    expect(canvas()).toBe(before);
  });

  it('finds a time by what the cells on screen show, and shows the deleted rows when one of them holds a match', () => {
    shown();
    remove(BAY);
    hide();
    look('2027-10-31 01:52:00+00:00');
    expect([matches(), codes()]).toEqual(['1 of 1', ['AYR', 'COVE', 'DUNE']]);
    fireEvent.input(findBox(), { target: { value: '2027-10-31 01:52:00' } });
    expect([matches(), codes()]).toEqual(['2 of 2', ['AYR', 'BAY', 'COVE', 'DUNE']]);
  });

  it('counts a pasted time that the clocks skip as not pasted, beneath the hidden row', () => {
    const sheet = shown();
    remove(BAY);
    hide();
    select(1, OPENS);
    paste('2027-03-28 01:30\n2027-06-02 09:00');
    expect(pasted()).toBe('1 of 2 cells pasted');
    expect(refused()).toBeUndefined();
    expect(times(sheet)).toEqual(['2027-06-01 09:00:00+01:00', '2027-10-31 01:52:00+01:00', '2027-10-31 01:52:00+00:00', '2027-06-02 09:00:00+01:00']);
  });

  it('pastes no time across the hidden row, and counts the row and not the times', () => {
    const sheet = shown();
    remove(BAY);
    hide();
    select(0, OPENS);
    paste('2027-03-28 01:30\n2027-06-02 09:00');
    expect(refused()).toBe('0 of 2 cells pasted · 1 hidden row');
    expect(pasted()).toBeUndefined();
    expect(sheet.counts.changed).toBe(0);
    expect(times(sheet)[AYR]).toBe('2027-06-01 09:00:00+01:00');
    expect([COVE, DUNE].map((row) => sheet.status(row))).toEqual(['inForce', 'inForce']);
  });
});
