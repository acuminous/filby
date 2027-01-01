import { fireEvent, screen, waitFor, within } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';

import { type Routes, changeSet, projection, serverRoutes, stubApi } from './fixtures';
import { renderAt } from './render';

const VAT_RATES = projection({ name: 'VAT Rates', description: null, root: { name: 'VAT Rate', version: 1 } });
const SUMMARY = projection({ name: 'Summary', version: 3, description: 'A function', root: null });

function production(): Routes {
  return serverRoutes('production', {
    projections: [projection(), SUMMARY, VAT_RATES],
    changeLogs: { 'Parks v1': [changeSet({ id: 1 }), changeSet({ id: 2 }), changeSet({ id: 3 })], 'Summary v3': [changeSet({ id: 3 })] },
  });
}

function staging(): Routes {
  return serverRoutes('staging', { projections: [projection({ name: 'Beaches', description: 'The beaches the parks reach', root: { name: 'Beach', version: 1 } })], changeLogs: { 'Beaches v1': [changeSet()] } });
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

describe('Projections', () => {
  it('shows a loading state', () => {
    stubApi(production());
    renderAt('/production/projections');
    expect(main().getByText('Loading…')).toBeTruthy();
  });

  it('lists the projections of the server in the address with their description, root entity and number of change sets', async () => {
    const requests = stubApi({ ...production(), ...staging() });
    renderAt('/production/projections');
    expect(await table()).toEqual({
      headers: ['Projection', 'Description', 'Root', 'Change sets'],
      rows: [
        ['Parks v1', 'Holiday parks and their seasons', 'Park v1', '3'],
        ['Summary v3', 'A function', 'Custom SQL', '1'],
        ['VAT Rates v1', '', 'VAT Rate v1', '0'],
      ],
    });
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Projections');
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' }).textContent).toBe('ExampleProduction');
    expect(requests.map(String)).toContain('http://localhost/servers/production/api/changelog?projection=VAT+Rates&version=1');
    expect(requests.filter(({ pathname }) => pathname.startsWith('/servers/staging/')).map(({ pathname }) => pathname)).toEqual(['/servers/staging/admin/status']);
  });

  it('links a root entity to its page at the version the projection reads, outside the link that opens the projection', async () => {
    stubApi(serverRoutes('production', { projections: [projection({ version: 2, root: { name: 'Park', version: 3 } }), SUMMARY, VAT_RATES] }));
    renderAt('/production/projections');
    await table();
    const roots = Array.from(screen.getByRole('main').querySelectorAll('tbody td:nth-child(3)')).map((cell) => cell.querySelector('a'));
    expect(roots.map((link) => link && [link.innerHTML, link.getAttribute('href')])).toEqual([['Park v3', '/production/entities/Park/v3'], null, ['VAT Rate v1', '/production/entities/VAT%20Rate/v1']]);
    expect(roots.map((link) => link?.parentElement?.closest('a'))).toEqual([null, undefined, null]);
    expect(main().getByRole('link', { name: 'Parks v2' }).getAttribute('href')).toBe('/production/projections/Parks/v2');
    expect(main().getByRole('link', { name: 'Parks v2' }).innerHTML).toBe('Parks v2');
  });

  it('lists the projections of another server', async () => {
    stubApi({ ...production(), ...staging() });
    renderAt('/staging/projections');
    expect((await table()).rows).toEqual([['Beaches v1', 'The beaches the parks reach', 'Beach v1', '1']]);
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' }).textContent).toBe('ExampleStaging');
  });

  it("lists the first server's projections at /", async () => {
    stubApi({ ...production(), ...staging() });
    renderAt('/');
    expect((await table()).rows.map(([name]) => name)).toEqual(['Parks v1', 'Summary v3', 'VAT Rates v1']);
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' }).textContent).toBe('ExampleProduction');
  });

  it('shows a projection with versions 1 and 2 once, as version 2 with its number of versions', async () => {
    const requests = stubApi(
      serverRoutes('production', {
        projections: [projection({ description: 'The first' }), projection({ version: 2, description: 'The second', root: { name: 'Park', version: 2 } }), VAT_RATES],
        changeLogs: { 'Parks v1': [changeSet({ id: 1 })], 'Parks v2': [changeSet({ id: 2 }), changeSet({ id: 3 })] },
      }),
    );
    renderAt('/production/projections');
    expect((await table()).rows).toEqual([
      ['Parks v2\n2 versions', 'The second', 'Park v2', '2'],
      ['VAT Rates v1', '', 'VAT Rate v1', '0'],
    ]);
    expect(requests.filter(({ pathname }) => pathname.endsWith('/changelog')).map(({ search }) => search)).toEqual(['?projection=Parks&version=2', '?projection=VAT+Rates&version=1']);
  });

  it('opens the change sets of the latest version from a row', async () => {
    stubApi(serverRoutes('production', { projections: [projection(), projection({ version: 2 }), VAT_RATES], changeLogs: { 'Parks v2': [changeSet({ description: '2020 Parks' })] } }));
    renderAt('/production/projections');
    const link = await main().findByRole('link', { name: 'Parks v2' });
    expect(link.getAttribute('href')).toBe('/production/projections/Parks/v2');
    fireEvent.click(link);
    await waitFor(() => expect(location.pathname).toBe('/production/projections/Parks/v2'));
    expect(await screen.findByText('2020 Parks')).toBeTruthy();
  });

  it('opens a projection from any cell of its own row', async () => {
    stubApi(production());
    renderAt('/production/projections');
    await table();
    fireEvent.click(main().getByText('Holiday parks and their seasons'));
    await waitFor(() => expect(location.pathname).toBe('/production/projections/Parks/v1'));
  });

  it('opens the root entity from its name, and leaves the row alone for a click with a modifier key', async () => {
    stubApi(production());
    renderAt('/production/projections');
    await table();
    fireEvent.click(main().getByText('A function'), { metaKey: true });
    expect(location.pathname).toBe('/production/projections');
    fireEvent.click(main().getByRole('link', { name: 'VAT Rate v1' }));
    await waitFor(() => expect(location.pathname).toBe('/production/entities/VAT%20Rate/v1'));
  });

  it('offers no choice of versions when no projection has an older one', async () => {
    stubApi(production());
    renderAt('/production/projections');
    await table();
    expect(screen.queryByRole('checkbox')).toBeNull();
  });

  it('lists every version, newest first, when Latest versions only is cleared, and opens each at its own version', async () => {
    const requests = stubApi(
      serverRoutes('production', {
        projections: [projection({ description: 'The first' }), projection({ version: 2, description: 'The second', root: { name: 'Park', version: 2 } }), VAT_RATES],
        changeLogs: { 'Parks v1': [changeSet({ id: 1 })], 'Parks v2': [changeSet({ id: 2 }), changeSet({ id: 3 })] },
      }),
    );
    renderAt('/production/projections');
    await table();
    const latestOnly = screen.getByRole('checkbox', { name: 'Latest versions only' }) as HTMLInputElement;
    expect(latestOnly.checked).toBe(true);
    fireEvent.click(latestOnly);
    await waitFor(() => expect(location.search).toBe('?fby_versions=all'));
    await waitFor(async () =>
      expect((await table()).rows).toEqual([
        ['Parks v2', 'The second', 'Park v2', '2'],
        ['Parks v1', 'The first', 'Park v1', '1'],
        ['VAT Rates v1', '', 'VAT Rate v1', '0'],
      ]),
    );
    expect(main().getByRole('link', { name: 'Parks v1' }).getAttribute('href')).toBe('/production/projections/Parks/v1');
    expect(requests.filter(({ pathname }) => pathname.endsWith('/changelog')).map(({ search }) => search)).toContain('?projection=Parks&version=1');
    fireEvent.click(screen.getByRole('checkbox', { name: 'Latest versions only' }));
    await waitFor(() => expect(location.search).toBe(''));
    await waitFor(async () => expect((await table()).rows.map(([name]) => name)).toEqual(['Parks v2\n2 versions', 'VAT Rates v1']));
  });

  it('shows 25 projections to a page, and keeps the page and the page size in the address', async () => {
    const names = Array.from({ length: 30 }, (_, index) => `P${String(index + 1).padStart(2, '0')}`);
    stubApi(serverRoutes('production', { projections: names.map((name) => projection({ name })) }));
    renderAt('/production/projections');
    expect((await table()).rows.map(([name]) => name)).toEqual(names.slice(0, 25).map((name) => `${name} v1`));
    expect(document.querySelector('.pager')?.textContent).toBe('Page size1–25 of 30');
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    await waitFor(() => expect(location.search).toBe('?fby_page=2'));
    expect((await table()).rows.map(([name]) => name)).toEqual(names.slice(25).map((name) => `${name} v1`));
    fireEvent.change(screen.getByLabelText(/Page size/), { target: { value: '10' } });
    await waitFor(() => expect(location.search).toBe('?fby_page_size=10'));
    expect((await table()).rows).toHaveLength(10);
    fireEvent.change(screen.getByLabelText(/Page size/), { target: { value: '30' } });
    await waitFor(() => expect(location.search).toBe('?fby_page_size=30'));
    expect((await table()).rows).toHaveLength(30);
    expect(document.querySelector('.pager')?.textContent).toBe('Page size1–30 of 30');
    expect(['Previous page', 'Next page'].map((name) => (screen.getByRole('button', { name }) as HTMLButtonElement).disabled)).toEqual([true, true]);
  });

  it('keeps the paging control, with both steps disabled, when the projections fit on one page', async () => {
    stubApi(production());
    renderAt('/production/projections');
    const { rows } = await table();
    expect(document.querySelector('.pager')?.textContent).toBe(`Page size1–${rows.length} of ${rows.length}`);
    expect(['Previous page', 'Next page'].map((name) => (screen.getByRole('button', { name }) as HTMLButtonElement).disabled)).toEqual([true, true]);
  });

  it('encodes the name of a projection in its address', async () => {
    stubApi(production());
    renderAt('/production/projections');
    expect((await main().findByRole('link', { name: 'VAT Rates v1' })).getAttribute('href')).toBe('/production/projections/VAT%20Rates/v1');
  });

  it('shows the API error', async () => {
    stubApi({ '/servers/production/admin/projections': { status: 500, body: { error: 'Database unavailable' } } });
    renderAt('/production/projections');
    expect((await screen.findByRole('alert')).textContent).toBe('Error 500 Database unavailable');
  });

  it('shows the API error of a change log', async () => {
    stubApi({ ...production(), '/servers/production/api/changelog': { status: 500, body: { error: 'Database unavailable' } } });
    renderAt('/production/projections');
    expect((await screen.findByRole('alert')).textContent).toBe('Error 500 Database unavailable');
  });

  it('says when there are no projections', async () => {
    stubApi(serverRoutes('production'));
    renderAt('/production/projections');
    expect(await screen.findByText('No projections')).toBeTruthy();
  });
});
