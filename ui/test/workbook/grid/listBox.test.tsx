import { fireEvent, render, screen, within } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';

import type { Document, EntityField, EnumDeclaration } from '../../../src/types';
import { SheetView } from '../../../src/workbook/grid';
import { Sheet } from '../../../src/workbook/sheet';

const field = (name: string, type: string, key = false): EntityField => ({ name, type, key, nullable: !key, since: null });

const FIELDS = [field('Code', 'TEXT', true), field('Name', 'TEXT'), field('Tags', 'TEXT[]'), field('Surfaces', 'surface[]'), field('Codes', 'TEXT[]', true)];
const ENUMS: EnumDeclaration[] = [{ name: 'surface', values: ['Sandy', 'Shingle', 'Rocky', 'Sand, with shells'].map((value) => ({ value, since: null })) }];
const [CODES, NAME, TAGS, SURFACES] = [1, 2, 3, 4] as const;
const [AYR, BAY, COVE] = [0, 1, 2] as const;

const BEACHES: Document[] = [
  { Code: 'AYR', Codes: ['a'], Name: 'Heads of Ayr', Tags: ['sea view', 'a,b'], Surfaces: ['Sandy', 'Rocky'] },
  { Code: 'BAY', Codes: ['b'], Name: 'Sandy Bay', Tags: [], Surfaces: [] },
  { Code: 'COVE', Codes: ['c'], Name: 'Cove', Tags: null, Surfaces: null },
];

function shown(records: Document[] = BEACHES) {
  const sheet = new Sheet({ entity: { name: 'Beach', version: 1, fields: FIELDS }, enums: ENUMS });
  sheet.append(records);
  sheet.finish();
  render(<SheetView sheet={sheet} />);
  return sheet;
}

const grid = () => screen.getByRole('grid');
const cell = (row: number, column: number) => grid().querySelector(`td[data-r="${row}"][data-c="${column}"]`) as HTMLElement;
const select = (row: number, column: number) => fireEvent.mouseDown(cell(row, column));
const press = (key: string, held: KeyboardEventInit = {}) => fireEvent.keyDown(grid(), { key, ...held });
const box = () => screen.getByRole('dialog');
const inBox = () => within(box());
const values = () => [...box().querySelectorAll<HTMLElement>('.values .value')].map((value) => (value instanceof HTMLTextAreaElement || value instanceof HTMLSelectElement ? value.value : value.textContent));
const value = (number: number) => box().querySelectorAll('.values .value')[number - 1] as HTMLTextAreaElement;
const fresh = () => inBox().getByRole('textbox', { name: 'New value' }) as HTMLTextAreaElement;
const kind = (name: 'NULL' | 'List') => inBox().getByRole('radio', { name: new RegExp(`^${name}`) }) as HTMLInputElement;
const count = () => box().querySelector('.count')?.textContent;
const button = (name: string) => inBox().getByRole('button', { name });
const done = () => fireEvent.click(button('Done'));
const blocks = (name: string) => [...screen.getByRole('status', { name }).querySelectorAll('.sheet-block')].map((block) => block.textContent);
const marked = (name: string) => screen.getByRole('status', { name }).querySelector('.sheet-blocks') !== null;

function open(row: number, column: number) {
  select(row, column);
  press('F2');
}

function add(text: string) {
  fireEvent.input(fresh(), { target: { value: text } });
  fireEvent.keyDown(fresh(), { key: 'Enter' });
}

describe('a cell that holds a list', () => {
  it('shows its values on one line, an empty list as a symbol alone and NULL as blank', () => {
    shown();
    expect([cell(AYR, TAGS), cell(BAY, TAGS), cell(COVE, TAGS)].map((each) => [each.textContent, each.classList.contains('array')])).toEqual([
      ['sea view · a,b', true],
      ['', true],
      ['', false],
    ]);
  });

  it('shows the values of the selected cell as blocks in the bar, and tells an empty list from NULL', () => {
    shown();
    select(AYR, TAGS);
    expect([blocks('Selected cell'), marked('Selected cell')]).toEqual([['sea view', 'a,b'], true]);
    select(BAY, TAGS);
    expect([blocks('Selected cell'), marked('Selected cell')]).toEqual([[], true]);
    select(COVE, TAGS);
    expect([blocks('Selected cell'), marked('Selected cell')]).toEqual([[], false]);
  });

  it('shows the list in force beside a changed one', () => {
    const sheet = shown();
    sheet.edit([{ row: AYR, column: TAGS, value: '{quiet,"",NULL}' }]);
    select(AYR, TAGS);
    expect(blocks('Selected cell')).toEqual(['quiet', '""', 'NULL']);
    expect(blocks('Value in force')).toEqual(['sea view', 'a,b']);
  });

  it('keeps a row one line tall whatever its values hold', () => {
    const sheet = shown();
    const before = cell(AYR, TAGS).parentElement?.style.height;
    sheet.edit([{ row: AYR, column: TAGS, value: '{"two\nlines"}' }]);
    expect(cell(AYR, TAGS).parentElement?.style.height).toBe(before);
  });
});

describe('the box that edits a list of text', () => {
  it('opens for F2, a double click or a typed character, which starts the new value', () => {
    shown();
    open(AYR, TAGS);
    expect([values(), count(), kind('List').checked]).toEqual([['sea view', 'a,b'], '2', true]);
    expect(document.activeElement).toBe(fresh());
    fireEvent.click(button('Cancel'));
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.dblClick(cell(AYR, TAGS));
    expect(values()).toEqual(['sea view', 'a,b']);
    fireEvent.click(button('Cancel'));
    select(COVE, TAGS);
    expect(press('q')).toBe(false);
    expect([fresh().value, kind('List').checked]).toEqual(['q', true]);
  });

  it('adds values that hold commas, quotes and spaces, and Done stores them', () => {
    const sheet = shown();
    open(BAY, TAGS);
    add('one, two');
    add('say "hi"');
    add(' padded ');
    add('back\\slash');
    expect([values(), count(), fresh().value]).toEqual([['one, two', 'say "hi"', ' padded ', 'back\\slash'], '4', '']);
    done();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(sheet.value(BAY, TAGS)).toBe('{"one, two","say \\"hi\\""," padded ","back\\\\slash"}');
    expect(cell(BAY, TAGS).textContent).toBe('one, two · say "hi" ·  padded  · back\\slash');
    expect(cell(BAY, TAGS).classList.contains('typed')).toBe(true);
  });

  it('keeps the value still being typed when Done is pressed, by the button or by Cmd or Ctrl with Return', () => {
    const sheet = shown();
    open(BAY, TAGS);
    fireEvent.input(fresh(), { target: { value: 'quiet' } });
    fireEvent.keyDown(fresh(), { key: 'Enter', ctrlKey: true });
    expect(sheet.value(BAY, TAGS)).toBe('{quiet}');
  });

  it('changes a value where it stands', () => {
    const sheet = shown();
    open(AYR, TAGS);
    fireEvent.input(value(2), { target: { value: 'a, b and c' } });
    done();
    expect(sheet.value(AYR, TAGS)).toBe('{"sea view","a, b and c"}');
  });

  it('moves a value up and down by its buttons and by Alt with an arrow, and keeps the focus on it', () => {
    const sheet = shown();
    open(AYR, TAGS);
    add('third');
    fireEvent.click(button('Move value 3 up'));
    expect(values()).toEqual(['sea view', 'third', 'a,b']);
    expect(document.activeElement).toBe(value(2));
    fireEvent.keyDown(value(2), { key: 'ArrowUp', altKey: true });
    expect(values()).toEqual(['third', 'sea view', 'a,b']);
    expect(document.activeElement).toBe(value(1));
    fireEvent.keyDown(value(1), { key: 'ArrowUp', altKey: true });
    fireEvent.keyDown(value(1), { key: 'ArrowDown', altKey: true });
    fireEvent.click(button('Move value 2 down'));
    expect(values()).toEqual(['sea view', 'a,b', 'third']);
    expect((button('Move value 1 up') as HTMLButtonElement).disabled && (button('Move value 3 down') as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(button('Move value 1 down'));
    done();
    expect(sheet.value(AYR, TAGS)).toBe('{"a,b","sea view",third}');
  });

  it('removes a value by its button, or by Delete once it has no text', () => {
    const sheet = shown();
    open(AYR, TAGS);
    add('third');
    fireEvent.click(button('Remove value 1'));
    expect(values()).toEqual(['a,b', 'third']);
    expect(fireEvent.keyDown(value(1), { key: 'Backspace' })).toBe(true);
    expect(values()).toEqual(['a,b', 'third']);
    fireEvent.input(value(1), { target: { value: '' } });
    expect(fireEvent.keyDown(value(1), { key: 'Backspace' })).toBe(false);
    expect(values()).toEqual(['third']);
    expect(document.activeElement).toBe(value(1));
    done();
    expect(sheet.value(AYR, TAGS)).toBe('{third}');
  });

  it('keeps a value with no text as an empty value, and shows NULL where the list holds one', () => {
    const sheet = shown([{ Code: 'AYR', Codes: ['a'], Name: 'Heads of Ayr', Tags: ['', null, 'sea'], Surfaces: [] }]);
    open(AYR, TAGS);
    expect(values()).toEqual(['', 'NULL', 'sea']);
    expect(value(1).placeholder).toBe('""');
    fireEvent.click(button('Move value 2 down'));
    done();
    expect(sheet.value(AYR, TAGS)).toBe('{"",sea,NULL}');
    open(AYR, TAGS);
    fireEvent.keyDown(value(3), { key: 'Delete' });
    done();
    expect(sheet.value(AYR, TAGS)).toBe('{"",sea}');
  });

  it('sets an empty list and NULL as different values', () => {
    const sheet = shown();
    open(AYR, TAGS);
    fireEvent.click(kind('NULL'));
    expect([box().querySelector('.values'), count()]).toEqual([null, undefined]);
    done();
    expect(sheet.value(AYR, TAGS)).toBeNull();
    open(AYR, TAGS);
    expect(kind('NULL').checked).toBe(true);
    fireEvent.click(kind('List'));
    expect(count()).toBe('0');
    done();
    expect(sheet.value(AYR, TAGS)).toBe('{}');
    expect([cell(AYR, TAGS).textContent, cell(AYR, TAGS).classList.contains('array')]).toEqual(['', true]);
    open(AYR, TAGS);
    expect([kind('List').checked, values()]).toEqual([true, []]);
  });

  it('turns NULL into a list when a value is typed', () => {
    const sheet = shown();
    open(COVE, TAGS);
    expect(kind('NULL').checked).toBe(true);
    fireEvent.input(fresh(), { target: { value: 'cliff' } });
    expect(kind('List').checked).toBe(true);
    done();
    expect(sheet.value(COVE, TAGS)).toBe('{cliff}');
  });

  it('leaves the cell unchanged when the list is put back as it was in force', () => {
    const sheet = shown();
    open(AYR, TAGS);
    fireEvent.click(button('Move value 1 down'));
    done();
    expect(sheet.status(AYR)).toBe('changed');
    open(AYR, TAGS);
    fireEvent.click(button('Move value 1 down'));
    done();
    expect([sheet.status(AYR), cell(AYR, TAGS).classList.contains('grey')]).toEqual(['inForce', true]);
  });

  it('is one undo step, and Cancel changes nothing', () => {
    const sheet = shown();
    open(AYR, TAGS);
    add('third');
    fireEvent.click(button('Cancel'));
    expect([sheet.value(AYR, TAGS), sheet.canUndo]).toEqual(['{"sea view","a,b"}', false]);
    open(AYR, TAGS);
    add('third');
    add('fourth');
    done();
    sheet.undo();
    expect([sheet.value(AYR, TAGS), sheet.canUndo]).toEqual(['{"sea view","a,b"}', false]);
  });

  it('only shows the list of a cell that cannot be changed', () => {
    shown();
    select(AYR, CODES);
    press('F2');
    expect(screen.queryByRole('dialog')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show in a larger box' }));
    expect(values()).toEqual(['a']);
    expect([inBox().queryByRole('button', { name: 'Done' }), inBox().queryByRole('textbox'), kind('List').disabled]).toEqual([null, null, true]);
    fireEvent.click(button('Close'));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('opens from the bar for a cell that holds NULL', () => {
    shown();
    select(COVE, TAGS);
    fireEvent.click(screen.getByRole('button', { name: 'Show in a larger box' }));
    expect(kind('NULL').checked).toBe(true);
    select(COVE, NAME);
  });
});

describe('the box that edits a list of an enum', () => {
  const offers = () => within(inBox().getByRole('group', { name: 'Add' })).getAllByRole('button');
  const options = (number: number) => [...(value(number) as unknown as HTMLSelectElement).options].map((option) => option.value);

  it('offers the values of the enum, and adds the one that is pressed as often as it is pressed', () => {
    const sheet = shown();
    open(BAY, SURFACES);
    expect(offers().map((offer) => offer.textContent)).toEqual(['Sandy', 'Shingle', 'Rocky', 'Sand, with shells']);
    expect(inBox().queryByRole('textbox')).toBeNull();
    expect(document.activeElement).toBe(offers()[0]);
    fireEvent.click(offers()[3] as HTMLElement);
    fireEvent.click(offers()[1] as HTMLElement);
    fireEvent.click(offers()[1] as HTMLElement);
    expect(values()).toEqual(['Sand, with shells', 'Shingle', 'Shingle']);
    done();
    expect(sheet.value(BAY, SURFACES)).toBe('{"Sand, with shells",Shingle,Shingle}');
    expect(sheet.failures()).toEqual([]);
  });

  it('moves between the values offered with the arrow keys, and starts at the one a typed character begins', () => {
    shown();
    select(BAY, SURFACES);
    press('r');
    expect(document.activeElement).toBe(offers()[2]);
    fireEvent.keyDown(offers()[2] as HTMLElement, { key: 'ArrowLeft' });
    expect(document.activeElement).toBe(offers()[1]);
    fireEvent.keyDown(offers()[1] as HTMLElement, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(offers()[2]);
  });

  it('changes a value to another of the enum, moves it and removes it', () => {
    const sheet = shown();
    open(AYR, SURFACES);
    expect(options(1)).toEqual(['Sandy', 'Shingle', 'Rocky', 'Sand, with shells']);
    fireEvent.change(value(1), { target: { value: 'Shingle' } });
    fireEvent.keyDown(value(1), { key: 'ArrowDown', altKey: true });
    expect(values()).toEqual(['Rocky', 'Shingle']);
    fireEvent.keyDown(value(1), { key: 'Delete' });
    expect(values()).toEqual(['Shingle']);
    done();
    expect(sheet.value(AYR, SURFACES)).toBe('{Shingle}');
  });

  it('keeps a value the enum does not list where a paste put one, marked, until it is changed', () => {
    const sheet = shown();
    sheet.paste({ rows: [AYR], column: SURFACES }, [['{Sandy,Mud}']]);
    expect(sheet.failure(AYR, SURFACES)?.message).toBe("Surfaces '{Sandy,Mud}' has a value that is not one of Sandy, Shingle, Rocky, Sand, with shells.");
    open(AYR, SURFACES);
    expect([options(2), value(2).getAttribute('aria-invalid')]).toEqual([['Mud', 'Sandy', 'Shingle', 'Rocky', 'Sand, with shells'], 'true']);
    done();
    expect(inBox().getByRole('alert').textContent).toBe("Surfaces '{Sandy,Mud}' has a value that is not one of Sandy, Shingle, Rocky, Sand, with shells.");
    fireEvent.change(value(2), { target: { value: 'Rocky' } });
    expect(inBox().queryByRole('alert')).toBeNull();
    done();
    expect([sheet.value(AYR, SURFACES), sheet.status(AYR)]).toEqual(['{Sandy,Rocky}', 'inForce']);
  });
});

describe('what a paste or a fill puts in a cell that holds a list', () => {
  it('is the list when the text is written as an array, and one value when it is not', () => {
    const sheet = shown();
    sheet.paste({ rows: [AYR, BAY, COVE], column: TAGS }, [['{ a , "b,c" }'], ['plain, text'], ['{}']]);
    expect([sheet.value(AYR, TAGS), sheet.value(BAY, TAGS), sheet.value(COVE, TAGS)]).toEqual(['{a,"b,c"}', '{"plain, text"}', '{}']);
  });

  it('spells the values of an enum as it declares them', () => {
    const sheet = shown();
    select(BAY, SURFACES);
    const event = new Event('paste', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'clipboardData', { value: { types: ['text/plain'], getData: () => '{sandy,"sand, with SHELLS"}' } });
    fireEvent(grid(), event);
    expect(sheet.value(BAY, SURFACES)).toBe('{Sandy,"Sand, with shells"}');
  });

  it('fills a list down as it is', () => {
    const sheet = shown();
    select(AYR, TAGS);
    fireEvent.mouseDown(cell(COVE, TAGS), { shiftKey: true });
    press('d', { ctrlKey: true });
    expect([sheet.value(BAY, TAGS), sheet.value(COVE, TAGS)]).toEqual(['{"sea view","a,b"}', '{"sea view","a,b"}']);
  });
});
