import { fireEvent, screen, waitFor, within } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';

import { reset } from '../src/store';
import type { HookDeclaration, HookDelivery, HookStatus } from '../src/types';
import { type Routes, SERVERS, delivery, hook, hookStatus, mountUnder, pending, projection, serverRoutes, stubApi } from './fixtures';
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

const GAVE_UP_CELLS = ['Gave up', 'Never', 'Gave up after 10 attemptsDue Jul 1, 2026, 1:00 AM. Last tried Jul 1, 2026, 1:17 AM.'];
const FAILING_CELLS = ['Failing', 'Nov 20, 2026, 8:00 AM', 'Failing, 3 attempts so farLast tried Nov 28, 2026, 11:14 PM. Next attempt Nov 28, 2026, 11:15 PM.'];
const SCHEDULED_CELLS = [undefined, 'Jul 1, 2026, 1:00 AM', 'Scheduled for Jan 1, 2027, 12:00 AM'];
const IDLE_CELLS = [undefined, 'Nov 28, 2026, 8:23 AM', 'Nothing waiting'];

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

async function deliveries() {
  const found = within(await main().findByRole('region', { name: 'Deliveries' })).getByRole('table');
  return {
    headers: within(found)
      .getAllByRole('columnheader')
      .map((th) => th.textContent),
    rows: Array.from(found.querySelectorAll('tbody tr')).map((row) => [row.querySelector('[role=img]')?.getAttribute('aria-label') ?? undefined, ...Array.from(row.querySelectorAll('td')).map((td) => td.textContent)]),
  };
}

async function indexRows() {
  const found = await main().findByRole('table');
  return Array.from(found.querySelectorAll('tbody tr')).map((row) => [row.querySelector('[role=img]')?.getAttribute('aria-label') ?? undefined, ...Array.from(row.querySelectorAll('td')).map((td) => td.textContent)]);
}

function facts() {
  return Array.from(screen.getByRole('main').querySelectorAll('dt')).map((term) => [term.textContent, term.nextElementSibling?.textContent]);
}

function hookRequests(requests: URL[]) {
  return requests.map(({ pathname }) => pathname).filter((pathname) => pathname.includes('/hooks/'));
}

describe('Hook', () => {
  it('shows a loading state', () => {
    stubApi(production());
    renderAt(EVERY_PATH);
    expect(main().getByText('Loading…')).toBeTruthy();
  });

  it("has the hook's name as its title and its description beneath, under a trail that leads back to the hooks", async () => {
    stubApi(production());
    renderAt(EVERY_PATH);
    await deliveries();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('httpbin/add-change-set/*');
    expect(main().getByText('Tells httpbin about every new change set')).toBeTruthy();
    const trail = screen.getByRole('navigation', { name: 'Breadcrumb' });
    expect(trail.textContent).toBe('ProductionHookshttpbin/add-change-set/*');
    expect(within(trail).getByRole('link', { name: 'Hooks' }).getAttribute('href')).toBe('/production/hooks');
    expect(main().queryByRole('tablist')).toBeNull();
  });

  it('shows its event, and says that it covers every projection', async () => {
    stubApi(production());
    renderAt(EVERY_PATH);
    await deliveries();
    expect(facts()).toEqual([
      ['Event', 'ADD_CHANGE_SET'],
      ['Covers', 'Every projection'],
    ]);
  });

  it('shows its event and the one projection it covers, as a link to that version of the projection', async () => {
    stubApi(production());
    renderAt(ONE_PATH);
    await deliveries();
    expect(facts()).toEqual([
      ['Event', 'COMMENCE_CHANGE_SET'],
      ['Covers', 'Parks (Detailed) v3'],
    ]);
    const covers = main().getByText('Covers').nextElementSibling as HTMLElement;
    expect(within(covers).getByRole('link', { name: 'Parks (Detailed)' }).getAttribute('href')).toBe('/production/projections/Parks%20(Detailed)/v3');
  });

  it('has one delivery row for the projection a restricted hook covers', async () => {
    stubApi(production());
    renderAt(ONE_PATH);
    expect(await deliveries()).toEqual({
      headers: ['', 'Projection', 'Last success', 'Status'],
      rows: [[undefined, '', 'Parks (Detailed) v3', 'Jul 1, 2026, 1:00 AM', 'Scheduled for Jan 1, 2027, 12:00 AM']],
    });
  });

  it('has a delivery row for every version of every projection on the server when the hook covers every projection, the worst first, including those it has not notified', async () => {
    stubApi(production());
    renderAt(EVERY_PATH);
    expect(await deliveries()).toEqual({
      headers: ['', 'Projection', 'Last success', 'Status'],
      rows: [
        ['Gave up', '', 'VAT Rates v1', 'Never', 'Gave up after 10 attemptsDue Jul 1, 2026, 1:00 AM. Last tried Jul 1, 2026, 1:17 AM.'],
        ['Failing', '', 'Parks (Detailed) v3', 'Nov 20, 2026, 8:00 AM', 'Failing, 3 attempts so farLast tried Nov 28, 2026, 11:14 PM. Next attempt Nov 28, 2026, 11:15 PM.'],
        [undefined, '', 'Amenities v1', 'Never', 'Nothing waiting'],
        [undefined, '', 'Parks v1', 'Nov 28, 2026, 8:23 AM', 'Nothing waiting'],
        [undefined, '', 'Parks v2', 'Jul 1, 2026, 1:00 AM', 'Scheduled for Jan 1, 2027, 12:00 AM'],
      ],
    });
  });

  it('links each delivery to its projection at that version', async () => {
    stubApi(production());
    renderAt(EVERY_PATH);
    const found = within(await main().findByRole('region', { name: 'Deliveries' }));
    expect(found.getAllByRole('link').map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
      ['VAT Rates', '/production/projections/VAT%20Rates/v1'],
      ['Parks (Detailed)', '/production/projections/Parks%20(Detailed)/v3'],
      ['Amenities', '/production/projections/Amenities/v1'],
      ['Parks', '/production/projections/Parks/v1'],
      ['Parks', '/production/projections/Parks/v2'],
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
    const index = (await indexRows()).map(([mark, , , , , lastSuccess, state]) => [mark, lastSuccess, state]);
    unmount();
    reset();

    const everywhere = hookStatus(EVERY, [delivery({ projection: AMENITIES, ...GAVE_UP }), delivery({ projection: PARKS_V1, ...FAILING }), delivery({ projection: PARKS_V2, ...SCHEDULED }), delivery({ projection: PARKS_DETAILED, ...IDLE })]);
    stubApi(production([everywhere], [EVERY]));
    renderAt(EVERY_PATH);
    const page = (await deliveries()).rows.slice(0, 4).map(([mark, , , lastSuccess, state]) => [mark, lastSuccess, state]);

    expect(page).toEqual([GAVE_UP_CELLS, FAILING_CELLS, SCHEDULED_CELLS, IDLE_CELLS]);
    expect(page).toEqual(index);
    const found = within(main().getByRole('region', { name: 'Deliveries' }));
    expect(found.getAllByRole('row').map((row) => row.className)).toEqual(['', 'gave-up', 'failing', '', '', '']);
    expect(found.getByRole('img', { name: 'Gave up' }).className).toBe('warning gave-up');
    expect(found.getByRole('img', { name: 'Failing' }).className).toBe('warning failing');
    expect(found.getAllByRole('img')).toHaveLength(2);
  });

  it('says when no handler is subscribed for a delivery that is failing', async () => {
    stubApi(production([hookStatus(ONE, [delivery({ projection: PARKS_DETAILED, ...GAVE_UP })], 0)], [ONE]));
    renderAt(ONE_PATH);
    expect((await deliveries()).rows).toEqual([['Gave up', '', 'Parks (Detailed) v3', 'Never', 'Gave up after 10 attemptsDue Jul 1, 2026, 1:00 AM. Last tried Jul 1, 2026, 1:17 AM.No handler is subscribed on the instance that answered.']]);
  });

  it('points to the error logs of the server while a delivery is failing', async () => {
    stubApi(production([hookStatus(EVERY, [delivery({ projection: PARKS_V1, ...FAILING })])], [EVERY]));
    renderAt(EVERY_PATH);
    await deliveries();
    expect(main().getByText('Please see the Filby Production error logs for more details.')).toBeTruthy();
  });

  it('points to the error logs of the server while a delivery has given up', async () => {
    stubApi(production([hookStatus(EVERY, [delivery({ projection: PARKS_V1, ...GAVE_UP })])], [EVERY]));
    renderAt(EVERY_PATH);
    await deliveries();
    expect(main().getByText('Please see the Filby Production error logs for more details.')).toBeTruthy();
  });

  it('does not mention the error logs while every delivery is working', async () => {
    stubApi(production([hookStatus(EVERY, [delivery({ projection: PARKS_V1, ...IDLE }), delivery({ projection: PARKS_V2, ...SCHEDULED })])], [EVERY]));
    renderAt(EVERY_PATH);
    expect((await deliveries()).rows.map(([mark]) => mark)).toEqual([undefined, undefined, undefined, undefined, undefined]);
    expect(main().queryByText(/error logs/)).toBeNull();
  });

  it('shows a delivery to a projection that is no longer on the server, as text, so that the page shows the trouble the hooks index shows', async () => {
    const dropped = { name: 'Seasons', version: 1 };
    stubApi(production([hookStatus(DROPS, [delivery({ projection: dropped, ...FAILING }), delivery({ projection: PARKS_V1, ...IDLE })])], [DROPS]));
    const { unmount } = renderAt('/production/hooks');
    expect((await indexRows()).map(([mark, , name]) => [mark, name])).toEqual([['Failing', 'sns/drop-projection']]);
    unmount();
    renderAt('/production/hooks/sns%2Fdrop-projection');
    const { rows } = await deliveries();
    expect(rows.map(([mark, , name]) => [mark, name])).toEqual([
      ['Failing', 'Seasons v1'],
      [undefined, 'Amenities v1'],
      [undefined, 'Parks v1'],
      [undefined, 'Parks v2'],
      [undefined, 'Parks (Detailed) v3'],
      [undefined, 'VAT Rates v1'],
    ]);
    const found = within(main().getByRole('region', { name: 'Deliveries' }));
    expect(found.queryByRole('link', { name: 'Seasons' })).toBeNull();
    expect(main().getByText('Please see the Filby Production error logs for more details.')).toBeTruthy();
  });

  it('reads the declaration and the status with the name encoded as one path segment', async () => {
    const requests = stubApi(production());
    renderAt(EVERY_PATH);
    await deliveries();
    expect(hookRequests(requests).sort()).toEqual(['/servers/production/admin/hooks/httpbin%2Fadd-change-set%2F*', '/servers/production/admin/hooks/httpbin%2Fadd-change-set%2F*/status']);
  });

  it('opens a hook whose name has / and * in it from its link on the hooks index', async () => {
    const requests = stubApi(production());
    renderAt('/production/hooks');
    const link = await main().findByRole('link', { name: 'httpbin/add-change-set/*' });
    expect(link.getAttribute('href')).toBe(EVERY_PATH);
    fireEvent.click(link);
    await waitFor(() => expect(location.pathname).toBe(EVERY_PATH));
    expect((await deliveries()).rows).toHaveLength(5);
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('httpbin/add-change-set/*');
    expect(hookRequests(requests).sort()).toEqual(['/servers/production/admin/hooks/httpbin%2Fadd-change-set%2F*', '/servers/production/admin/hooks/httpbin%2Fadd-change-set%2F*/status']);
  });

  it('opens a hook whose name has / and * in it from its address, as a reload does', async () => {
    stubApi(production());
    renderAt(EVERY_PATH);
    expect((await deliveries()).rows).toHaveLength(5);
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
    expect((await deliveries()).rows).toEqual([[undefined, '', 'VAT Rates v1', 'Never', 'Nothing waiting']]);
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' }).textContent).toBe('StagingHookshttpbin/add-change-set/*');
    expect(main().queryByText(/error logs/)).toBeNull();
    expect(hookRequests(requests).sort()).toEqual(['/servers/staging/admin/hooks/httpbin%2Fadd-change-set%2F*', '/servers/staging/admin/hooks/httpbin%2Fadd-change-set%2F*/status']);
  });

  it('requests the hook and links every page under a base path', async () => {
    mountUnder('/filby/');
    const requests = stubApi({ '/filby/config.json': { body: { servers: SERVERS } }, ...serverRoutes('production', { projections: PROJECTIONS, hooks: [ONE], status: [ONE_STATUS] }, '/filby') });
    renderAt('/filby/production/hooks');
    const link = await main().findByRole('link', { name: 'sns/commence-change-set/parks-detailed' });
    expect(link.getAttribute('href')).toBe('/filby/production/hooks/sns%2Fcommence-change-set%2Fparks-detailed');
    fireEvent.click(link);
    await waitFor(() => expect(location.pathname).toBe('/filby/production/hooks/sns%2Fcommence-change-set%2Fparks-detailed'));
    await deliveries();
    expect(main().getAllByRole('link', { name: 'Parks (Detailed)' }).map((found) => found.getAttribute('href'))).toEqual(['/filby/production/projections/Parks%20(Detailed)/v3', '/filby/production/projections/Parks%20(Detailed)/v3']);
    expect(within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getByRole('link', { name: 'Hooks' }).getAttribute('href')).toBe('/filby/production/hooks');
    expect(hookRequests(requests).sort()).toEqual(['/filby/servers/production/admin/hooks/sns%2Fcommence-change-set%2Fparks-detailed', '/filby/servers/production/admin/hooks/sns%2Fcommence-change-set%2Fparks-detailed/status']);
    expect(requests.map(({ pathname }) => pathname).filter((pathname) => !pathname.startsWith('/filby/'))).toEqual([]);
  });

  it('goes back to the hooks with Escape', async () => {
    stubApi(production());
    renderAt(ONE_PATH);
    await deliveries();
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(location.pathname).toBe('/production/hooks'));
  });

  it('shows the API error for a hook that does not exist', async () => {
    stubApi({ ...production(), '/servers/production/admin/hooks/sns%2Fmissing': { status: 404, body: { error: "Hook 'sns/missing' does not exist" } }, '/servers/production/admin/hooks/sns%2Fmissing/status': { status: 404, body: { error: "Hook 'sns/missing' does not exist" } } });
    renderAt('/production/hooks/sns%2Fmissing');
    expect((await screen.findByRole('alert')).textContent).toBe("Error 404 Hook 'sns/missing' does not exist");
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('sns/missing');
    expect(main().queryByRole('table')).toBeNull();
  });
});
