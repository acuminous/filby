import { fireEvent, render, screen, within } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';

import { SheetView } from '../../../src/workbook/grid';
import { Sheet } from '../../../src/workbook/sheet';
import { ENUMS, FIELDS, NAME, RECORDS } from '../fixtures';

const PARK = { name: 'Park', version: 1, fields: FIELDS };
const [DC, GS] = [0, 1];

function shown() {
  localStorage.clear();
  const sheet = new Sheet({ entity: PARK, enums: ENUMS });
  sheet.append(RECORDS);
  sheet.finish();
  render(<SheetView sheet={sheet} />);
  return sheet;
}

const grid = () => screen.getByRole('grid');
const cell = (row: number, column: number) => grid().querySelector(`td[data-r="${row}"][data-c="${column}"]`) as HTMLElement;
const editor = () => document.querySelector('.sheet-editor textarea') as HTMLTextAreaElement;
const tool = (name: string) => within(screen.getByRole('toolbar', { name: 'Edit' })).getByRole('button', { name }) as HTMLButtonElement;
const press = (key: string, held: KeyboardEventInit = {}) => fireEvent.keyDown(grid(), { key, ...held });
const select = (row: number, column: number) => fireEvent.mouseDown(cell(row, column));
const list = () => screen.queryByRole('dialog', { name: 'Keyboard shortcuts' });
const group = (name: string) => within(list() as HTMLElement).getByRole('table', { name });
const keysFor = (name: string, does: string) => [...(within(group(name)).getByRole('rowheader', { name: does }).parentElement as HTMLElement).querySelectorAll('kbd')].map((cap) => cap.textContent);
const opener = () => screen.getByRole('button', { name: 'Keyboard shortcuts' }) as HTMLButtonElement;

function change(row: number, column: number, text: string) {
  select(row, column);
  press(text.charAt(0));
  fireEvent.input(editor(), { target: { value: text } });
  fireEvent.keyDown(editor(), { key: 'Enter' });
}

describe('the keyboard shortcuts', () => {
  it('open from the bar below the sheet, with the key that opens them in the tooltip', () => {
    shown();
    expect(list()).toBeNull();
    expect(opener().title).toBe('Keyboard shortcuts (Ctrl+/)');
    fireEvent.click(opener());
    expect(list()).not.toBeNull();
  });

  it('open with Ctrl and a slash, and with the question mark that Shift makes of it', () => {
    shown();
    expect(press('/', { ctrlKey: true })).toBe(false);
    expect(list()).not.toBeNull();
    fireEvent.click(within(list() as HTMLElement).getByRole('button', { name: 'Close' }));
    expect(list()).toBeNull();
    press('?', { ctrlKey: true, shiftKey: true });
    expect(list()).not.toBeNull();
  });

  it('do not open for a slash alone, which types into the cell', () => {
    shown();
    select(DC, NAME);
    press('/');
    expect(list()).toBeNull();
    expect(document.activeElement).toBe(editor());
  });

  it('close with the Close button or Escape, and the sheet takes the keyboard again', () => {
    shown();
    select(GS, NAME);
    fireEvent.click(opener());
    fireEvent.click(within(list() as HTMLElement).getByRole('button', { name: 'Close' }));
    expect(list()).toBeNull();
    expect(document.activeElement).toBe(grid());
    expect(cell(GS, NAME).className).toContain('active');
    press('/', { ctrlKey: true });
    fireEvent(list() as HTMLElement, new Event('cancel', { cancelable: true }));
    expect(list()).toBeNull();
    expect(document.activeElement).toBe(grid());
  });

  it('open from the find bar and from a cell being typed in, which keeps what was typed', () => {
    const sheet = shown();
    press('f', { ctrlKey: true });
    fireEvent.keyDown(screen.getByRole('textbox', { name: 'Find' }), { key: '/', ctrlKey: true });
    expect(list()).not.toBeNull();
    fireEvent.click(within(list() as HTMLElement).getByRole('button', { name: 'Close' }));
    select(DC, NAME);
    press('D');
    fireEvent.input(editor(), { target: { value: 'Devon' } });
    fireEvent.keyDown(editor(), { key: '/', ctrlKey: true });
    expect(list()).not.toBeNull();
    expect(sheet.value(DC, NAME)).toBe('Devon');
  });

  it('are listed under headings, each with its keys in caps', () => {
    shown();
    fireEvent.click(opener());
    expect(within(list() as HTMLElement).getAllByRole('table').map((table) => table.querySelector('caption')?.textContent)).toEqual(['Moving', 'Selecting', 'Editing', 'Typing in a cell', 'Find and replace', 'JSON box', 'List box', 'Help']);
    expect(keysFor('Editing', 'Undo')).toEqual(['Ctrl', 'Z']);
    expect(keysFor('Editing', 'Revert')).toEqual(['Alt', 'Del', 'Alt', 'Backspace']);
    expect(keysFor('Moving', 'Edge of the data')).toEqual(['Ctrl', '↑', '↓', '←', '→']);
    expect(keysFor('Typing in a cell', 'New line')).toEqual(['Alt', 'Enter']);
    expect(keysFor('JSON box', 'Done')).toEqual(['Ctrl', 'Enter']);
  });
});

describe('the key for Revert', () => {
  it('puts back what is selected, as the tool does, and one undo brings the change back', () => {
    const sheet = shown();
    change(DC, NAME, 'Devon Cliffs Resort');
    select(DC, NAME);
    expect(tool('Revert').title).toBe('Revert (Alt+Delete)');
    expect(press('Delete', { altKey: true })).toBe(false);
    expect(sheet.value(DC, NAME)).toBe('Devon Cliffs');
    expect(sheet.isChanged(DC, NAME)).toBe(false);
    fireEvent.click(tool('Undo'));
    expect(sheet.value(DC, NAME)).toBe('Devon Cliffs Resort');
    select(DC, NAME);
    press('Backspace', { altKey: true });
    expect(sheet.value(DC, NAME)).toBe('Devon Cliffs');
  });

  it('does nothing where there is nothing to revert, and does not clear the cell', () => {
    const sheet = shown();
    select(GS, NAME);
    press('Delete', { altKey: true });
    expect(sheet.value(GS, NAME)).toBe('Golden Sands');
    expect(sheet.canUndo).toBe(false);
  });
});
