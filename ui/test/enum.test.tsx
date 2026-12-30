import { fireEvent, screen, waitFor, within } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';

import { type Routes, SERVERS, entity, enumeration, field, mountUnder, serverRoutes, stubApi } from './fixtures';
import { renderAt } from './render';

const BEACH_SURFACE = enumeration('beach_surface', ['Sandy', 'Shingle', 'Pebbles', 'Rocky'], 'Beach Surface');
const CUSTOMER_TYPE = enumeration('customer_type', ['Guest', 'Owner', { value: 'Staff', since: 15 }], 'Customer Type');
const HEATING = enumeration('heating', ['Gas', 'Electric']);
const VAT_CODE = enumeration('vat_code', ['Standard'], 'VAT Code');

const ENTITIES = [
  entity({ name: 'Beach', fields: [field('code', 'TEXT', { key: true }), field('surfaces', 'beach_surface[]')] }),
  entity({ name: 'Park Season', fields: [field('park_code', 'TEXT', { key: true }), field('type', 'customer_type')] }),
  entity({ name: 'Park Season', version: 2, fields: [field('park_code', 'TEXT', { key: true }), field('customer_type', 'customer_type', { key: true }), field('also_open_to', 'customer_type[]', { nullable: true })] }),
  entity({ name: 'Price', fields: [field('code', 'TEXT', { key: true }), field('customer_type', 'TEXT'), field('band', 'customer_type_band')] }),
];

function production(): Routes {
  return serverRoutes('production', { enums: [BEACH_SURFACE, CUSTOMER_TYPE, HEATING, VAT_CODE], entities: ENTITIES });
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

function links(parent: Awaited<ReturnType<typeof section>>) {
  return parent.queryAllByRole('link').map((link) => [link.textContent, link.getAttribute('href')]);
}

describe('Enum', () => {
  it('shows a loading state', () => {
    stubApi(production());
    renderAt('/production/enums/customer_type');
    expect(main().getByText('Loading…')).toBeTruthy();
  });

  it('has the declared name as its title with the type name beside it, under a trail that leads back to the enums', async () => {
    stubApi(production());
    renderAt('/production/enums/customer_type');
    await section('Values');
    const title = screen.getByRole('heading', { level: 1 });
    expect(title.textContent).toBe('Customer Type');
    expect(Array.from(title.parentElement?.children ?? []).map((part) => part.textContent)).toEqual(['Customer Type', 'customer_type']);
    const trail = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(trail.textContent).toBe('ExampleProductionEnumsCustomer Type');
    expect(within(trail).getByRole('link', { name: 'Enums' }).getAttribute('href')).toBe('/production/enums');
    expect(within(screen.getByRole('complementary')).getByRole('link', { current: 'page' }).getAttribute('href')).toBe('/production/enums');
  });

  it('has the type name alone as the title of an enum whose declaration has no declared name, or has the type name as its declared name', async () => {
    stubApi({ ...production(), ...serverRoutes('staging', { enums: [enumeration('charge', ['Free', 'Paid'], 'charge')] }) });
    for (const [url, name] of [
      ['/production/enums/heating', 'heating'],
      ['/staging/enums/charge', 'charge'],
    ] as const) {
      const { unmount } = renderAt(url);
      await section('Values');
      const title = screen.getByRole('heading', { level: 1 });
      expect(Array.from(title.parentElement?.children ?? []).map((part) => part.textContent)).toEqual([name]);
      expect(screen.getByRole('navigation', { name: 'Breadcrumb' }).textContent).toContain(`Enums${name}`);
      unmount();
    }
  });

  it('shows its values and the fields that use it, without a tab bar', async () => {
    stubApi(production());
    renderAt('/production/enums/customer_type');
    await section('Values');
    expect(main().queryByRole('tablist')).toBeNull();
    expect(
      main()
        .getAllByRole('heading', { level: 2 })
        .map((heading) => heading.textContent),
    ).toEqual(['Values', 'Used by']);
  });

  it('lists its values in declared order, numbered, with the change set at which ALTER_ENUM added one', async () => {
    stubApi(production());
    renderAt('/production/enums/customer_type');
    const values = await section('Values');
    expect(read(values.getByRole('table'))).toEqual({
      headers: ['', 'Value', 'Since'],
      rows: [
        ['1', 'Guest', ''],
        ['2', 'Owner', ''],
        ['3', 'Staff', 'change set 15'],
      ],
    });
  });

  it('lists each field of the latest version of an entity whose type is the enum or an array of it, with a link to the entity', async () => {
    stubApi(production());
    renderAt('/production/enums/customer_type');
    const usedBy = await section('Used by');
    expect(read(usedBy.getByRole('table'))).toEqual({
      headers: ['Entity', 'Field'],
      rows: [
        ['Park Season v2', 'customer_type'],
        ['Park Season v2', 'also_open_to'],
      ],
    });
    expect(links(usedBy)).toEqual([
      ['Park Season v2', '/production/entities/Park%20Season/v2/design'],
      ['Park Season v2', '/production/entities/Park%20Season/v2/design'],
    ]);
  });

  it('lists a field whose type is an array of the enum', async () => {
    stubApi(production());
    renderAt('/production/enums/beach_surface');
    const usedBy = await section('Used by');
    expect(read(usedBy.getByRole('table')).rows).toEqual([['Beach v1', 'surfaces']]);
    expect(links(usedBy)).toEqual([['Beach v1', '/production/entities/Beach/v1/design']]);
  });

  it('shows an empty Used by table, and no message, for an enum that no field uses', async () => {
    stubApi(production());
    renderAt('/production/enums/vat_code');
    const usedBy = await section('Used by');
    expect(read(usedBy.getByRole('table'))).toEqual({ headers: ['Entity', 'Field'], rows: [] });
    expect(main().getByRole('region', { name: 'Used by' }).textContent).toBe('Used byEntityField');
  });

  it('lists as many fields as the enums index counts', async () => {
    stubApi(production());
    renderAt('/production/enums');
    const row = (await main().findByRole('link', { name: 'Customer Type' })).closest('tr') as HTMLElement;
    expect(within(row).getByText('2 fields')).toBeTruthy();
    fireEvent.click(within(row).getByRole('link'));
    expect(read((await section('Used by')).getByRole('table')).rows).toHaveLength(2);
  });

  it('reads the declaration by the type name in the address', async () => {
    const requests = stubApi(production());
    renderAt('/production/enums/customer_type');
    await section('Values');
    expect(requests.map(({ pathname }) => pathname).filter((pathname) => pathname.includes('/enums/'))).toEqual(['/servers/production/admin/enums/customer_type']);
  });

  it('opens from its row on the enums index', async () => {
    stubApi(production());
    renderAt('/production/enums');
    fireEvent.click(await main().findByRole('link', { name: 'Beach Surface' }));
    await waitFor(() => expect(location.pathname).toBe('/production/enums/beach_surface'));
    expect(await screen.findByRole('heading', { level: 1, name: 'Beach Surface' })).toBeTruthy();
    expect(read((await section('Values')).getByRole('table')).rows.map(([, value]) => value)).toEqual(['Sandy', 'Shingle', 'Pebbles', 'Rocky']);
  });

  it('reads the enum from the server in the address', async () => {
    const requests = stubApi({ ...production(), ...serverRoutes('staging', { enums: [enumeration('charge', ['Free', 'Paid'], 'Charge')], entities: [entity({ name: 'Amenity', fields: [field('code', 'TEXT', { key: true }), field('charge', 'charge')] })] }) });
    renderAt('/staging/enums/charge');
    const usedBy = await section('Used by');
    expect(links(usedBy)).toEqual([['Amenity v1', '/staging/entities/Amenity/v1/design']]);
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' }).textContent).toBe('ExampleStagingEnumsCharge');
    expect(requests.map(({ pathname }) => pathname).filter((pathname) => pathname.includes('/enums/'))).toEqual(['/servers/staging/admin/enums/charge']);
  });

  it('requests the declaration and links every page under a base path', async () => {
    mountUnder('/filby/');
    const requests = stubApi({ '/filby/config.json': { body: { servers: SERVERS } }, ...serverRoutes('production', { enums: [CUSTOMER_TYPE], entities: ENTITIES }, '/filby') });
    renderAt('/filby/production/enums');
    const row = await main().findByRole('link', { name: 'Customer Type' });
    expect(row.getAttribute('href')).toBe('/filby/production/enums/customer_type');
    fireEvent.click(row);
    await waitFor(() => expect(location.pathname).toBe('/filby/production/enums/customer_type'));
    const usedBy = await section('Used by');
    expect(links(usedBy)[0]).toEqual(['Park Season v2', '/filby/production/entities/Park%20Season/v2/design']);
    expect(within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getByRole('link', { name: 'Enums' }).getAttribute('href')).toBe('/filby/production/enums');
    expect(requests.map(({ pathname }) => pathname)).toContain('/filby/servers/production/admin/enums/customer_type');
    expect(requests.map(({ pathname }) => pathname).filter((pathname) => !pathname.startsWith('/filby/'))).toEqual([]);
  });

  it('goes back to the enums with Escape', async () => {
    stubApi(production());
    renderAt('/production/enums/customer_type');
    await section('Values');
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(location.pathname).toBe('/production/enums'));
  });

  it('shows the API error for an enum that does not exist', async () => {
    stubApi({ ...production(), '/servers/production/admin/enums/Customer%20Type': { status: 404, body: { error: "Enum 'Customer Type' does not exist" } } });
    renderAt('/production/enums/Customer%20Type');
    expect((await screen.findByRole('alert')).textContent).toBe("Error 404 Enum 'Customer Type' does not exist");
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Customer Type');
    expect(main().queryByRole('table')).toBeNull();
  });
});
