import { fireEvent, screen, waitFor, within } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type Routes, SERVERS, delivery, entity, enumeration, hook, hookStatus, pending, polling, projection, serverRoutes, stubApi } from './fixtures';
import { renderAt } from './render';

const WORKING = hook({ name: 'slack/add-projection', event: 'ADD_PROJECTION' });
const TROUBLED = hook({ name: 'sns/add-change-set/*' });

function production(troubled = pending({ attempts: 3, lastAttempted: '2026-07-01T01:17:00.000Z' }), instance = polling()): Routes {
  return serverRoutes('production', {
    polling: instance,
    projections: [projection(), projection({ version: 2 }), projection({ name: 'VAT Rates', root: { name: 'VAT Rate', version: 1 } })],
    entities: [entity(), entity({ name: 'Park Season' }), entity({ name: 'VAT Rate' })],
    enums: [enumeration()],
    hooks: [WORKING, TROUBLED],
    status: [hookStatus(WORKING, [delivery()]), hookStatus(TROUBLED, [delivery({ pending: [troubled] })])],
  });
}

function staging(): Routes {
  return serverRoutes('staging', { projections: [projection()], entities: [entity()], enums: [], hooks: [WORKING] });
}

function menu() {
  return within(screen.getByRole('complementary'));
}

function servers() {
  return menu()
    .getAllByRole('button')
    .map((button) => [button.querySelector(':scope > span:not(.icon):not(.sr-only)')?.textContent, button.getAttribute('aria-expanded')]);
}

async function kinds(server: string) {
  const list = await menu().findByRole('list', { name: server });
  await waitFor(() => expect(list.querySelector('.count')).toBeTruthy());
  return within(list)
    .getAllByRole('link')
    .map((link) => ({ label: link.querySelector('span')?.textContent, count: link.querySelector('.count')?.textContent, warning: link.querySelector('[role=img]')?.getAttribute('aria-label') ?? undefined, href: link.getAttribute('href') }));
}

async function marker() {
  return (await menu().findByRole('img', { name: 'A hook needs attention' })).className;
}

describe('Menu', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-07-01T01:00:30.000Z'), toFake: ['Date'] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('lists each server by name, and the four kinds of the server on screen with their counts', async () => {
    stubApi({ ...production(pending()), ...staging() });
    renderAt('/production/entities');
    expect(await kinds('Production')).toEqual([
      { label: 'Projections', count: '2', warning: undefined, href: '/production/projections' },
      { label: 'Entities', count: '3', warning: undefined, href: '/production/entities' },
      { label: 'Enums', count: '1', warning: undefined, href: '/production/enums' },
      { label: 'Hooks', count: '2', warning: undefined, href: '/production/hooks' },
    ]);
    expect(servers()).toEqual([
      ['Production', 'true'],
      ['Staging', 'false'],
    ]);
    expect(menu().queryByRole('list', { name: 'Staging' })).toBeNull();
  });

  it('replaces the Hooks count with a red marker while a hook is failing, for that server only', async () => {
    stubApi({ ...production(), ...staging() });
    renderAt('/production/projections');
    fireEvent.click(await menu().findByRole('button', { name: 'Staging' }));
    await waitFor(async () => expect((await kinds('Production')).at(-1)).toEqual({ label: 'Hooks', count: undefined, warning: 'A hook needs attention', href: '/production/hooks' }));
    expect((await kinds('Staging')).at(-1)).toEqual({ label: 'Hooks', count: '1', warning: undefined, href: '/staging/hooks' });
    expect(await marker()).toBe('marker red');
  });

  it('shows the red marker while a hook has failed', async () => {
    stubApi({ ...production(pending({ attempts: 10, exhausted: true })), ...staging() });
    renderAt('/production/projections');
    expect(await marker()).toBe('marker red');
  });

  it('shows the same red marker while the worst hook is overdue', async () => {
    stubApi({ ...production(pending({ scheduledFor: '2026-07-01T00:58:00.000Z' })), ...staging() });
    renderAt('/production/projections');
    expect(await marker()).toBe('marker red');
  });

  it('shows the red marker while a hook was due at the last failed poll', async () => {
    const instance = polling({ failuresSinceLastSuccess: 1, lastError: { at: '2026-07-01T01:00:10.000Z', message: 'canceling statement due to statement timeout' } });
    stubApi({ ...production(pending(), instance), ...staging() });
    renderAt('/production/projections');
    expect(await marker()).toBe('marker red');
  });

  it('shows the red marker on the icon of a server with a hook that needs attention, whether or not the server is open', async () => {
    stubApi({ ...production(), ...staging() });
    renderAt('/staging/projections');
    const closed = await menu().findByRole('button', { name: 'Production A hook needs attention' });
    expect(closed.getAttribute('aria-expanded')).toBe('false');
    expect(closed.querySelector('.icon .marker')?.className).toBe('marker red');
    expect(menu().getByRole('button', { name: 'Staging' }).querySelector('.marker')).toBeNull();
    fireEvent.click(closed);
    await waitFor(() => expect(closed.getAttribute('aria-expanded')).toBe('true'));
    expect(closed.querySelector('.icon .marker')?.className).toBe('marker red');
  });

  it('shows no marker on a server whose hooks are working', async () => {
    stubApi({ ...production(pending()), ...staging() });
    renderAt('/production/projections');
    await kinds('Production');
    expect(screen.getByRole('complementary').querySelector('.marker')).toBeNull();
  });

  it('opens and closes a server', async () => {
    stubApi({ ...production(), ...staging() });
    renderAt('/production/projections');
    fireEvent.click(await menu().findByRole('button', { name: 'Staging' }));
    expect((await kinds('Staging')).map(({ label, count }) => [label, count])).toEqual([
      ['Projections', '1'],
      ['Entities', '1'],
      ['Enums', '0'],
      ['Hooks', '1'],
    ]);
    fireEvent.click(menu().getByRole('button', { name: /^Production/ }));
    expect(servers()).toEqual([
      ['Production', 'false'],
      ['Staging', 'true'],
    ]);
    expect(menu().queryByRole('list', { name: 'Production' })).toBeNull();
  });

  it('opens an index page on another server, which stays open', async () => {
    stubApi({ ...production(), ...staging() });
    renderAt('/production/projections');
    fireEvent.click(await menu().findByRole('button', { name: 'Staging' }));
    fireEvent.click(within(await menu().findByRole('list', { name: 'Staging' })).getByText('Entities'));
    await waitFor(() => expect(location.pathname).toBe('/staging/entities'));
    expect(await screen.findByRole('heading', { name: 'Entities' })).toBeTruthy();
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' }).textContent).toBe('Staging');
    expect(servers()).toEqual([
      ['Production', 'true'],
      ['Staging', 'true'],
    ]);
  });

  it('marks the kind on screen, on the page of a thing as on its index', async () => {
    stubApi({ ...production(), ...staging() });
    renderAt('/production/projections/Parks/v2');
    const list = await menu().findByRole('list', { name: 'Production' });
    expect(
      within(list)
        .getAllByRole('link')
        .map((link) => link.getAttribute('aria-current')),
    ).toEqual(['page', null, null, null]);
  });

  it('opens the first server at /', async () => {
    stubApi({ ...production(), ...staging() });
    renderAt('/');
    expect((await kinds('Production'))[0]).toMatchObject({ label: 'Projections', count: '2' });
    expect(menu().getByRole('link', { current: 'page' }).getAttribute('href')).toBe('/production/projections');
  });

  it('leaves the time zone the dates are shown in to the foot of the page', async () => {
    stubApi({ ...production(), ...staging() });
    renderAt('/production/projections');
    expect((await screen.findByRole('contentinfo')).textContent).toBe('Times are shown in UTC');
    expect(menu().queryByText('Times are shown in UTC')).toBeNull();
  });

  it('shows the kinds without counts when the server cannot be read', async () => {
    stubApi({ '/servers/production/admin/projections': { status: 500, body: { error: 'Database unavailable' } } });
    renderAt('/production/projections');
    expect((await screen.findByRole('alert')).textContent).toBe('Error 500 Database unavailable');
    const list = menu().getByRole('list', { name: 'Production' });
    expect(
      within(list)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual(['Projections', 'Entities', 'Enums', 'Hooks']);
  });

  it('never shows an address or a header from the server list', async () => {
    const servers = SERVERS.map((server) => ({ ...server, url: `https://reference-data.${server.id}.internal.example.co.uk:8443`, headers: { Authorization: `Bearer ${server.id}-secret` } }));
    stubApi({ '/config.json': { body: { servers } }, ...production(), ...staging() });
    renderAt('/production/hooks');
    fireEvent.click(await menu().findByRole('button', { name: 'Staging' }));
    await kinds('Production');
    await kinds('Staging');
    await screen.findByRole('table');
    expect(document.documentElement.outerHTML).not.toMatch(/reference-data|8443|Bearer|secret|Authorization/);
  });

  it('shows the error when the servers cannot be listed', async () => {
    stubApi({ '/config.json': { status: 502, body: { error: 'Bad Gateway' } } });
    renderAt('/production/projections');
    expect((await screen.findByRole('alert')).textContent).toBe('Error 502 Bad Gateway');
    expect(menu().queryAllByRole('button')).toEqual([]);
  });

  describe('with servers that have an environment', () => {
    const PARKS = [
      { id: 'park-db-staging', name: 'Park DB (staging)', service: 'Park DB', environment: 'staging' },
      { id: 'prices', name: 'Prices' },
      { id: 'park-db-production', name: 'Park DB (production)', service: 'Park DB', environment: 'production' },
      { id: 'offers-live', name: 'Offers (live)', service: 'Offers', environment: 'live' },
    ];

    function routes(): Routes {
      const each = PARKS.map(({ id }) => serverRoutes(id, { projections: [projection()], entities: [entity()], enums: [], hooks: [WORKING] }));
      return Object.assign({ '/config.json': { body: { servers: PARKS } } }, ...each);
    }

    it('groups them under their name, where each is a row named by its environment, and leaves a server without one as a row of its own', async () => {
      stubApi(routes());
      renderAt('/park-db-production/entities');
      await kinds('production');
      const blocks = [...(menu().getByRole('navigation', { name: 'Servers' }).children as HTMLCollectionOf<HTMLElement>)].map((block) => [block.getAttribute('aria-label'), block.querySelector('h2')?.textContent, ...within(block).getAllByRole('button').map((button) => button.querySelector(':scope > span:not(.icon):not(.sr-only)')?.textContent)]);
      expect(blocks).toEqual([
        ['Park DB', 'Park DB', 'staging', 'production'],
        [null, undefined, 'Prices'],
        ['Offers', 'Offers', 'live'],
      ]);
    });

    it('starts the breadcrumb with the name and then the environment', async () => {
      stubApi(routes());
      renderAt('/park-db-production/entities');
      await kinds('production');
      expect([...screen.getByRole('navigation', { name: 'Breadcrumb' }).querySelectorAll(':scope > span')].map((crumb) => crumb.textContent)).toEqual(['Park DB', 'production']);
    });
  });
});
