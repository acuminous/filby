import { fireEvent, screen, waitFor, within } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { formatAgo } from '../src/format';
import { timeFormat } from '../src/times';
import type { HookStatus } from '../src/types';
import { type Routes, delivery, hook, hookStatus, pending, polling, serverRoutes, stubApi } from './fixtures';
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

function production(status = STATUS, hooks = HOOKS, instance = polling()): Routes {
  return serverRoutes('production', { hooks, status, polling: instance });
}

function line() {
  return screen.getByRole('main').querySelector('p.logs')?.textContent;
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

describe('Hooks', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-07-01T01:00:30.000Z'), toFake: ['Date'] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('lists the hooks with their event, their projections, when the next attempt is scheduled, the last attempt and the status, the worst first', async () => {
    stubApi(production());
    renderAt('/production/hooks');
    expect(await table()).toEqual({
      headers: ['', 'Hook', 'Event', 'Projections', 'Scheduled', 'Last attempt', 'Status'],
      rows: [
        ['Failed', '', 'sns/commence-change-set/parks-detailed', 'COMMENCE_CHANGE_SET', 'Parks (Detailed)', '', 'Jul 1, 2026, 1:17 AM', 'Failed (10/10)Missing handler'],
        ['Failing', '', 'httpbin/add-change-set/*', 'ADD_CHANGE_SET', '*', 'Nov 28, 2026, 11:15 PM', 'Nov 28, 2026, 11:14 PM', 'Failing (3/10)'],
        [undefined, '', 'httpbin/add-projection', 'ADD_PROJECTION', '*', '', 'Nov 28, 2026, 8:23 AM', 'OK'],
        [undefined, '', 'slack/commence-change-set/parks-detailed', 'COMMENCE_CHANGE_SET', 'Parks (Detailed)', 'Jan 1, 2027, 12:00 AM', 'Jul 1, 2026, 1:00 AM', 'Pending'],
        [undefined, '', 'zeta/drop-projection', 'DROP_PROJECTION', '*', '', '', 'OK'],
      ],
    });
    expect(screen.getByRole('heading').textContent).toBe('Hooks');
    expect(screen.getByRole('navigation', { name: 'Breadcrumb' }).textContent).toBe('Production');
  });

  it('marks a hook that has failed and a hook that is failing, each with a triangle', async () => {
    stubApi(production());
    renderAt('/production/hooks');
    await table();
    expect(Array.from(main().getAllByRole('row')).map((row) => row.className)).toEqual(['', 'gave-up', 'failing', '', '', '']);
    expect(main().getByRole('img', { name: 'Failed' }).className).toBe('warning gave-up');
    expect(main().getByRole('img', { name: 'Failing' }).className).toBe('warning failing');
  });

  it('shows the attempts a notification has had out of the maximum the server allows', async () => {
    const status = [{ ...hookStatus(GAVE_UP, [delivery({ pending: [pending({ attempts: 3, exhausted: true })] })]), maxAttempts: 3 }, { ...hookStatus(FAILING, [delivery({ pending: [pending({ attempts: 2 })] })]), maxAttempts: 3 }];
    stubApi(production(status, [GAVE_UP, FAILING]));
    renderAt('/production/hooks');
    expect((await table()).rows.map((row) => row.at(-1))).toEqual(['Failed (3/3)', 'Failing (2/3)']);
  });

  it('reads the status again when Refresh is pressed, with no countdown for a server that has no source', async () => {
    let served: HookStatus[] = [];
    const quiet = hook({ name: 'a/quiet' });
    const requests = stubApi({ ...production([], [quiet]), '/servers/production/admin/status': () => ({ body: { hooks: served, notifications: { instance: polling() } } }) });
    renderAt('/production/hooks');
    expect((await table()).rows.map(([warning]) => warning)).toEqual([undefined]);
    const button = screen.getByRole('button', { name: 'Refresh' });
    expect(button.textContent).toBe('Refresh');
    served = [hookStatus(quiet, [delivery({ pending: [pending({ attempts: 3, lastAttempted: '2026-07-01T00:59:00.000Z' })] })])];
    fireEvent.click(button);
    await waitFor(() => expect(main().getByRole('img', { name: 'Failing' })).toBeTruthy());
    expect(requests.filter(({ pathname }) => pathname === '/servers/production/admin/status')).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'Refresh' }).textContent).toBe('Refresh');
  });

  it('marks a hook as overdue in orange once its notification is more than two minutes late', async () => {
    const late = hook({ name: 'a/late' });
    const due = hook({ name: 'b/due' });
    stubApi(production([hookStatus(late, [delivery({ pending: [pending({ scheduledFor: '2026-07-01T00:58:29.000Z' })] })]), hookStatus(due, [delivery({ pending: [pending({ scheduledFor: '2026-07-01T00:58:31.000Z' })] })])], [late, due]));
    renderAt('/production/hooks');
    expect((await table()).rows.map(([warning, , name, , , scheduled, , status]) => [warning, name, scheduled, status])).toEqual([
      ['Overdue', 'a/late', 'Jul 1, 2026, 12:58:29 AM', 'Overdue'],
      [undefined, 'b/due', 'Jul 1, 2026, 12:58:31 AM', 'Pending'],
    ]);
    expect(Array.from(main().getAllByRole('row')).map((row) => row.className)).toEqual(['', 'overdue', '']);
    expect(main().getByRole('img', { name: 'Overdue' }).className).toBe('warning overdue');
    expect(line()).toBe('Last polled Jul 1, 2026, 12:59:30 AM');
  });

  it('marks a hook as an error in red when its notification was due at the last failed poll', async () => {
    const missed = hook({ name: 'a/missed' });
    const future = hook({ name: 'b/future' });
    const instance = polling({ lastSuccessfulPollAt: '2026-07-01T00:50:00.000Z', failuresSinceLastSuccess: 4, lastError: { at: '2026-07-01T01:00:10.000Z', message: 'canceling statement due to statement timeout' } });
    stubApi(production([hookStatus(missed, [delivery({ pending: [pending()] })]), hookStatus(future, [delivery({ pending: [pending({ scheduledFor: '2027-01-01T00:00:00.000Z' })] })])], [missed, future], instance));
    renderAt('/production/hooks');
    expect((await table()).rows.map(([warning, , name, , , , , status]) => [warning, name, status])).toEqual([
      ['Error', 'a/missed', 'Error'],
      [undefined, 'b/future', 'Pending'],
    ]);
    expect(Array.from(main().getAllByRole('row')).map((row) => row.className)).toEqual(['', 'error', '']);
    expect(main().getByRole('img', { name: 'Error' }).className).toBe('warning error');
    expect(line()).toBe('Last polled Jul 1, 2026, 12:50 AM. See Filby Production server logs for more details.');
    expect(main().queryByText(/timeout/)).toBeNull();
  });

  it('says when the server last polled, and points to its logs while a hook is failing', async () => {
    stubApi(production([hookStatus(FAILING, [delivery({ pending: [pending({ attempts: 1, lastAttempted: '2026-11-28T23:14:00.000Z' })] })])], [FAILING]));
    renderAt('/production/hooks');
    await table();
    expect(line()).toBe('Last polled Jul 1, 2026, 12:59:30 AM. See Filby Production server logs for more details.');
  });

  it('points to the logs of the server while a hook has failed', async () => {
    stubApi(production([hookStatus(GAVE_UP, [delivery({ pending: [pending({ attempts: 10, exhausted: true })] })])], [GAVE_UP]));
    renderAt('/production/hooks');
    await table();
    expect(line()).toBe('Last polled Jul 1, 2026, 12:59:30 AM. See Filby Production server logs for more details.');
  });

  it('does not mention the logs while every hook is working', async () => {
    stubApi(production([hookStatus(IDLE, [delivery()]), hookStatus(SCHEDULED, [delivery({ pending: [pending()] })])], [IDLE, SCHEDULED]));
    renderAt('/production/hooks');
    expect((await table()).rows.map(([warning]) => warning)).toEqual([undefined, undefined]);
    expect(line()).toBe('Last polled Jul 1, 2026, 12:59:30 AM');
  });

  it('says nothing about polling for an instance that is not polling', async () => {
    stubApi(production([hookStatus(IDLE, [delivery()])], [IDLE], polling({ started: false, lastSuccessfulPollAt: null })));
    renderAt('/production/hooks');
    await table();
    expect(line()).toBeUndefined();
  });

  it('says nothing about polling before the first poll', async () => {
    stubApi(production([hookStatus(IDLE, [delivery()])], [IDLE], polling({ lastSuccessfulPollAt: null })));
    renderAt('/production/hooks');
    await table();
    expect(line()).toBeUndefined();
  });

  it('points to the logs alone when a hook is failing on an instance that has not polled', async () => {
    stubApi(production([hookStatus(FAILING, [delivery({ pending: [pending({ attempts: 1 })] })])], [FAILING], polling({ started: false, lastSuccessfulPollAt: null })));
    renderAt('/production/hooks');
    await table();
    expect(line()).toBe('See Filby Production server logs for more details.');
  });

  it('counts a first attempt in progress as running and a later one as failing', async () => {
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
    expect((await table()).rows.map(([warning, , name, , , , attempted, status]) => [warning, name, attempted, status])).toEqual([
      ['Failing', 'b/retry', 'Nov 28, 2026, 11:14 PM', 'Failing (2/10)'],
      [undefined, 'a/first', 'Nov 28, 2026, 11:14 PM', 'Running'],
    ]);
  });

  it('shows how long ago or how far ahead a time is, with the date and time held ready beside it and no text that waits for a pointer', async () => {
    stubApi(production());
    renderAt('/production/hooks');
    await table();
    const exact = main().getByText('Jan 1, 2027, 12:00 AM');
    const moment = exact.closest('.moment') as HTMLElement;
    expect(moment.className).toBe('moment relative');
    expect(moment.querySelector('time')?.getAttribute('datetime')).toBe('2027-01-01T00:00:00.000Z');
    expect(moment.querySelector('.ago')?.textContent).toBe(formatAgo('2027-01-01T00:00:00.000Z'));
    expect(screen.getByRole('main').querySelectorAll('[title]')).toHaveLength(0);
  });

  it('changes every time between the two when a time cell is clicked', async () => {
    stubApi(production());
    renderAt('/production/hooks');
    await table();
    const moments = () => [...document.querySelectorAll('.moment')].map((each) => each.className);
    fireEvent.click(main().getByText('Jan 1, 2027, 12:00 AM').closest('td') as HTMLElement);
    await waitFor(() => expect(new Set(moments())).toEqual(new Set(['moment precise'])));
    fireEvent.click(main().getByText('Jan 1, 2027, 12:00 AM').closest('td') as HTMLElement);
    await waitFor(() => expect(new Set(moments())).toEqual(new Set(['moment relative'])));
    expect(timeFormat.value).toBe('relative');
  });

  it('lists the hooks of the server in the address', async () => {
    stubApi({ ...production(), ...serverRoutes('staging', { hooks: [IDLE] }) });
    renderAt('/staging/hooks');
    expect((await table()).rows.map(([, , name]) => name)).toEqual(['httpbin/add-projection']);
    expect(main().queryByText(/server logs/)).toBeNull();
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
