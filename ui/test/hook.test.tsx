import { fireEvent, screen, waitFor, within } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { reset } from '../src/store';
import type { HookDeclaration, HookDelivery, HookStatus } from '../src/types';
import { type Routes, SERVERS, delivery, hook, hookStatus, mountUnder, pending, polling, projection, serverRoutes, stubApi } from './fixtures';
import { renderAt } from './render';

const AMENITIES = { name: 'Amenities', version: 1 };
const PARKS_V1 = { name: 'Parks', version: 1 };
const PARKS_V2 = { name: 'Parks', version: 2 };
const PARKS_DETAILED = { name: 'Parks (Detailed)', version: 3 };
const VAT_RATES = { name: 'VAT Rates', version: 1 };

const PROJECTIONS = [AMENITIES, PARKS_V1, PARKS_V2, PARKS_DETAILED, VAT_RATES].map((reference) => projection(reference));

const EVERY = hook({ name: 'httpbin/add-change-set/*', description: 'Tells httpbin about every new change set' });
const ONE = hook({ name: 'sns/commence-change-set/parks-detailed', event: 'COMMENCE_CHANGE_SET', projection: PARKS_DETAILED });
const DROPS = hook({ name: 'sns/drop-projection', event: 'DROP_PROJECTION' });

const GAVE_UP = { lastDelivered: null, pending: [pending({ attempts: 10, exhausted: true, lastAttempted: '2026-07-01T01:17:00.000Z' })] };
const FAILING = { lastDelivered: '2026-11-20T08:00:00.000Z', pending: [pending({ attempts: 3, scheduledFor: '2026-11-28T23:15:00.000Z', lastAttempted: '2026-11-28T23:14:00.000Z' })] };
const SCHEDULED = { lastDelivered: '2026-07-01T01:00:00.000Z', pending: [pending({ scheduledFor: '2027-01-01T00:00:00.000Z' })] };
const IDLE = { lastDelivered: '2026-11-28T08:23:00.000Z', pending: [] };

const GAVE_UP_CELLS = ['Failed', '', 'Jul 1, 2026, 1:17 AM', 'Failed (10/10)'];
const FAILING_CELLS = ['Failing', 'Nov 28, 2026, 11:15 PM', 'Nov 28, 2026, 11:14 PM', 'Failing (3/10)'];
const SCHEDULED_CELLS = [undefined, 'Jan 1, 2027, 12:00 AM', 'Jul 1, 2026, 1:00 AM', 'Pending'];
const IDLE_CELLS = [undefined, '', 'Nov 28, 2026, 8:23 AM', 'OK'];

const POLLED = 'Last polled Jul 1, 2026, 12:59:30 AM';
const LOGS = 'See Filby Production server logs for more details.';

const EVERY_STATUS = hookStatus(EVERY, [delivery({ projection: PARKS_V1, ...IDLE }), delivery({ projection: PARKS_V2, ...SCHEDULED }), delivery({ projection: PARKS_DETAILED, ...FAILING }), delivery({ projection: VAT_RATES, ...GAVE_UP })]);
const ONE_STATUS = hookStatus(ONE, [delivery({ projection: PARKS_DETAILED, ...SCHEDULED })]);

const EVERY_PATH = '/production/hooks/httpbin%2Fadd-change-set%2F*';
const ONE_PATH = '/production/hooks/sns%2Fcommence-change-set%2Fparks-detailed';

function production(status: HookStatus[] = [EVERY_STATUS, ONE_STATUS], hooks: HookDeclaration[] = [EVERY, ONE]): Routes {
  return serverRoutes('production', { projections: PROJECTIONS, hooks, status });
}

function main() {
  return within(screen.getByRole('main'));
}

async function notifications() {
  const found = within(await main().findByRole('region', { name: 'Notifications' })).getByRole('table');
  return {
    headers: within(found)
      .getAllByRole('columnheader')
      .map((th) => th.textContent),
    rows: Array.from(found.querySelectorAll('tbody tr')).map((row) => [row.querySelector('[role=img]')?.getAttribute('aria-label') ?? undefined, ...Array.from(row.querySelectorAll('td')).map((td) => (td.querySelector('.exact') ?? td).textContent)]),
  };
}

async function indexRows() {
  const found = await main().findByRole('table');
  return Array.from(found.querySelectorAll('tbody tr')).map((row) => [row.querySelector('[role=img]')?.getAttribute('aria-label') ?? undefined, ...Array.from(row.querySelectorAll('td')).map((td) => (td.querySelector('.exact') ?? td).textContent)]);
}

function facts() {
  return Array.from(screen.getByRole('main').querySelectorAll('dt')).map((term) => [term.textContent, term.nextElementSibling?.textContent]);
}

function hookRequests(requests: URL[]) {
  return requests.map(({ pathname }) => pathname).filter((pathname) => pathname.includes('/hooks/'));
}

function line() {
  return screen.getByRole('main').querySelector('p.logs')?.textContent;
}

describe('Hook', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-07-01T01:00:30.000Z'), toFake: ['Date'] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows a loading state', () => {
    stubApi(production());
    renderAt(EVERY_PATH);
    expect(main().getByText('Loading…')).toBeTruthy();
  });

  it("has the hook's name as its title and its description beneath, under a trail that leads back to the hooks", async () => {
    stubApi(production());
    renderAt(EVERY_PATH);
    await notifications();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('httpbin/add-change-set/*');
    expect(main().getByText('Tells httpbin about every new change set')).toBeTruthy();
    const trail = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(trail.textContent).toBe('ProductionHookshttpbin/add-change-set/*');
    expect(within(trail).getByRole('link', { name: 'Hooks' }).getAttribute('href')).toBe('/production/hooks');
    expect(main().queryByRole('tablist')).toBeNull();
  });

  it('shows its event, and shows what it covers in the notifications table', async () => {
    stubApi(production());
    renderAt(EVERY_PATH);
    await notifications();
    expect(facts()).toEqual([['Event', 'ADD_CHANGE_SET']]);
  });

  it('has one delivery row for the projection a restricted hook covers', async () => {
    stubApi(production());
    renderAt(ONE_PATH);
    expect(await notifications()).toEqual({
      headers: ['', 'Projection', 'Scheduled', 'Last attempt', 'Status'],
      rows: [[undefined, '', 'Parks (Detailed) v3', 'Jan 1, 2027, 12:00 AM', 'Jul 1, 2026, 1:00 AM', 'Pending']],
    });
  });

  it('has a delivery row for every version of every projection on the server when the hook covers every projection, the worst first, including those it has not notified', async () => {
    stubApi(production());
    renderAt(EVERY_PATH);
    expect(await notifications()).toEqual({
      headers: ['', 'Projection', 'Scheduled', 'Last attempt', 'Status'],
      rows: [
        ['Failed', '', 'VAT Rates v1', '', 'Jul 1, 2026, 1:17 AM', 'Failed (10/10)'],
        ['Failing', '', 'Parks (Detailed) v3', 'Nov 28, 2026, 11:15 PM', 'Nov 28, 2026, 11:14 PM', 'Failing (3/10)'],
        [undefined, '', 'Amenities v1', '', '', 'OK'],
        [undefined, '', 'Parks v1', '', 'Nov 28, 2026, 8:23 AM', 'OK'],
        [undefined, '', 'Parks v2', 'Jan 1, 2027, 12:00 AM', 'Jul 1, 2026, 1:00 AM', 'Pending'],
      ],
    });
  });

  it('links each delivery to its projection at that version', async () => {
    stubApi(production());
    renderAt(EVERY_PATH);
    const found = within(await main().findByRole('region', { name: 'Notifications' }));
    expect(found.getAllByRole('link').map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
      ['VAT Rates v1', '/production/projections/VAT%20Rates/v1'],
      ['Parks (Detailed) v3', '/production/projections/Parks%20(Detailed)/v3'],
      ['Amenities v1', '/production/projections/Amenities/v1'],
      ['Parks v1', '/production/projections/Parks/v1'],
      ['Parks v2', '/production/projections/Parks/v2'],
    ]);
  });

  it('shows each of the four delivery states with the text and mark the hooks index shows', async () => {
    const states: [string, Partial<HookDelivery>][] = [
      ['a', GAVE_UP],
      ['b', FAILING],
      ['c', SCHEDULED],
      ['d', IDLE],
    ];
    const hooks = states.map(([name]) => hook({ name, projection: PARKS_V1 }));
    const status = states.map(([, state], index) => hookStatus(hooks[index], [delivery({ projection: PARKS_V1, ...state })]));
    stubApi(serverRoutes('production', { projections: PROJECTIONS, hooks, status }));
    const { unmount } = renderAt('/production/hooks');
    const index = (await indexRows()).map(([mark, , , , , scheduled, attempted, state]) => [mark, scheduled, attempted, state]);
    unmount();
    reset();

    const everywhere = hookStatus(EVERY, [delivery({ projection: AMENITIES, ...GAVE_UP }), delivery({ projection: PARKS_V1, ...FAILING }), delivery({ projection: PARKS_V2, ...SCHEDULED }), delivery({ projection: PARKS_DETAILED, ...IDLE })]);
    stubApi(production([everywhere], [EVERY]));
    renderAt(EVERY_PATH);
    const page = (await notifications()).rows.slice(0, 4).map(([mark, , , scheduled, attempted, state]) => [mark, scheduled, attempted, state]);

    expect(page).toEqual([GAVE_UP_CELLS, FAILING_CELLS, SCHEDULED_CELLS, IDLE_CELLS]);
    expect(page).toEqual(index);
    const found = within(main().getByRole('region', { name: 'Notifications' }));
    expect(found.getAllByRole('row').map((row) => row.className)).toEqual(['', 'gave-up', 'failing', '', '', '']);
    expect(found.getByRole('img', { name: 'Failed' }).className).toBe('warning gave-up');
    expect(found.getByRole('img', { name: 'Failing' }).className).toBe('warning failing');
    expect(found.getAllByRole('img')).toHaveLength(2);
  });

  it('says when the handler is missing for a delivery that has failed', async () => {
    stubApi(production([hookStatus(ONE, [delivery({ projection: PARKS_DETAILED, ...GAVE_UP })], 0)], [ONE]));
    renderAt(ONE_PATH);
    expect((await notifications()).rows).toEqual([['Failed', '', 'Parks (Detailed) v3', '', 'Jul 1, 2026, 1:17 AM', 'Failed (10/10)Missing handler']]);
  });

  it('says when the server last polled, and points to its logs while a delivery is failing', async () => {
    stubApi(production([hookStatus(EVERY, [delivery({ projection: PARKS_V1, ...FAILING })])], [EVERY]));
    renderAt(EVERY_PATH);
    await notifications();
    expect(line()).toBe(`${POLLED}. ${LOGS}`);
  });

  it('points to the logs of the server while a delivery has failed', async () => {
    stubApi(production([hookStatus(EVERY, [delivery({ projection: PARKS_V1, ...GAVE_UP })])], [EVERY]));
    renderAt(EVERY_PATH);
    await notifications();
    expect(line()).toBe(`${POLLED}. ${LOGS}`);
  });

  it('does not mention the logs while every delivery is working', async () => {
    stubApi(production([hookStatus(EVERY, [delivery({ projection: PARKS_V1, ...IDLE }), delivery({ projection: PARKS_V2, ...SCHEDULED })])], [EVERY]));
    renderAt(EVERY_PATH);
    expect((await notifications()).rows.map(([mark]) => mark)).toEqual([undefined, undefined, undefined, undefined, undefined]);
    expect(line()).toBe(POLLED);
  });

  it('shows a delivery to a projection that is no longer on the server, as text, so that the page shows the trouble the hooks index shows', async () => {
    const dropped = { name: 'Seasons', version: 1 };
    stubApi(production([hookStatus(DROPS, [delivery({ projection: dropped, ...FAILING }), delivery({ projection: PARKS_V1, ...IDLE })])], [DROPS]));
    const { unmount } = renderAt('/production/hooks');
    expect((await indexRows()).map(([mark, , name]) => [mark, name])).toEqual([['Failing', 'sns/drop-projection']]);
    unmount();
    renderAt('/production/hooks/sns%2Fdrop-projection');
    const { rows } = await notifications();
    expect(rows.map(([mark, , name]) => [mark, name])).toEqual([
      ['Failing', 'Seasons v1'],
      [undefined, 'Amenities v1'],
      [undefined, 'Parks v1'],
      [undefined, 'Parks v2'],
      [undefined, 'Parks (Detailed) v3'],
      [undefined, 'VAT Rates v1'],
    ]);
    const found = within(main().getByRole('region', { name: 'Notifications' }));
    expect(found.queryByRole('link', { name: 'Seasons' })).toBeNull();
    expect(line()).toBe(`${POLLED}. ${LOGS}`);
  });

  it('reads the declaration with the name encoded as one path segment', async () => {
    const requests = stubApi(production());
    renderAt(EVERY_PATH);
    await notifications();
    expect(hookRequests(requests)).toEqual(['/servers/production/admin/hooks/httpbin%2Fadd-change-set%2F*']);
  });

  it('reads the status again each time it opens, so its rows and the last poll come from the same moment', async () => {
    let served = { hooks: [hookStatus(EVERY, [delivery({ projection: PARKS_V1, ...IDLE })])], notifications: { instance: polling() } };
    const requests = stubApi({ ...production([], [EVERY]), '/servers/production/admin/status': () => ({ body: served }) });
    renderAt('/production/hooks');
    expect((await indexRows()).map(([mark]) => mark)).toEqual([undefined]);
    served = { hooks: [hookStatus(EVERY, [delivery({ projection: PARKS_V1, ...FAILING })])], notifications: { instance: polling({ lastSuccessfulPollAt: '2026-07-01T01:00:20.000Z' }) } };
    fireEvent.click(main().getByRole('link', { name: 'httpbin/add-change-set/*' }));
    expect((await notifications()).rows[0]?.slice(0, 3)).toEqual(['Failing', '', 'Parks v1']);
    expect(line()).toBe(`Last polled Jul 1, 2026, 1:00:20 AM. ${LOGS}`);
    expect(requests.filter(({ pathname }) => pathname === '/servers/production/admin/status')).toHaveLength(2);
  });

  it('reads the status again when Refresh is pressed', async () => {
    let served = { hooks: [hookStatus(EVERY, [delivery({ projection: PARKS_V1, ...IDLE })])], notifications: { instance: polling() } };
    const requests = stubApi({ ...production([], [EVERY]), '/servers/production/admin/status': () => ({ body: served }) });
    renderAt(EVERY_PATH);
    expect((await notifications()).rows.map(([mark]) => mark)).not.toContain('Failing');
    served = { hooks: [hookStatus(EVERY, [delivery({ projection: PARKS_V1, ...FAILING })])], notifications: { instance: polling() } };
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => expect(main().getByRole('img', { name: 'Failing' })).toBeTruthy());
    expect(requests.filter(({ pathname }) => pathname === '/servers/production/admin/status')).toHaveLength(2);
  });

  it('opens a hook whose name has / and * in it from its link on the hooks index', async () => {
    const requests = stubApi(production());
    renderAt('/production/hooks');
    const link = await main().findByRole('link', { name: 'httpbin/add-change-set/*' });
    expect(link.getAttribute('href')).toBe(EVERY_PATH);
    fireEvent.click(link);
    await waitFor(() => expect(location.pathname).toBe(EVERY_PATH));
    expect((await notifications()).rows).toHaveLength(5);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('httpbin/add-change-set/*');
    expect(hookRequests(requests)).toEqual(['/servers/production/admin/hooks/httpbin%2Fadd-change-set%2F*']);
  });

  it('opens a hook whose name has / and * in it from its address, as a reload does', async () => {
    stubApi(production());
    renderAt(EVERY_PATH);
    expect((await notifications()).rows).toHaveLength(5);
    expect(location.pathname).toBe(EVERY_PATH);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('httpbin/add-change-set/*');
    const menu = within(screen.getByRole('complementary')).getByRole('link', { current: 'page' });
    expect(menu.getAttribute('href')).toBe('/production/hooks');
  });

  it('does not take an address with the name in several segments for a hook', async () => {
    stubApi(production());
    renderAt('/production/hooks/httpbin/add-change-set/*');
    expect((await screen.findByRole('alert')).textContent).toBe('Error 404 No screen for /production/hooks/httpbin/add-change-set/*');
  });

  it('reads the hook from the server in the address', async () => {
    const requests = stubApi({ ...production(), ...serverRoutes('staging', { projections: [projection(VAT_RATES)], hooks: [EVERY] }) });
    renderAt('/staging/hooks/httpbin%2Fadd-change-set%2F*');
    expect((await notifications()).rows).toEqual([[undefined, '', 'VAT Rates v1', '', '', 'OK']]);
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' }).textContent).toBe('StagingHookshttpbin/add-change-set/*');
    expect(main().queryByText(/server logs/)).toBeNull();
    expect(hookRequests(requests)).toEqual(['/servers/staging/admin/hooks/httpbin%2Fadd-change-set%2F*']);
  });

  it('requests the hook and links every page under a base path', async () => {
    mountUnder('/filby/');
    const requests = stubApi({ '/filby/config.json': { body: { servers: SERVERS } }, ...serverRoutes('production', { projections: PROJECTIONS, hooks: [ONE], status: [ONE_STATUS] }, '/filby') });
    renderAt('/filby/production/hooks');
    const link = await main().findByRole('link', { name: 'sns/commence-change-set/parks-detailed' });
    expect(link.getAttribute('href')).toBe('/filby/production/hooks/sns%2Fcommence-change-set%2Fparks-detailed');
    fireEvent.click(link);
    await waitFor(() => expect(location.pathname).toBe('/filby/production/hooks/sns%2Fcommence-change-set%2Fparks-detailed'));
    await notifications();
    expect(main().getAllByRole('link', { name: 'Parks (Detailed) v3' }).map((found) => found.getAttribute('href'))).toEqual(['/filby/production/projections/Parks%20(Detailed)/v3']);
    expect(within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getByRole('link', { name: 'Hooks' }).getAttribute('href')).toBe('/filby/production/hooks');
    expect(hookRequests(requests)).toEqual(['/filby/servers/production/admin/hooks/sns%2Fcommence-change-set%2Fparks-detailed']);
    expect(requests.map(({ pathname }) => pathname).filter((pathname) => !pathname.startsWith('/filby/'))).toEqual([]);
  });

  it('goes back to the hooks with Escape', async () => {
    stubApi(production());
    renderAt(ONE_PATH);
    await notifications();
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(location.pathname).toBe('/production/hooks'));
  });

  it('shows the API error for a hook that does not exist', async () => {
    stubApi({ ...production(), '/servers/production/admin/hooks/sns%2Fmissing': { status: 404, body: { error: "Hook 'sns/missing' does not exist" } } });
    renderAt('/production/hooks/sns%2Fmissing');
    expect((await screen.findByRole('alert')).textContent).toBe("Error 404 Hook 'sns/missing' does not exist");
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('sns/missing');
    expect(main().queryByRole('table')).toBeNull();
  });
});
