import { screen, within } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';

import { type Routes, entity, enumeration, field, serverRoutes, stubApi } from './fixtures';
import { renderAt } from './render';

const ENUMS = [enumeration('beach_surface', ['Sandy', 'Shingle', 'Pebbles', 'Rocky']), enumeration('customer_type', ['Guest', 'Owner']), enumeration('park_region', ['Scotland', 'North East', 'Yorkshire', 'North West', 'Wales', 'South West']), enumeration('vat_code', ['Standard'])];

const ENTITIES = [
  entity({ name: 'Amenity', fields: [field('code', 'TEXT', { key: true }), field('vat_code', 'vat_code')] }),
  entity({ name: 'Beach', fields: [field('code', 'TEXT', { key: true }), field('surfaces', 'beach_surface[]')] }),
  entity({ name: 'Model', fields: [field('code', 'TEXT', { key: true }), field('vat_code', 'vat_code')] }),
  entity({ name: 'Park', fields: [field('code', 'TEXT', { key: true }), field('region', 'park_region')] }),
];

function production(): Routes {
  return serverRoutes('production', { enums: ENUMS, entities: ENTITIES });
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
    rows: Array.from(found.querySelectorAll('tbody tr')).map((row) => Array.from(row.querySelectorAll('td')).map((td) => td.textContent)),
  };
}

describe('Enums', () => {
  it('lists the enums with their first few values and the number of fields that use them', async () => {
    stubApi(production());
    renderAt('/production/enums');
    expect(await table()).toEqual({
      headers: ['Enum', 'Values', 'Used by'],
      rows: [
        ['beach_surface', 'Sandy, Shingle, Pebbles, Rocky', '1 field'],
        ['customer_type', 'Guest, Owner', '0 fields'],
        ['park_region', 'Scotland, North East, Yorkshire, North West and 2 more', '1 field'],
        ['vat_code', 'Standard', '2 fields'],
      ],
    });
    expect(screen.getByRole('heading').textContent).toBe('Enums');
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' }).textContent).toBe('Production');
  });

  it('lists the enums of the server in the address', async () => {
    stubApi({ ...production(), ...serverRoutes('staging', { enums: [enumeration('charge', ['Free', 'Paid'])] }) });
    renderAt('/staging/enums');
    expect((await table()).rows).toEqual([['charge', 'Free, Paid', '0 fields']]);
  });

  it('does not link its rows', async () => {
    stubApi(production());
    renderAt('/production/enums');
    await table();
    expect(main().queryAllByRole('link')).toEqual([]);
  });

  it('shows the API error', async () => {
    stubApi({ ...production(), '/servers/production/admin/enums': { status: 500, body: { error: 'Database unavailable' } } });
    renderAt('/production/enums');
    expect((await screen.findByRole('alert')).textContent).toBe('Error 500 Database unavailable');
  });

  it('says when there are no enums', async () => {
    stubApi(serverRoutes('production'));
    renderAt('/production/enums');
    expect(await screen.findByText('No enums')).toBeTruthy();
  });
});
