import { fireEvent, screen, waitFor, within } from '@testing-library/preact';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { add, describeWorkbook, loaded, open, tab } from './workbookScreen';

const USER_ROUTE = '/drivers/filby-in-memory-driver/user';
const TENTH = 30_000;

const grid = () => screen.getByRole('grid');
const cell = (row: number, column: number) => grid().querySelector(`td[data-r="${row}"][data-c="${column}"]`) as HTMLElement;
const editor = () => document.querySelector('.sheet-editor textarea') as HTMLTextAreaElement;

function type(row: number, column: number, text: string) {
  fireEvent.mouseDown(cell(row, column));
  fireEvent.keyDown(grid(), { key: text.charAt(0) });
  fireEvent.input(editor(), { target: { value: text } });
  fireEvent.keyDown(editor(), { key: 'Enter' });
}

async function opened(name: string, setup: Parameters<typeof open>[0] = {}) {
  const browser = await open(setup);
  await describeWorkbook();
  add(name);
  await loaded(name);
  await screen.findByRole('grid', { name });
  return browser;
}

describe('typing in a tab of the workbook', () => {
  it('marks the tab as changed, and removes the mark when the value in force is typed back', async () => {
    await opened('Park');
    type(0, 1, 'Sandy Bay');
    await waitFor(() => expect(within(tab('Park')).getByRole('img', { name: 'Has changes' })).toBeTruthy());
    type(0, 1, 'Park 1');
    await waitFor(() => expect(within(tab('Park')).queryByRole('img', { name: 'Has changes' })).toBeNull());
  });

  it('asks before the tab is removed, and counts the rows that were changed', async () => {
    await opened('Park');
    type(0, 1, 'Sandy Bay');
    type(1, 1, 'Golden Sands');
    fireEvent.mouseDown(cell(2, 1));
    fireEvent.keyDown(grid(), { key: 'Delete' });
    fireEvent.click(screen.getByRole('button', { name: 'Remove Park' }));
    expect(screen.getByRole('dialog').querySelector('.line')?.textContent).toBe('Do you really want to remove Park from the workbook? You will lose changes to 3 rows.');
  });
});

describe('a session while the Workbook is open', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('is kept alive by a request for the user in each tenth of the idle timeout in which she did something', async () => {
    const timers = vi.spyOn(globalThis, 'setInterval');
    const { sent } = await opened('Park', { idleTimeout: '5m' });
    const asked = () => sent.filter(({ method, path }) => method === 'GET' && path === USER_ROUTE).length;
    const [tick] = timers.mock.calls.find(([, delay]) => delay === TENTH) ?? [];
    expect(tick).toBeTypeOf('function');
    const before = asked();
    vi.useFakeTimers({ toFake: ['Date'] });
    type(0, 1, 'Sandy Bay');
    vi.advanceTimersByTime(TENTH);
    (tick as () => void)();
    expect(asked()).toBe(before + 1);
    vi.advanceTimersByTime(TENTH);
    (tick as () => void)();
    expect(asked()).toBe(before + 1);
  });
});
