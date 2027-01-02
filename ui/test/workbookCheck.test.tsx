import { fireEvent, screen, waitFor, within } from '@testing-library/preact';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { entity, field, touching } from './fixtures';
import { type Preprocess, add, answer, box, describeWorkbook, loaded, open, sheetOf, tab } from './workbookScreen';

const ROUTE = '/servers/parks-development/admin/entities/Park/v1/preprocess';
const TOO_LONG = { row: 0, field: 'name', message: 'value too long for type character varying(10)' };
const NAMED = { row: 1, message: "This row fails the check 'named'." };

const grid = () => screen.getByRole('grid');
const cell = (row: number, column: number) => grid().querySelector(`td[data-r="${row}"][data-c="${column}"]`) as HTMLElement;
const number = (row: number) => grid().querySelector(`tbody th[data-r="${row}"]`) as HTMLElement;
const editor = () => document.querySelector('.sheet-editor textarea') as HTMLTextAreaElement;
const check = () => within(screen.getByRole('toolbar', { name: 'Edit' })).getByRole('button', { name: 'Check' }) as HTMLButtonElement;
const failures = () => screen.queryByRole('group', { name: 'Failures' });
const count = () => within(failures() as HTMLElement).getByRole('status', { name: 'Failing' }).textContent;
const message = () => within(failures() as HTMLElement).getByRole('status', { name: 'Failure' }).textContent;
const checked = () => screen.queryByRole('status', { name: 'Checked' })?.textContent;
const marker = (name: string) => within(tab(name)).queryByRole('img')?.getAttribute('aria-label');

function type(row: number, column: number, text: string) {
  fireEvent.mouseDown(cell(row, column));
  fireEvent.keyDown(grid(), { key: text.charAt(0) });
  fireEvent.input(editor(), { target: { value: text } });
  fireEvent.keyDown(editor(), { key: 'Enter' });
}

async function opened(setup: Parameters<typeof open>[0] = {}, name = 'Park') {
  const browser = await open(setup);
  await describeWorkbook();
  add(name);
  await loaded(name);
  await screen.findByRole('grid', { name });
  return browser;
}

async function turnTo(name: string) {
  fireEvent.click(tab(name));
  await screen.findByRole('grid', { name });
}

describe('checking a tab of the workbook', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('sends the rows she added and changed, whole, with the effective date and nothing to compare, and reports no failures', async () => {
    const preprocess = vi.fn<Preprocess>(() => answer({ failures: [] }));
    const { posted } = await opened({ preprocess });
    type(1, 1, 'Golden Sands');
    fireEvent.click(check());
    await waitFor(() => expect(checked()).toBe('0 failures'));
    expect(preprocess).toHaveBeenCalledTimes(1);
    expect(preprocess.mock.calls[0]).toEqual(['Park', { effective: '2027-01-01T00:00:00.000Z', compare: false, fields: ['code', 'name'], rows: [['P002', 'Golden Sands']] }]);
    expect(posted().at(-1)?.path).toBe(ROUTE);
    expect(failures()).toBeNull();
    expect(marker('Park')).toBe('Has changes');
  });

  it('sends the keys of the rows she deleted after the rows she set, and what she changed on the other tabs', async () => {
    const preprocess = vi.fn<Preprocess>(() => answer({ failures: [] }));
    const { workbook } = await opened({ preprocess });
    type(1, 1, 'Golden Sands');
    sheetOf(workbook(), 'Park').deleteRows([2]);
    add('Beach');
    await loaded('Beach');
    await screen.findByRole('grid', { name: 'Beach' });
    type(0, 1, 'Sands');
    sheetOf(workbook(), 'Beach').deleteRows([1]);
    await turnTo('Park');
    fireEvent.click(check());
    await waitFor(() => expect(checked()).toBe('0 failures'));
    expect(preprocess.mock.calls[0]).toEqual([
      'Park',
      { effective: '2027-01-01T00:00:00.000Z', compare: false, fields: ['code', 'name'], rows: [['P002', 'Golden Sands']], deleted: [['P003']], others: [{ name: 'Beach', version: 1, fields: ['code', 'name'], rows: [['B001', 'Sands']], deleted: [['B002']] }] },
    ]);
  });

  it('leaves out a tab she has not changed, and asks the server about a tab where she only deleted a row', async () => {
    const preprocess = vi.fn<Preprocess>(() => answer({ failures: [] }));
    const { workbook } = await opened({ preprocess });
    add('Beach');
    await loaded('Beach');
    await turnTo('Park');
    sheetOf(workbook(), 'Park').deleteRows([0]);
    expect(await workbook().check('Park@1')).toBe(0);
    expect(preprocess.mock.calls[0]).toEqual(['Park', { effective: '2027-01-01T00:00:00.000Z', compare: false, fields: ['code', 'name'], rows: [], deleted: [['P001']] }]);
  });

  it('marks a row she deleted that the server fails, counting the deleted rows on from the rows she set', async () => {
    const { workbook } = await opened({ preprocess: () => answer({ failures: [{ row: 2, message: "Code 'P003' is still referenced by 2 Lodge v1 records." }] }) });
    type(0, 1, 'Devon');
    sheetOf(workbook(), 'Park').deleteRows([1, 2]);
    fireEvent.click(check());
    await waitFor(() => expect(count()).toBe('1 of 1'));
    expect(message()).toBe("Code 'P003' is still referenced by 2 Lodge v1 records.");
    expect(number(2).getAttribute('aria-invalid')).toBe('true');
    expect(number(1).getAttribute('aria-invalid')).toBeNull();
    expect(marker('Park')).toBe('Has failures');
    sheetOf(workbook(), 'Park').undo();
    expect(sheetOf(workbook(), 'Park').failureCount).toBe(0);
  });

  it('sends what the change set that ends the change would put back, and marks the whole of a row the server fails there', async () => {
    const message = "Park Code 'P009' exists, but no Park v1 record with this code is in force on 1 March 2027 (change set '2027 prices expiry').";
    const preprocess = vi.fn<Preprocess>(() => answer({ failures: [{ row: 0, field: 'name', message, until: true }] }));
    const { workbook } = await opened({ preprocess });
    workbook().end({ endDate: '2027-03-01' });
    type(1, 1, 'Golden Sands');
    fireEvent.click(check());
    await waitFor(() => expect(count()).toBe('1 of 1'));
    expect(preprocess.mock.calls[0]?.[1]).toMatchObject({ rows: [['P002', 'Golden Sands']], until: { effective: '2027-03-01T00:00:00.000Z', description: '2027 prices expiry', rows: [['P002', sheetOf(workbook(), 'Park').reversed().set[0]?.cells[1]]] } });
    expect(number(1).getAttribute('aria-invalid')).toBe('true');
    expect(cell(1, 1).getAttribute('aria-invalid')).toBeNull();
  });

  it('no longer counts a tab as passed once she changes when the change ends', async () => {
    const preprocess = vi.fn<Preprocess>(() => answer({ failures: [] }));
    const { workbook } = await opened({ preprocess });
    type(1, 1, 'Golden Sands');
    fireEvent.click(check());
    await waitFor(() => expect(checked()).toBe('0 failures'));
    workbook().end({ endDate: '2027-03-01' });
    expect(workbook().checked('Park@1')).toBeUndefined();
  });

  it('no longer counts a tab as passed once she changes another tab', async () => {
    const preprocess = vi.fn<Preprocess>(() => answer({ failures: [] }));
    const { workbook } = await opened({ preprocess });
    type(1, 1, 'Golden Sands');
    add('Beach');
    await loaded('Beach');
    expect(await workbook().check('Park@1')).toBe(0);
    expect(workbook().checked('Park@1')?.status).toBe('passed');
    sheetOf(workbook(), 'Beach').deleteRows([0]);
    expect(workbook().checked('Park@1')).toBeUndefined();
    await turnTo('Park');
    expect(checked()).toBeUndefined();
  });

  it('checks another tab whose rows kept the server from checking this one, turns to it, and does not count this one as passed', async () => {
    const preprocess = vi.fn<Preprocess>((name) => answer(name === 'Park' ? { failures: [], unchecked: [{ name: 'Beach', version: 1 }] } : { failures: [TOO_LONG] }));
    const { workbook } = await opened({ preprocess });
    type(1, 1, 'Golden Sands');
    add('Beach');
    await loaded('Beach');
    await screen.findByRole('grid', { name: 'Beach' });
    type(0, 1, 'Sands');
    await turnTo('Park');
    fireEvent.click(check());
    await waitFor(() => expect(tab('Beach').getAttribute('aria-selected')).toBe('true'));
    await waitFor(() => expect(message()).toBe(TOO_LONG.message));
    expect(preprocess.mock.calls.map(([name]) => name)).toEqual(['Park', 'Beach']);
    expect(marker('Beach')).toBe('Has failures');
    expect(marker('Park')).toBe('Has changes');
    expect(workbook().checked('Park@1')).toBeUndefined();
  });

  it('asks the server nothing when nothing was added or changed', async () => {
    const preprocess = vi.fn<Preprocess>(() => answer({ failures: [] }));
    await opened({ preprocess });
    fireEvent.click(check());
    await waitFor(() => expect(checked()).toBe('0 failures'));
    expect(preprocess).not.toHaveBeenCalled();
  });

  it('asks the server nothing while a check the browser makes fails', async () => {
    const preprocess = vi.fn<Preprocess>(() => answer({ failures: [] }));
    await opened({ preprocess });
    fireEvent.mouseDown(cell(0, 1));
    fireEvent.click(screen.getByRole('button', { name: 'Copy row' }));
    fireEvent.click(check());
    await waitFor(() => expect(count()).toBe('1 of 2'));
    expect(message()).toBe("code 'P001' is in more than one row of this change set.");
    expect(preprocess).not.toHaveBeenCalled();
    expect(checked()).toBeUndefined();
  });

  it('marks the empty key of a row she added', async () => {
    const preprocess = vi.fn<Preprocess>(() => answer({ failures: [] }));
    await opened({ preprocess });
    fireEvent.click(screen.getByRole('button', { name: 'Add row' }));
    fireEvent.click(check());
    await waitFor(() => expect(message()).toBe('code needs a value.'));
    expect(cell(1, 0).getAttribute('aria-invalid')).toBe('true');
    expect(preprocess).not.toHaveBeenCalled();
  });

  it('marks each cell and each row that the server fails, goes to the first, and puts a triangle on the tab in place of the dot', async () => {
    await opened({ preprocess: () => answer({ failures: [TOO_LONG, NAMED] }) });
    type(0, 1, 'Devon Cliffs Holiday Park');
    type(2, 1, 'P');
    await waitFor(() => expect(marker('Park')).toBe('Has changes'));
    fireEvent.click(check());
    await waitFor(() => expect(count()).toBe('1 of 2'));
    expect(message()).toBe('value too long for type character varying(10)');
    expect(cell(0, 1).className).toContain('active');
    expect(cell(0, 1).getAttribute('aria-invalid')).toBe('true');
    expect(number(2).getAttribute('aria-invalid')).toBe('true');
    expect(marker('Park')).toBe('Has failures');
    expect(within(tab('Park')).getAllByRole('img')).toHaveLength(1);
    expect(tab('Park').querySelectorAll('.marker')).toHaveLength(1);
    fireEvent.click(within(failures() as HTMLElement).getByRole('button', { name: 'Next failure' }));
    expect(message()).toBe("This row fails the check 'named'.");
    type(0, 1, 'Devon');
    type(2, 1, 'Primrose');
    await waitFor(() => expect(marker('Park')).toBe('Has changes'));
    expect(failures()).toBeNull();
  });

  it('keeps the marks, and the triangle on the tab, while another tab is on screen', async () => {
    const { workbook } = await opened({ preprocess: (name) => answer({ failures: name === 'Park' ? [TOO_LONG] : [] }) });
    type(0, 1, 'Devon Cliffs Holiday Park');
    fireEvent.click(check());
    await waitFor(() => expect(marker('Park')).toBe('Has failures'));
    add('Beach');
    await loaded('Beach');
    await screen.findByRole('grid', { name: 'Beach' });
    expect(failures()).toBeNull();
    expect(marker('Park')).toBe('Has failures');
    expect(marker('Beach')).toBeUndefined();
    type(0, 1, 'Sands');
    fireEvent.click(check());
    await waitFor(() => expect(checked()).toBe('0 failures'));
    expect(marker('Beach')).toBe('Has changes');
    await turnTo('Park');
    expect(count()).toBe('1 failure');
    expect(cell(0, 1).getAttribute('aria-invalid')).toBe('true');
    expect(sheetOf(workbook(), 'Park').failureCount).toBe(1);
  });

  it('checks a tab that is not on screen when it is asked to, as Create change set will', async () => {
    const { workbook } = await opened({ preprocess: (name) => answer({ failures: name === 'Park' ? [TOO_LONG] : [] }) });
    type(0, 1, 'Devon Cliffs Holiday Park');
    add('Beach');
    await loaded('Beach');
    expect(await workbook().check('Park@1')).toBe(1);
    expect(await workbook().check('Beach@1')).toBe(0);
    expect(await workbook().check('Amenity@1')).toBeUndefined();
    await waitFor(() => expect(marker('Park')).toBe('Has failures'));
  });

  it('does not keep the marks with her stored work', async () => {
    const { workbook } = await opened({ preprocess: () => answer({ failures: [TOO_LONG] }) });
    type(0, 1, 'Devon Cliffs Holiday Park');
    fireEvent.click(check());
    await waitFor(() => expect(marker('Park')).toBe('Has failures'));
    expect(JSON.stringify(sheetOf(workbook(), 'Park').stored())).not.toContain('too long');
  });

  it('cannot be asked for again until the server has answered', async () => {
    let release = (_: Response) => {};
    const preprocess = vi.fn<Preprocess>(() => new Promise<Response>((resolve) => (release = resolve)));
    await opened({ preprocess });
    type(0, 1, 'Devon');
    fireEvent.click(check());
    await waitFor(() => expect(check().disabled).toBe(true));
    await waitFor(() => expect(preprocess).toHaveBeenCalledTimes(1));
    release(answer({ failures: [] }));
    await waitFor(() => expect(check().disabled).toBe(false));
    expect(checked()).toBe('0 failures');
  });

  it.each([
    ['the server fails', () => answer({ error: 'The database is down' }, {}, 500), 'The database is down'],
    ['the rows are more than the server takes', () => answer({ error: 'The request body is larger than 33554432 bytes' }, {}, 413), 'The request body is larger than 33554432 bytes'],
    ['the answer is not a list of failures', () => answer({ rows: [] }), 'The answer is not a list of failures'],
    ['the answer is not JSON', () => new Response('<html>'), 'The response is not JSON'],
  ])('shows an error on the page, and marks no cell, when %s', async (_, preprocess, said) => {
    await opened({ preprocess });
    type(0, 1, 'Devon');
    fireEvent.click(check());
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe(said);
    expect(alert.className).toBe('notice error');
    expect(failures()).toBeNull();
    expect(checked()).toBeUndefined();
    expect(grid().querySelector('[aria-invalid]')).toBeNull();
    expect(marker('Park')).toBe('Has changes');
    expect(check().disabled).toBe(false);
  });

  it('shows an error on the page when her session has ended', async () => {
    const preprocess = vi.fn<Preprocess>(() => answer({ failures: [] }));
    const { cookies } = await opened({ preprocess });
    type(0, 1, 'Devon');
    cookies.clear();
    fireEvent.click(check());
    expect((await screen.findByRole('alert')).textContent).toBe('Sign in to send rows to this environment');
    expect(preprocess).not.toHaveBeenCalled();
  });

  it('keeps the error for a tab that is not on screen when the answer comes', async () => {
    let release = (_: Response) => {};
    await opened({ preprocess: () => new Promise<Response>((resolve) => (release = resolve)) });
    type(0, 1, 'Devon');
    fireEvent.click(check());
    await waitFor(() => expect(check().disabled).toBe(true));
    add('Beach');
    await loaded('Beach');
    release(answer({ error: 'The database is down' }, {}, 500));
    await turnTo('Park');
    expect((await screen.findByRole('alert')).textContent).toBe('The database is down');
  });

  it('removes the error at the next Check', async () => {
    const answers = [answer({ error: 'The database is down' }, {}, 500), answer({ failures: [] })];
    await opened({ preprocess: () => answers.shift() as Response });
    type(0, 1, 'Devon');
    fireEvent.click(check());
    await screen.findByRole('alert');
    fireEvent.click(check());
    await waitFor(() => expect(checked()).toBe('0 failures'));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('gives a value that names no time zone the offset of the time zone of the workbook, in the cell and in what Check sends', async () => {
    const preprocess = vi.fn<Preprocess>(() => answer({ failures: [] }));
    const declaration = entity({ name: 'Event', fields: [field('code', 'TEXT', { key: true }), field('starts', 'TIMESTAMP WITH TIME ZONE')] });
    const events = { declaration, changeSets: [touching({ id: 3, effective: '2024-10-01T00:00:00.000Z' })], rows: () => [{ code: 'FAIR', starts: '2027-07-01T09:00:00.000Z' }] };
    await open({ entities: [events], preprocess });
    await describeWorkbook('2027-07-01');
    fireEvent.change(box('Time zone'), { target: { value: 'America/New_York' } });
    await waitFor(() => expect(box('Time zone').value).toBe('America/New_York'));
    add('Event');
    await loaded('Event');
    await screen.findByRole('grid', { name: 'Event' });
    fireEvent.click(screen.getByRole('button', { name: 'Add row' }));
    fireEvent.keyDown(grid(), { key: 'G' });
    fireEvent.input(editor(), { target: { value: 'GALA' } });
    fireEvent.keyDown(editor(), { key: 'Enter' });
    type(1, 1, '2027-07-04 18:00');
    fireEvent.click(check());
    await waitFor(() => expect(preprocess).toHaveBeenCalledTimes(1));
    expect(preprocess.mock.calls[0]?.[1]).toEqual({ effective: '2027-07-01T04:00:00.000Z', compare: false, fields: ['code', 'starts'], rows: [['GALA', '2027-07-04 18:00:00-04:00']] });
    expect(cell(1, 1).textContent).toBe('2027-07-04 18:00:00-04:00');
    expect(cell(0, 1).textContent).toBe('2027-07-01 05:00:00-04:00');
  });

  it('shows the dates and times in force in a new time zone without a change, and leaves a typed one meaning the same moment', async () => {
    const declaration = entity({ name: 'Event', fields: [field('code', 'TEXT', { key: true }), field('starts', 'TIMESTAMP WITH TIME ZONE')] });
    const events = { declaration, changeSets: [touching({ id: 3, effective: '2024-10-01T00:00:00.000Z' })], rows: () => [{ code: 'FAIR', starts: '2027-07-01T09:00:00.000Z' }] };
    await open({ entities: [events], timezone: 'Europe/London' });
    await describeWorkbook('2027-07-01');
    add('Event');
    await loaded('Event');
    await screen.findByRole('grid', { name: 'Event' });
    expect(cell(0, 1).textContent).toBe('2027-07-01 10:00:00+01:00');
    fireEvent.change(box('Time zone'), { target: { value: 'America/New_York' } });
    await waitFor(() => expect(cell(0, 1).textContent).toBe('2027-07-01 05:00:00-04:00'));
    expect(screen.queryByRole('img', { name: 'Has changes' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Add row' }));
    fireEvent.keyDown(grid(), { key: 'G' });
    fireEvent.input(editor(), { target: { value: 'GALA' } });
    fireEvent.keyDown(editor(), { key: 'Enter' });
    type(1, 1, '2027-07-04 18:00');
    fireEvent.change(box('Time zone'), { target: { value: 'UTC' } });
    await waitFor(() => expect(cell(0, 1).textContent).toBe('2027-07-01 09:00:00+00:00'));
    expect(cell(1, 1).textContent).toBe('2027-07-04 18:00:00-04:00');
  });
});
