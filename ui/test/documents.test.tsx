import { fireEvent, screen, waitFor, within } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ProjectionDeclaration } from '../src/types';
import { type Routes, type Stub, captureDownloads, entity, enumeration, field, projection, serverRoutes, stubApi, stubClipboard, stubExecCommand } from './fixtures';
import { applied, carried, declaration, declarationRoutes, filter, lookup, nest } from './projectionFixtures';
import { renderAt } from './render';

const API = '/servers/production/api/projections/Parks/v1';
const CHANGE_SETS_ROUTE = '/servers/production/admin/projections/Parks/v1/change-sets';
const AT = '/production/projections/Parks/v1/change-sets';

const CHANGE_SETS = [
  applied({ id: 1, effective: '2020-01-01T00:00:00.000Z', description: '2020 Parks' }),
  applied({ id: 2, effective: '2021-01-01T00:00:00.000Z', description: '2021 Parks' }),
  applied({ id: 3, effective: '2022-01-01T00:00:00.000Z', description: '2022 Parks' }),
];

// Change set 2 was re-issued as 4, which takes its place in the change log
const REISSUED = [applied({ id: 1 }), applied({ id: 4, effective: '2021-01-01T00:00:00.000Z', description: '2021 Parks', reissuedFrom: 2 })];

const PARK = entity({ fields: [field('code', 'TEXT', { key: true }), field('name'), field('region', 'park_region'), field('opened', 'TIMESTAMP WITH TIME ZONE', { nullable: true })] });
const ROUTE = entity({ name: 'Beach Route', fields: [field('park_code', 'TEXT', { key: true }), field('beach_code', 'TEXT', { key: true }), field('distance_metres', 'INTEGER')] });
const BEACH = entity({ name: 'Beach', fields: [field('code', 'TEXT', { key: true }), field('name'), field('surfaces', 'beach_surface[]')] });
const PARK_MODEL = entity({ name: 'Park Model', fields: [field('park_code', 'TEXT', { key: true }), field('model_code', 'TEXT', { key: true })] });
const MODEL = entity({ name: 'Model', fields: [field('code', 'TEXT', { key: true }), field('name'), field('berths', 'INTEGER')] });
const OFFER = entity({ name: 'Offer', fields: [field('park_code', 'TEXT', { key: true }), field('model_code', 'TEXT', { key: true }), field('year', 'INTEGER', { key: true }), field('price', 'NUMERIC(10,2)', { nullable: true })] });
const ENTITIES = [BEACH, ROUTE, MODEL, OFFER, PARK, PARK_MODEL];

const ENUMS = [enumeration('beach_surface', ['Sandy', 'Rocky', 'Shingle']), enumeration('park_region', ['Scotland', 'South West', 'Wales', 'Yorkshire'])];

const PARAMETERS = [filter('code', 'equals'), filter('name', 'prefix'), filter('region', 'in'), filter('opened', 'range'), filter('beach_surface', 'contains', 'beach_routes.beach.surfaces'), filter('model', 'in', 'models.model_code'), filter('regions', 'range', 'region')];

// Each park nests its beach routes, which look up a beach, and the models it sells. A model is a link row that carries no fields of its own, only the model lookup and a nest of offers.
const PARKS = declaration({
  dependencies: ENTITIES.map(({ name, version }) => ({ name, version })),
  parameters: PARAMETERS,
  paging: { pageSize: 2, pageMax: 3 },
  nests: [
    nest('beach_routes', 'Beach Route', { park_code: 'code' }, { nests: [lookup('beach', 'Beach', { code: 'beach_code' })] }),
    nest('models', 'Park Model', { park_code: 'code' }, { fields: [], nests: [nest('offers', 'Offer', { park_code: 'park_code', model_code: 'model_code' }), lookup('model', 'Model', { code: 'model_code' })] }),
  ],
});

const FLAT = declaration({ dependencies: [{ name: 'Park', version: 1 }], parameters: [filter('code', 'equals')], fields: [carried('code'), carried('name')] });

// Each park looks up a beach, which looks up a twin beach and nests its routes.
const DEEP = declaration({
  dependencies: [PARK, ROUTE, BEACH].map(({ name, version }) => ({ name, version })),
  fields: [carried('code')],
  nests: [lookup('beach', 'Beach', { code: 'code' }, { fields: [carried('name')], nests: [nest('routes', 'Beach Route', { beach_code: 'code' }), lookup('twin', 'Beach', { code: 'code' }, { fields: [carried('name')] })] })],
});

const DEEP_DC = { code: 'DC', beach: { name: 'Sandy Bay', routes: [{ park_code: 'DC', distance_metres: 400 }], twin: { name: 'Sandy Cove' } } };

const CUSTOM = declaration({ root: null, dependencies: [{ name: 'Park', version: 1 }] });

const DC = {
  code: 'DC',
  name: 'Devon Cliffs',
  region: 'South West',
  opened: '2020-03-01T00:00:00.000Z',
  beach_routes: [
    { beach_code: 'SANDY_BAY', distance_metres: 400, beach: { name: 'Sandy Bay', surfaces: ['Sandy', 'Rocky'] } },
    { beach_code: 'LOST_COVE', distance_metres: 1200, beach: null },
  ],
  models: [
    {
      offers: [
        { year: 2026, price: '19995.00' },
        { year: 2027, price: null },
      ],
      model: { name: 'Clearwater', berths: 6 },
    },
    { offers: [], model: { name: 'Rio', berths: 4 } },
  ],
};

const PV = { code: 'PV', name: 'Primrose Valley', region: 'Yorkshire', opened: null, beach_routes: [], models: [] };

const DOCUMENTS = [DC, PV];

const NEXT = { 'X-Total-Count': '5', Link: `<${API}?fby_change_set_id=2&fby_page=2>; rel="next"` };

const ADDRESSED = { body: { servers: [{ id: 'production', name: 'Production', apiUrl: 'https://filby.example.com/reference' }] } };

function stub(overrides: Routes = {}, declarations: ProjectionDeclaration[] = [PARKS]) {
  return stubApi({
    ...serverRoutes('production', { projections: [projection(), projection({ version: 2 })], entities: ENTITIES, enums: ENUMS, changeLogs: { 'Parks v1': CHANGE_SETS } }),
    ...declarationRoutes('production', declarations),
    [API]: { body: DOCUMENTS, headers: NEXT },
    ...overrides,
  });
}

function shown() {
  return Array.from(document.querySelectorAll('.request .verb, .request .url')).map((part) => part.textContent);
}

function sent(requests: URL[]) {
  return requests.filter(({ pathname }) => pathname === API).map(String);
}

function request(query: string) {
  return `http://localhost${API}?${query}`;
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

function apply(editor: ReturnType<typeof within>) {
  fireEvent.click(editor.getByRole('button', { name: 'Apply' }));
}

function type(box: HTMLElement, value: string) {
  fireEvent.input(box, { target: { value } });
}

function total() {
  return document.querySelector('.pager')?.textContent;
}

function headings(table: HTMLElement) {
  return Array.from(table.querySelectorAll(':scope > thead th')).map((th) => th.textContent);
}

function rows(table: HTMLElement) {
  return Array.from(table.querySelectorAll<HTMLElement>(':scope > tbody > tr'));
}

function cells(row: HTMLElement) {
  return Array.from(row.querySelectorAll(':scope > td')).map((td) => td.textContent);
}

function titles(row: HTMLElement) {
  return Array.from(row.querySelectorAll(':scope > td > .nest > .title')).map((title) => title.textContent);
}

function buttons() {
  return Array.from(document.querySelectorAll('.request button, .response button')).map((button) => button.getAttribute('aria-label'));
}

describe('Documents', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2021-06-15T12:00:00.000Z'), toFake: ['Date'] });
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('shows the projection, the change set on screen and the total', async () => {
    const requests = stub();
    renderAt(`${AT}/2`);
    expect(await screen.findByText('1–2 of 5')).toBeTruthy();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Parks');
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' }).textContent).toBe('ExampleProductionProjectionsParks v1Change set 2');
    expect((await picker()).getByRole('button').textContent).toBe('#22021 ParksJan 1, 2021, 12:00 AMlive');
    expect(sent(requests)).toEqual([request('fby_change_set_id=2')]);
  });

  it('opens the timeline of another version from the switcher beside the title', async () => {
    stub();
    renderAt(`${AT}/2`);
    const versions = within(await screen.findByRole('navigation', { name: 'Version' })).getAllByRole('link');
    expect(versions.map((link) => [link.textContent, link.getAttribute('href'), link.getAttribute('aria-current')])).toEqual([
      ['v1', '/production/projections/Parks/v1', 'page'],
      ['v2', '/production/projections/Parks/v2', null],
    ]);
  });

  describe('change set picker', () => {
    it('steps to the newer change set with the up arrow and to the older with the down arrow, keeping the filters', async () => {
      stub();
      renderAt(`${AT}/2?name=Dev`);
      const group = await picker();
      const [up, down] = group.getAllByRole('link');
      expect(up?.getAttribute('aria-label')).toBe('Newer change set');
      expect(up?.getAttribute('href')).toBe(`${AT}/3?name=Dev`);
      expect(down?.getAttribute('aria-label')).toBe('Older change set');
      expect(down?.getAttribute('href')).toBe(`${AT}/1?name=Dev`);
      fireEvent.click(up as HTMLElement);
      await waitFor(() => expect(location.pathname).toBe(`${AT}/3`));
      expect(location.search).toBe('?name=Dev');
      expect(group.getByRole('button').textContent).toBe('#32022 ParksJan 1, 2022, 12:00 AM');
      fireEvent.click(group.getByRole('link', { name: 'Older change set' }));
      await waitFor(() => expect(location.pathname).toBe(`${AT}/2`));
      expect(location.search).toBe('?name=Dev');
    });

    it('puts the arrows before the change set', async () => {
      stub();
      renderAt(`${AT}/2`);
      const group = await screen.findByRole('group', { name: 'Change set' });
      expect(Array.from(group.children).map((child) => child.getAttribute('aria-label') ?? child.tagName)).toEqual(['Newer change set', 'Older change set', 'BUTTON']);
    });

    it('disables the up arrow at the newest change set', async () => {
      stub();
      renderAt(`${AT}/3`);
      const group = await picker();
      const up = group.getByRole('link', { name: 'Newer change set' });
      expect(up.getAttribute('aria-disabled')).toBe('true');
      expect(up.hasAttribute('href')).toBe(false);
      expect(group.getByRole('link', { name: 'Older change set' }).getAttribute('href')).toBe(`${AT}/2`);
    });

    it('disables the down arrow at the oldest change set', async () => {
      stub();
      renderAt(`${AT}/1`);
      const group = await picker();
      const down = group.getByRole('link', { name: 'Older change set' });
      expect(down.getAttribute('aria-disabled')).toBe('true');
      expect(down.hasAttribute('href')).toBe(false);
      expect(group.getByRole('link', { name: 'Newer change set' }).getAttribute('href')).toBe(`${AT}/2`);
    });

    it('lists the change sets newest first and jumps to the chosen one, keeping the filters', async () => {
      stub();
      renderAt(`${AT}/2?region=Wales`);
      const group = await picker();
      expect(group.queryByRole('list')).toBeNull();
      fireEvent.click(group.getByRole('button'));
      const items = within(group.getByRole('list', { name: 'Change sets' })).getAllByRole('link');
      expect(items.map((item) => item.textContent)).toEqual(['#32022 ParksJan 1, 2022, 12:00 AM', '#22021 ParksliveJan 1, 2021, 12:00 AM', '#12020 ParksJan 1, 2020, 12:00 AM']);
      expect(items.map((item) => item.getAttribute('aria-current'))).toEqual([null, 'true', null]);
      fireEvent.click(items[2] as HTMLElement);
      await waitFor(() => expect(location.pathname).toBe(`${AT}/1`));
      expect(location.search).toBe('?region=Wales');
      expect(group.queryByRole('list')).toBeNull();
      expect(group.getByRole('button').textContent).toBe('#12020 ParksJan 1, 2020, 12:00 AM');
    });

    it('goes back to the first page from the arrows and from the list, keeping the filters, the view and the page size', async () => {
      stub();
      renderAt(`${AT}/2?name=Dev&fby_page=2&fby_page_size=1&fby_view=json`);
      const group = await picker();
      expect(group.getByRole('link', { name: 'Newer change set' }).getAttribute('href')).toBe(`${AT}/3?name=Dev&fby_page_size=1&fby_view=json`);
      expect(group.getByRole('link', { name: 'Older change set' }).getAttribute('href')).toBe(`${AT}/1?name=Dev&fby_page_size=1&fby_view=json`);
      fireEvent.click(group.getByRole('button'));
      const items = within(group.getByRole('list', { name: 'Change sets' })).getAllByRole('link');
      expect(items.map((item) => item.getAttribute('href'))).toEqual([3, 2, 1].map((id) => `${AT}/${id}?name=Dev&fby_page_size=1&fby_view=json`));
      fireEvent.click(items[2] as HTMLElement);
      await waitFor(() => expect(location.pathname).toBe(`${AT}/1`));
      expect(location.search).toBe('?name=Dev&fby_page_size=1&fby_view=json');
    });

    it('keeps the rows open when it moves from the first page', async () => {
      stub();
      renderAt(`${AT}/2?fby_page=1&fby_open=0&fby_open=0.models.0`);
      const group = await picker();
      expect(group.getByRole('link', { name: 'Newer change set' }).getAttribute('href')).toBe(`${AT}/3?fby_open=0&fby_open=0.models.0`);
      fireEvent.click(group.getByRole('link', { name: 'Older change set' }));
      await waitFor(() => expect(location.pathname).toBe(`${AT}/1`));
      expect(location.search).toBe('?fby_open=0&fby_open=0.models.0');
      expect(group.getByRole('link', { name: 'Newer change set' }).getAttribute('href')).toBe(`${AT}/2?fby_open=0&fby_open=0.models.0`);
    });

    it('closes the open rows when it moves from a later page', async () => {
      stub();
      renderAt(`${AT}/2?fby_page=2&fby_open=0&fby_open=0.models.0`);
      const group = await picker();
      expect(group.getAllByRole('link').map((link) => link.getAttribute('href'))).toEqual([`${AT}/3`, `${AT}/1`]);
      fireEvent.click(group.getByRole('button'));
      const items = within(group.getByRole('list', { name: 'Change sets' })).getAllByRole('link');
      expect(items.map((item) => item.getAttribute('href'))).toEqual([`${AT}/3`, `${AT}/2`, `${AT}/1`]);
    });

    it('closes the list with Escape or a press elsewhere, without leaving the page', async () => {
      stub();
      renderAt(`${AT}/2`);
      const group = await picker();
      fireEvent.click(group.getByRole('button'));
      expect(group.getByRole('list')).toBeTruthy();
      fireEvent.keyDown(document.body, { key: 'Escape' });
      expect(group.queryByRole('list')).toBeNull();
      expect(location.pathname).toBe(`${AT}/2`);
      fireEvent.click(group.getByRole('button'));
      expect(group.getByRole('list')).toBeTruthy();
      fireEvent.pointerDown(document.body);
      expect(group.queryByRole('list')).toBeNull();
      expect(location.pathname).toBe(`${AT}/2`);
    });
  });

  describe('filters', () => {
    it('offers the declared parameters, each with its match in words', async () => {
      stub();
      renderAt(`${AT}/2`);
      const bar = await filters();
      fireEvent.click(bar.getByRole('button', { name: 'Filter' }));
      const offered = within(bar.getByRole('list', { name: 'Parameters' })).getAllByRole('button');
      expect(offered.map((button) => button.textContent)).toEqual(['code is', 'name starts with', 'region is any of', 'opened between', 'beach_surface contains beach_routes.beach.surfaces', 'model is any of models.model_code', 'regions between region']);
    });

    it('adds a filter as a pill, back on the first page with the rows closed', async () => {
      const requests = stub();
      renderAt(`${AT}/2?fby_page=2&fby_open=0`);
      const editor = await edit(/^name/);
      type(editor.getByRole('textbox'), 'Dev');
      apply(editor);
      await waitFor(() => expect(location.search).toBe('?name=Dev'));
      expect(await pills()).toEqual(['name starts with Dev']);
      expect((await filters()).queryByRole('form')).toBeNull();
      await waitFor(() => expect(sent(requests)).toContain(request('fby_change_set_id=2&name=Dev')));
    });

    it('offers the values of an enum and takes several for an in match', async () => {
      const requests = stub();
      renderAt(`${AT}/2`);
      const editor = await edit(/^region /);
      expect(editor.getAllByRole('checkbox').map((box) => box.closest('label')?.textContent)).toEqual(['Scotland', 'South West', 'Wales', 'Yorkshire']);
      fireEvent.click(editor.getByRole('checkbox', { name: 'Wales' }));
      fireEvent.click(editor.getByRole('checkbox', { name: 'South West' }));
      apply(editor);
      await waitFor(() => expect(location.search).toBe('?region=South+West&region=Wales'));
      expect(await pills()).toEqual(['region is any of South West, Wales']);
      await waitFor(() => expect(sent(requests)).toContain(request('fby_change_set_id=2&region=South+West&region=Wales')));
    });

    it('offers the values of an enum array and takes one for a contains match', async () => {
      const requests = stub();
      renderAt(`${AT}/2`);
      const editor = await edit(/^beach_surface/);
      expect(editor.getAllByRole('radio').map((box) => box.closest('label')?.textContent)).toEqual(['Sandy', 'Rocky', 'Shingle']);
      fireEvent.click(editor.getByRole('radio', { name: 'Sandy' }));
      fireEvent.click(editor.getByRole('radio', { name: 'Rocky' }));
      apply(editor);
      await waitFor(() => expect(location.search).toBe('?beach_surface=Rocky'));
      expect(await pills()).toEqual(['beach_surface contains Rocky']);
      await waitFor(() => expect(sent(requests)).toContain(request('beach_surface=Rocky&fby_change_set_id=2')));
    });

    it('takes two bounds for a range match, either of which can be left out', async () => {
      const requests = stub();
      renderAt(`${AT}/2`);
      const editor = await edit(/^opened/);
      type(editor.getByRole('textbox', { name: 'from' }), '2020-01-01');
      type(editor.getByRole('textbox', { name: 'to' }), '2020-12-31');
      apply(editor);
      await waitFor(() => expect(location.search).toBe('?opened_from=2020-01-01&opened_to=2020-12-31'));
      expect(await pills()).toEqual(['opened between 2020-01-01 and 2020-12-31']);
      await waitFor(() => expect(sent(requests)).toContain(request('fby_change_set_id=2&opened_from=2020-01-01&opened_to=2020-12-31')));

      fireEvent.click((await filters()).getByRole('button', { name: 'opened between 2020-01-01 and 2020-12-31' }));
      const upper = within((await filters()).getByRole('form'));
      expect((upper.getByRole('textbox', { name: 'from' }) as HTMLInputElement).value).toBe('2020-01-01');
      expect((upper.getByRole('textbox', { name: 'to' }) as HTMLInputElement).value).toBe('2020-12-31');
      type(upper.getByRole('textbox', { name: 'from' }), '');
      apply(upper);
      await waitFor(() => expect(location.search).toBe('?opened_to=2020-12-31'));
      expect(await pills()).toEqual(['opened is at most 2020-12-31']);

      fireEvent.click((await filters()).getByRole('button', { name: 'opened is at most 2020-12-31' }));
      const lower = within((await filters()).getByRole('form'));
      type(lower.getByRole('textbox', { name: 'from' }), '2020-06-01');
      type(lower.getByRole('textbox', { name: 'to' }), ' ');
      apply(lower);
      await waitFor(() => expect(location.search).toBe('?opened_from=2020-06-01'));
      expect(await pills()).toEqual(['opened is at least 2020-06-01']);
      await waitFor(() => expect(sent(requests)).toContain(request('fby_change_set_id=2&opened_from=2020-06-01')));
    });

    it('offers the values of an enum for each bound of a range match', async () => {
      stub();
      renderAt(`${AT}/2`);
      const editor = await edit(/^regions/);
      const [from, to] = editor.getAllByRole('combobox') as [HTMLSelectElement, HTMLSelectElement];
      expect([from.getAttribute('aria-label'), to.getAttribute('aria-label')]).toEqual(['from', 'to']);
      expect(Array.from(to.options).map((option) => option.value)).toEqual(['', 'Scotland', 'South West', 'Wales', 'Yorkshire']);
      fireEvent.change(to, { target: { value: 'Wales' } });
      apply(editor);
      await waitFor(() => expect(location.search).toBe('?regions_to=Wales'));
      expect(await pills()).toEqual(['regions is at most Wales']);
    });

    it('takes several values for an in match on a field that is not an enum', async () => {
      const requests = stub();
      renderAt(`${AT}/2`);
      const editor = await edit(/^model/);
      expect(editor.getAllByRole('textbox')).toHaveLength(1);
      type(editor.getAllByRole('textbox')[0] as HTMLElement, 'CLW');
      expect(editor.getAllByRole('textbox')).toHaveLength(2);
      type(editor.getAllByRole('textbox')[1] as HTMLElement, 'RIO');
      expect(editor.getAllByRole('textbox').map((box) => (box as HTMLInputElement).value)).toEqual(['CLW', 'RIO', '']);
      apply(editor);
      await waitFor(() => expect(location.search).toBe('?model=CLW&model=RIO'));
      expect(await pills()).toEqual(['model is any of CLW, RIO']);
      await waitFor(() => expect(sent(requests)).toContain(request('fby_change_set_id=2&model=CLW&model=RIO')));
    });

    it('opens a pill for editing and removes it with its cross', async () => {
      const requests = stub();
      renderAt(`${AT}/2?name=Dev&region=Wales&fby_page=2`);
      const bar = await filters();
      expect(await pills()).toEqual(['name starts with Dev', 'region is any of Wales']);
      fireEvent.click(bar.getByRole('button', { name: 'name starts with Dev' }));
      const editor = within(bar.getByRole('form', { name: 'name starts with' }));
      expect((editor.getByRole('textbox') as HTMLInputElement).value).toBe('Dev');
      type(editor.getByRole('textbox'), 'Prim');
      apply(editor);
      await waitFor(() => expect(location.search).toBe('?name=Prim&region=Wales'));
      fireEvent.click(bar.getByRole('button', { name: 'region is any of Wales' }));
      expect(within(bar.getByRole('form')).getAllByRole('checkbox', { checked: true })).toHaveLength(1);
      fireEvent.click(bar.getByRole('button', { name: 'Remove region' }));
      await waitFor(() => expect(location.search).toBe('?name=Prim'));
      expect(await pills()).toEqual(['name starts with Prim']);
      expect(bar.queryByRole('form')).toBeNull();
      await waitFor(() => expect(sent(requests)).toContain(request('fby_change_set_id=2&name=Prim')));
    });

    it('removes a filter that is applied with no value', async () => {
      stub();
      renderAt(`${AT}/2?name=Dev&region=Wales`);
      const bar = await filters();
      fireEvent.click(bar.getByRole('button', { name: 'region is any of Wales' }));
      const editor = within(bar.getByRole('form'));
      fireEvent.click(editor.getByRole('checkbox', { name: 'Wales' }));
      apply(editor);
      await waitFor(() => expect(location.search).toBe('?name=Dev'));
    });

    it('marks the parameters that are filtering and opens one with its value', async () => {
      stub();
      renderAt(`${AT}/2?code=DC`);
      const bar = await filters();
      fireEvent.click(bar.getByRole('button', { name: 'Filter' }));
      expect(
        within(bar.getByRole('list'))
          .getAllByRole('button')
          .map((button) => button.getAttribute('aria-current')),
      ).toEqual(['true', null, null, null, null, null, null]);
      fireEvent.click(bar.getByRole('button', { name: 'code is' }));
      expect((within(bar.getByRole('form')).getByRole('textbox') as HTMLInputElement).value).toBe('DC');
    });

    it('closes the menu with Escape or a press elsewhere, without leaving the page', async () => {
      stub();
      renderAt(`${AT}/2`);
      const editor = await edit(/^name/);
      fireEvent.keyDown(editor.getByRole('textbox'), { key: 'Escape' });
      const bar = await filters();
      expect(bar.queryByRole('form')).toBeNull();
      expect(location.pathname).toBe(`${AT}/2`);
      fireEvent.click(bar.getByRole('button', { name: 'Filter' }));
      expect(bar.getByRole('list')).toBeTruthy();
      fireEvent.pointerDown(document.body);
      expect(bar.queryByRole('list')).toBeNull();
    });

    it('restores the filters, the page, the page size and the view from the address', async () => {
      const requests = stub();
      renderAt(`${AT}/2?fby_view=json&fby_page_size=3&fby_page=2&opened_from=2020-01-01&region=Wales&region=Scotland`);
      await screen.findByLabelText('Response body');
      expect(await pills()).toEqual(['region is any of Wales, Scotland', 'opened is at least 2020-01-01']);
      expect(sent(requests)).toEqual([request('fby_change_set_id=2&fby_page=2&fby_page_size=3&opened_from=2020-01-01&region=Scotland&region=Wales')]);
      expect((screen.getByLabelText(/Page size/) as HTMLInputElement).value).toBe('3');
      expect(screen.getByText('4–5 of 5')).toBeTruthy();
      expect((await views()).getByRole('link', { current: true }).textContent).toBe('JSON');
    });

    it.each(['?fby_view=json&region=Wales&code=DC&region=Scotland', '?region=Scotland&region=Wales&region=Scotland&fby_view=json&code=DC'])('asks for and shows the documents with the query in alphabetical order, leaving the address %s as it is', async (search) => {
      const requests = stub();
      renderAt(`${AT}/2${search}`);
      await screen.findByLabelText('Response body');
      expect(shown()).toEqual(['GET', '/projections/Parks/v1?code=DC&fby_change_set_id=2&region=Scotland&region=Wales']);
      expect(sent(requests)).toEqual([request('code=DC&fby_change_set_id=2&region=Scotland&region=Wales')]);
      expect(location.search).toBe(search);
    });

    it("shows Filby's error for a parameter the projection does not declare, keeping the picker and the filters", async () => {
      const requests = stub({ [API]: { status: 400, body: { error: "Projection 'Parks v1' has no parameter 'colour'" } } });
      renderAt(`${AT}/2?colour=red&code=DC`);
      expect((await screen.findByRole('alert')).textContent).toBe("Error 400 Projection 'Parks v1' has no parameter 'colour'");
      expect(sent(requests)).toEqual([request('code=DC&colour=red&fby_change_set_id=2')]);
      expect(await pills()).toEqual(['code is DC']);
      expect((await picker()).getByRole('button').textContent).toContain('2021 Parks');
    });
  });

  describe('table', () => {
    it('shows the root fields, then a count for each nest, with dates in local time and nulls muted', async () => {
      stub();
      renderAt(`${AT}/2`);
      const table = await screen.findByRole('table');
      expect(headings(table)).toEqual(['', 'code', 'name', 'region', 'opened', 'beach_routes', 'models']);
      const [first, second] = rows(table) as [HTMLElement, HTMLElement];
      expect(cells(first)).toEqual(['', 'DC', 'Devon Cliffs', 'South West', 'Mar 1, 2020, 12:00 AM', '2', '2']);
      expect(first.querySelector('time')?.getAttribute('datetime')).toBe('2020-03-01T00:00:00.000Z');
      expect(cells(second)).toEqual(['', 'PV', 'Primrose Valley', 'Yorkshire', 'null', '0', '0']);
      expect(second.querySelector('.null')?.textContent).toBe('null');
    });

    it('starts a row that has nested rows with an arrow, and no other', async () => {
      stub();
      renderAt(`${AT}/2`);
      const [first, second] = rows(await screen.findByRole('table')) as [HTMLElement, HTMLElement];
      expect(within(first).getByRole('button', { name: 'Nested rows' }).getAttribute('aria-expanded')).toBe('false');
      expect(within(second).queryByRole('button')).toBeNull();
    });

    it('opens a row in place to show each nest as a titled table, and a nested row the same way', async () => {
      const requests = stub();
      renderAt(`${AT}/2`);
      const table = await screen.findByRole('table');
      fireEvent.click(rows(table)[0] as HTMLElement);
      await waitFor(() => expect(location.search).toBe('?fby_open=0'));
      const [opened, beneath] = rows(table) as [HTMLElement, HTMLElement];
      expect(within(opened).getByRole('button', { name: 'Nested rows' }).getAttribute('aria-expanded')).toBe('true');
      expect(titles(beneath)).toEqual(['beach_routes 2', 'models 2']);
      const [routes, models] = within(beneath).getAllByRole('table') as [HTMLElement, HTMLElement];
      expect(headings(routes)).toEqual(['beach_code', 'distance_metres', 'beach.name', 'beach.surfaces']);
      expect(headings(models)).toEqual(['', 'model.name', 'model.berths', 'offers']);
      expect(rows(models).map(cells)).toEqual([
        ['', 'Clearwater', '6', '2'],
        ['', 'Rio', '4', '0'],
      ]);
      expect(within(rows(models)[1] as HTMLElement).queryByRole('button')).toBeNull();

      fireEvent.click(rows(models)[0] as HTMLElement);
      await waitFor(() => expect(location.search).toBe('?fby_open=0&fby_open=0.models.0'));
      const deeper = rows(models)[1] as HTMLElement;
      expect(titles(deeper)).toEqual(['offers 2']);
      const offers = within(deeper).getByRole('table');
      expect(headings(offers)).toEqual(['year', 'price']);
      expect(rows(offers).map(cells)).toEqual([
        ['2026', '19995.00'],
        ['2027', 'null'],
      ]);
      expect(sent(requests)).toEqual([request('fby_change_set_id=2')]);

      fireEvent.click(rows(table)[0] as HTMLElement);
      await waitFor(() => expect(location.search).toBe(''));
      expect(screen.getAllByRole('table')).toHaveLength(1);
    });

    it('titles an empty nest of an open row with its count, and draws no table for it', async () => {
      stub({ [API]: { body: [{ ...DC, beach_routes: [] }], headers: { 'X-Total-Count': '1' } } });
      renderAt(`${AT}/2?fby_open=0`);
      await waitFor(() => expect(screen.getAllByRole('table')).toHaveLength(2));
      const beneath = rows(screen.getAllByRole('table')[0] as HTMLElement)[1] as HTMLElement;
      expect(titles(beneath)).toEqual(['beach_routes 0', 'models 2']);
      expect(headings(within(beneath).getByRole('table'))).toEqual(['', 'model.name', 'model.berths', 'offers']);
    });

    it('opens the rows that the address names', async () => {
      const requests = stub();
      renderAt(`${AT}/2?fby_open=0&fby_open=0.models.0`);
      await waitFor(() => expect(screen.getAllByRole('table')).toHaveLength(4));
      expect(screen.getAllByRole('button', { name: 'Nested rows' }).map((button) => button.getAttribute('aria-expanded'))).toEqual(['true', 'true']);
      expect(sent(requests)).toEqual([request('fby_change_set_id=2')]);
    });

    it('does not open a row whose nests are empty', async () => {
      stub();
      renderAt(`${AT}/2?fby_open=1`);
      const table = await screen.findByRole('table');
      fireEvent.click(rows(table)[1] as HTMLElement);
      expect(rows(table)).toHaveLength(2);
      expect(location.search).toBe('?fby_open=1');
    });

    it("names a lookup's fields after the lookup, whether or not the row has fields of its own, and shows nulls where there is no record", async () => {
      stub();
      renderAt(`${AT}/2?fby_open=0`);
      await waitFor(() => expect(screen.getAllByRole('table')).toHaveLength(3));
      const [, routes, models] = screen.getAllByRole('table') as [HTMLElement, HTMLElement, HTMLElement];
      expect(headings(routes)).toEqual(['beach_code', 'distance_metres', 'beach.name', 'beach.surfaces']);
      expect(rows(routes).map(cells)).toEqual([
        ['SANDY_BAY', '400', 'Sandy Bay', 'Sandy, Rocky'],
        ['LOST_COVE', '1200', 'null', 'null'],
      ]);
      expect((rows(routes)[1] as HTMLElement).querySelectorAll('.null')).toHaveLength(2);
      expect(headings(models)).toEqual(['', 'model.name', 'model.berths', 'offers']);
    });

    it('names the fields and nests beneath a lookup by their path, and opens a nest beneath a lookup', async () => {
      stub({ [API]: { body: [DEEP_DC, { code: 'PV', beach: null }], headers: { 'X-Total-Count': '2' } } }, [DEEP]);
      renderAt(`${AT}/2?fby_open=0`);
      await waitFor(() => expect(screen.getAllByRole('table')).toHaveLength(2));
      const [parks, routes] = screen.getAllByRole('table') as [HTMLElement, HTMLElement];
      expect(headings(parks)).toEqual(['', 'code', 'beach.name', 'beach.twin.name', 'beach.routes']);
      expect([rows(parks)[0], rows(parks)[2]].map((row) => cells(row as HTMLElement))).toEqual([
        ['', 'DC', 'Sandy Bay', 'Sandy Cove', '1'],
        ['', 'PV', 'null', 'null', '0'],
      ]);
      expect(headings(routes)).toEqual(['park_code', 'distance_metres']);
      expect(rows(routes).map(cells)).toEqual([['DC', '400']]);
    });

    it('leaves out the fields, nests and lookups that documents at the change set do not carry yet', async () => {
      const altered = declaration({
        dependencies: [PARK, ROUTE, BEACH].map(({ name, version }) => ({ name, version })),
        fields: [carried('code'), carried('name', { as: 'title' }), carried('opened', { since: 3 })],
        nests: [nest('beach_routes', 'Beach Route', { park_code: 'code' }, { since: 3 }), lookup('beach', 'Beach', { code: 'code' }, { since: 3 })],
      });
      stub(
        {
          [API]: (url) =>
            url.searchParams.get('fby_change_set_id') === '2'
              ? { body: [{ code: 'DC', title: 'Devon Cliffs' }], headers: { 'X-Total-Count': '1' } }
              : { body: [{ code: 'DC', title: 'Devon Cliffs', opened: null, beach_routes: [], beach: { name: 'Sandy Bay', surfaces: [] } }], headers: { 'X-Total-Count': '1' } },
        },
        [altered],
      );
      renderAt(`${AT}/2`);
      const before = await screen.findByRole('table');
      expect(headings(before)).toEqual(['code', 'title']);
      expect(rows(before).map(cells)).toEqual([['DC', 'Devon Cliffs']]);
      fireEvent.click((await picker()).getByRole('link', { name: 'Newer change set' }));
      await waitFor(() => expect(location.pathname).toBe(`${AT}/3`));
      await waitFor(() => expect(headings(screen.getByRole('table'))).toEqual(['', 'code', 'title', 'opened', 'beach.name', 'beach.surfaces', 'beach_routes']));
      expect(rows(screen.getByRole('table')).map(cells)).toEqual([['', 'DC', 'Devon Cliffs', 'null', 'Sandy Bay', 'empty', '0']]);
    });

    it('says when there are no documents', async () => {
      stub({ [API]: { body: [], headers: { 'X-Total-Count': '0' } } });
      renderAt(`${AT}/2?code=XX`);
      expect(await screen.findByText('No documents')).toBeTruthy();
      expect(total()).toBeUndefined();
      expect(await pills()).toEqual(['code is XX']);
    });
  });

  describe('views', () => {
    it('offers the table and JSON for a projection with nests', async () => {
      stub();
      renderAt(`${AT}/2?name=Dev&fby_open=0`);
      const links = (await views()).getAllByRole('link');
      expect(links.map((link) => [link.textContent, link.getAttribute('href'), link.getAttribute('aria-current')])).toEqual([
        ['Table', `${AT}/2?name=Dev&fby_open=0`, 'true'],
        ['JSON', `${AT}/2?name=Dev&fby_view=json&fby_open=0`, null],
      ]);
    });

    it('offers the table and JSON for a projection with a nest beneath a lookup', async () => {
      stub({ [API]: { body: [DEEP_DC], headers: { 'X-Total-Count': '1' } } }, [DEEP]);
      renderAt(`${AT}/2`);
      const links = (await views()).getAllByRole('link');
      expect(links.map((link) => link.textContent)).toEqual(['Table', 'JSON']);
    });

    it('offers CSV as well for a projection without nests', async () => {
      stub({}, [FLAT]);
      renderAt(`${AT}/2`);
      const links = (await views()).getAllByRole('link');
      expect(links.map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
        ['Table', `${AT}/2`],
        ['JSON', `${AT}/2?fby_view=json`],
        ['CSV', `${AT}/2?fby_view=csv`],
      ]);
    });

    it('shows the table for an address that names a format but no view', async () => {
      const requests = stub({}, [FLAT]);
      renderAt(`${AT}/2?fby_format=csv&fby_change_set_id=9`);
      expect(await screen.findByRole('table')).toBeTruthy();
      expect(sent(requests)).toEqual([request('fby_change_set_id=2')]);
    });

    it('offers nothing to download or copy beside the table', async () => {
      stub();
      renderAt(`${AT}/2`);
      await screen.findByRole('table');
      expect(screen.queryByRole('button', { name: /Download/ })).toBeNull();
      expect(screen.queryByRole('button', { name: /Copy|Share/ })).toBeNull();
      expect(screen.queryByLabelText('Response body')).toBeNull();
    });

    it('shows the JSON under its request URL without a new request, and downloads and copies what is shown', async () => {
      const writeText = stubClipboard();
      const saved = captureDownloads();
      const requests = stub();
      renderAt(`${AT}/2?name=Dev`);
      await screen.findByRole('table');
      fireEvent.click((await views()).getByRole('link', { name: 'JSON' }));
      await waitFor(() => expect(location.search).toBe('?name=Dev&fby_view=json'));
      const body = await screen.findByLabelText('Response body');
      expect(body.textContent).toBe(JSON.stringify(DOCUMENTS, null, 2));
      expect(shown()).toEqual(['GET', '/projections/Parks/v1?fby_change_set_id=2&name=Dev']);
      expect(screen.queryByRole('table')).toBeNull();
      expect(sent(requests)).toEqual([request('fby_change_set_id=2&name=Dev')]);
      expect(screen.getByText('1–2 of 5')).toBeTruthy();

      expect(buttons()).toEqual(['Copy URL', 'Download JSON', 'Copy response body']);

      fireEvent.click(screen.getByRole('button', { name: 'Copy response body' }));
      expect(await screen.findByRole('button', { name: 'Copied' })).toBeTruthy();
      expect(writeText).toHaveBeenCalledWith(JSON.stringify(DOCUMENTS, null, 2));

      fireEvent.click(screen.getByRole('button', { name: 'Download JSON' }));
      expect(saved.map(({ blob, name }) => [name, blob.type])).toEqual([['Parks v1 change set 2.json', 'application/json']]);
      expect(await saved[0]?.blob.text()).toBe(body.textContent);

      fireEvent.click((await views()).getByRole('link', { name: 'Table' }));
      await waitFor(() => expect(location.search).toBe('?name=Dev'));
      expect(await screen.findByRole('table')).toBeTruthy();
      expect(sent(requests)).toHaveLength(1);
    });

    it('shows the CSV as Filby returns it under its request URL, and downloads what is shown', async () => {
      const csv = 'code,name\r\nDC,Devon Cliffs\r\nPV,Primrose Valley\r\n';
      const saved = captureDownloads();
      const requests = stub({ [API]: (url): Stub => (url.searchParams.get('fby_format') === 'csv' ? { text: csv, headers: { 'Content-Type': 'text/csv; charset=utf-8', 'X-Total-Count': '2' } } : { body: [{ code: 'DC', name: 'Devon Cliffs' }], headers: { 'X-Total-Count': '2' } }) }, [FLAT]);
      renderAt(`${AT}/2?code=DC`);
      fireEvent.click((await views()).getByRole('link', { name: 'CSV' }));
      await waitFor(() => expect(location.search).toBe('?code=DC&fby_view=csv'));
      const body = await screen.findByLabelText('Response body');
      expect(body.textContent).toBe(csv);
      expect(shown()).toEqual(['GET', '/projections/Parks/v1?code=DC&fby_change_set_id=2&fby_format=csv']);
      expect(sent(requests)).toContain(request('code=DC&fby_change_set_id=2&fby_format=csv'));
      expect(total()).toBe('Page size1–2 of 2');
      expect(buttons()).toEqual(['Copy URL', 'Download CSV', 'Copy response body']);
      fireEvent.click(screen.getByRole('button', { name: 'Download CSV' }));
      expect(saved.map(({ blob, name }) => [name, blob.type])).toEqual([['Parks v1 change set 2.csv', 'text/csv']]);
      expect(await saved[0]?.blob.text()).toBe(csv);
      fireEvent.click((await views()).getByRole('link', { name: 'Table' }));
      expect(rows(await screen.findByRole('table')).map(cells)).toEqual([['DC', 'Devon Cliffs']]);
    });

    it("shows the request at the server's own address, without the page's own parameters, and still asks the UI's handler", async () => {
      const csv = 'code,name\r\nDC,Devon Cliffs\r\n';
      const requests = stub({ '/config.json': ADDRESSED, [API]: (url): Stub => (url.searchParams.get('fby_format') === 'csv' ? { text: csv, headers: { 'Content-Type': 'text/csv; charset=utf-8', 'X-Total-Count': '1' } } : { body: [{ code: 'DC', name: 'Devon Cliffs' }], headers: { 'X-Total-Count': '1' } }) }, [FLAT]);
      renderAt(`${AT}/2?code=DC&fby_page_size=1&fby_view=json&fby_open=0`);
      expect((await screen.findByLabelText('Response body')).textContent).toBe(JSON.stringify([{ code: 'DC', name: 'Devon Cliffs' }], null, 2));
      expect(shown()).toEqual(['GET', 'https://filby.example.com/reference/projections/Parks/v1?code=DC&fby_change_set_id=2&fby_page_size=1']);

      fireEvent.click((await views()).getByRole('link', { name: 'CSV' }));
      await waitFor(() => expect(location.search).toBe('?code=DC&fby_page_size=1&fby_view=csv&fby_open=0'));
      await waitFor(() => expect(screen.getByLabelText('Response body').textContent).toBe(csv));
      expect(shown()).toEqual(['GET', 'https://filby.example.com/reference/projections/Parks/v1?code=DC&fby_change_set_id=2&fby_format=csv&fby_page_size=1']);

      expect(sent(requests)).toEqual([request('code=DC&fby_change_set_id=2&fby_page_size=1'), request('code=DC&fby_change_set_id=2&fby_format=csv&fby_page_size=1')]);
      expect(requests.map(({ origin }) => origin).filter((origin) => origin !== 'http://localhost')).toEqual([]);
    });

    it('shows an empty page as JSON', async () => {
      stub({ [API]: { body: [], headers: { 'X-Total-Count': '0' } } });
      renderAt(`${AT}/2?fby_view=json`);
      expect((await screen.findByLabelText('Response body')).textContent).toBe('[]');
      expect(screen.queryByText('No documents')).toBeNull();
    });

    it('keeps the view across pages and change sets', async () => {
      const requests = stub();
      renderAt(`${AT}/2?fby_view=json`);
      fireEvent.click(await screen.findByRole('button', { name: 'Next page' }));
      await waitFor(() => expect(location.search).toBe('?fby_page=2&fby_view=json'));
      await waitFor(() => expect(sent(requests)).toContain(request('fby_change_set_id=2&fby_page=2')));
      fireEvent.click((await picker()).getByRole('link', { name: 'Older change set' }));
      await waitFor(() => expect(location.pathname).toBe(`${AT}/1`));
      expect(location.search).toBe('?fby_view=json');
      expect(await screen.findByLabelText('Response body')).toBeTruthy();
    });

    it('copies the request with the button beside it, and turns the button into a tick for two seconds', async () => {
      vi.useFakeTimers({ now: new Date('2021-06-15T12:00:00.000Z'), toFake: ['Date', 'setTimeout', 'clearTimeout'] });
      const writeText = stubClipboard();
      stub({ '/config.json': ADDRESSED });
      renderAt(`${AT}/2?region=Wales&fby_view=json`);
      const button = await screen.findByRole('button', { name: 'Copy URL' });
      expect(button.closest('.request')).not.toBeNull();
      expect(button.textContent).toBe('');
      fireEvent.click(button);
      expect((await screen.findByRole('button', { name: 'Copied' })).querySelector('.lucide-check')).not.toBeNull();
      expect(writeText).toHaveBeenCalledWith('https://filby.example.com/reference/projections/Parks/v1?fby_change_set_id=2&region=Wales');
      await vi.advanceTimersByTimeAsync(2000);
      expect((await screen.findByRole('button', { name: 'Copy URL' })).querySelector('.lucide-copy')).not.toBeNull();
      expect(screen.queryByRole('button', { name: 'Copied' })).toBeNull();
    });

    it('copies the path alone for a server that has no address', async () => {
      const writeText = stubClipboard();
      stub();
      renderAt(`${AT}/2?fby_view=json`);
      fireEvent.click(await screen.findByRole('button', { name: 'Copy URL' }));
      expect(await screen.findByRole('button', { name: 'Copied' })).toBeTruthy();
      expect(writeText).toHaveBeenCalledWith('/projections/Parks/v1?fby_change_set_id=2');
    });

    it('copies through a hidden text box when there is no clipboard, as outside a secure context', async () => {
      Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
      const calls = stubExecCommand();
      stub();
      renderAt(`${AT}/2?fby_view=json`);
      const button = await screen.findByRole('button', { name: 'Copy URL' });
      button.focus();
      fireEvent.click(button);
      expect(await screen.findByRole('button', { name: 'Copied' })).toBeTruthy();
      expect(calls).toEqual([{ command: 'copy', text: '/projections/Parks/v1?fby_change_set_id=2' }]);
      expect(document.querySelector('textarea')).toBeNull();
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Copied' }));
    });

    it('copies through a hidden text box when the clipboard refuses the copy', async () => {
      stubClipboard(() => Promise.reject(new Error('NotAllowedError')));
      const calls = stubExecCommand();
      stub();
      renderAt(`${AT}/2?fby_view=json`);
      fireEvent.click(await screen.findByRole('button', { name: 'Copy response body' }));
      expect(await screen.findByRole('button', { name: 'Copied' })).toBeTruthy();
      expect(calls).toEqual([{ command: 'copy', text: JSON.stringify(DOCUMENTS, null, 2) }]);
    });

    it('says the copy failed when neither the clipboard nor the text box copies', async () => {
      stubClipboard(() => Promise.reject(new Error('NotAllowedError')));
      stubExecCommand(false);
      stub();
      renderAt(`${AT}/2?fby_view=json`);
      fireEvent.click(await screen.findByRole('button', { name: 'Copy URL' }));
      expect((await screen.findByRole('button', { name: 'Copy failed' })).querySelector('.lucide-x')).not.toBeNull();
      expect(document.querySelector('textarea')).toBeNull();
      expect(screen.getByRole('button', { name: 'Copy response body' })).toBeTruthy();
    });

    it('says the copy failed when there is no clipboard and no copy command', async () => {
      Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
      stub();
      renderAt(`${AT}/2?fby_view=json`);
      fireEvent.click(await screen.findByRole('button', { name: 'Copy URL' }));
      expect(await screen.findByRole('button', { name: 'Copy failed' })).toBeTruthy();
    });
  });

  describe('custom SQL projection', () => {
    const ROWS = [
      { code: 'DC', parks: 3, tags: ['coast', 'family'], extra: { pool: true } },
      { code: 'PV', parks: null, note: 'late' },
    ];

    it('shows its rows with no filters', async () => {
      const requests = stub({ [API]: { body: ROWS, headers: { 'X-Total-Count': '2' } } }, [CUSTOM]);
      renderAt(`${AT}/2`);
      const table = await screen.findByRole('table');
      expect(headings(table)).toEqual(['code', 'parks', 'tags', 'extra', 'note']);
      expect(rows(table).map(cells)).toEqual([
        ['DC', '3', 'coast, family', '{"pool":true}', 'null'],
        ['PV', 'null', 'null', 'null', 'late'],
      ]);
      expect(screen.queryByRole('button', { name: 'Filter' })).toBeNull();
      expect(total()).toBe('Page size1–2 of 2');
      expect(sent(requests)).toEqual([request('fby_change_set_id=2')]);
    });

    it('offers CSV, because it has no nests', async () => {
      stub({ [API]: { body: ROWS, headers: { 'X-Total-Count': '2' } } }, [CUSTOM]);
      renderAt(`${AT}/2`);
      expect((await views()).getAllByRole('link').map((link) => link.textContent)).toEqual(['Table', 'JSON', 'CSV']);
    });
  });

  describe('change set outside the change log', () => {
    it('says that a superseded change set was re-issued, linking to the re-issue', async () => {
      const requests = stub({ [CHANGE_SETS_ROUTE]: { body: REISSUED } });
      renderAt(`${AT}/2?name=Dev`);
      const note = await screen.findByText(/Re-issued as/);
      expect(note.textContent).toBe('Re-issued as change set 4 · documents as originally published');
      expect(within(note).getByRole('link', { name: 'change set 4' }).getAttribute('href')).toBe(`${AT}/4?name=Dev`);
      expect(await screen.findByRole('table')).toBeTruthy();
      expect(sent(requests)).toEqual([request('fby_change_set_id=2&name=Dev')]);
      const group = await picker();
      expect(group.getByRole('button').textContent).toBe('#2');
      expect(group.getAllByRole('link').map((link) => link.getAttribute('aria-disabled'))).toEqual(['true', 'true']);
      fireEvent.click(within(note).getByRole('link'));
      await waitFor(() => expect(location.pathname).toBe(`${AT}/4`));
      expect(location.search).toBe('?name=Dev');
      await waitFor(() => expect(screen.queryByText(/Re-issued as/)).toBeNull());
    });

    it('links a superseded change set to the first page of its re-issue, keeping the filters, the view and the page size', async () => {
      stub({ [CHANGE_SETS_ROUTE]: { body: REISSUED } });
      renderAt(`${AT}/2?name=Dev&fby_page=2&fby_page_size=1&fby_view=json&fby_open=0`);
      const note = await screen.findByText(/Re-issued as/);
      expect(within(note).getByRole('link').getAttribute('href')).toBe(`${AT}/4?name=Dev&fby_page_size=1&fby_view=json`);
    });

    it('keeps the rows open on the way to a re-issue from the first page', async () => {
      stub({ [CHANGE_SETS_ROUTE]: { body: REISSUED } });
      renderAt(`${AT}/2?fby_open=0`);
      const note = await screen.findByText(/Re-issued as/);
      expect(within(note).getByRole('link').getAttribute('href')).toBe(`${AT}/4?fby_open=0`);
    });

    it('says when a change set is not in the change log', async () => {
      stub({ [API]: { status: 400, body: { error: 'Change set 9 does not exist' } } });
      renderAt(`${AT}/9`);
      expect((await screen.findByRole('alert')).textContent).toBe('Error 400 Change set 9 does not exist');
      expect(screen.getByText("Change set 9 is not in this projection's change log")).toBeTruthy();
      expect((await picker()).getByRole('button').textContent).toBe('#9');
    });

    it('says a change set is not in the change log when the change log names only a later re-issue in its chain', async () => {
      // Change set 2 was re-issued as 3 and 3 as 4, so the change log names only 3
      stub({ [CHANGE_SETS_ROUTE]: { body: [applied({ id: 1 }), applied({ id: 4, effective: '2021-01-01T00:00:00.000Z', description: '2021 Parks', reissuedFrom: 3 })] } });
      renderAt(`${AT}/2`);
      expect(await screen.findByText("Change set 2 is not in this projection's change log")).toBeTruthy();
      expect(screen.queryByText(/Re-issued as/)).toBeNull();
    });

    it('has no note for a change set in the change log', async () => {
      stub({ [CHANGE_SETS_ROUTE]: { body: REISSUED } });
      renderAt(`${AT}/4`);
      await screen.findByRole('table');
      expect(document.querySelector('.documents-note')).toBeNull();
    });
  });

  describe('paging', () => {
    it('pages with the Link header and the total, closing the open rows', async () => {
      const requests = stub({
        [API]: (url) =>
          url.searchParams.get('fby_page') === '2'
            ? { body: DOCUMENTS, headers: { 'X-Total-Count': '5', Link: `<${API}?fby_change_set_id=2&fby_page=1>; rel="prev", <${API}?fby_change_set_id=2&fby_page=3>; rel="next"` } }
            : { body: DOCUMENTS, headers: NEXT },
      });
      renderAt(`${AT}/2?fby_open=0`);
      expect(await screen.findByText('1–2 of 5')).toBeTruthy();
      expect((screen.getByRole('button', { name: 'Previous page' }) as HTMLButtonElement).disabled).toBe(true);
      expect((screen.getByRole('button', { name: 'Next page' }) as HTMLButtonElement).disabled).toBe(false);
      fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
      await waitFor(() => expect(location.search).toBe('?fby_page=2'));
      expect(await screen.findByText('3–4 of 5')).toBeTruthy();
      expect((screen.getByRole('button', { name: 'Previous page' }) as HTMLButtonElement).disabled).toBe(false);
      expect(sent(requests)).toContain(request('fby_change_set_id=2&fby_page=2'));
      fireEvent.click(screen.getByRole('button', { name: 'Previous page' }));
      await waitFor(() => expect(location.search).toBe(''));
    });

    it('bounds the page size by the maximum and goes back to the first page', async () => {
      const requests = stub();
      renderAt(`${AT}/2?fby_page=2`);
      const input = (await screen.findByLabelText(/Page size/)) as HTMLInputElement;
      expect(input.value).toBe('2');
      expect(input.getAttribute('max')).toBe('3');
      fireEvent.change(input, { target: { value: '9' } });
      await waitFor(() => expect(location.search).toBe('?fby_page_size=3'));
      await waitFor(() => expect(sent(requests)).toContain(request('fby_change_set_id=2&fby_page_size=3')));
      expect(await screen.findByText('1–3 of 5')).toBeTruthy();
    });

    it('keeps the paging control, with both steps disabled, when the documents all fit on one page', async () => {
      stub({ [API]: { body: DOCUMENTS, headers: { 'X-Total-Count': '2' } } }, [declaration({ ...PARKS, paging: null })]);
      renderAt(`${AT}/2`);
      await waitFor(() => expect(total()).toBe('Page size1–2 of 2'));
      expect(['Previous page', 'Next page'].map((name) => (screen.getByRole('button', { name }) as HTMLButtonElement).disabled)).toEqual([true, true]);
    });

    it('keeps the page size on screen, with both steps disabled, when the chosen page size holds every document', async () => {
      stub({ [API]: { body: DOCUMENTS, headers: { 'X-Total-Count': '2' } } }, [declaration({ ...PARKS, paging: null })]);
      renderAt(`${AT}/2?fby_page_size=10`);
      expect(((await screen.findByLabelText(/Page size/)) as HTMLInputElement).value).toBe('10');
      expect(await screen.findByText('1–2 of 2')).toBeTruthy();
      expect(['Previous page', 'Next page'].map((name) => (screen.getByRole('button', { name }) as HTMLButtonElement).disabled)).toEqual([true, true]);
    });

    it('has no maximum page size when the projection declares no paging, and shows every document once the page size is cleared', async () => {
      stub({ [API]: { body: DOCUMENTS, headers: NEXT } }, [declaration({ ...PARKS, paging: null })]);
      renderAt(`${AT}/2?fby_page_size=2`);
      const input = (await screen.findByLabelText(/Page size/)) as HTMLInputElement;
      expect(input.value).toBe('2');
      expect(input.hasAttribute('max')).toBe(false);
      fireEvent.change(input, { target: { value: '' } });
      await waitFor(() => expect(location.search).toBe(''));
    });
  });

  it('goes up to the timeline with Escape', async () => {
    stub();
    renderAt(`${AT}/2`);
    await screen.findByRole('table');
    fireEvent.keyDown(document.body, { key: 'Escape' });
    await waitFor(() => expect(location.pathname).toBe('/production/projections/Parks/v1'));
  });

  it('shows the API error for a projection that does not exist', async () => {
    stub({}, []);
    renderAt(`${AT}/2`);
    expect((await screen.findByRole('alert')).textContent).toBe('Error 404 No route for /servers/production/admin/projections/Parks/v1');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Parks');
  });

  it.each([
    ['the table', '', '<html>Welcome</html>', 'Error The response is not JSON'],
    ['the JSON', '?fby_view=json', '<html>Welcome</html>', 'Error The response is not JSON'],
    ['the table', '', '{"documents":[]}', 'Error The response is not a list'],
  ])('shows an error in place of %s, keeping the picker and the menu, when the server answers with something else', async (_, query, body, message) => {
    stub({ [API]: { text: body } });
    renderAt(`${AT}/2${query}`);
    expect((await screen.findByRole('alert')).textContent).toBe(message);
    expect((await picker()).getByRole('button', { name: /2021 Parks/ })).toBeTruthy();
    expect(screen.getByRole('complementary')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
    expect(screen.queryByLabelText('Response body')).toBeNull();
  });

  it('shows the CSV as it comes, whatever it holds', async () => {
    stub({ [API]: (url) => (url.searchParams.get('fby_format') === 'csv' ? { text: '<html>Welcome</html>' } : { body: DOCUMENTS }) }, [FLAT]);
    renderAt(`${AT}/2?fby_view=csv`);
    expect((await screen.findByLabelText('Response body')).querySelector('pre')?.textContent).toBe('<html>Welcome</html>');
  });

  it('shows an error in place of a screen that cannot be drawn, keeps the menu and the search, and draws the next screen', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const stringify = JSON.stringify;
    vi.spyOn(JSON, 'stringify').mockImplementation((value, replacer, space) => {
      if (space === 2) throw new Error('The documents cannot be shown');
      return stringify(value, replacer as never, space);
    });
    stub();
    renderAt(`${AT}/2?fby_view=json`);
    expect((await screen.findByRole('alert')).textContent).toBe('Error The documents cannot be shown');
    expect(screen.getByRole('main').querySelector('.breadcrumb, table')).toBeNull();
    expect(screen.getByRole('searchbox')).toBeTruthy();
    fireEvent.click(within(screen.getByRole('complementary')).getByRole('link', { name: /^Entities/ }));
    expect(await screen.findByRole('heading', { level: 1, name: 'Entities' })).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows a 404 for a version that is not a version', async () => {
    stub();
    renderAt('/production/projections/Parks/one/change-sets/2');
    expect((await screen.findByRole('alert')).textContent).toBe('Error 404 No screen for /production/projections/Parks/one/change-sets/2');
  });
});

describe('Unknown screen', () => {
  it('shows a 404 for a server that is not in the list', async () => {
    stub();
    renderAt('/nowhere/projections');
    expect((await screen.findByRole('alert')).textContent).toBe('Error 404 No screen for /nowhere/projections');
  });

  it('shows a 404 for a page that a server does not have', async () => {
    stub();
    renderAt('/production/nowhere');
    expect((await screen.findByRole('alert')).textContent).toBe('Error 404 No screen for /production/nowhere');
  });
});
