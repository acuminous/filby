import { fireEvent, render, screen } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';

import { SheetView } from '../../../src/workbook/grid';
import { Sheet } from '../../../src/workbook/sheet';
import { CODE, ENUMS, FIELDS, GRADE, NAME, PRICE } from '../fixtures';

const NAMES = ['Devon Cliffs', 'Golden Sands', 'Greenacres', 'Garreg Wen', 'Golden Coast', 'Gwel an Mor', 'Glan y Mor', 'Greenfields', 'Seashore'];
const LAST = NAMES.length - 1;

function shown(names = NAMES) {
  const sheet = new Sheet({ entity: { name: 'Park', version: 1, fields: FIELDS }, enums: ENUMS });
  sheet.append(names.map((Name, index) => ({ Code: `P${index}`, Season: 2026, Name, Grade: 'A', Price: '10.50' })));
  sheet.finish();
  render(<SheetView sheet={sheet} />);
  return sheet;
}

const grid = () => screen.getByRole('grid');
const cell = (row: number, column: number) => grid().querySelector(`td[data-r="${row}"][data-c="${column}"]`) as HTMLElement;
const active = () => {
  const found = grid().querySelector('td.active') as HTMLElement;
  return `${found.dataset.r}:${found.dataset.c}`;
};
const editor = () => document.querySelector('.sheet-editor textarea') as HTMLTextAreaElement;
const editing = () => editor().parentElement?.classList.contains('on') ?? false;
const options = () => screen.queryAllByRole('option').map((option) => option.textContent);
const picked = () => screen.queryAllByRole('option', { selected: true }).map((option) => option.textContent);
const more = () => document.querySelector('.sheet-choices .more');
const press = (key: string, held: KeyboardEventInit = {}) => fireEvent.keyDown(grid(), { key, ...held });
const pressIn = (key: string, held: KeyboardEventInit = {}) => fireEvent.keyDown(editor(), { key, ...held });
const select = (row: number, column: number) => fireEvent.mouseDown(cell(row, column));
const enter = (text: string) => fireEvent.input(editor(), { target: { value: text } });

function type(text: string) {
  press(text.charAt(0));
  enter(text);
}

describe('a cell of a text field', () => {
  it('offers nothing when an edit begins with F2, until she changes the text', () => {
    shown(['Devon', 'Devon Cliffs', 'Seashore']);
    select(0, NAME);
    press('F2');
    expect(editing()).toBe(true);
    expect(editor().value).toBe('Devon');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(editor().getAttribute('aria-autocomplete')).toBe('list');
    enter('Devon ');
    expect(options()).toEqual(['Devon Cliffs']);
  });

  it('offers the values of its column that start with what she typed, with none picked', () => {
    shown();
    select(LAST, NAME);
    type('gre');
    expect(options()).toEqual(['Greenacres', 'Greenfields']);
    expect(picked()).toEqual([]);
    expect(more()).toBeNull();
    expect(screen.getByRole('listbox').getAttribute('aria-label')).toBe('Name');
  });

  it('shows five values and the number left over, which is not a value', () => {
    shown();
    select(LAST, NAME);
    type('G');
    expect(options()).toEqual(['Garreg Wen', 'Glan y Mor', 'Golden Coast', 'Golden Sands', 'Greenacres']);
    expect(more()?.textContent).toBe('2 more');
  });

  it('narrows the list with each further key, and closes it when nothing matches', () => {
    shown();
    select(LAST, NAME);
    type('G');
    enter('Go');
    expect(options()).toEqual(['Golden Coast', 'Golden Sands']);
    expect(more()).toBeNull();
    enter('Gox');
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('keeps what she typed for Return when she has not moved into the list', () => {
    const sheet = shown();
    select(LAST, NAME);
    type('Gre');
    pressIn('Enter');
    expect(sheet.value(LAST, NAME)).toBe('Gre');
    expect(editing()).toBe(false);
  });

  it('keeps what she typed for Tab and when she clicks away', () => {
    const sheet = shown();
    select(LAST, NAME);
    type('Gre');
    pressIn('Tab');
    expect(sheet.value(LAST, NAME)).toBe('Gre');
    select(0, NAME);
    type('Gol');
    fireEvent.blur(editor());
    expect(sheet.value(0, NAME)).toBe('Gol');
  });

  it('moves into the list for the down arrow, and Return takes the value she is on', () => {
    const sheet = shown();
    select(0, NAME);
    type('g');
    pressIn('ArrowDown');
    expect(picked()).toEqual(['Garreg Wen']);
    expect(editing()).toBe(true);
    pressIn('ArrowDown');
    expect(picked()).toEqual(['Glan y Mor']);
    pressIn('Enter');
    expect(sheet.value(0, NAME)).toBe('Glan y Mor');
    expect(editing()).toBe(false);
    expect(active()).toBe(`1:${NAME}`);
  });

  it('stops at the last value, and never reaches the number left over', () => {
    shown();
    select(0, NAME);
    type('g');
    for (let times = 0; times < 8; times++) pressIn('ArrowDown');
    expect(picked()).toEqual(['Greenacres']);
  });

  it('goes back to what she typed for the up arrow from the first value', () => {
    const sheet = shown();
    select(0, NAME);
    type('gre');
    pressIn('ArrowDown');
    pressIn('ArrowUp');
    expect(picked()).toEqual([]);
    pressIn('Enter');
    expect(sheet.value(0, NAME)).toBe('gre');
  });

  it('finishes the edit and moves up a row for the up arrow when she has not moved into the list', () => {
    const sheet = shown();
    select(1, NAME);
    type('Gre');
    expect(options()).toEqual(['Greenacres', 'Greenfields']);
    pressIn('ArrowUp');
    expect(sheet.value(1, NAME)).toBe('Gre');
    expect(active()).toBe(`0:${NAME}`);
  });

  it('finishes the edit and moves down a row for the down arrow when no list is showing', () => {
    const sheet = shown();
    select(0, NAME);
    type('Sandy');
    pressIn('ArrowDown');
    expect(sheet.value(0, NAME)).toBe('Sandy');
    expect(active()).toBe(`1:${NAME}`);
  });

  it('moves into the list for the down arrow after F2 as well', () => {
    const sheet = shown(['Devon', 'Devon Cliffs', 'Seashore']);
    select(0, NAME);
    press('F2');
    enter('Devon ');
    pressIn('ArrowDown');
    expect(picked()).toEqual(['Devon Cliffs']);
    pressIn('Tab');
    expect(sheet.value(0, NAME)).toBe('Devon Cliffs');
    expect(active()).toBe(`0:${GRADE}`);
  });

  it('forgets the value she was on when she types again', () => {
    const sheet = shown();
    select(0, NAME);
    type('g');
    pressIn('ArrowDown');
    enter('go');
    expect(picked()).toEqual([]);
    pressIn('Enter');
    expect(sheet.value(0, NAME)).toBe('go');
  });

  it('takes a value she clicks, without the click taking the focus from the text', () => {
    const sheet = shown();
    select(0, NAME);
    type('s');
    const option = screen.getByRole('option', { name: 'Seashore' });
    expect(fireEvent.mouseDown(option)).toBe(false);
    fireEvent.click(option);
    expect(sheet.value(0, NAME)).toBe('Seashore');
    expect(editing()).toBe(false);
    expect(active()).toBe(`1:${NAME}`);
  });

  it('shows a value of several lines on one line, and takes it whole', () => {
    const sheet = shown(['Sandy Bay\nLittleham', 'Seashore']);
    select(1, NAME);
    type('san');
    expect(options()).toEqual(['Sandy Bay Littleham']);
    fireEvent.click(screen.getByRole('option', { name: 'Sandy Bay Littleham' }));
    expect(sheet.value(1, NAME)).toBe('Sandy Bay\nLittleham');
  });

  it('keeps the edit open when she clicks the number left over', () => {
    const sheet = shown();
    select(LAST, NAME);
    type('G');
    const line = more() as HTMLElement;
    expect(fireEvent.mouseDown(line)).toBe(false);
    fireEvent.click(line);
    expect(editing()).toBe(true);
    expect(sheet.value(LAST, NAME)).toBe('Seashore');
  });

  it('gives up what she typed for Escape, list or no list', () => {
    const sheet = shown();
    select(0, NAME);
    type('g');
    pressIn('ArrowDown');
    pressIn('Escape');
    expect(sheet.value(0, NAME)).toBe('Devon Cliffs');
    expect(editing()).toBe(false);
  });
});

describe('a cell that suggests nothing', () => {
  it('is a number, though other rows hold what she typed', () => {
    shown();
    select(0, PRICE);
    type('1');
    expect(editor().value).toBe('1');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(editor().getAttribute('aria-autocomplete')).toBeNull();
  });

  it('is an enum, which keeps its own list and takes the value it has narrowed to', () => {
    const sheet = shown();
    sheet.edit([{ row: 0, column: GRADE, value: 'B' }]);
    select(1, GRADE);
    type('b');
    expect(options()).toEqual(['A', 'B', 'C']);
    expect(picked()).toEqual(['B']);
    expect(more()).toBeNull();
    pressIn('Enter');
    expect(sheet.value(1, GRADE)).toBe('B');
  });
});

describe('a key made of several fields', () => {
  it('suggests the values of its own field', () => {
    const sheet = shown();
    sheet.addRows(0);
    select(1, CODE);
    type('p');
    expect(options()).toEqual(['P0', 'P1', 'P2', 'P3', 'P4']);
    expect(more()?.textContent).toBe('4 more');
  });
});
