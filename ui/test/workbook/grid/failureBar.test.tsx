import { act, fireEvent, render, screen, within } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';

import { type Check, SheetView } from '../../../src/workbook/grid';
import { keepHidden } from '../../../src/workbook/grid/hiding';
import { Sheet } from '../../../src/workbook/sheet';
import { CODE, ENUMS, FIELDS, GRADE, NAME, PRICE, SEASON } from '../fixtures';

const PARK = { name: 'Park', version: 1, fields: FIELDS };
const [DC, GS, PR, RP] = [0, 1, 2, 3];
const PARKS = [
  { Code: 'DC', Season: 2026, Name: 'Devon Cliffs', Grade: 'A', Price: '10.50' },
  { Code: 'GS', Season: 2026, Name: 'Golden Sands', Grade: 'B', Price: '8.00' },
  { Code: 'PR', Season: 2026, Name: 'Primrose Valley', Grade: 'A' },
  { Code: 'RP', Season: 2026, Name: 'Rockley Park', Grade: 'C' },
];
const NOT_A_NUMBER = { kind: 'check', message: "Price 'dear' is not a valid number." } as const;
const TOO_LONG = { kind: 'check', message: 'value too long for type character varying(10)' } as const;
const ORDER = { kind: 'check', message: "This row fails the check 'park_season_order'." } as const;

function loaded() {
  localStorage.clear();
  const sheet = new Sheet({ entity: PARK, enums: ENUMS });
  sheet.append(PARKS);
  sheet.finish();
  return sheet;
}

function shown(check?: Check, sheet = loaded()) {
  const view = render(<SheetView sheet={sheet} {...(check && { check })} />);
  return { sheet, again: (next?: Check) => view.rerender(<SheetView sheet={sheet} {...(next && { check: next })} />), away: () => view.unmount() };
}

const grid = () => screen.getByRole('grid');
const cell = (row: number, column: number) => grid().querySelector(`td[data-r="${row}"][data-c="${column}"]`) as HTMLElement;
const number = (row: number) => grid().querySelector(`tbody th[data-r="${row}"]`) as HTMLElement;
const heading = (name: string) => within(grid()).queryByRole('columnheader', { name });
const active = () => {
  const found = grid().querySelector('td.active') as HTMLElement;
  return `${found.dataset.r}:${found.dataset.c}`;
};
const select = (row: number, column: number) => fireEvent.mouseDown(cell(row, column));
const tool = (name: string) => within(screen.getByRole('toolbar', { name: 'Edit' })).queryByRole('button', { name }) as HTMLButtonElement;
const box = () => screen.queryByRole('group', { name: 'Failures' });
const count = () => within(box() as HTMLElement).getByRole('status', { name: 'Failing' }).textContent;
const message = () => within(box() as HTMLElement).getByRole('status', { name: 'Failure' }).textContent;
const arrow = (name: string) => within(box() as HTMLElement).getByRole('button', { name }) as HTMLButtonElement;
const editor = () => document.querySelector('.sheet-editor textarea') as HTMLTextAreaElement;
const paste = (text: string) => {
  const event = new Event('paste', { bubbles: true, cancelable: true });
  Object.assign(event, { clipboardData: { types: ['text/plain'], getData: () => text, setData: () => {} } });
  act(() => {
    grid().focus();
    document.dispatchEvent(event);
  });
};

function type(row: number, column: number, text: string) {
  select(row, column);
  fireEvent.keyDown(grid(), { key: text.charAt(0) });
  fireEvent.input(editor(), { target: { value: text } });
  fireEvent.keyDown(editor(), { key: 'Enter' });
}

describe('the failures box', () => {
  it('is not shown while nothing fails', () => {
    shown();
    expect(box()).toBeNull();
  });

  it('sits between the find bar and the bar above the sheet', () => {
    const { sheet } = shown();
    act(() => void sheet.mark([{ row: GS, column: NAME, failure: TOO_LONG }]));
    fireEvent.keyDown(grid(), { key: 'f', ctrlKey: true });
    const order = [...(document.querySelector('.sheet-view') as HTMLElement).children].map((child) => child.className.split(' ')[0]);
    expect(order.slice(0, 4)).toEqual(['sheet-tools', 'sheet-find', 'sheet-failures', 'sheet-bar']);
  });

  it('gives the number of failures, and the message of the cell she is on', () => {
    const { sheet } = shown();
    act(() => {
      sheet.mark([
        { row: GS, column: NAME, failure: TOO_LONG },
        { row: PR, column: PRICE, failure: NOT_A_NUMBER },
      ]);
    });
    select(DC, NAME);
    expect(count()).toBe('2 failures');
    expect(message()).toBe('');
    select(PR, PRICE);
    expect(count()).toBe('2 of 2');
    expect(message()).toBe("Price 'dear' is not a valid number.");
    expect(cell(PR, PRICE).getAttribute('aria-invalid')).toBe('true');
    expect(cell(GS, NAME).className).toContain('failing');
  });

  it('shows a value pasted outside the list of an enum, without a Check', () => {
    shown();
    select(GS, GRADE);
    paste('Z');
    expect(count()).toBe('1 of 1');
    expect(message()).toBe("Grade 'Z' is not one of A, B, C.");
  });

  it('shows a duplicate key on each of its cells, without a Check', () => {
    shown();
    select(DC, NAME);
    fireEvent.click(tool('Copy row'));
    select(DC, CODE);
    expect(count()).toBe('1 of 4');
    expect(message()).toBe("Code 'DC' with Season '2026' is in more than one row of this change set.");
    select(1, SEASON);
    expect(count()).toBe('4 of 4');
  });

  it('shows why a typed value outside the list of an enum was refused, until she types again', () => {
    shown();
    type(GS, GRADE, 'Z');
    expect(editor().getAttribute('aria-invalid')).toBe('true');
    expect(message()).toBe("Grade 'Z' is not one of A, B, C.");
    expect(within(box() as HTMLElement).queryByRole('status', { name: 'Failing' })).toBeNull();
    expect(within(box() as HTMLElement).queryByRole('button')).toBeNull();
    fireEvent.input(editor(), { target: { value: 'B' } });
    expect(box()).toBeNull();
    type(GS, GRADE, 'Z');
    fireEvent.keyDown(editor(), { key: 'Escape' });
    expect(box()).toBeNull();
  });

  it('marks a row that fails as a whole, and gives its message on any cell of it that has no failure of its own', () => {
    const { sheet } = shown();
    act(() => {
      sheet.mark([
        { row: GS, failure: ORDER },
        { row: GS, column: PRICE, failure: NOT_A_NUMBER },
      ]);
    });
    expect(number(GS).getAttribute('aria-invalid')).toBe('true');
    expect(number(GS).className).toContain('failing');
    expect(number(DC).getAttribute('aria-invalid')).toBeNull();
    select(GS, NAME);
    expect(message()).toBe("This row fails the check 'park_season_order'.");
    expect(count()).toBe('2 of 2');
    select(GS, PRICE);
    expect(message()).toBe("Price 'dear' is not a valid number.");
    fireEvent.mouseDown(number(GS));
    expect(message()).toBe("This row fails the check 'park_season_order'.");
  });

  it('links the message of a failure that names a check to the design it is given', () => {
    const sheet = loaded();
    render(<SheetView sheet={sheet} design="/parks-development/entities/Park/1/design" />);
    act(() => void sheet.mark([{ row: GS, failure: { ...ORDER, check: 'park_season_order' } }]));
    select(GS, NAME);
    const link = within(box() as HTMLElement).getByRole('link');
    expect(link.getAttribute('href')).toBe('/parks-development/entities/Park/1/design');
    expect(link.textContent).toBe("This row fails the check 'park_season_order'.");
    expect(message()).toBe("This row fails the check 'park_season_order'.");
  });

  it('does not link the message of a failure that names no check', () => {
    const sheet = loaded();
    render(<SheetView sheet={sheet} design="/parks-development/entities/Park/1/design" />);
    act(() => void sheet.mark([{ row: GS, failure: ORDER }]));
    select(GS, NAME);
    expect(message()).toBe("This row fails the check 'park_season_order'.");
    expect(within(box() as HTMLElement).queryByRole('link')).toBeNull();
  });

  it('removes the mark of a cell she corrects, and goes when nothing fails', () => {
    const { sheet } = shown();
    act(() => {
      sheet.mark([
        { row: GS, column: PRICE, failure: NOT_A_NUMBER },
        { row: PR, failure: ORDER },
      ]);
    });
    type(GS, PRICE, '9');
    expect(cell(GS, PRICE).getAttribute('aria-invalid')).toBeNull();
    select(DC, NAME);
    expect(count()).toBe('1 failure');
    type(PR, NAME, 'Primrose');
    expect(number(PR).getAttribute('aria-invalid')).toBeNull();
    expect(box()).toBeNull();
  });
});

describe('stepping through the failures', () => {
  function failing() {
    const made = shown();
    act(() => {
      made.sheet.mark([
        { row: DC, column: NAME, failure: TOO_LONG },
        { row: GS, failure: ORDER },
        { row: RP, column: PRICE, failure: NOT_A_NUMBER },
      ]);
    });
    return made;
  }

  it('goes to the next and the one before, and round from the last to the first', () => {
    failing();
    select(PR, GRADE);
    fireEvent.click(arrow('Next failure'));
    expect(active()).toBe(`${RP}:${PRICE}`);
    expect(count()).toBe('3 of 3');
    fireEvent.click(arrow('Next failure'));
    expect(active()).toBe(`${DC}:${NAME}`);
    expect(message()).toBe('value too long for type character varying(10)');
    fireEvent.click(arrow('Previous failure'));
    expect(active()).toBe(`${RP}:${PRICE}`);
  });

  it('selects the whole row for a failure of a row', () => {
    failing();
    select(DC, NAME);
    fireEvent.click(arrow('Next failure'));
    expect(count()).toBe('2 of 3');
    expect(message()).toBe("This row fails the check 'park_season_order'.");
    expect([...grid().querySelectorAll(`td[data-r="${GS}"]`)].every((each) => each.getAttribute('aria-selected') === 'true')).toBe(true);
    fireEvent.click(arrow('Next failure'));
    expect(active()).toBe(`${RP}:${PRICE}`);
  });

  it('brings back a column she has hidden since, to show a failure in it', () => {
    failing();
    select(DC, PRICE);
    fireEvent.click(screen.getByRole('button', { name: 'Hide column' }));
    expect(heading('Price')).toBeNull();
    expect(count()).toBe('3 failures');
    fireEvent.click(arrow('Next failure'));
    expect(heading('Price')).toBeNull();
    fireEvent.click(arrow('Next failure'));
    expect(heading('Price')).not.toBeNull();
    expect(active()).toBe(`${RP}:${PRICE}`);
    expect(message()).toBe("Price 'dear' is not a valid number.");
  });

  it('shows every row again to reach a failure in a row that has not changed', () => {
    const { sheet } = shown();
    type(GS, NAME, 'Sands');
    act(() => void sheet.mark([{ row: RP, column: PRICE, failure: NOT_A_NUMBER }]));
    fireEvent.click(screen.getByRole('switch', { name: 'Changed rows only' }));
    expect(grid().getAttribute('aria-rowcount')).toBe('2');
    fireEvent.click(arrow('Next failure'));
    expect(grid().getAttribute('aria-rowcount')).toBe('5');
    expect(active()).toBe(`${RP}:${PRICE}`);
  });
});

describe('Check', () => {
  it('is not offered to a sheet that is given no way to check', () => {
    shown();
    expect(tool('Check')).toBeNull();
  });

  it('keeps what she is typing, and then checks', () => {
    const run = vi.fn();
    const { sheet } = shown({ run });
    select(GS, NAME);
    fireEvent.keyDown(grid(), { key: 'S' });
    fireEvent.input(editor(), { target: { value: 'Sands' } });
    fireEvent.click(tool('Check'));
    expect(sheet.value(GS, NAME)).toBe('Sands');
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('cannot be asked for again while it is checking', () => {
    const run = vi.fn();
    shown({ run, state: { status: 'checking' } });
    expect(tool('Check').disabled).toBe(true);
    expect(tool('Check').getAttribute('aria-busy')).toBe('true');
  });

  it('reports no failures until the sheet next changes', () => {
    const sheet = loaded();
    shown({ run: vi.fn(), state: { status: 'passed', version: sheet.version } }, sheet);
    expect(screen.getByRole('status', { name: 'Checked' }).textContent).toBe('0 failures');
    expect(box()).toBeNull();
    type(GS, NAME, 'Sands');
    expect(screen.queryByRole('status', { name: 'Checked' })).toBeNull();
  });

  it('shows a request that failed as an error where the box goes, and marks no cell, until the sheet next changes', () => {
    const sheet = loaded();
    shown({ run: vi.fn(), state: { status: 'failed', error: new Error("Server 'Park DB (Staging)' could not be reached"), version: sheet.version } }, sheet);
    const alert = screen.getByRole('alert');
    expect(alert.textContent).toBe("Server 'Park DB (Staging)' could not be reached");
    expect(alert.className).toBe('notice error');
    expect(alert.parentElement?.nextElementSibling?.className).toBe('sheet-bar');
    expect(box()).toBeNull();
    expect(grid().querySelector('[aria-invalid]')).toBeNull();
    type(GS, NAME, 'Sands');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('brings back each hidden column that has a failure, and goes to the first failure', () => {
    localStorage.clear();
    const sheet = loaded();
    keepHidden(sheet, ['Price', 'Grade', 'Open']);
    render(<SheetView sheet={sheet} check={{ run: vi.fn() }} />);
    select(RP, NAME);
    act(() => {
      sheet.mark([
        { row: GS, column: PRICE, failure: NOT_A_NUMBER },
        { row: PR, column: GRADE, failure: TOO_LONG },
      ]);
    });
    expect(heading('Price')).not.toBeNull();
    expect(heading('Grade')).not.toBeNull();
    expect(heading('Open')).toBeNull();
    expect(count()).toBe('1 of 2');
    expect(message()).toBe("Price 'dear' is not a valid number.");
    expect(screen.getByRole('button', { name: 'Show 1 hidden' }).title).toBe('Open');
  });

  it('brings the columns back for a sheet that was checked while it was not on screen, once', () => {
    localStorage.clear();
    const sheet = loaded();
    keepHidden(sheet, ['Price']);
    sheet.mark([{ row: GS, column: PRICE, failure: NOT_A_NUMBER }]);
    const first = render(<SheetView sheet={sheet} check={{ run: vi.fn() }} />);
    expect(heading('Price')).not.toBeNull();
    expect(active()).toBe(`${GS}:${PRICE}`);
    select(RP, NAME);
    first.unmount();
    render(<SheetView sheet={sheet} check={{ run: vi.fn() }} />);
    expect(count()).toBe('1 failure');
    expect(active()).toBe(`${DC}:${CODE}`);
  });

  it('leaves her where she is typing when the answer comes', () => {
    const { sheet } = shown({ run: vi.fn() });
    select(RP, NAME);
    fireEvent.keyDown(grid(), { key: 'R' });
    fireEvent.input(editor(), { target: { value: 'Rock' } });
    act(() => void sheet.mark([{ row: GS, column: PRICE, failure: NOT_A_NUMBER }]));
    expect(active()).toBe(`${RP}:${NAME}`);
    expect(editor().value).toBe('Rock');
    expect(count()).toBe('1 failure');
  });
});
