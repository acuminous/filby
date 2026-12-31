import { act, fireEvent, render, screen, within } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';

import { SheetView } from '../../../src/workbook/grid';
import { Sheet } from '../../../src/workbook/sheet';
import { CODE, DETAILS, ENUMS, FIELDS, GRADE, NAME, OPEN, PRICE, RECORDS, SEASON, TAGS } from '../fixtures';

const PARK = { name: 'Park', version: 1, fields: FIELDS };
const [DC, GS, PR] = [0, 1, 2];

function shown(records = RECORDS) {
  const sheet = new Sheet({ entity: PARK, enums: ENUMS });
  sheet.append(records);
  sheet.finish();
  render(<SheetView sheet={sheet} />);
  return sheet;
}

const grid = () => screen.getByRole('grid');
const cell = (row: number, column: number) => grid().querySelector(`td[data-r="${row}"][data-c="${column}"]`) as HTMLElement;
const number = (row: number) => grid().querySelector(`tbody th[data-r="${row}"]`) as HTMLElement;
const heading = (name: string) => within(grid()).getByRole('columnheader', { name });
const headings = () => within(grid()).getAllByRole('columnheader').flatMap((found) => (found.dataset.c === undefined ? [] : [found.getAttribute('aria-label')]));
const active = () => {
  const found = grid().querySelector('td.active') as HTMLElement;
  return `${found.dataset.r}:${found.dataset.c}`;
};
const selected = () => [...grid().querySelectorAll<HTMLElement>('td[aria-selected="true"]')].map((found) => `${found.dataset.r}:${found.dataset.c}`);
const editor = () => document.querySelector('.sheet-editor textarea') as HTMLTextAreaElement;
const tool = (name: string) => within(screen.getByRole('toolbar', { name: 'Edit' })).getByRole('button', { name }) as HTMLButtonElement;
const press = (key: string, held: KeyboardEventInit = {}) => fireEvent.keyDown(grid(), { key, ...held });
const select = (row: number, column: number, held: MouseEventInit = {}) => fireEvent.mouseDown(cell(row, column), held);
const invalid = (row: number, column: number) => cell(row, column).getAttribute('aria-invalid') === 'true';
const changedOnly = () => fireEvent.click(screen.getByRole('switch', { name: 'Changed rows only' }));
const status = () => screen.queryByRole('status', { name: 'Pasted' })?.textContent;
const refused = () => screen.queryByRole('status', { name: 'Refused' })?.textContent;
const box = () => screen.queryByRole('dialog', { name: 'Unwanted characters' });
const lines = () => within(box() as HTMLElement).getAllByRole('row').slice(1).map((row) => [...row.children].map((part) => part.textContent));
const handle = () => grid().querySelector('.sheet-fill') as HTMLElement;
const names = (sheet: Sheet) => sheet.rows.map((row) => sheet.value(row, NAME));

function hide(row: number, column: number) {
  select(row, column);
  fireEvent.click(screen.getByRole('button', { name: 'Hide column' }));
}

function clipboardEvent(type: 'copy' | 'cut' | 'paste', text?: string, on: Element = grid()) {
  const held: { text?: string } = { text };
  const clipboardData = { types: text === undefined ? [] : ['text/plain'], getData: () => held.text ?? '', setData: (_: string, value: string) => (held.text = value) };
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', { value: clipboardData });
  fireEvent(on, event);
  return { text: held.text, taken: event.defaultPrevented };
}

const copy = () => clipboardEvent('copy').text;
const cut = () => clipboardEvent('cut').text;
const paste = (text: string) => clipboardEvent('paste', text);

function drag(row: number, column: number) {
  fireEvent.mouseDown(handle());
  fireEvent.mouseOver(cell(row, column));
  fireEvent.mouseUp(document.body);
}

describe('Copy', () => {
  it('puts the selected cells on the clipboard as a spreadsheet writes them', () => {
    shown([
      { Code: 'DC', Season: 2026, Name: 'Devon\nCliffs', Grade: 'A' },
      { Code: 'GS', Season: 2026, Name: '"Golden" Sands', Grade: null },
    ]);
    select(DC, NAME);
    select(GS, GRADE, { shiftKey: true });
    expect(clipboardEvent('copy')).toEqual({ text: '"Devon\nCliffs"\tA\n"""Golden"" Sands"\t', taken: true });
  });

  it('puts a list on the clipboard as PostgreSQL writes an array, and reads the same back', () => {
    const sheet = shown([
      { Code: 'DC', Season: 2026, Name: 'Devon Cliffs', Tags: ['sea view', 'a,b', 'say "hi"', '', null] },
      { Code: 'GS', Season: 2026, Name: 'Golden Sands', Tags: [] },
      { Code: 'PR', Season: 2026, Name: 'Primrose Valley', Tags: null },
    ]);
    select(DC, TAGS);
    expect(copy()).toBe('{"sea view","a,b","say \\"hi\\"","",NULL}');
    select(DC, TAGS);
    select(PR, TAGS, { shiftKey: true });
    const copied = copy();
    expect(copied).toBe('{"sea view","a,b","say \\"hi\\"","",NULL}\n{}\n\n');
    sheet.clear({ rows: [DC, GS], columns: [TAGS] });
    select(DC, TAGS);
    paste(copied ?? '');
    expect([sheet.value(DC, TAGS), sheet.value(GS, TAGS), sheet.value(PR, TAGS)]).toEqual(['{"sea view","a,b","say \\"hi\\"","",NULL}', '{}', null]);
    expect(sheet.counts.changed).toBe(0);
  });

  it('copies one cell as its text alone', () => {
    shown();
    select(GS, NAME);
    expect(copy()).toBe('Golden Sands');
  });

  it('copies a blank cell as a line break, so that the clipboard is not left empty', () => {
    const sheet = shown();
    select(PR, NAME);
    expect(copy()).toBe('\n');
    select(DC, NAME);
    paste('\n');
    expect(sheet.value(DC, NAME)).toBeNull();
  });

  it('copies whole rows and whole columns', () => {
    shown();
    fireEvent.mouseDown(number(PR));
    expect(copy()).toBe('PR\t2026\t\t\t\t\t\t');
    fireEvent.mouseDown(heading('Name'));
    expect(copy()).toBe('Devon Cliffs\nGolden Sands\n\n');
  });

  it('leaves out a hidden column that lies between the first and last selected', () => {
    shown();
    hide(DC, GRADE);
    select(DC, NAME);
    select(DC, PRICE - 1, { shiftKey: true });
    expect(copy()).toBe('Devon Cliffs\t10.50');
    expect(refused()).toBeUndefined();
  });

  it('leaves the hidden columns out of whole rows', () => {
    shown();
    hide(DC, GRADE);
    hide(DC, DETAILS - 1);
    hide(DC, TAGS - 2);
    fireEvent.mouseDown(number(DC));
    expect(copy()).toBe('DC\t2026\tDevon Cliffs\t10.50\ttrue');
  });

  it('copies the rows shown when only changed rows are shown', () => {
    const sheet = shown();
    sheet.edit([{ row: PR, column: NAME, value: 'Presthaven' }]);
    changedOnly();
    fireEvent.mouseDown(heading('Name'));
    expect(copy()).toBe('Presthaven');
  });

  it('leaves the clipboard to the text while a cell is being edited', () => {
    shown();
    select(DC, NAME);
    press('F2');
    expect(clipboardEvent('copy', undefined, editor())).toEqual({ text: undefined, taken: false });
    expect(clipboardEvent('paste', 'Pasted', editor()).taken).toBe(false);
  });
});

describe('Cut', () => {
  it('copies the selected cells and clears them, as one step of undo', () => {
    const sheet = shown();
    select(DC, NAME);
    select(GS, GRADE, { shiftKey: true });
    expect(cut()).toBe('Devon Cliffs\tA\nGolden Sands\tB');
    expect([sheet.value(DC, NAME), sheet.value(DC, GRADE), sheet.value(GS, NAME), sheet.value(GS, GRADE)]).toEqual([null, null, null, null]);
    expect(selected()).toEqual([`0:${NAME}`, `0:${GRADE}`, `1:${NAME}`, `1:${GRADE}`]);
    sheet.undo();
    expect(sheet.counts.changed).toBe(0);
  });

  it('copies a key of a row in force and leaves it in place', () => {
    const sheet = shown();
    select(DC, SEASON);
    select(DC, NAME, { shiftKey: true });
    expect(cut()).toBe('2026\tDevon Cliffs');
    expect(sheet.cells(DC).slice(0, 3)).toEqual(['DC', '2026', null]);
  });

  it('is refused across a hidden column: nothing is copied or cleared, and the sheet counts the column', () => {
    const sheet = shown();
    hide(DC, GRADE);
    select(DC, NAME);
    select(GS, PRICE - 1, { shiftKey: true });
    expect(clipboardEvent('cut')).toEqual({ text: undefined, taken: true });
    expect(sheet.counts.changed).toBe(0);
    expect(headings()).not.toContain('Grade');
    expect(refused()).toBe('0 of 4 cells cut · 1 hidden column');
  });
});

describe('Clear', () => {
  it('is refused across a hidden column, from the key and from the toolbar, and the sheet counts the column', () => {
    const sheet = shown();
    hide(DC, GRADE);
    select(DC, NAME);
    select(DC, PRICE - 1, { shiftKey: true });
    press('Delete');
    expect(sheet.counts.changed).toBe(0);
    expect(refused()).toBe('0 of 2 cells cleared · 1 hidden column');
    select(GS, NAME);
    expect(refused()).toBeUndefined();
    select(GS, PRICE - 1, { shiftKey: true });
    fireEvent.click(tool('Clear'));
    expect(sheet.counts.changed).toBe(0);
    expect(refused()).toBe('0 of 2 cells cleared · 1 hidden column');
  });

  it('is refused for whole rows while any column is hidden', () => {
    const sheet = shown();
    hide(DC, GRADE);
    hide(DC, PRICE - 1);
    fireEvent.mouseDown(number(GS));
    press('Backspace');
    expect(sheet.counts.changed).toBe(0);
    expect(refused()).toBe('0 of 6 cells cleared · 2 hidden columns');
  });

  it('goes ahead beside a hidden column, and once the column is shown', () => {
    const sheet = shown();
    hide(DC, GRADE);
    select(DC, NAME);
    press('Delete');
    expect(sheet.value(DC, NAME)).toBeNull();
    select(GS, NAME);
    select(GS, PRICE - 1, { shiftKey: true });
    press('Delete');
    expect(refused()).toBe('0 of 2 cells cleared · 1 hidden column');
    fireEvent.click(screen.getByRole('button', { name: 'Show 1 hidden' }));
    expect(refused()).toBeUndefined();
    select(GS, NAME);
    select(GS, PRICE, { shiftKey: true });
    press('Delete');
    expect(sheet.cells(GS).slice(NAME, PRICE + 1)).toEqual([null, null, null]);
  });
});

describe('Revert and deleting rows', () => {
  it('go ahead across a hidden column', () => {
    const sheet = shown();
    sheet.edit([
      { row: DC, column: NAME, value: 'Devon' },
      { row: DC, column: PRICE, value: '1.00' },
    ]);
    hide(DC, GRADE);
    select(DC, NAME);
    select(DC, PRICE - 1, { shiftKey: true });
    fireEvent.click(tool('Revert'));
    expect([sheet.value(DC, NAME), sheet.value(DC, PRICE), refused()]).toEqual(['Devon Cliffs', '10.50', undefined]);
    fireEvent.mouseDown(number(GS));
    fireEvent.click(tool('Delete row'));
    expect([sheet.status(GS), refused()]).toEqual(['deleted', undefined]);
  });
});

describe('Paste', () => {
  it('goes in by cell order from the selected cell, with a blank cell as NULL, and selects what was pasted', () => {
    const sheet = shown();
    select(DC, NAME);
    expect(paste('Devon\tB\t\nGolden\t\t9.99\n').taken).toBe(true);
    expect(sheet.cells(DC).slice(NAME, PRICE + 1)).toEqual(['Devon', 'B', null]);
    expect(sheet.cells(GS).slice(NAME, PRICE + 1)).toEqual(['Golden', null, '9.99']);
    expect(selected()).toEqual([`0:${NAME}`, `0:${GRADE}`, `0:${PRICE}`, `1:${NAME}`, `1:${GRADE}`, `1:${PRICE}`]);
    expect(active()).toBe(`0:${NAME}`);
    expect(document.activeElement).toBe(grid());
    expect(status()).toBeUndefined();
    sheet.undo();
    expect(sheet.counts.changed).toBe(0);
  });

  it('does not match a heading in the pasted text to a column', () => {
    const sheet = shown();
    select(DC, NAME);
    paste('Price\n12.00');
    expect(names(sheet)).toEqual(['Price', '12.00', null]);
  });

  it('adds rows when it runs past the last row, and undoes them with the paste', () => {
    const sheet = shown();
    select(PR, CODE);
    paste('PR\t2026\tPresthaven\nQQ\t2026\tFirst\nRR\t2026\tSecond');
    expect(sheet.rows.map((row) => sheet.value(row, CODE))).toEqual(['DC', 'GS', 'PR', 'QQ', 'RR']);
    expect(names(sheet)).toEqual(['Devon Cliffs', 'Golden Sands', 'Presthaven', 'First', 'Second']);
    expect(selected()).toHaveLength(9);
    expect(status()).toBeUndefined();
    sheet.undo();
    expect(sheet.size).toBe(3);
  });

  it('is refused when the cells would reach a hidden column: nothing is written, the column stays hidden, and the sheet counts it', () => {
    const sheet = shown();
    hide(DC, GRADE);
    select(DC, NAME);
    expect(paste('Devon\tC\t11.00\nGolden\tC\t9.00').taken).toBe(true);
    expect(sheet.counts.changed).toBe(0);
    expect(headings()).toEqual(['Code', 'Season', 'Name', 'Price', 'Open', 'Details', 'Tags']);
    expect(refused()).toBe('0 of 6 cells pasted · 1 hidden column');
    expect(selected()).toEqual([`0:${NAME}`]);
  });

  it('is refused before it warns of unwanted characters', () => {
    shown();
    hide(DC, GRADE);
    select(DC, NAME);
    paste(' Devon \tC');
    expect(box()).toBeNull();
    expect(refused()).toBe('0 of 2 cells pasted · 1 hidden column');
  });

  it('goes in when the pasted cells do not reach the hidden column, and the count of a refusal goes with the next change', () => {
    const sheet = shown();
    hide(DC, PRICE);
    select(DC, NAME);
    paste('Devon\tA\t1.00');
    expect(refused()).toBe('0 of 3 cells pasted · 1 hidden column');
    paste('Devon\tA');
    expect(sheet.value(DC, NAME)).toBe('Devon');
    expect(headings()).not.toContain('Price');
    expect(refused()).toBeUndefined();
  });

  it('does not repeat one copied cell across a hidden column between the first and last selected', () => {
    const sheet = shown();
    hide(DC, GRADE);
    select(DC, NAME);
    select(GS, PRICE - 1, { shiftKey: true });
    paste('C');
    expect(sheet.counts.changed).toBe(0);
    expect(headings()).not.toContain('Grade');
    expect(refused()).toBe('0 of 4 cells pasted · 1 hidden column');
  });

  it('does not write to a key of a row in force or to a deleted row, puts the rest in and counts what went in', () => {
    const sheet = shown();
    sheet.deleteRows([GS]);
    select(DC, SEASON);
    paste('1999\tOne\n1999\tTwo\n1999\tThree');
    expect(sheet.cells(DC).slice(0, 3)).toEqual(['DC', '2026', 'One']);
    expect(sheet.cells(GS).slice(0, 3)).toEqual(['GS', '2026', 'Golden Sands']);
    expect(sheet.cells(PR).slice(0, 3)).toEqual(['PR', '2026', 'Three']);
    expect(status()).toBe('2 of 6 cells pasted');
    act(() => {
      sheet.edit([{ row: DC, column: PRICE, value: '1' }]);
    });
    expect(status()).toBeUndefined();
  });

  it('counts a key that is pasted over itself as pasted', () => {
    shown();
    select(DC, CODE);
    paste('DC\t2026\tDevon');
    expect(status()).toBeUndefined();
  });

  it('drops what falls to the right of the last column, and counts what went in', () => {
    const sheet = shown();
    select(DC, TAGS);
    paste('sand\tbeyond\nsea\tbeyond');
    expect([sheet.value(DC, TAGS), sheet.value(GS, TAGS)]).toEqual(['{sand}', '{sea}']);
    expect(selected()).toEqual([`0:${TAGS}`, `1:${TAGS}`]);
    expect(status()).toBe('2 of 4 cells pasted');
  });

  it('repeats one copied cell across the selection', () => {
    const sheet = shown();
    select(DC, NAME);
    select(PR, GRADE, { shiftKey: true });
    paste('C');
    expect(sheet.rows.map((row) => [sheet.value(row, NAME), sheet.value(row, GRADE)])).toEqual([
      ['C', 'C'],
      ['C', 'C'],
      ['C', 'C'],
    ]);
    expect(selected()).toHaveLength(6);
    sheet.undo();
    expect(sheet.counts.changed).toBe(0);
  });

  it('goes in from the top left of a selection that is larger than a block of several cells', () => {
    const sheet = shown();
    select(DC, NAME);
    select(PR, NAME, { shiftKey: true });
    paste('One\nTwo');
    expect(names(sheet)).toEqual(['One', 'Two', null]);
    expect(selected()).toEqual([`0:${NAME}`, `1:${NAME}`]);
  });

  it('goes into the rows shown when only changed rows are shown, and adds rows beneath the last of them', () => {
    const sheet = shown();
    sheet.edit([
      { row: DC, column: PRICE, value: '1' },
      { row: PR, column: PRICE, value: '2' },
    ]);
    changedOnly();
    select(0, NAME);
    paste('One\nTwo\nThree');
    expect(names(sheet)).toEqual(['One', 'Golden Sands', 'Two', 'Three']);
    expect(selected()).toEqual([`0:${NAME}`, `1:${NAME}`, `2:${NAME}`]);
  });

  it('keeps a value outside the list of an enum and marks the cell as failing', () => {
    const sheet = shown();
    select(DC, GRADE);
    paste('D\nb');
    expect([sheet.value(DC, GRADE), sheet.value(GS, GRADE)]).toEqual(['D', 'B']);
    expect([invalid(DC, GRADE), invalid(GS, GRADE)]).toEqual([true, false]);
    expect(cell(DC, GRADE).classList.contains('failing')).toBe(true);
    expect(status()).toBeUndefined();
  });

  it('keeps text that is not JSON in a JSON column and marks the cell as failing', () => {
    shown();
    select(GS, DETAILS);
    paste('{ pool }');
    expect(invalid(GS, DETAILS)).toBe(true);
  });

  it('does nothing when the clipboard holds no text', () => {
    const sheet = shown();
    select(DC, NAME);
    clipboardEvent('paste');
    expect(sheet.counts.changed).toBe(0);
  });
});

describe('Unwanted characters', () => {
  const MESSY = ' Devon\u00A0Cliffs\t\u201CGolden\u201D\nPlain\tSands\u2026 ';

  it('are not asked about when the pasted text has none', () => {
    shown();
    select(DC, NAME);
    paste('Line one\nLine two');
    expect(box()).toBeNull();
  });

  it('are listed by class, with the number of cells each was found in, before anything is pasted', () => {
    const sheet = shown();
    select(DC, NAME);
    paste(MESSY);
    expect(lines()).toEqual([
      ['', 'Spaces at the start or endA space or a tab before or after the value', '2'],
      ['', 'Invisible charactersNon-breaking spaces, zero-width spaces and control characters', '1'],
      ['', 'Typographic charactersCurly quotes, long dashes and the ellipsis', '2'],
    ]);
    expect(sheet.counts.changed).toBe(0);
  });

  it('lists only the classes that were found', () => {
    shown();
    select(DC, NAME);
    paste('Devon ');
    expect(lines()).toEqual([['', 'Spaces at the start or endA space or a tab before or after the value', '1']]);
  });

  it('fixes every class unless she says otherwise, and pastes', () => {
    const sheet = shown();
    select(DC, NAME);
    paste(MESSY);
    fireEvent.click(within(box() as HTMLElement).getByRole('button', { name: 'Paste' }));
    expect(box()).toBeNull();
    expect([sheet.value(DC, NAME), sheet.value(DC, GRADE), sheet.value(GS, NAME), sheet.value(GS, GRADE)]).toEqual(['Devon Cliffs', '"Golden"', 'Plain', 'Sands...']);
    expect(selected()).toHaveLength(4);
  });

  it('pastes a class as it was when she chooses not to fix it', () => {
    const sheet = shown();
    select(DC, NAME);
    paste(MESSY);
    fireEvent.click(within(box() as HTMLElement).getByRole('checkbox', { name: 'Fix typographic characters' }));
    fireEvent.click(within(box() as HTMLElement).getByRole('checkbox', { name: 'Fix spaces at the start or end' }));
    fireEvent.click(within(box() as HTMLElement).getByRole('button', { name: 'Paste' }));
    expect([sheet.value(DC, NAME), sheet.value(DC, GRADE), sheet.value(GS, GRADE)]).toEqual([' Devon Cliffs', '\u201CGolden\u201D', 'Sands\u2026 ']);
  });

  it('pastes nothing when she cancels', () => {
    const sheet = shown();
    select(DC, NAME);
    paste(MESSY);
    fireEvent.click(within(box() as HTMLElement).getByRole('button', { name: 'Cancel' }));
    expect(box()).toBeNull();
    expect(sheet.counts.changed).toBe(0);
    expect(sheet.canUndo).toBe(false);
  });

  it('are not looked for in what she types', () => {
    const sheet = shown();
    select(DC, NAME);
    press('x');
    fireEvent.input(editor(), { target: { value: ' Devon\u2026 ' } });
    fireEvent.keyDown(editor(), { key: 'Enter' });
    expect(box()).toBeNull();
    expect(sheet.value(DC, NAME)).toBe(' Devon\u2026 ');
  });
});

describe('Fill down', () => {
  it('is not offered while one row is selected, and its keys do nothing then', () => {
    const sheet = shown();
    select(DC, NAME);
    expect(tool('Fill down').disabled).toBe(true);
    expect(press('d', { ctrlKey: true })).toBe(false);
    expect(sheet.counts.changed).toBe(0);
    expect(editor().value).toBe('');
  });

  it('fills the rows beneath the top row of the selection with its values, as one step of undo', () => {
    const sheet = shown();
    select(DC, NAME);
    select(PR, GRADE, { shiftKey: true });
    fireEvent.click(tool('Fill down'));
    expect(sheet.rows.map((row) => [sheet.value(row, NAME), sheet.value(row, GRADE)])).toEqual([
      ['Devon Cliffs', 'A'],
      ['Devon Cliffs', 'A'],
      ['Devon Cliffs', 'A'],
    ]);
    expect(selected()).toHaveLength(6);
    expect(document.activeElement).toBe(grid());
    sheet.undo();
    expect(sheet.counts.changed).toBe(0);
  });

  it('is done by Control with D', () => {
    const sheet = shown();
    select(DC, NAME);
    select(GS, NAME, { shiftKey: true });
    press('d', { ctrlKey: true });
    expect(names(sheet)).toEqual(['Devon Cliffs', 'Devon Cliffs', null]);
  });

  it('does not write to a key of a row in force or to a deleted row', () => {
    const sheet = shown();
    sheet.deleteRows([GS]);
    select(DC, SEASON);
    select(PR, NAME, { shiftKey: true });
    fireEvent.click(tool('Fill down'));
    expect(sheet.rows.map((row) => sheet.cells(row).slice(0, 3))).toEqual([
      ['DC', '2026', 'Devon Cliffs'],
      ['GS', '2026', 'Golden Sands'],
      ['PR', '2026', 'Devon Cliffs'],
    ]);
  });

  it('is refused across a hidden column, and the sheet counts the cells it would have filled', () => {
    const sheet = shown();
    hide(DC, GRADE);
    select(DC, NAME);
    select(PR, PRICE - 1, { shiftKey: true });
    fireEvent.click(tool('Fill down'));
    expect(sheet.counts.changed).toBe(0);
    expect(refused()).toBe('0 of 4 cells filled · 1 hidden column');
    press('d', { ctrlKey: true });
    expect(sheet.counts.changed).toBe(0);
  });

  it('fills a whole column from its first row', () => {
    const sheet = shown();
    fireEvent.mouseDown(heading('Price'));
    fireEvent.click(tool('Fill down'));
    expect(sheet.rows.map((row) => sheet.value(row, PRICE))).toEqual(['10.50', '10.50', '10.50']);
  });
});

describe('The fill handle', () => {
  it('sits at the corner of the selected cells, and not on whole rows or a cell being edited', () => {
    shown();
    select(DC, NAME);
    select(GS, GRADE, { shiftKey: true });
    expect(handle().parentElement).toBe(cell(GS, GRADE));
    expect(handle().getAttribute('aria-label')).toBe('Fill');
    fireEvent.mouseDown(number(DC));
    expect(handle()).toBeNull();
    select(DC, NAME);
    press('F2');
    expect(handle()).toBeNull();
  });

  it('fills the cells it is dragged down over, selects them all, and is undone in one step', () => {
    const sheet = shown();
    select(DC, NAME);
    drag(PR, NAME);
    expect(names(sheet)).toEqual(['Devon Cliffs', 'Devon Cliffs', 'Devon Cliffs']);
    expect(selected()).toEqual([`0:${NAME}`, `1:${NAME}`, `2:${NAME}`]);
    expect(active()).toBe(`0:${NAME}`);
    sheet.undo();
    expect(sheet.counts.changed).toBe(0);
  });

  it('marks the cells it will fill while it is dragged', () => {
    shown();
    select(DC, NAME);
    fireEvent.mouseDown(handle());
    fireEvent.mouseOver(cell(PR, NAME));
    expect([cell(DC, NAME), cell(GS, NAME), cell(PR, NAME)].map((found) => found.classList.contains('filling'))).toEqual([false, true, true]);
    fireEvent.mouseUp(document.body);
    expect(grid().querySelector('td.filling')).toBeNull();
  });

  it('fills upwards', () => {
    const sheet = shown();
    select(PR, PRICE);
    sheet.edit([{ row: PR, column: PRICE, value: '7.00' }]);
    drag(DC, PRICE);
    expect(sheet.rows.map((row) => sheet.value(row, PRICE))).toEqual(['7.00', '7.00', '7.00']);
  });

  it('fills sideways, to the right and to the left', () => {
    const sheet = shown();
    select(DC, PRICE);
    drag(DC, OPEN);
    expect(sheet.value(DC, OPEN)).toBe('10.50');
    select(DC, PRICE);
    drag(DC, NAME);
    expect(sheet.cells(DC).slice(NAME, PRICE + 1)).toEqual(['10.50', '10.50', '10.50']);
    expect(invalid(DC, GRADE)).toBe(true);
  });

  it('is refused when it is dragged across a hidden column, and leaves her selection as it was', () => {
    const sheet = shown();
    hide(DC, GRADE);
    select(DC, NAME);
    drag(DC, PRICE - 1);
    expect(sheet.counts.changed).toBe(0);
    expect(selected()).toEqual([`0:${NAME}`]);
    expect(refused()).toBe('0 of 1 cell filled · 1 hidden column');
  });

  it('does not write to a key of a row in force', () => {
    const sheet = shown();
    select(DC, NAME);
    drag(DC, CODE);
    expect(sheet.cells(DC).slice(0, 3)).toEqual(['DC', '2026', 'Devon Cliffs']);
  });

  it('fills nothing when it is let go inside the selection', () => {
    const sheet = shown();
    select(DC, NAME);
    drag(DC, NAME);
    expect(sheet.canUndo).toBe(false);
  });
});
