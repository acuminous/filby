import { cleanup, screen, waitFor } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';

import { type Routes, changeSet, entity, enumeration, field, hook, projection, serverRoutes, stubApi } from './fixtures';
import { renderAt } from './render';

function production(): Routes {
  return serverRoutes('production', {
    projections: [projection({ name: 'VAT Rates' })],
    entities: [entity({ name: 'VAT Rate', version: 2, fields: [field('code', 'vat_code', { key: true })], projections: [{ name: 'VAT Rates', version: 1 }] })],
    enums: [enumeration('vat_code', ['Standard'], 'VAT Code')],
    hooks: [hook({ name: 'sns/add-change-set/vat-rates', projection: { name: 'VAT Rates', version: 1 } })],
    changeLogs: { 'VAT Rates v1': [changeSet({ description: '2020 VAT rates' })] },
  });
}

describe('The title of the browser tab', () => {
  it.each([
    ['/', 'Projections · Example Production · Filby'],
    ['/production/projections', 'Projections · Example Production · Filby'],
    ['/production/entities', 'Entities · Example Production · Filby'],
    ['/production/enums', 'Enums · Example Production · Filby'],
    ['/production/hooks', 'Hooks · Example Production · Filby'],
    ['/production/projections/VAT%20Rates/v1', 'VAT Rates v1 · Projections · Example Production · Filby'],
    ['/production/projections/VAT%20Rates/v1/change-sets/1', 'Change set 1 · VAT Rates v1 · Projections · Example Production · Filby'],
    ['/production/entities/VAT%20Rate/v2', 'VAT Rate v2 · Entities · Example Production · Filby'],
    ['/production/entities/VAT%20Rate/v2/change-sets/1', 'Change set 1 · VAT Rate v2 · Entities · Example Production · Filby'],
    ['/production/enums/vat_code', 'VAT Code · Enums · Example Production · Filby'],
    ['/production/hooks/sns%2Fadd-change-set%2Fvat-rates', 'sns/add-change-set/vat-rates · Hooks · Example Production · Filby'],
  ])('names the screen at %s most specific part first, then the server', async (url, title) => {
    stubApi(production());
    renderAt(url);
    await waitFor(() => expect(document.title).toBe(title));
  });

  it('follows the screen as it changes, and is the name alone where there is no screen', async () => {
    stubApi(production());
    renderAt('/production/enums');
    await waitFor(() => expect(document.title).toBe('Enums · Example Production · Filby'));
    cleanup();
    renderAt('/production/nowhere');
    await screen.findByRole('alert');
    await waitFor(() => expect(document.title).toBe('Filby'));
  });
});
