import { fireEvent, screen, waitFor, within } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';

import { CHANGE_SET_ID, PAGE, declared, deep, detailed, openapi, operation, parameter, projection, renamed, renamedSeasons, stubApi } from './fixtures';
import { renderAt } from './render';

const VAT_RATES = operation({
  summary: 'VAT Rates v1',
  parameters: [CHANGE_SET_ID, declared('type', 'equals', ['type'], { type: 'string', enum: ['standard', 'reduced'] }), declared('types', 'in', ['type'], { type: 'array', items: { type: 'string' } }), declared('rate_from', 'range', ['rate']), declared('rate_to', 'range', ['rate']), PAGE, parameter('fby_page_size', { type: 'integer', minimum: 1, default: 10 })],
  responses: { 200: { description: 'Rates', content: { 'application/json': { schema: { type: 'array', items: { type: 'object', properties: { type: { type: 'string' }, rate: { type: 'string' } } } } } } } },
});

const FUNCTION = operation({
  summary: 'Summary v3',
  parameters: [CHANGE_SET_ID, PAGE, parameter('fby_page_size', { type: 'integer', minimum: 1 })],
  responses: { 200: { description: 'Rows', content: { 'application/json': { schema: { type: 'array', items: { type: 'object' } } } } } },
});

function stub() {
  return stubApi({
    '/api/projections': { body: [projection(), projection({ name: 'VAT Rates', description: null }), projection({ name: 'Summary', version: 3, description: 'A function' })] },
    '/api/openapi.json': { body: openapi({ '/projections/Parks/v1': operation(), '/projections/VAT%20Rates/v1': VAT_RATES, '/projections/Summary/v3': FUNCTION }) },
  });
}

function main() {
  return within(screen.getByRole('main'));
}

async function entries() {
  const list = await main().findByRole('list');
  return within(list)
    .getAllByRole('listitem')
    .map((item) => ({
      title: item.querySelector('.title')?.textContent,
      description: item.querySelector('.description')?.textContent,
      details: Array.from(item.querySelectorAll('dd')).map((dd) => dd.textContent),
      href: item.querySelector('a')?.getAttribute('href'),
    }));
}

describe('Projections', () => {
  it('shows a loading state', () => {
    stub();
    renderAt('/');
    expect(main().getByText('Loading…')).toBeTruthy();
  });

  it('lists the projections with their shape from the OpenAPI document', async () => {
    stub();
    renderAt('/');
    expect(await entries()).toEqual([
      { title: 'Parksv1', description: 'Holiday parks and their seasons', details: ['codename', 'codeequals', 'seasons', 'none', '2 per page, up to 3'], href: '/projections/Parks/v1' },
      { title: 'VAT Ratesv1', description: '', details: ['typerate', 'typeequalstypesin typeraterange', 'none', 'none', '10 per page'], href: '/projections/VAT%20Rates/v1' },
      { title: 'Summaryv3', description: 'A function', details: ['function rows', 'none', 'none', 'none', 'on request'], href: '/projections/Summary/v3' },
    ]);
  });

  it('shows nested arrays to any depth', async () => {
    stubApi({ '/api/projections': { body: [projection()] }, '/api/openapi.json': { body: openapi({ '/projections/Parks/v1': deep() }) } });
    renderAt('/');
    expect((await entries())[0]?.details).toEqual(['id', 'none', 'aa.b', 'none', 'none']);
  });

  it('shows lookups as dotted paths', async () => {
    stubApi({ '/api/projections': { body: [projection({ name: 'Parks (Detailed)' })] }, '/api/openapi.json': { body: openapi({ '/projections/Parks%20(Detailed)/v1': detailed() }) } });
    renderAt('/');
    expect((await entries())[0]?.details).toEqual(['codename', 'none', 'amenitiesbeach_routes', 'amenities.amenitybeach_routes.beach', 'none']);
  });

  it('shows renamed fields, parameters and lookups by their aliases', async () => {
    stubApi({
      '/api/projections': { body: [projection({ name: 'Parks (Renamed)' }), projection({ name: 'Seasons (Renamed)' })] },
      '/api/openapi.json': { body: openapi({ '/projections/Parks%20(Renamed)/v1': renamed(), '/projections/Seasons%20(Renamed)/v1': renamedSeasons() }) },
    });
    renderAt('/');
    expect((await entries()).map(({ details }) => details)).toEqual([
      ['park_codenamearea', 'park_codeequalsareainamenity_nameprefix amenities.amenity.amenity_name', 'amenities', 'amenities.amenity', 'none'],
      ['park_refcustomer_typeopens', 'park_refequalsopensrange', 'none', 'park', 'none'],
    ]);
  });

  it('labels each parameter with its match and the field it filters', async () => {
    const parameters = [
      CHANGE_SET_ID,
      declared('prefix', 'prefix', ['name']),
      declared('above', 'gt', ['rate']),
      declared('at_least', 'gte', ['rate']),
      declared('below', 'lt', ['rate']),
      declared('at_most', 'lte', ['rate']),
      declared('beach_surface', 'contains', ['beach_routes', 'beach', 'surfaces']),
      declared('region', 'equals'),
    ];
    stubApi({ '/api/projections': { body: [projection({ name: 'Parks (Detailed)' })] }, '/api/openapi.json': { body: openapi({ '/projections/Parks%20(Detailed)/v1': { ...detailed(), parameters } }) } });
    renderAt('/');
    await entries();
    const chips = Array.from(main().getByText('Parameters').nextElementSibling?.querySelectorAll('.chip') ?? []);
    expect(chips.map((chip) => [chip.firstChild?.textContent, chip.querySelector('.kind')?.textContent])).toEqual([
      ['prefix', 'prefix name'],
      ['above', 'gt rate'],
      ['at_least', 'gte rate'],
      ['below', 'lt rate'],
      ['at_most', 'lte rate'],
      ['beach_surface', 'contains beach_routes.beach.surfaces'],
      ['region', 'equals'],
    ]);
  });

  it('opens the change sets on click', async () => {
    stub();
    renderAt('/');
    fireEvent.click(await main().findByText('VAT Rates'));
    await waitFor(() => expect(location.pathname).toBe('/projections/VAT%20Rates/v1'));
  });

  it('shows the API error', async () => {
    stubApi({ '/api/projections': { status: 500, body: { error: 'Database unavailable' } }, '/api/openapi.json': { body: openapi() } });
    renderAt('/');
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toBe('Error 500 Database unavailable');
  });

  it('says when there are no projections', async () => {
    stubApi({ '/api/projections': { body: [] }, '/api/openapi.json': { body: openapi({}) } });
    renderAt('/');
    expect(await screen.findByText('No projections')).toBeTruthy();
  });
});
