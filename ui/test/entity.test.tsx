import { fireEvent, screen, waitFor, within } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';

import { type Routes, SERVERS, entity, enumeration, field, mountUnder, projection, serverRoutes, stubApi } from './fixtures';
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

function production(): Routes {
  return serverRoutes('production', { projections: [projection(), projection({ version: 2 }), projection({ name: 'Parks (Detailed)' })], entities: [PARK_PHOTO, SEASON_V1, SEASON_V2], enums: [enumeration('beach_surface', ['Sandy', 'Rocky'], 'Beach Surface'), enumeration('customer_type', ['Guest', 'Owner'], 'Customer Type')] });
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
  return read(within(main().getByRole('region', { name: 'Fields' })).getByRole('table')).rows.map(([name]) => name);
}

describe('Entity', () => {
  it('shows a loading state', () => {
    stubApi(production());
    renderAt('/production/entities/Park%20Photo/v1');
    expect(main().getByText('Loading…')).toBeTruthy();
  });

  it("has the entity's name as its title, under a trail that leads back to the entities", async () => {
    stubApi(production());
    renderAt('/production/entities/Park%20Season/v2');
    await section('Fields');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Park Season');
    expect(main().getByText('When each park opens to guests and owners')).toBeTruthy();
    const trail = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(trail.textContent).toBe('ProductionEntitiesPark Season');
    expect(within(trail).getByRole('link', { name: 'Entities' }).getAttribute('href')).toBe('/production/entities');
  });

  it('shows the design without a tab bar', async () => {
    stubApi(production());
    renderAt('/production/entities/Park%20Season/v2');
    await section('Fields');
    expect(main().queryByRole('tablist')).toBeNull();
    expect(
      main()
        .getAllByRole('heading', { level: 2 })
        .map((heading) => heading.textContent),
    ).toEqual(['Used by', 'Fields', 'Checks']);
  });

  it('lists the projections that read the entity, each a link to that projection', async () => {
    stubApi(production());
    renderAt('/production/entities/Park%20Season/v2');
    const usedBy = await section('Used by');
    expect(usedBy.getAllByRole('link').map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
      ['Parks v1', '/production/projections/Parks/v1'],
      ['Parks v2', '/production/projections/Parks/v2'],
      ['Parks (Detailed) v1', '/production/projections/Parks%20(Detailed)/v1'],
    ]);
    expect(usedBy.queryByText('None.')).toBeNull();
  });

  it('says that clients cannot fetch or follow an entity that no projection reads', async () => {
    stubApi(production());
    renderAt('/production/entities/Park%20Photo/v1');
    const usedBy = await section('Used by');
    expect(usedBy.getByText('None.').parentElement?.textContent).toBe("None. Clients cannot fetch this entity's data or be told when it changes until a projection reads it.");
    expect(usedBy.queryAllByRole('link')).toEqual([]);
  });

  it('lists the fields with their types, marking the key fields, the nullable fields and the fields added later', async () => {
    stubApi(production());
    renderAt('/production/entities/Park%20Season/v2');
    const fields = await section('Fields');
    expect(read(fields.getByRole('table'))).toEqual({
      headers: ['Field', 'Type', 'Key', 'Nullable', 'Since'],
      rows: [
        ['park_code', 'TEXT', 'KEY', '', ''],
        ['customer_type', 'customer_type', 'KEY', '', ''],
        ['current_season_start', 'DATE', '', '', ''],
        ['current_season_end', 'DATE', '', '', ''],
        ['next_season_start', 'DATE', '', 'nullable', ''],
        ['next_season_end', 'DATE', '', 'nullable', ''],
        ['surfaces', 'beach_surface[]', '', 'nullable', 'change set 12'],
      ],
    });
  });

  it('links the type of an enum, and of an array of an enum, to the page of the enum, and no other type', async () => {
    stubApi(production());
    renderAt('/production/entities/Park%20Season/v2');
    const fields = await section('Fields');
    await fields.findByRole('link', { name: 'customer_type' });
    expect(fields.getAllByRole('link').map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
      ['customer_type', '/production/enums/customer_type'],
      ['beach_surface[]', '/production/enums/beach_surface'],
    ]);
  });

  it('shows a type that is not an enum on the server as text', async () => {
    stubApi(serverRoutes('production', { entities: [SEASON_V2] }));
    renderAt('/production/entities/Park%20Season/v2');
    const fields = await section('Fields');
    expect(fields.getByText('customer_type', { selector: 'td:nth-child(2)' })).toBeTruthy();
    expect(fields.getByText('beach_surface[]')).toBeTruthy();
    expect(fields.queryAllByRole('link')).toEqual([]);
  });

  it('opens the page of an enum from the type of a field', async () => {
    stubApi(production());
    renderAt('/production/entities/Park%20Season/v2');
    const fields = await section('Fields');
    fireEvent.click(await fields.findByRole('link', { name: 'beach_surface[]' }));
    await waitFor(() => expect(location.pathname).toBe('/production/enums/beach_surface'));
    expect(await screen.findByRole('heading', { level: 1, name: 'Beach Surface' })).toBeTruthy();
  });

  it('shows each check with its SQL in full', async () => {
    stubApi(production());
    renderAt('/production/entities/Park%20Season/v2');
    const checks = await section('Checks');
    expect(read(checks.getByRole('table'))).toEqual({
      headers: ['Name', 'Expression'],
      rows: [
        [CURRENT_ORDER.name, CURRENT_ORDER.expression],
        [NEXT_ORDER.name, NEXT_ORDER.expression],
      ],
    });
  });

  it('has no Checks section for an entity without checks', async () => {
    stubApi(production());
    renderAt('/production/entities/Park%20Photo/v1');
    await section('Fields');
    expect(main().queryByRole('region', { name: 'Checks' })).toBeNull();
    expect(main().queryByText('Checks')).toBeNull();
  });

  it('opens on the latest version from the index and switches to the other', async () => {
    const requests = stubApi(production());
    renderAt('/production/entities');
    fireEvent.click(await main().findByRole('link', { name: 'Park Season' }));
    await waitFor(() => expect(location.pathname).toBe('/production/entities/Park%20Season/v2'));
    const versions = within(await main().findByRole('navigation', { name: 'Version' }));
    expect(versions.getAllByRole('link').map((link) => [link.textContent, link.getAttribute('href'), link.getAttribute('aria-current')])).toEqual([
      ['v1', '/production/entities/Park%20Season/v1', null],
      ['v2', '/production/entities/Park%20Season/v2', 'page'],
    ]);
    await section('Checks');
    expect(fieldNames()).toEqual(['park_code', 'customer_type', 'current_season_start', 'current_season_end', 'next_season_start', 'next_season_end', 'surfaces']);
    fireEvent.click(versions.getByRole('link', { name: 'v1' }));
    await waitFor(() => expect(location.pathname).toBe('/production/entities/Park%20Season/v1'));
    await waitFor(() => expect(fieldNames()).toEqual(['park_code', 'start']));
    expect(main().getByRole('link', { name: 'v1' }).getAttribute('aria-current')).toBe('page');
    expect(main().getByRole('link', { name: 'v2' }).getAttribute('aria-current')).toBeNull();
    expect(main().getByRole('link', { name: 'Seasons v1' })).toBeTruthy();
    expect(main().queryByRole('region', { name: 'Checks' })).toBeNull();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Park Season');
    expect(requests.map(({ pathname }) => pathname).filter((pathname) => pathname.includes('/entities/'))).toEqual(['/servers/production/admin/entities/Park%20Photo/v1', '/servers/production/admin/entities/Park%20Season/v2', '/servers/production/admin/entities/Park%20Season/v1']);
  });

  it('reads each declaration once, however often its version is opened', async () => {
    const requests = stubApi(production());
    renderAt('/production/entities/Park%20Season/v1');
    await waitFor(() => expect(fieldNames()).toEqual(['park_code', 'start']));
    fireEvent.click(main().getByRole('link', { name: 'v2' }));
    await section('Checks');
    fireEvent.click(main().getByRole('link', { name: 'v1' }));
    await waitFor(() => expect(fieldNames()).toEqual(['park_code', 'start']));
    expect(requests.map(({ pathname }) => pathname).filter((pathname) => pathname.includes('/entities/Park%20Season/'))).toEqual(['/servers/production/admin/entities/Park%20Season/v2', '/servers/production/admin/entities/Park%20Season/v1']);
  });

  it('shows the version of an entity that has one, with nothing to switch to', async () => {
    stubApi(production());
    renderAt('/production/entities/Park%20Photo/v1');
    await section('Fields');
    expect(main().queryByRole('navigation', { name: 'Version' })).toBeNull();
    expect(screen.getByRole('heading', { level: 1 }).parentElement?.textContent).toBe('Park Photov1');
  });

  it('reads the entity from the server in the address', async () => {
    const requests = stubApi({ ...production(), ...serverRoutes('staging', { entities: [entity({ name: 'Beach', projections: [] })] }) });
    renderAt('/staging/entities/Beach/v1');
    await section('Fields');
    expect(fieldNames()).toEqual(['code', 'name']);
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' }).textContent).toBe('StagingEntitiesBeach');
    expect(requests.map(({ pathname }) => pathname).filter((pathname) => pathname.includes('/entities/'))).toEqual(['/servers/staging/admin/entities/Beach/v1']);
  });

  it('requests the declaration and links every page under a base path', async () => {
    mountUnder('/filby/');
    const requests = stubApi({ '/filby/config.json': { body: { servers: SERVERS } }, ...serverRoutes('production', { entities: [SEASON_V1, SEASON_V2] }, '/filby') });
    renderAt('/filby/production/entities');
    const row = await main().findByRole('link', { name: 'Park Season' });
    expect(row.getAttribute('href')).toBe('/filby/production/entities/Park%20Season/v2');
    fireEvent.click(row);
    await waitFor(() => expect(location.pathname).toBe('/filby/production/entities/Park%20Season/v2'));
    await section('Fields');
    expect(main().getByRole('link', { name: 'Parks (Detailed) v1' }).getAttribute('href')).toBe('/filby/production/projections/Parks%20(Detailed)/v1');
    expect(main().getByRole('link', { name: 'v1' }).getAttribute('href')).toBe('/filby/production/entities/Park%20Season/v1');
    expect(within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getByRole('link', { name: 'Entities' }).getAttribute('href')).toBe('/filby/production/entities');
    expect(requests.map(({ pathname }) => pathname).filter((pathname) => !pathname.startsWith('/filby/'))).toEqual([]);
  });

  it('goes back to the entities with Escape', async () => {
    stubApi(production());
    renderAt('/production/entities/Park%20Photo/v1');
    await section('Fields');
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(location.pathname).toBe('/production/entities'));
  });

  it('shows the API error for an entity that does not exist', async () => {
    stubApi({ ...production(), '/servers/production/admin/entities/Park%20Photo/v7': { status: 404, body: { error: "Entity 'Park Photo v7' does not exist" } } });
    renderAt('/production/entities/Park%20Photo/v7');
    expect((await screen.findByRole('alert')).textContent).toBe("Error 404 Entity 'Park Photo v7' does not exist");
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Park Photo');
  });

  it('shows a 404 for a version that is not a number', async () => {
    const requests = stubApi(production());
    renderAt('/production/entities/Park%20Photo/latest');
    expect((await screen.findByRole('alert')).textContent).toBe('Error 404 No screen for /production/entities/Park%20Photo/latest');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Park Photo');
    await waitFor(() => expect(requests.map(({ pathname }) => pathname).filter((pathname) => pathname.includes('/entities/'))).toEqual(['/servers/production/admin/entities/Park%20Photo/v1', '/servers/production/admin/entities/Park%20Season/v2']));
  });
});
