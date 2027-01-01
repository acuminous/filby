import { fireEvent, screen, waitFor, within } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';

import { type Routes, entity, field, serverRoutes, stubApi } from './fixtures';
import { renderAt } from './render';

const PARK = entity({ projections: [{ name: 'Parks', version: 1 }, { name: 'Parks', version: 2 }, { name: 'Parks (Detailed)', version: 1 }] });
const PARK_PHOTO = entity({ name: 'Park Photo', fields: [field('park_code', 'TEXT', { key: true }), field('position', 'INTEGER', { key: true }), field('url'), field('caption', 'TEXT', { nullable: true })], projections: [] });
const SEASON_V1 = entity({ name: 'Park Season', fields: [field('park_code', 'TEXT', { key: true }), field('start', 'DATE')], projections: [{ name: 'Seasons', version: 1 }] });
const SEASON_V2 = entity({ name: 'Park Season', version: 2, fields: [field('park_code', 'TEXT', { key: true }), field('customer_type', 'customer_type', { key: true }), field('start', 'DATE')], projections: [{ name: 'Parks (Detailed)', version: 1 }] });

function production(): Routes {
  return serverRoutes('production', { entities: [PARK, PARK_PHOTO, SEASON_V1, SEASON_V2] });
}

function main() {
  return within(screen.getByRole('main'));
}

async function table() {
  const found = await main().findByRole('table');
  return {
    headers: within(found)
      .getAllByRole('columnheader')
      .map((th) => th.textContent),
    rows: Array.from(found.querySelectorAll('tbody tr')).map((row) => Array.from(row.querySelectorAll('td')).map((td) => td.innerText)),
  };
}

describe('Entities', () => {
  it('lists the entities with their key fields, number of fields and the projections that use them', async () => {
    stubApi(production());
    renderAt('/production/entities');
    expect(await table()).toEqual({
      headers: ['Entity', 'Key', 'Fields', 'Used by'],
      rows: [
        ['Park v1', 'code', '2', 'Parks, Parks (Detailed)'],
        ['Park Photo v1', 'park_code, position', '4', 'None'],
        ['Park Season v2\n2 versions', 'park_code, customer_type', '3', 'Parks (Detailed)'],
      ],
    });
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Entities');
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' }).textContent).toBe('ExampleProduction');
  });

  it('marks an entity that no projection reads', async () => {
    stubApi(production());
    renderAt('/production/entities');
    await table();
    expect(main().getByText('None').className).toBe('unused');
  });

  it('reads the declaration of the latest version of each entity', async () => {
    const requests = stubApi(production());
    renderAt('/production/entities');
    await table();
    expect(requests.map(({ pathname }) => pathname).filter((pathname) => pathname.includes('/entities/'))).toEqual(['/servers/production/admin/entities/Park/v1', '/servers/production/admin/entities/Park%20Photo/v1', '/servers/production/admin/entities/Park%20Season/v2']);
  });

  it('lists the entities of the server in the address', async () => {
    stubApi({ ...production(), ...serverRoutes('staging', { entities: [entity({ name: 'Beach', projections: [] })] }) });
    renderAt('/staging/entities');
    expect((await table()).rows).toEqual([['Beach v1', 'code', '2', 'None']]);
  });

  it('names each entity with its version in the text of its link', async () => {
    stubApi(production());
    renderAt('/production/entities');
    await table();
    expect(main().getByRole('link', { name: 'Park Season v2' }).innerHTML).toBe('Park Season v2');
  });

  it('links each row to the page of the latest version of its entity', async () => {
    stubApi(production());
    renderAt('/production/entities');
    await table();
    expect(main().getAllByRole('link').map((link) => [link.textContent, link.getAttribute('href'), link.closest('tr')?.className])).toEqual([
      ['Park v1', '/production/entities/Park/v1', 'row'],
      ['Park Photo v1', '/production/entities/Park%20Photo/v1', 'row'],
      ['Park Season v2', '/production/entities/Park%20Season/v2', 'row'],
    ]);
  });

  it('opens an entity from any cell of its own row', async () => {
    stubApi(production());
    renderAt('/production/entities');
    await table();
    const row = main().getByRole('link', { name: 'Park Photo v1' }).closest('tr');
    fireEvent.click(row?.querySelector('td:nth-child(2)') as HTMLElement);
    await waitFor(() => expect(location.pathname).toBe('/production/entities/Park%20Photo/v1'));
  });

  it('lists every version, newest first, with its own key, fields and projections when Latest versions only is cleared', async () => {
    const requests = stubApi(production());
    renderAt('/production/entities');
    await table();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Latest versions only' }));
    await waitFor(() => expect(location.search).toBe('?fby_versions=all'));
    await waitFor(async () =>
      expect((await table()).rows).toEqual([
        ['Park v1', 'code', '2', 'Parks, Parks (Detailed)'],
        ['Park Photo v1', 'park_code, position', '4', 'None'],
        ['Park Season v2', 'park_code, customer_type', '3', 'Parks (Detailed)'],
        ['Park Season v1', 'park_code', '2', 'Seasons'],
      ]),
    );
    expect(main().getByRole('link', { name: 'Park Season v1' }).getAttribute('href')).toBe('/production/entities/Park%20Season/v1');
    expect(requests.map(({ pathname }) => pathname).filter((pathname) => pathname.endsWith('/entities/Park%20Season/v2'))).toHaveLength(1);
  });

  it('offers no choice of versions when no entity has an older one, and pages 25 entities at a time', async () => {
    const names = Array.from({ length: 26 }, (_, index) => `E${String(index + 1).padStart(2, '0')}`);
    stubApi(serverRoutes('production', { entities: names.map((name) => entity({ name })) }));
    renderAt('/production/entities');
    expect((await table()).rows).toHaveLength(25);
    expect(screen.queryByRole('checkbox')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    await waitFor(() => expect(location.search).toBe('?fby_page=2'));
    expect((await table()).rows.map(([name]) => name)).toEqual(['E26 v1']);
  });

  it('shows the API error', async () => {
    stubApi({ ...production(), '/servers/production/admin/entities/Park/v1': { status: 500, body: { error: 'Database unavailable' } } });
    renderAt('/production/entities');
    expect((await screen.findByRole('alert')).textContent).toBe('Error 500 Database unavailable');
  });

  it('says when there are no entities', async () => {
    stubApi(serverRoutes('production'));
    renderAt('/production/entities');
    expect(await screen.findByText('No entities')).toBeTruthy();
  });
});
