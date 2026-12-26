import { fireEvent, screen, waitFor, within } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { HookStatus } from '../src/types';
import { type Routes, delivery, hook, hookStatus, pending, projection, serverRoutes, stubApi } from './fixtures';
import { renderAt } from './render';

const PARKS = { name: 'Parks', version: 1 };
const PARKS_DETAILED = { name: 'Parks (Detailed)', version: 3 };

const FAILING = hook({ name: 'httpbin/add-change-set/*' });
const IDLE = hook({ name: 'httpbin/add-projection', event: 'ADD_PROJECTION' });
const SCHEDULED = hook({ name: 'slack/commence-change-set/parks-detailed', event: 'COMMENCE_CHANGE_SET', projection: PARKS_DETAILED });
const EARLIER_VERSION = hook({ name: 'sns/add-change-set/parks-detailed-v2', projection: { name: 'Parks (Detailed)', version: 2 } });
const ANOTHER_PROJECTION = hook({ name: 'sns/add-change-set/vat-rates', projection: { name: 'VAT Rates', version: 1 } });
const GAVE_UP = hook({ name: 'sns/commence-change-set/parks-detailed', event: 'COMMENCE_CHANGE_SET', projection: PARKS_DETAILED });

const HOOKS = [FAILING, IDLE, SCHEDULED, EARLIER_VERSION, ANOTHER_PROJECTION, GAVE_UP];

const STATUS: HookStatus[] = [
  hookStatus(FAILING, [
    delivery({ projection: PARKS, lastDelivered: '2026-11-28T08:23:00.000Z' }),
    delivery({ projection: PARKS_DETAILED, lastDelivered: '2026-11-20T08:00:00.000Z', pending: [pending({ attempts: 3, scheduledFor: '2026-11-28T23:15:00.000Z', lastAttempted: '2026-11-28T23:14:00.000Z' })] }),
  ]),
  hookStatus(IDLE, [delivery({ projection: PARKS, lastDelivered: '2026-11-28T08:23:00.000Z' }), delivery({ projection: PARKS_DETAILED, lastDelivered: '2026-11-27T10:00:00.000Z' })]),
  hookStatus(SCHEDULED, [delivery({ projection: PARKS_DETAILED, lastDelivered: '2026-07-01T01:00:00.000Z', pending: [pending({ scheduledFor: '2027-01-01T00:00:00.000Z' })] })]),
  hookStatus(EARLIER_VERSION, [delivery({ projection: { name: 'Parks (Detailed)', version: 2 }, pending: [pending({ attempts: 10, exhausted: true })] })]),
  hookStatus(ANOTHER_PROJECTION, [delivery({ projection: { name: 'VAT Rates', version: 1 }, pending: [pending({ attempts: 10, exhausted: true })] })]),
  hookStatus(GAVE_UP, [delivery({ projection: PARKS_DETAILED, lastDelivered: null, pending: [pending({ attempts: 10, exhausted: true, lastAttempted: '2026-07-01T01:17:00.000Z' })] })], 0),
];

function production(status = STATUS, hooks = HOOKS): Routes {
  return serverRoutes('production', { projections: [projection(PARKS), projection(PARKS_DETAILED)], hooks, status });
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
    rows: Array.from(found.querySelectorAll('tbody tr')).map((row) => [row.querySelector('[role=img]')?.getAttribute('aria-label') ?? undefined, ...Array.from(row.querySelectorAll('td')).map((td) => (td.querySelector('.exact') ?? td).textContent)]),
  };
}

function hooksTab() {
  const tab = within(screen.getByRole('navigation', { name: 'Projection' })).getByRole('link', { name: /^Hooks/ });
  return { count: tab.querySelector('.count')?.textContent, warning: tab.querySelector('[role=img]')?.getAttribute('aria-label') ?? undefined };
}

describe('Projection hooks', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-07-01T01:00:30.000Z'), toFake: ['Date'] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('lists the hooks restricted to the projection and the hooks that cover every projection, the worst first, and no others', async () => {
    stubApi(production());
    renderAt('/production/projections/Parks%20(Detailed)/v3/hooks');
    expect(await table()).toEqual({
      headers: ['', 'Hook', 'Event', 'Projections', 'Scheduled', 'Last attempt', 'Status'],
      rows: [
        ['Failed', '', 'sns/commence-change-set/parks-detailed', 'COMMENCE_CHANGE_SET', 'This projection', '', 'Jul 1, 2026, 1:17 AM', 'Failed (10/10)Missing handler'],
        ['Failing', '', 'httpbin/add-change-set/*', 'ADD_CHANGE_SET', '*', 'Nov 28, 2026, 11:15 PM', 'Nov 28, 2026, 11:14 PM', 'Failing (3/10)'],
        [undefined, '', 'httpbin/add-projection', 'ADD_PROJECTION', '*', '', 'Nov 27, 2026, 10:00 AM', 'OK'],
        [undefined, '', 'slack/commence-change-set/parks-detailed', 'COMMENCE_CHANGE_SET', 'This projection', 'Jan 1, 2027, 12:00 AM', 'Jul 1, 2026, 1:00 AM', 'Pending'],
      ],
    });
  });

  it('marks a hook that has failed and a hook that is failing, each with a triangle, and leaves the others unmarked', async () => {
    stubApi(production());
    renderAt('/production/projections/Parks%20(Detailed)/v3/hooks');
    const found = await main().findByRole('table');
    expect(
      within(found)
        .getAllByRole('row')
        .map((row) => row.className),
    ).toEqual(['', 'gave-up', 'failing', '', '']);
    expect(within(found).getByRole('img', { name: 'Failed' }).className).toBe('warning gave-up');
    expect(within(found).getByRole('img', { name: 'Failing' }).className).toBe('warning failing');
    expect(within(found).getAllByRole('img')).toHaveLength(2);
  });

  it('has a Refresh button on the Hooks tab alone, which reads the status again', async () => {
    const requests = stubApi(production());
    renderAt('/production/projections/Parks%20(Detailed)/v3/hooks');
    await table();
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
    await waitFor(() => expect(requests.filter(({ pathname }) => pathname === '/servers/production/admin/status')).toHaveLength(2));
    fireEvent.click(main().getByRole('link', { name: /^Design/ }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Refresh' })).toBeNull());
  });

  it('says when the server last polled, points to its logs and replaces the number on the tab with a warning triangle while a hook is failing', async () => {
    stubApi(production());
    renderAt('/production/projections/Parks%20(Detailed)/v3/hooks');
    await table();
    expect(main().getByText(/server logs/).textContent).toBe('Last polled Jul 1, 2026, 12:59:30 AM. See Filby Production server logs for more details.');
    expect(hooksTab()).toEqual({ count: undefined, warning: 'A hook needs attention' });
  });

  it('reports the deliveries to the projection on screen, not those to other projections', async () => {
    stubApi(production());
    renderAt('/production/projections/Parks/v1/hooks');
    expect((await table()).rows).toEqual([
      [undefined, '', 'httpbin/add-change-set/*', 'ADD_CHANGE_SET', '*', '', 'Nov 28, 2026, 8:23 AM', 'OK'],
      [undefined, '', 'httpbin/add-projection', 'ADD_PROJECTION', '*', '', 'Nov 28, 2026, 8:23 AM', 'OK'],
    ]);
    expect(main().queryByText(/server logs/)).toBeNull();
    expect(hooksTab()).toEqual({ count: '2', warning: undefined });
  });

  it('leaves the times empty when a hook has never notified the projection', async () => {
    stubApi(production([hookStatus(IDLE, [delivery({ projection: PARKS })])], [IDLE]));
    renderAt('/production/projections/Parks%20(Detailed)/v3/hooks');
    expect((await table()).rows).toEqual([[undefined, '', 'httpbin/add-projection', 'ADD_PROJECTION', '*', '', '', 'OK']]);
  });

  it('links the name of each hook to its page, with the name encoded as one path segment', async () => {
    stubApi(production());
    renderAt('/production/projections/Parks%20(Detailed)/v3/hooks');
    expect(
      within(await main().findByRole('table'))
        .getAllByRole('link')
        .map((link) => [link.textContent, link.getAttribute('href')]),
    ).toEqual([
      ['sns/commence-change-set/parks-detailed', '/production/hooks/sns%2Fcommence-change-set%2Fparks-detailed'],
      ['httpbin/add-change-set/*', '/production/hooks/httpbin%2Fadd-change-set%2F*'],
      ['httpbin/add-projection', '/production/hooks/httpbin%2Fadd-projection'],
      ['slack/commence-change-set/parks-detailed', '/production/hooks/slack%2Fcommence-change-set%2Fparks-detailed'],
    ]);
  });

  it('opens the page of a hook from its name', async () => {
    stubApi(production());
    renderAt('/production/projections/Parks%20(Detailed)/v3/hooks');
    fireEvent.click(await main().findByRole('link', { name: 'httpbin/add-change-set/*' }));
    await waitFor(() => expect(location.pathname).toBe('/production/hooks/httpbin%2Fadd-change-set%2F*'));
    expect(await screen.findByRole('heading', { level: 1, name: 'httpbin/add-change-set/*' })).toBeTruthy();
    expect(await main().findByRole('region', { name: 'Notifications' })).toBeTruthy();
  });

  it('says when no hook covers the projection', async () => {
    stubApi(production(undefined, [EARLIER_VERSION, ANOTHER_PROJECTION]));
    renderAt('/production/projections/Parks%20(Detailed)/v3/hooks');
    expect(await main().findByText('No hooks')).toBeTruthy();
    expect(main().queryByRole('table')).toBeNull();
    expect(main().queryByText(/server logs/)).toBeNull();
    expect(hooksTab()).toEqual({ count: '0', warning: undefined });
  });

  it('shows the API error', async () => {
    stubApi({ ...production(), '/servers/production/admin/status': { status: 500, body: { error: 'Database unavailable' } } });
    renderAt('/production/projections/Parks%20(Detailed)/v3/hooks');
    expect((await screen.findByRole('alert')).textContent).toBe('Error 500 Database unavailable');
    expect(hooksTab()).toEqual({ count: undefined, warning: undefined });
  });
});
