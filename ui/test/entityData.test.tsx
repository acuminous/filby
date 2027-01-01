import { fireEvent, screen, waitFor, within } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { DeltaEntry, Document, EntityChangeSet, EntityDeclaration } from '../src/types';
import { type Routes, SERVERS, type Stub, captureDownloads, entity, field, migration, mountUnder, serverRoutes, stubApi, stubClipboard, touching } from './fixtures';
import { renderAt } from './render';

const ADMIN = '/servers/production/admin/entities/VAT%20Rate/v1';
const AT = '/production/entities/VAT%20Rate/v1/change-sets';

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
  const csv = (rows: Document[]) => [fields.map((column) => column.name), ...rows.map((row) => fields.map((column) => row[column.name]))].map((line) => `${line.join(',')}\r\n`).join('');
  const keyOf = (row: unknown) => JSON.stringify(keys.map((key) => String(((row as DeltaEntry).record ?? (row as Document))[key])));
  const paged = (url: URL, rows: unknown[], formats: string[] = []): Stub => {
    const unknown = refused(url, [...keys, 'fby_change_set_id', 'fby_after', 'fby_before', 'fby_page_size', ...formats]);
    if (unknown) return { status: 400, body: { error: `Unknown parameter '${unknown}'` } };
    const size = Number(url.searchParams.get('fby_page_size') ?? 100);
    const [after, before] = ['fby_after', 'fby_before'].map((name) => url.searchParams.get(name));
    const end = before === null ? rows.length : rows.findIndex((row) => keyOf(row) === before);
    const start = after === null ? (before === null ? 0 : Math.max(end - size, 0)) : rows.findIndex((row) => keyOf(row) === after) + 1;
    const shown = rows.slice(start, Math.min(start + size, end));
    const link = (name: string, row: unknown, rel: string) => `<${url.pathname}?${new URLSearchParams({ [name]: keyOf(row) })}>; rel="${rel}"`;
    const links = shown.length === 0 ? [] : [start > 0 && link('fby_before', shown[0], 'prev'), start + shown.length < rows.length && link('fby_after', shown.at(-1), 'next')].filter(Boolean);
    const paging = { ...(after === null && before === null && { 'X-Total-Count': String(rows.length) }), ...(links.length > 0 && { Link: links.join(', ') }) };
    return url.searchParams.get('fby_format') === 'csv' ? { text: csv(shown as Document[]), headers: { 'Content-Type': 'text/csv; charset=utf-8', ...paging } } : { body: shown, headers: paging };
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
    [`${route}/aggregate`]: (url) => paged(url, (aggregates[Number(url.searchParams.get('fby_change_set_id'))] ?? []).filter(matches(url)), ['fby_format']),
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

async function parts() {
  return within(await screen.findByRole('navigation', { name: 'Data' }));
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

function buttons() {
  return Array.from(document.querySelectorAll('.request button, .response button')).map((button) => button.getAttribute('aria-label'));
}

describe('Entity data', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2021-06-15T12:00:00.000Z'), toFake: ['Date'] });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe('the page', () => {
    it('shows the entity under a trail that leads back to its timeline, with the change set on screen in the picker', async () => {
      const requests = stub();
      renderAt(`${AT}/5`);
      await waitFor(() => expect(total()).toBe('Page size1–3 of 3'));
      expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('VAT Rate');
      const trail = screen.getByRole('navigation', { name: 'Breadcrumb' });
      expect(trail.textContent).toBe('ExampleProductionEntitiesVAT Rate v1Change set 5');
      expect(within(trail).getByRole('link', { name: 'VAT Rate v1' }).getAttribute('href')).toBe('/production/entities/VAT%20Rate/v1');
      expect((await picker()).getByRole('button').textContent).toBe('#5Reduced rate riseJan 1, 2021, 12:00 AMlive');
      expect(sent(requests, 'aggregate')).toEqual(['?fby_change_set_id=5']);
      expect(sent(requests, 'delta')).toEqual([]);
      expect(sent(requests, 'change-sets')).toEqual(['']);
    });

    it('opens the timeline of another version from the switcher beside the title', async () => {
      stub();
      renderAt(`${AT}/7?code=Reduced&fby_part=delta`);
      const versions = within(await screen.findByRole('navigation', { name: 'Version' })).getAllByRole('link');
      expect(versions.map((link) => [link.textContent, link.getAttribute('href'), link.getAttribute('aria-current')])).toEqual([
        ['v1', '/production/entities/VAT%20Rate/v1', 'page'],
        ['v2', '/production/entities/VAT%20Rate/v2', null],
      ]);
    });

    it('says when the change set took effect, when it was applied and its file, on one line under the picker', async () => {
      stub();
      renderAt(`${AT}/7`);
      await waitFor(() => expect(total()).toBe('Page size1–3 of 3'));
      expect(details()).toEqual([
        ['Effective from', 'Jan 1, 2022, 12:00 AM'],
        ['Applied', 'May 1, 2021, 4:45 PM'],
        ['File', '0008.temporary-rates.yaml'],
      ]);
      expect(screen.getByRole('main').textContent).not.toMatch(/authored|applied by/i);
    });

    it('links the file to the address Filby gives for it, in a new tab', async () => {
      const url = 'https://github.com/acme/refdata/blob/4f2a9c1/migrations/0008.temporary-rates.yaml';
      stub({}, { changeSets: CHANGE_SETS.map((changeSet) => (changeSet.id === 7 ? { ...changeSet, migration: migration('0008.temporary-rates.yaml', url) } : changeSet)) });
      renderAt(`${AT}/7`);
      await waitFor(() => expect(total()).toBe('Page size1–3 of 3'));
      const file = screen.getByRole('link', { name: '0008.temporary-rates.yaml' });
      expect(file.getAttribute('href')).toBe(url);
      expect(file.getAttribute('target')).toBe('_blank');
    });

    it('shows the file as text when Filby gives no address for it, and no file when Filby does not know it', async () => {
      stub();
      renderAt(`${AT}/7`);
      await waitFor(() => expect(total()).toBe('Page size1–3 of 3'));
      expect(details().at(-1)).toEqual(['File', '0008.temporary-rates.yaml']);
      expect(screen.queryByRole('link', { name: '0008.temporary-rates.yaml' })).toBeNull();
      fireEvent.click((await picker()).getByRole('link', { name: 'Older change set' }));
      await waitFor(() =>
        expect(details()).toEqual([
          ['Effective from', 'Jan 1, 2021, 12:00 AM'],
          ['Applied', 'Dec 1, 2020, 9:00 AM'],
        ]),
      );
    });

    describe('on a server with a driver', () => {
      const DRIVEN = { '/config.json': { body: { servers: SERVERS.map((server) => ({ ...server, driver: 'repository' })) } }, '/drivers/repository/capabilities': { body: { name: 'Repository', signIn: 'PASSWORD' } }, '/drivers/repository/user': { body: { ok: false, refusal: { reason: 'NOT_SIGNED_IN', message: 'Nobody is signed in' } } } };
      const APPLIED = [
        { namespace: 'default', level: 8, comment: '', applied: '2021-05-01T16:45:00.000Z', file: { name: '0008.temporary-rates.yaml', url: null } },
        { namespace: 'default', level: 3, comment: '', applied: '2019-12-01T10:30:00.000Z', file: { name: '0003.vat-rates.yaml', url: null } },
      ];
      const origins = (answer: (url: URL) => unknown): Routes => ({ ...DRIVEN, '/servers/production/admin/migrations': { body: APPLIED, headers: { 'X-Total-Count': '2' } }, '/servers/production/origin': (url) => ({ body: answer(url) }) });

      it('says who authored and approved the change set, with a link to its commit in a new tab', async () => {
        const requests = stub(origins(() => ({ ok: true, value: { author: { name: 'Derick Example' }, approver: { name: 'Alan Example' }, link: 'https://repository.example.com/commits/abc' } })));
        renderAt(`${AT}/7`);
        await waitFor(() => expect(details().slice(2)).toEqual([['File', '0008.temporary-rates.yaml'], ['Author', 'Derick Example'], ['Approved by', 'Alan Example'], ['Commit', 'View']]));
        const commit = screen.getByRole('link', { name: 'View' });
        expect([commit.getAttribute('href'), commit.getAttribute('target')]).toEqual(['https://repository.example.com/commits/abc', '_blank']);
        expect(requests.filter(({ pathname }) => pathname === '/servers/production/origin').map(({ search }) => search)).toEqual(['?namespace=default&level=8']);
      });

      it('leaves out the approver and the commit of a change set that has none', async () => {
        stub(origins(() => ({ ok: true, value: { author: { name: 'Derick Example' } } })));
        renderAt(`${AT}/7`);
        await waitFor(() => expect(details().slice(2)).toEqual([['File', '0008.temporary-rates.yaml'], ['Author', 'Derick Example']]));
      });

      it('says nothing of the author when the driver refuses', async () => {
        const requests = stub(origins(() => ({ ok: false, refusal: { reason: 'NOT_FOUND', message: 'No change adds the migration' } })));
        renderAt(`${AT}/7`);
        await waitFor(() => expect(requests.some(({ pathname }) => pathname === '/servers/production/origin')).toBe(true));
        await waitFor(() => expect(total()).toBe('Page size1–3 of 3'));
        expect(details()).toHaveLength(3);
      });

      it('says nothing of the author when the read fails', async () => {
        const requests = stub({ ...origins(() => ({})), '/servers/production/origin': { status: 502, body: { error: 'The driver failed' } } });
        renderAt(`${AT}/7`);
        await waitFor(() => expect(requests.some(({ pathname }) => pathname === '/servers/production/origin')).toBe(true));
        await waitFor(() => expect(total()).toBe('Page size1–3 of 3'));
        expect(details()).toHaveLength(3);
        expect(screen.queryByRole('alert')).toBeNull();
      });

      it('does not ask the driver about a file name that the server has applied in more than one namespace', async () => {
        const twice = [...APPLIED, { namespace: 'other', level: 8, comment: '', applied: '2021-05-01T16:45:00.000Z', file: { name: '0008.temporary-rates.yaml', url: null } }];
        const requests = stub({ ...origins(() => ({ ok: true, value: { author: { name: 'Derick Example' } } })), '/servers/production/admin/migrations': { body: twice, headers: { 'X-Total-Count': '3' } } });
        renderAt(`${AT}/7`);
        await waitFor(() => expect(requests.some(({ pathname }) => pathname === '/servers/production/admin/migrations')).toBe(true));
        await waitFor(() => expect(total()).toBe('Page size1–3 of 3'));
        expect(details()).toHaveLength(3);
        expect(requests.some(({ pathname }) => pathname === '/servers/production/origin')).toBe(false);
      });

      it('does not ask the driver about a file that the server has not applied', async () => {
        const requests = stub({ ...origins(() => ({})), '/servers/production/admin/migrations': { body: [], headers: { 'X-Total-Count': '0' } } });
        renderAt(`${AT}/7`);
        await waitFor(() => expect(requests.some(({ pathname }) => pathname === '/servers/production/admin/migrations')).toBe(true));
        await waitFor(() => expect(total()).toBe('Page size1–3 of 3'));
        expect(details()).toHaveLength(3);
        expect(requests.some(({ pathname }) => pathname === '/servers/production/origin')).toBe(false);
      });
    });

    it('has no sentence that explains how to read it', async () => {
      stub();
      renderAt(`${AT}/7?fby_part=delta`);
      await waitFor(() => expect(grid()).toHaveLength(6));
      expect(screen.getByRole('main').querySelectorAll('p')).toHaveLength(0);
      expect(screen.getByRole('main').querySelectorAll('[title]:not(time):not(.step)')).toHaveLength(0);
      expect(screen.queryByRole('button', { name: 'Share' })).toBeNull();
    });

    it('shows no request, for the delta or for any view of the aggregate', async () => {
      stub();
      renderAt(`${AT}/7?fby_part=delta`);
      await waitFor(() => expect(grid()).toHaveLength(6));
      expect(document.querySelector('.request')).toBeNull();
      expect(screen.getByRole('main').textContent).not.toContain('fby_change_set_id');

      fireEvent.click((await parts()).getByRole('link', { name: 'Aggregate' }));
      await waitFor(() => expect(total()).toBe('Page size1–3 of 3'));
      expect(document.querySelector('.request')).toBeNull();
      expect(screen.getByRole('main').textContent).not.toContain('fby_change_set_id');

      fireEvent.click((await views()).getByRole('link', { name: 'JSON' }));
      await screen.findByLabelText('Response body');
      expect(document.querySelector('.request')).toBeNull();
      expect(screen.queryByRole('button', { name: 'Copy URL' })).toBeNull();
      expect(screen.getByRole('main').textContent).not.toContain('fby_change_set_id');
    });

    it('goes up to the timeline with Escape, keeping the filter', async () => {
      stub();
      renderAt(`${AT}/7?code=Reduced&fby_page_size=50&fby_part=delta`);
      await waitFor(() => expect(summary()).toBe('1 set · 0 deleted'));
      fireEvent.keyDown(window, { key: 'Escape' });
      await waitFor(() => expect(location.pathname).toBe('/production/entities/VAT%20Rate/v1'));
      expect(location.search).toBe('?code=Reduced');
    });

    it('requests the data and links every page under a base path', async () => {
      mountUnder('/filby/');
      const requests = stubApi({ '/filby/config.json': { body: { servers: SERVERS } }, ...serverRoutes('production', { entities: [VAT_RATE] }, '/filby'), ...dataRoutes({ entity: VAT_RATE, changeSets: CHANGE_SETS, deltas: DELTAS, aggregates: AGGREGATES }, '/filby/servers/production/admin') });
      renderAt('/filby/production/entities/VAT%20Rate/v1/change-sets/5');
      await waitFor(() => expect(total()).toBe('Page size1–3 of 3'));
      expect((await picker()).getByRole('link', { name: 'Newer change set' }).getAttribute('href')).toBe('/filby/production/entities/VAT%20Rate/v1/change-sets/7');
      expect((await parts()).getByRole('link', { name: 'Delta' }).getAttribute('href')).toBe('/filby/production/entities/VAT%20Rate/v1/change-sets/5?fby_part=delta');
      expect(within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getByRole('link', { name: 'VAT Rate v1' }).getAttribute('href')).toBe('/filby/production/entities/VAT%20Rate/v1');
      const csv = (await views()).getByRole('link', { name: 'CSV' });
      expect(csv.getAttribute('href')).toBe('/filby/production/entities/VAT%20Rate/v1/change-sets/5?fby_view=csv');
      fireEvent.click(csv);
      await screen.findByLabelText('Response body');
      expect(requests.map(({ pathname, search }) => `${pathname}${search}`)).toContain('/filby/servers/production/admin/entities/VAT%20Rate/v1/aggregate?fby_change_set_id=5&fby_format=csv');
      expect(requests.map(({ pathname }) => pathname).filter((pathname) => !pathname.startsWith('/filby/'))).toEqual([]);
    });

    it.each([
      ['the aggregate', 'aggregate', ''],
      ['the aggregate as JSON', 'aggregate', '?fby_view=json'],
      ['the delta', 'delta', '?fby_part=delta'],
    ])('shows an error in place of %s when the server answers with something that is not JSON', async (_, part, query) => {
      stub({ [`${ADMIN}/${part}`]: { text: '<html>Welcome</html>' } });
      renderAt(`${AT}/7${query}`);
      expect((await screen.findByRole('alert')).textContent).toBe('Error The response is not JSON');
      expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('VAT Rate');
      expect(screen.getByRole('complementary')).toBeTruthy();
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
      expect(requests.filter(({ pathname }) => pathname.includes('/change-sets') || pathname.endsWith('/delta') || pathname.endsWith('/aggregate'))).toEqual([]);
    });
  });

  describe('change set picker', () => {
    it('steps to the newer change set with the up arrow and to the older with the down arrow, keeping the filter, the view and the page size', async () => {
      stub();
      renderAt(`${AT}/5?code=Reduced&fby_after=%5B%22Family%22%5D&fby_page=2&fby_page_size=1&fby_part=delta`);
      const group = await picker();
      const [up, down] = group.getAllByRole('link');
      expect(up?.getAttribute('aria-label')).toBe('Newer change set');
      expect(up?.getAttribute('href')).toBe(`${AT}/7?code=Reduced&fby_page_size=1&fby_part=delta`);
      expect(down?.getAttribute('aria-label')).toBe('Older change set');
      expect(down?.getAttribute('href')).toBe(`${AT}/2?code=Reduced&fby_page_size=1&fby_part=delta`);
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
      await waitFor(() => expect(grid().map(({ cells }) => cells[2])).toEqual(['10.00', '20.00', '0.00']));
    });
  });

  describe('delta', () => {
    it('has a column for each field and none for what happened, when the address names the delta and none for what happened', async () => {
      stub();
      renderAt(`${AT}/7?fby_part=delta`);
      await waitFor(() => expect(headings()).toEqual(['codeKEY', 'name', 'rate']));
      expect((await parts()).getAllByRole('link').map((link) => [link.textContent, link.getAttribute('aria-current')])).toEqual([
        ['Delta', 'true'],
        ['Aggregate', null],
      ]);
      expect(screen.getByRole('main').textContent).not.toMatch(/SET|DELETE/);
    });

    it('shows a new record as one row', async () => {
      stub();
      renderAt(`${AT}/7?fby_part=delta`);
      await waitFor(() => expect(grid()[0]).toEqual({ row: 'new', cells: ['Family', 'Family attractions', '5.00'] }));
      expect(grid()[1]?.row).not.toBe('old');
    });

    it('shows an updated record with a second row that holds the old value of each field that changed, each with an elbow arrow, and nothing in the others', async () => {
      stub();
      renderAt(`${AT}/7?fby_part=delta`);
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
      renderAt(`${AT}/7?fby_part=delta`);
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
      renderAt(`${AT}/7?fby_part=delta`);
      await waitFor(() => expect(grid()).toHaveLength(6));
      expect(grid()[5]).toEqual({ row: 'deleted', cells: ['Zero', 'Zero rate', '0.00'] });
      expect(Array.from(screen.getByRole('table').querySelectorAll('del')).map((value) => value.textContent)).toEqual(['Zero', 'Zero rate', '0.00']);
      expect(screen.getByRole('table').querySelectorAll('tr:not(.deleted) del')).toHaveLength(0);
    });

    it('shows the key alone for a deleted record that did not exist', async () => {
      stub({}, { deltas: { ...DELTAS, 5: [{ action: 'DELETE', record: { code: 'Luxury' }, previous: null }] } });
      renderAt(`${AT}/5?fby_part=delta`);
      await waitFor(() => expect(grid()).toEqual([{ row: 'deleted', cells: ['Luxury', '', ''] }]));
      expect(summary()).toBe('0 set · 1 deleted');
    });

    it('counts the records the change set set and deleted beside the filters', async () => {
      stub();
      renderAt(`${AT}/7?fby_part=delta`);
      await waitFor(() => expect(summary()).toBe('3 set · 1 deleted'));
      fireEvent.click((await picker()).getByRole('link', { name: 'Older change set' }));
      await waitFor(() => expect(summary()).toBe('1 set · 0 deleted'));
    });

    it('shows old values the same way as new ones, with dates in local time and nulls muted', async () => {
      const opened = entity({ name: 'Opening', fields: [field('code', 'TEXT', { key: true }), field('opened', 'TIMESTAMP WITH TIME ZONE', { nullable: true }), field('surfaces', 'beach_surface[]')] });
      const delta: DeltaEntry[] = [{ action: 'SET', record: { code: 'DC', opened: '2020-03-01T00:00:00.000Z', surfaces: ['Sandy'] }, previous: { code: 'DC', opened: null, surfaces: ['Sandy', 'Rocky'] } }];
      stub({}, { entity: opened, changeSets: [touching({ id: 4 })], deltas: { 4: delta }, aggregates: {} });
      renderAt('/production/entities/Opening/v1/change-sets/4?fby_part=delta');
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
      renderAt('/production/entities/Note/v1/change-sets/3?fby_part=delta');
      await waitFor(() => expect(headings()).toEqual(['codeKEY', 'name']));
      expect(grid()).toEqual([{ row: 'new', cells: ['A', 'Alpha'] }]);
      fireEvent.click((await parts()).getByRole('link', { name: 'Aggregate' }));
      await waitFor(() => expect(total()).toBe('Page size1–1 of 1'));
      expect(headings()).toEqual(['codeKEY', 'name']);
      fireEvent.click((await parts()).getByRole('link', { name: 'Delta' }));
      await waitFor(() => expect(location.search).toBe('?fby_part=delta'));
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
      renderAt(`${AT}/5?fby_part=delta`);
      expect(await screen.findByText('No changes')).toBeTruthy();
      expect(screen.queryByRole('table')).toBeNull();
      expect(summary()).toBe('0 set · 0 deleted');
    });

    it("shows Filby's error, keeping the picker and the filters", async () => {
      stub({ [`${ADMIN}/delta`]: { status: 400, body: { error: 'Change set 99 does not exist' } } });
      renderAt(`${AT}/99?fby_part=delta`);
      expect((await screen.findByRole('alert')).textContent).toBe('Error 400 Change set 99 does not exist');
      expect((await picker()).getByRole('button').textContent).toBe('#99');
      expect(await filters()).toBeTruthy();
    });
  });

  describe('aggregate', () => {
    it('opens on the aggregate, which is every record as it stands at the change set, and counts the records', async () => {
      const requests = stub();
      renderAt(`${AT}/7`);
      await waitFor(() => expect(total()).toBe('Page size1–3 of 3'));
      expect(headings()).toEqual(['codeKEY', 'name', 'rate']);
      expect(grid()).toEqual([
        { row: '', cells: ['Family', 'Family attractions', '5.00'] },
        { row: '', cells: ['Reduced', 'Reduced rate', '5.00'] },
        { row: '', cells: ['Standard', 'Standard rate', '20.00'] },
      ]);
      expect(screen.getAllByRole('table')).toHaveLength(1);
      expect((await parts()).getAllByRole('link').map((link) => [link.textContent, link.getAttribute('href'), link.getAttribute('aria-current')])).toEqual([
        ['Delta', `${AT}/7?fby_part=delta`, null],
        ['Aggregate', `${AT}/7`, 'true'],
      ]);
      expect(sent(requests, 'aggregate')).toEqual(['?fby_change_set_id=7']);
      expect(sent(requests, 'delta')).toEqual([]);
    });

    it('keeps the choice of the aggregate or the delta when stepping to another change set, and names only the delta in the address', async () => {
      const requests = stub();
      renderAt(`${AT}/7`);
      await waitFor(() => expect(total()).toBe('Page size1–3 of 3'));
      fireEvent.click((await picker()).getByRole('link', { name: 'Older change set' }));
      await waitFor(() => expect(location.pathname).toBe(`${AT}/5`));
      expect(location.search).toBe('');
      await waitFor(() => expect(grid().map(({ cells }) => cells[2])).toEqual(['12.50', '20.00', '0.00']));
      expect(sent(requests, 'aggregate')).toEqual(['?fby_change_set_id=7', '?fby_change_set_id=5']);
      expect(sent(requests, 'delta')).toEqual([]);
      const delta = (await parts()).getByRole('link', { name: 'Delta' });
      expect(delta.getAttribute('href')).toBe(`${AT}/5?fby_part=delta`);
      fireEvent.click(delta);
      await waitFor(() => expect(summary()).toBe('1 set · 0 deleted'));
      expect(location.search).toBe('?fby_part=delta');
      fireEvent.click((await picker()).getByRole('link', { name: 'Newer change set' }));
      await waitFor(() => expect(summary()).toBe('3 set · 1 deleted'));
      expect(location.search).toBe('?fby_part=delta');
      expect(sent(requests, 'delta')).toEqual(['?fby_change_set_id=5', '?fby_change_set_id=7']);
      const aggregate = (await parts()).getByRole('link', { name: 'Aggregate' });
      expect(aggregate.getAttribute('href')).toBe(`${AT}/7`);
      fireEvent.click(aggregate);
      await waitFor(() => expect(total()).toBe('Page size1–3 of 3'));
      expect(location.search).toBe('');
    });

    it('says when there are no records', async () => {
      stub({}, { aggregates: {} });
      renderAt(`${AT}/7`);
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
      renderAt(`${AT}/7?fby_after=%5B%22Reduced%22%5D&fby_page=2&fby_page_size=2&fby_part=delta`);
      await waitFor(() => expect(summary()).toBe('3 set · 1 deleted'));
      await filterBy(/^code/, 'Reduced');
      await waitFor(() => expect(location.search).toBe('?code=Reduced&fby_page_size=2&fby_part=delta'));
      await waitFor(() => expect(summary()).toBe('1 set · 0 deleted'));
      expect(await pills()).toEqual(['code is Reduced']);
      expect(grid()).toEqual([
        { row: 'updated', cells: ['Reduced', 'Reduced rate', '5.00'] },
        { row: 'old', cells: ['', '', '12.50'], marks: [null, null, 'Replaced'] },
      ]);
      expect(sent(requests, 'delta')).toEqual(['?fby_change_set_id=7&fby_after=%5B%22Reduced%22%5D&fby_page_size=2', '?fby_change_set_id=7&fby_page_size=1', '?fby_change_set_id=7&code=Reduced&fby_page_size=2']);
      expect(sent(requests, 'change-sets')).toEqual(['', '?code=Reduced']);
    });

    it('stays as the view and the change set change, and on the way back to the timeline', async () => {
      const requests = stub();
      renderAt(`${AT}/7?code=Zero&fby_part=delta`);
      await waitFor(() => expect(summary()).toBe('0 set · 1 deleted'));
      expect(within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getByRole('link', { name: 'VAT Rate v1' }).getAttribute('href')).toBe('/production/entities/VAT%20Rate/v1?code=Zero');
      fireEvent.click((await parts()).getByRole('link', { name: 'Aggregate' }));
      await waitFor(() => expect(location.search).toBe('?code=Zero'));
      expect(await screen.findByText('No records')).toBeTruthy();
      fireEvent.click((await picker()).getByRole('link', { name: 'Older change set' }));
      await waitFor(() => expect(location.pathname).toBe(`${AT}/5`));
      expect(location.search).toBe('?code=Zero');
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
      fireEvent.click(await screen.findByText('VAT rates'));
      await waitFor(() => expect(location.pathname).toBe(`${AT}/2`));
      expect(location.search).toBe('?code=Zero');
      await waitFor(() => expect(grid()).toEqual([{ row: '', cells: ['Zero', 'Zero rate', '0.00'] }]));
    });

    it('keeps every change set that touched the entity in the picker, and shows no changes at one that did not touch the record', async () => {
      stub();
      renderAt(`${AT}/5?code=Zero&fby_part=delta`);
      expect(await screen.findByText('No changes')).toBeTruthy();
      expect(summary()).toBe('0 set · 0 deleted');
      const group = await picker();
      expect(group.getByRole('button').textContent).toBe('#5Reduced rate riseJan 1, 2021, 12:00 AMlive');
      expect(group.getByRole('link', { name: 'Newer change set' }).getAttribute('href')).toBe(`${AT}/7?code=Zero&fby_part=delta`);
      expect(group.getByRole('link', { name: 'Older change set' }).getAttribute('href')).toBe(`${AT}/2?code=Zero&fby_part=delta`);
      expect(details()).toHaveLength(2);
    });

    it('removes a filter with its cross', async () => {
      stub();
      renderAt(`${AT}/7?code=Zero`);
      expect(await screen.findByText('No records')).toBeTruthy();
      fireEvent.click((await filters()).getByRole('button', { name: 'Remove code' }));
      await waitFor(() => expect(location.search).toBe(''));
      await waitFor(() => expect(total()).toBe('Page size1–3 of 3'));
    });

    it("shows Filby's error for a field outside the key", async () => {
      stub();
      renderAt(`${AT}/7?rate=20.00`);
      expect((await screen.findByRole('alert')).textContent).toBe("Error 400 Unknown parameter 'rate'");
      expect(screen.getAllByRole('alert')).toHaveLength(1);
      expect(total()).toBeUndefined();
    });
  });

  describe('views of the aggregate', () => {
    it('offers the table, JSON and CSV for the aggregate, before the switch between the delta and the aggregate', async () => {
      stub();
      renderAt(`${AT}/7?code=Reduced`);
      await waitFor(() => expect(total()).toBe('Page size1–1 of 1'));
      const links = (await views()).getAllByRole('link');
      expect(links.map((link) => [link.textContent, link.getAttribute('href'), link.getAttribute('aria-current')])).toEqual([
        ['Table', `${AT}/7?code=Reduced`, 'true'],
        ['JSON', `${AT}/7?code=Reduced&fby_view=json`, null],
        ['CSV', `${AT}/7?code=Reduced&fby_view=csv`, null],
      ]);
      expect(Array.from(document.querySelectorAll('.documents-bar nav')).map((nav) => nav.getAttribute('aria-label'))).toEqual(['View', 'Data']);
      expect(screen.queryByRole('button', { name: /Copy|Download/ })).toBeNull();
    });

    it('offers no views for the delta, which is a table with nothing to download or copy', async () => {
      const requests = stub();
      renderAt(`${AT}/7?fby_part=delta&fby_view=json`);
      await waitFor(() => expect(grid()).toHaveLength(6));
      expect(screen.queryByRole('navigation', { name: 'View' })).toBeNull();
      expect(screen.queryByLabelText('Response body')).toBeNull();
      expect(screen.queryByRole('button', { name: /Copy|Download/ })).toBeNull();
      expect(sent(requests, 'delta')).toEqual(['?fby_change_set_id=7']);
    });

    it('shows the aggregate as JSON without a new request, and downloads and copies what is shown', async () => {
      const writeText = stubClipboard();
      const saved = captureDownloads();
      const requests = stub();
      renderAt(`${AT}/7`);
      await waitFor(() => expect(total()).toBe('Page size1–3 of 3'));
      fireEvent.click((await views()).getByRole('link', { name: 'JSON' }));
      await waitFor(() => expect(location.search).toBe('?fby_view=json'));
      const body = await screen.findByLabelText('Response body');
      expect(body.textContent).toBe(JSON.stringify(AGGREGATES[7], null, 2));
      expect(screen.queryByRole('table')).toBeNull();
      expect(total()).toBe('Page size1–3 of 3');
      expect(sent(requests, 'aggregate')).toEqual(['?fby_change_set_id=7']);
      expect(buttons()).toEqual(['Download JSON', 'Copy response body']);

      fireEvent.click(screen.getByRole('button', { name: 'Download JSON' }));
      expect(saved.map(({ blob, name }) => [name, blob.type])).toEqual([['VAT Rate v1 change set 7 aggregate.json', 'application/json']]);
      expect(await saved[0]?.blob.text()).toBe(body.textContent);

      fireEvent.click(screen.getByRole('button', { name: 'Copy response body' }));
      expect(await screen.findByRole('button', { name: 'Copied' })).toBeTruthy();
      expect(writeText).toHaveBeenCalledWith(JSON.stringify(AGGREGATES[7], null, 2));
    });

    it('shows the aggregate as CSV as Filby returns it, with the filter and page size on screen, and downloads what is shown', async () => {
      const saved = captureDownloads();
      const requests = stub();
      renderAt(`${AT}/2?code=Standard&fby_page_size=50&fby_view=csv`);
      const body = await screen.findByLabelText('Response body');
      expect(body.textContent).toBe('code,name,rate\r\nStandard,Standard rate,20.00\r\n');
      expect(sent(requests, 'aggregate')).toEqual(['?fby_change_set_id=2&code=Standard&fby_page_size=50&fby_format=csv']);
      expect(total()).toBe('Page size1–1 of 1');
      expect(buttons()).toEqual(['Download CSV', 'Copy response body']);
      fireEvent.click(screen.getByRole('button', { name: 'Download CSV' }));
      expect(saved.map(({ blob, name }) => [name, blob.type])).toEqual([['VAT Rate v1 change set 2 aggregate.csv', 'text/csv']]);
      expect(await saved[0]?.blob.text()).toBe(body.textContent);
    });

    it('shows an aggregate with no records as JSON', async () => {
      stub({}, { aggregates: {} });
      renderAt(`${AT}/7?fby_view=json`);
      expect((await screen.findByLabelText('Response body')).textContent).toBe('[]');
      expect(screen.queryByText('No records')).toBeNull();
    });

    it('keeps the view across pages and change sets, and opens the table on the way back from the delta', async () => {
      stub();
      renderAt(`${AT}/7?fby_page_size=2&fby_view=json`);
      await screen.findByLabelText('Response body');
      fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
      await waitFor(() => expect(location.search).toBe('?fby_after=%5B%22Reduced%22%5D&fby_page=2&fby_page_size=2&fby_view=json'));
      expect((await views()).getByRole('link', { name: 'Table' }).getAttribute('href')).toBe(`${AT}/7?fby_after=%5B%22Reduced%22%5D&fby_page=2&fby_page_size=2`);
      fireEvent.click((await picker()).getByRole('link', { name: 'Older change set' }));
      await waitFor(() => expect(location.pathname).toBe(`${AT}/5`));
      expect(location.search).toBe('?fby_page_size=2&fby_view=json');
      expect(await screen.findByLabelText('Response body')).toBeTruthy();
      const delta = (await parts()).getByRole('link', { name: 'Delta' });
      expect(delta.getAttribute('href')).toBe(`${AT}/5?fby_page_size=2&fby_part=delta`);
      fireEvent.click(delta);
      await waitFor(() => expect(summary()).toBe('1 set · 0 deleted'));
      expect((await parts()).getByRole('link', { name: 'Aggregate' }).getAttribute('href')).toBe(`${AT}/5?fby_page_size=2`);
    });
  });

  describe('paging', () => {
    it('pages the aggregate by key from the Link header, forwards and back, and keeps the place and the total on each page', async () => {
      const requests = stub();
      renderAt(`${AT}/7?fby_page_size=1`);
      await waitFor(() => expect(total()).toBe('Page size1–1 of 3'));
      fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
      await waitFor(() => expect(location.search).toBe('?fby_after=%5B%22Family%22%5D&fby_page=2&fby_page_size=1'));
      await waitFor(() => expect(total()).toBe('Page size2–2 of 3'));
      fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
      await waitFor(() => expect(location.search).toBe('?fby_after=%5B%22Reduced%22%5D&fby_page=3&fby_page_size=1'));
      await waitFor(() => expect(total()).toBe('Page size3–3 of 3'));
      expect((screen.getByRole('button', { name: 'Next page' }) as HTMLButtonElement).disabled).toBe(true);
      fireEvent.click(screen.getByRole('button', { name: 'Previous page' }));
      await waitFor(() => expect(location.search).toBe('?fby_before=%5B%22Standard%22%5D&fby_page=2&fby_page_size=1'));
      await waitFor(() => expect(total()).toBe('Page size2–2 of 3'));
      expect(screen.getByRole('cell', { name: 'Reduced' })).toBeTruthy();
      fireEvent.click(screen.getByRole('button', { name: 'Previous page' }));
      await waitFor(() => expect(location.search).toBe('?fby_page_size=1'));
      await waitFor(() => expect(total()).toBe('Page size1–1 of 3'));
      expect((screen.getByRole('button', { name: 'Previous page' }) as HTMLButtonElement).disabled).toBe(true);
      expect(sent(requests, 'aggregate')).toEqual([
        '?fby_change_set_id=7&fby_page_size=1',
        '?fby_change_set_id=7&fby_after=%5B%22Family%22%5D&fby_page_size=1',
        '?fby_change_set_id=7&fby_page_size=1',
        '?fby_change_set_id=7&fby_after=%5B%22Reduced%22%5D&fby_page_size=1',
        '?fby_change_set_id=7&fby_before=%5B%22Standard%22%5D&fby_page_size=1',
        '?fby_change_set_id=7&fby_page_size=1',
      ]);
    });

    it('shows the rows of a later page without a total when the records cannot be counted', async () => {
      const route = '/servers/production/admin/entities/VAT%20Rate/v1/aggregate';
      stub({ [route]: (url) => (url.searchParams.has('fby_after') ? { body: [STANDARD], headers: { Link: `<${route}?fby_before=%5B%22Standard%22%5D>; rel="prev"` } } : { status: 500, body: { error: 'The database is down' } }) });
      renderAt(`${AT}/7?fby_after=%5B%22Reduced%22%5D&fby_page=3&fby_page_size=1`);
      await waitFor(() => expect(total()).toBe('Page size3–3'));
      expect(['Previous page', 'Next page'].map((name) => (screen.getByRole('button', { name }) as HTMLButtonElement).disabled)).toEqual([false, true]);
    });

    it('pages the delta with the Link header and the total, a hundred entries at a time unless the address says otherwise', async () => {
      const requests = stub();
      renderAt(`${AT}/7?fby_page_size=3&fby_part=delta`);
      await waitFor(() => expect(grid()).toHaveLength(5));
      expect(document.querySelector('.pager')?.textContent).toContain('1–3 of 4');
      expect((screen.getByRole('button', { name: 'Previous page' }) as HTMLButtonElement).disabled).toBe(true);
      fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
      await waitFor(() => expect(location.search).toBe('?fby_after=%5B%22Standard%22%5D&fby_page=2&fby_page_size=3&fby_part=delta'));
      await waitFor(() => expect(grid()).toEqual([{ row: 'deleted', cells: ['Zero', 'Zero rate', '0.00'] }]));
      expect(document.querySelector('.pager')?.textContent).toContain('4–4 of 4');
      expect(summary()).toBe('3 set · 1 deleted');
      expect((screen.getByRole('button', { name: 'Next page' }) as HTMLButtonElement).disabled).toBe(true);
      expect(sent(requests, 'delta')).toEqual(['?fby_change_set_id=7&fby_page_size=3', '?fby_change_set_id=7&fby_after=%5B%22Standard%22%5D&fby_page_size=3', '?fby_change_set_id=7&fby_page_size=1']);
    });

    it('starts at a page size of 100 and takes at most 1000', async () => {
      stub();
      renderAt(`${AT}/7?fby_page=2`);
      const size = (await screen.findByRole('spinbutton')) as HTMLInputElement;
      expect(size.value).toBe('100');
      expect(size.getAttribute('max')).toBe('1000');
      fireEvent.change(size, { target: { value: '5000' } });
      await waitFor(() => expect(location.search).toBe('?fby_page_size=1000'));
    });

    it('starts at the page size the server gives and takes at most the page size the server allows', async () => {
      const parameters = [{ name: 'fby_page_size', schema: { type: 'integer', minimum: 1, default: 100, maximum: 25000 } }];
      stub({ '/servers/production/admin/openapi.json': { body: { openapi: '3.1.0', paths: { '/entities/{name}/v{version}/aggregate': { get: { parameters } } } } } });
      renderAt(`${AT}/7?fby_page=2`);
      const size = (await screen.findByRole('spinbutton')) as HTMLInputElement;
      expect(size.value).toBe('100');
      expect(size.getAttribute('max')).toBe('25000');
      fireEvent.change(size, { target: { value: '5000' } });
      await waitFor(() => expect(location.search).toBe('?fby_page_size=5000'));
      await waitFor(() => expect((screen.getByRole('spinbutton') as HTMLInputElement).value).toBe('5000'));
      fireEvent.change(screen.getByRole('spinbutton'), { target: { value: '30000' } });
      await waitFor(() => expect(location.search).toBe('?fby_page_size=25000'));
    });

    it('shows the page size a server with a low cap serves', async () => {
      const parameters = [{ name: 'fby_page_size', schema: { type: 'integer', minimum: 1, default: 40, maximum: 40 } }];
      stub({ '/servers/production/admin/openapi.json': { body: { openapi: '3.1.0', paths: { '/entities/{name}/v{version}/aggregate': { get: { parameters } } } } } });
      renderAt(`${AT}/7?fby_page_size=500`);
      const size = (await screen.findByRole('spinbutton')) as HTMLInputElement;
      expect(size.value).toBe('40');
      expect(size.getAttribute('max')).toBe('40');
    });

    it('keeps the paging control, with both steps disabled, when the records all fit on one page, for the aggregate and for the delta', async () => {
      stub();
      renderAt(`${AT}/7`);
      await waitFor(() => expect(total()).toBe('Page size1–3 of 3'));
      expect(['Previous page', 'Next page'].map((name) => (screen.getByRole('button', { name }) as HTMLButtonElement).disabled)).toEqual([true, true]);
      fireEvent.click((await parts()).getByRole('link', { name: 'Delta' }));
      await waitFor(() => expect(summary()).toBe('3 set · 1 deleted'));
      expect(total()).toMatch(/^Page size1–\d+ of \d+$/);
      expect(['Previous page', 'Next page'].map((name) => (screen.getByRole('button', { name }) as HTMLButtonElement).disabled)).toEqual([true, true]);
    });

    it('goes back to the first page when the switch moves between the delta and the aggregate', async () => {
      stub();
      renderAt(`${AT}/7?fby_after=%5B%22Standard%22%5D&fby_page=2&fby_page_size=3&fby_part=delta`);
      await waitFor(() => expect(grid()).toHaveLength(1));
      expect((await parts()).getByRole('link', { name: 'Aggregate' }).getAttribute('href')).toBe(`${AT}/7?fby_page_size=3`);
    });
  });

  describe('change set outside the list', () => {
    it('says that a superseded change set was re-issued, linking to the re-issue, with the id alone in the picker', async () => {
      stub({}, { changeSets: [CHANGE_SETS[0] as EntityChangeSet, { ...(CHANGE_SETS[2] as EntityChangeSet), id: 9, reissuedFrom: 7 }], deltas: { ...DELTAS, 9: DELTAS[7] as DeltaEntry[] } });
      renderAt(`${AT}/7?code=Zero&fby_part=delta`);
      const link = await screen.findByRole('link', { name: 'change set 9' });
      expect(link.parentElement?.textContent).toBe('Re-issued as change set 9');
      expect(link.getAttribute('href')).toBe(`${AT}/9?code=Zero&fby_part=delta`);
      expect((await picker()).getByRole('button').textContent).toBe('#7');
      expect(details()).toEqual([]);
      await waitFor(() => expect(grid()).toEqual([{ row: 'deleted', cells: ['Zero', 'Zero rate', '0.00'] }]));
      await waitFor(() => expect(summary()).toBe('0 set · 1 deleted'));
      fireEvent.click((await filters()).getByRole('button', { name: 'Remove code' }));
      await waitFor(() => expect(summary()).toBe('3 set · 1 deleted'));
    });

    it('leaves the count out for a change set with entries that neither the list nor a re-issue names', async () => {
      stub({}, { deltas: { ...DELTAS, 6: DELTAS[7] as DeltaEntry[] } });
      renderAt(`${AT}/6?fby_part=delta`);
      await waitFor(() => expect(grid()).toHaveLength(6));
      expect(summary()).toBeUndefined();
      expect(screen.queryByText(/Re-issued/)).toBeNull();
    });

    it('shows the records at a change set that did not touch the entity, with no note', async () => {
      stub({}, { aggregates: { ...AGGREGATES, 6: AGGREGATES[5] as Document[] } });
      renderAt(`${AT}/6?fby_part=delta`);
      expect(await screen.findByText('No changes')).toBeTruthy();
      expect(summary()).toBe('0 set · 0 deleted');
      expect((await picker()).getByRole('button').textContent).toBe('#6');
      expect(details()).toEqual([]);
      expect(screen.queryByText(/Re-issued/)).toBeNull();
      fireEvent.click((await parts()).getByRole('link', { name: 'Aggregate' }));
      await waitFor(() => expect(total()).toBe('Page size1–3 of 3'));
    });
  });

  describe('address', () => {
    it('restores the filter, the view, the page and the page size, and takes the change set from the path', async () => {
      const requests = stub();
      renderAt(`${AT}/2?fby_format=csv&fby_part=delta&fby_change_set_id=7&fby_page_size=2&fby_page=2&fby_after=%5B%22Standard%22%5D`);
      await waitFor(() => expect(grid()).toEqual([{ row: 'new', cells: ['Zero', 'Zero rate', '0.00'] }]));
      expect(total()).toBe('Page size3–3 of 3');
      expect((screen.getByRole('spinbutton') as HTMLInputElement).value).toBe('2');
      expect(sent(requests, 'delta')).toEqual(['?fby_change_set_id=2&fby_after=%5B%22Standard%22%5D&fby_page_size=2', '?fby_change_set_id=2&fby_page_size=1']);
      expect(sent(requests, 'aggregate')).toEqual([]);
      expect(sent(requests, 'change-sets')).toEqual(['']);
    });
  });
});
