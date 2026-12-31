import { act, fireEvent, render, screen, within } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';

import { SheetView } from '../../../src/workbook/grid';
import { Sheet } from '../../../src/workbook/sheet';
import { CODE, ENUMS, FIELDS, GRADE, NAME, PRICE, TAGS } from '../fixtures';

const PARK = { name: 'Park', version: 1, fields: FIELDS };
const [DC, GS, PR, RP] = [0, 1, 2, 3];
const PARKS = [
  { Code: 'DC', Season: 2026, Name: 'Devon Cliffs', Grade: 'A', Price: '10.50', Tags: ['sea', 'cliff'] },
  { Code: 'GS', Season: 2026, Name: 'Golden Sands', Grade: 'B', Price: '8.00' },
  { Code: 'PR', Season: 2026, Name: 'Primrose Valley (Sands)', Grade: 'A' },
  { Code: 'RP', Season: 2026, Name: 'Rockley Park', Grade: 'C', Tags: ['sands'] },
];

function shown(records = PARKS) {
  localStorage.clear();
  const sheet = new Sheet({ entity: PARK, enums: ENUMS });
  sheet.append(records);
  sheet.finish();
  render(<SheetView sheet={sheet} />);
  return sheet;
}

const grid = () => screen.getByRole('grid');
const cell = (row: number, column: number) => grid().querySelector(`td[data-r="${row}"][data-c="${column}"]`) as HTMLElement;
const heading = (name: string) => within(grid()).queryByRole('columnheader', { name });
const active = () => {
  const found = grid().querySelector('td.active') as HTMLElement;
  return `${found.dataset.r}:${found.dataset.c}`;
};
const lit = () => [...grid().querySelectorAll<HTMLElement>('td.found')].map((found) => `${found.dataset.r}:${found.dataset.c}`);
const tool = (name: string) => within(screen.getByRole('toolbar', { name: 'Edit' })).getByRole('button', { name }) as HTMLButtonElement;
const press = (key: string, held: KeyboardEventInit = {}) => fireEvent.keyDown(grid(), { key, ...held });
const select = (row: number, column: number) => fireEvent.mouseDown(cell(row, column));
const bar = () => screen.queryByRole('search', { name: 'Find and replace' });
const inBar = () => within(bar() as HTMLElement);
const findBox = () => inBar().getByRole('textbox', { name: 'Find' }) as HTMLInputElement;
const replaceBox = () => inBar().getByRole('textbox', { name: 'Replace with' }) as HTMLInputElement;
const button = (name: string) => inBar().getByRole('button', { name }) as HTMLButtonElement;
const count = () => inBar().getByRole('status', { name: 'Matches' }).textContent;
const replaced = () => screen.queryByRole('status', { name: 'Replaced' })?.textContent;
const changedOnly = () => fireEvent.click(screen.getByRole('switch', { name: 'Changed rows only' }));
const suggested = () => [...document.querySelectorAll('.sheet-choices [role="option"]')].map((option) => option.textContent);
const editor = () => document.querySelector('.sheet-editor textarea') as HTMLTextAreaElement;

function open() {
  press('f', { ctrlKey: true });
}

const matchCase = () => inBar().getByRole('checkbox', { name: 'Match case' }) as HTMLInputElement;
const columnsButton = () => inBar().getByRole('button', { name: /^Columns/ }) as HTMLButtonElement;
const columnList = () => inBar().queryByRole('group', { name: 'Columns' });
const column = (name: string) => within(columnList() as HTMLElement).getByRole('checkbox', { name }) as HTMLInputElement;
const ticked = () => within(columnList() as HTMLElement).getAllByRole('checkbox').flatMap((box) => (box as HTMLInputElement).checked ? [box.closest('label')?.textContent] : []);

function lookIn(...names: string[]) {
  if (!columnList()) fireEvent.click(columnsButton());
  if (column('All').checked || column('All').indeterminate) fireEvent.click(column('All'));
  if (column('All').checked) fireEvent.click(column('All'));
  for (const name of names) fireEvent.click(column(name));
}

function look(text: string, replacement?: string) {
  if (!bar()) {
    open();
    fireEvent.click(matchCase());
  }
  fireEvent.input(findBox(), { target: { value: text } });
  if (replacement !== undefined) fireEvent.input(replaceBox(), { target: { value: replacement } });
}

const next = () => fireEvent.keyDown(findBox(), { key: 'Enter' });
const previous = () => fireEvent.keyDown(findBox(), { key: 'Enter', shiftKey: true });

describe('Opening find', () => {
  it('opens with Control and F on the grid, takes the key from the browser and puts her in the find box', () => {
    shown();
    expect(bar()).toBeNull();
    expect(press('f', { ctrlKey: true })).toBe(false);
    expect(document.activeElement).toBe(findBox());
    expect(count()).toBe('');
  });

  it('opens on the box for the replacement with Control and H', () => {
    shown();
    expect(press('h', { ctrlKey: true })).toBe(false);
    expect(document.activeElement).toBe(replaceBox());
  });

  it('goes back to the find box, with its text selected, when she asks to find again from the bar', () => {
    shown();
    look('sands');
    replaceBox().focus();
    expect(fireEvent.keyDown(replaceBox(), { key: 'f', ctrlKey: true })).toBe(false);
    expect(document.activeElement).toBe(findBox());
    expect([findBox().selectionStart, findBox().selectionEnd]).toEqual([0, 5]);
  });

  it('opens and closes from the toolbar', () => {
    shown();
    fireEvent.click(tool('Find'));
    expect(document.activeElement).toBe(findBox());
    fireEvent.click(tool('Find'));
    expect(bar()).toBeNull();
  });

  it('keeps what she was typing in a cell when she opens find from it', () => {
    const sheet = shown();
    select(GS, NAME);
    press('G');
    fireEvent.input(editor(), { target: { value: 'Golden Bay' } });
    expect(fireEvent.keyDown(editor(), { key: 'f', ctrlKey: true })).toBe(false);
    expect(document.activeElement).toBe(findBox());
    expect(sheet.value(GS, NAME)).toBe('Golden Bay');
  });

  it('opens from a cell that is suggesting values, keeps what she typed and not a suggestion, and closes the list', () => {
    const sheet = shown();
    select(DC, NAME);
    press('G');
    fireEvent.input(editor(), { target: { value: 'G' } });
    expect(suggested()).toEqual(['Golden Sands']);
    expect(fireEvent.keyDown(editor(), { key: 'f', ctrlKey: true })).toBe(false);
    expect(document.activeElement).toBe(findBox());
    expect(suggested()).toEqual([]);
    expect(sheet.value(DC, NAME)).toBe('G');
  });

  it('stays open when Escape gives up an edit and its list of suggestions', () => {
    const sheet = shown();
    look('sands');
    select(DC, NAME);
    press('G');
    fireEvent.input(editor(), { target: { value: 'G' } });
    expect(suggested()).toEqual(['Golden Sands']);
    fireEvent.keyDown(editor(), { key: 'Escape' });
    expect(suggested()).toEqual([]);
    expect(sheet.value(DC, NAME)).toBe('Devon Cliffs');
    expect(bar()).not.toBeNull();
    expect(count()).toBe('0 of 3');
  });

  it('leaves the keys to the browser everywhere else', () => {
    shown();
    expect(fireEvent.keyDown(tool('Find'), { key: 'f', ctrlKey: true })).toBe(true);
    expect(bar()).toBeNull();
  });
});

describe('Finding', () => {
  it('counts the matches, lights them, and says she is on none of them', () => {
    shown();
    look('sands');
    expect(count()).toBe('0 of 3');
    expect(lit()).toEqual([`${GS}:${NAME}`, `${PR}:${NAME}`, `${RP}:${TAGS}`]);
    expect(active()).toBe(`${DC}:${CODE}`);
  });

  it('counts none as 0 of 0, with nowhere to go', () => {
    shown();
    look('blackpool');
    expect(count()).toBe('0 of 0');
    expect(lit()).toEqual([]);
    expect([button('Next match').disabled, button('Previous match').disabled, button('Replace').disabled, button('Replace all').disabled]).toEqual([true, true, true, true]);
  });

  it('goes to the next match with Return and round to the first after the last, and stays in the find box', () => {
    shown();
    look('sands');
    next();
    expect([active(), count()]).toEqual([`${GS}:${NAME}`, '1 of 3']);
    next();
    next();
    expect([active(), count()]).toEqual([`${RP}:${TAGS}`, '3 of 3']);
    next();
    expect([active(), count()]).toEqual([`${GS}:${NAME}`, '1 of 3']);
    expect(document.activeElement).toBe(findBox());
  });

  it('goes to the match before with Shift and Return, and round to the last before the first', () => {
    shown();
    look('sands');
    previous();
    expect([active(), count()]).toEqual([`${RP}:${TAGS}`, '3 of 3']);
    previous();
    expect([active(), count()]).toEqual([`${PR}:${NAME}`, '2 of 3']);
  });

  it('goes to the next and previous match from the buttons, starting from the cell she is on', () => {
    shown();
    look('sands');
    select(PR, GRADE);
    fireEvent.click(button('Next match'));
    expect(active()).toBe(`${RP}:${TAGS}`);
    select(PR, GRADE);
    fireEvent.click(button('Previous match'));
    expect(active()).toBe(`${PR}:${NAME}`);
  });

  it('looks in the one column she ticks, wherever she is in the sheet', () => {
    shown();
    select(DC, NAME);
    look('sands');
    lookIn('Name');
    expect(count()).toBe('0 of 2');
    expect(lit()).toEqual([`${GS}:${NAME}`, `${PR}:${NAME}`]);
    select(DC, TAGS);
    expect(count()).toBe('0 of 2');
  });

  it('finds what she types into the sheet while find is open, and forgets what she types over', () => {
    const sheet = shown();
    look('sands');
    act(() => {
      sheet.edit([
        { row: DC, column: NAME, value: 'Devon Sands' },
        { row: GS, column: NAME, value: 'Golden Bay' },
      ]);
    });
    expect(lit()).toEqual([`${DC}:${NAME}`, `${PR}:${NAME}`, `${RP}:${TAGS}`]);
    fireEvent.click(tool('Undo'));
    expect(lit()).toEqual([`${GS}:${NAME}`, `${PR}:${NAME}`, `${RP}:${TAGS}`]);
  });

  it('follows the rows when one is added above the matches', () => {
    shown();
    look('sands');
    select(DC, NAME);
    fireEvent.click(tool('Add row'));
    expect(lit()).toEqual([`${GS + 1}:${NAME}`, `${PR + 1}:${NAME}`, `${RP + 1}:${TAGS}`]);
  });

  it('leaves a hidden column out, and leaves it hidden', () => {
    shown();
    select(DC, TAGS);
    fireEvent.click(screen.getByRole('button', { name: 'Hide column' }));
    look('sands');
    expect(count()).toBe('0 of 2');
    previous();
    expect(heading('Tags')).toBeNull();
    expect([active(), count()]).toEqual([`${PR}:${NAME}`, '2 of 2']);
  });

  it('shows a hidden column she ticks as soon as it holds a match, and keeps her on the cell she was on', () => {
    shown();
    select(DC, TAGS);
    fireEvent.click(screen.getByRole('button', { name: 'Hide column' }));
    select(GS, PRICE);
    look('sands');
    fireEvent.click(columnsButton());
    fireEvent.click(column('Tags'));
    expect(heading('Tags')).not.toBeNull();
    expect([count(), active()]).toEqual(['0 of 3', `${GS}:${PRICE}`]);
    expect(lit()).toEqual([`${GS}:${NAME}`, `${PR}:${NAME}`, `${RP}:${TAGS}`]);
  });

  it('leaves a hidden column she ticks hidden while it holds no match', () => {
    shown();
    select(DC, TAGS);
    fireEvent.click(screen.getByRole('button', { name: 'Hide column' }));
    look('golden');
    fireEvent.click(columnsButton());
    fireEvent.click(column('Tags'));
    expect([count(), heading('Tags')]).toEqual(['0 of 1', null]);
    look('cliff');
    expect(heading('Tags')).not.toBeNull();
  });

  it('looks in the rows shown when she sees changed rows only', () => {
    const sheet = shown();
    sheet.edit([{ row: RP, column: GRADE, value: 'B' }]);
    look('sands');
    expect(count()).toBe('0 of 3');
    changedOnly();
    expect(count()).toBe('0 of 1');
    expect(lit()).toEqual([`0:${TAGS}`]);
    next();
    expect(active()).toBe(`0:${TAGS}`);
  });

  it('closes with Escape, puts the lights out and gives the keyboard back to the sheet on the cell she reached', () => {
    shown();
    look('sands');
    next();
    expect(fireEvent.keyDown(findBox(), { key: 'Escape' })).toBe(false);
    expect(bar()).toBeNull();
    expect(lit()).toEqual([]);
    expect(document.activeElement).toBe(grid());
    expect(active()).toBe(`${GS}:${NAME}`);
  });

  it('closes from its own button', () => {
    shown();
    look('sands');
    fireEvent.click(button('Close find'));
    expect(bar()).toBeNull();
    expect(lit()).toEqual([]);
  });
});

describe('The columns to look in', () => {
  it('start with every column shown ticked and every hidden column unticked, and say how many are ticked', () => {
    shown();
    select(DC, GRADE);
    fireEvent.click(screen.getByRole('button', { name: 'Hide column' }));
    open();
    expect(columnsButton().textContent).toBe('Columns7 of 8');
    expect(columnList()).toBeNull();
    fireEvent.click(columnsButton());
    expect(ticked()).toEqual(['Code', 'Season', 'Name', 'Price', 'Open', 'Details', 'Tags']);
    expect([column('All').checked, column('All').indeterminate]).toEqual([false, true]);
  });

  it('take several columns at once', () => {
    shown();
    look('a');
    lookIn('Grade', 'Tags');
    expect(columnsButton().textContent).toBe('Columns2 of 8');
    expect(lit()).toEqual([`${DC}:${GRADE}`, `${DC}:${TAGS}`, `${PR}:${GRADE}`, `${RP}:${TAGS}`]);
  });

  it('tick every column, or none, from All', () => {
    shown();
    look('sands');
    fireEvent.click(columnsButton());
    fireEvent.click(column('All'));
    expect([ticked(), count()]).toEqual([[], '0 of 0']);
    expect(button('Replace all').disabled).toBe(true);
    fireEvent.click(column('All'));
    expect([ticked().length, count()]).toEqual([9, '0 of 3']);
  });

  it('untick a column when she hides it, and tick it when it is shown again', () => {
    shown();
    look('sands');
    select(DC, TAGS);
    fireEvent.click(screen.getByRole('button', { name: 'Hide column' }));
    expect([heading('Tags'), count(), columnsButton().textContent]).toEqual([null, '0 of 2', 'Columns7 of 8']);
    fireEvent.click(screen.getByRole('button', { name: 'Show 1 hidden' }));
    expect([count(), columnsButton().textContent]).toEqual(['0 of 3', 'Columns8 of 8']);
  });

  it('open with Alt and the down arrow on her first tick box, move with the arrows, and close with Escape while find stays open', () => {
    shown();
    look('sands');
    expect(fireEvent.keyDown(findBox(), { key: 'ArrowDown', altKey: true })).toBe(false);
    expect(document.activeElement).toBe(column('All'));
    fireEvent.keyDown(column('All'), { key: 'ArrowDown' });
    expect(document.activeElement).toBe(column('Code'));
    fireEvent.keyDown(column('Code'), { key: 'ArrowUp' });
    fireEvent.keyDown(column('All'), { key: 'ArrowUp' });
    expect(document.activeElement).toBe(column('Tags'));
    fireEvent.keyDown(column('Tags'), { key: 'Escape' });
    expect(columnList()).toBeNull();
    expect(bar()).not.toBeNull();
  });

  it('start again from the columns shown each time find is opened', () => {
    shown();
    look('sands');
    lookIn('Name');
    fireEvent.click(button('Close find'));
    open();
    expect(columnsButton().textContent).toBe('Columns8 of 8');
  });
});

describe('Match case', () => {
  it('starts on, and finds only text in the case she typed', () => {
    shown();
    open();
    expect(matchCase().checked).toBe(true);
    fireEvent.input(findBox(), { target: { value: 'sands' } });
    expect([count(), lit()]).toEqual(['0 of 1', [`${RP}:${TAGS}`]]);
    fireEvent.input(findBox(), { target: { value: 'Sands' } });
    expect(lit()).toEqual([`${GS}:${NAME}`, `${PR}:${NAME}`]);
  });

  it('finds text in any case when she turns it off', () => {
    shown();
    open();
    fireEvent.input(findBox(), { target: { value: 'sands' } });
    fireEvent.click(matchCase());
    expect(count()).toBe('0 of 3');
  });

  it('turns off and on with Alt and C from anywhere in the bar', () => {
    shown();
    open();
    expect(fireEvent.keyDown(findBox(), { key: 'c', altKey: true })).toBe(false);
    expect(matchCase().checked).toBe(false);
    fireEvent.keyDown(replaceBox(), { key: 'c', altKey: true });
    expect(matchCase().checked).toBe(true);
  });

  it('holds for an enum column as for any other', () => {
    shown();
    open();
    fireEvent.input(findBox(), { target: { value: 'b' } });
    lookIn('Grade');
    expect(count()).toBe('0 of 0');
    fireEvent.click(matchCase());
    expect(lit()).toEqual([`${GS}:${GRADE}`]);
  });

  it('replaces only the occurrences in the case she typed', () => {
    const sheet = shown([...PARKS, { Code: 'SS', Season: 2026, Name: 'Sands by the sands', Grade: 'A' }]);
    open();
    fireEvent.input(findBox(), { target: { value: 'Sands' } });
    fireEvent.input(replaceBox(), { target: { value: 'Bay' } });
    fireEvent.click(button('Replace all'));
    expect([sheet.value(GS, NAME), sheet.value(4, NAME), sheet.value(RP, TAGS)]).toEqual(['Golden Bay', 'Bay by the sands', '{sands}']);
  });
});

describe('A regular expression', () => {
  const kind = () => inBar().getByRole('combobox', { name: 'Find as' }) as HTMLSelectElement;
  const asPattern = () => fireEvent.change(kind(), { target: { value: 'regex' } });
  const kinds = () => [...kind().options].map((option) => option.textContent);

  it('is offered beside plain text, which find starts with each time it is opened', () => {
    shown();
    open();
    expect([kinds(), kind().value]).toEqual([['Text', 'Regular expression'], 'text']);
    asPattern();
    fireEvent.keyDown(findBox(), { key: 'Escape' });
    open();
    expect(kind().value).toBe('text');
  });

  it('reads what she has already typed as a pattern as soon as she chooses it, and as text again when she goes back', () => {
    shown();
    open();
    fireEvent.input(findBox(), { target: { value: '^(Golden|Rockley)' } });
    expect([count(), lit()]).toEqual(['0 of 0', []]);
    asPattern();
    expect([count(), lit()]).toEqual(['0 of 2', [`${GS}:${NAME}`, `${RP}:${NAME}`]]);
    fireEvent.change(kind(), { target: { value: 'text' } });
    expect([count(), lit()]).toEqual(['0 of 0', []]);
  });

  it('follows Match case', () => {
    shown();
    open();
    asPattern();
    fireEvent.input(findBox(), { target: { value: 's[a-z]+s' } });
    expect(lit()).toEqual([`${RP}:${TAGS}`]);
    fireEvent.click(matchCase());
    expect(lit()).toEqual([`${GS}:${NAME}`, `${PR}:${NAME}`, `${RP}:${TAGS}`]);
  });

  it('turns on and off with Alt and R from anywhere in the bar', () => {
    shown();
    open();
    expect(fireEvent.keyDown(findBox(), { key: 'r', altKey: true })).toBe(false);
    expect(kind().value).toBe('regex');
    fireEvent.keyDown(replaceBox(), { key: 'r', altKey: true });
    expect(kind().value).toBe('text');
    fireEvent.keyDown(kind(), { key: 'r', altKey: true });
    expect(kind().value).toBe('regex');
  });

  it('marks the find box when the pattern cannot be read, finds nothing and has nothing to replace', () => {
    const sheet = shown();
    open();
    asPattern();
    fireEvent.input(findBox(), { target: { value: '(sands' } });
    fireEvent.input(replaceBox(), { target: { value: 'Bay' } });
    expect(findBox().getAttribute('aria-invalid')).toBe('true');
    expect([count(), lit()]).toEqual(['0 of 0', []]);
    expect([button('Replace').disabled, button('Replace all').disabled, button('Next match').disabled]).toEqual([true, true, true]);
    next();
    fireEvent.keyDown(replaceBox(), { key: 'Enter' });
    expect([active(), sheet.canUndo]).toEqual([`${DC}:${CODE}`, false]);
    fireEvent.input(findBox(), { target: { value: '(sands)' } });
    expect(findBox().hasAttribute('aria-invalid')).toBe(false);
    expect(count()).toBe('0 of 1');
  });

  it('never marks the find box for plain text, or for no text', () => {
    shown();
    open();
    fireEvent.input(findBox(), { target: { value: '(sands' } });
    expect(findBox().hasAttribute('aria-invalid')).toBe(false);
    asPattern();
    fireEvent.input(findBox(), { target: { value: '' } });
    expect([findBox().hasAttribute('aria-invalid'), count()]).toEqual([false, '']);
  });

  it('counts no cell for a pattern that matches nothing at all', () => {
    shown();
    open();
    asPattern();
    fireEvent.input(findBox(), { target: { value: '^' } });
    expect([count(), lit(), button('Replace all').disabled, findBox().hasAttribute('aria-invalid')]).toEqual(['0 of 0', [], true, false]);
  });

  it('marks the find box when the pattern has taken too long over the sheet, and finds nothing', () => {
    shown();
    open();
    asPattern();
    let now = 0;
    const clock = vi.spyOn(performance, 'now').mockImplementation(() => (now += 3000));
    fireEvent.input(findBox(), { target: { value: 'sands' } });
    clock.mockRestore();
    expect([findBox().getAttribute('aria-invalid'), count(), lit(), button('Replace all').disabled]).toEqual(['true', '0 of 0', [], true]);
    fireEvent.input(findBox(), { target: { value: 'sand' } });
    expect([findBox().hasAttribute('aria-invalid'), count()]).toEqual([false, '0 of 1']);
  });

  it('replaces the match she is on with what the pattern captured, and goes to the next', () => {
    const sheet = shown();
    open();
    asPattern();
    lookIn('Name');
    fireEvent.input(findBox(), { target: { value: '^(\\w+) (\\w+)$' } });
    fireEvent.input(replaceBox(), { target: { value: '$2, $1' } });
    next();
    fireEvent.click(button('Replace'));
    expect([sheet.value(DC, NAME), sheet.value(GS, NAME), active()]).toEqual(['Cliffs, Devon', 'Golden Sands', `${GS}:${NAME}`]);
  });

  it('replaces every match with what the pattern captured in each, in one step', () => {
    const sheet = shown();
    open();
    asPattern();
    lookIn('Name');
    fireEvent.input(findBox(), { target: { value: '^(\\w+) (\\w+)$' } });
    fireEvent.input(replaceBox(), { target: { value: '$2, $1' } });
    fireEvent.click(button('Replace all'));
    expect([sheet.value(DC, NAME), sheet.value(GS, NAME), sheet.value(RP, NAME), replaced()]).toEqual(['Cliffs, Devon', 'Sands, Golden', 'Park, Rockley', undefined]);
    sheet.undo();
    expect([sheet.value(DC, NAME), sheet.canUndo]).toEqual(['Devon Cliffs', false]);
  });

  it('writes a dollar and a digit as they are typed when she replaces plain text', () => {
    const sheet = shown();
    open();
    fireEvent.input(findBox(), { target: { value: 'Golden' } });
    fireEvent.input(replaceBox(), { target: { value: '$& $1' } });
    fireEvent.click(button('Replace all'));
    expect(sheet.value(GS, NAME)).toBe('$& $1 Sands');
  });
});

describe('Replace', () => {
  it('goes to the first match when she is not on one, and changes nothing', () => {
    const sheet = shown();
    look('sands', 'Bay');
    fireEvent.click(button('Replace'));
    expect(active()).toBe(`${GS}:${NAME}`);
    expect(sheet.canUndo).toBe(false);
  });

  it('changes the match she is on and goes to the next', () => {
    const sheet = shown();
    look('sands', 'Bay');
    next();
    fireEvent.click(button('Replace'));
    expect(sheet.value(GS, NAME)).toBe('Golden Bay');
    expect([active(), count()]).toEqual([`${PR}:${NAME}`, '1 of 2']);
    expect(replaced()).toBeUndefined();
  });

  it('replaces with Return in the box for the replacement, one undo step each', () => {
    const sheet = shown();
    look('sands', 'Bay');
    next();
    fireEvent.keyDown(replaceBox(), { key: 'Enter' });
    fireEvent.keyDown(replaceBox(), { key: 'Enter' });
    expect([sheet.value(GS, NAME), sheet.value(PR, NAME), sheet.value(RP, TAGS)]).toEqual(['Golden Bay', 'Primrose Valley (Bay)', '{sands}']);
    fireEvent.click(tool('Undo'));
    expect([sheet.value(GS, NAME), sheet.value(PR, NAME)]).toEqual(['Golden Bay', 'Primrose Valley (Sands)']);
  });

  it('moves on from a replacement that still holds the text she is looking for', () => {
    const sheet = shown();
    look('sands', 'Sands Bay');
    next();
    fireEvent.click(button('Replace'));
    expect(sheet.value(GS, NAME)).toBe('Golden Sands Bay');
    expect([active(), count()]).toEqual([`${PR}:${NAME}`, '2 of 3']);
  });

  it('skips the key of a row in force, counts it and moves on', () => {
    const sheet = shown();
    look('gs', 'XX');
    next();
    fireEvent.click(button('Replace'));
    expect(sheet.value(GS, CODE)).toBe('GS');
    expect(replaced()).toBe('0 of 1 cell replaced');
  });

  it('moves on to the next row when the row she replaced in is no longer among the changed rows', () => {
    const sheet = shown();
    sheet.edit([
      { row: GS, column: NAME, value: 'Golden Bay' },
      { row: RP, column: NAME, value: 'Rockley Bay' },
    ]);
    changedOnly();
    look('bay', 'Sands');
    next();
    expect(active()).toBe(`0:${NAME}`);
    fireEvent.click(button('Replace'));
    expect(sheet.value(GS, NAME)).toBe('Golden Sands');
    expect(sheet.changedRows()).toEqual([RP]);
    expect([active(), count()]).toEqual([`0:${NAME}`, '1 of 1']);
  });
});

describe('Replace all', () => {
  it('changes every match in one step that one undo reverses', () => {
    const sheet = shown();
    look('sands', 'Bay');
    fireEvent.click(button('Replace all'));
    expect([sheet.value(GS, NAME), sheet.value(PR, NAME), sheet.value(RP, TAGS)]).toEqual(['Golden Bay', 'Primrose Valley (Bay)', '{Bay}']);
    expect([count(), lit(), replaced()]).toEqual(['0 of 0', [], undefined]);
    fireEvent.click(tool('Undo'));
    expect([sheet.value(GS, NAME), sheet.value(PR, NAME), sheet.value(RP, TAGS)]).toEqual(['Golden Sands', 'Primrose Valley (Sands)', '{sands}']);
    expect(sheet.canUndo).toBe(false);
  });

  it('skips keys of rows in force and deleted rows, and counts the cells it changed', () => {
    const sheet = shown();
    sheet.deleteRows([PR]);
    look('s', 'z');
    fireEvent.click(button('Replace all'));
    expect(replaced()).toBe('4 of 6 cells replaced');
    expect([sheet.value(GS, CODE), sheet.value(PR, NAME), sheet.value(GS, NAME)]).toEqual(['GS', 'Primrose Valley (Sands)', 'Golden zandz']);
  });

  it('is refused for a cell whose enum does not list the new value, and counts it', () => {
    const sheet = shown();
    select(DC, GRADE);
    look('b', 'Z');
    lookIn('Grade');
    fireEvent.click(button('Replace all'));
    expect(sheet.value(GS, GRADE)).toBe('B');
    expect(replaced()).toBe('0 of 1 cell replaced');
  });

  it('leaves a cell blank when nothing is left of its value', () => {
    const sheet = shown();
    look('8.00', '');
    fireEvent.click(button('Replace all'));
    expect(sheet.value(GS, PRICE)).toBeNull();
    expect(cell(GS, PRICE).textContent).toBe('');
  });

  it('leaves a hidden column alone', () => {
    const sheet = shown();
    select(DC, TAGS);
    fireEvent.click(screen.getByRole('button', { name: 'Hide column' }));
    select(GS, NAME);
    look('sands', 'Bay');
    fireEvent.click(button('Replace all'));
    expect([sheet.value(GS, NAME), sheet.value(RP, TAGS)]).toEqual(['Golden Bay', '{sands}']);
    expect(heading('Tags')).toBeNull();
  });

  it('changes a hidden column she ticked, which is shown before it is changed', () => {
    const sheet = shown();
    select(DC, TAGS);
    fireEvent.click(screen.getByRole('button', { name: 'Hide column' }));
    select(GS, NAME);
    look('sands', 'Bay');
    fireEvent.click(columnsButton());
    fireEvent.click(column('Tags'));
    expect([heading('Tags') === null, sheet.value(RP, TAGS)]).toEqual([false, '{sands}']);
    fireEvent.click(button('Replace all'));
    expect(sheet.value(RP, TAGS)).toBe('{Bay}');
    expect(active()).toBe(`${GS}:${NAME}`);
  });

  it('changes only the rows shown when she sees changed rows only', () => {
    const sheet = shown();
    sheet.edit([{ row: PR, column: GRADE, value: 'B' }]);
    changedOnly();
    look('sands', 'Bay');
    fireEvent.click(button('Replace all'));
    expect([sheet.value(GS, NAME), sheet.value(PR, NAME), sheet.value(RP, TAGS)]).toEqual(['Golden Sands', 'Primrose Valley (Bay)', '{sands}']);
  });

  it('uses what the sheet holds now, when she presses it straight after an edit', () => {
    const sheet = shown();
    look('sands', 'Bay');
    sheet.edit([{ row: DC, column: NAME, value: 'Devon Sands' }]);
    fireEvent.click(button('Replace all'));
    expect([sheet.value(DC, NAME), sheet.value(GS, NAME)]).toEqual(['Devon Bay', 'Golden Bay']);
  });
});
