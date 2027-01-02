import { fireEvent, render, screen, within } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';

import type { EntityField } from '../../../src/types';
import { SheetView } from '../../../src/workbook/grid';
import { Sheet } from '../../../src/workbook/sheet';

const field = (name: string, type: string, key = false): EntityField => ({ name, type, key, nullable: !key, since: null });

const SEEN = 1;

function shown() {
  const sheet = new Sheet({ entity: { name: 'Beach', version: 1, fields: [field('code', 'TEXT', true), field('seen', 'TIMESTAMP WITH TIME ZONE[]')] }, enums: [], zone: 'Europe/London' });
  sheet.append([{ code: 'AYR', seen: ['2027-06-01T08:00:00.000Z', '2027-10-31T01:52:00.000Z'] }]);
  sheet.finish();
  render(<SheetView sheet={sheet} />);
  return sheet;
}

const grid = () => screen.getByRole('grid');
const cell = () => grid().querySelector(`td[data-r="0"][data-c="${SEEN}"]`) as HTMLElement;
const box = () => screen.getByRole('dialog');
const values = () => [...box().querySelectorAll<HTMLTextAreaElement>('.values .value')].map((value) => value.value);
const fresh = () => within(box()).getByRole('textbox', { name: 'New value' });
const done = () => fireEvent.click(within(box()).getByRole('button', { name: 'Done' }));

function open() {
  fireEvent.mouseDown(cell());
  fireEvent.keyDown(grid(), { key: 'F2' });
}

function add(text: string) {
  fireEvent.input(fresh(), { target: { value: text } });
  fireEvent.keyDown(fresh(), { key: 'Enter' });
}

describe('a list of dates and times', () => {
  it('shows each value in the time zone of the sheet, in the cell and in the box', () => {
    shown();
    expect(cell().textContent).toBe('2027-06-01 09:00:00+01:00 · 2027-10-31 01:52:00+00:00');
    open();
    expect(values()).toEqual(['2027-06-01 09:00:00+01:00', '2027-10-31 01:52:00+00:00']);
  });

  it('gives a value added with no zone its offset when the list is finished', () => {
    const sheet = shown();
    open();
    add('2027-01-15 09:00');
    add('2027-10-31 01:30');
    done();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(sheet.value(0, SEEN)).toBe('{"2027-06-01 09:00:00+01:00","2027-10-31 01:52:00+00:00","2027-01-15 09:00:00+00:00","2027-10-31 01:30:00+01:00"}');
  });

  it('refuses a list with a time the clocks skip, with the reason, and leaves the box open', () => {
    const sheet = shown();
    open();
    add('2027-03-28 01:30');
    done();
    expect(within(box()).getByRole('alert').textContent).toBe(`seen '{"2027-06-01 09:00:00+01:00","2027-10-31 01:52:00+00:00","2027-03-28 01:30"}' has a value that is not a valid date and time in Europe/London.`);
    expect(sheet.counts.changed).toBe(0);
  });
});
