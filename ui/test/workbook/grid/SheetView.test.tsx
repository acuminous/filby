import { fireEvent, render, screen, waitFor, within } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';

import type { Document } from '../../../src/types';
import { SheetView } from '../../../src/workbook/grid';
import { Sheet } from '../../../src/workbook/sheet';
import { DETAILS, ENUMS, FIELDS, NAME, PRICE, RECORDS, added, loadedSheet } from '../fixtures';

const PARK = { name: 'Park', version: 1, fields: FIELDS };

function parkSheet(records: Document[] = RECORDS) {
  const sheet = new Sheet({ entity: PARK, enums: ENUMS });
  sheet.append(records);
  sheet.finish();
  return sheet;
}

const many = (count: number): Document[] => Array.from({ length: count }, (_, index) => ({ Code: `P${String(index).padStart(4, '0')}`, Season: 2026, Name: `Park ${index}` }));

const grid = () => screen.getByRole('grid');
const cell = (row: number, column: number) => grid().querySelector(`td[data-r="${row}"][data-c="${column}"]`) as HTMLElement;
const headings = () => within(grid()).getAllByRole('columnheader').flatMap((heading) => (heading.dataset.c === undefined ? [] : [heading.getAttribute('aria-label')]));
const selected = () => [...grid().querySelectorAll('td[aria-selected="true"]')].map((found) => `${(found as HTMLElement).dataset.r}:${(found as HTMLElement).dataset.c}`);
const bar = () => screen.getByRole('status', { name: 'Selected cell' });
const press = (key: string, held: KeyboardEventInit = {}) => fireEvent.keyDown(grid(), { key, ...held });
const rowNumbers = () => [...grid().querySelectorAll('tbody th')].map((found) => found.textContent);
const codes = () => [...grid().querySelectorAll('td[data-c="0"]')].map((found) => found.textContent);

describe('a sheet drawn as a grid', () => {
  it('heads each column with a field of the entity, key columns first', () => {
    render(<SheetView sheet={parkSheet()} />);
    expect(headings()).toEqual(['Code', 'Season', 'Name', 'Grade', 'Price', 'Open', 'Details', 'Tags']);
    expect(within(grid()).getByRole('columnheader', { name: 'Code' }).textContent).toBe('CodeKEY');
    expect(within(grid()).getByRole('columnheader', { name: 'Name' }).textContent).toBe('Name');
  });

  it('is named after its entity', () => {
    render(<SheetView sheet={parkSheet()} />);
    expect(screen.getByRole('grid', { name: 'Park' })).toBeTruthy();
  });

  it('shows the rows in force in grey and a changed value in a dark colour', () => {
    const sheet = parkSheet();
    sheet.edit([{ row: 0, column: NAME, value: 'Devon Cliffs Holiday Park' }]);
    render(<SheetView sheet={sheet} />);
    expect(cell(0, NAME).textContent).toBe('Devon Cliffs Holiday Park');
    expect(cell(0, NAME).classList.contains('typed')).toBe(true);
    expect(cell(0, PRICE).classList.contains('grey')).toBe(true);
    expect(cell(1, NAME).classList.contains('grey')).toBe(true);
  });

  it('leaves a NULL cell blank', () => {
    render(<SheetView sheet={parkSheet()} />);
    expect(cell(2, NAME).textContent).toBe('');
    expect(cell(2, NAME).childElementCount).toBe(0);
  });

  it('shows every line of a cell that holds several, and makes its row as tall as its lines', () => {
    render(<SheetView sheet={parkSheet([{ Code: 'DC', Season: 2026, Name: 'Devon\nCliffs\nHoliday Park' }, { Code: 'GS', Season: 2026, Name: 'Golden Sands' }])} />);
    expect(cell(0, NAME).textContent).toBe('Devon\nCliffs\nHoliday Park');
    expect(cell(0, NAME).closest('tr')?.style.height).toBe('68px');
    expect(cell(1, NAME).closest('tr')?.style.height).toBe('28px');
  });

  it('keeps a JSON value on one line', () => {
    render(<SheetView sheet={parkSheet()} />);
    expect(cell(0, DETAILS).textContent).toBe('{"pool":true,"pitches":3}');
    expect(cell(0, DETAILS).classList.contains('json')).toBe(true);
    expect(cell(0, NAME).classList.contains('json')).toBe(false);
  });

  it('draws only the rows in view, with a few either side and a spacer for the rest', () => {
    render(<SheetView sheet={parkSheet(many(1000))} />);
    expect(rowNumbers()).toEqual(['1', '2', '3', '4', '5', '6', '7', '8', '9']);
    const spacers = [...grid().querySelectorAll<HTMLElement>('tr.spacer')];
    expect(spacers.map((spacer) => spacer.style.height)).toEqual(['0px', `${991 * 28}px`]);
    expect(grid().getAttribute('aria-rowcount')).toBe('1001');
  });

  it('draws no more rows than the window can show, even before anything limits its height', async () => {
    Object.defineProperty(HTMLDivElement.prototype, 'clientHeight', { configurable: true, get: () => 5_000_000 });
    try {
      render(<SheetView sheet={parkSheet(many(1000))} />);
      await waitFor(() => expect(rowNumbers().length).toBeGreaterThan(9));
      expect(rowNumbers().length).toBeLessThanOrEqual(Math.ceil(innerHeight / 28) + 9);
    } finally {
      Reflect.deleteProperty(HTMLDivElement.prototype, 'clientHeight');
    }
  });

  it('draws rows as they are loaded, and redraws a row when it changes', async () => {
    const sheet = new Sheet({ entity: PARK, enums: ENUMS });
    render(<SheetView sheet={sheet} />);
    expect(screen.getByText('0 rows')).toBeTruthy();
    sheet.append(RECORDS);
    sheet.finish();
    expect(await screen.findByText('3 rows')).toBeTruthy();
    sheet.edit([{ row: 0, column: NAME, value: 'Devon\nCliffs' }]);
    await waitFor(() => expect(cell(0, NAME).textContent).toBe('Devon\nCliffs'));
    expect(cell(0, NAME).closest('tr')?.style.height).toBe('48px');
  });
});

describe('selecting with the mouse', () => {
  it('selects a cell, and shows its value in the bar above the sheet', () => {
    render(<SheetView sheet={parkSheet()} />);
    expect(bar().textContent).toBe('DC');
    fireEvent.mouseDown(cell(1, NAME));
    expect(selected()).toEqual(['1:2']);
    expect(bar().textContent).toBe('Golden Sands');
    expect(grid().getAttribute('aria-activedescendant')).toBe(cell(1, NAME).id);
  });

  it('selects a range with Shift', () => {
    render(<SheetView sheet={parkSheet()} />);
    fireEvent.mouseDown(cell(0, 1));
    fireEvent.mouseDown(cell(1, 2), { shiftKey: true });
    expect(selected()).toEqual(['0:1', '0:2', '1:1', '1:2']);
  });

  it('selects a range with a drag, which ends when the button is let go', () => {
    render(<SheetView sheet={parkSheet()} />);
    fireEvent.mouseDown(cell(0, 1));
    fireEvent.mouseOver(cell(1, 2));
    expect(selected()).toEqual(['0:1', '0:2', '1:1', '1:2']);
    fireEvent.mouseUp(window);
    fireEvent.mouseOver(cell(2, 3));
    expect(selected()).toEqual(['0:1', '0:2', '1:1', '1:2']);
  });

  it('selects a whole row from its number', () => {
    render(<SheetView sheet={parkSheet()} />);
    fireEvent.mouseDown(within(grid()).getByRole('rowheader', { name: '2' }));
    expect(selected()).toEqual(['1:0', '1:1', '1:2', '1:3', '1:4', '1:5', '1:6', '1:7']);
  });

  it('selects a whole column from its heading', () => {
    render(<SheetView sheet={parkSheet()} />);
    fireEvent.mouseDown(within(grid()).getByRole('columnheader', { name: 'Name' }));
    expect(selected()).toEqual(['0:2', '1:2', '2:2']);
    fireEvent.mouseDown(within(grid()).getByRole('columnheader', { name: 'Price' }), { shiftKey: true });
    expect(selected()).toHaveLength(9);
  });

  it('selects the whole sheet from the corner', () => {
    render(<SheetView sheet={parkSheet()} />);
    fireEvent.mouseDown(screen.getByRole('button', { name: 'Select all' }));
    expect(selected()).toHaveLength(24);
  });
});

describe('moving with the keyboard', () => {
  it('moves the selected cell, and the bar follows', () => {
    render(<SheetView sheet={parkSheet()} />);
    press('ArrowDown');
    press('ArrowRight');
    press('Tab');
    expect(selected()).toEqual(['1:2']);
    expect(bar().textContent).toBe('Golden Sands');
    press('Enter', { shiftKey: true });
    expect(bar().textContent).toBe('Devon Cliffs');
  });

  it('extends the selection with Shift', () => {
    render(<SheetView sheet={parkSheet()} />);
    press('ArrowDown', { shiftKey: true });
    press('End', { shiftKey: true });
    expect(selected()).toHaveLength(16);
  });

  it('lets Tab leave the grid from the last column, and Shift with Tab from the first', () => {
    render(<SheetView sheet={parkSheet()} />);
    expect(press('Tab', { shiftKey: true })).toBe(true);
    expect(press('Tab')).toBe(false);
    press('End');
    expect(press('Tab')).toBe(true);
    expect(selected()).toEqual(['0:7']);
  });

  it('follows the platform the browser reports for the edge of the data', () => {
    const platform = Object.getOwnPropertyDescriptor(navigator, 'platform');
    try {
      Object.defineProperty(navigator, 'platform', { value: 'MacIntel', configurable: true });
      const { unmount } = render(<SheetView sheet={parkSheet()} />);
      press('ArrowDown', { ctrlKey: true });
      expect(selected()).toEqual(['0:0']);
      press('ArrowDown', { metaKey: true });
      expect(selected()).toEqual(['2:0']);
      unmount();
      Object.defineProperty(navigator, 'platform', { value: 'Win32', configurable: true });
      render(<SheetView sheet={parkSheet()} />);
      press('End', { metaKey: true });
      expect(selected()).toEqual(['0:0']);
      press('End', { ctrlKey: true });
      expect(selected()).toEqual(['2:7']);
    } finally {
      if (platform) Object.defineProperty(navigator, 'platform', platform);
      else Reflect.deleteProperty(navigator, 'platform');
    }
  });

  it('draws the rows around a cell it moves to, however far away', () => {
    Object.defineProperty(navigator, 'platform', { value: 'Win32', configurable: true });
    try {
      render(<SheetView sheet={parkSheet(many(1000))} />);
      press('End', { ctrlKey: true });
      expect(bar().textContent).toBe('');
      press('Home');
      expect(bar().textContent).toBe('P0999');
    } finally {
      Reflect.deleteProperty(navigator, 'platform');
    }
  });
});

describe('the bar above the sheet', () => {
  it('names the field of the selected cell and its type', () => {
    render(<SheetView sheet={parkSheet()} />);
    fireEvent.mouseDown(cell(0, PRICE));
    expect(document.querySelector('.sheet-name')?.textContent).toBe('PriceNUMERIC(10,2)');
    expect(bar().textContent).toBe('10.50');
  });

  it('opens the value in a larger box that cannot be typed in', () => {
    render(<SheetView sheet={parkSheet()} />);
    fireEvent.mouseDown(cell(0, NAME));
    fireEvent.click(screen.getByRole('button', { name: 'Show in a larger box' }));
    const box = screen.getByRole('dialog', { name: /Name/ });
    const text = within(box).getByRole('textbox', { name: 'Name' }) as HTMLTextAreaElement;
    expect(text.value).toBe('Devon Cliffs');
    expect(text.readOnly).toBe(true);
    fireEvent.click(within(box).getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('shows a JSON value formatted in the larger box, for a key or any other read-only cell too', () => {
    render(<SheetView sheet={parkSheet()} />);
    fireEvent.mouseDown(cell(0, DETAILS));
    fireEvent.click(screen.getByRole('button', { name: 'Show in a larger box' }));
    expect((screen.getByRole('textbox', { name: 'Details' }) as HTMLTextAreaElement).value).toBe('{\n  "pool": true,\n  "pitches": 3\n}');
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    fireEvent.mouseDown(cell(0, 0));
    expect((screen.getByRole('button', { name: 'Show in a larger box' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('has nothing to open for a NULL cell', () => {
    render(<SheetView sheet={parkSheet()} />);
    fireEvent.mouseDown(cell(2, NAME));
    expect((screen.getByRole('button', { name: 'Show in a larger box' }) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole('button', { name: 'Show in a larger box' }).title).toBe('Show in a larger box');
  });
});

describe('the bar below the sheet', () => {
  it('counts the rows', () => {
    render(<SheetView sheet={parkSheet()} />);
    expect(screen.getByText('3 rows')).toBeTruthy();
  });

  it('shows changed rows only when asked, and every row again afterwards', () => {
    const sheet = parkSheet();
    sheet.edit([{ row: 1, column: NAME, value: 'Golden Sands Holiday Park' }]);
    sheet.deleteRows([2]);
    render(<SheetView sheet={sheet} />);
    const only = screen.getByRole('switch', { name: 'Changed rows only' }) as HTMLInputElement;
    expect(only.checked).toBe(false);
    fireEvent.click(only);
    expect(codes()).toEqual(['GS', 'PR']);
    expect(screen.getByText('2 rows')).toBeTruthy();
    fireEvent.click(only);
    expect(codes()).toEqual(['DC', 'GS', 'PR']);
  });

  it('keeps the selected row selected when the rows shown change', () => {
    const sheet = parkSheet();
    sheet.edit([{ row: 2, column: NAME, value: 'Primrose Valley' }]);
    render(<SheetView sheet={sheet} />);
    fireEvent.mouseDown(cell(2, NAME));
    fireEvent.click(screen.getByRole('switch', { name: 'Changed rows only' }));
    expect(selected()).toEqual(['0:2']);
    expect(bar().textContent).toBe('Primrose Valley');
  });

  it('puts added rows into key order, and has nothing to order without them', async () => {
    const sheet = parkSheet();
    render(<SheetView sheet={sheet} />);
    const order = screen.getByRole('button', { name: 'Key order' }) as HTMLButtonElement;
    expect(order.disabled).toBe(true);
    added(sheet, 2, { 0: 'EA', 1: '2026' });
    await waitFor(() => expect(codes()).toEqual(['DC', 'GS', 'PR', 'EA']));
    fireEvent.click(screen.getByRole('button', { name: 'Key order' }));
    expect(codes()).toEqual(['DC', 'EA', 'GS', 'PR']);
  });

  it('freezes the key columns unless the switch is turned off', () => {
    render(<SheetView sheet={parkSheet()} />);
    const freeze = screen.getByRole('switch', { name: 'Freeze keys' }) as HTMLInputElement;
    expect(freeze.checked).toBe(true);
    expect([0, 1, 2].map((column) => cell(0, column).classList.contains('frozen'))).toEqual([true, true, false]);
    expect(cell(0, 1).style.left).toBe('212px');
    fireEvent.click(freeze);
    expect([0, 1, 2].map((column) => cell(0, column).classList.contains('frozen'))).toEqual([false, false, false]);
  });

  it('hides the selected columns and brings them back', () => {
    render(<SheetView sheet={parkSheet()} />);
    fireEvent.mouseDown(cell(0, 3));
    fireEvent.mouseDown(cell(0, 4), { shiftKey: true });
    fireEvent.click(screen.getByRole('button', { name: 'Hide 2 columns' }));
    expect(headings()).toEqual(['Code', 'Season', 'Name', 'Open', 'Details', 'Tags']);
    expect(bar().textContent).toBe('true');
    fireEvent.mouseDown(cell(0, 2));
    fireEvent.click(screen.getByRole('button', { name: 'Hide column' }));
    expect(headings()).toEqual(['Code', 'Season', 'Open', 'Details', 'Tags']);
    const show = screen.getByRole('button', { name: 'Show 3 hidden' });
    expect(show.title).toBe('Grade, Price, Name');
    fireEvent.click(show);
    expect(headings()).toEqual(['Code', 'Season', 'Name', 'Grade', 'Price', 'Open', 'Details', 'Tags']);
    expect(screen.queryByRole('button', { name: /hidden/ })).toBeNull();
  });

  it('never hides a key column', () => {
    render(<SheetView sheet={parkSheet()} />);
    fireEvent.mouseDown(cell(0, 0));
    expect((screen.getByRole('button', { name: 'Hide column' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.mouseDown(cell(0, 2), { shiftKey: true });
    fireEvent.click(screen.getByRole('button', { name: 'Hide column' }));
    expect(headings()).toEqual(['Code', 'Season', 'Grade', 'Price', 'Open', 'Details', 'Tags']);
  });

  it('hides whole columns selected from their headings, and offers nothing for whole rows or the whole sheet', () => {
    render(<SheetView sheet={parkSheet()} />);
    fireEvent.mouseDown(within(grid()).getByRole('rowheader', { name: '2' }));
    expect((screen.getByRole('button', { name: 'Hide column' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.mouseDown(screen.getByRole('button', { name: 'Select all' }));
    expect((screen.getByRole('button', { name: 'Hide column' }) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.mouseDown(within(grid()).getByRole('columnheader', { name: 'Season' }));
    fireEvent.mouseDown(within(grid()).getByRole('columnheader', { name: 'Grade' }), { shiftKey: true });
    fireEvent.click(screen.getByRole('button', { name: 'Hide 2 columns' }));
    expect(headings()).toEqual(['Code', 'Season', 'Price', 'Open', 'Details', 'Tags']);
  });

  it('does not let a hidden column make a row taller', () => {
    render(<SheetView sheet={parkSheet([{ Code: 'DC', Season: 2026, Name: 'Devon\nCliffs' }])} />);
    expect(cell(0, 0).closest('tr')?.style.height).toBe('48px');
    fireEvent.mouseDown(cell(0, NAME));
    fireEvent.click(screen.getByRole('button', { name: 'Hide column' }));
    expect(cell(0, 0).closest('tr')?.style.height).toBe('28px');
  });

  it('zooms the sheet in steps from 50% to 200%, and back to 100% from the level', () => {
    render(<SheetView sheet={parkSheet()} />);
    const canvas = document.querySelector('.sheet-canvas') as HTMLElement;
    const zoomIn = screen.getByRole('button', { name: 'Zoom in' }) as HTMLButtonElement;
    const zoomOut = screen.getByRole('button', { name: 'Zoom out' }) as HTMLButtonElement;
    for (const level of ['125%', '150%', '200%']) {
      fireEvent.click(zoomIn);
      expect(screen.getByRole('button', { name: /reset to 100%/ }).textContent).toBe(level);
    }
    expect(canvas.style.zoom).toBe('2');
    expect(zoomIn.disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Zoom 200%, reset to 100%' }));
    expect(canvas.style.zoom).toBe('1');
    for (const level of ['75%', '50%']) {
      fireEvent.click(zoomOut);
      expect(screen.getByRole('button', { name: /reset to 100%/ }).textContent).toBe(level);
    }
    expect(zoomOut.disabled).toBe(true);
  });
});

describe('what the browser keeps for a sheet', () => {
  it('keeps the zoom and the frozen keys of an entity, and uses them when it is opened again', () => {
    const { unmount } = render(<SheetView sheet={parkSheet()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    fireEvent.click(screen.getByRole('switch', { name: 'Freeze keys' }));
    expect(JSON.parse(localStorage.getItem('filby-ui-workbook-view:Park@1') ?? '')).toEqual({ zoom: 125, freeze: false, widths: {} });
    unmount();
    render(<SheetView sheet={parkSheet()} />);
    expect(screen.getByRole('button', { name: 'Zoom 125%, reset to 100%' })).toBeTruthy();
    expect((screen.getByRole('switch', { name: 'Freeze keys' }) as HTMLInputElement).checked).toBe(false);
  });

  it('keeps the hidden columns of a sheet while the workbook is open, and shows every column when the workbook is opened again', () => {
    const sheet = parkSheet();
    const { unmount } = render(<SheetView sheet={sheet} />);
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    fireEvent.mouseDown(cell(0, NAME));
    fireEvent.click(screen.getByRole('button', { name: 'Hide column' }));
    expect(JSON.parse(localStorage.getItem('filby-ui-workbook-view:Park@1') ?? '')).toEqual({ zoom: 125, freeze: true, widths: {} });
    unmount();
    const again = render(<SheetView sheet={sheet} />);
    expect(headings()).not.toContain('Name');
    again.unmount();
    render(<SheetView sheet={parkSheet()} />);
    expect(headings()).toContain('Name');
  });

  it('shows every column of a view stored when hidden columns were kept', () => {
    localStorage.setItem('filby-ui-workbook-view:Park@1', JSON.stringify({ zoom: 125, freeze: true, widths: {}, hidden: ['Name'] }));
    render(<SheetView sheet={parkSheet()} />);
    expect(headings()).toContain('Name');
    expect(screen.getByRole('button', { name: 'Zoom 125%, reset to 100%' })).toBeTruthy();
  });

  it('keeps the width a column is dragged to', () => {
    const { unmount } = render(<SheetView sheet={parkSheet()} />);
    fireEvent.mouseDown(screen.getByRole('button', { name: 'Resize Name' }), { clientX: 500 });
    fireEvent.mouseMove(window, { clientX: 560 });
    expect(grid().querySelectorAll('col')[3]?.style.width).toBe('228px');
    fireEvent.mouseUp(window);
    expect(JSON.parse(localStorage.getItem('filby-ui-workbook-view:Park@1') ?? '').widths).toEqual({ Name: 228 });
    unmount();
    render(<SheetView sheet={parkSheet()} />);
    expect(grid().querySelectorAll('col')[3]?.style.width).toBe('228px');
  });

  it('does not make a column narrower than it can be used at', () => {
    render(<SheetView sheet={parkSheet()} />);
    fireEvent.mouseDown(screen.getByRole('button', { name: 'Resize Name' }), { clientX: 500 });
    fireEvent.mouseMove(window, { clientX: 100 });
    fireEvent.mouseUp(window);
    expect(grid().querySelectorAll('col')[3]?.style.width).toBe('48px');
  });

  it('keeps nothing for a sheet that does not say which entity it is', () => {
    render(<SheetView sheet={loadedSheet()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Zoom in' }));
    expect(screen.getByRole('button', { name: 'Zoom 125%, reset to 100%' })).toBeTruthy();
    expect(localStorage.length).toBe(0);
  });
});
