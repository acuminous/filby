import { fireEvent, screen, waitFor, within } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { DeltaEntry, Document, EntityChangeSet, EntityDeclaration } from '../src/types';
import { type Routes, SERVERS, type Stub, entity, field, migration, mountUnder, serverRoutes, stubApi, stubClipboard, touching } from './fixtures';
import { renderAt } from './render';

const ADMIN = '/servers/production/admin/entities/VAT%20Rate/v1';
const AT = '/production/entities/VAT%20Rate/v1/change-sets';
const MIGRATIONS_URL = 'https://github.com/acme/refdata/blob/main/migrations';

const VAT_RATE = entity({ name: 'VAT Rate', fields: [field('code', 'TEXT', { key: true }), field('name'), field('rate', 'NUMERIC(5,2)')], projections: [{ name: 'VAT Rates', version: 1 }] });
const VAT_RATE_V2 = entity({ name: 'VAT Rate', version: 2, fields: [field('code', 'TEXT', { key: true }), field('percentage', 'NUMERIC(5,2)')], projections: [] });

const FAMILY = { code: 'Family', name: 'Family attractions', rate: '5.00' };
const REDUCED = { code: 'Reduced', name: 'Reduced rate', rate: '12.50' };
const STANDARD = { code: 'Standard', name: 'Standard rate', rate: '20.00' };
const ZERO = { code: 'Zero', name: 'Zero rate', rate: '0.00' };

const CHANGE_SETS = [
  touching({ id: 2, effective: '2020-01-01T00:00:00.000Z', description: 'VAT rates', lastModified: '2019-12-01T10:30:00.000Z', migration: migration('0003.vat-rates.yaml') }),
  touching({ id: 5, effective: '2021-01-01T00:00:00.000Z', description: 'Reduced rate rise', lastModified: '2020-12-01T09:00:00.000Z', migration: null }),
  touching({ id: 7, effective: '2022-01-01T00:00:00.000Z', description: 'Temporary rates', lastModified: '2021-05-01T16:45:00.000Z', migration: migration('0008.temporary-rates.yaml') }),
];

// Change set 7 sets a new record, updates one, sets one again with the values it had and deletes one.
const DELTAS: Record<number, DeltaEntry[]> = {
  2: [
    { action: 'SET', record: { ...REDUCED, rate: '10.00' }, previous: null },
    { action: 'SET', record: STANDARD, previous: null },
    { action: 'SET', record: ZERO, previous: null },
  ],
  5: [{ action: 'SET', record: REDUCED, previous: { ...REDUCED, rate: '10.00' } }],
  7: [
    { action: 'SET', record: FAMILY, previous: null },
    { action: 'SET', record: { ...REDUCED, rate: '5.00' }, previous: REDUCED },
    { action: 'SET', record: STANDARD, previous: STANDARD },
    { action: 'DELETE', record: { code: 'Zero' }, previous: ZERO },
  ],
};

const AGGREGATES: Record<number, Document[]> = {
  2: [{ ...REDUCED, rate: '10.00' }, STANDARD, ZERO],
  5: [REDUCED, STANDARD, ZERO],
  7: [FAMILY, { ...REDUCED, rate: '5.00' }, STANDARD],
};

type Data = { entity: EntityDeclaration; changeSets: EntityChangeSet[]; deltas: Record<number, DeltaEntry[]>; aggregates: Record<number, Document[]> };

// The three routes as Filby serves them for one entity: a key field in the query keeps the records with that value, the change sets count the frames that are left, and the records come a page at a time.
function dataRoutes({ entity: { name, version, fields }, changeSets, deltas, aggregates }: Data, admin = '/servers/production/admin'): Routes {
  const route = `${admin}/entities/${encodeURIComponent(name)}/v${version}`;
  const keys = fields.filter(({ key }) => key).map((keyField) => keyField.name);
  const refused = (url: URL, accepted: string[]) => [...url.searchParams.keys()].find((parameter) => !accepted.includes(parameter));
  const matches = (url: URL) => (record: Document) => keys.every((key) => !url.searchParams.has(key) || record[key] === url.searchParams.get(key));
  const paged = (url: URL, rows: unknown[]): Stub => {
    const unknown = refused(url, [...keys, 'fby_change_set_id', 'fby_page', 'fby_page_size', 'fby_format']);
    if (unknown) return { status: 400, body: { error: `Unknown parameter '${unknown}'` } };
    const page = Number(url.searchParams.get('fby_page') ?? 1);
    const size = Number(url.searchParams.get('fby_page_size') ?? 100);
    const links = [page > 1 && `<${url.pathname}?fby_page=${page - 1}>; rel="prev"`, page * size < rows.length && `<${url.pathname}?fby_page=${page + 1}>; rel="next"`].filter(Boolean);
    const shown = rows.slice((page - 1) * size, page * size);
    return { ...(url.searchParams.get('fby_format') === 'csv' ? { text: 'csv' } : { body: shown }), headers: { 'X-Total-Count': String(rows.length), ...(links.length > 0 && { Link: links.join(', ') }) } };
  };
  const frames = (url: URL, id: number) => (deltas[id] ?? []).filter(({ record }) => matches(url)(record));
  return {
    [`${route}/change-sets`]: (url) => {
      const unknown = refused(url, keys);
      if (unknown) return { status: 400, body: { error: `Unknown parameter '${unknown}'` } };
      const counted = changeSets.map((changeSet) => ({ ...changeSet, set: frames(url, changeSet.id).filter(({ action }) => action === 'SET').length, deleted: frames(url, changeSet.id).filter(({ action }) => action === 'DELETE').length }));
      return { body: url.search ? counted.filter(({ set, deleted }) => set + deleted > 0) : counted };
    },
    [`${route}/delta`]: (url) => paged(url, frames(url, Number(url.searchParams.get('fby_change_set_id')))),
    [`${route}/aggregate`]: (url) => paged(url, (aggregates[Number(url.searchParams.get('fby_change_set_id'))] ?? []).filter(matches(url))),
  };
}

function stub(overrides: Routes = {}, data: Partial<Data> = {}) {
  const served = { entity: VAT_RATE, changeSets: CHANGE_SETS, deltas: DELTAS, aggregates: AGGREGATES, ...data };
  return stubApi({ ...serverRoutes('production', { entities: [VAT_RATE, VAT_RATE_V2, ...(served.entity === VAT_RATE ? [] : [served.entity])] }), ...dataRoutes(served), ...overrides });
}

function sent(requests: URL[], route: string) {
  return requests.filter(({ pathname }) => pathname === `${ADMIN}/${route}`).map(({ search }) => search);
}

async function picker() {
  return within(await screen.findByRole('group', { name: 'Change set' }));
}

async function filters() {
  return within(await screen.findByRole('group', { name: 'Filters' }));
}

async function views() {
  return within(await screen.findByRole('navigation', { name: 'View' }));
}

async function pills() {
  return Array.from((await screen.findByRole('group', { name: 'Filters' })).querySelectorAll('.pill .edit')).map((pill) => pill.textContent);
}

async function edit(name: RegExp) {
  const bar = await filters();
  fireEvent.click(bar.getByRole('button', { name: 'Filter' }));
  fireEvent.click(bar.getByRole('button', { name }));
  return within(bar.getByRole('form'));
}

async function filterBy(name: RegExp, value: string) {
  const editor = await edit(name);
  fireEvent.input(editor.getByRole('textbox'), { target: { value } });
  fireEvent.click(editor.getByRole('button', { name: 'Apply' }));
}

function total() {
  return document.querySelector('.pager')?.textContent;
}

function summary() {
  return document.querySelector('.documents-total')?.textContent;
}

function details() {
  return Array.from(document.querySelectorAll('.change-set-details > div')).map((detail) => [detail.querySelector('dt')?.textContent, detail.querySelector('dd')?.textContent]);
}

function headings() {
  return within(screen.getByRole('table'))
    .getAllByRole('columnheader')
    .map((th) => th.textContent);
}

// Each row of the table: its class, the text of each cell, and the mark beside the old value in each cell that has one. An old value is laid over a hidden copy of the new one, which is left out.
function grid() {
  return Array.from(screen.getByRole('table').querySelectorAll('tbody tr')).map((row) => {
    const cells = Array.from(row.querySelectorAll('td'));
    const marks = cells.map((cell) => cell.querySelector('svg')?.getAttribute('aria-label') ?? null);
    return { row: row.className, cells: cells.map((cell) => (cell.querySelector('.before') ?? cell).textContent), ...(marks.some(Boolean) && { marks }) };
  });
}

async function downloads() {
  const button = await screen.findByRole('button', { name: 'Download' });
  fireEvent.click(button);
  return within(screen.getByRole('list', { name: 'Formats' }))
    .getAllByRole('link')
    .map((link) => [link.textContent, link.getAttribute('href'), link.getAttribute('download')]);
}

function shown() {
  return Array.from(document.querySelectorAll('.request .verb, .request .url')).map((part) => part.textContent);
}

function asked(requests: URL[]) {
  return requests.filter(({ pathname }) => /\/(delta|aggregate)$/.test(pathname)).map(({ pathname, search }) => `${pathname}${search}`);
}

describe('Entity data', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2021-06-15T12:00:00.000Z'), toFake: ['Date'] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('the page', () => {
    it('shows the entity under a trail that leads back to its timeline, with the change set on screen in the picker', async () => {
      const requests = stub();
      renderAt(`${AT}/5`);
      await waitFor(() => expect(summary()).toBe('1 set · 0 deleted'));
      expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('VAT Rate');
      const trail = screen.getByRole('navigation', { name: 'Breadcrumb' });
      expect(trail.textContent).toBe('ProductionEntitiesVAT Rate v1Change set 5');
      expect(within(trail).getByRole('link', { name: 'VAT Rate v1' }).getAttribute('href')).toBe('/production/entities/VAT%20Rate/v1');
      expect((await picker()).getByRole('button').textContent).toBe('#5Reduced rate riseJan 1, 2021, 12:00 AMlive');
      expect(sent(requests, 'delta')).toEqual(['?fby_change_set_id=5']);
      expect(sent(requests, 'aggregate')).toEqual([]);
      expect(sent(requests, 'change-sets')).toEqual(['']);
    });

    it('opens the timeline of another version from the switcher beside the title', async () => {
      stub();
      renderAt(`${AT}/7?code=Reduced&fby_view=aggregate`);
      const versions = within(await screen.findByRole('navigation', { name: 'Version' })).getAllByRole('link');
      expect(versions.map((link) => [link.textContent, link.getAttribute('href'), link.getAttribute('aria-current')])).toEqual([
        ['v1', '/production/entities/VAT%20Rate/v1', 'page'],
        ['v2', '/production/entities/VAT%20Rate/v2', null],
      ]);
    });

    it('says when the change set took effect, when it was applied and its file, on one line under the picker', async () => {
      stub({ '/config.json': { body: { servers: [{ ...SERVERS[0], migrationsUrl: MIGRATIONS_URL }, SERVERS[1]] } } });
      renderAt(`${AT}/7`);
      await waitFor(() => expect(summary()).toBe('3 set · 1 deleted'));
      expect(details()).toEqual([
        ['Effective from', 'Jan 1, 2022, 12:00 AM'],
        ['Applied', 'May 1, 2021, 4:45 PM'],
        ['File', '0008.temporary-rates.yaml'],
      ]);
      const file = screen.getByRole('link', { name: '0008.temporary-rates.yaml' });
      expect(file.getAttribute('href')).toBe(`${MIGRATIONS_URL}/0008.temporary-rates.yaml`);
      expect(file.getAttribute('target')).toBe('_blank');
      expect(screen.getByRole('main').textContent).not.toMatch(/authored|applied by/i);
    });

    it('links the file to the address Filby gives for it', async () => {
      const url = 'https://github.com/acme/refdata/blob/4f2a9c1/migrations/0008.temporary-rates.yaml';
      stub({ '/config.json': { body: { servers: [{ ...SERVERS[0], migrationsUrl: MIGRATIONS_URL }, SERVERS[1]] } } }, { changeSets: CHANGE_SETS.map((changeSet) => (changeSet.id === 7 ? { ...changeSet, migration: migration('0008.temporary-rates.yaml', url) } : changeSet)) });
      renderAt(`${AT}/7`);
      await waitFor(() => expect(summary()).toBe('3 set · 1 deleted'));
      const file = screen.getByRole('link', { name: '0008.temporary-rates.yaml' });
      expect(file.getAttribute('href')).toBe(url);
      expect(file.getAttribute('target')).toBe('_blank');
    });

    it('shows the file as text when the server has not been told where its migrations live, and no file when Filby does not know it', async () => {
      stub();
      renderAt(`${AT}/7`);
      await waitFor(() => expect(summary()).toBe('3 set · 1 deleted'));
      expect(details().at(-1)).toEqual(['File', '0008.temporary-rates.yaml']);
      expect(screen.queryByRole('link', { name: '0008.temporary-rates.yaml' })).toBeNull();
      fireEvent.click((await picker()).getByRole('link', { name: 'Older change set' }));
      await waitFor(() => expect(summary()).toBe('1 set · 0 deleted'));
      expect(details()).toEqual([
        ['Effective from', 'Jan 1, 2021, 12:00 AM'],
        ['Applied', 'Dec 1, 2020, 9:00 AM'],
      ]);
    });

    it('has no sentence that explains how to read it', async () => {
      stub();
      renderAt(`${AT}/7`);
      await waitFor(() => expect(grid()).toHaveLength(6));
      expect(screen.getByRole('main').querySelectorAll('p')).toHaveLength(0);
      expect(screen.getByRole('main').querySelectorAll('[title]:not(time):not(.step)')).toHaveLength(0);
      expect(screen.queryByRole('button', { name: 'Share' })).toBeNull();
    });

    it('goes up to the timeline with Escape, keeping the filter', async () => {
      stub();
      renderAt(`${AT}/7?code=Reduced&fby_view=aggregate&fby_page_size=50`);
      await waitFor(() => expect(total()).toBe('1 record'));
      fireEvent.keyDown(window, { key: 'Escape' });
      await waitFor(() => expect(location.pathname).toBe('/production/entities/VAT%20Rate/v1'));
      expect(location.search).toBe('?code=Reduced');
    });

    it('requests the data and links every page under a base path', async () => {
      mountUnder('/filby/');
      const requests = stubApi({ '/filby/config.json': { body: { servers: SERVERS } }, ...serverRoutes('production', { entities: [VAT_RATE] }, '/filby'), ...dataRoutes({ entity: VAT_RATE, changeSets: CHANGE_SETS, deltas: DELTAS, aggregates: AGGREGATES }, '/filby/servers/production/admin') });
      renderAt('/filby/production/entities/VAT%20Rate/v1/change-sets/5');
      await waitFor(() => expect(summary()).toBe('1 set · 0 deleted'));
      expect((await picker()).getByRole('link', { name: 'Newer change set' }).getAttribute('href')).toBe('/filby/production/entities/VAT%20Rate/v1/change-sets/7');
      expect((await views()).getByRole('link', { name: 'Aggregate' }).getAttribute('href')).toBe('/filby/production/entities/VAT%20Rate/v1/change-sets/5?fby_view=aggregate');
      expect(within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getByRole('link', { name: 'VAT Rate v1' }).getAttribute('href')).toBe('/filby/production/entities/VAT%20Rate/v1');
      expect((await downloads())[0]).toEqual(['CSV', '/filby/servers/production/admin/entities/VAT%20Rate/v1/delta?fby_change_set_id=5&fby_format=csv', 'VAT Rate v1 change set 5 delta.csv']);
      expect(requests.map(({ pathname }) => pathname).filter((pathname) => !pathname.startsWith('/filby/'))).toEqual([]);
    });

    it('shows the API error for an entity that does not exist', async () => {
      const missing = { status: 404, body: { error: "Entity 'VAT Rate v9' does not exist" } };
      stub({ '/servers/production/admin/entities/VAT%20Rate/v9': missing, '/servers/production/admin/entities/VAT%20Rate/v9/change-sets': missing });
      renderAt('/production/entities/VAT%20Rate/v9/change-sets/7');
      expect((await screen.findByRole('alert')).textContent).toBe("Error 404 Entity 'VAT Rate v9' does not exist");
      expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('VAT Rate');
    });

    it('shows a 404 for a version that is not a version', async () => {
      const requests = stub();
      renderAt('/production/entities/VAT%20Rate/latest/change-sets/7');
      expect((await screen.findByRole('alert')).textContent).toBe('Error 404 No screen for /production/entities/VAT%20Rate/latest/change-sets/7');
      expect(requests.filter(({ pathname }) => pathname.includes('/change-sets') || pathname.endsWith('/delta'))).toEqual([]);
    });
  });

  describe('change set picker', () => {
    it('steps to the newer change set with the up arrow and to the older with the down arrow, keeping the filter, the view and the page size', async () => {
      stub();
      renderAt(`${AT}/5?code=Reduced&fby_page=2&fby_page_size=1&fby_view=aggregate`);
      const group = await picker();
      const [up, down] = group.getAllByRole('link');
      expect(up?.getAttribute('aria-label')).toBe('Newer change set');
      expect(up?.getAttribute('href')).toBe(`${AT}/7?code=Reduced&fby_page_size=1&fby_view=aggregate`);
      expect(down?.getAttribute('aria-label')).toBe('Older change set');
      expect(down?.getAttribute('href')).toBe(`${AT}/2?code=Reduced&fby_page_size=1&fby_view=aggregate`);
      fireEvent.click(up as HTMLElement);
      await waitFor(() => expect(location.pathname).toBe(`${AT}/7`));
      expect(group.getByRole('button').textContent).toBe('#7Temporary ratesJan 1, 2022, 12:00 AM');
      expect(group.getByRole('link', { name: 'Newer change set' }).getAttribute('aria-disabled')).toBe('true');
    });

    it('lists the change sets that touched the entity, newest first, and jumps to the chosen one', async () => {
      stub();
      renderAt(`${AT}/5`);
      const group = await picker();
      fireEvent.click(group.getByRole('button'));
      const items = within(group.getByRole('list', { name: 'Change sets' })).getAllByRole('link');
      expect(items.map((item) => item.textContent)).toEqual(['#7Temporary ratesJan 1, 2022, 12:00 AM', '#5Reduced rate riseliveJan 1, 2021, 12:00 AM', '#2VAT ratesJan 1, 2020, 12:00 AM']);
      fireEvent.click(items[2] as HTMLElement);
      await waitFor(() => expect(location.pathname).toBe(`${AT}/2`));
      await waitFor(() => expect(summary()).toBe('3 set · 0 deleted'));
    });
  });

  describe('delta', () => {
    it('opens on the delta, with a column for each field and none for what happened', async () => {
      stub();
      renderAt(`${AT}/7`);
      await waitFor(() => expect(headings()).toEqual(['codeKEY', 'name', 'rate']));
      expect((await views()).getAllByRole('link').map((link) => [link.textContent, link.getAttribute('aria-current')])).toEqual([
        ['Delta', 'true'],
        ['Aggregate', null],
      ]);
      expect(screen.getByRole('main').textContent).not.toMatch(/SET|DELETE/);
    });

    it('shows a new record as one row', async () => {
      stub();
      renderAt(`${AT}/7`);
      await waitFor(() => expect(grid()[0]).toEqual({ row: 'new', cells: ['Family', 'Family attractions', '5.00'] }));
      expect(grid()[1]?.row).not.toBe('old');
    });

    it('shows an updated record with a second row that holds the old value of each field that changed, each with an elbow arrow, and nothing in the others', async () => {
      stub();
      renderAt(`${AT}/7`);
      await waitFor(() => expect(grid()).toHaveLength(6));
      expect(grid().slice(1, 3)).toEqual([
        { row: 'updated', cells: ['Reduced', 'Reduced rate', '5.00'] },
        { row: 'old', cells: ['', '', '12.50'], marks: [null, null, 'Replaced'] },
      ]);
      const elbow = within(screen.getByRole('table')).getByRole('img', { name: 'Replaced' });
      expect(elbow.getAttribute('class')).toBe('mark elbow');
      expect(elbow.closest('.old-value')?.querySelector('.before')?.textContent).toBe('12.50');
    });

    it('shows a record set again with the values it had as an update, with a bracket in place of each arrow', async () => {
      stub();
      renderAt(`${AT}/7`);
      await waitFor(() => expect(grid()).toHaveLength(6));
      expect(grid().slice(3, 5)).toEqual([
        { row: 'again', cells: ['Standard', 'Standard rate', '20.00'] },
        { row: 'old', cells: ['', 'Standard rate', '20.00'], marks: [null, 'Unchanged', 'Unchanged'] },
      ]);
      expect(
        within(screen.getByRole('table'))
          .getAllByRole('img', { name: 'Unchanged' })
          .map((bracket) => bracket.getAttribute('class')),
      ).toEqual(['mark bracket', 'mark bracket']);
    });

    it('shows a deleted record as one row, crossed out, with the values it had', async () => {
      stub();
      renderAt(`${AT}/7`);
      await waitFor(() => expect(grid()).toHaveLength(6));
      expect(grid()[5]).toEqual({ row: 'deleted', cells: ['Zero', 'Zero rate', '0.00'] });
      expect(Array.from(screen.getByRole('table').querySelectorAll('del')).map((value) => value.textContent)).toEqual(['Zero', 'Zero rate', '0.00']);
      expect(screen.getByRole('table').querySelectorAll('tr:not(.deleted) del')).toHaveLength(0);
    });

    it('shows the key alone for a deleted record that did not exist', async () => {
      stub({}, { deltas: { ...DELTAS, 5: [{ action: 'DELETE', record: { code: 'Luxury' }, previous: null }] } });
      renderAt(`${AT}/5`);
      await waitFor(() => expect(grid()).toEqual([{ row: 'deleted', cells: ['Luxury', '', ''] }]));
      expect(summary()).toBe('0 set · 1 deleted');
    });

    it('counts the records the change set set and deleted beside the filters', async () => {
      stub();
      renderAt(`${AT}/7`);
      await waitFor(() => expect(summary()).toBe('3 set · 1 deleted'));
      fireEvent.click((await picker()).getByRole('link', { name: 'Older change set' }));
      await waitFor(() => expect(summary()).toBe('1 set · 0 deleted'));
    });

    it('shows old values the same way as new ones, with dates in local time and nulls muted', async () => {
      const opened = entity({ name: 'Opening', fields: [field('code', 'TEXT', { key: true }), field('opened', 'TIMESTAMP WITH TIME ZONE', { nullable: true }), field('surfaces', 'beach_surface[]')] });
      const delta: DeltaEntry[] = [{ action: 'SET', record: { code: 'DC', opened: '2020-03-01T00:00:00.000Z', surfaces: ['Sandy'] }, previous: { code: 'DC', opened: null, surfaces: ['Sandy', 'Rocky'] } }];
      stub({}, { entity: opened, changeSets: [touching({ id: 4 })], deltas: { 4: delta }, aggregates: {} });
      renderAt('/production/entities/Opening/v1/change-sets/4');
      await waitFor(() =>
        expect(grid()).toEqual([
          { row: 'updated', cells: ['DC', 'Mar 1, 2020, 12:00 AM', 'Sandy'] },
          { row: 'old', cells: ['', 'null', 'Sandy, Rocky'], marks: [null, 'Replaced', 'Replaced'] },
        ]),
      );
      expect(screen.getByText('null').className).toBe('null');
    });

    it('has the fields the entity carries at the change set, and takes a field that ALTER_ENTITY has just added as null before', async () => {
      const noted = entity({ name: 'Note', fields: [field('code', 'TEXT', { key: true }), field('name'), field('note', 'TEXT', { nullable: true, since: 4 })] });
      const deltas: Record<number, DeltaEntry[]> = {
        3: [{ action: 'SET', record: { code: 'A', name: 'Alpha' }, previous: null }],
        4: [
          { action: 'SET', record: { code: 'A', name: 'Alpha', note: 'Checked' }, previous: { code: 'A', name: 'Alpha' } },
          { action: 'SET', record: { code: 'B', name: 'Beta', note: null }, previous: { code: 'B', name: 'Beta' } },
        ],
      };
      stub({}, { entity: noted, changeSets: [touching({ id: 3 }), touching({ id: 4, effective: '2021-01-01T00:00:00.000Z' })], deltas, aggregates: { 3: [{ code: 'A', name: 'Alpha' }] } });
      renderAt('/production/entities/Note/v1/change-sets/3');
      await waitFor(() => expect(headings()).toEqual(['codeKEY', 'name']));
      expect(grid()).toEqual([{ row: 'new', cells: ['A', 'Alpha'] }]);
      fireEvent.click((await views()).getByRole('link', { name: 'Aggregate' }));
      await waitFor(() => expect(total()).toBe('1 record'));
      expect(headings()).toEqual(['codeKEY', 'name']);
      fireEvent.click((await views()).getByRole('link', { name: 'Delta' }));
      await waitFor(() => expect(location.search).toBe(''));
      fireEvent.click((await picker()).getByRole('link', { name: 'Newer change set' }));
      await waitFor(() => expect(headings()).toEqual(['codeKEY', 'name', 'note']));
      expect(grid()).toEqual([
        { row: 'updated', cells: ['A', 'Alpha', 'Checked'] },
        { row: 'old', cells: ['', '', 'null'], marks: [null, null, 'Replaced'] },
        { row: 'again', cells: ['B', 'Beta', 'null'] },
        { row: 'old', cells: ['', 'Beta', 'null'], marks: [null, 'Unchanged', 'Unchanged'] },
      ]);
    });

    it('says when the change set changed no records', async () => {
      stub({}, { deltas: { ...DELTAS, 5: [] } });
      renderAt(`${AT}/5`);
      expect(await screen.findByText('No changes')).toBeTruthy();
      expect(screen.queryByRole('table')).toBeNull();
      expect(summary()).toBe('0 set · 0 deleted');
    });

    it("shows Filby's error, keeping the picker and the filters", async () => {
      stub({ [`${ADMIN}/delta`]: { status: 400, body: { error: 'Change set 99 does not exist' } } });
      renderAt(`${AT}/99`);
      expect((await screen.findByRole('alert')).textContent).toBe('Error 400 Change set 99 does not exist');
      expect((await picker()).getByRole('button').textContent).toBe('#99');
      expect(await filters()).toBeTruthy();
    });
  });

  describe('aggregate', () => {
    it('shows every record as it stands at the change set in place of the delta, and counts the records', async () => {
      const requests = stub();
      renderAt(`${AT}/7`);
      await waitFor(() => expect(grid()).toHaveLength(6));
      const aggregate = (await views()).getByRole('link', { name: 'Aggregate' });
      expect(aggregate.getAttribute('href')).toBe(`${AT}/7?fby_view=aggregate`);
      fireEvent.click(aggregate);
      await waitFor(() => expect(location.search).toBe('?fby_view=aggregate'));
      await waitFor(() => expect(total()).toBe('3 records'));
      expect(headings()).toEqual(['codeKEY', 'name', 'rate']);
      expect(grid()).toEqual([
        { row: '', cells: ['Family', 'Family attractions', '5.00'] },
        { row: '', cells: ['Reduced', 'Reduced rate', '5.00'] },
        { row: '', cells: ['Standard', 'Standard rate', '20.00'] },
      ]);
      expect(screen.getAllByRole('table')).toHaveLength(1);
      expect((await views()).getAllByRole('link').map((link) => link.getAttribute('aria-current'))).toEqual([null, 'true']);
      expect(sent(requests, 'aggregate')).toEqual(['?fby_change_set_id=7']);
    });

    it('keeps the choice when stepping to another change set, and goes back to the delta from the switch', async () => {
      const requests = stub();
      renderAt(`${AT}/7?fby_view=aggregate`);
      await waitFor(() => expect(total()).toBe('3 records'));
      fireEvent.click((await picker()).getByRole('link', { name: 'Older change set' }));
      await waitFor(() => expect(location.pathname).toBe(`${AT}/5`));
      expect(location.search).toBe('?fby_view=aggregate');
      await waitFor(() => expect(grid().map(({ cells }) => cells[2])).toEqual(['12.50', '20.00', '0.00']));
      expect(sent(requests, 'aggregate')).toEqual(['?fby_change_set_id=7', '?fby_change_set_id=5']);
      expect(sent(requests, 'delta')).toEqual([]);
      const delta = (await views()).getByRole('link', { name: 'Delta' });
      expect(delta.getAttribute('href')).toBe(`${AT}/5`);
      fireEvent.click(delta);
      await waitFor(() => expect(summary()).toBe('1 set · 0 deleted'));
    });

    it('says when there are no records', async () => {
      stub({}, { aggregates: {} });
      renderAt(`${AT}/7?fby_view=aggregate`);
      expect(await screen.findByText('No records')).toBeTruthy();
      expect(total()).toBeUndefined();
    });
  });

  describe('key filter', () => {
    it('offers the key fields of the entity and takes a typed value', async () => {
      stub();
      renderAt(`${AT}/7`);
      const bar = await filters();
      fireEvent.click(bar.getByRole('button', { name: 'Filter' }));
      expect(
        within(bar.getByRole('list', { name: 'Parameters' }))
          .getAllByRole('button')
          .map((button) => button.textContent),
      ).toEqual(['code is']);
      fireEvent.click(bar.getByRole('button', { name: /^code/ }));
      expect(within(bar.getByRole('form')).getAllByRole('textbox')).toHaveLength(1);
    });

    it('narrows the delta and its count to the matching record, back on the first page', async () => {
      const requests = stub();
      renderAt(`${AT}/7?fby_page=2&fby_page_size=2`);
      await waitFor(() => expect(summary()).toBe('3 set · 1 deleted'));
      await filterBy(/^code/, 'Reduced');
      await waitFor(() => expect(location.search).toBe('?code=Reduced&fby_page_size=2'));
      await waitFor(() => expect(summary()).toBe('1 set · 0 deleted'));
      expect(await pills()).toEqual(['code is Reduced']);
      expect(grid()).toEqual([
        { row: 'updated', cells: ['Reduced', 'Reduced rate', '5.00'] },
        { row: 'old', cells: ['', '', '12.50'], marks: [null, null, 'Replaced'] },
      ]);
      expect(sent(requests, 'delta')).toEqual(['?fby_change_set_id=7&fby_page=2&fby_page_size=2', '?fby_change_set_id=7&code=Reduced&fby_page_size=2']);
      expect(sent(requests, 'change-sets')).toEqual(['', '?code=Reduced']);
    });

    it('stays as the view and the change set change, and on the way back to the timeline', async () => {
      const requests = stub();
      renderAt(`${AT}/7?code=Zero`);
      await waitFor(() => expect(summary()).toBe('0 set · 1 deleted'));
      expect(within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getByRole('link', { name: 'VAT Rate v1' }).getAttribute('href')).toBe('/production/entities/VAT%20Rate/v1?code=Zero');
      fireEvent.click((await views()).getByRole('link', { name: 'Aggregate' }));
      await waitFor(() => expect(location.search).toBe('?code=Zero&fby_view=aggregate'));
      expect(await screen.findByText('No records')).toBeTruthy();
      fireEvent.click((await picker()).getByRole('link', { name: 'Older change set' }));
      await waitFor(() => expect(location.pathname).toBe(`${AT}/5`));
      expect(location.search).toBe('?code=Zero&fby_view=aggregate');
      await waitFor(() => expect(grid()).toEqual([{ row: '', cells: ['Zero', 'Zero rate', '0.00'] }]));
      expect(await pills()).toEqual(['code is Zero']);
      expect(sent(requests, 'aggregate')).toEqual(['?fby_change_set_id=7&code=Zero', '?fby_change_set_id=5&code=Zero']);
      fireEvent.click(within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getByRole('link', { name: 'VAT Rate v1' }));
      await waitFor(() => expect(location.pathname).toBe('/production/entities/VAT%20Rate/v1'));
      expect(location.search).toBe('?code=Zero');
      expect(await pills()).toEqual(['code is Zero']);
      await waitFor(() => expect(Array.from(screen.getByRole('main').querySelectorAll('ol.history .what')).map((entry) => entry.textContent)).toEqual(['#7Temporary rates', '#2VAT rates']));
    });

    it('comes with the change set from a filtered timeline', async () => {
      stub();
      renderAt('/production/entities/VAT%20Rate/v1?code=Zero');
      fireEvent.click(await screen.findByText('Temporary rates'));
      await waitFor(() => expect(location.pathname).toBe(`${AT}/7`));
      expect(location.search).toBe('?code=Zero');
      await waitFor(() => expect(grid()).toEqual([{ row: 'deleted', cells: ['Zero', 'Zero rate', '0.00'] }]));
    });

    it('keeps every change set that touched the entity in the picker, and shows no changes at one that did not touch the record', async () => {
      stub();
      renderAt(`${AT}/5?code=Zero`);
      expect(await screen.findByText('No changes')).toBeTruthy();
      expect(summary()).toBe('0 set · 0 deleted');
      const group = await picker();
      expect(group.getByRole('button').textContent).toBe('#5Reduced rate riseJan 1, 2021, 12:00 AMlive');
      expect(group.getByRole('link', { name: 'Newer change set' }).getAttribute('href')).toBe(`${AT}/7?code=Zero`);
      expect(group.getByRole('link', { name: 'Older change set' }).getAttribute('href')).toBe(`${AT}/2?code=Zero`);
      expect(details()).toHaveLength(2);
    });

    it('removes a filter with its cross', async () => {
      stub();
      renderAt(`${AT}/7?code=Zero&fby_view=aggregate`);
      expect(await screen.findByText('No records')).toBeTruthy();
      fireEvent.click((await filters()).getByRole('button', { name: 'Remove code' }));
      await waitFor(() => expect(location.search).toBe('?fby_view=aggregate'));
      await waitFor(() => expect(total()).toBe('3 records'));
    });

    it("shows Filby's error for a field outside the key", async () => {
      stub();
      renderAt(`${AT}/7?rate=20.00`);
      expect((await screen.findByRole('alert')).textContent).toBe("Error 400 Unknown parameter 'rate'");
      expect(screen.getAllByRole('alert')).toHaveLength(1);
      expect(total()).toBeUndefined();
    });
  });

  describe('download', () => {
    it('offers CSV for the delta', async () => {
      stub();
      renderAt(`${AT}/7`);
      await waitFor(() => expect(grid()).toHaveLength(6));
      expect(screen.queryByRole('list', { name: 'Formats' })).toBeNull();
      expect(await downloads()).toEqual([['CSV', `${ADMIN}/delta?fby_change_set_id=7&fby_format=csv`, 'VAT Rate v1 change set 7 delta.csv']]);
    });

    it('offers CSV and JSON for the aggregate', async () => {
      stub();
      renderAt(`${AT}/7?fby_view=aggregate`);
      await waitFor(() => expect(total()).toBe('3 records'));
      expect(await downloads()).toEqual([
        ['CSV', `${ADMIN}/aggregate?fby_change_set_id=7&fby_format=csv`, 'VAT Rate v1 change set 7 aggregate.csv'],
        ['JSON', `${ADMIN}/aggregate?fby_change_set_id=7&fby_format=json`, 'VAT Rate v1 change set 7 aggregate.json'],
      ]);
    });

    it('downloads the records on screen, with their filter, page and page size', async () => {
      stub();
      renderAt(`${AT}/2?code=Standard&fby_page=1&fby_page_size=50&fby_view=aggregate`);
      await waitFor(() => expect(total()).toBe('1 record'));
      expect((await downloads()).map(([, href]) => href)).toEqual([`${ADMIN}/aggregate?fby_change_set_id=2&code=Standard&fby_page=1&fby_page_size=50&fby_format=csv`, `${ADMIN}/aggregate?fby_change_set_id=2&code=Standard&fby_page=1&fby_page_size=50&fby_format=json`]);
    });

    it('closes the menu with Escape or a press elsewhere, without leaving the page', async () => {
      stub();
      renderAt(`${AT}/7`);
      await downloads();
      fireEvent.keyDown(document.body, { key: 'Escape' });
      expect(screen.queryByRole('list', { name: 'Formats' })).toBeNull();
      expect(location.pathname).toBe(`${AT}/7`);
      await downloads();
      fireEvent.pointerDown(document.body);
      expect(screen.queryByRole('list', { name: 'Formats' })).toBeNull();
    });
  });

  describe('request', () => {
    const ADDRESSED = { body: { servers: [{ id: 'production', name: 'Production', apiUrl: 'https://filby.example.com/reference', adminUrl: 'https://filby.example.com/manage' }] } };
    const MANAGE = 'https://filby.example.com/manage';
    const HANDLER = '/servers/production/admin';
    const VAT_RATES = '/entities/VAT%20Rate/v1';
    const SEASONS = '/entities/Park%20Season/v2';

    const DC_GUESTS = { park_code: 'DC', type: 'Guests', opens: 'March' };
    const DC_OWNERS = { park_code: 'DC', type: 'Owners', opens: 'February' };
    const PV_GUESTS = { park_code: 'PV', type: 'Guests', opens: 'April' };

    const SEASON_DATA: Data = {
      entity: entity({ name: 'Park Season', version: 2, fields: [field('park_code', 'TEXT', { key: true }), field('type', 'TEXT', { key: true }), field('opens')], projections: [] }),
      changeSets: [touching({ id: 6 })],
      deltas: { 6: [DC_GUESTS, DC_OWNERS, PV_GUESTS].map((record) => ({ action: 'SET', record, previous: null })) },
      aggregates: { 6: [DC_GUESTS, DC_OWNERS, PV_GUESTS] },
    };

    it("shows the request for the delta on screen at the server's admin address, with the key filter, the page and the page size", async () => {
      const requests = stub({ '/config.json': ADDRESSED }, SEASON_DATA);
      renderAt(`/production${SEASONS}/change-sets/6?park_code=DC&fby_page=2&fby_page_size=1`);
      await waitFor(() => expect(grid()).toEqual([{ row: 'new', cells: ['DC', 'Owners', 'February'] }]));
      expect(shown()).toEqual(['GET', `${MANAGE}${SEASONS}/delta?fby_change_set_id=6&park_code=DC&fby_page=2&fby_page_size=1`]);
      expect(asked(requests)).toEqual([`${HANDLER}${SEASONS}/delta?fby_change_set_id=6&park_code=DC&fby_page=2&fby_page_size=1`]);
      expect(requests.map(({ origin }) => origin).filter((origin) => origin !== 'http://localhost')).toEqual([]);
    });

    it('shows the request for the aggregate when the switch changes, and for each page of it', async () => {
      const requests = stub({ '/config.json': ADDRESSED }, SEASON_DATA);
      renderAt(`/production${SEASONS}/change-sets/6?park_code=DC&fby_page_size=1`);
      await waitFor(() => expect(grid()).toEqual([{ row: 'new', cells: ['DC', 'Guests', 'March'] }]));
      expect(shown()).toEqual(['GET', `${MANAGE}${SEASONS}/delta?fby_change_set_id=6&park_code=DC&fby_page_size=1`]);

      fireEvent.click((await views()).getByRole('link', { name: 'Aggregate' }));
      await waitFor(() => expect(location.search).toBe('?park_code=DC&fby_page_size=1&fby_view=aggregate'));
      await waitFor(() => expect(grid()).toEqual([{ row: '', cells: ['DC', 'Guests', 'March'] }]));
      expect(shown()).toEqual(['GET', `${MANAGE}${SEASONS}/aggregate?fby_change_set_id=6&park_code=DC&fby_page_size=1`]);

      fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
      await waitFor(() => expect(grid()).toEqual([{ row: '', cells: ['DC', 'Owners', 'February'] }]));
      expect(shown()).toEqual(['GET', `${MANAGE}${SEASONS}/aggregate?fby_change_set_id=6&park_code=DC&fby_page=2&fby_page_size=1`]);

      expect(asked(requests)).toEqual([
        `${HANDLER}${SEASONS}/delta?fby_change_set_id=6&park_code=DC&fby_page_size=1`,
        `${HANDLER}${SEASONS}/aggregate?fby_change_set_id=6&park_code=DC&fby_page_size=1`,
        `${HANDLER}${SEASONS}/aggregate?fby_change_set_id=6&park_code=DC&fby_page=2&fby_page_size=1`,
      ]);
      expect(requests.map(({ origin }) => origin).filter((origin) => origin !== 'http://localhost')).toEqual([]);
    });

    it('copies the address of the delta as it is shown', async () => {
      const writeText = stubClipboard();
      stub({ '/config.json': ADDRESSED });
      renderAt(`${AT}/7?code=Zero`);
      await waitFor(() => expect(grid()).toEqual([{ row: 'deleted', cells: ['Zero', 'Zero rate', '0.00'] }]));
      fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
      expect(await screen.findByRole('button', { name: 'Copied' })).toBeTruthy();
      expect(writeText.mock.calls).toEqual([[`${MANAGE}${VAT_RATES}/delta?fby_change_set_id=7&code=Zero`]]);
    });

    it('copies the address of the aggregate as it is shown', async () => {
      const writeText = stubClipboard();
      stub({ '/config.json': ADDRESSED });
      renderAt(`${AT}/2?fby_page=2&fby_page_size=2&fby_view=aggregate`);
      await waitFor(() => expect(grid()).toEqual([{ row: '', cells: ['Zero', 'Zero rate', '0.00'] }]));
      fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
      expect(await screen.findByRole('button', { name: 'Copied' })).toBeTruthy();
      expect(writeText.mock.calls).toEqual([[`${MANAGE}${VAT_RATES}/aggregate?fby_change_set_id=2&fby_page=2&fby_page_size=2`]]);
    });

    it('shows the path alone for a server that has no address, and copies it', async () => {
      const writeText = stubClipboard();
      const requests = stub();
      renderAt(`${AT}/7?fby_page=2&fby_page_size=3`);
      await waitFor(() => expect(grid()).toEqual([{ row: 'deleted', cells: ['Zero', 'Zero rate', '0.00'] }]));
      expect(shown()).toEqual(['GET', `${VAT_RATES}/delta?fby_change_set_id=7&fby_page=2&fby_page_size=3`]);
      expect(asked(requests)).toEqual([`${HANDLER}${VAT_RATES}/delta?fby_change_set_id=7&fby_page=2&fby_page_size=3`]);
      fireEvent.click(screen.getByRole('button', { name: 'Copy' }));
      expect(await screen.findByRole('button', { name: 'Copied' })).toBeTruthy();
      expect(writeText.mock.calls).toEqual([[`${VAT_RATES}/delta?fby_change_set_id=7&fby_page=2&fby_page_size=3`]]);
    });

    it("holds neither the view, the path the UI is mounted under nor the address of the UI's handler", async () => {
      mountUnder('/filby/');
      const requests = stubApi({ '/filby/config.json': { body: { servers: SERVERS } }, ...serverRoutes('production', { entities: [VAT_RATE] }, '/filby'), ...dataRoutes({ entity: VAT_RATE, changeSets: CHANGE_SETS, deltas: DELTAS, aggregates: AGGREGATES }, `/filby${HANDLER}`) });
      renderAt(`/filby${AT}/5?code=Reduced&fby_view=aggregate`);
      await waitFor(() => expect(total()).toBe('1 record'));
      expect(shown()).toEqual(['GET', `${VAT_RATES}/aggregate?fby_change_set_id=5&code=Reduced`]);
      expect(asked(requests)).toEqual([`/filby${HANDLER}${VAT_RATES}/aggregate?fby_change_set_id=5&code=Reduced`]);
    });

    it('shows what was sent, not what the address of the page asks for', async () => {
      const requests = stub({ '/config.json': ADDRESSED });
      renderAt(`${AT}/2?fby_format=csv&fby_view=aggregate&fby_change_set_id=7&fby_page_size=2&fby_page=2&fby_open=0`);
      await waitFor(() => expect(grid()).toEqual([{ row: '', cells: ['Zero', 'Zero rate', '0.00'] }]));
      expect(shown()).toEqual(['GET', `${MANAGE}${VAT_RATES}/aggregate?fby_change_set_id=2&fby_page=2&fby_page_size=2`]);
      expect(asked(requests)).toEqual([`${HANDLER}${VAT_RATES}/aggregate?fby_change_set_id=2&fby_page=2&fby_page_size=2`]);
    });

    it('shows the request that Filby refused, above its error', async () => {
      stub();
      renderAt(`${AT}/7?rate=20.00`);
      const alert = await screen.findByRole('alert');
      expect(alert.textContent).toBe("Error 400 Unknown parameter 'rate'");
      expect(shown()).toEqual(['GET', `${VAT_RATES}/delta?fby_change_set_id=7&rate=20.00`]);
      expect(document.querySelector('.request')?.nextElementSibling).toBe(alert);
    });

    it('sits beneath the filters, directly above the records', async () => {
      stub();
      renderAt(`${AT}/7`);
      await waitFor(() => expect(grid()).toHaveLength(6));
      expect(document.querySelectorAll('.request')).toHaveLength(1);
      const request = document.querySelector('.request');
      expect(request?.previousElementSibling?.contains(screen.getByRole('group', { name: 'Filters' }))).toBe(true);
      expect(request?.nextElementSibling?.contains(screen.getByRole('table'))).toBe(true);
    });

    it('stays directly above the records of a change set that was re-issued', async () => {
      stub({}, { changeSets: [CHANGE_SETS[0] as EntityChangeSet, { ...(CHANGE_SETS[2] as EntityChangeSet), id: 9, reissuedFrom: 7 }], deltas: { ...DELTAS, 9: DELTAS[7] as DeltaEntry[] } });
      renderAt(`${AT}/7`);
      await waitFor(() => expect(grid()).toHaveLength(6));
      const request = document.querySelector('.request');
      expect(request?.previousElementSibling?.textContent).toBe('Re-issued as change set 9');
      expect(request?.nextElementSibling?.contains(screen.getByRole('table'))).toBe(true);
      expect(shown()).toEqual(['GET', `${VAT_RATES}/delta?fby_change_set_id=7`]);
    });
  });

  describe('paging', () => {
    it('pages the delta with the Link header and the total, a hundred entries at a time unless the address says otherwise', async () => {
      const requests = stub();
      renderAt(`${AT}/7?fby_page_size=3`);
      await waitFor(() => expect(grid()).toHaveLength(5));
      expect(document.querySelector('.pager')?.textContent).toContain('1–3 of 4');
      expect((screen.getByRole('button', { name: 'Previous page' }) as HTMLButtonElement).disabled).toBe(true);
      fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
      await waitFor(() => expect(location.search).toBe('?fby_page=2&fby_page_size=3'));
      await waitFor(() => expect(grid()).toEqual([{ row: 'deleted', cells: ['Zero', 'Zero rate', '0.00'] }]));
      expect(document.querySelector('.pager')?.textContent).toContain('4–4 of 4');
      expect(summary()).toBe('3 set · 1 deleted');
      expect((screen.getByRole('button', { name: 'Next page' }) as HTMLButtonElement).disabled).toBe(true);
      expect(sent(requests, 'delta')).toEqual(['?fby_change_set_id=7&fby_page_size=3', '?fby_change_set_id=7&fby_page=2&fby_page_size=3']);
    });

    it('starts at a page size of 100 and takes at most 1000', async () => {
      stub();
      renderAt(`${AT}/7?fby_page=2&fby_view=aggregate`);
      const size = (await screen.findByRole('spinbutton')) as HTMLInputElement;
      expect(size.value).toBe('100');
      expect(size.getAttribute('max')).toBe('1000');
      fireEvent.change(size, { target: { value: '5000' } });
      await waitFor(() => expect(location.search).toBe('?fby_page_size=1000&fby_view=aggregate'));
    });

    it('shows only the number of records when they all fit on one page, and nothing beneath a delta that does', async () => {
      stub();
      renderAt(`${AT}/7?fby_view=aggregate`);
      await waitFor(() => expect(total()).toBe('3 records'));
      expect(screen.queryByRole('spinbutton')).toBeNull();
      fireEvent.click((await views()).getByRole('link', { name: 'Delta' }));
      await waitFor(() => expect(summary()).toBe('3 set · 1 deleted'));
      expect(total()).toBeUndefined();
    });

    it('goes back to the first page when the view changes', async () => {
      stub();
      renderAt(`${AT}/7?fby_page=2&fby_page_size=3`);
      await waitFor(() => expect(grid()).toHaveLength(1));
      expect((await views()).getByRole('link', { name: 'Aggregate' }).getAttribute('href')).toBe(`${AT}/7?fby_page_size=3&fby_view=aggregate`);
    });
  });

  describe('change set outside the list', () => {
    it('says that a superseded change set was re-issued, linking to the re-issue, with the id alone in the picker', async () => {
      stub({}, { changeSets: [CHANGE_SETS[0] as EntityChangeSet, { ...(CHANGE_SETS[2] as EntityChangeSet), id: 9, reissuedFrom: 7 }], deltas: { ...DELTAS, 9: DELTAS[7] as DeltaEntry[] } });
      renderAt(`${AT}/7?code=Zero`);
      const link = await screen.findByRole('link', { name: 'change set 9' });
      expect(link.parentElement?.textContent).toBe('Re-issued as change set 9');
      expect(link.getAttribute('href')).toBe(`${AT}/9?code=Zero`);
      expect((await picker()).getByRole('button').textContent).toBe('#7');
      expect(details()).toEqual([]);
      await waitFor(() => expect(grid()).toEqual([{ row: 'deleted', cells: ['Zero', 'Zero rate', '0.00'] }]));
      await waitFor(() => expect(summary()).toBe('0 set · 1 deleted'));
      fireEvent.click((await filters()).getByRole('button', { name: 'Remove code' }));
      await waitFor(() => expect(summary()).toBe('3 set · 1 deleted'));
    });

    it('leaves the count out for a change set with entries that neither the list nor a re-issue names', async () => {
      stub({}, { deltas: { ...DELTAS, 6: DELTAS[7] as DeltaEntry[] } });
      renderAt(`${AT}/6`);
      await waitFor(() => expect(grid()).toHaveLength(6));
      expect(total()).toBeUndefined();
      expect(screen.queryByText(/Re-issued/)).toBeNull();
    });

    it('shows the records at a change set that did not touch the entity, with no note', async () => {
      stub({}, { aggregates: { ...AGGREGATES, 6: AGGREGATES[5] as Document[] } });
      renderAt(`${AT}/6`);
      expect(await screen.findByText('No changes')).toBeTruthy();
      expect(summary()).toBe('0 set · 0 deleted');
      expect((await picker()).getByRole('button').textContent).toBe('#6');
      expect(details()).toEqual([]);
      expect(screen.queryByText(/Re-issued/)).toBeNull();
      fireEvent.click((await views()).getByRole('link', { name: 'Aggregate' }));
      await waitFor(() => expect(total()).toBe('3 records'));
    });
  });

  describe('address', () => {
    it('restores the filter, the view, the page and the page size, and takes the change set from the path', async () => {
      const requests = stub();
      renderAt(`${AT}/2?fby_format=csv&fby_view=aggregate&fby_change_set_id=7&fby_page_size=2&fby_page=2`);
      await waitFor(() => expect(grid()).toEqual([{ row: '', cells: ['Zero', 'Zero rate', '0.00'] }]));
      expect(total()).toBe('Page size3–3 of 3');
      expect((screen.getByRole('spinbutton') as HTMLInputElement).value).toBe('2');
      expect(sent(requests, 'aggregate')).toEqual(['?fby_change_set_id=2&fby_page=2&fby_page_size=2']);
      expect(sent(requests, 'change-sets')).toEqual(['']);
    });
  });
});
