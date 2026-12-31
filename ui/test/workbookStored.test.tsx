import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/preact';
import { describe, expect, it, vi } from 'vitest';

import { attend, reset, signingOut, storeIn } from '../src/screens/workbook/store';
import { reset as resetSession } from '../src/session';
import { reset as resetShared } from '../src/store';
import type { WorkStore } from '../src/workbook/stash';
import { field, touching } from './fixtures';
import { renderAt } from './render';
import { memoryStore } from './workbook/memoryStore';
import { type Setup, URL_OF, add, box, describeWorkbook, loaded, menu, open, park, sheetOf, tab, tabs } from './workbookScreen';

const DAY = 24 * 60 * 60 * 1000;
const DRIVER = 'filby-in-memory-driver';
const THURSDAY = Date.parse('2027-03-25T17:30:00.000Z');

type Opened = Awaited<ReturnType<typeof open>>;

function keeping(store: WorkStore = memoryStore()) {
  const clock = { now: THURSDAY };
  const keep = () => storeIn(store, () => clock.now);
  const leave = () => {
    cleanup();
    reset();
    resetSession();
    resetShared();
    keep();
  };
  keep();
  return {
    store,
    clock,
    leave,
    again: (setup?: Setup) => {
      leave();
      return open(setup);
    },
    held: async () => (await store.entries()).map(({ value }) => value),
  };
}

async function work({ workbook }: Opened) {
  await describeWorkbook('2027-01-01', '2027 prices');
  add('Park');
  await loaded('Park');
  add('Beach');
  await loaded('Beach');
  const parks = sheetOf(workbook(), 'Park');
  parks.edit([{ row: 0, column: 1, value: 'Typed' }]);
  parks.deleteRows([2]);
  const beaches = sheetOf(workbook(), 'Beach');
  const [row = 0] = beaches.addRows(0).added;
  beaches.edit([{ row, column: 0, value: 'B009' }]);
  fireEvent.click(tab('Park'));
  await workbook().flush();
}

async function restored() {
  await waitFor(() => expect(tabs()).toEqual(['Park', 'Beach']));
  await loaded('Park');
  await loaded('Beach');
}

async function blank() {
  expect(((await screen.findByLabelText('Description')) as HTMLInputElement).value).toBe('');
  expect(box('Effective from').value).toBe('');
  expect(tabs()).toEqual([]);
}

function alert() {
  return screen.queryByRole('alert')?.textContent;
}

function dialogue() {
  const dialog = screen.getByRole('dialog');
  return { heading: within(dialog).getByRole('heading').textContent, line: dialog.querySelector('.line')?.textContent, buttons: within(dialog).getAllByRole('button').map((button) => button.textContent), press: (name: string) => fireEvent.click(within(dialog).getByRole('button', { name })) };
}

function signOut() {
  fireEvent.click(within(screen.getByRole('complementary')).getByRole('button', { name: 'Sign out' }));
}

function signedOut({ posted }: Opened) {
  return posted().some(({ path }) => path === `/drivers/${DRIVER}/sign-out`);
}

function answering(path: RegExp, answer: () => Promise<Response>) {
  const real = fetch;
  const asked = { count: 0, on: true };
  vi.stubGlobal('fetch', (input: string | URL, init?: RequestInit) => {
    if (!asked.on || !path.test(String(input))) return real(input, init);
    asked.count++;
    return answer();
  });
  return asked;
}

function refusing(): WorkStore {
  const refuse = async () => {
    throw new Error('The browser keeps nothing');
  };
  return { get: refuse, put: refuse, delete: refuse, entries: refuse };
}

describe('what is stored', () => {
  it('keeps the properties, the tabs in order, the change set each tab started from and the typed cells, and none of the rows in force', async () => {
    const { held } = keeping();
    await work(await open());
    expect(await held()).toEqual([
      {
        shape: 2,
        stored: expect.any(Number),
        edited: THURSDAY,
        date: '2027-01-01',
        time: '00:00',
        zone: 'UTC',
        description: '2027 prices',
        active: 'Park@1',
        tabs: [
          { name: 'Park', version: 1, kept: { base: 8, work: { changed: [{ key: ['P001'], cells: { name: 'Typed' } }], deleted: [['P003']], added: [] } } },
          { name: 'Beach', version: 1, kept: { base: 8, work: { changed: [], deleted: [], added: [{ after: ['B001'], cells: { code: 'B009' } }] } } },
        ],
      },
    ]);
  });

  it('is stored for the base path, the server, the driver and the user', async () => {
    const { store } = keeping();
    await work(await open());
    expect((await store.entries()).map(({ key }) => key)).toEqual([['', 'parks-development', DRIVER, 'ada']]);
  });

  it('stores a moment after a change, without being asked', async () => {
    const { held } = keeping();
    await open();
    await describeWorkbook('2027-01-01', '2027 prices');
    expect(await held()).toEqual([]);
    await waitFor(async () => expect(await held()).toMatchObject([{ date: '2027-01-01', description: '2027 prices', tabs: [] }]));
  });

  it.each([
    ['left', () => dispatchEvent(new Event('pagehide'))],
    [
      'hidden',
      () => {
        vi.spyOn(document, 'visibilityState', 'get').mockReturnValue('hidden');
        document.dispatchEvent(new Event('visibilitychange'));
      },
    ],
  ])('keeps a change made the moment before the page is %s', async (_, leave) => {
    const { again } = keeping();
    await work(await open());
    const { workbook } = await again();
    attend();
    await restored();
    sheetOf(workbook(), 'Beach').edit([{ row: 0, column: 1, value: 'Just typed' }]);
    leave();
    expect(Object.keys(localStorage)).toEqual([`filby-ui:workbook:["","parks-development","${DRIVER}","ada"]`]);
    const reopened = await again();
    await restored();
    expect(sheetOf(reopened.workbook(), 'Beach').value(0, 1)).toBe('Just typed');
    expect(Object.keys(localStorage)).toEqual([]);
  });

  it('does not bring back a workbook that was discarded the moment before the page was left', async () => {
    const { again, store, held } = keeping();
    attend();
    await work(await open());
    const [record] = await store.entries();
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    dialogue().press('Discard');
    dispatchEvent(new Event('pagehide'));
    await waitFor(async () => expect(await held()).toEqual([]));
    await store.put(...(Object.values(record as object) as Parameters<WorkStore['put']>));
    await again();
    await blank();
    expect(await held()).toEqual([]);
  });

  it('parks nothing when the page is hidden with nothing waiting to be stored', async () => {
    keeping();
    attend();
    await work(await open());
    dispatchEvent(new Event('pagehide'));
    expect(Object.keys(localStorage)).toEqual([]);
  });

  it('does not count choosing a tab as an edit', async () => {
    const { clock, held } = keeping();
    const opened = await open();
    await work(opened);
    clock.now += DAY;
    fireEvent.click(tab('Beach'));
    await opened.workbook().flush();
    expect(await held()).toMatchObject([{ edited: THURSDAY, active: 'Beach@1' }]);
  });
  it('does not count a change that the sheet refused as an edit', async () => {
    const { clock, held } = keeping();
    const opened = await open();
    await work(opened);
    clock.now += DAY;
    expect(sheetOf(opened.workbook(), 'Park').edit([{ row: 0, column: 0, value: 'P999' }]).refused).toHaveLength(1);
    await opened.workbook().flush();
    expect(await held()).toMatchObject([{ edited: THURSDAY }]);
  });
});

describe('opening the page again', () => {
  it('puts the work in every tab back as it was, with nothing to undo', async () => {
    const { again } = keeping();
    await work(await open());
    const { workbook } = await again();
    await restored();
    expect([box('Effective from').value, box('Time').value, box('Time zone').value, box('Description').value]).toEqual(['2027-01-01', '00:00', 'UTC', '2027 prices']);
    expect(tab('Park').getAttribute('aria-selected')).toBe('true');
    const [parks, beaches] = [sheetOf(workbook(), 'Park'), sheetOf(workbook(), 'Beach')];
    expect([parks.value(0, 1), parks.status(2), parks.counts]).toEqual(['Typed', 'deleted', { added: 0, changed: 1, deleted: 1 }]);
    expect(beaches.rows.map((row) => beaches.value(row, 0))).toEqual(['B001', 'B009', 'B002']);
    expect([parks.canUndo, beaches.canUndo]).toEqual([false, false]);
    expect(within(tab('Park')).getByRole('img', { name: 'Has changes' })).toBeTruthy();
    expect(within(tab('Beach')).getByRole('img', { name: 'Has changes' })).toBeTruthy();
    expect(alert()).toBeUndefined();
  });

  it('keeps the work of a tab that has not loaded again when another tab is edited', async () => {
    const { again, held } = keeping();
    await work(await open());
    const before = await held();
    const { page, workbook } = await again({ hold: true });
    (await page('Park', 1)).release();
    await loaded('Park');
    sheetOf(workbook(), 'Park').edit([{ row: 1, column: 1, value: 'More' }]);
    await workbook().flush();
    expect(await held()).toMatchObject([{ tabs: [{ name: 'Park', kept: { work: { changed: [{ key: ['P001'] }, { key: ['P002'] }] } } }, (before[0] as { tabs: unknown[] }).tabs[1]] }]);
  });

  it('counts the changes of a tab that has not loaded again, so that removing it asks first', async () => {
    const { again } = keeping();
    await work(await open());
    await again({ hold: true });
    await waitFor(() => expect(tabs()).toEqual(['Park', 'Beach']));
    fireEvent.click(screen.getByRole('button', { name: 'Remove Park' }));
    expect(dialogue().line).toBe('Do you really want to remove Park from the workbook? You will lose changes to 2 rows.');
  });

  it('does not count opening the page as an edit, so the work still goes after the fifth day', async () => {
    const { again, clock, held } = keeping();
    await work(await open());
    clock.now += 3 * DAY;
    const { workbook } = await again();
    await restored();
    await workbook().flush();
    expect(await held()).toMatchObject([{ edited: THURSDAY }]);
    clock.now += 3 * DAY;
    await again();
    await blank();
    expect(await held()).toEqual([]);
  });

  it('starts a new workbook when the work was stored in another shape', async () => {
    const { again, store, held } = keeping();
    await work(await open());
    const [{ key, value }] = (await store.entries()) as [{ key: Parameters<WorkStore['put']>[0]; value: object }];
    await store.put(key, { ...value, shape: 0 });
    await again();
    await blank();
    expect(await held()).toEqual([]);
  });

  it('works without storing anything when the browser refuses to keep it', async () => {
    keeping(refusing());
    const { workbook } = await open();
    await describeWorkbook('2027-01-01', '2027 prices');
    add('Park');
    await loaded('Park');
    sheetOf(workbook(), 'Park').edit([{ row: 0, column: 1, value: 'Typed' }]);
    await workbook().flush();
    expect(await within(tab('Park')).findByRole('img', { name: 'Has changes' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    dialogue().press('Discard');
    await blank();
  });
});

describe('when the work was stored in a time zone other than the drafting time zone', () => {
  const inHonolulu = async (date: string) => {
    const opened = await open();
    await describeWorkbook(date, 'Spring prices');
    fireEvent.change(box('Time zone'), { target: { value: 'Pacific/Honolulu' } });
    await waitFor(() => expect(box('Time zone').value).toBe('Pacific/Honolulu'));
    add('Park');
    await loaded('Park');
    sheetOf(opened.workbook(), 'Park').edit([{ row: 0, column: 1, value: 'Typed' }]);
    await opened.workbook().flush();
  };

  it('keeps the time zone of the work while the user may choose one', async () => {
    const { again } = keeping();
    await inHonolulu('2026-03-01');
    const { workbook } = await again({ timezone: 'Asia/Tokyo' });
    await waitFor(() => expect(tabs()).toEqual(['Park']));
    await loaded('Park');
    expect([box('Effective from').value, box('Time').value, box('Time zone').value]).toEqual(['2026-03-01', '00:00', 'Pacific/Honolulu']);
    expect(workbook().effective?.toISOString()).toBe('2026-03-01T10:00:00.000Z');
    expect(sheetOf(workbook(), 'Park').value(0, 1)).toBe('Typed');
  });

  it('puts the work back at the same date and time in the drafting time zone once the choice has been removed, when the same rows are in force then', async () => {
    const { again, held } = keeping();
    await inHonolulu('2027-01-01');
    const { workbook } = await again({ timezone: 'Asia/Tokyo', lockTimezone: true });
    await waitFor(() => expect(tabs()).toEqual(['Park']));
    await loaded('Park');
    expect([box('Effective from').value, box('Time').value, box('Time zone').value, box('Time zone').readOnly]).toEqual(['2027-01-01', '00:00', 'Asia/Tokyo', true]);
    expect(workbook().effective?.toISOString()).toBe('2026-12-31T15:00:00.000Z');
    expect(sheetOf(workbook(), 'Park').value(0, 1)).toBe('Typed');
    expect(alert()).toBeUndefined();
    sheetOf(workbook(), 'Park').edit([{ row: 1, column: 1, value: 'More' }]);
    await workbook().flush();
    expect(await held()).toMatchObject([{ date: '2027-01-01', time: '00:00', zone: 'Asia/Tokyo' }]);
  });

  it('puts the work back in the drafting time zone when it was stored in a time zone that is not UTC or a region', async () => {
    const { again, store } = keeping();
    await inHonolulu('2027-01-01');
    const [{ key, value }] = (await store.entries()) as [{ key: Parameters<WorkStore['put']>[0]; value: object }];
    await store.put(key, { ...value, zone: 'Etc/GMT-9' });
    const { workbook } = await again({ timezone: 'Asia/Tokyo' });
    await waitFor(() => expect(tabs()).toEqual(['Park']));
    await loaded('Park');
    expect([box('Effective from').value, box('Time').value, box('Time zone').value]).toEqual(['2027-01-01', '00:00', 'Asia/Tokyo']);
    expect(workbook().effective?.toISOString()).toBe('2026-12-31T15:00:00.000Z');
    expect(sheetOf(workbook(), 'Park').value(0, 1)).toBe('Typed');
  });

  it('restores none of the work once the choice has been removed, when other rows are in force at that date and time in the drafting time zone', async () => {
    const { again } = keeping();
    await inHonolulu('2026-03-01');
    await again({ timezone: 'Asia/Tokyo', lockTimezone: true });
    await waitFor(() => expect(alert()).toBe('The workbook was not restored. Park has different rows in force.'));
    expect(tabs()).toEqual([]);
  });
});

describe('when the work was stored at a time that the clocks skip in the time zone it opens in', () => {
  const skipped = async () => {
    const opened = await open();
    await describeWorkbook('2027-03-28', 'Spring prices');
    fireEvent.change(box('Time'), { target: { value: '01:30' } });
    add('Park');
    await loaded('Park');
    sheetOf(opened.workbook(), 'Park').edit([{ row: 0, column: 1, value: 'Typed' }]);
    await opened.workbook().flush();
  };
  const marks = () => [box('Effective from'), box('Time')].map((input) => input.getAttribute('aria-invalid'));

  it('keeps the tabs and the stored work, and marks the date and time', async () => {
    const { again, held } = keeping();
    await skipped();
    const { workbook } = await again({ timezone: 'Europe/London', lockTimezone: true });
    await waitFor(() => expect(tabs()).toEqual(['Park']));
    expect([box('Effective from').value, box('Time').value, marks()]).toEqual(['2027-03-28', '01:30', ['true', 'true']]);
    expect(workbook().effective).toBeUndefined();
    fireEvent.input(box('Description'), { target: { value: 'Spring' } });
    await workbook().flush();
    expect(await held()).toMatchObject([{ description: 'Spring', tabs: [{ name: 'Park', kept: { work: { changed: [{ cells: { name: 'Typed' } }] } } }] }]);
  });

  it('puts the work back once she gives a time that the clocks do not skip', async () => {
    const { again } = keeping();
    await skipped();
    const { workbook } = await again({ timezone: 'Europe/London', lockTimezone: true });
    await waitFor(() => expect(tabs()).toEqual(['Park']));
    fireEvent.change(box('Time'), { target: { value: '02:00' } });
    await loaded('Park');
    expect([box('Time').value, marks()]).toEqual(['02:00', ['false', 'false']]);
    expect(workbook().effective?.toISOString()).toBe('2027-03-28T01:00:00.000Z');
    expect(sheetOf(workbook(), 'Park').value(0, 1)).toBe('Typed');
  });
});

describe('when the server cannot say which rows are in force', () => {
  const down = async () => new Response(JSON.stringify({ error: 'The database is down' }), { status: 500, headers: { 'Content-Type': 'application/json' } });

  it('shows the error, keeps the stored work and does not ask again by itself', async () => {
    const { leave, held } = keeping();
    await work(await open());
    leave();
    await open();
    const asked = answering(/\/change-sets/, down);
    await screen.findByText(/The database is down/);
    expect(screen.queryByLabelText('Description')).toBeNull();
    expect(await held()).toHaveLength(1);
    expect(asked.count).toBe(2);
    fireEvent.click(await menu().findByRole('link', { name: /^Entities/ }));
    await screen.findByRole('heading', { name: 'Entities' });
    expect(asked.count).toBe(2);
  });

  it('asks again when the Workbook is next opened, and puts the work back', async () => {
    const { leave } = keeping();
    await work(await open());
    leave();
    await open();
    const asked = answering(/\/change-sets/, down);
    await screen.findByText(/The database is down/);
    fireEvent.click(await menu().findByRole('link', { name: /^Entities/ }));
    await screen.findByRole('heading', { name: 'Entities' });
    asked.on = false;
    fireEvent.click(await menu().findByRole('link', { name: /^Workbook/ }));
    await restored();
  });
});

describe('when the rows in force have changed', () => {
  const moved = (name: string) => park(name, name === 'Park' ? 3 : 2, [touching({ id: 3, effective: '2024-10-01T00:00:00.000Z' }), touching({ id: 8, effective: '2026-03-01T00:00:00.000Z' }), touching({ id: 9, effective: '2026-06-01T00:00:00.000Z' })]);

  it('restores none of the work, names the entity, and clears the stored work when that is dismissed', async () => {
    const { again, held } = keeping();
    await work(await open());
    await again({ entities: [park(), moved('Beach')] });
    await waitFor(() => expect(alert()).toBe('The workbook was not restored. Beach has different rows in force.'));
    expect(screen.queryByLabelText('Description')).toBeNull();
    expect(tabs()).toEqual([]);
    expect(await held()).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    await blank();
    expect(alert()).toBeUndefined();
    await waitFor(async () => expect(await held()).toEqual([]));
  });

  it('shows the same words when the page is opened again without dismissing them', async () => {
    const { again } = keeping();
    await work(await open());
    await again({ entities: [park(), moved('Beach')] });
    await waitFor(() => expect(alert()).toBe('The workbook was not restored. Beach has different rows in force.'));
    await again({ entities: [park(), moved('Beach')] });
    await waitFor(() => expect(alert()).toBe('The workbook was not restored. Beach has different rows in force.'));
  });

  it('names every entity that changed', async () => {
    const { again } = keeping();
    await work(await open());
    await again({ entities: [moved('Park'), moved('Beach')] });
    await waitFor(() => expect(alert()).toBe('The workbook was not restored. Park and Beach have different rows in force.'));
  });

  it('counts a tab with no changes whose rows have moved', async () => {
    const { again } = keeping();
    const { workbook } = await open();
    await describeWorkbook('2027-01-01', '2027 prices');
    add('Park');
    await loaded('Park');
    await workbook().flush();
    await again({ entities: [moved('Park'), park('Beach', 2)] });
    await waitFor(() => expect(alert()).toBe('The workbook was not restored. Park has different rows in force.'));
  });

  it('counts an entity that no longer exists', async () => {
    const { again } = keeping();
    await work(await open());
    await again({ entities: [park()] });
    await waitFor(() => expect(alert()).toBe('The workbook was not restored. Beach has different rows in force.'));
  });

  it('counts an entity that has lost a field with a stored value', async () => {
    const { again } = keeping();
    await work(await open());
    const renamed = park();
    renamed.declaration.fields = [field('code', 'TEXT', { key: true }), field('title')];
    await again({ entities: [renamed, park('Beach', 2)] });
    await waitFor(() => expect(alert()).toBe('The workbook was not restored. Park has different rows in force.'));
  });

  it('leaves out a tab whose entity has gained a field of a type the Workbook cannot edit, names the field, and keeps the other tabs', async () => {
    const { again, held } = keeping();
    await work(await open());
    const widened = park();
    widened.declaration.fields = [...widened.declaration.fields, field('daily', 'TIME WITH TIME ZONE', { nullable: true })];
    const { workbook } = await again({ entities: [widened, park('Beach', 2)] });
    await waitFor(() => expect(alert()).toBe('Park cannot be opened. daily is TIME WITH TIME ZONE.'));
    await waitFor(() => expect(tabs()).toEqual(['Beach']));
    await loaded('Beach');
    expect(sheetOf(workbook(), 'Beach').counts).toEqual({ added: 1, changed: 0, deleted: 0 });
    await workbook().flush();
    expect(await held()).toMatchObject([{ tabs: [{ name: 'Beach' }] }]);
    expect(JSON.stringify(await held())).not.toContain('Park');
  });

  it('counts an entity whose key has another field', async () => {
    const { again } = keeping();
    await work(await open());
    const rekeyed = park();
    rekeyed.declaration.fields = [field('code', 'TEXT', { key: true }), field('name', 'TEXT', { key: true })];
    await again({ entities: [rekeyed, park('Beach', 2)] });
    await waitFor(() => expect(alert()).toBe('The workbook was not restored. Park has different rows in force.'));
  });

  it('restores none of the work when the rows change while a tab is loading again', async () => {
    const { again, held } = keeping();
    await work(await open());
    const entities = [park(), park('Beach', 2)];
    const { page, held: pages } = await again({ entities, hold: true });
    const first = await page('Park', 1);
    (entities[0] as (typeof entities)[number]).changeSets = moved('Park').changeSets;
    first.release();
    await waitFor(() => expect(pages.filter(({ entity }) => entity === 'Park').map(({ changeSetId }) => changeSetId)).toEqual([8, 9]));
    pages.findLast(({ entity }) => entity === 'Park')?.release();
    await waitFor(() => expect(alert()).toBe('The workbook was not restored. Park has different rows in force.'));
    expect(tabs()).toEqual([]);
    expect(await held()).toHaveLength(1);
  });

  it('accepts a new date for a tab that has not loaded again only if its stored rows are in force then', async () => {
    const { again } = keeping();
    await work(await open());
    await again({ hold: true });
    await waitFor(() => expect(tabs()).toEqual(['Park', 'Beach']));
    fireEvent.change(box('Effective from'), { target: { value: '2026-01-01' } });
    await waitFor(() => expect(alert()).toBe('Park, Beach have different rows in force on that date'));
    expect(box('Effective from').value).toBe('2027-01-01');
  });
});

describe('signing out', () => {
  it('asks first when the workbook has changes, and keeps everything when the answer is Cancel', async () => {
    const { held } = keeping();
    const opened = await open();
    await work(opened);
    signOut();
    await waitFor(() => expect(dialogue()).toMatchObject({ heading: 'Sign out', line: 'Do you really want to sign out? You will lose changes to 3 rows.', buttons: ['Cancel', 'Sign out'] }));
    dialogue().press('Cancel');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(signedOut(opened)).toBe(false);
    expect(await held()).toHaveLength(1);
    expect(tabs()).toEqual(['Park', 'Beach']);
  });

  it('clears the stored work once she has said yes, so that signing in again starts a new workbook', async () => {
    const { leave, held } = keeping();
    const opened = await open();
    await work(opened);
    signOut();
    await waitFor(() => expect(dialogue().line).toBe('Do you really want to sign out? You will lose changes to 3 rows.'));
    dialogue().press('Sign out');
    await screen.findByRole('button', { name: /^Sign in to / });
    expect(signedOut(opened)).toBe(true);
    expect(await held()).toEqual([]);
    await fetch(`/drivers/${DRIVER}/sign-in`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userName: 'ada', password: 'ada' }) });
    leave();
    renderAt(URL_OF.workbook);
    await blank();
  });

  it('clears the stored work when the page goes before the server has answered', async () => {
    const { leave, held } = keeping();
    const opened = await open();
    await work(opened);
    answering(/\/sign-out$/, () => new Promise<Response>(() => {}));
    signOut();
    await waitFor(() => expect(dialogue().heading).toBe('Sign out'));
    dialogue().press('Sign out');
    leave();
    renderAt(URL_OF.workbook);
    await blank();
    expect(await held()).toEqual([]);
  });

  it('clears the stored work when the page goes and the request is cut off', async () => {
    const { leave, held } = keeping();
    const opened = await open();
    attend();
    await work(opened);
    const cut = async () => {
      window.dispatchEvent(new Event('pagehide'));
      throw new TypeError('Load failed');
    };
    await expect(signingOut(DRIVER, 'ada', cut)).rejects.toThrow('Load failed');
    leave();
    renderAt(URL_OF.workbook);
    await blank();
    expect(await held()).toEqual([]);
  });

  it('keeps the workbook, and stores it again, when the server could not sign her out', async () => {
    const { store, held } = keeping();
    const opened = await open();
    await work(opened);
    const down = async () => {
      throw new Error('The server is down');
    };
    await expect(signingOut(DRIVER, 'ada', down)).rejects.toThrow('The server is down');
    expect(tabs()).toEqual(['Park', 'Beach']);
    for (const { key } of await store.entries()) await store.delete(key);
    await opened.workbook().flush();
    expect(await held()).toHaveLength(1);
    sheetOf(opened.workbook(), 'Park').edit([{ row: 1, column: 1, value: 'Later' }]);
    await opened.workbook().flush();
    expect(await held()).toMatchObject([{ tabs: [{ name: 'Park', kept: { work: { changed: [{ cells: { name: 'Typed' } }, { cells: { name: 'Later' } }] } } }, { name: 'Beach' }] }]);
  });

  it('says why she is still signed in when she had said yes and the server could not sign her out, and keeps the stored work', async () => {
    const { held } = keeping();
    const opened = await open();
    await work(opened);
    answering(/\/sign-out$/, async () => {
      throw new TypeError('Load failed');
    });
    signOut();
    await waitFor(() => expect(dialogue().heading).toBe('Sign out'));
    dialogue().press('Sign out');
    expect((await within(screen.getByRole('complementary')).findByRole('alert')).textContent).toBe('Load failed');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeTruthy();
    expect(tabs()).toEqual(['Park', 'Beach']);
    expect(await held()).toHaveLength(1);
  });

  it('says 1 row for one', async () => {
    keeping();
    const { workbook } = await open();
    await describeWorkbook('2027-01-01', '2027 prices');
    add('Park');
    await loaded('Park');
    sheetOf(workbook(), 'Park').edit([{ row: 0, column: 1, value: 'Typed' }]);
    signOut();
    await waitFor(() => expect(dialogue().line).toBe('Do you really want to sign out? You will lose changes to 1 row.'));
  });

  it('does not ask when the workbook has tabs and no changes, and clears it', async () => {
    const { held } = keeping();
    const opened = await open();
    await describeWorkbook('2027-01-01', '2027 prices');
    add('Park');
    await loaded('Park');
    await opened.workbook().flush();
    expect(await held()).toHaveLength(1);
    signOut();
    await screen.findByRole('button', { name: /^Sign in to / });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(await held()).toEqual([]);
  });

  it('asks from another page, where only the stored work says there are changes', async () => {
    const { again, held } = keeping();
    await work(await open());
    await again({ url: URL_OF.entities });
    await screen.findByRole('button', { name: 'Sign out' });
    signOut();
    await waitFor(() => expect(dialogue().line).toBe('Do you really want to sign out? You will lose changes to 3 rows.'));
    dialogue().press('Sign out');
    await screen.findByRole('button', { name: /^Sign in to / });
    expect(await held()).toEqual([]);
  });

  it('keeps the stored work when the session lapses, and puts it back when she signs in again', async () => {
    const { leave, held } = keeping();
    const opened = await open();
    await work(opened);
    opened.cookies.clear();
    leave();
    renderAt(URL_OF.workbook);
    await screen.findByRole('button', { name: /^Sign in to / });
    expect(await held()).toHaveLength(1);
    await fetch(`/drivers/${DRIVER}/sign-in`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userName: 'ada', password: 'ada' }) });
    leave();
    renderAt(URL_OF.workbook);
    await restored();
  });
});

describe('another tab of the browser', () => {
  class Channel {
    static open: Channel[] = [];
    posted: unknown[] = [];
    onmessage: ((event: { data: unknown }) => void) | null = null;
    constructor(readonly name: string) {
      Channel.open.push(this);
    }
    postMessage(data: unknown) {
      this.posted.push(data);
    }
    close() {}
  }

  it('is told when she chooses to sign out', async () => {
    Channel.open = [];
    vi.stubGlobal('BroadcastChannel', Channel);
    keeping();
    attend();
    await work(await open());
    signOut();
    await waitFor(() => dialogue().press('Sign out'));
    await screen.findByRole('button', { name: /^Sign in to / });
    expect(Channel.open.map(({ name, posted }) => ({ name, posted }))).toEqual([{ name: 'filby-ui:workbook', posted: [{ scope: '', driver: DRIVER, user: 'ada' }] }]);
  });

  it('drops its workbook and shows her as signed out when it hears that she signed out elsewhere', async () => {
    Channel.open = [];
    vi.stubGlobal('BroadcastChannel', Channel);
    const { held } = keeping();
    attend();
    const opened = await open();
    await work(opened);
    const before = opened.workbook();
    sheetOf(before, 'Park').edit([{ row: 1, column: 1, value: 'Not yet stored' }]);
    Channel.open[0]?.onmessage?.({ data: { scope: '', driver: DRIVER, user: 'ada' } });
    await screen.findByRole('button', { name: /^Sign in to / });
    await before.flush();
    expect(opened.workbook()).not.toBe(before);
    expect(await held()).toMatchObject([{ tabs: [{ kept: { work: { changed: [{ key: ['P001'] }] } } }, {}] }]);
  });

  it('ignores what it hears about another user', async () => {
    Channel.open = [];
    vi.stubGlobal('BroadcastChannel', Channel);
    keeping();
    attend();
    const opened = await open();
    await work(opened);
    Channel.open[0]?.onmessage?.({ data: { scope: '', driver: DRIVER, user: 'grace' } });
    Channel.open[0]?.onmessage?.({ data: null });
    expect(tabs()).toEqual(['Park', 'Beach']);
    expect(screen.getByRole('group', { name: 'Signed in' })).toBeTruthy();
  });
});
