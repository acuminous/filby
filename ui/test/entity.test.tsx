import { fireEvent, screen, waitFor, within } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type Model, type Routes, SERVERS, entity, enumeration, field, migration, mountUnder, projection, serverRoutes, stubApi, touching } from './fixtures';
import { renderAt } from './render';

const CURRENT_ORDER = { name: 'park_season_current_order', expression: '(current_season_start < current_season_end)' };
const NEXT_ORDER = { name: 'park_season_next_order', expression: "(next_season_start IS NULL OR (next_season_start > current_season_end AND next_season_start < next_season_end AND customer_type IN ('Guest', 'Owner')))" };

const PARK_PHOTO = entity({ name: 'Park Photo', fields: [field('park_code', 'TEXT', { key: true }), field('position', 'INTEGER', { key: true }), field('url'), field('caption', 'TEXT', { nullable: true })], projections: [] });
const SEASON_V1 = entity({ name: 'Park Season', fields: [field('park_code', 'TEXT', { key: true }), field('start', 'DATE')], projections: [{ name: 'Seasons', version: 1 }] });
const SEASON_V2 = entity({
  name: 'Park Season',
  version: 2,
  description: 'When each park opens to guests and owners',
  fields: [
    field('park_code', 'TEXT', { key: true }),
    field('customer_type', 'customer_type', { key: true }),
    field('current_season_start', 'DATE'),
    field('current_season_end', 'DATE'),
    field('next_season_start', 'DATE', { nullable: true }),
    field('next_season_end', 'DATE', { nullable: true }),
    field('surfaces', 'beach_surface[]', { nullable: true, since: 12 }),
  ],
  checks: [CURRENT_ORDER, NEXT_ORDER],
  projections: [
    { name: 'Parks', version: 1 },
    { name: 'Parks', version: 2 },
    { name: 'Parks (Detailed)', version: 1 },
  ],
});

const SEASON = '/servers/production/admin/entities/Park%20Season/v2';

const PARKS = touching({ id: 1, effective: '2020-01-01T00:00:00.000Z', description: 'Parks', lastModified: '2019-12-01T10:30:00.000Z', migration: migration('0002.parks.yaml'), set: 20 });
const SEASON_2021 = touching({ id: 3, effective: '2021-01-01T00:00:00.000Z', description: '2021 season', lastModified: '2020-12-01T09:00:00.000Z', migration: migration('0004.season-2021.yaml'), set: 1 });
const SOLD = touching({ id: 6, effective: '2022-01-01T00:00:00.000Z', description: 'Greenacres sold', lastModified: '2021-05-01T16:45:00.000Z', migration: migration('0009.greenacres-sold.yaml'), set: 0, deleted: 2 });
const TOUCHED = [PARKS, SEASON_2021, SOLD];

// Greenacres was set by the first change set and deleted by the last, and no other touched it.
const GREENACRES = [
  { ...PARKS, set: 2 },
  { ...SOLD, set: 0, deleted: 2 },
];

function production(model: Model = {}): Routes {
  return {
    ...serverRoutes('production', {
      projections: [projection(), projection({ version: 2 }), projection({ name: 'Parks (Detailed)' })],
      entities: [PARK_PHOTO, SEASON_V1, SEASON_V2],
      enums: [enumeration('beach_surface', ['Sandy', 'Rocky'], 'Beach Surface'), enumeration('customer_type', ['Guest', 'Owner'], 'Customer Type')],
      touched: { 'Park Season v2': TOUCHED },
      ...model,
    }),
  };
}

// The change sets route as Filby serves it: every change set that touched the entity, or with a key filter only those that touched a matching record.
function filtered(matching: Record<string, unknown>): Routes {
  return { [`${SEASON}/change-sets`]: (url) => (url.search ? (matching[url.search] ? { body: matching[url.search] } : { status: 400, body: { error: `Unknown parameter in ${url.search}` } }) : { body: TOUCHED }) };
}

function main() {
  return within(screen.getByRole('main'));
}

async function section(name: string) {
  return within(await main().findByRole('region', { name }));
}

function read(table: HTMLElement) {
  return {
    headers: within(table)
      .getAllByRole('columnheader')
      .map((th) => th.textContent),
    rows: Array.from(table.querySelectorAll('tbody tr')).map((row) => Array.from(row.querySelectorAll('td')).map((td) => td.textContent)),
  };
}

function fieldNames() {
  return Array.from(within(main().getByRole('region', { name: 'Fields' })).getByRole('table').querySelectorAll('tbody td:first-child')).map((cell) => cell.firstElementChild?.textContent);
}

async function history() {
  const list = await waitFor(() => {
    const found = screen.getByRole('main').querySelector<HTMLElement>('ol.history');
    if (!found) throw new Error('No timeline');
    return found;
  });
  return Array.from(list.children).map((item) => ({
    when: item.querySelector('.when')?.textContent,
    what: item.querySelector('.what')?.textContent,
    meta: item.querySelector('.meta')?.textContent,
    state: item.className,
    href: item.querySelector('a')?.getAttribute('href'),
  }));
}

function tabs() {
  return within(screen.getByRole('navigation', { name: 'Entity' }))
    .getAllByRole('link')
    .map((link) => ({ label: link.firstChild?.textContent, count: link.querySelector('.count')?.textContent, href: link.getAttribute('href'), current: link.getAttribute('aria-current') }));
}

function tab(label: string) {
  return within(screen.getByRole('navigation', { name: 'Entity' })).getByRole('link', { name: new RegExp(`^${label}`) });
}

async function filters() {
  return within(await screen.findByRole('group', { name: 'Filters' }));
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

function total() {
  return document.querySelector('.documents-total')?.textContent;
}

function asked(requests: URL[], route: string) {
  return requests.filter(({ pathname }) => pathname === route).map(({ search }) => search);
}

describe('Entity', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2021-06-15T12:00:00.000Z'), toFake: ['Date'] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('the page', () => {
    it('shows a loading state', () => {
      stubApi(production());
      renderAt('/production/entities/Park%20Photo/v1');
      expect(main().getByText('Loading…')).toBeTruthy();
    });

    it("has the entity's name as its title, under a trail that ends with the name and version", async () => {
      stubApi(production());
      renderAt('/production/entities/Park%20Season/v2');
      await history();
      expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Park Season');
      expect(main().getByText('When each park opens to guests and owners')).toBeTruthy();
      const trail = screen.getByRole('navigation', { name: 'Breadcrumb' });
      expect(trail.textContent).toBe('ExampleProductionEntitiesPark Season v2');
      expect(within(trail).getByRole('link', { name: 'Entities' }).getAttribute('href')).toBe('/production/entities');
    });

    it('has Timeline and Design tabs, opening on the timeline, with the number of change sets on its tab', async () => {
      stubApi(production());
      renderAt('/production/entities/Park%20Season/v2');
      await history();
      expect(tabs()).toEqual([
        { label: 'Timeline', count: '3', href: '/production/entities/Park%20Season/v2', current: 'page' },
        { label: 'Design', count: undefined, href: '/production/entities/Park%20Season/v2/design', current: null },
      ]);
      expect(main().queryByRole('region', { name: 'Fields' })).toBeNull();
    });

    it('moves between the tabs without asking for the change sets again', async () => {
      const requests = stubApi(production());
      renderAt('/production/entities/Park%20Season/v2');
      await history();
      fireEvent.click(tab('Design'));
      await waitFor(() => expect(location.pathname).toBe('/production/entities/Park%20Season/v2/design'));
      await section('Fields');
      expect(screen.queryByText('Greenacres sold')).toBeNull();
      expect(tabs().map(({ current }) => current)).toEqual([null, 'page']);
      fireEvent.click(tab('Timeline'));
      await waitFor(() => expect(location.pathname).toBe('/production/entities/Park%20Season/v2'));
      expect((await history()).length).toBe(3);
      expect(asked(requests, `${SEASON}/change-sets`)).toEqual(['']);
    });

    it('opens on the latest version from the index and switches to the other, keeping the tab', async () => {
      const requests = stubApi(production());
      renderAt('/production/entities');
      fireEvent.click(await main().findByRole('link', { name: 'Park Season v2' }));
      await waitFor(() => expect(location.pathname).toBe('/production/entities/Park%20Season/v2'));
      await history();
      fireEvent.click(tab('Design'));
      const versions = within(await main().findByRole('navigation', { name: 'Version' }));
      expect(versions.getAllByRole('link').map((link) => [link.textContent, link.getAttribute('href'), link.getAttribute('aria-current')])).toEqual([
        ['v1', '/production/entities/Park%20Season/v1/design', null],
        ['v2', '/production/entities/Park%20Season/v2/design', 'page'],
      ]);
      await section('Checks');
      expect(fieldNames()).toEqual(['park_code', 'customer_type', 'current_season_start', 'current_season_end', 'next_season_start', 'next_season_end', 'surfaces']);
      fireEvent.click(versions.getByRole('link', { name: 'v1' }));
      await waitFor(() => expect(location.pathname).toBe('/production/entities/Park%20Season/v1/design'));
      await waitFor(() => expect(fieldNames()).toEqual(['park_code', 'start']));
      expect(main().getByRole('link', { name: 'v1' }).getAttribute('aria-current')).toBe('page');
      expect(main().getByRole('link', { name: 'v2' }).getAttribute('aria-current')).toBeNull();
      expect(main().getByRole('link', { name: 'Seasons v1' })).toBeTruthy();
      expect(main().queryByRole('region', { name: 'Checks' })).toBeNull();
      expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Park Season');
      expect(screen.getByRole('navigation', { name: 'Breadcrumb' }).textContent).toBe('ExampleProductionEntitiesPark Season v1');
      expect(requests.map(({ pathname }) => pathname).filter((pathname) => pathname.includes('/entities/'))).toEqual([
        '/servers/production/admin/entities/Park%20Photo/v1',
        '/servers/production/admin/entities/Park%20Season/v2',
        '/servers/production/admin/entities/Park%20Season/v2/change-sets',
        '/servers/production/admin/entities/Park%20Season/v1/change-sets',
        '/servers/production/admin/entities/Park%20Season/v1',
      ]);
    });

    it('reads each declaration once, however often its version is opened', async () => {
      const requests = stubApi(production());
      renderAt('/production/entities/Park%20Season/v1/design');
      await waitFor(() => expect(fieldNames()).toEqual(['park_code', 'start']));
      fireEvent.click(main().getByRole('link', { name: 'v2' }));
      await section('Checks');
      fireEvent.click(main().getByRole('link', { name: 'v1' }));
      await waitFor(() => expect(fieldNames()).toEqual(['park_code', 'start']));
      expect(requests.map(({ pathname }) => pathname).filter((pathname) => pathname.startsWith('/servers/production/admin/entities/Park%20Season/') && !pathname.endsWith('/change-sets'))).toEqual(['/servers/production/admin/entities/Park%20Season/v2', '/servers/production/admin/entities/Park%20Season/v1']);
    });

    it('shows the version of an entity that has one, with nothing to switch to', async () => {
      stubApi(production());
      renderAt('/production/entities/Park%20Photo/v1/design');
      await section('Fields');
      expect(main().queryByRole('navigation', { name: 'Version' })).toBeNull();
      expect(screen.getByRole('heading', { level: 1 }).parentElement?.textContent).toBe('Park Photov1');
    });

    it('shows a single version as the switcher shows the selected one, with nothing to click', async () => {
      stubApi(production());
      renderAt('/production/entities/Park%20Photo/v1/design');
      await section('Fields');
      const lone = screen.getByRole('heading', { level: 1 }).nextElementSibling as HTMLElement;
      expect([lone.className, lone.innerHTML]).toEqual(['versions', '<span>v1</span>']);
      expect(main().queryByRole('link', { name: 'v1' })).toBeNull();
    });

    it('reads the entity from the server in the address', async () => {
      const requests = stubApi({ ...production(), ...serverRoutes('staging', { entities: [entity({ name: 'Beach', projections: [] })] }) });
      renderAt('/staging/entities/Beach/v1/design');
      await section('Fields');
      expect(fieldNames()).toEqual(['code', 'name']);
      expect(screen.getByRole('navigation', { name: 'Breadcrumb' }).textContent).toBe('ExampleStagingEntitiesBeach v1');
      expect(requests.map(({ pathname }) => pathname).filter((pathname) => pathname.includes('/entities/'))).toEqual(['/servers/staging/admin/entities/Beach/v1/change-sets', '/servers/staging/admin/entities/Beach/v1']);
    });

    it('requests the entity and links every page under a base path', async () => {
      mountUnder('/filby/');
      const requests = stubApi({ '/filby/config.json': { body: { servers: SERVERS } }, ...serverRoutes('production', { entities: [SEASON_V1, SEASON_V2], touched: { 'Park Season v2': TOUCHED } }, '/filby') });
      renderAt('/filby/production/entities');
      const row = await main().findByRole('link', { name: 'Park Season v2' });
      expect(row.getAttribute('href')).toBe('/filby/production/entities/Park%20Season/v2');
      fireEvent.click(row);
      await waitFor(() => expect(location.pathname).toBe('/filby/production/entities/Park%20Season/v2'));
      expect((await history()).map(({ href }) => href)).toEqual(['/filby/production/entities/Park%20Season/v2/change-sets/6', '/filby/production/entities/Park%20Season/v2/change-sets/3', '/filby/production/entities/Park%20Season/v2/change-sets/1']);
      expect(tabs().map(({ href }) => href)).toEqual(['/filby/production/entities/Park%20Season/v2', '/filby/production/entities/Park%20Season/v2/design']);
      fireEvent.click(tab('Design'));
      await section('Fields');
      expect(main().getByRole('link', { name: 'Parks (Detailed) v1' }).getAttribute('href')).toBe('/filby/production/projections/Parks%20(Detailed)/v1');
      expect(main().getByRole('link', { name: 'v1' }).getAttribute('href')).toBe('/filby/production/entities/Park%20Season/v1/design');
      expect(within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getByRole('link', { name: 'Entities' }).getAttribute('href')).toBe('/filby/production/entities');
      expect(requests.map(({ pathname }) => pathname).filter((pathname) => !pathname.startsWith('/filby/'))).toEqual([]);
    });

    it('goes back to the entities with Escape', async () => {
      stubApi(production());
      renderAt('/production/entities/Park%20Photo/v1');
      await screen.findByText('No change sets');
      fireEvent.keyDown(window, { key: 'Escape' });
      await waitFor(() => expect(location.pathname).toBe('/production/entities'));
    });

    it('shows the API error for an entity that does not exist', async () => {
      const missing = { status: 404, body: { error: "Entity 'Park Photo v7' does not exist" } };
      stubApi({ ...production(), '/servers/production/admin/entities/Park%20Photo/v7': missing, '/servers/production/admin/entities/Park%20Photo/v7/change-sets': missing });
      renderAt('/production/entities/Park%20Photo/v7');
      expect((await screen.findByRole('alert')).textContent).toBe("Error 404 Entity 'Park Photo v7' does not exist");
      expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Park Photo');
      fireEvent.click(tab('Design'));
      expect((await screen.findByRole('alert')).textContent).toBe("Error 404 Entity 'Park Photo v7' does not exist");
    });

    it('shows a 404 for a version that is not a number', async () => {
      const requests = stubApi(production());
      renderAt('/production/entities/Park%20Photo/latest');
      expect((await screen.findByRole('alert')).textContent).toBe('Error 404 No screen for /production/entities/Park%20Photo/latest');
      expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Park Photo');
      await waitFor(() => expect(requests.map(({ pathname }) => pathname).filter((pathname) => pathname.includes('/entities/'))).toEqual(['/servers/production/admin/entities/Park%20Photo/v1', '/servers/production/admin/entities/Park%20Season/v2']));
    });

    it('shows a 404 for a tab it does not have', async () => {
      const requests = stubApi(production());
      renderAt('/production/entities/Park%20Season/v2/records');
      expect((await screen.findByRole('alert')).textContent).toBe('Error 404 No screen for /production/entities/Park%20Season/v2/records');
      expect(asked(requests, `${SEASON}/change-sets`)).toEqual([]);
    });
  });

  describe('Timeline', () => {
    it('lists the change sets that touched the entity, newest first, each with the records it set and deleted, when it was applied and its file', async () => {
      const requests = stubApi(production());
      renderAt('/production/entities/Park%20Season/v2');
      expect(await history()).toEqual([
        { when: 'Jan 1, 2022, 12:00 AM', what: '#6Greenacres sold', meta: '0 records set, 2 deleted · applied May 1, 2021, 4:45 PM · 0009.greenacres-sold.yaml', state: 'future', href: '/production/entities/Park%20Season/v2/change-sets/6' },
        { when: 'Jan 1, 2021, 12:00 AM', what: '#32021 seasonlive', meta: '1 record set · applied Dec 1, 2020, 9:00 AM · 0004.season-2021.yaml', state: 'live', href: '/production/entities/Park%20Season/v2/change-sets/3' },
        { when: 'Jan 1, 2020, 12:00 AM', what: '#1Parks', meta: '20 records set · applied Dec 1, 2019, 10:30 AM · 0002.parks.yaml', state: '', href: '/production/entities/Park%20Season/v2/change-sets/1' },
      ]);
      expect(total()).toBe('3 change sets');
      expect(asked(requests, `${SEASON}/change-sets`)).toEqual(['']);
    });

    it('links a file to the address Filby gives for it, in a new tab and outside the link to the change set', async () => {
      const url = 'https://github.com/acme/refdata/blob/4f2a9c1/migrations/0004.season-2021.yaml';
      stubApi(production({ touched: { 'Park Season v2': [PARKS, { ...SEASON_2021, migration: migration('0004.season-2021.yaml', url) }] } }));
      renderAt('/production/entities/Park%20Season/v2');
      await history();
      const link = main().getByRole('link', { name: '0004.season-2021.yaml' });
      expect(link.getAttribute('href')).toBe(url);
      expect(link.getAttribute('target')).toBe('_blank');
      expect(link.parentElement?.closest('a')).toBeNull();
      expect(main().queryByRole('link', { name: '0002.parks.yaml' })).toBeNull();
    });

    it('shows a file name as text when Filby gives no address for it, and no file when Filby does not know it', async () => {
      stubApi(production({ touched: { 'Park Season v2': [PARKS, { ...SEASON_2021, migration: null }] } }));
      renderAt('/production/entities/Park%20Season/v2');
      expect((await history()).map(({ meta }) => meta)).toEqual(['1 record set · applied Dec 1, 2020, 9:00 AM', '20 records set · applied Dec 1, 2019, 10:30 AM · 0002.parks.yaml']);
      expect(main().queryByRole('link', { name: /\.yaml$/ })).toBeNull();
    });

    it("opens the entity's data at a change set", async () => {
      stubApi(production());
      renderAt('/production/entities/Park%20Season/v2');
      fireEvent.click(await screen.findByText('2021 season'));
      await waitFor(() => expect(location.pathname).toBe('/production/entities/Park%20Season/v2/change-sets/3'));
      expect(location.search).toBe('');
    });

    it('says that a re-issue re-issues the earlier change set and links to the data at it', async () => {
      stubApi(production({ touched: { 'Park Season v2': [PARKS, { ...SEASON_2021, id: 4, reissuedFrom: 3 }] } }));
      renderAt('/production/entities/Park%20Season/v2');
      await history();
      const link = screen.getByRole('link', { name: 'change set 3' });
      expect(link.closest('p')?.textContent).toBe('Re-issues change set 3');
      expect(link.getAttribute('href')).toBe('/production/entities/Park%20Season/v2/change-sets/3');
    });

    it('says when no change set has touched the entity', async () => {
      stubApi(production());
      renderAt('/production/entities/Park%20Photo/v1');
      expect(await screen.findByText('No change sets')).toBeTruthy();
      expect(tabs()[0]).toMatchObject({ label: 'Timeline', count: '0' });
      expect(total()).toBe('0 change sets');
    });

    it('has no sentence that explains how to read it', async () => {
      stubApi(production());
      renderAt('/production/entities/Park%20Season/v2');
      await history();
      expect(Array.from(screen.getByRole('main').querySelectorAll('p')).map((paragraph) => paragraph.className)).toEqual(['description', 'meta', 'meta', 'meta']);
    });

    describe('key filter', () => {
      it('offers the key fields of the entity and no other field', async () => {
        stubApi(production());
        renderAt('/production/entities/Park%20Season/v2');
        const bar = await filters();
        fireEvent.click(bar.getByRole('button', { name: 'Filter' }));
        expect(
          within(bar.getByRole('list', { name: 'Parameters' }))
            .getAllByRole('button')
            .map((button) => button.textContent),
        ).toEqual(['park_code is', 'customer_type is']);
      });

      it('takes a typed value, for an enum as for any other key field', async () => {
        stubApi(production());
        renderAt('/production/entities/Park%20Season/v2');
        const editor = await edit(/^customer_type/);
        expect(editor.getAllByRole('textbox')).toHaveLength(1);
        expect(editor.queryAllByRole('radio')).toEqual([]);
      });

      it('lists only the change sets that touched a matching record, counting only its records', async () => {
        const requests = stubApi({ ...production(), ...filtered({ '?park_code=GA': GREENACRES }) });
        renderAt('/production/entities/Park%20Season/v2');
        await history();
        const editor = await edit(/^park_code/);
        fireEvent.input(editor.getByRole('textbox'), { target: { value: 'GA' } });
        fireEvent.click(editor.getByRole('button', { name: 'Apply' }));
        await waitFor(() => expect(location.search).toBe('?park_code=GA'));
        await waitFor(() => expect(total()).toBe('2 change sets'));
        expect(await history()).toMatchObject([
          { what: '#6Greenacres sold', meta: '0 records set, 2 deleted · applied May 1, 2021, 4:45 PM · 0009.greenacres-sold.yaml', state: 'future', href: '/production/entities/Park%20Season/v2/change-sets/6?park_code=GA' },
          { what: '#1Parks', meta: '2 records set · applied Dec 1, 2019, 10:30 AM · 0002.parks.yaml', state: '', href: '/production/entities/Park%20Season/v2/change-sets/1?park_code=GA' },
        ]);
        expect(await pills()).toEqual(['park_code is GA']);
        expect(asked(requests, `${SEASON}/change-sets`)).toEqual(['', '?park_code=GA']);
      });

      it('restores the filters from the address, in the order of the key', async () => {
        const requests = stubApi({ ...production(), ...filtered({ '?park_code=GA&customer_type=Owner': [{ ...PARKS, set: 1 }] }) });
        renderAt('/production/entities/Park%20Season/v2?customer_type=Owner&park_code=GA');
        await waitFor(() => expect(total()).toBe('1 change set'));
        expect(await pills()).toEqual(['park_code is GA', 'customer_type is Owner']);
        expect(await history()).toMatchObject([{ what: '#1Parks', meta: '1 record set · applied Dec 1, 2019, 10:30 AM · 0002.parks.yaml', href: '/production/entities/Park%20Season/v2/change-sets/1?park_code=GA&customer_type=Owner' }]);
        expect(asked(requests, `${SEASON}/change-sets`)).toEqual(['', '?park_code=GA&customer_type=Owner']);
      });

      it('keeps the number of change sets that touched the entity on the tab, and marks the live one only when it is listed', async () => {
        stubApi({ ...production(), ...filtered({ '?park_code=GA': GREENACRES, '?park_code=DC': TOUCHED.slice(0, 2) }) });
        renderAt('/production/entities/Park%20Season/v2?park_code=GA');
        await waitFor(() => expect(total()).toBe('2 change sets'));
        expect(tabs()[0]).toMatchObject({ label: 'Timeline', count: '3' });
        expect((await history()).map(({ state }) => state)).toEqual(['future', '']);
        fireEvent.click(await (await filters()).findByRole('button', { name: /^park_code/ }));
        const editor = within((await filters()).getByRole('form'));
        fireEvent.input(editor.getByRole('textbox'), { target: { value: 'DC' } });
        fireEvent.click(editor.getByRole('button', { name: 'Apply' }));
        await waitFor(() => expect(location.search).toBe('?park_code=DC'));
        await waitFor(async () => expect((await history()).map(({ state }) => state)).toEqual(['live', '']));
      });

      it('keeps the filter on the way to the Design tab and back', async () => {
        stubApi({ ...production(), ...filtered({ '?park_code=GA': GREENACRES }) });
        renderAt('/production/entities/Park%20Season/v2?park_code=GA');
        await waitFor(() => expect(total()).toBe('2 change sets'));
        expect(tabs().map(({ href }) => href)).toEqual(['/production/entities/Park%20Season/v2?park_code=GA', '/production/entities/Park%20Season/v2/design?park_code=GA']);
        fireEvent.click(tab('Design'));
        await section('Fields');
        fireEvent.click(tab('Timeline'));
        await waitFor(() => expect(total()).toBe('2 change sets'));
        expect(await pills()).toEqual(['park_code is GA']);
      });

      it('removes a filter with its cross', async () => {
        stubApi({ ...production(), ...filtered({ '?park_code=GA': GREENACRES }) });
        renderAt('/production/entities/Park%20Season/v2?park_code=GA');
        await waitFor(() => expect(total()).toBe('2 change sets'));
        fireEvent.click((await filters()).getByRole('button', { name: 'Remove park_code' }));
        await waitFor(() => expect(location.search).toBe(''));
        await waitFor(() => expect(total()).toBe('3 change sets'));
        expect(await pills()).toEqual([]);
      });

      it('says when no change set touched a matching record', async () => {
        stubApi({ ...production(), ...filtered({ '?park_code=XX': [] }) });
        renderAt('/production/entities/Park%20Season/v2?park_code=XX');
        expect(await screen.findByText('No change sets')).toBeTruthy();
        expect(total()).toBe('0 change sets');
        expect(tabs()[0]).toMatchObject({ count: '3' });
      });

      it("sends nothing of the page's own to Filby, and shows Filby's error for a field outside the key", async () => {
        const requests = stubApi({ ...production(), ...filtered({ '?park_code=GA': GREENACRES }) });
        renderAt('/production/entities/Park%20Season/v2?fby_part=delta&fby_view=csv&park_code=GA&fby_page=2');
        await waitFor(() => expect(total()).toBe('2 change sets'));
        expect(asked(requests, `${SEASON}/change-sets`)).toEqual(['', '?park_code=GA']);
        renderAt('/production/entities/Park%20Season/v2?current_season_start=2020-03-01');
        expect((await screen.findByRole('alert')).textContent).toBe('Error 400 Unknown parameter in ?current_season_start=2020-03-01');
      });
    });
  });

  describe('Design', () => {
    it('lists the projections that use the entity, then its fields, then its checks', async () => {
      stubApi(production());
      renderAt('/production/entities/Park%20Season/v2/design');
      await section('Fields');
      expect(
        main()
          .getAllByRole('heading', { level: 2 })
          .map((heading) => heading.textContent),
      ).toEqual(['Used by', 'Fields', 'Checks']);
      expect(screen.getByRole('main').querySelector('ol.history')).toBeNull();
    });

    it('lists the projections that read the entity, each a link to that projection', async () => {
      stubApi(production());
      renderAt('/production/entities/Park%20Season/v2/design');
      const usedBy = await section('Used by');
      expect(usedBy.getAllByRole('link').map((link) => [link.innerHTML, link.getAttribute('href')])).toEqual([
        ['Parks v1', '/production/projections/Parks/v1'],
        ['Parks v2', '/production/projections/Parks/v2'],
        ['Parks (Detailed) v1', '/production/projections/Parks%20(Detailed)/v1'],
      ]);
      expect(usedBy.queryByText('None')).toBeNull();
    });

    it('shows None, and nothing more, for an entity that no projection reads', async () => {
      stubApi(production());
      renderAt('/production/entities/Park%20Photo/v1/design');
      const usedBy = await section('Used by');
      expect(usedBy.getByRole('heading').parentElement?.textContent).toBe('Used byNone');
      expect(usedBy.queryAllByRole('link')).toEqual([]);
    });

    it('lists the fields with their types, marking each field of the key with PK beside its name, the nullable fields and the change set of each field added later', async () => {
      stubApi(production());
      renderAt('/production/entities/Park%20Season/v2/design');
      const fields = await section('Fields');
      expect(read(fields.getByRole('table'))).toEqual({
        headers: ['Field', 'Type', 'Nullable', 'Since'],
        rows: [
          ['park_codePK', 'TEXT', '', ''],
          ['customer_typePK', 'customer_type', '', ''],
          ['current_season_start', 'DATE', '', ''],
          ['current_season_end', 'DATE', '', ''],
          ['next_season_start', 'DATE', 'nullable', ''],
          ['next_season_end', 'DATE', 'nullable', ''],
          ['surfaces', 'beach_surface[]', 'nullable', 'Change set #12'],
        ],
      });
    });

    it('says in a JSON column whether each field that has the choice is served as a string or a number, and nothing for any other field', async () => {
      const declared = [
        field('park_code', 'TEXT', { key: true, json: null }),
        field('offer_type', 'offer_type', { json: null }),
        field('offer_price', 'NUMERIC(10,2)', { nullable: true, json: 'string' }),
        field('discount_percent', 'NUMERIC(5,2)', { nullable: true, json: 'number' }),
        field('redeemed', 'BIGINT[]', { json: 'number', since: 12 }),
      ];
      stubApi(production({ entities: [entity({ name: 'Park Offer', fields: declared })] }));
      renderAt('/production/entities/Park%20Offer/v1/design');
      const fields = await section('Fields');
      expect(read(fields.getByRole('table'))).toEqual({
        headers: ['Field', 'Type', 'JSON', 'Nullable', 'Since'],
        rows: [
          ['park_codePK', 'TEXT', '', '', ''],
          ['offer_type', 'offer_type', '', '', ''],
          ['offer_price', 'NUMERIC(10,2)', 'string', 'nullable', ''],
          ['discount_percent', 'NUMERIC(5,2)', 'number', 'nullable', ''],
          ['redeemed', 'BIGINT[]', 'number', '', 'Change set #12'],
        ],
      });
    });

    it('has no JSON column for an entity whose fields have no such choice', async () => {
      const declared = [field('park_code', 'TEXT', { key: true, json: null }), field('position', 'INTEGER', { key: true, json: null }), field('caption', 'TEXT', { nullable: true, json: null })];
      stubApi(production({ entities: [entity({ name: 'Park Photo', fields: declared })] }));
      renderAt('/production/entities/Park%20Photo/v1/design');
      const fields = await section('Fields');
      expect(read(fields.getByRole('table'))).toEqual({
        headers: ['Field', 'Type', 'Nullable', 'Since'],
        rows: [
          ['park_codePK', 'TEXT', '', ''],
          ['positionPK', 'INTEGER', '', ''],
          ['caption', 'TEXT', 'nullable', ''],
        ],
      });
    });

    it('shows the fields as before when the server does not say how they are served', async () => {
      const declared = [field('park_code', 'TEXT', { key: true }), field('offer_price', 'NUMERIC(10,2)', { nullable: true }), field('redeemed', 'BIGINT', { since: 12 })];
      stubApi(production({ entities: [entity({ name: 'Park Offer', fields: declared })] }));
      renderAt('/production/entities/Park%20Offer/v1/design');
      const fields = await section('Fields');
      expect(read(fields.getByRole('table'))).toEqual({
        headers: ['Field', 'Type', 'Nullable', 'Since'],
        rows: [
          ['park_codePK', 'TEXT', '', ''],
          ['offer_price', 'NUMERIC(10,2)', 'nullable', ''],
          ['redeemed', 'BIGINT', '', 'Change set #12'],
        ],
      });
    });

    it('links the type of an enum, and of an array of an enum, to the page of the enum, and no other type', async () => {
      stubApi(production());
      renderAt('/production/entities/Park%20Season/v2/design');
      const fields = await section('Fields');
      await fields.findByRole('link', { name: 'customer_type' });
      expect(fields.getAllByRole('link').map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
        ['customer_type', '/production/enums/customer_type'],
        ['beach_surface[]', '/production/enums/beach_surface'],
      ]);
    });

    it('shows a type that is not an enum on the server as text', async () => {
      stubApi(serverRoutes('production', { entities: [SEASON_V2] }));
      renderAt('/production/entities/Park%20Season/v2/design');
      const fields = await section('Fields');
      expect(fields.getByText('customer_type', { selector: 'td:nth-child(2)' })).toBeTruthy();
      expect(fields.getByText('beach_surface[]')).toBeTruthy();
      expect(fields.queryAllByRole('link')).toEqual([]);
    });

    it('opens the page of an enum from the type of a field', async () => {
      stubApi(production());
      renderAt('/production/entities/Park%20Season/v2/design');
      const fields = await section('Fields');
      fireEvent.click(await fields.findByRole('link', { name: 'beach_surface[]' }));
      await waitFor(() => expect(location.pathname).toBe('/production/enums/beach_surface'));
      expect(await screen.findByRole('heading', { level: 1, name: 'Beach Surface' })).toBeTruthy();
    });

    it('shows each check with its SQL in full', async () => {
      stubApi(production());
      renderAt('/production/entities/Park%20Season/v2/design');
      const checks = await section('Checks');
      expect(read(checks.getByRole('table'))).toEqual({
        headers: ['Name', 'Expression'],
        rows: [
          [CURRENT_ORDER.name, CURRENT_ORDER.expression],
          [NEXT_ORDER.name, NEXT_ORDER.expression],
        ],
      });
    });

    it('gives each condition of a check outside brackets a line of its own', async () => {
      const offer = { name: 'park_offer_value', expression: "(offer_type = 'Offer Price' AND offer_price IS NOT NULL) OR (offer_type = 'Percent Off' AND discount_percent IS NOT NULL)" };
      stubApi({ ...production(), '/servers/production/admin/entities/Park%20Season/v2': { body: { ...SEASON_V2, checks: [offer] } } });
      renderAt('/production/entities/Park%20Season/v2/design');
      const checks = await section('Checks');
      const lines = Array.from(checks.getByRole('table').querySelectorAll('td.expression div')).map((line) => line.textContent);
      expect(lines).toEqual(["(offer_type = 'Offer Price' AND offer_price IS NOT NULL)", "OR (offer_type = 'Percent Off' AND discount_percent IS NOT NULL)"]);
    });

    it('has no Checks section for an entity without checks', async () => {
      stubApi(production());
      renderAt('/production/entities/Park%20Photo/v1/design');
      await section('Fields');
      expect(main().queryByRole('region', { name: 'Checks' })).toBeNull();
      expect(main().queryByText('Checks')).toBeNull();
    });

    describe('references', () => {
      const PARK = entity({ referencedBy: [refers('Park Model', { park_code: 'code' }), refers('Park Season', { park_code: 'code' }, 2)] });
      const MODEL = entity({ name: 'Model', fields: [field('code', 'TEXT', { key: true }), field('vat_code', 'vat_code')], references: [refers('VAT Rate', { vat_code: 'code' })], referencedBy: [refers('Park Model', { model_code: 'code' })], projections: [] });
      const PARK_MODEL = entity({
        name: 'Park Model',
        fields: [field('park_code', 'TEXT', { key: true }), field('model_code', 'TEXT', { key: true })],
        references: [refers('Park', { park_code: 'code' }), refers('Model', { model_code: 'code' })],
        referencedBy: [refers('Park Offer', { park_code: 'park_code', model_code: 'model_code' })],
        projections: [],
      });
      const PARK_OFFER = entity({
        name: 'Park Offer',
        fields: [field('park_code', 'TEXT', { key: true }), field('model_code', 'TEXT', { key: true }), field('year', 'INTEGER', { key: true })],
        checks: [CURRENT_ORDER],
        references: [refers('Park Model', { park_code: 'park_code', model_code: 'model_code' }), refers('Park', { park_code: 'code' })],
        referencedBy: [],
        projections: [],
      });
      const REGION = entity({ name: 'Region', fields: [field('code', 'TEXT', { key: true }), field('parent_code', 'TEXT', { nullable: true })], references: [refers('Region', { parent_code: 'code' })], referencedBy: [refers('Region', { parent_code: 'code' })], projections: [] });
      const MANUFACTURER = entity({ name: 'Manufacturer', references: [], referencedBy: [], projections: [] });

      function refers(name: string, on: Record<string, string>, version = 1) {
        return { entity: { name, version }, on: Object.entries(on).map(([field, key]) => ({ field, key })) };
      }

      function related() {
        return production({ entities: [PARK, MODEL, PARK_MODEL, PARK_OFFER, REGION, MANUFACTURER], enums: [enumeration('vat_code', ['S', 'Z'], 'VAT Code')] });
      }

      function lines(table: HTMLElement) {
        return Array.from(table.querySelectorAll('tbody tr')).map((row) => Array.from(row.querySelectorAll('td')).map((td) => Array.from(td.children).map((line) => line.textContent)));
      }

      function referred(table: HTMLElement) {
        const column = read(table).headers.indexOf('References');
        return Array.from(table.querySelectorAll('tbody tr')).map((row) => {
          const cells = Array.from(row.querySelectorAll('td'));
          return [cells[0]?.firstElementChild?.textContent, Array.from(cells[column]?.children ?? []).map((line) => Array.from(line.children).map((part) => part.textContent))];
        });
      }

      function links(region: ReturnType<typeof within>) {
        return region.getAllByRole('link').map((link: HTMLElement) => [link.textContent, link.getAttribute('href')]);
      }

      function headings() {
        return main()
          .getAllByRole('heading', { level: 2 })
          .map((heading) => heading.textContent);
      }

      it('lists the entities that refer to it between its fields and its checks, and has no list of the entities it refers to', async () => {
        stubApi({ ...related(), '/servers/production/admin/entities/Park%20Model/v1': { body: { ...PARK_MODEL, checks: [CURRENT_ORDER] } } });
        renderAt('/production/entities/Park%20Model/v1/design');
        await section('Fields');
        expect(headings()).toEqual(['Used by', 'Fields', 'Referenced by', 'Checks']);
      });

      it('has a References column between Nullable and Since for an entity with a field that refers to another', async () => {
        stubApi(related());
        renderAt('/production/entities/Park%20Model/v1/design');
        const fields = await section('Fields');
        expect(read(fields.getByRole('table'))).toEqual({
          headers: ['Field', 'Type', 'Nullable', 'References', 'Since'],
          rows: [
            ['park_codePK', 'TEXT', '', 'Park v1 code', ''],
            ['model_codePK', 'TEXT', '', 'Model v1 code', ''],
          ],
        });
      });

      it('puts the References column after the JSON and Nullable columns of an entity that has both', async () => {
        const declared = [field('park_code', 'TEXT', { key: true, json: null }), field('offer_price', 'NUMERIC(10,2)', { nullable: true, json: 'string' })];
        stubApi(production({ entities: [entity({ name: 'Park Offer', fields: declared, references: [refers('Park', { park_code: 'code' })], referencedBy: [] })] }));
        renderAt('/production/entities/Park%20Offer/v1/design');
        expect(read((await section('Fields')).getByRole('table')).headers).toEqual(['Field', 'Type', 'JSON', 'Nullable', 'References', 'Since']);
      });

      it('shows beside each field the entity it refers to and the field of the key it names, a line for each reference the field is part of', async () => {
        stubApi(related());
        renderAt('/production/entities/Park%20Offer/v1/design');
        const fields = await section('Fields');
        expect(referred(fields.getByRole('table'))).toEqual([
          [
            'park_code',
            [
              ['Park Model v1', 'park_code'],
              ['Park v1', 'code'],
            ],
          ],
          ['model_code', [['Park Model v1', 'model_code']]],
          ['year', []],
        ]);
      });

      it('links each entity a field refers to to the design of that entity', async () => {
        stubApi(related());
        renderAt('/production/entities/Park%20Offer/v1/design');
        expect(links(await section('Fields'))).toEqual([
          ['Park Model v1', '/production/entities/Park%20Model/v1/design'],
          ['Park v1', '/production/entities/Park/v1/design'],
          ['Park Model v1', '/production/entities/Park%20Model/v1/design'],
        ]);
      });

      it('links the type of an enum field that refers to an entity to the enum, and the entity it refers to to the entity', async () => {
        stubApi(related());
        renderAt('/production/entities/Model/v1/design');
        const fields = await section('Fields');
        await fields.findByRole('link', { name: 'vat_code' });
        expect(links(fields)).toEqual([
          ['vat_code', '/production/enums/vat_code'],
          ['VAT Rate v1', '/production/entities/VAT%20Rate/v1/design'],
        ]);
      });

      it('has no References column for an entity none of whose fields refers to another', async () => {
        stubApi(related());
        renderAt('/production/entities/Park/v1/design');
        const fields = await section('Fields');
        expect(read(fields.getByRole('table')).headers).toEqual(['Field', 'Type', 'Nullable', 'Since']);
        expect(fields.queryAllByRole('link')).toEqual([]);
      });

      it('shows each reference to it with the entity that refers, a link to the design of that entity, and the field that refers', async () => {
        stubApi(related());
        renderAt('/production/entities/Park/v1/design');
        const referencedBy = await section('Referenced by');
        expect(read(referencedBy.getByRole('table'))).toEqual({
          headers: ['Entity', 'Field'],
          rows: [
            ['Park Model v1', 'park_code'],
            ['Park Season v2', 'park_code'],
          ],
        });
        expect(links(referencedBy)).toEqual([
          ['Park Model v1', '/production/entities/Park%20Model/v1/design'],
          ['Park Season v2', '/production/entities/Park%20Season/v2/design'],
        ]);
      });

      it('gives each field of a reference to it on several fields a line of its own', async () => {
        stubApi(related());
        renderAt('/production/entities/Park%20Model/v1/design');
        expect(lines((await section('Referenced by')).getByRole('table'))).toEqual([[['Park Offer v1'], ['park_code', 'model_code']]]);
      });

      it('shows an entity that refers to itself beside the field that refers and among those that refer to it', async () => {
        stubApi(related());
        renderAt('/production/entities/Region/v1/design');
        expect(referred((await section('Fields')).getByRole('table'))).toEqual([
          ['code', []],
          ['parent_code', [['Region v1', 'code']]],
        ]);
        expect(read((await section('Referenced by')).getByRole('table')).rows).toEqual([['Region v1', 'parent_code']]);
      });

      it('has no Referenced by section for an entity that none refers to', async () => {
        stubApi(related());
        renderAt('/production/entities/Park%20Offer/v1/design');
        await section('Fields');
        expect(headings()).toEqual(['Used by', 'Fields', 'Checks']);
      });

      it('shows nothing about references for an entity that neither refers to another nor is referred to', async () => {
        stubApi(related());
        renderAt('/production/entities/Manufacturer/v1/design');
        const fields = await section('Fields');
        expect(headings()).toEqual(['Used by', 'Fields']);
        expect(read(fields.getByRole('table')).headers).not.toContain('References');
        expect(fields.queryAllByRole('link')).toEqual([]);
      });

      it('shows nothing about references when the server does not say what the entity refers to', async () => {
        stubApi(production());
        renderAt('/production/entities/Park%20Season/v2/design');
        const fields = await section('Fields');
        expect(headings()).toEqual(['Used by', 'Fields', 'Checks']);
        expect(read(fields.getByRole('table')).headers).not.toContain('References');
      });

      it('opens the design of an entity from the list of those that refer to it', async () => {
        stubApi(related());
        renderAt('/production/entities/Park/v1/design');
        fireEvent.click((await section('Referenced by')).getByRole('link', { name: 'Park Model v1' }));
        await waitFor(() => expect(location.pathname).toBe('/production/entities/Park%20Model/v1/design'));
        expect(await screen.findByRole('heading', { level: 1, name: 'Park Model' })).toBeTruthy();
      });

      it('opens the design of an entity from a field that refers to it', async () => {
        stubApi(related());
        renderAt('/production/entities/Park%20Model/v1/design');
        fireEvent.click((await section('Fields')).getByRole('link', { name: 'Model v1' }));
        await waitFor(() => expect(location.pathname).toBe('/production/entities/Model/v1/design'));
        expect(await screen.findByRole('heading', { level: 1, name: 'Model' })).toBeTruthy();
      });
    });

    it('does not wait for the change sets', async () => {
      stubApi({ ...production(), [`${SEASON}/change-sets`]: { status: 500, body: { error: 'Database unavailable' } } });
      renderAt('/production/entities/Park%20Season/v2/design');
      await section('Fields');
      expect(screen.queryByRole('alert')).toBeNull();
      expect(tabs()[0]).toEqual({ label: 'Timeline', count: undefined, href: '/production/entities/Park%20Season/v2', current: null });
    });
  });
});
