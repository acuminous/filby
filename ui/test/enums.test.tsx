import { fireEvent, screen, waitFor, within } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';

import { type Routes, entity, enumeration, field, serverRoutes, stubApi } from './fixtures';
import { renderAt } from './render';

const ENUMS = [
  enumeration('beach_surface', ['Sandy', 'Shingle', 'Pebbles', 'Rocky'], 'Beach Surface'),
  enumeration('customer_type', ['Guest', 'Owner'], 'Customer Type'),
  enumeration('park_region', ['Scotland', 'North East', 'Yorkshire', 'North West', 'Wales', 'South West'], 'Park Region'),
  enumeration('vat_code', ['Standard'], 'VAT Code'),
];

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
  it('lists the enums by their declared name and their type name, with their first few values and the number of fields that use them', async () => {
    stubApi(production());
    renderAt('/production/enums');
    expect(await table()).toEqual({
      headers: ['Enum', 'Type name', 'Values', 'Used by'],
      rows: [
        ['Beach Surface', 'beach_surface', 'Sandy, Shingle, Pebbles, Rocky', '1 field'],
        ['Customer Type', 'customer_type', 'Guest, Owner', '0 fields'],
        ['Park Region', 'park_region', 'Scotland, North East, Yorkshire, North West and 2 more', '1 field'],
        ['VAT Code', 'vat_code', 'Standard', '2 fields'],
      ],
    });
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Enums');
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' }).textContent).toBe('ExampleProduction');
  });

  it('lists the enums of the server in the address', async () => {
    stubApi({ ...production(), ...serverRoutes('staging', { enums: [enumeration('charge', ['Free', 'Paid'])] }) });
    renderAt('/staging/enums');
    expect((await table()).rows).toEqual([['charge', 'charge', 'Free, Paid', '0 fields']]);
  });

  it('shows the type name in both columns for an enum whose declaration has no declared name', async () => {
    stubApi(serverRoutes('production', { enums: [enumeration('heating', ['Gas', 'Electric'])] }));
    renderAt('/production/enums');
    expect((await table()).rows).toEqual([['heating', 'heating', 'Gas, Electric', '0 fields']]);
    expect(main().getByRole('link', { name: 'heating' }).getAttribute('href')).toBe('/production/enums/heating');
  });

  it('links each row to the page of its enum, by the type name', async () => {
    stubApi(production());
    renderAt('/production/enums');
    await table();
    expect(main().getAllByRole('link').map((link) => [link.textContent, link.getAttribute('href'), link.closest('tr')?.className])).toEqual([
      ['Beach Surface', '/production/enums/beach_surface', 'row'],
      ['Customer Type', '/production/enums/customer_type', 'row'],
      ['Park Region', '/production/enums/park_region', 'row'],
      ['VAT Code', '/production/enums/vat_code', 'row'],
    ]);
  });

  it('pages 25 enums at a time', async () => {
    const names = Array.from({ length: 26 }, (_, index) => `kind_${String(index + 1).padStart(2, '0')}`);
    stubApi(serverRoutes('production', { enums: names.map((name) => enumeration(name, ['A'], name)), entities: [] }));
    renderAt('/production/enums');
    expect((await table()).rows).toHaveLength(25);
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    await waitFor(() => expect(location.search).toBe('?fby_page=2'));
    expect((await table()).rows.map(([name]) => name)).toEqual(['kind_26']);
  });

  it('opens an enum from any cell of its own row', async () => {
    stubApi(production());
    renderAt('/production/enums');
    await table();
    const row = main().getByRole('link', { name: 'Customer Type' }).closest('tr');
    fireEvent.click(row?.querySelector('td:nth-child(3)') as HTMLElement);
    await waitFor(() => expect(location.pathname).toBe('/production/enums/customer_type'));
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
