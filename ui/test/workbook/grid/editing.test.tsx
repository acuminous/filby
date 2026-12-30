import { fireEvent, render, screen, waitFor, within } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';

import { SheetView } from '../../../src/workbook/grid';
import { RowLines } from '../../../src/workbook/grid/rows';
import { Sheet } from '../../../src/workbook/sheet';
import { CODE, DETAILS, ENUMS, FIELDS, GRADE, NAME, PRICE, RECORDS, TAGS, added } from '../fixtures';

const PARK = { name: 'Park', version: 1, fields: FIELDS };

function parkSheet() {
  const sheet = new Sheet({ entity: PARK, enums: ENUMS });
  sheet.append(RECORDS);
  sheet.finish();
  return sheet;
}

function shown(sheet = parkSheet()) {
  render(<SheetView sheet={sheet} />);
  return sheet;
}

const grid = () => screen.getByRole('grid');
const cell = (row: number, column: number) => grid().querySelector(`td[data-r="${row}"][data-c="${column}"]`) as HTMLElement;
const active = () => {
  const found = grid().querySelector('td.active') as HTMLElement;
  return `${found.dataset.r}:${found.dataset.c}`;
};
const bar = () => screen.getByRole('status', { name: 'Selected cell' });
const editor = () => document.querySelector('.sheet-editor textarea') as HTMLTextAreaElement;
const editing = () => editor().parentElement?.classList.contains('on') ?? false;
const options = () => screen.queryAllByRole('option').map((option) => option.textContent);
const picked = () => screen.queryAllByRole('option', { selected: true }).map((option) => option.textContent);
const clearButton = () => screen.getByRole('button', { name: 'Clear' }) as HTMLButtonElement;
const press = (key: string, held: KeyboardEventInit = {}) => fireEvent.keyDown(grid(), { key, ...held });
const pressIn = (key: string, held: KeyboardEventInit = {}) => fireEvent.keyDown(editor(), { key, ...held });
const select = (row: number, column: number) => fireEvent.mouseDown(cell(row, column));
const enter = (text: string) => fireEvent.input(editor(), { target: { value: text } });

function type(text: string) {
  press(text.charAt(0));
  enter(text);
}

describe('typing on a cell', () => {
  it('replaces its value, and Return finishes the edit and moves down a row', () => {
    const sheet = shown();
    select(0, NAME);
    press('S');
    expect(editing()).toBe(true);
    expect(document.activeElement).toBe(editor());
    expect(editor().value).toBe('');
    enter('Sandy Bay');
    pressIn('Enter');
    expect(sheet.value(0, NAME)).toBe('Sandy Bay');
    expect(cell(0, NAME).textContent).toBe('Sandy Bay');
    expect(cell(0, NAME).classList.contains('typed')).toBe(true);
    expect(editing()).toBe(false);
    expect(active()).toBe(`1:${NAME}`);
    expect(document.activeElement).toBe(grid());
  });

  it('is one undo step for one edit', () => {
    const sheet = shown();
    select(0, NAME);
    type('Sandy Bay');
    pressIn('Enter');
    sheet.undo();
    expect(sheet.value(0, NAME)).toBe('Devon Cliffs');
    expect(sheet.canUndo).toBe(false);
  });

  it('moves up for Shift with Return, right for Tab and left for Shift with Tab', () => {
    shown();
    select(1, NAME);
    type('a');
    pressIn('Enter', { shiftKey: true });
    expect(active()).toBe(`0:${NAME}`);
    type('b');
    pressIn('Tab');
    expect(active()).toBe(`0:${GRADE}`);
    type('C');
    pressIn('Tab', { shiftKey: true });
    expect(active()).toBe(`0:${NAME}`);
  });

  it('finishes the edit and moves for an arrow key', () => {
    const sheet = shown();
    select(0, NAME);
    type('Sandy Bay');
    pressIn('ArrowRight');
    expect(sheet.value(0, NAME)).toBe('Sandy Bay');
    expect(active()).toBe(`0:${GRADE}`);
  });

  it('is cancelled by Escape, which leaves the value and the selection as they were', () => {
    const sheet = shown();
    select(0, NAME);
    type('Sandy Bay');
    pressIn('Escape');
    expect(editing()).toBe(false);
    expect(sheet.value(0, NAME)).toBe('Devon Cliffs');
    expect(sheet.canUndo).toBe(false);
    expect(active()).toBe(`0:${NAME}`);
    expect(document.activeElement).toBe(grid());
  });

  it('puts a line break in the cell for Alt with Return, and the row grows when the edit is finished', () => {
    const sheet = shown();
    select(0, NAME);
    type('Sandy');
    editor().setSelectionRange(5, 5);
    pressIn('Enter', { altKey: true });
    expect(editor().value).toBe('Sandy\n');
    expect(editing()).toBe(true);
    enter('Sandy\nBay');
    pressIn('Enter');
    expect(sheet.value(0, NAME)).toBe('Sandy\nBay');
    expect(cell(0, NAME).closest('tr')?.style.height).toBe('48px');
  });

  it('sets NULL when the edit is finished with nothing in it', () => {
    const sheet = shown();
    select(0, NAME);
    press('F2');
    enter('');
    pressIn('Enter');
    expect(sheet.value(0, NAME)).toBeNull();
    expect(cell(0, NAME).textContent).toBe('');
  });

  it('puts the cell back to grey when the typed value equals the value in force', () => {
    const sheet = shown();
    select(0, PRICE);
    type('12');
    pressIn('Enter');
    expect(cell(0, PRICE).classList.contains('typed')).toBe(true);
    select(0, PRICE);
    type('10.5');
    pressIn('Enter');
    expect(cell(0, PRICE).classList.contains('grey')).toBe(true);
    expect(cell(0, PRICE).textContent).toBe('10.50');
    expect(sheet.counts.changed).toBe(0);
  });

  it('takes a list separated by commas for an array', () => {
    const sheet = shown();
    select(1, TAGS);
    type('lake,  forest');
    pressIn('Enter');
    expect(sheet.value(1, TAGS)).toBe('lake, forest');
  });

  it('is finished by a click on another cell, which is then selected', () => {
    const sheet = shown();
    select(0, NAME);
    type('Sandy Bay');
    select(1, GRADE);
    expect(sheet.value(0, NAME)).toBe('Sandy Bay');
    expect(editing()).toBe(false);
    expect(active()).toBe(`1:${GRADE}`);
  });

  it('is finished when the focus leaves the sheet', () => {
    const sheet = shown();
    select(0, NAME);
    type('Sandy Bay');
    fireEvent.blur(editor());
    expect(sheet.value(0, NAME)).toBe('Sandy Bay');
    expect(editing()).toBe(false);
  });
});

describe('editing the value that is there', () => {
  it('starts with F2, and the arrow keys then move within the text', () => {
    const sheet = shown();
    select(0, NAME);
    press('F2');
    expect(editing()).toBe(true);
    expect(editor().value).toBe('Devon Cliffs');
    expect(pressIn('ArrowLeft')).toBe(true);
    expect(editing()).toBe(true);
    enter('Devon Cliffs Resort');
    pressIn('Enter');
    expect(sheet.value(0, NAME)).toBe('Devon Cliffs Resort');
  });

  it('starts with a double click', () => {
    shown();
    select(1, NAME);
    fireEvent.dblClick(cell(1, NAME));
    expect(editing()).toBe(true);
    expect(editor().value).toBe('Golden Sands');
  });

  it('lets the arrow keys finish the edit again once F2 is pressed a second time', () => {
    shown();
    select(0, NAME);
    press('F2');
    pressIn('F2');
    pressIn('ArrowDown');
    expect(editing()).toBe(false);
    expect(active()).toBe(`1:${NAME}`);
  });

  it('lets the arrow keys move within the text after F2 during a typed edit, or a click in it', () => {
    shown();
    select(0, NAME);
    type('Sandy');
    pressIn('F2');
    pressIn('ArrowLeft');
    expect(editing()).toBe(true);
    pressIn('Escape');
    type('Sandy');
    fireEvent.mouseDown(editor());
    pressIn('ArrowLeft');
    expect(editing()).toBe(true);
  });
});

describe('the bar above the sheet during an edit', () => {
  it('mirrors what is typed, and shows the value again when the edit is cancelled', () => {
    shown();
    select(0, NAME);
    type('Sandy');
    expect(bar().textContent).toBe('Sandy');
    enter('Sandy Bay');
    expect(bar().textContent).toBe('Sandy Bay');
    pressIn('Escape');
    expect(bar().textContent).toBe('Devon Cliffs');
  });

  it('shows the value in force beside a changed one, and only then', async () => {
    const sheet = shown();
    select(0, NAME);
    expect(screen.queryByRole('status', { name: 'Value in force' })).toBeNull();
    type('Sandy Bay');
    pressIn('Enter', { shiftKey: true });
    expect(bar().textContent).toBe('Sandy Bay');
    expect(screen.getByRole('status', { name: 'Value in force' }).textContent).toBe('Devon Cliffs');
    sheet.undo();
    await waitFor(() => expect(screen.queryByRole('status', { name: 'Value in force' })).toBeNull());
  });

  it('shows no value in force for a row that was added', () => {
    const sheet = parkSheet();
    added(sheet, 0, { [NAME]: 'New park' });
    shown(sheet);
    select(1, NAME);
    expect(bar().textContent).toBe('New park');
    expect(screen.queryByRole('status', { name: 'Value in force' })).toBeNull();
  });
});

describe('a cell that is read only', () => {
  it('is a key of a row in force, on which typing, F2 and a double click do nothing', () => {
    const sheet = shown();
    select(0, CODE);
    expect(cell(0, CODE).getAttribute('aria-readonly')).toBe('true');
    expect(cell(0, NAME).getAttribute('aria-readonly')).toBeNull();
    press('X');
    press('F2');
    fireEvent.dblClick(cell(0, CODE));
    expect(editing()).toBe(false);
    expect(sheet.value(0, CODE)).toBe('DC');
    expect(document.activeElement).not.toBe(editor());
  });

  it('is every cell of a deleted row', () => {
    const sheet = parkSheet();
    sheet.deleteRows([1]);
    shown(sheet);
    select(1, NAME);
    press('X');
    press('F2');
    press('Delete');
    expect(editing()).toBe(false);
    expect(sheet.value(1, NAME)).toBe('Golden Sands');
    expect(cell(1, NAME).getAttribute('aria-readonly')).toBe('true');
  });

  it('is not the key of a row that was added', () => {
    const sheet = parkSheet();
    const row = added(sheet, 0);
    shown(sheet);
    select(1, CODE);
    type('NQ');
    pressIn('Enter');
    expect(sheet.value(row, CODE)).toBe('NQ');
  });
});

describe('clearing', () => {
  it('sets the selected cells to NULL for Delete, and for Backspace', () => {
    const sheet = shown();
    select(0, NAME);
    fireEvent.mouseDown(cell(1, GRADE), { shiftKey: true });
    press('Delete');
    expect([sheet.value(0, NAME), sheet.value(0, GRADE), sheet.value(1, NAME), sheet.value(1, GRADE)]).toEqual([null, null, null, null]);
    expect(sheet.value(0, PRICE)).toBe('10.50');
    select(0, PRICE);
    press('Backspace');
    expect(sheet.value(0, PRICE)).toBeNull();
  });

  it('is one undo step however many cells it clears', () => {
    const sheet = shown();
    select(0, NAME);
    fireEvent.mouseDown(cell(1, GRADE), { shiftKey: true });
    press('Delete');
    sheet.undo();
    expect([sheet.value(0, NAME), sheet.value(1, GRADE)]).toEqual(['Devon Cliffs', 'B']);
    expect(sheet.canUndo).toBe(false);
  });

  it('leaves the keys of rows in force when a whole row is cleared', () => {
    const sheet = shown();
    fireEvent.mouseDown(grid().querySelector('tbody th[data-r="0"]') as HTMLElement);
    press('Delete');
    expect(sheet.cells(0)).toEqual(['DC', '2026', null, null, null, null, null, null]);
  });

  it('clears every row of a selected column', () => {
    const sheet = shown();
    fireEvent.mouseDown(within(grid()).getByRole('columnheader', { name: 'Name' }));
    press('Delete');
    expect([sheet.value(0, NAME), sheet.value(1, NAME), sheet.value(2, NAME)]).toEqual([null, null, null]);
  });

  it('is done by the Clear button of the toolbar, which leaves the focus where it was', () => {
    const sheet = shown();
    select(0, NAME);
    grid().focus();
    expect(fireEvent.mouseDown(clearButton())).toBe(false);
    fireEvent.click(clearButton());
    expect(sheet.value(0, NAME)).toBeNull();
    expect(document.activeElement).toBe(grid());
  });

  it('greys the Clear button on a read-only cell and during an edit', () => {
    shown();
    select(0, CODE);
    expect(clearButton().disabled).toBe(true);
    select(0, NAME);
    expect(clearButton().disabled).toBe(false);
    fireEvent.mouseDown(cell(1, NAME), { shiftKey: true });
    fireEvent.mouseDown(cell(0, CODE), { shiftKey: true });
    expect(clearButton().disabled).toBe(false);
    select(0, NAME);
    press('F2');
    expect(clearButton().disabled).toBe(true);
  });
});

describe('the toolbar', () => {
  it('sits above the bar and the sheet, and names each button for a test and in a tooltip', () => {
    shown();
    const toolbar = screen.getByRole('toolbar', { name: 'Edit' });
    expect(toolbar.compareDocumentPosition(bar()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(toolbar).getAllByRole('button').map((button) => button.getAttribute('aria-label'))).toEqual(['Undo', 'Redo', 'Add row', 'Copy row', 'Delete row', 'Clear', 'Revert', 'Fill down', 'Find']);
    expect(clearButton().title).toBe('Clear (Delete)');
    expect(clearButton().querySelector('svg')).not.toBeNull();
    expect(clearButton().textContent).toBe('Clear');
  });
});

describe('a cell of an enum field', () => {
  it('offers the values of the enum when the edit begins', () => {
    shown();
    select(0, GRADE);
    press('F2');
    expect(screen.getByRole('listbox', { name: 'Grade' })).toBeTruthy();
    expect(options()).toEqual(['A', 'B', 'C']);
    expect(picked()).toEqual(['A']);
  });

  it('offers no list for a field that is not an enum', () => {
    shown();
    select(0, NAME);
    press('F2');
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('takes the value picked in the list for Return, in the spelling the enum declares', () => {
    const sheet = shown();
    select(0, GRADE);
    type('c');
    expect(picked()).toEqual(['C']);
    pressIn('Enter');
    expect(sheet.value(0, GRADE)).toBe('C');
    expect(active()).toBe(`1:${GRADE}`);
  });

  it('moves through the list with the up and down arrows', () => {
    const sheet = shown();
    select(0, GRADE);
    press('F2');
    pressIn('ArrowDown');
    expect(picked()).toEqual(['B']);
    pressIn('ArrowDown');
    pressIn('ArrowDown');
    expect(picked()).toEqual(['C']);
    pressIn('ArrowUp');
    expect(picked()).toEqual(['B']);
    pressIn('Enter');
    expect(sheet.value(0, GRADE)).toBe('B');
  });

  it('takes a clicked value and moves down a row', () => {
    const sheet = shown();
    select(1, GRADE);
    press('F2');
    const option = screen.getByRole('option', { name: 'C' });
    expect(fireEvent.mouseDown(option)).toBe(false);
    fireEvent.click(option);
    expect(sheet.value(1, GRADE)).toBe('C');
    expect(editing()).toBe(false);
    expect(active()).toBe(`2:${GRADE}`);
  });

  it('refuses a value that is not in the list, keeps the edit open and offers every value', () => {
    const sheet = shown();
    select(0, GRADE);
    type('D');
    expect(options()).toEqual(['A', 'B', 'C']);
    expect(picked()).toEqual([]);
    pressIn('Enter');
    expect(editing()).toBe(true);
    expect(editor().getAttribute('aria-invalid')).toBe('true');
    expect(sheet.value(0, GRADE)).toBe('A');
    expect(sheet.failureCount).toBe(0);
    enter('B');
    expect(editor().getAttribute('aria-invalid')).toBeNull();
    pressIn('Enter');
    expect(sheet.value(0, GRADE)).toBe('B');
  });

  it('drops a refused value when the focus leaves the sheet', () => {
    const sheet = shown();
    select(0, GRADE);
    type('D');
    fireEvent.blur(editor());
    expect(editing()).toBe(false);
    expect(sheet.value(0, GRADE)).toBe('A');
  });

  it('keeps a refused value open when another cell is clicked', () => {
    shown();
    select(0, GRADE);
    type('D');
    select(1, NAME);
    expect(editing()).toBe(true);
    expect(active()).toBe(`0:${GRADE}`);
  });

  it('sets NULL when the edit is finished with nothing in it', () => {
    const sheet = shown();
    select(0, GRADE);
    press('F2');
    enter('');
    expect(picked()).toEqual([]);
    pressIn('Enter');
    expect(sheet.value(0, GRADE)).toBeNull();
  });
});

describe('a JSON cell', () => {
  const box = () => screen.getByRole('dialog', { name: /Details/ });
  const text = () => within(box()).getByRole('textbox', { name: 'Details' }) as HTMLTextAreaElement;
  const parserSays = (value: string) => {
    try {
      JSON.parse(value);
      return undefined;
    } catch (err) {
      return (err as Error).message;
    }
  };

  it('is edited in a larger box that shows the value formatted, opened by F2 or a double click', () => {
    shown();
    select(0, DETAILS);
    press('F2');
    expect(text().value).toBe('{\n  "pool": true,\n  "pitches": 3\n}');
    expect(text().readOnly).toBe(false);
    expect(editing()).toBe(false);
    fireEvent.click(within(box()).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.dblClick(cell(0, DETAILS));
    expect(text().value).toBe('{\n  "pool": true,\n  "pitches": 3\n}');
  });

  it('opens the box with the character that was typed on the cell', () => {
    shown();
    select(1, DETAILS);
    expect(press('{')).toBe(false);
    expect(text().value).toBe('{');
  });

  it('stores the edited value on one line', () => {
    const sheet = shown();
    select(0, DETAILS);
    press('F2');
    fireEvent.input(text(), { target: { value: '{\n  "pool": false,\n  "price": 1.50\n}' } });
    fireEvent.click(within(box()).getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(sheet.value(0, DETAILS)).toBe('{"pool":false,"price":1.5}');
    expect(cell(0, DETAILS).textContent).toBe('{"pool":false,"price":1.5}');
    expect(active()).toBe(`0:${DETAILS}`);
  });

  it('stores the value for Cmd or Ctrl with Return', () => {
    const sheet = shown();
    select(1, DETAILS);
    press('F2');
    fireEvent.input(text(), { target: { value: '[1, 2]' } });
    fireEvent.keyDown(text(), { key: 'Enter', ctrlKey: true });
    expect(sheet.value(1, DETAILS)).toBe('[1,2]');
  });

  it('refuses text that is not JSON with the message of the parser, and keeps the box open', () => {
    const sheet = shown();
    select(0, DETAILS);
    press('F2');
    fireEvent.input(text(), { target: { value: '{"pool": tru}' } });
    fireEvent.click(within(box()).getByRole('button', { name: 'Done' }));
    expect(within(box()).getByRole('alert').textContent).toBe(parserSays('{"pool": tru}'));
    expect(text().getAttribute('aria-invalid')).toBe('true');
    expect(sheet.value(0, DETAILS)).toBe('{"pool":true,"pitches":3}');
    fireEvent.input(text(), { target: { value: '{"pool": true}' } });
    expect(within(box()).queryByRole('alert')).toBeNull();
  });

  it('sets NULL when the box is emptied', () => {
    const sheet = shown();
    select(0, DETAILS);
    press('F2');
    fireEvent.input(text(), { target: { value: '  ' } });
    fireEvent.click(within(box()).getByRole('button', { name: 'Done' }));
    expect(sheet.value(0, DETAILS)).toBeNull();
  });

  it('keeps the value when the box is cancelled', () => {
    const sheet = shown();
    select(0, DETAILS);
    press('F2');
    fireEvent.input(text(), { target: { value: '[]' } });
    fireEvent.click(within(box()).getByRole('button', { name: 'Cancel' }));
    expect(sheet.value(0, DETAILS)).toBe('{"pool":true,"pitches":3}');
    expect(sheet.canUndo).toBe(false);
  });
});

describe('the work an edit costs', () => {
  it('does not lay the rows out again when the edited row keeps its height', () => {
    shown();
    const laidOut = vi.spyOn(RowLines.prototype, 'tops');
    try {
      select(0, NAME);
      type('Sandy Bay');
      pressIn('Enter');
      select(1, NAME);
      press('Delete');
      expect(laidOut).not.toHaveBeenCalled();
      select(0, NAME);
      type('Sandy\nBay');
      pressIn('Enter');
      expect(laidOut).toHaveBeenCalledTimes(1);
    } finally {
      laidOut.mockRestore();
    }
  });
});
