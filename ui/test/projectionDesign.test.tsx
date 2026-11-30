import { fireEvent, screen, waitFor, within } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { EntityDeclaration, ProjectionDeclaration } from '../src/types';
import { type Routes, entity, enumeration, field, mountUnder, projection, serverRoutes, stubApi, stubClipboard, stubExecCommand } from './fixtures';
import { applied, by, carried, declaration, declarationRoutes, filter, lookup, nest } from './projectionFixtures';
import { renderAt } from './render';

const ENTITIES = [
  entity({ name: 'Park', fields: [field('code', 'TEXT', { key: true }), field('name'), field('region', 'park_region'), field('opened', 'DATE', { nullable: true, since: 10 })], checks: [{ name: 'park_code_upper', expression: 'code = upper(code)' }] }),
  entity({ name: 'Park Amenity', fields: [field('park_code', 'TEXT', { key: true }), field('amenity_code', 'TEXT', { key: true })] }),
  entity({ name: 'Amenity', fields: [field('code', 'TEXT', { key: true }), field('name'), field('category', 'amenity_category'), field('charge', 'charge', { nullable: true })] }),
  entity({ name: 'Beach Route', fields: [field('park_code', 'TEXT', { key: true }), field('beach_code', 'TEXT', { key: true }), field('name', 'TEXT', { key: true }), field('distance_metres', 'INTEGER'), field('accessibility', 'route_accessibility'), field('surveyed', 'DATE', { nullable: true, since: 9 })] }),
  entity({ name: 'Park Model', fields: [field('park_code', 'TEXT', { key: true }), field('model_code', 'TEXT', { key: true })] }),
  entity({ name: 'Model', version: 2, fields: [field('code', 'TEXT', { key: true }), field('name')] }),
  entity({
    name: 'Park Offer',
    fields: [field('park_code', 'TEXT', { key: true }), field('model_code', 'TEXT', { key: true }), field('year', 'INTEGER', { key: true }), field('offer_type', 'offer_type'), field('offer_price', 'NUMERIC(10,2)', { nullable: true })],
    checks: [
      { name: 'offer_price_positive', expression: 'offer_price > 0' },
      { name: 'offer_year_recent', expression: 'year > 2000' },
    ],
  }),
];

const ENUMS = [enumeration('amenity_category', ['Pool', 'Entertainment'], 'Amenity Category'), enumeration('park_region', ['Scotland', 'Wales'], 'Park Region')];

const DETAILED = declaration({
  name: 'Parks (Detailed)',
  version: 3,
  dependencies: ENTITIES.map(({ name, version }) => ({ name, version })),
  order: [by('name')],
  parameters: [filter('code', 'equals'), filter('name', 'prefix'), filter('region', 'in'), filter('beach_surface', 'contains', 'beach_routes.beach.surfaces'), filter('amenity', 'in', 'amenities.amenity_code', { property: null, since: 12 })],
  paging: { pageSize: 10, pageMax: 50 },
  nests: [
    nest('amenities', 'Park Amenity', { park_code: 'code' }, { fields: [], order: [by('amenity_code')], nests: [lookup('amenity', 'Amenity', { code: 'amenity_code' })] }),
    nest('beach_routes', 'Beach Route', { park_code: 'code' }, { fields: [carried('name'), carried('distance_metres', { as: 'metres' }), carried('accessibility'), carried('surveyed', { since: 12 })], order: [by('beach_code'), by('name', { direction: 'DESC', nulls: 'LAST' })] }),
    nest(
      'models',
      'Park Model',
      { park_code: 'code' },
      {
        fields: [],
        order: [by('model_code')],
        nests: [nest('offers', 'Park Offer', { park_code: 'park_code', model_code: 'model_code' }, { order: [by('year')], since: 11 }), lookup('model', 'Model', { code: 'model_code' }, { entity: { name: 'Model', version: 2 }, fields: [carried('code'), carried('name')] })],
      },
    ),
  ],
});

const PRICE_LIST = declaration({
  name: 'Price List',
  root: null,
  dependencies: [
    { name: 'Model', version: 2 },
    { name: 'Price', version: 1 },
    { name: 'VAT Rate', version: 1 },
  ],
  paging: { pageSize: 50, pageMax: 500 },
});

const CHANGE_SETS = [applied({ id: 1, effective: '2020-01-01T00:00:00.000Z' }), applied({ id: 2, effective: '2021-01-01T00:00:00.000Z' }), applied({ id: 3, effective: '2022-01-01T00:00:00.000Z' })];

const LIVE_PATH = '/projections/Parks%20(Detailed)/v3?fby_change_set_id=2';
const LIVE_URL = `https://filby.example.com/reference${LIVE_PATH}`;

const ADDRESSED = { body: { servers: [{ id: 'production', name: 'Production', apiUrl: 'https://filby.example.com/reference', adminUrl: 'https://filby.example.com/manage' }] } };

// The entities are served by declaration only, so that search, which loads every entity the server lists, asks for none of them.
function production(shown: ProjectionDeclaration = DETAILED, changeSets = CHANGE_SETS, base = ''): Routes {
  const model = { projections: [projection({ name: shown.name, version: shown.version, root: shown.root })], enums: ENUMS, changeLogs: { [`${shown.name} v${shown.version}`]: changeSets } };
  const entities = Object.fromEntries(ENTITIES.map((body) => [`${base}${entityPath(body)}`, { body }]));
  return { ...serverRoutes('production', model, base), ...declarationRoutes('production', [shown], base), ...entities };
}

function declaring(...declared: EntityDeclaration[]): Routes {
  return { ...production(), ...Object.fromEntries(declared.map((body) => [entityPath(body), { body }])) };
}

function entityPath({ name, version }: { name: string; version: number }) {
  return `/servers/production/admin/entities/${encodeURIComponent(name)}/v${version}`;
}

function main() {
  return within(screen.getByRole('main'));
}

function headings() {
  return main()
    .getAllByRole('heading', { level: 2 })
    .map((heading) => heading.textContent);
}

async function request() {
  const heading = await main().findByRole('heading', { name: 'Request' });
  return heading.nextElementSibling as HTMLElement;
}

function links(parent: HTMLElement) {
  return within(parent)
    .queryAllByRole('link')
    .map((link) => [link.textContent, link.getAttribute('href')]);
}

function texts(parent: Element | null | undefined, selector: string) {
  return Array.from(parent?.querySelectorAll(selector) ?? []).map((element) => element.textContent);
}

function describeBox(box: Element) {
  const fields = Array.from(box.querySelectorAll('.fields li')).map((item) => Array.from(item.children).map((part) => part.textContent));
  return {
    title: Array.from(box.querySelector('.title')?.children ?? []).map((part) => part.textContent),
    sub: texts(box, '.sub'),
    fields: fields.length > 0 ? fields : box.querySelector('.none')?.textContent,
    foot: texts(box, '.foot .line'),
    checks: box.querySelector('.checks')?.textContent,
  };
}

async function boxes(): Promise<Record<string, ReturnType<typeof describeBox>>> {
  await main().findByRole('heading', { name: 'Structure' });
  return Object.fromEntries(
    main()
      .getAllByRole('article')
      .map((box) => [box.getAttribute('aria-label') ?? '', describeBox(box)]),
  );
}

type Tree = { [label: string]: Tree };

function tree(list: Element | null | undefined): Tree {
  return Object.fromEntries(
    Array.from(list?.children ?? []).map((node) => {
      const parts = Array.from(node.children);
      return [parts.find((part) => part.tagName === 'ARTICLE')?.getAttribute('aria-label') ?? '', tree(parts.find((part) => part.tagName === 'UL'))];
    }),
  );
}

describe('Projection design', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2021-06-15T12:00:00.000Z'), toFake: ['Date'] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows the request, the filters and the structure, in that order', async () => {
    const requests = stubApi(production());
    renderAt('/production/projections/Parks%20(Detailed)/v3/design');
    await boxes();
    expect(headings()).toEqual(['Request', 'Filters', 'Structure']);
    expect(requests.map(({ pathname }) => pathname)).toContain('/servers/production/admin/projections/Parks%20(Detailed)/v3');
    expect(requests.map(({ pathname }) => pathname).filter((pathname) => pathname.includes('/admin/entities/'))).toEqual(ENTITIES.map(entityPath));
  });

  describe('Request', () => {
    it("shows the request for the documents at the live change set, at the server's own address", async () => {
      const requests = stubApi({ ...production(), '/config.json': ADDRESSED });
      renderAt('/production/projections/Parks%20(Detailed)/v3/design');
      const found = await request();
      expect(texts(found, '.verb, .url')).toEqual(['GET', LIVE_URL]);
      await boxes();
      expect(requests.map(String).filter((url) => !url.startsWith('http://localhost/servers/production/'))).toEqual(['http://localhost/config.json']);
    });

    it('shows the path alone for a server that has no address', async () => {
      stubApi(production());
      renderAt('/production/projections/Parks%20(Detailed)/v3/design');
      const found = await request();
      expect(texts(found, '.verb, .url')).toEqual(['GET', LIVE_PATH]);
    });

    it("shows neither the path the UI is mounted under nor the address of the UI's handler", async () => {
      mountUnder('/filby/');
      const requests = stubApi({ '/filby/config.json': { body: { servers: [{ id: 'production', name: 'Production' }] } }, ...production(DETAILED, CHANGE_SETS, '/filby') });
      renderAt('/filby/production/projections/Parks%20(Detailed)/v3/design');
      const found = await request();
      expect(found.querySelector('.url')?.textContent).toBe(LIVE_PATH);
      expect(main().getByRole('link', { name: 'Park v1' }).getAttribute('href')).toBe('/filby/production/entities/Park/v1/design');
      expect(requests.map(({ pathname }) => pathname).filter((pathname) => !pathname.startsWith('/filby/'))).toEqual([]);
    });

    it('shows the request without a change set while none is live', async () => {
      stubApi({ ...production(DETAILED, [applied({ id: 1, effective: '2022-01-01T00:00:00.000Z' })]), '/config.json': ADDRESSED });
      renderAt('/production/projections/Parks%20(Detailed)/v3/design');
      expect((await request()).querySelector('.url')?.textContent).toBe('https://filby.example.com/reference/projections/Parks%20(Detailed)/v3');
    });

    it('copies the request that is shown', async () => {
      const writeText = stubClipboard();
      stubApi({ ...production(), '/config.json': ADDRESSED });
      renderAt('/production/projections/Parks%20(Detailed)/v3/design');
      fireEvent.click(within(await request()).getByRole('button', { name: 'Copy' }));
      expect(await screen.findByRole('button', { name: 'Copied' })).toBeTruthy();
      expect(writeText).toHaveBeenCalledWith(LIVE_URL);
    });

    it('copies the path alone for a server that has no address', async () => {
      const writeText = stubClipboard();
      stubApi(production());
      renderAt('/production/projections/Parks%20(Detailed)/v3/design');
      fireEvent.click(within(await request()).getByRole('button', { name: 'Copy' }));
      expect(await screen.findByRole('button', { name: 'Copied' })).toBeTruthy();
      expect(writeText).toHaveBeenCalledWith(LIVE_PATH);
    });

    it('copies through a hidden text box when there is no clipboard, as outside a secure context', async () => {
      Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
      const calls = stubExecCommand();
      stubApi(production());
      renderAt('/production/projections/Parks%20(Detailed)/v3/design');
      const button = within(await request()).getByRole('button', { name: 'Copy' });
      button.focus();
      fireEvent.click(button);
      expect(await screen.findByRole('button', { name: 'Copied' })).toBeTruthy();
      expect(calls).toEqual([{ command: 'copy', text: LIVE_PATH }]);
      expect(document.querySelector('textarea')).toBeNull();
      expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Copied' }));
    });

    it('copies through a hidden text box when the clipboard refuses the copy', async () => {
      stubClipboard(() => Promise.reject(new Error('NotAllowedError')));
      const calls = stubExecCommand();
      stubApi(production());
      renderAt('/production/projections/Parks%20(Detailed)/v3/design');
      fireEvent.click(within(await request()).getByRole('button', { name: 'Copy' }));
      expect(await screen.findByRole('button', { name: 'Copied' })).toBeTruthy();
      expect(calls).toEqual([{ command: 'copy', text: LIVE_PATH }]);
    });

    it('says the copy failed when neither the clipboard nor the text box copies', async () => {
      stubClipboard(() => Promise.reject(new Error('NotAllowedError')));
      stubExecCommand(false);
      stubApi(production());
      renderAt('/production/projections/Parks%20(Detailed)/v3/design');
      fireEvent.click(within(await request()).getByRole('button', { name: 'Copy' }));
      expect(await screen.findByRole('button', { name: 'Copy failed' })).toBeTruthy();
      expect(document.querySelector('textarea')).toBeNull();
    });

    it('says the copy failed when there is no clipboard and no copy command', async () => {
      Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true });
      stubApi(production());
      renderAt('/production/projections/Parks%20(Detailed)/v3/design');
      fireEvent.click(within(await request()).getByRole('button', { name: 'Copy' }));
      expect(await screen.findByRole('button', { name: 'Copy failed' })).toBeTruthy();
    });

    it('has no link to the OpenAPI document', async () => {
      stubApi(production());
      renderAt('/production/projections/Parks%20(Detailed)/v3/design');
      expect(within(await request()).queryByRole('link')).toBeNull();
    });
  });

  describe('Filters', () => {
    it('lists the declared parameters with their match and the field each filters', async () => {
      stubApi(production());
      renderAt('/production/projections/Parks%20(Detailed)/v3/design');
      const table = await main().findByRole('table');
      expect(
        within(table)
          .getAllByRole('columnheader')
          .map((th) => th.textContent),
      ).toEqual(['Filter', 'Match', 'Field']);
      expect(Array.from(table.querySelectorAll('tbody tr')).map((row) => texts(row, 'td'))).toEqual([
        ['code', 'equals', 'code'],
        ['name', 'prefix', 'name'],
        ['region', 'in', 'region'],
        ['beach_surface', 'contains', 'beach_routes.beach.surfaces'],
        ['amenity', 'in', 'amenities.amenity_code'],
      ]);
      expect(table.textContent).not.toMatch(/fby_/);
    });

    it('is left out of a projection that declares no parameters', async () => {
      stubApi(production({ ...DETAILED, parameters: [] }));
      renderAt('/production/projections/Parks%20(Detailed)/v3/design');
      await boxes();
      expect(headings()).toEqual(['Request', 'Structure']);
      expect(main().queryByRole('table')).toBeNull();
    });
  });

  describe('Structure', () => {
    it('draws the root with its entity, every field of the entity, the order, the page size and the number of checks', async () => {
      stubApi(production());
      renderAt('/production/projections/Parks%20(Detailed)/v3/design');
      expect((await boxes())['Park v1']).toEqual({
        title: ['Park v1', 'root'],
        sub: [],
        fields: [
          ['code', 'KEY', 'TEXT'],
          ['name', 'TEXT'],
          ['region', 'park_region'],
          ['opened', 'nullable', 'since #10', 'DATE'],
        ],
        foot: ['Ordered by: name (asc, nulls last)', 'Default page size: 10', 'Max page size: 50'],
        checks: '1 check',
      });
      expect(main().getByRole('article', { name: 'Park v1' }).className).toBe('box root');
    });

    it('tells a nest from a lookup, naming the property, the entity it reads and its join, one pair to a line', async () => {
      stubApi(production());
      renderAt('/production/projections/Parks%20(Detailed)/v3/design');
      const found = await boxes();
      expect(found.amenities).toMatchObject({ title: ['amenities', 'nest'], sub: ['Park Amenity v1', 'on park_code = code'] });
      expect(found.amenity).toMatchObject({ title: ['amenity', 'lookup'], sub: ['Amenity v1', 'on code = amenity_code'] });
      expect(found.model).toMatchObject({ title: ['model', 'lookup'], sub: ['Model v2', 'on code = model_code'] });
      expect(found.offers).toMatchObject({ title: ['offers', 'since #11', 'nest'], sub: ['Park Offer v1', 'on park_code = park_code', 'and model_code = model_code'] });
      expect(main().getByText('nest', { selector: '[aria-label=amenities] .chip' }).className).toBe('chip nest');
      expect(main().getByText('lookup', { selector: '[aria-label=amenity] .chip' }).className).toBe('chip lookup');
    });

    it('leaves the fields a nest or lookup joins on out of a level that carries every field', async () => {
      stubApi(production());
      renderAt('/production/projections/Parks%20(Detailed)/v3/design');
      const found = await boxes();
      expect(found.amenity?.fields).toEqual([
        ['name', 'TEXT'],
        ['category', 'amenity_category'],
        ['charge', 'nullable', 'charge'],
      ]);
      expect(found.offers?.fields).toEqual([
        ['year', 'KEY', 'INTEGER'],
        ['offer_type', 'offer_type'],
        ['offer_price', 'nullable', 'NUMERIC(10,2)'],
      ]);
    });

    it('shows the listed fields of a level, with the field one was renamed from and the change set one was added at', async () => {
      stubApi(production());
      renderAt('/production/projections/Parks%20(Detailed)/v3/design');
      const found = await boxes();
      expect(found.beach_routes?.fields).toEqual([
        ['name', 'KEY', 'TEXT'],
        ['metres', '← distance_metres', 'INTEGER'],
        ['accessibility', 'route_accessibility'],
        ['surveyed', 'nullable', 'since #12', 'DATE'],
      ]);
      expect(found.model?.fields).toEqual([
        ['code', 'KEY', 'TEXT'],
        ['name', 'TEXT'],
      ]);
    });

    it('says beside its type whether a field that has the choice is served as a string or a number, and nothing beside any other type', async () => {
      const offer = entity({
        name: 'Park Offer',
        fields: [
          field('park_code', 'TEXT', { key: true, json: null }),
          field('model_code', 'TEXT', { key: true, json: null }),
          field('year', 'INTEGER', { key: true, json: null }),
          field('offer_type', 'offer_type', { json: null }),
          field('offer_price', 'NUMERIC(10,2)', { nullable: true, json: 'string' }),
          field('discount_percent', 'NUMERIC(5,2)', { nullable: true, json: 'number' }),
        ],
      });
      const route = entity({
        name: 'Beach Route',
        fields: [
          field('park_code', 'TEXT', { key: true, json: null }),
          field('beach_code', 'TEXT', { key: true, json: null }),
          field('name', 'TEXT', { key: true, json: null }),
          field('distance_metres', 'BIGINT', { json: 'number' }),
          field('accessibility', 'route_accessibility', { json: null }),
          field('surveyed', 'DATE', { nullable: true, since: 9, json: null }),
        ],
      });
      stubApi(declaring(offer, route));
      renderAt('/production/projections/Parks%20(Detailed)/v3/design');
      const found = await boxes();
      expect(found.offers?.fields).toEqual([
        ['year', 'KEY', 'INTEGER'],
        ['offer_type', 'offer_type'],
        ['offer_price', 'nullable', 'NUMERIC(10,2)', 'string'],
        ['discount_percent', 'nullable', 'NUMERIC(5,2)', 'number'],
      ]);
      expect(found.beach_routes?.fields).toEqual([
        ['name', 'KEY', 'TEXT'],
        ['metres', '← distance_metres', 'BIGINT', 'number'],
        ['accessibility', 'route_accessibility'],
        ['surveyed', 'nullable', 'since #12', 'DATE'],
      ]);
    });

    it('shows the fields as before when the server does not say how they are served', async () => {
      stubApi(production());
      renderAt('/production/projections/Parks%20(Detailed)/v3/design');
      const found = await boxes();
      expect(found.offers?.fields).toEqual([
        ['year', 'KEY', 'INTEGER'],
        ['offer_type', 'offer_type'],
        ['offer_price', 'nullable', 'NUMERIC(10,2)'],
      ]);
      expect(main().queryByText(/^(string|number)$/)).toBeNull();
    });

    it('says when a level carries no fields of its own', async () => {
      stubApi(production());
      renderAt('/production/projections/Parks%20(Detailed)/v3/design');
      const found = await boxes();
      expect(found.amenities?.fields).toBe('no fields of its own');
      expect(found.models?.fields).toBe('no fields of its own');
      expect(main().getAllByText('no fields of its own')).toHaveLength(2);
    });

    it('shows the order of each level and the checks of each entity at its foot, and neither where there is none', async () => {
      stubApi(production());
      renderAt('/production/projections/Parks%20(Detailed)/v3/design');
      const found = await boxes();
      expect(Object.fromEntries(Object.entries(found).map(([label, { foot, checks }]) => [label, [foot, checks]]))).toEqual({
        'Park v1': [['Ordered by: name (asc, nulls last)', 'Default page size: 10', 'Max page size: 50'], '1 check'],
        amenities: [['Ordered by: amenity_code (asc, nulls last)'], undefined],
        amenity: [[], undefined],
        beach_routes: [['Ordered by: beach_code (asc, nulls last), name (desc, nulls last)'], undefined],
        models: [['Ordered by: model_code (asc, nulls last)'], undefined],
        offers: [['Ordered by: year (asc, nulls last)'], '2 checks'],
        model: [[], undefined],
      });
      expect(main().getByRole('article', { name: 'amenity' }).querySelector('.foot')).toBeNull();
    });

    it('draws each nest and lookup beneath its parent, in the declared order', async () => {
      stubApi(production());
      renderAt('/production/projections/Parks%20(Detailed)/v3/design');
      await boxes();
      const root = main().getByRole('article', { name: 'Park v1' }).closest('ul');
      expect(tree(root)).toEqual({ 'Park v1': { amenities: { amenity: {} }, beach_routes: {}, models: { offers: {}, model: {} } } });
      expect(Object.keys(tree(root)['Park v1']?.models ?? {})).toEqual(['offers', 'model']);
    });

    it('has no legend, no count of entities and no label for a level that carries every field', async () => {
      stubApi(production());
      renderAt('/production/projections/Parks%20(Detailed)/v3/design');
      await boxes();
      expect(screen.getByRole('main').textContent).not.toMatch(/every field|\d+ entities/i);
    });

    it('links the entity of each level, but not the number of its checks, to the design of the entity at the version the level reads', async () => {
      stubApi(production());
      renderAt('/production/projections/Parks%20(Detailed)/v3/design');
      await boxes();
      expect(Object.fromEntries(main().getAllByRole('article').map((box) => [box.getAttribute('aria-label'), links(box).filter(([, href]) => href?.includes('/entities/'))]))).toEqual({
        'Park v1': [['Park v1', '/production/entities/Park/v1/design']],
        amenities: [['Park Amenity v1', '/production/entities/Park%20Amenity/v1/design']],
        amenity: [['Amenity v1', '/production/entities/Amenity/v1/design']],
        beach_routes: [['Beach Route v1', '/production/entities/Beach%20Route/v1/design']],
        models: [['Park Model v1', '/production/entities/Park%20Model/v1/design']],
        offers: [['Park Offer v1', '/production/entities/Park%20Offer/v1/design']],
        model: [['Model v2', '/production/entities/Model/v2/design']],
      });
    });

    it('opens the design of an entity from its name', async () => {
      stubApi(production());
      renderAt('/production/projections/Parks%20(Detailed)/v3/design');
      await boxes();
      fireEvent.click(main().getByRole('link', { name: 'Model v2' }));
      await waitFor(() => expect(location.pathname).toBe('/production/entities/Model/v2/design'));
      expect(await screen.findByRole('heading', { level: 1, name: 'Model' })).toBeTruthy();
    });

    it('links the type of an enum to the page of the enum, and shows every other type as text', async () => {
      stubApi(production());
      renderAt('/production/projections/Parks%20(Detailed)/v3/design');
      await boxes();
      await main().findByRole('link', { name: 'park_region' });
      expect(Object.fromEntries(main().getAllByRole('article').map((box) => [box.getAttribute('aria-label'), links(box).filter(([, href]) => !href?.includes('/entities/'))]))).toEqual({
        'Park v1': [['park_region', '/production/enums/park_region']],
        amenities: [],
        amenity: [['amenity_category', '/production/enums/amenity_category']],
        beach_routes: [],
        models: [],
        offers: [],
        model: [],
      });
      expect(main().getByText('route_accessibility', { selector: '.type' }).closest('a')).toBeNull();
      expect(main().getByText('offer_type', { selector: '.type' }).closest('a')).toBeNull();
    });

    it('opens the page of an enum from the type of a field', async () => {
      stubApi(production());
      renderAt('/production/projections/Parks%20(Detailed)/v3/design');
      await boxes();
      fireEvent.click(await main().findByRole('link', { name: 'amenity_category' }));
      await waitFor(() => expect(location.pathname).toBe('/production/enums/amenity_category'));
      expect(await screen.findByRole('heading', { level: 1, name: 'Amenity Category' })).toBeTruthy();
    });
  });

  describe('a custom SQL projection', () => {
    it('shows its request and the entities it depends on, and no filters or tree', async () => {
      const requests = stubApi(production(PRICE_LIST));
      renderAt('/production/projections/Price%20List/v1/design');
      const found = await request();
      expect(found.querySelector('.url')?.textContent).toBe('/projections/Price%20List/v1?fby_change_set_id=2');
      expect(headings()).toEqual(['Request', 'Dependencies']);
      expect(
        within(main().getByRole('list'))
          .getAllByRole('listitem')
          .map((item) => item.textContent),
      ).toEqual(['Model v2', 'Price v1', 'VAT Rate v1']);
      expect(links(main().getByRole('list'))).toEqual([
        ['Model v2', '/production/entities/Model/v2/design'],
        ['Price v1', '/production/entities/Price/v1/design'],
        ['VAT Rate v1', '/production/entities/VAT%20Rate/v1/design'],
      ]);
      expect(main().queryAllByRole('article')).toEqual([]);
      expect(main().queryByRole('table')).toBeNull();
      expect(requests.filter(({ pathname }) => pathname.includes('/admin/entities/'))).toEqual([]);
    });
  });

  it('shows the API error of the declaration', async () => {
    stubApi({ ...production(), '/servers/production/admin/projections/Parks%20(Detailed)/v3': { status: 500, body: { error: 'Database unavailable' } } });
    renderAt('/production/projections/Parks%20(Detailed)/v3/design');
    expect((await screen.findByRole('alert')).textContent).toBe('Error 500 Database unavailable');
  });

  it('shows the API error of an entity', async () => {
    stubApi({ ...production(), '/servers/production/admin/entities/Amenity/v1': { status: 500, body: { error: 'Database unavailable' } } });
    renderAt('/production/projections/Parks%20(Detailed)/v3/design');
    expect((await screen.findByRole('alert')).textContent).toBe('Error 500 Database unavailable');
  });
});
