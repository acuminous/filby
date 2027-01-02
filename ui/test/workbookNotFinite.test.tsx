import { fireEvent, screen, waitFor, within } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';

import { entity, field, touching } from './fixtures';
import { type Park, type Preprocess, add, answer, describeWorkbook, loaded, open, sheetOf, tab } from './workbookScreen';

const AUTHOR = ['READ_CHANGES', 'READ_DRAFTS', 'CREATE_DRAFT', 'PROPOSE_DRAFT'];
const NOT_FINITE = "Value 'NaN' is not a finite value, which a REAL field needs";
const GAUGE: Park = {
  declaration: entity({ name: 'Gauge', fields: [field('code', 'TEXT', { key: true }), field('level', 'REAL', { nullable: true }), field('name')] }),
  changeSets: [touching({ id: 3, effective: '2024-10-01T00:00:00.000Z' })],
  rows: () => [
    { code: 'G001', level: 1.5, name: 'Weir' },
    { code: 'G002', level: 'NaN', name: 'Lock' },
  ],
};

const grid = () => screen.getByRole('grid');
const cell = (row: number, column: number) => grid().querySelector(`td[data-r="${row}"][data-c="${column}"]`) as HTMLElement;
const failures = () => screen.queryByRole('group', { name: 'Failures' });
const count = () => within(failures() as HTMLElement).getByRole('status', { name: 'Failing' }).textContent;
const message = () => within(failures() as HTMLElement).getByRole('status', { name: 'Failure' }).textContent;
const marker = (name: string) => within(tab(name)).queryByRole('img')?.getAttribute('aria-label');
const creator = () => screen.getByRole('button', { name: 'Create change set' }) as HTMLButtonElement;
const dialogue = () => document.querySelector('dialog.workbook-create') as HTMLDialogElement | null;

function written(controller: Awaited<ReturnType<typeof open>>['controller']) {
  return controller.state().servers[0]?.drafts[0]?.files?.['migrations/0001.2027-prices.gauge.csv'];
}

async function opened(preprocess: Preprocess = () => answer({ failures: [] })) {
  const browser = await open({ access: AUTHOR, entities: [GAUGE], preprocess });
  await describeWorkbook();
  add('Gauge');
  await loaded('Gauge');
  await screen.findByRole('grid', { name: 'Gauge' });
  return { ...browser, sheet: sheetOf(browser.workbook(), 'Gauge') };
}

async function create() {
  await waitFor(() => expect(creator().disabled).toBe(false));
  fireEvent.click(creator());
}

describe('a workbook whose entity holds a value in force that is not finite', () => {
  it('opens the entity, shows the value and counts it as a failure before she touches it', async () => {
    await opened();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(cell(1, 1).textContent).toBe('NaN');
    expect(cell(1, 1).getAttribute('aria-invalid')).toBe('true');
    expect(cell(0, 1).getAttribute('aria-invalid')).toBeNull();
    expect(count()).toBe('1 failure');
    await waitFor(() => expect(marker('Gauge')).toBe('Has failures'));
  });

  it('takes her to the cell, and says what Check says of such a value', async () => {
    await opened();
    fireEvent.click(within(failures() as HTMLElement).getByRole('button', { name: 'Next failure' }));
    await waitFor(() => expect(count()).toBe('1 of 1'));
    expect(message()).toBe(NOT_FINITE);
    expect(cell(1, 1).classList.contains('active')).toBe(true);
  });

  it('creates a change set from another row, which leaves the row out', async () => {
    const preprocess = vi.fn<Preprocess>(() => answer({ failures: [] }));
    const { sheet, controller } = await opened(preprocess);
    sheet.edit([{ row: 0, column: 2, value: 'Sluice' }]);
    await create();
    await waitFor(() => expect(dialogue()?.open).toBe(true));
    expect(preprocess.mock.calls.map(([, body]) => body.rows)).toEqual([[['G001', '1.5', 'Sluice']]]);
    fireEvent.click(within(dialogue() as HTMLElement).getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(controller.state().servers[0]?.drafts).toHaveLength(1));
    expect(written(controller)).toBe('fby_action,code,level,name\nSET,G001,1.5,Sluice\n');
  });

  it('does not create a change set that changes another cell of the row, and asks the server nothing', async () => {
    const preprocess = vi.fn<Preprocess>(() => answer({ failures: [] }));
    const { sheet, controller } = await opened(preprocess);
    sheet.edit([{ row: 1, column: 2, value: 'Sluice' }]);
    await create();
    await waitFor(() => expect(count()).toBe('1 of 1'));
    expect(message()).toBe(NOT_FINITE);
    expect(dialogue()?.open ?? false).toBe(false);
    expect(preprocess).not.toHaveBeenCalled();
    expect(controller.state().servers[0]?.drafts ?? []).toHaveLength(0);
  });

  it('creates a change set once she has typed a value over it', async () => {
    const { sheet, controller } = await opened();
    sheet.edit([{ row: 1, column: 1, value: '2.5' }]);
    await waitFor(() => expect(failures()).toBeNull());
    expect(marker('Gauge')).toBe('Has changes');
    await create();
    await waitFor(() => expect(dialogue()?.open).toBe(true));
    fireEvent.click(within(dialogue() as HTMLElement).getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(controller.state().servers[0]?.drafts).toHaveLength(1));
    expect(written(controller)).toBe('fby_action,code,level,name\nSET,G002,2.5,Lock\n');
  });

  it('creates a change set once she has cleared it', async () => {
    const { sheet, controller } = await opened();
    sheet.clear({ rows: [1], columns: [1] });
    await create();
    await waitFor(() => expect(dialogue()?.open).toBe(true));
    fireEvent.click(within(dialogue() as HTMLElement).getByRole('button', { name: 'Create' }));
    await waitFor(() => expect(controller.state().servers[0]?.drafts).toHaveLength(1));
    expect(written(controller)).toBe('fby_action,code,level,name\nSET,G002,,Lock\n');
  });

  it('still counts the cell after a Check of other rows, and does not say that nothing fails', async () => {
    const preprocess = vi.fn<Preprocess>(() => answer({ failures: [] }));
    const { sheet, workbook } = await opened(preprocess);
    sheet.edit([{ row: 0, column: 2, value: 'Sluice' }]);
    fireEvent.click(within(screen.getByRole('toolbar', { name: 'Edit' })).getByRole('button', { name: 'Check' }));
    await waitFor(() => expect(workbook().checked('Gauge@1')?.status).toBe('passed'));
    expect(preprocess).toHaveBeenCalledTimes(1);
    expect(count()).toBe('1 failure');
    expect(screen.queryByRole('status', { name: 'Checked' })).toBeNull();
  });
});
