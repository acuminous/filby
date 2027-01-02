import { fireEvent, screen, waitFor, within } from '@testing-library/preact';
import { afterEach, describe, expect, it, vi } from 'vitest';

import type { ProjectionDeclaration } from '../src/types';
import { type Routes, type Stub, entity, field, projection, serverRoutes, stubApi } from './fixtures';
import { applied, carried, declaration, declarationRoutes, filter, lookup, nest } from './projectionFixtures';
import { renderAt } from './render';

const API = '/servers/production/api/projections/Parks/v1';
const OPENAPI = '/servers/production/api/openapi.json';
const AT = '/production/projections/Parks/v1/change-sets';

const PARK = entity({ fields: [field('code', 'TEXT', { key: true }), field('name'), field('region')] });
const SEASON = entity({ name: 'Season', fields: [field('park_code', 'TEXT', { key: true }), field('year', 'INTEGER', { key: true }), field('opens', 'DATE')] });
const BEACH = entity({ name: 'Beach', fields: [field('code', 'TEXT', { key: true }), field('name'), field('surface')] });
const PIN = entity({ name: 'Pin', fields: [field('park_code', 'TEXT', { key: true }), field('marker')] });
const LINK = entity({ name: 'Park Model', fields: [field('park_code', 'TEXT', { key: true }), field('model_code', 'TEXT', { key: true })] });
const MODEL = entity({ name: 'Model', fields: [field('code', 'TEXT', { key: true }), field('name')] });
const ENTITIES = [PARK, SEASON, BEACH, PIN, LINK, MODEL];

// Each park nests its seasons and looks up its beach, which serves none of its key.
const PARKS = declaration({
  dependencies: ENTITIES.map(({ name, version }) => ({ name, version })),
  parameters: [filter('code', 'equals')],
  paging: { pageSize: 2, pageMax: 3 },
  nests: [nest('seasons', 'Season', { park_code: 'code' }), lookup('beach', 'Beach', { code: 'code' }, { fields: [carried('name'), carried('surface')] })],
});

const BARE = declaration({ ...PARKS, parameters: [] });

const CUSTOM = declaration({ root: null, dependencies: [{ name: 'Park', version: 1 }] });

const PROPERTIES = ['code', 'name', 'region', 'seasons', 'seasons.year', 'seasons.opens', 'beach', 'beach.name', 'beach.surface'];
const INCLUDE = [...PROPERTIES, 'fby_shallow', 'seasons.fby_shallow', 'beach.fby_shallow'];
const EXCLUDE = ['name', 'region', 'seasons', 'seasons.opens', 'beach', 'beach.name', 'beach.surface'];

// Each park looks up its pin, which serves one field and none of its key, and nests its models, which serve no fields and look up a model by its code, so the model serves its name alone.
const PINNED = declaration({
  dependencies: ENTITIES.map(({ name, version }) => ({ name, version })),
  nests: [lookup('pin', 'Pin', { park_code: 'code' }, { fields: [carried('marker')] }), nest('models', 'Park Model', { park_code: 'code' }, { fields: [], nests: [lookup('model', 'Model', { code: 'model_code' })] })],
});

const PINNED_INCLUDE = ['code', 'name', 'region', 'pin', 'pin.marker', 'models', 'models.model', 'models.model.name', 'fby_shallow', 'pin.fby_shallow', 'models.fby_shallow', 'models.model.fby_shallow'];
const PINNED_EXCLUDE = ['name', 'region', 'pin', 'pin.marker', 'models', 'models.model', 'models.model.name'];

const DC = { code: 'DC', name: 'Devon Cliffs', region: 'South West', seasons: [{ year: 2026, opens: '2026-03-01' }], beach: { name: 'Sandy Bay' } };
const PV = { code: 'PV', name: 'Primrose Valley', region: 'Yorkshire', seasons: [], beach: null };

function published(include: string[] | null = INCLUDE, exclude: string[] | null = EXCLUDE): Stub {
  const list = (name: string, names: string[] | null) => (names ? [{ name, in: 'query', schema: { type: 'array', items: { type: 'string', enum: names } } }] : []);
  return { body: { openapi: '3.1.0', paths: { '/projections': { get: {} }, '/projections/Parks/v1': { get: { parameters: [{ name: 'fby_page', in: 'query', schema: { type: 'integer' } }, ...list('fby_exclude', exclude), ...list('fby_include', include)] } } } } };
}

function stub(overrides: Routes = {}, declarations: ProjectionDeclaration[] = [PARKS]) {
  return stubApi({
    ...serverRoutes('production', { projections: [projection()], entities: ENTITIES, changeLogs: { 'Parks v1': [applied({ id: 2 })] } }),
    ...declarationRoutes('production', declarations),
    [API]: { body: [DC, PV], headers: { 'X-Total-Count': '5' } },
    [OPENAPI]: published(),
    ...overrides,
  });
}

function sent(requests: URL[]) {
  return requests.filter(({ pathname }) => pathname === API).map(String);
}

function request(query: string) {
  return `http://localhost${API}?${query}`;
}

function shown() {
  return Array.from(document.querySelectorAll('.request .verb, .request .url')).map((part) => part.textContent);
}

async function properties() {
  return within(await screen.findByRole('group', { name: 'Properties' }));
}

type Bound = Awaited<ReturnType<typeof properties>>;

function adds(bar: Bound) {
  return bar.queryAllByRole('button', { name: /^(Include|Exclude)$/ }).map((button) => button.textContent);
}

async function pills() {
  return Array.from((await screen.findByRole('group', { name: 'Properties' })).querySelectorAll('.pill .edit')).map((pill) => pill.textContent);
}

async function edit(kind: 'Include' | 'Exclude') {
  const bar = await properties();
  fireEvent.click(bar.getByRole('button', { name: kind }));
  return within(bar.getByRole('form'));
}

function names(editor: Bound) {
  return editor.getAllByRole('checkbox').map((box) => box.closest('label')?.textContent);
}

function tick(editor: Bound, ...ticked: string[]) {
  for (const name of ticked) fireEvent.click(editor.getByRole('checkbox', { name }));
}

function apply(editor: Bound) {
  fireEvent.click(editor.getByRole('button', { name: 'Apply' }));
}

function headings() {
  return Array.from(document.querySelectorAll('table.documents > thead th')).map((th) => th.textContent);
}

async function views() {
  return (await within(await screen.findByRole('navigation', { name: 'View' })).findAllByRole('link')).map((link) => link.textContent);
}

describe('Documents with fields, nests and lookups chosen', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('what is offered', () => {
    it('offers to include and to exclude, beside the filters', async () => {
      stub();
      renderAt(`${AT}/2`);
      expect(adds(await properties())).toEqual(['Include', 'Exclude']);
      expect(screen.getByRole('button', { name: 'Filter' })).toBeTruthy();
      expect(await pills()).toEqual([]);
    });

    it('offers to include the names Filby publishes, with each fby_shallow at the head of its level, labelled (shallow) after the name of the projection or the relation', async () => {
      stub();
      renderAt(`${AT}/2`);
      const editor = await edit('Include');
      expect(names(editor)).toEqual(['Parks (shallow)', 'code', 'name', 'region', 'seasons', 'seasons (shallow)', 'seasons.year', 'seasons.opens', 'beach', 'beach (shallow)', 'beach.name', 'beach.surface']);
      expect(editor.queryAllByRole('checkbox', { checked: true })).toEqual([]);
    });

    it('offers to exclude the names Filby publishes, which leave out the key fields', async () => {
      stub();
      renderAt(`${AT}/2`);
      expect(names(await edit('Exclude'))).toEqual(EXCLUDE);
    });

    it('leaves out a name that Filby refuses by itself, because it leaves a relation with nothing in it', async () => {
      stub({ [OPENAPI]: published(PINNED_INCLUDE, PINNED_EXCLUDE) }, [PINNED]);
      renderAt(`${AT}/2`);
      const bar = await properties();
      fireEvent.click(bar.getByRole('button', { name: 'Exclude' }));
      expect(names(within(bar.getByRole('form')))).toEqual(['name', 'region', 'pin', 'models']);
      fireEvent.click(bar.getByRole('button', { name: 'Include' }));
      expect(names(within(bar.getByRole('form')))).toEqual(['Parks (shallow)', 'code', 'name', 'region', 'pin', 'pin (shallow)', 'pin.marker', 'models', 'models.model', 'models.model (shallow)', 'models.model.name']);
    });

    it('offers the same names where Filby publishes only those it accepts by themselves', async () => {
      stub({ [OPENAPI]: published(PINNED_INCLUDE, ['name', 'region', 'pin', 'models']) }, [PINNED]);
      renderAt(`${AT}/2`);
      const bar = await properties();
      fireEvent.click(bar.getByRole('button', { name: 'Exclude' }));
      expect(names(within(bar.getByRole('form')))).toEqual(['name', 'region', 'pin', 'models']);
      fireEvent.click(bar.getByRole('button', { name: 'Include' }));
      expect(names(within(bar.getByRole('form')))).toEqual(['Parks (shallow)', 'code', 'name', 'region', 'pin', 'pin (shallow)', 'pin.marker', 'models', 'models.model', 'models.model (shallow)', 'models.model.name']);
    });

    it('offers them for a projection that declares no parameters', async () => {
      stub({}, [BARE]);
      renderAt(`${AT}/2`);
      expect(adds(await properties())).toEqual(['Include', 'Exclude']);
      expect(screen.queryByRole('button', { name: 'Filter' })).toBeNull();
    });

    it('offers to include alone where Filby publishes nothing to exclude', async () => {
      stub({ [OPENAPI]: published(INCLUDE, null) });
      renderAt(`${AT}/2`);
      expect(adds(await properties())).toEqual(['Include']);
    });

    it('offers neither for a custom SQL projection', async () => {
      stub({ [OPENAPI]: published(null, null) }, [CUSTOM]);
      renderAt(`${AT}/2`);
      await screen.findByRole('table');
      expect(screen.queryByRole('group', { name: 'Properties' })).toBeNull();
    });

    it.each([
      ['does not serve an OpenAPI document', { status: 404, body: { error: 'Not found' } }],
      ['serves an OpenAPI document without the projection', { body: { openapi: '3.1.0', paths: {} } }],
    ])('offers neither for a server that %s, and still shows the documents', async (_, route) => {
      stub({ [OPENAPI]: route });
      renderAt(`${AT}/2`);
      await screen.findByRole('table');
      expect(screen.queryByRole('group', { name: 'Properties' })).toBeNull();
      expect(screen.getByRole('button', { name: 'Filter' })).toBeTruthy();
    });

    it('closes the list with Escape or a press elsewhere, without leaving the page', async () => {
      stub();
      renderAt(`${AT}/2`);
      const editor = await edit('Exclude');
      fireEvent.keyDown(editor.getByRole('checkbox', { name: 'name' }), { key: 'Escape' });
      const bar = await properties();
      expect(bar.queryByRole('form')).toBeNull();
      expect(location.pathname).toBe(`${AT}/2`);
      fireEvent.click(bar.getByRole('button', { name: 'Include' }));
      expect(bar.getByRole('form', { name: 'include' })).toBeTruthy();
      fireEvent.click(bar.getByRole('button', { name: 'Exclude' }));
      expect(bar.getByRole('form', { name: 'exclude' })).toBeTruthy();
      fireEvent.pointerDown(document.body);
      expect(bar.queryByRole('form')).toBeNull();
    });
  });

  describe('choosing', () => {
    it('excludes the names that are ticked, as one pill in place of both offers, on the same page with the rows closed', async () => {
      const requests = stub();
      renderAt(`${AT}/2?code=DC&fby_page=2&fby_open=0`);
      const editor = await edit('Exclude');
      tick(editor, 'seasons', 'name');
      apply(editor);
      await waitFor(() => expect(location.search).toBe('?code=DC&fby_exclude=name&fby_exclude=seasons&fby_page=2'));
      expect(await pills()).toEqual(['exclude name, seasons']);
      const bar = await properties();
      expect(adds(bar)).toEqual([]);
      expect(bar.queryByRole('form')).toBeNull();
      await waitFor(() => expect(sent(requests)).toContain(request('code=DC&fby_change_set_id=2&fby_exclude=name&fby_exclude=seasons&fby_page=2')));
    });

    it('includes the names that are ticked, labels the pill as the list does, and shows the request as it was sent', async () => {
      const requests = stub();
      renderAt(`${AT}/2?fby_view=json`);
      const editor = await edit('Include');
      tick(editor, 'seasons (shallow)', 'name', 'Parks (shallow)');
      apply(editor);
      await waitFor(() => expect(location.search).toBe('?fby_include=fby_shallow&fby_include=name&fby_include=seasons.fby_shallow&fby_view=json'));
      expect(await pills()).toEqual(['include Parks (shallow), name, seasons (shallow)']);
      await waitFor(() => expect(shown()).toEqual(['GET', '/projections/Parks/v1?fby_change_set_id=2&fby_include=fby_shallow&fby_include=name&fby_include=seasons.fby_shallow']));
      expect(sent(requests)).toContain(request('fby_change_set_id=2&fby_include=fby_shallow&fby_include=name&fby_include=seasons.fby_shallow'));
    });

    it('takes a relation whole, so the names beneath one that is ticked cannot be ticked and are not sent', async () => {
      stub();
      renderAt(`${AT}/2`);
      const editor = await edit('Include');
      tick(editor, 'seasons.opens', 'seasons');
      expect(editor.getAllByRole('checkbox', { checked: true }).map((box) => box.closest('label')?.textContent)).toEqual(['seasons']);
      expect(
        editor
          .getAllByRole('checkbox')
          .filter((box) => (box as HTMLInputElement).disabled)
          .map((box) => box.closest('label')?.textContent),
      ).toEqual(['seasons (shallow)', 'seasons.year', 'seasons.opens']);
      apply(editor);
      await waitFor(() => expect(location.search).toBe('?fby_include=seasons'));
    });

    it('does not let the last thing a relation holds be ticked for exclusion', async () => {
      stub();
      renderAt(`${AT}/2`);
      const editor = await edit('Exclude');
      const unticked = () =>
        editor
          .getAllByRole('checkbox')
          .filter((box) => (box as HTMLInputElement).disabled)
          .map((box) => box.closest('label')?.textContent);
      expect(unticked()).toEqual([]);
      tick(editor, 'beach.name');
      expect(unticked()).toEqual(['beach.surface']);
      tick(editor, 'beach');
      expect(unticked()).toEqual(['beach.name', 'beach.surface']);
      expect(editor.getAllByRole('checkbox', { checked: true }).map((box) => box.closest('label')?.textContent)).toEqual(['beach']);
    });

    it('opens the pill with its names ticked, and changes them', async () => {
      const requests = stub();
      renderAt(`${AT}/2?fby_exclude=seasons&fby_exclude=name`);
      expect(await pills()).toEqual(['exclude seasons, name']);
      const bar = await properties();
      fireEvent.click(bar.getByRole('button', { name: 'exclude seasons, name' }));
      const editor = within(bar.getByRole('form', { name: 'exclude' }));
      expect(editor.getAllByRole('checkbox', { checked: true }).map((box) => box.closest('label')?.textContent)).toEqual(['name', 'seasons']);
      tick(editor, 'name', 'beach');
      apply(editor);
      await waitFor(() => expect(location.search).toBe('?fby_exclude=seasons&fby_exclude=beach'));
      expect(await pills()).toEqual(['exclude seasons, beach']);
      await waitFor(() => expect(sent(requests)).toContain(request('fby_change_set_id=2&fby_exclude=beach&fby_exclude=seasons')));
    });

    it('puts everything back with the cross of the pill, and offers both again', async () => {
      const requests = stub();
      renderAt(`${AT}/2?code=DC&fby_exclude=seasons&fby_open=0`);
      const bar = await properties();
      fireEvent.click(bar.getByRole('button', { name: 'Remove exclude' }));
      await waitFor(() => expect(location.search).toBe('?code=DC'));
      expect(await pills()).toEqual([]);
      expect(adds(bar)).toEqual(['Include', 'Exclude']);
      await waitFor(() => expect(sent(requests)).toContain(request('code=DC&fby_change_set_id=2')));
    });

    it('puts everything back when the pill is applied with nothing ticked', async () => {
      stub();
      renderAt(`${AT}/2?fby_include=name`);
      const bar = await properties();
      fireEvent.click(bar.getByRole('button', { name: 'include name' }));
      const editor = within(bar.getByRole('form'));
      tick(editor, 'name');
      apply(editor);
      await waitFor(() => expect(location.search).toBe(''));
      expect(adds(bar)).toEqual(['Include', 'Exclude']);
    });

    it('keeps the choice across change sets, pages and views', async () => {
      stub();
      renderAt(`${AT}/2?fby_exclude=seasons`);
      await screen.findByRole('table');
      fireEvent.click(within(screen.getByRole('navigation', { name: 'View' })).getByRole('link', { name: 'JSON' }));
      await waitFor(() => expect(location.search).toBe('?fby_exclude=seasons&fby_view=json'));
      expect(await pills()).toEqual(['exclude seasons']);
    });
  });

  describe('table', () => {
    it('leaves out the columns of what is excluded', async () => {
      stub({ [API]: { body: [{ code: 'DC', region: 'South West', beach: { name: 'Sandy Bay' } }], headers: { 'X-Total-Count': '1' } } });
      renderAt(`${AT}/2?fby_exclude=seasons&fby_exclude=name`);
      await screen.findByRole('table');
      expect(headings()).toEqual(['code', 'region', 'beach.name', 'beach.surface']);
    });

    it('shows the columns of what is included, and the key fields', async () => {
      stub({ [API]: { body: [{ code: 'DC', seasons: [{ year: 2026, opens: '2026-03-01' }] }], headers: { 'X-Total-Count': '1' } } });
      renderAt(`${AT}/2?fby_include=seasons.fby_shallow&fby_open=0`);
      await screen.findAllByRole('table');
      expect(headings()).toEqual(['', 'code', 'seasons', 'year', 'opens']);
    });
  });

  describe('views', () => {
    it('offers CSV once the choice leaves no nest in the documents', async () => {
      const requests = stub({ [API]: (url): Stub => (url.searchParams.get('fby_format') === 'csv' ? { text: 'code,name\r\nDC,Devon Cliffs\r\n', headers: { 'X-Total-Count': '1' } } : { body: [DC], headers: { 'X-Total-Count': '1' } }) });
      renderAt(`${AT}/2`);
      expect(await views()).toEqual(['Table', 'JSON']);
      const editor = await edit('Include');
      tick(editor, 'name');
      apply(editor);
      await waitFor(async () => expect(await views()).toEqual(['Table', 'JSON', 'CSV']));
      fireEvent.click(within(screen.getByRole('navigation', { name: 'View' })).getByRole('link', { name: 'CSV' }));
      await waitFor(() => expect(shown()).toEqual(['GET', '/projections/Parks/v1?fby_change_set_id=2&fby_format=csv&fby_include=name']));
      expect(sent(requests)).toContain(request('fby_change_set_id=2&fby_format=csv&fby_include=name'));
    });

    it('goes back to the table from CSV when a change brings a nest back', async () => {
      const requests = stub();
      renderAt(`${AT}/2?fby_exclude=seasons&fby_view=csv`);
      const bar = await properties();
      fireEvent.click(bar.getByRole('button', { name: 'Remove exclude' }));
      await waitFor(() => expect(location.search).toBe(''));
      await screen.findByRole('table');
      expect(await views()).toEqual(['Table', 'JSON']);
      expect(sent(requests)).not.toContain(request('fby_change_set_id=2&fby_format=csv'));
    });

    it('stays on CSV when a change leaves the documents without a nest', async () => {
      stub();
      renderAt(`${AT}/2?fby_exclude=seasons&fby_view=csv`);
      const bar = await properties();
      fireEvent.click(bar.getByRole('button', { name: 'exclude seasons' }));
      const editor = within(bar.getByRole('form'));
      tick(editor, 'name');
      apply(editor);
      await waitFor(() => expect(location.search).toBe('?fby_exclude=name&fby_exclude=seasons&fby_view=csv'));
    });
  });

  describe('refusals', () => {
    it("shows Filby's error for a choice it refuses, keeping the pill to change or remove", async () => {
      const requests = stub({ [API]: (url): Stub => (url.searchParams.has('fby_exclude') ? { status: 400, body: { error: "Relation 'beach' would be left with nothing in it, so it must keep at least one of 'beach.name', 'beach.surface'" } } : { body: [DC] }) });
      renderAt(`${AT}/2?fby_exclude=beach.name&fby_exclude=beach.surface`);
      expect((await screen.findByRole('alert')).textContent).toBe("Error 400 Relation 'beach' would be left with nothing in it, so it must keep at least one of 'beach.name', 'beach.surface'");
      expect(await pills()).toEqual(['exclude beach.name, beach.surface']);
      fireEvent.click((await properties()).getByRole('button', { name: 'Remove exclude' }));
      await screen.findByRole('table');
      expect(sent(requests)).toEqual([request('fby_change_set_id=2&fby_exclude=beach.name&fby_exclude=beach.surface'), request('fby_change_set_id=2')]);
    });

    it('shows both kinds from an address that names both, each to remove, and offers neither', async () => {
      stub({ [API]: (url): Stub => (url.searchParams.has('fby_exclude') ? { status: 400, body: { error: "Query parameter 'fby_include' cannot be combined with 'fby_exclude'" } } : { body: [DC] }) });
      renderAt(`${AT}/2?fby_exclude=name&fby_include=region`);
      expect((await screen.findByRole('alert')).textContent).toBe("Error 400 Query parameter 'fby_include' cannot be combined with 'fby_exclude'");
      expect(await pills()).toEqual(['include region', 'exclude name']);
      const bar = await properties();
      expect(adds(bar)).toEqual([]);
      fireEvent.click(bar.getByRole('button', { name: 'Remove exclude' }));
      await waitFor(() => expect(location.search).toBe('?fby_include=region'));
      expect(await pills()).toEqual(['include region']);
    });

    it('shows a name from the address that Filby does not publish, and leaves it out when the pill is changed', async () => {
      stub();
      renderAt(`${AT}/2?fby_exclude=colour&fby_exclude=name`);
      expect(await pills()).toEqual(['exclude colour, name']);
      const bar = await properties();
      fireEvent.click(bar.getByRole('button', { name: 'exclude colour, name' }));
      const editor = within(bar.getByRole('form'));
      tick(editor, 'region');
      apply(editor);
      await waitFor(() => expect(location.search).toBe('?fby_exclude=name&fby_exclude=region'));
    });
  });
});
