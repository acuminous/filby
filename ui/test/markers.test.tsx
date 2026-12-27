import { fireEvent, render, screen, waitFor, within } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { Notice } from '../src/components/Notice';
import { delivery, hook, hookStatus, pending } from './fixtures';
import { type Setup, applied, change, draft, menu, migration, open, released, requests, table } from './pipeline';

const BLUE = ['marker blue', 'Something to act on'];
const AMBER = ['marker amber', 'A release is partially deployed'];
const RED = ['marker red', 'A hook needs attention'];
const NONE = [undefined, undefined];

const DEPLOYED = released(15, '2026-11-24T10:30:00.000Z', '2026-11-25T10:30:00.000Z');
const AWAITING = released(16, '2026-12-05T11:20:00.000Z', '2026-12-11T09:57:00.000Z');
const PARTIAL = released(16, '2026-12-05T11:20:00.000Z', '2026-12-11T08:10:00.000Z', { migrations: [migration(16), migration(20)] });
const OFFERED = change(17, '2026-12-08T16:40:00.000Z');
const FAILING = hookStatus(hook(), [delivery({ pending: [pending({ attempts: 3, lastAttempted: '2026-12-11T09:59:00.000Z' })] })]);

const SETTLED = { development: applied(15, 16, 17, 20), staging: applied(15) };
const OFFER: Setup = { changes: [DEPLOYED, OFFERED], applied: SETTLED, url: '/parks-staging/projections' };
const PART: Setup = { changes: [DEPLOYED, PARTIAL, OFFERED], applied: { development: applied(15, 16, 17, 20), staging: applied(15, 16) }, url: '/parks-staging/projections' };
const PROPOSAL = { id: 'release-1', server: 'parks-staging', upTo: 'change-17', proposer: 'ben', proposedAt: '2026-12-11T09:40:00.000Z' };
const PROPOSED_DRAFT = draft(1, '2026-12-08T13:10:00.000Z', { author: 'cy', proposer: 'cy', proposedAt: '2026-12-11T09:55:00.000Z' });

function icon(server: string) {
  const button = menu().getByRole('button', { name: new RegExp(`^${server}`) });
  return [button.querySelector('.icon .marker')?.className, button.querySelector('.sr-only')?.textContent ?? undefined];
}

async function entry(server: string, label: string) {
  const link = within(await menu().findByRole('list', { name: server })).getByRole('link', { name: new RegExp(`^${label}`) });
  const marker = link.querySelector('[role=img]');
  return [marker?.className, marker?.getAttribute('aria-label') ?? undefined];
}

async function asked(sent: { path: string }[], server: string, route: string, from = 0) {
  const found = () => requests(sent.slice(from), server).some((path) => path.startsWith(route));
  for (let tries = 0; tries < 200 && !found(); tries++) await new Promise((resolve) => setTimeout(resolve, 5));
  expect(found()).toBe(true);
  await new Promise((resolve) => setTimeout(resolve, 20));
}

function setVisibility(state: 'hidden' | 'visible') {
  Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
  document.dispatchEvent(new Event('visibilitychange'));
}

describe('Markers in the menu', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-12-11T10:00:00.000Z'), toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    Reflect.deleteProperty(document, 'visibilityState');
  });

  describe('blue', () => {
    it('is on the icon of a server and on its Releases entry while the signed-in user can propose something there', async () => {
      await open({ ...OFFER, user: 'ada' });
      await waitFor(() => expect(icon('Staging')).toEqual(BLUE));
      expect(await entry('Staging', 'Releases')).toEqual(BLUE);
      expect(icon('Development')).toEqual(NONE);
      expect(await entry('Staging', 'Hooks')).toEqual(NONE);
    });

    it('is never shown to a visitor who is not signed in', async () => {
      const { sent } = await open(OFFER);
      await asked(sent, 'parks-staging', 'admin/migrations');
      expect([icon('Staging'), icon('Development'), await entry('Staging', 'Releases')]).toEqual([NONE, NONE, NONE]);
      expect(requests(sent, 'parks-staging').filter((path) => path.startsWith('waiting'))).toEqual([]);
    });

    it('is shown for a draft that someone else proposed, and not to its author', async () => {
      const setup = { changes: [DEPLOYED], drafts: [PROPOSED_DRAFT], applied: { development: applied(15), staging: applied(15) }, url: '/parks-development/projections' };
      const author = await open({ ...setup, user: 'cy' });
      await asked(author.sent, 'parks-development', 'admin/migrations');
      await asked(author.sent, 'parks-development', 'waiting');
      expect([icon('Development'), await entry('Development', 'Releases')]).toEqual([NONE, NONE]);
    });

    it('differs between two users of the same server', async () => {
      const setup = { changes: [DEPLOYED], drafts: [PROPOSED_DRAFT], applied: { development: applied(15), staging: applied(15) }, url: '/parks-development/projections' };
      const { sent } = await open({ ...setup, user: 'ben' });
      await waitFor(() => expect(icon('Development')).toEqual(BLUE));
      expect(await entry('Development', 'Releases')).toEqual(BLUE);
      fireEvent.click(menu().getByRole('button', { name: 'Sign out' }));
      await waitFor(() => expect(icon('Development')).toEqual(NONE));
      const banner = within(await screen.findByRole('region', { name: 'Sign in' }));
      fireEvent.click(banner.getByRole('button', { name: 'Sign in to In-Memory Stub' }));
      fireEvent.input(await banner.findByLabelText('User name'), { target: { value: 'cy' } });
      fireEvent.input(banner.getByLabelText('Password'), { target: { value: 'cy' } });
      fireEvent.click(banner.getByRole('button', { name: 'Sign in' }));
      await waitFor(() => expect(menu().getByRole('button', { name: 'Sign out' })).toBeTruthy());
      await asked(sent, 'parks-development', 'waiting', sent.findLastIndex(({ path }) => path.endsWith('/sign-in')));
      expect([icon('Development'), await entry('Development', 'Releases')]).toEqual([NONE, NONE]);
    });

    it('is shown for a release that someone else proposed, and not to the user who proposed it', async () => {
      await open({ ...OFFER, releases: [PROPOSAL], user: 'ada' });
      await waitFor(() => expect(icon('Staging')).toEqual(BLUE));
      expect(await entry('Staging', 'Releases')).toEqual(BLUE);
    });

    it('is absent when the only thing outstanding is a proposal that the user cannot approve', async () => {
      const { sent } = await open({ ...OFFER, releases: [PROPOSAL], user: 'ben' });
      await asked(sent, 'parks-staging', 'admin/migrations');
      await asked(sent, 'parks-staging', 'waiting');
      expect([icon('Staging'), await entry('Staging', 'Releases')]).toEqual([NONE, NONE]);
    });

    it('is shown for an approved release to a user who may merge it, including the user who proposed it', async () => {
      const approved = { ...PROPOSAL, approvals: [{ approver: 'ada', approvedAt: '2026-12-11T09:50:00.000Z' }] };
      await open({ ...OFFER, releases: [approved], user: 'ben' });
      await waitFor(() => expect(icon('Staging')).toEqual(BLUE));
      expect(await entry('Staging', 'Releases')).toEqual(BLUE);
      expect(icon('Development')).toEqual(NONE);
    });

    it('is absent for an approved release when the user may not merge it', async () => {
      const approved = { ...PROPOSAL, approvals: [{ approver: 'ada', approvedAt: '2026-12-11T09:50:00.000Z' }] };
      const access = { ben: { 'parks-development': ['READ_CHANGES', 'READ_DRAFTS'], 'parks-staging': ['READ_CHANGES', 'PROPOSE_RELEASE', 'APPROVE_RELEASE', 'WITHDRAW_RELEASE'] } };
      const { sent } = await open({ ...OFFER, releases: [approved], user: 'ben', access });
      await asked(sent, 'parks-staging', 'admin/migrations');
      await asked(sent, 'parks-staging', 'waiting');
      expect([icon('Staging'), await entry('Staging', 'Releases')]).toEqual([NONE, NONE]);
    });

    it('is shown for an approved draft to a user who may merge it', async () => {
      const approved = { ...PROPOSED_DRAFT, approver: 'ada', approvedAt: '2026-12-11T09:58:00.000Z' };
      await open({ changes: [DEPLOYED], drafts: [approved], applied: { development: applied(15), staging: applied(15) }, url: '/parks-development/projections', user: 'cy' });
      await waitFor(() => expect(icon('Development')).toEqual(BLUE));
      expect(await entry('Development', 'Releases')).toEqual(BLUE);
    });

    it('is absent while a release is awaiting deployment, and appears once the server has applied it', async () => {
      const { sent, staging } = await open({ changes: [DEPLOYED, AWAITING, OFFERED], applied: SETTLED, url: '/parks-staging/projections', user: 'ada' });
      await asked(sent, 'parks-staging', 'admin/migrations');
      await asked(sent, 'parks-staging', 'waiting');
      expect([icon('Staging'), await entry('Staging', 'Releases')]).toEqual([NONE, NONE]);
      staging.applied = applied(15, 16);
      await vi.advanceTimersByTimeAsync(60000);
      await waitFor(() => expect(icon('Staging')).toEqual(BLUE));
      expect(await entry('Staging', 'Releases')).toEqual(BLUE);
    });
  });

  describe('amber', () => {
    it('is on the icon of a server and on its Releases entry while a release is partially deployed, whatever is waiting', async () => {
      await open({ ...PART, user: 'ada' });
      await waitFor(() => expect(icon('Staging')).toEqual(AMBER));
      expect(await entry('Staging', 'Releases')).toEqual(AMBER);
      expect(icon('Development')).toEqual(NONE);
    });

    it('is shown to a visitor who is not signed in where the driver can read without one', async () => {
      await open(PART);
      await waitFor(() => expect(icon('Staging')).toEqual(AMBER));
      expect(await entry('Staging', 'Releases')).toEqual(AMBER);
    });

    it('is not shown to a visitor who is not signed in where the driver cannot', async () => {
      const { sent } = await open({ ...PART, nobody: {} });
      await asked(sent, 'parks-staging', 'changes');
      expect([icon('Staging'), await entry('Staging', 'Releases')]).toEqual([NONE, NONE]);
      expect(requests(sent, 'parks-staging')).not.toContain('waiting');
    });
  });

  describe('red', () => {
    it('is on the icon of a server with a hook that needs attention and on its Hooks entry, for a visitor who is not signed in too', async () => {
      await open({ ...OFFER, hooks: { staging: [FAILING] } });
      await waitFor(() => expect(icon('Staging')).toEqual(RED));
      expect(await entry('Staging', 'Hooks')).toEqual(RED);
      expect(await entry('Staging', 'Releases')).toEqual(NONE);
      expect(icon('Development')).toEqual(NONE);
    });

    it('is on the icon of a server that also has a partially deployed release, whose Releases entry stays amber', async () => {
      await open({ ...PART, hooks: { staging: [FAILING] }, user: 'ada' });
      await waitFor(async () => expect(await entry('Staging', 'Releases')).toEqual(AMBER));
      expect(icon('Staging')).toEqual(RED);
      expect(await entry('Staging', 'Hooks')).toEqual(RED);
    });

    it('is on the icon of a server that also has something to propose, whose Releases entry stays blue', async () => {
      await open({ ...OFFER, hooks: { staging: [FAILING] }, user: 'ada' });
      await waitFor(async () => expect(await entry('Staging', 'Releases')).toEqual(BLUE));
      expect(icon('Staging')).toEqual(RED);
    });
  });

  describe('reading', () => {
    it('asks the driver what is waiting, for one block of changes and for their package versions, for every server with a source, and for an unlinked release where the server has an upstream', async () => {
      const { sent } = await open({ ...OFFER, user: 'ada' });
      await waitFor(() => expect(icon('Staging')).toEqual(BLUE));
      const driver = (server: string) => [...new Set(requests(sent, server).filter((path) => !path.startsWith('admin/') && !path.startsWith('api/')).map((path) => path.split('?')[0]))].sort();
      await waitFor(() => expect(driver('parks-staging')).toEqual(['changes', 'package-versions', 'unlinked', 'waiting']));
      expect(driver('parks-development')).toEqual(['changes', 'package-versions', 'waiting']);
    });

    it('reads again every 60 seconds, and not while the browser tab is hidden', async () => {
      const { sent } = await open({ ...OFFER, user: 'ada' });
      await waitFor(() => expect(icon('Staging')).toEqual(BLUE));
      const waiting = () => requests(sent, 'parks-staging').filter((path) => path.startsWith('waiting')).length;
      await vi.advanceTimersByTimeAsync(59000);
      expect(waiting()).toBe(1);
      const { length } = sent;
      await vi.advanceTimersByTimeAsync(1000);
      await asked(sent, 'parks-staging', 'waiting', length);
      expect(waiting()).toBe(2);
      setVisibility('hidden');
      await vi.advanceTimersByTimeAsync(180000);
      expect(waiting()).toBe(2);
    });

    it('does not read by itself when the releases option turns refreshing off', async () => {
      const { sent } = await open({ ...OFFER, user: 'ada', options: { refreshInterval: '0s' } });
      await waitFor(() => expect(icon('Staging')).toEqual(BLUE));
      await vi.advanceTimersByTimeAsync(180000);
      expect(requests(sent, 'parks-staging').filter((path) => path.startsWith('waiting'))).toHaveLength(1);
    });

    it('takes what a server has outstanding from its Releases page while that page is on screen, and asks what is waiting each time the page reads', async () => {
      const { sent, driver, acting } = await open({ ...OFFER, url: '/parks-staging/releases', user: 'ada' });
      await table();
      await waitFor(() => expect(icon('Staging')).toEqual(BLUE));
      expect(requests(sent, 'parks-staging').filter((path) => path.startsWith('changes'))).toEqual(['changes?page=1&size=10']);
      expect(requests(sent, 'parks-staging').filter((path) => path.startsWith('waiting'))).toHaveLength(1);
      await driver.proposeRelease({ session: await acting('ada'), server: 'parks-staging', upTo: 'change-17' });
      fireEvent.click(screen.getByRole('button', { name: /^Refresh/ }));
      await waitFor(() => expect(icon('Staging')).toEqual(NONE));
      expect(await entry('Staging', 'Releases')).toEqual(NONE);
      expect(requests(sent, 'parks-staging').filter((path) => path.startsWith('changes'))).toEqual(['changes?page=1&size=10', 'changes?page=1&size=10']);
      expect(requests(sent, 'parks-staging').filter((path) => path.startsWith('waiting'))).toHaveLength(2);
    });

    it('shows amber on the Releases page of a server with a partially deployed release', async () => {
      await open({ ...PART, url: '/parks-staging/releases' });
      await table();
      await waitFor(() => expect(icon('Staging')).toEqual(AMBER));
      expect(await entry('Staging', 'Releases')).toEqual(AMBER);
    });
  });
});

describe('Notice', () => {
  it.each(['warning', 'error'] as const)('is a pill of the kind %s, with a triangle before its text', (kind) => {
    const { container } = render(<Notice kind={kind}>Something to know</Notice>);
    const pill = container.firstElementChild;
    expect(pill?.className).toBe(`notice ${kind}`);
    expect(pill?.firstElementChild?.getAttribute('aria-hidden')).toBe('true');
    expect(pill?.textContent).toBe('Something to know');
  });
});
