import { fireEvent, render, screen, within } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';

import { SheetView } from '../../../src/workbook/grid';
import { Sheet } from '../../../src/workbook/sheet';
import { CODE, ENUMS, FIELDS, NAME, PRICE, RECORDS, SEASON } from '../fixtures';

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
const line = (row: number) => cell(row, 0).parentElement as HTMLElement;
const number = (row: number) => grid().querySelector(`tbody th[data-r="${row}"]`) as HTMLElement;
const marks = (row: number) => within(number(row)).queryAllByRole('img').map((mark) => mark.getAttribute('aria-label'));
const active = () => {
  const found = grid().querySelector('td.active') as HTMLElement;
  return `${found.dataset.r}:${found.dataset.c}`;
};
const selected = () => [...grid().querySelectorAll<HTMLElement>('td[aria-selected="true"]')].map((found) => `${found.dataset.r}:${found.dataset.c}`);
const editor = () => document.querySelector('.sheet-editor textarea') as HTMLTextAreaElement;
const tool = (name: string) => within(screen.getByRole('toolbar', { name: 'Edit' })).getByRole('button', { name }) as HTMLButtonElement;
const use = (name: string) => fireEvent.click(tool(name));
const press = (key: string, held: KeyboardEventInit = {}) => fireEvent.keyDown(grid(), { key, ...held });
const pressIn = (key: string, held: KeyboardEventInit = {}) => fireEvent.keyDown(editor(), { key, ...held });
const select = (row: number, column: number, held: MouseEventInit = {}) => fireEvent.mouseDown(cell(row, column), held);
const selectRow = (row: number, held: MouseEventInit = {}) => fireEvent.mouseDown(number(row), held);
const selectAll = () => press('a', { ctrlKey: true });
const invalid = (row: number, column: number) => cell(row, column).getAttribute('aria-invalid') === 'true';
const changedOnly = () => fireEvent.click(screen.getByRole('switch', { name: 'Changed rows only' }));

function type(text: string) {
  press(text.charAt(0));
  fireEvent.input(editor(), { target: { value: text } });
}

function change(row: number, column: number, text: string) {
  select(row, column);
  type(text);
  pressIn('Enter');
}

describe('Add row', () => {
  it('adds a blank row beneath the selected one, marks it as added and lands on its first key', () => {
    const sheet = shown();
    select(DC, NAME);
    use('Add row');
    expect(sheet.rows).toHaveLength(4);
    expect(sheet.rows[0]).toBe(DC);
    expect(sheet.status(sheet.rows[1] as number)).toBe('added');
    expect(line(1).dataset.status).toBe('added');
    expect(marks(1)).toEqual(['Added']);
    expect(marks(0)).toEqual([]);
    expect(active()).toBe(`1:${CODE}`);
    expect(document.activeElement).toBe(grid());
  });

  it('lets the key of the new row be typed', () => {
    const sheet = shown();
    select(DC, NAME);
    use('Add row');
    type('NQ');
    pressIn('Enter');
    expect(sheet.value(sheet.rows[1] as number, CODE)).toBe('NQ');
    expect(cell(1, CODE).textContent).toBe('NQ');
  });

  it('adds one row beneath the last of several selected rows', () => {
    const sheet = shown();
    select(DC, NAME);
    select(GS, PRICE, { shiftKey: true });
    use('Add row');
    expect(sheet.rows.map((row) => sheet.status(row))).toEqual(['inForce', 'inForce', 'added', 'inForce']);
    expect(active()).toBe(`2:${CODE}`);
  });

  it('adds a row at the end when the whole sheet is selected', () => {
    const sheet = shown();
    selectAll();
    use('Add row');
    expect(sheet.status(sheet.rows[3] as number)).toBe('added');
    expect(active()).toBe(`3:${CODE}`);
  });

  it('adds the first row of a sheet that has none', () => {
    const sheet = shown([]);
    expect(tool('Copy row').disabled).toBe(true);
    expect(tool('Delete row').disabled).toBe(true);
    use('Add row');
    expect(sheet.rows).toHaveLength(1);
    expect(active()).toBe(`0:${CODE}`);
  });
});

describe('Copy row', () => {
  it('adds a copy beneath the selected row, lands on its last key and marks both keys as duplicates', () => {
    const sheet = shown();
    select(DC, NAME);
    use('Copy row');
    const copy = sheet.rows[1] as number;
    expect(sheet.cells(copy).slice(0, 3)).toEqual(['DC', '2026', 'Devon Cliffs']);
    expect(active()).toBe(`1:${SEASON}`);
    expect([invalid(0, CODE), invalid(0, SEASON), invalid(1, CODE), invalid(1, SEASON)]).toEqual([true, true, true, true]);
    expect(invalid(0, NAME)).toBe(false);
    expect(invalid(2, CODE)).toBe(false);
  });

  it('clears the mark from both rows once either key is changed', () => {
    shown();
    select(DC, NAME);
    use('Copy row');
    type('2027');
    pressIn('Enter');
    expect([invalid(0, CODE), invalid(0, SEASON), invalid(1, CODE), invalid(1, SEASON)]).toEqual([false, false, false, false]);
  });

  it('copies several selected rows as a block beneath the last, and selects the last key of each copy', () => {
    const sheet = shown();
    select(DC, NAME);
    select(GS, NAME, { shiftKey: true });
    use('Copy row');
    expect(sheet.rows.map((row) => sheet.value(row, CODE))).toEqual(['DC', 'GS', 'DC', 'GS', 'PR']);
    expect(selected()).toEqual([`2:${SEASON}`, `3:${SEASON}`]);
    expect(active()).toBe(`2:${SEASON}`);
  });

  it('is greyed when whole columns or the whole sheet are selected', () => {
    shown();
    selectAll();
    expect(tool('Copy row').disabled).toBe(true);
    select(DC, NAME);
    expect(tool('Copy row').disabled).toBe(false);
  });
});

describe('Delete row', () => {
  it('marks a row in force as deleted, where it stays and cannot be edited', () => {
    const sheet = shown();
    select(GS, NAME);
    use('Delete row');
    expect(sheet.status(GS)).toBe('deleted');
    expect(line(1).dataset.status).toBe('deleted');
    expect(marks(1)).toEqual(['Deleted']);
    expect(cell(1, NAME).getAttribute('aria-readonly')).toBe('true');
    expect(active()).toBe(`1:${NAME}`);
    press('x');
    expect(editor().parentElement?.classList.contains('on')).toBe(false);
  });

  it('is greyed on a row that is already deleted, and lit when any selected row is not', () => {
    shown();
    select(GS, NAME);
    expect(tool('Delete row').textContent).toBe('Delete row');
    use('Delete row');
    expect(tool('Delete row').disabled).toBe(true);
    expect(tool('Delete row').textContent).toBe('Delete row');
    select(PR, NAME, { shiftKey: true });
    expect(tool('Delete row').disabled).toBe(false);
  });

  it('removes a row she added, and the selection takes the row that follows', () => {
    const sheet = shown();
    select(DC, NAME);
    use('Add row');
    select(1, NAME);
    use('Delete row');
    expect(sheet.rows).toEqual([DC, GS, PR]);
    expect(active()).toBe(`1:${NAME}`);
    expect(cell(1, CODE).textContent).toBe('GS');
  });

  it('deletes every selected row as one step', () => {
    const sheet = shown();
    selectRow(DC);
    selectRow(PR, { shiftKey: true });
    use('Delete row');
    expect(sheet.counts.deleted).toBe(3);
    sheet.undo();
    expect(sheet.counts.deleted).toBe(0);
  });
});

describe('Revert', () => {
  it('is lit only when the selection holds something to revert', () => {
    shown();
    change(DC, NAME, 'Devon');
    select(DC, PRICE);
    expect(tool('Revert').disabled).toBe(true);
    select(DC, NAME);
    expect(tool('Revert').disabled).toBe(false);
    selectRow(GS);
    expect(tool('Revert').disabled).toBe(true);
    selectRow(DC);
    expect(tool('Revert').disabled).toBe(false);
  });

  it('puts an edited cell back to the value in force', () => {
    const sheet = shown();
    change(DC, NAME, 'Devon');
    expect(marks(0)).toEqual(['Changed']);
    select(DC, NAME);
    use('Revert');
    expect(sheet.value(DC, NAME)).toBe('Devon Cliffs');
    expect(cell(0, NAME).classList.contains('grey')).toBe(true);
    expect(marks(0)).toEqual([]);
    expect(tool('Revert').disabled).toBe(true);
  });

  it('brings a deleted row back from any of its cells', () => {
    const sheet = shown();
    select(GS, NAME);
    use('Delete row');
    use('Revert');
    expect(sheet.status(GS)).toBe('inForce');
    expect(marks(1)).toEqual([]);
  });

  it('removes an added row only when the whole row is selected', () => {
    const sheet = shown();
    select(DC, NAME);
    use('Add row');
    expect(tool('Revert').disabled).toBe(true);
    selectRow(1);
    use('Revert');
    expect(sheet.rows).toEqual([DC, GS, PR]);
    expect(active()).toBe('1:0');
  });

  it('resets the sheet when everything is selected, as one undo step', () => {
    const sheet = shown();
    change(DC, NAME, 'Devon');
    select(GS, NAME);
    use('Delete row');
    select(PR, NAME);
    use('Add row');
    selectAll();
    use('Revert');
    expect(sheet.counts).toEqual({ added: 0, changed: 0, deleted: 0 });
    expect(sheet.rows).toEqual([DC, GS, PR]);
    use('Undo');
    expect(sheet.counts).toEqual({ added: 1, changed: 1, deleted: 1 });
  });
});

describe('Undo and redo', () => {
  it('are lit only when there is a step to take', () => {
    shown();
    expect([tool('Undo').disabled, tool('Redo').disabled]).toEqual([true, true]);
    change(DC, NAME, 'Devon');
    expect([tool('Undo').disabled, tool('Redo').disabled]).toEqual([false, true]);
    use('Undo');
    expect([tool('Undo').disabled, tool('Redo').disabled]).toEqual([true, false]);
  });

  it('take back and put back a cell with the keyboard, and land on it', () => {
    const sheet = shown();
    change(DC, NAME, 'Devon');
    select(PR, PRICE);
    press('z', { ctrlKey: true });
    expect(sheet.value(DC, NAME)).toBe('Devon Cliffs');
    expect(active()).toBe(`0:${NAME}`);
    select(PR, PRICE);
    press('y', { ctrlKey: true });
    expect(sheet.value(DC, NAME)).toBe('Devon');
    expect(active()).toBe(`0:${NAME}`);
    press('z', { ctrlKey: true });
    press('Z', { ctrlKey: true, shiftKey: true });
    expect(sheet.value(DC, NAME)).toBe('Devon');
  });

  it('keep the key from the browser even when there is no step to take', () => {
    shown();
    expect(press('z', { ctrlKey: true })).toBe(false);
    expect(press('y', { ctrlKey: true })).toBe(false);
  });

  it('take back each row action in one step and select the rows it touched', () => {
    const sheet = shown();
    select(DC, NAME);
    use('Copy row');
    select(PR + 1, NAME);
    use('Delete row');
    select(DC, NAME);
    use('Undo');
    expect(sheet.status(PR)).toBe('inForce');
    expect(selected().every((at) => at.startsWith('3:'))).toBe(true);
    use('Undo');
    expect(sheet.rows).toEqual([DC, GS, PR]);
    expect(invalid(0, CODE)).toBe(false);
    use('Redo');
    expect(sheet.rows).toHaveLength(4);
    expect(invalid(0, CODE)).toBe(true);
    expect(selected().every((at) => at.startsWith('1:'))).toBe(true);
    use('Redo');
    expect(sheet.status(PR)).toBe('deleted');
  });

  it('leave the sheet alone while a cell is being edited', () => {
    const sheet = shown();
    change(DC, NAME, 'Devon');
    select(GS, NAME);
    type('Golden');
    expect(pressIn('z', { ctrlKey: true })).toBe(true);
    expect(sheet.value(DC, NAME)).toBe('Devon');
    expect(editor().parentElement?.classList.contains('on')).toBe(true);
    for (const name of ['Undo', 'Redo', 'Add row', 'Copy row', 'Delete row', 'Revert']) expect(tool(name).disabled, name).toBe(true);
  });
});

describe('the undo of the browser', () => {
  const undone = (target: Element) => {
    const event = new InputEvent('beforeinput', { inputType: 'historyUndo', bubbles: true, cancelable: true });
    target.dispatchEvent(event);
    return event.defaultPrevented;
  };

  it('works in the text of an open edit, and cannot reach a field outside it', () => {
    shown();
    const outside = document.body.appendChild(document.createElement('input'));
    expect(undone(outside)).toBe(false);
    select(GS, NAME);
    type('Golden');
    expect(undone(editor())).toBe(false);
    expect(undone(outside)).toBe(true);
    pressIn('Escape');
    expect(undone(outside)).toBe(false);
    outside.remove();
  });
});

describe('with Changed rows only on', () => {
  it('shows an added row beneath the selected one', () => {
    const sheet = shown();
    change(DC, NAME, 'Devon');
    change(PR, NAME, 'Presthaven');
    changedOnly();
    select(0, NAME);
    use('Add row');
    expect(sheet.changedRows().map((row) => sheet.status(row))).toEqual(['changed', 'added', 'changed']);
    expect(sheet.rows.map((row) => sheet.status(row))).toEqual(['changed', 'added', 'inForce', 'changed']);
    expect(active()).toBe(`1:${CODE}`);
  });

  it('drops a reverted row from the list, and the selection takes the row that follows', () => {
    const sheet = shown();
    change(DC, NAME, 'Devon');
    change(PR, NAME, 'Presthaven');
    changedOnly();
    selectRow(0);
    use('Revert');
    expect(sheet.changedRows()).toEqual([PR]);
    expect(cell(0, CODE).textContent).toBe('PR');
    expect(active()).toBe(`0:${CODE}`);
    use('Undo');
    expect(cell(0, CODE).textContent).toBe('DC');
    expect(active()).toBe(`0:${NAME}`);
  });

  it('adds the first row at the top when no row is shown', () => {
    const sheet = shown();
    changedOnly();
    use('Add row');
    expect(sheet.status(sheet.rows[0] as number)).toBe('added');
    expect(active()).toBe(`0:${CODE}`);
  });
});

describe('a duplicate key', () => {
  it('marks an added row and the row in force that has its key', () => {
    shown();
    select(PR, NAME);
    use('Add row');
    type('GS');
    pressIn('Tab');
    type('2026');
    pressIn('Enter');
    expect([invalid(1, CODE), invalid(3, CODE), invalid(0, CODE)]).toEqual([true, true, false]);
  });
});
