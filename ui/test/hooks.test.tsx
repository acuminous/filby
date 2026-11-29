import { fireEvent, screen, waitFor, within } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';

import type { HookStatus } from '../src/types';
import { type Routes, delivery, hook, hookStatus, pending, serverRoutes, stubApi } from './fixtures';
import { renderAt } from './render';

const PARKS_DETAILED = { name: 'Parks (Detailed)', version: 3 };

const GAVE_UP = hook({ name: 'sns/commence-change-set/parks-detailed', event: 'COMMENCE_CHANGE_SET', projection: PARKS_DETAILED });
const FAILING = hook({ name: 'httpbin/add-change-set/*' });
const SCHEDULED = hook({ name: 'slack/commence-change-set/parks-detailed', event: 'COMMENCE_CHANGE_SET', projection: PARKS_DETAILED });
const IDLE = hook({ name: 'httpbin/add-projection', event: 'ADD_PROJECTION' });
const UNUSED = hook({ name: 'zeta/drop-projection', event: 'DROP_PROJECTION' });

const HOOKS = [FAILING, IDLE, SCHEDULED, GAVE_UP, UNUSED];

const STATUS: HookStatus[] = [
  hookStatus(FAILING, [
    delivery({ lastDelivered: '2026-11-28T08:23:00.000Z' }),
    delivery({ projection: PARKS_DETAILED, lastDelivered: '2026-11-20T08:00:00.000Z', pending: [pending({ attempts: 3, scheduledFor: '2026-11-28T23:15:00.000Z', lastAttempted: '2026-11-28T23:14:00.000Z' })] }),
  ]),
  hookStatus(IDLE, [delivery({ lastDelivered: '2026-11-28T08:23:00.000Z' })]),
  hookStatus(SCHEDULED, [delivery({ projection: PARKS_DETAILED, lastDelivered: '2026-07-01T01:00:00.000Z', pending: [pending({ scheduledFor: '2027-01-01T00:00:00.000Z' })] })]),
  hookStatus(GAVE_UP, [delivery({ projection: PARKS_DETAILED, lastDelivered: null, pending: [pending({ attempts: 10, exhausted: true, lastAttempted: '2026-07-01T01:17:00.000Z' })] })], 0),
  hookStatus(UNUSED),
];

function production(status = STATUS, hooks = HOOKS): Routes {
  return serverRoutes('production', { hooks, status });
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
    rows: Array.from(found.querySelectorAll('tbody tr')).map((row) => [row.querySelector('[role=img]')?.getAttribute('aria-label') ?? undefined, ...Array.from(row.querySelectorAll('td')).map((td) => td.textContent)]),
  };
}

describe('Hooks', () => {
  it('lists the hooks with their event, what they cover, last success and status, the worst first', async () => {
    stubApi(production());
    renderAt('/production/hooks');
    expect(await table()).toEqual({
      headers: ['', 'Hook', 'Event', 'Covers', 'Last success', 'Status'],
      rows: [
        ['Gave up', '', 'sns/commence-change-set/parks-detailed', 'COMMENCE_CHANGE_SET', 'Parks (Detailed)', 'Never', 'Gave up after 10 attemptsDue Jul 1, 2026, 1:00 AM. Last tried Jul 1, 2026, 1:17 AM.No handler is subscribed on the instance that answered.'],
        ['Failing', '', 'httpbin/add-change-set/*', 'ADD_CHANGE_SET', 'Every projection', 'Nov 28, 2026, 8:23 AM', 'Failing, 3 attempts so farLast tried Nov 28, 2026, 11:14 PM. Next attempt Nov 28, 2026, 11:15 PM.'],
        [undefined, '', 'httpbin/add-projection', 'ADD_PROJECTION', 'Every projection', 'Nov 28, 2026, 8:23 AM', 'OK'],
        [undefined, '', 'slack/commence-change-set/parks-detailed', 'COMMENCE_CHANGE_SET', 'Parks (Detailed)', 'Jul 1, 2026, 1:00 AM', 'Scheduled for Jan 1, 2027, 12:00 AM'],
        [undefined, '', 'zeta/drop-projection', 'DROP_PROJECTION', 'Every projection', 'Never', 'OK'],
      ],
    });
    expect(screen.getByRole('heading').textContent).toBe('Hooks');
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' }).textContent).toBe('Production');
  });

  it('shows a red triangle for a hook that has given up and an orange one for a hook that is failing', async () => {
    stubApi(production());
    renderAt('/production/hooks');
    await table();
    expect(Array.from(main().getAllByRole('row')).map((row) => row.className)).toEqual(['', 'gave-up', 'failing', '', '', '']);
    expect(main().getByRole('img', { name: 'Gave up' }).className).toBe('warning gave-up');
    expect(main().getByRole('img', { name: 'Failing' }).className).toBe('warning failing');
  });

  it('points to the error logs of the server while a hook is failing', async () => {
    stubApi(production([hookStatus(FAILING, [delivery({ pending: [pending({ attempts: 1, lastAttempted: '2026-11-28T23:14:00.000Z' })] })])], [FAILING]));
    renderAt('/production/hooks');
    await table();
    expect(main().getByText('Please see the Filby Production error logs for more details.')).toBeTruthy();
  });

  it('points to the error logs of the server while a hook has given up', async () => {
    stubApi(production([hookStatus(GAVE_UP, [delivery({ pending: [pending({ attempts: 10, exhausted: true })] })])], [GAVE_UP]));
    renderAt('/production/hooks');
    await table();
    expect(main().getByText('Please see the Filby Production error logs for more details.')).toBeTruthy();
  });

  it('does not mention the error logs while every hook is working', async () => {
    stubApi(production([hookStatus(IDLE, [delivery()]), hookStatus(SCHEDULED, [delivery({ pending: [pending()] })])], [IDLE, SCHEDULED]));
    renderAt('/production/hooks');
    expect((await table()).rows.map(([warning]) => warning)).toEqual([undefined, undefined]);
    expect(main().queryByText(/error logs/)).toBeNull();
  });

  it('counts a first attempt in progress as working and a later one as failing', async () => {
    const first = hook({ name: 'a/first' });
    const retry = hook({ name: 'b/retry' });
    stubApi(
      production(
        [
          hookStatus(first, [delivery({ lastDelivered: null, pending: [pending({ status: 'CLAIMED', attempts: 1, lastAttempted: '2026-11-28T23:14:00.000Z' })] })]),
          hookStatus(retry, [delivery({ lastDelivered: null, pending: [pending({ status: 'CLAIMED', attempts: 2, lastAttempted: '2026-11-28T23:14:00.000Z' })] })]),
        ],
        [first, retry],
      ),
    );
    renderAt('/production/hooks');
    expect((await table()).rows.map(([warning, , name, , , , status]) => [warning, name, status])).toEqual([
      ['Failing', 'b/retry', 'Failing, 2 attempts so farLast tried Nov 28, 2026, 11:14 PM.'],
      [undefined, 'a/first', 'Delivering'],
    ]);
  });

  it('shows the UTC value of a date on hover', async () => {
    stubApi(production());
    renderAt('/production/hooks');
    await table();
    expect(main().getByText('Jan 1, 2027, 12:00 AM').getAttribute('title')).toBe('2027-01-01T00:00:00.000Z');
  });

  it('lists the hooks of the server in the address', async () => {
    stubApi({ ...production(), ...serverRoutes('staging', { hooks: [IDLE] }) });
    renderAt('/staging/hooks');
    expect((await table()).rows.map(([, , name]) => name)).toEqual(['httpbin/add-projection']);
    expect(main().queryByText(/error logs/)).toBeNull();
  });

  it('links the name of each hook to its page, with the name encoded as one path segment', async () => {
    stubApi(production());
    renderAt('/production/hooks');
    await table();
    expect(main().getAllByRole('link').map((link) => [link.textContent, link.getAttribute('href')])).toEqual([
      ['sns/commence-change-set/parks-detailed', '/production/hooks/sns%2Fcommence-change-set%2Fparks-detailed'],
      ['httpbin/add-change-set/*', '/production/hooks/httpbin%2Fadd-change-set%2F*'],
      ['httpbin/add-projection', '/production/hooks/httpbin%2Fadd-projection'],
      ['slack/commence-change-set/parks-detailed', '/production/hooks/slack%2Fcommence-change-set%2Fparks-detailed'],
      ['zeta/drop-projection', '/production/hooks/zeta%2Fdrop-projection'],
    ]);
  });

  it('pages 25 hooks at a time, with the failing hook on the first page', async () => {
    const quiet = Array.from({ length: 25 }, (_, index) => hook({ name: `aaa/${String(index + 1).padStart(2, '0')}` }));
    stubApi(production(STATUS, [...quiet, FAILING]));
    renderAt('/production/hooks');
    const first = (await table()).rows;
    expect(first).toHaveLength(25);
    expect(first[0]?.slice(0, 3)).toEqual(['Failing', '', 'httpbin/add-change-set/*']);
    fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
    await waitFor(() => expect(location.search).toBe('?fby_page=2'));
    expect((await table()).rows.map((row) => row[2])).toEqual(['aaa/25']);
  });

  it('shows the API error', async () => {
    stubApi({ ...production(), '/servers/production/admin/status': { status: 500, body: { error: 'Database unavailable' } } });
    renderAt('/production/hooks');
    expect((await screen.findByRole('alert')).textContent).toBe('Error 500 Database unavailable');
  });

  it('says when there are no hooks', async () => {
    stubApi(serverRoutes('production'));
    renderAt('/production/hooks');
    expect(await screen.findByText('No hooks')).toBeTruthy();
  });
});
