import { act, fireEvent, render, screen, within } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';

import { SheetView } from '../../../src/workbook/grid';
import { Sheet } from '../../../src/workbook/sheet';
import { CODE, ENUMS, FIELDS, GRADE, NAME, PRICE, SEASON } from '../fixtures';

const PARK = { name: 'Park', version: 1, fields: FIELDS };
const [DC, GS, PR, RP, TB] = [0, 1, 2, 3, 4];
const PARKS = [
  { Code: 'DC', Season: 2026, Name: 'Devon Cliffs', Grade: 'A', Price: '10.50' },
  { Code: 'GS', Season: 2026, Name: 'Golden Sands', Grade: 'B', Price: '8.00' },
  { Code: 'PR', Season: 2026, Name: 'Primrose Valley', Grade: 'A', Price: '9.00' },
  { Code: 'RP', Season: 2026, Name: 'Rockley Park', Grade: 'C', Price: '7.00' },
  { Code: 'TB', Season: 2026, Name: 'Thorpe Park', Grade: 'B', Price: '6.00' },
];
const ORDER = { kind: 'check', message: "Fails the check 'park_season_order'" } as const;

function loaded() {
  localStorage.clear();
  const sheet = new Sheet({ entity: PARK, enums: ENUMS });
  sheet.append(PARKS);
  sheet.finish();
  return sheet;
}

function shown(sheet = loaded()) {
  render(<SheetView sheet={sheet} />);
  return sheet;
}

const grid = () => screen.getByRole('grid');
const cell = (row: number, column: number) => grid().querySelector(`td[data-r="${row}"][data-c="${column}"]`) as HTMLElement;
const number = (row: number) => grid().querySelector(`tbody th[data-r="${row}"]`) as HTMLElement;
const heading = (name: string) => within(grid()).getByRole('columnheader', { name });
const codes = () => [...grid().querySelectorAll<HTMLElement>(`td[data-c="${CODE}"]`)].map((found) => found.textContent);
const active = () => {
  const found = grid().querySelector('td.active') as HTMLElement;
  return `${found.dataset.r}:${found.dataset.c}`;
};
const selected = () => [...grid().querySelectorAll<HTMLElement>('td[aria-selected="true"]')].map((found) => `${found.dataset.r}:${found.dataset.c}`);
const tool = (name: string) => within(screen.getByRole('toolbar', { name: 'Edit' })).getByRole('button', { name }) as HTMLButtonElement;
const use = (name: string) => fireEvent.click(tool(name));
const press = (key: string, held: KeyboardEventInit = {}) => fireEvent.keyDown(grid(), { key, ...held });
const select = (row: number, column: number, held: MouseEventInit = {}) => fireEvent.mouseDown(cell(row, column), held);
const selectRow = (row: number, held: MouseEventInit = {}) => fireEvent.mouseDown(number(row), held);
const changedOnly = () => fireEvent.click(screen.getByRole('switch', { name: 'Changed rows only' }));
const tally = () => document.querySelector('.sheet-tally')?.textContent;
const pasted = () => screen.queryByRole('status', { name: 'Pasted' })?.textContent;
const refused = () => screen.queryByRole('status', { name: 'Refused' })?.textContent;
const handle = () => grid().querySelector('.sheet-fill') as HTMLElement;
const names = (sheet: Sheet) => sheet.rows.map((row) => sheet.value(row, NAME));
const hiding = () => screen.queryByRole('button', { name: /^Hide \d+ deleted rows?$/ }) as HTMLButtonElement | null;
const showing = () => screen.queryByRole('button', { name: /^Show \d+ deleted rows?$/ }) as HTMLButtonElement | null;
const hide = () => fireEvent.click(hiding() as HTMLButtonElement);
const show = () => fireEvent.click(showing() as HTMLButtonElement);
const bar = () => screen.getByRole('search', { name: 'Find and replace' });
const findBox = () => within(bar()).getByRole('textbox', { name: 'Find' }) as HTMLInputElement;
const replaceBox = () => within(bar()).getByRole('textbox', { name: 'Replace with' }) as HTMLInputElement;
const matches = () => within(bar()).getByRole('status', { name: 'Matches' }).textContent;

function remove(...rows: number[]) {
  for (const row of rows) {
    select(row, NAME);
    use('Delete row');
  }
}

function clipboardEvent(type: 'copy' | 'cut' | 'paste', text?: string) {
  const held: { text?: string } = { text };
  const clipboardData = { types: text === undefined ? [] : ['text/plain'], getData: () => held.text ?? '', setData: (_: string, value: string) => (held.text = value) };
  const event = new Event(type, { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'clipboardData', { value: clipboardData });
  fireEvent(grid(), event);
  return held.text;
}

const copy = () => clipboardEvent('copy');
const cut = () => clipboardEvent('cut');
const paste = (text: string) => clipboardEvent('paste', text);

function drag(row: number, column: number) {
  fireEvent.mouseDown(handle());
  fireEvent.mouseOver(cell(row, column));
  fireEvent.mouseUp(document.body);
}

function look(text: string) {
  press('f', { ctrlKey: true });
  fireEvent.input(findBox(), { target: { value: text } });
}

describe('Hiding the deleted rows', () => {
  it('is not offered while the sheet has no deleted row', () => {
    shown();
    expect(hiding()).toBeNull();
    expect(showing()).toBeNull();
    remove(GS);
    expect(hiding()).not.toBeNull();
    use('Undo');
    expect(hiding()).toBeNull();
  });

  it('takes the deleted rows from view, counts them, and brings them back', () => {
    const sheet = shown();
    remove(GS, RP);
    expect(hiding()?.textContent).toBe('Hide 2 deleted rows');
    hide();
    expect(codes()).toEqual(['DC', 'PR', 'TB']);
    expect(tally()).toBe('3 rows');
    expect(grid().getAttribute('aria-rowcount')).toBe('4');
    expect(showing()?.textContent).toBe('Show 2 deleted rows');
    expect(hiding()).toBeNull();
    expect(sheet.counts.deleted).toBe(2);
    show();
    expect(codes()).toEqual(['DC', 'GS', 'PR', 'RP', 'TB']);
    expect(tally()).toBe('5 rows');
    expect(hiding()?.textContent).toBe('Hide 2 deleted rows');
  });

  it('says one row when one is hidden', () => {
    shown();
    remove(GS);
    expect(hiding()?.textContent).toBe('Hide 1 deleted row');
    hide();
    expect(showing()?.textContent).toBe('Show 1 deleted row');
  });

  it('keeps her on the row she was on', () => {
    shown();
    remove(GS);
    select(RP, PRICE);
    hide();
    expect(active()).toBe(`${RP - 1}:${PRICE}`);
    show();
    expect(active()).toBe(`${RP}:${PRICE}`);
  });

  it('puts her on the row beneath when the row she was on is hidden, or on the last row when there is none beneath', () => {
    shown();
    remove(GS);
    select(GS, PRICE);
    hide();
    expect([active(), codes()[1]]).toEqual([`1:${PRICE}`, 'PR']);
    show();
    remove(TB);
    select(TB, PRICE);
    hide();
    expect([active(), codes()[2]]).toEqual([`2:${PRICE}`, 'RP']);
  });

  it('takes a row from view as soon as it is deleted, and puts her on the row that takes its place', () => {
    shown();
    remove(GS);
    hide();
    select(1, NAME);
    use('Delete row');
    expect(codes()).toEqual(['DC', 'RP', 'TB']);
    expect(showing()?.textContent).toBe('Show 2 deleted rows');
    expect(active()).toBe(`1:${NAME}`);
    expect(document.activeElement).toBe(grid());
  });

  it('puts her on the last row when the last row is deleted', () => {
    shown();
    remove(GS);
    hide();
    select(3, NAME);
    use('Delete row');
    expect(codes()).toEqual(['DC', 'PR', 'RP']);
    expect(active()).toBe(`2:${NAME}`);
  });

  it('brings a row back into view when its deletion is undone, and takes it away again when the deletion is redone', () => {
    shown();
    remove(GS);
    hide();
    select(1, NAME);
    use('Delete row');
    use('Undo');
    expect(codes()).toEqual(['DC', 'PR', 'RP', 'TB']);
    expect(selected()).toHaveLength(FIELDS.length);
    expect(active()).toBe(`1:${CODE}`);
    expect(showing()?.textContent).toBe('Show 1 deleted row');
    use('Redo');
    expect(codes()).toEqual(['DC', 'RP', 'TB']);
    expect(active()).toBe(`1:${CODE}`);
  });

  it('stays on when the last deletion is undone, so the next row to be deleted goes from view', () => {
    shown();
    remove(GS);
    hide();
    use('Undo');
    expect(codes()).toEqual(['DC', 'GS', 'PR', 'RP', 'TB']);
    expect(showing()?.textContent).toBe('Show 0 deleted rows');
    expect(showing()?.disabled).toBe(false);
    select(PR, NAME);
    use('Delete row');
    expect(codes()).toEqual(['DC', 'GS', 'RP', 'TB']);
  });

  it('shows the added and the changed rows when she asks for changed rows only as well', () => {
    const sheet = shown();
    remove(GS);
    select(RP, NAME);
    use('Add row');
    sheet.edit([{ row: PR, column: NAME, value: 'Primrose' }]);
    changedOnly();
    expect(codes()).toEqual(['GS', 'PR', '']);
    hide();
    expect(codes()).toEqual(['PR', '']);
    expect(tally()).toBe('2 rows');
    changedOnly();
    expect(codes()).toEqual(['DC', 'PR', 'RP', '', 'TB']);
  });

  it('is kept for a sheet while the workbook is open, is not stored, and a workbook opened again shows every row', () => {
    const sheet = loaded();
    const { unmount } = render(<SheetView sheet={sheet} />);
    remove(GS);
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    hide();
    expect(JSON.parse(localStorage.getItem('filby-ui-workbook-view:Park@1') ?? '')).toEqual({ zoom: 125, freeze: true, widths: {} });
    unmount();
    const again = render(<SheetView sheet={sheet} />);
    expect(codes()).toEqual(['DC', 'PR', 'RP', 'TB']);
    again.unmount();
    const opened = new Sheet({ entity: PARK, enums: ENUMS });
    opened.append(PARKS);
    opened.finish();
    opened.restore(sheet.stored());
    render(<SheetView sheet={opened} />);
    expect(codes()).toEqual(['DC', 'GS', 'PR', 'RP', 'TB']);
    expect(hiding()?.textContent).toBe('Hide 1 deleted row');
  });
});

describe('Copy, with deleted rows hidden', () => {
  it('takes the rows on screen and leaves out a hidden row between them', () => {
    shown();
    remove(GS);
    hide();
    select(0, NAME);
    select(1, GRADE, { shiftKey: true });
    expect(copy()).toBe('Devon Cliffs\tA\nPrimrose Valley\tA');
  });
});

describe('Paste, with deleted rows hidden', () => {
  it('is refused when the copied cells would cross a hidden row, and the sheet counts the row', () => {
    const sheet = shown();
    remove(GS);
    hide();
    select(0, NAME);
    paste('Devon\nPrimrose');
    expect(sheet.counts.changed).toBe(0);
    expect(refused()).toBe('0 of 2 cells pasted · 1 hidden row');
    expect(pasted()).toBeUndefined();
    expect(codes()).toEqual(['DC', 'PR', 'RP', 'TB']);
  });

  it('counts every hidden row the cells would cross', () => {
    const sheet = shown();
    remove(GS, RP);
    hide();
    select(0, NAME);
    paste('Devon\nPrimrose\nThorpe');
    expect(sheet.counts.changed).toBe(0);
    expect(refused()).toBe('0 of 3 cells pasted · 2 hidden rows');
  });

  it('goes in when the copied cells do not cross a hidden row', () => {
    const sheet = shown();
    remove(GS);
    hide();
    select(1, NAME);
    paste('Primrose\nRockley');
    expect(names(sheet)).toEqual(['Devon Cliffs', 'Golden Sands', 'Primrose', 'Rockley', 'Thorpe Park']);
    expect(refused()).toBeUndefined();
  });

  it('adds rows beneath the last row on screen', () => {
    const sheet = shown();
    remove(TB);
    hide();
    select(3, NAME);
    paste('Rockley\nSeashore');
    expect(names(sheet)).toEqual(['Devon Cliffs', 'Golden Sands', 'Primrose Valley', 'Rockley', 'Seashore', 'Thorpe Park']);
    expect(codes()).toHaveLength(5);
  });

  it('does not repeat one copied cell across a hidden row between the first and last selected', () => {
    const sheet = shown();
    remove(GS);
    hide();
    select(0, NAME);
    select(1, NAME, { shiftKey: true });
    paste('Park');
    expect(sheet.counts.changed).toBe(0);
    expect(refused()).toBe('0 of 2 cells pasted · 1 hidden row');
  });

  it('counts a hidden column and a hidden row when the cells would cross both', () => {
    const sheet = shown();
    remove(GS);
    hide();
    select(0, GRADE);
    fireEvent.click(screen.getByRole('button', { name: 'Hide column' }));
    select(0, NAME);
    paste('Devon\tA\t11.00\nPrimrose\tB\t12.00');
    expect(sheet.counts.changed).toBe(0);
    expect(refused()).toBe('0 of 6 cells pasted · 1 hidden column · 1 hidden row');
  });

  it('goes in across the same rows once the deleted rows are shown, and the deleted row keeps its cells', () => {
    const sheet = shown();
    remove(GS);
    hide();
    show();
    select(DC, NAME);
    paste('Devon\nGolden\nPrimrose');
    expect(names(sheet)).toEqual(['Devon', 'Golden Sands', 'Primrose', 'Rockley Park', 'Thorpe Park']);
    expect(pasted()).toBe('2 of 3 cells pasted');
  });
});

describe('Fill, with deleted rows hidden', () => {
  it('is refused down a range that crosses a hidden row', () => {
    const sheet = shown();
    remove(GS);
    hide();
    select(0, NAME);
    select(1, NAME, { shiftKey: true });
    use('Fill down');
    expect(sheet.counts.changed).toBe(0);
    expect(refused()).toBe('0 of 1 cell filled · 1 hidden row');
    press('d', { ctrlKey: true });
    expect(sheet.counts.changed).toBe(0);
  });

  it('goes ahead down a range that crosses none', () => {
    const sheet = shown();
    remove(GS);
    hide();
    select(1, NAME);
    select(2, NAME, { shiftKey: true });
    use('Fill down');
    expect(names(sheet)).toEqual(['Devon Cliffs', 'Golden Sands', 'Primrose Valley', 'Primrose Valley', 'Thorpe Park']);
  });

  it('is refused when the handle is dragged across a hidden row, and leaves her selection as it was', () => {
    const sheet = shown();
    remove(GS);
    hide();
    select(0, NAME);
    drag(1, NAME);
    expect(sheet.counts.changed).toBe(0);
    expect(selected()).toEqual([`0:${NAME}`]);
    expect(refused()).toBe('0 of 1 cell filled · 1 hidden row');
  });
});

describe('Clear and cut, with deleted rows hidden', () => {
  it('are refused across a hidden row, from the key, the toolbar and the clipboard', () => {
    const sheet = shown();
    remove(GS);
    hide();
    select(0, NAME);
    select(1, GRADE, { shiftKey: true });
    press('Delete');
    expect(refused()).toBe('0 of 4 cells cleared · 1 hidden row');
    select(0, NAME);
    select(1, GRADE, { shiftKey: true });
    use('Clear');
    expect(refused()).toBe('0 of 4 cells cleared · 1 hidden row');
    expect(cut()).toBeUndefined();
    expect(refused()).toBe('0 of 4 cells cut · 1 hidden row');
    expect(sheet.counts.changed).toBe(0);
  });

  it('are refused for a whole column while any row is hidden', () => {
    const sheet = shown();
    remove(DC, TB);
    hide();
    fireEvent.mouseDown(heading('Name'));
    press('Delete');
    expect(refused()).toBe('0 of 3 cells cleared · 2 hidden rows');
    expect(sheet.counts.changed).toBe(0);
  });

  it('go ahead between hidden rows', () => {
    const sheet = shown();
    remove(GS);
    hide();
    select(1, NAME);
    select(2, NAME, { shiftKey: true });
    press('Delete');
    expect(names(sheet)).toEqual(['Devon Cliffs', 'Golden Sands', null, null, 'Thorpe Park']);
    expect(refused()).toBeUndefined();
  });
});

describe('Delete row and Revert, with deleted rows hidden', () => {
  it('delete the rows on screen across a hidden row', () => {
    const sheet = shown();
    remove(GS);
    hide();
    selectRow(0);
    selectRow(1, { shiftKey: true });
    use('Delete row');
    expect(codes()).toEqual(['RP', 'TB']);
    expect(sheet.counts.deleted).toBe(3);
    expect(showing()?.textContent).toBe('Show 3 deleted rows');
  });

  it('revert the rows on screen and leave a hidden row between them deleted', () => {
    const sheet = shown();
    remove(GS);
    sheet.edit([
      { row: DC, column: NAME, value: 'Devon' },
      { row: PR, column: NAME, value: 'Primrose' },
    ]);
    hide();
    selectRow(0);
    selectRow(1, { shiftKey: true });
    use('Revert');
    expect(names(sheet).slice(0, 3)).toEqual(['Devon Cliffs', 'Golden Sands', 'Primrose Valley']);
    expect(sheet.status(GS)).toBe('deleted');
    expect(codes()).toEqual(['DC', 'PR', 'RP', 'TB']);
  });

  it('revert the whole sheet, which brings the hidden rows back', () => {
    const sheet = shown();
    remove(GS);
    hide();
    press('a', { ctrlKey: true });
    expect(tool('Revert').disabled).toBe(false);
    use('Revert');
    expect(sheet.counts.deleted).toBe(0);
    expect(codes()).toEqual(['DC', 'GS', 'PR', 'RP', 'TB']);
    expect(showing()?.textContent).toBe('Show 0 deleted rows');
  });
});

describe('Find, with deleted rows hidden', () => {
  it('shows the deleted rows as soon as one holds a match, and keeps her on the cell she was on', () => {
    shown();
    remove(GS);
    hide();
    select(1, PRICE);
    look('Sands');
    expect(codes()).toEqual(['DC', 'GS', 'PR', 'RP', 'TB']);
    expect(hiding()?.textContent).toBe('Hide 1 deleted row');
    expect([matches(), active()]).toEqual(['0 of 1', `${PR}:${PRICE}`]);
    fireEvent.keyDown(findBox(), { key: 'Enter' });
    expect(active()).toBe(`${GS}:${NAME}`);
  });

  it('shows the deleted rows again at once when she hides them while one still holds a match', () => {
    shown();
    remove(GS);
    look('Sands');
    hide();
    expect(codes()).toEqual(['DC', 'GS', 'PR', 'RP', 'TB']);
    expect(hiding()?.textContent).toBe('Hide 1 deleted row');
    fireEvent.input(findBox(), { target: { value: 'Park' } });
    hide();
    expect(codes()).toEqual(['DC', 'PR', 'RP', 'TB']);
  });

  it('leaves the deleted rows hidden when a regular expression has taken too long, and looks no further', () => {
    const sheet = shown();
    remove(GS);
    hide();
    press('f', { ctrlKey: true });
    fireEvent.change(within(bar()).getByRole('combobox', { name: 'Find as' }), { target: { value: 'regex' } });
    let now = 0;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => (now += 3000));
    const read = vi.spyOn(sheet, 'cells');
    fireEvent.input(findBox(), { target: { value: 'Sands' } });
    clock.mockRestore();
    expect([codes(), matches()]).toEqual([['DC', 'PR', 'RP', 'TB'], '0 of 0']);
    expect(read.mock.calls.map(([row]) => row)).not.toContain(GS);
  });

  it('leaves the deleted rows hidden while none holds a match', () => {
    shown();
    remove(GS);
    hide();
    look('Park');
    expect(codes()).toEqual(['DC', 'PR', 'RP', 'TB']);
    expect(matches()).toBe('0 of 2');
    fireEvent.keyDown(findBox(), { key: 'Enter' });
    expect(active()).toBe(`2:${NAME}`);
  });

  it('leaves the deleted rows hidden when the match is in a column she has not ticked', () => {
    shown();
    remove(GS);
    select(GS, NAME);
    fireEvent.click(screen.getByRole('button', { name: 'Hide column' }));
    hide();
    look('Sands');
    expect(codes()).toEqual(['DC', 'PR', 'RP', 'TB']);
    expect(matches()).toBe('0 of 0');
  });

  it('replaces in the rows on screen, with the deleted rows shown first when one holds a match', () => {
    const sheet = shown();
    remove(GS);
    hide();
    look('Park');
    fireEvent.input(replaceBox(), { target: { value: 'Resort' } });
    fireEvent.click(within(bar()).getByRole('button', { name: 'Replace all' }));
    expect(names(sheet)).toEqual(['Devon Cliffs', 'Golden Sands', 'Primrose Valley', 'Rockley Resort', 'Thorpe Resort']);
    expect(codes()).toEqual(['DC', 'PR', 'RP', 'TB']);
    fireEvent.input(findBox(), { target: { value: 'S' } });
    expect(codes()).toEqual(['DC', 'GS', 'PR', 'RP', 'TB']);
    fireEvent.click(within(bar()).getByRole('button', { name: 'Replace all' }));
    expect(names(sheet)[GS]).toBe('Golden Sands');
    expect(screen.getByRole('status', { name: 'Replaced' }).textContent).toBe('0 of 2 cells replaced');
  });
});

describe('Check, with deleted rows hidden', () => {
  it('shows the deleted rows to reach a failure in one', () => {
    const sheet = shown();
    remove(GS);
    hide();
    act(() => {
      const [row] = sheet.addRows(DC).added;
      sheet.edit([
        { row: row as number, column: CODE, value: 'GS' },
        { row: row as number, column: SEASON, value: '2026' },
      ]);
    });
    select(0, NAME);
    const next = () => fireEvent.click(within(screen.getByRole('group', { name: 'Failures' })).getByRole('button', { name: 'Next failure' }));
    next();
    next();
    expect([codes(), active()]).toEqual([['DC', 'GS', 'PR', 'RP', 'TB'], `1:${SEASON}`]);
    next();
    expect([codes(), active()]).toEqual([['DC', 'GS', 'GS', 'PR', 'RP', 'TB'], `2:${CODE}`]);
    expect(hiding()?.textContent).toBe('Hide 1 deleted row');
  });

  it('leaves the deleted rows hidden for a failure in a row on screen', () => {
    const sheet = shown();
    remove(GS);
    hide();
    act(() => void sheet.mark([{ row: RP, failure: ORDER }]));
    fireEvent.click(within(screen.getByRole('group', { name: 'Failures' })).getByRole('button', { name: 'Next failure' }));
    expect(codes()).toEqual(['DC', 'PR', 'RP', 'TB']);
    expect(number(2).className).toContain('lit');
  });
});
