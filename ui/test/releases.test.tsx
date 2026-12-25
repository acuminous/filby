import path from 'node:path';
import { createFilbyDriver } from '@filby/in-memory-driver';
import { fireEvent, screen, waitFor, within } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createUi } from '../lib/index.js';
import { formatDateTime } from '../src/format';
import type { Applied } from '../src/releases';
import { browse } from './browser';
import { polling } from './fixtures';
import { renderAt } from './render';

const DIST = path.resolve(import.meta.dirname, 'fixtures/dist');
const DRIVER = '@filby/in-memory-driver';
const NOW = '2026-12-11T10:00:00.000Z';
const APPLIED = '2026-12-10T08:00:00.000Z';
const SIGN_IN = 'Sign in to In-Memory Repository';
const READ = ['READ_CHANGES'];

type SeedChange = { id: string; title: string; comment: string; author: string; approver?: string; migrations: { namespace: string; level: number; name: string; link?: string }[]; changesOtherThanMigrations: boolean; link?: string; since: Record<string, string>; releasedBy?: Record<string, { proposer: string; approver: string }> };
type Target = { applied: Applied[]; down?: number; pageMax?: number; reads: string[] };
type Setup = { changes?: SeedChange[]; applied?: Applied[]; nobody?: Record<string, string[]>; cy?: Record<string, string[]>; url?: string; user?: string };

function migration(level: number, slug: string, namespace = 'default') {
  const name = `${String(level).padStart(4, '0')}.${slug}.yaml`;
  return { namespace, level, name, link: `https://repository.example.com/migrations/${name}` };
}

function applied(level: number, at = APPLIED, namespace = 'default'): Applied {
  return { namespace, level, applied: at };
}

function released(merged: string, at: string) {
  return { since: { development: merged, staging: at }, releasedBy: { staging: { proposer: 'ben', approver: 'ada' } } };
}

const DEPENDENCIES: SeedChange = { id: 'dependencies', title: 'Update dependencies', comment: 'Routine upgrade of the HTTP client', author: 'cy', approver: 'ada', migrations: [], changesOtherThanMigrations: true, link: 'https://repository.example.com/changes/5', ...released('2026-12-03T10:05:00.000Z', '2026-12-04T10:05:00.000Z') };
const WINTER: SeedChange = { id: 'winter', title: 'Winter offers', comment: '', author: 'ben', migrations: [migration(15, 'winter-offers')], changesOtherThanMigrations: false, link: 'https://repository.example.com/changes/6', ...released('2026-11-24T10:30:00.000Z', '2026-11-25T10:30:00.000Z') };
const PARKS: SeedChange = { id: 'parks', title: 'New parks and their prices', comment: 'Adds Kiln Park and Rockley Park with their 2027 prices', author: 'cy', approver: 'ada', migrations: [migration(16, 'new-parks'), migration(17, 'new-park-prices')], changesOtherThanMigrations: true, link: 'https://repository.example.com/changes/7', ...released('2026-12-05T11:20:00.000Z', '2026-12-11T09:57:00.000Z') };
const SEASON: SeedChange = { id: 'season', title: 'Summer season dates', comment: '', author: 'cy', approver: 'ben', migrations: [migration(18, 'summer-season-dates')], changesOtherThanMigrations: false, since: { development: '2026-12-09T14:05:00.000Z' } };
const CHANGES = [WINTER, DEPENDENCIES, PARKS, SEASON];

function filby(target: Target) {
  const answer = (body: unknown, headers: Record<string, string> = {}, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
  return {
    fetchProjections: async () => answer([]),
    fetchAdmin: async (request: Request) => {
      const url = new URL(request.url);
      if (url.pathname.endsWith('/status')) return answer({ hooks: [], notifications: { instance: polling() } });
      if (!url.pathname.endsWith('/migrations')) return answer([]);
      target.reads.push(url.search);
      if (target.down) return answer({ error: `No answer for ${url.pathname}` }, {}, target.down);
      const size = Math.min(Number(url.searchParams.get('fby_page_size') ?? 100), target.pageMax ?? 1000);
      const number = Number(url.searchParams.get('fby_page') ?? 1);
      const rows = target.applied.slice((number - 1) * size, number * size).map((each) => ({ ...each, comment: '', file: null }));
      const more = number * size < target.applied.length;
      return answer(rows, { 'X-Total-Count': String(target.applied.length), ...(more && { Link: `<${url.pathname}?fby_page=${number + 1}>; rel="next"` }) });
    },
  };
}

async function open({ changes = CHANGES, applied: reported = [applied(15)], nobody = { development: READ, staging: READ }, cy = { development: READ, staging: READ }, url = '/staging/releases', user }: Setup = {}) {
  const development: Target = { applied: reported, reads: [] };
  const staging: Target = { applied: reported, reads: [] };
  const options = {
    users: ['ada', 'ben', 'cy'].map((userName) => ({ userName, name: { ada: 'Ada Okafor', ben: 'Ben Hughes', cy: 'Cy Thomas' }[userName], password: userName })),
    access: { nobody, users: { ada: { development: READ, staging: READ }, cy } },
    seed: { changes },
  };
  const servers = [
    { name: 'Development', filby: filby(development), source: { driver: DRIVER, branch: 'main' } },
    { name: 'Staging', filby: filby(staging), source: { driver: DRIVER }, release: { from: 'Development' } },
    { name: 'Local', filby: filby({ applied: [], reads: [] }) },
  ];
  const browser = browse(createUi({ dist: DIST, servers, drivers: { [DRIVER]: { factory: createFilbyDriver, options } } }));
  if (user) await fetch('/drivers/filby-in-memory-driver/sign-in', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userName: user, password: user }) });
  renderAt(url);
  return { ...browser, development, staging };
}

function menu() {
  return within(screen.getByRole('complementary'));
}

function text(element: Element | null | undefined) {
  return element?.textContent?.replace(/\s+/g, ' ').trim();
}

function texts(within: ParentNode, selector: string) {
  return [...within.querySelectorAll(selector)].map(text);
}

async function table() {
  return waitFor(() => {
    const found = document.querySelector('table.releases');
    if (!found) throw new Error('The table of changes is not on the page');
    return found;
  });
}

async function rows() {
  return [...(await table()).querySelectorAll('tbody tr')];
}

async function row(title: string) {
  const found = (await rows()).find((each) => text(each.querySelector('.name')) === title);
  if (!found) throw new Error(`No row for ${title}`);
  return found;
}

async function titles() {
  return (await rows()).map((each) => text(each.querySelector('.name')));
}

async function statuses() {
  return (await rows()).map((each) => [text(each.querySelector('.name')), text(each.querySelector('td.standing > div:first-child')), ...texts(each, 'td.standing .detail')]);
}

function serverBar() {
  return screen.getByRole('region', { name: 'Server' });
}

function branches() {
  return document.querySelector('.branches') as HTMLElement;
}

function countdown() {
  return text(document.querySelector('.refresh span'));
}

function driverReads(sent: { path: string }[]) {
  return sent.filter(({ path: sentPath }) => sentPath === '/servers/staging/changes').length;
}

function setVisibility(state: 'visible' | 'hidden') {
  Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
  document.dispatchEvent(new Event('visibilitychange'));
}

function many(count: number): SeedChange[] {
  return Array.from({ length: count }, (_, index) => ({ id: `change-${index + 1}`, title: `Change ${index + 1}`, comment: '', author: 'ada', migrations: [migration(index + 1, 'change')], changesOtherThanMigrations: false, since: { development: new Date(Date.UTC(2026, 10, 1) + index * 3600000).toISOString() } }));
}

describe('Releases', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date(NOW), toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
    Reflect.deleteProperty(document, 'visibilityState');
  });

  describe('the menu', () => {
    it('has a Releases entry below Hooks for a server whose configuration has a source', async () => {
      await open({ url: '/staging/projections' });
      const list = await menu().findByRole('list', { name: 'Staging' });
      await waitFor(() => expect(texts(list, 'a > span:first-of-type')).toEqual(['Projections', 'Entities', 'Enums', 'Hooks', 'Releases']));
      expect(within(list).getByRole('link', { name: 'Releases' }).getAttribute('href')).toBe('/staging/releases');
    });

    it('has no Releases entry for a server with no source', async () => {
      await open({ url: '/local/projections' });
      const list = await menu().findByRole('list', { name: 'Local' });
      await waitFor(() => expect(texts(list, 'a > span:first-of-type')).toEqual(['Projections', 'Entities', 'Enums', 'Hooks']));
    });

    it('opens the Releases page of the server, and marks the entry as the page on screen', async () => {
      await open({ url: '/staging/projections' });
      fireEvent.click(await menu().findByRole('link', { name: 'Releases' }));
      await waitFor(() => expect(location.pathname).toBe('/staging/releases'));
      expect(await screen.findByRole('heading', { level: 1, name: 'Releases' })).toBeTruthy();
      expect(menu().getByRole('link', { name: 'Releases' }).getAttribute('aria-current')).toBe('page');
      expect(menu().getByRole('link', { name: /Projections/ }).getAttribute('aria-current')).toBeNull();
    });

    it('gives each server a server icon, and none a database icon', async () => {
      await open({ url: '/staging/projections' });
      const buttons = await waitFor(() => {
        const found = menu().getAllByRole('button', { name: /Development|Staging|Local/ });
        expect(found).toHaveLength(3);
        return found;
      });
      for (const button of buttons) expect(button.querySelector('svg')?.classList.contains('lucide-server')).toBe(true);
      expect(screen.getByRole('complementary').querySelector('.lucide-database')).toBeNull();
    });
  });

  describe('above the table', () => {
    it('names the server in the breadcrumb above the title', async () => {
      await open();
      await table();
      expect(text(screen.getByRole('navigation', { name: 'Breadcrumb' }))).toBe('Staging');
      expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Releases');
    });

    it('shows the branch of the upstream and the branch of the server, then the highest migration level on that branch', async () => {
      await open();
      await table();
      expect(texts(branches(), ':scope > span')).toEqual(['main', 'staging', 'Migration level 17']);
      expect(within(branches()).getByRole('img', { name: 'to' })).toBeTruthy();
      expect(branches().querySelector('.level .lucide-database')).toBeTruthy();
    });

    it('shows one branch for a server with no upstream', async () => {
      await open({ url: '/development/releases' });
      await table();
      expect(texts(branches(), ':scope > span')).toEqual(['main', 'Migration level 18']);
      expect(within(branches()).queryByRole('img', { name: 'to' })).toBeNull();
    });

    it('shows the server, the highest migration level applied to it, and how many changes are pending on every page together', async () => {
      const changes = [...many(8)];
      await open({ changes, applied: [applied(2), applied(1)], url: '/development/releases' });
      await table();
      expect(texts(serverBar(), ':scope > span')).toEqual(['Development', 'Migration level 2', '6 changes pending']);
      expect(serverBar().querySelector(':scope > .lucide-server')).toBeTruthy();
      expect(await rows()).toHaveLength(5);
    });

    it('counts one pending change in the singular', async () => {
      await open({ applied: [applied(15)] });
      await table();
      expect(text(serverBar().querySelector('.pending'))).toBe('1 change pending');
    });

    it('says Up to date beside a tick when nothing is pending', async () => {
      await open({ applied: [applied(17), applied(16), applied(15)] });
      await table();
      expect(text(serverBar().querySelector('.pending'))).toBe('Up to date');
      expect(serverBar().querySelector('.pending .lucide-check')).toBeTruthy();
    });

    it("leaves Filby's own migrations out of the level of the server", async () => {
      await open({ applied: [applied(40, APPLIED, 'filby'), applied(15)] });
      await table();
      expect(texts(serverBar(), '.level')).toEqual(['Migration level 15']);
    });

    it('names each namespace when the branch or the server has more than one', async () => {
      const prices = { ...SEASON, migrations: [migration(18, 'summer-season-dates'), migration(3, 'season-prices', 'prices')], ...released('2026-12-09T14:05:00.000Z', '2026-12-10T14:05:00.000Z') };
      await open({ changes: [WINTER, prices], applied: [applied(18), applied(15), applied(2, APPLIED, 'prices')] });
      expect(texts(await row('Summer season dates'), '.level')).toEqual(['Migration level default 18', 'Migration level prices 3']);
      expect(texts(branches(), '.level')).toEqual(['Migration level default 18', 'Migration level prices 3']);
      expect(texts(serverBar(), '.level')).toEqual(['Migration level default 18', 'Migration level prices 2']);
    });
  });

  describe('the table', () => {
    it('has one row for each change on the branch of the server, newest first', async () => {
      await open();
      expect(texts(await table(), 'thead th')).toEqual(['Change', 'Type', 'Author', 'Status', '']);
      expect(await titles()).toEqual(['New parks and their prices', 'Update dependencies', 'Winter offers']);
    });

    it('links the title to the change in the system that holds it, and marks the link as leaving Filby', async () => {
      await open();
      const link = (await row('New parks and their prices')).querySelector('a.name') as HTMLAnchorElement;
      expect([link.getAttribute('href'), link.target, link.rel]).toEqual(['https://repository.example.com/changes/7', '_blank', 'noreferrer']);
      expect(link.querySelector('.lucide-arrow-up-right')).toBeTruthy();
    });

    it('shows a title with no link, or with a link that is not a web address, as text', async () => {
      await open({ changes: [{ ...WINTER, link: 'javascript:alert(1)' }, { ...DEPENDENCIES, link: undefined }] });
      expect((await table()).querySelector('a.name')).toBeNull();
      expect(await titles()).toEqual(['Update dependencies', 'Winter offers']);
    });

    it('shows the levels a change adds after its title, as one number or as a range', async () => {
      await open();
      expect(texts(await row('New parks and their prices'), '.level')).toEqual(['Migration level 16–17']);
      expect(texts(await row('Winter offers'), '.level')).toEqual(['Migration level 15']);
      expect(texts(await row('Update dependencies'), '.level')).toEqual([]);
      expect((await row('Winter offers')).querySelector('.level .lucide-database')).toBeTruthy();
    });

    it('shows the comment beneath the title, and each migration beneath that, linked to its file', async () => {
      await open();
      const parks = await row('New parks and their prices');
      expect(text(parks.querySelector('.comment'))).toBe('Adds Kiln Park and Rockley Park with their 2027 prices');
      expect(texts(parks, '.files li')).toEqual(['0016.new-parks.yaml', '0017.new-park-prices.yaml']);
      const file = parks.querySelector('.files a') as HTMLAnchorElement;
      expect([file.getAttribute('href'), file.target]).toEqual(['https://repository.example.com/migrations/0016.new-parks.yaml', '_blank']);
      expect(file.querySelector('.lucide-arrow-up-right')).toBeTruthy();
      expect((await row('Winter offers')).querySelector('.comment')).toBeNull();
      expect((await row('Update dependencies')).querySelector('.files')).toBeNull();
    });

    it('says whether a change adds migrations, code or both', async () => {
      await open();
      expect((await rows()).map((each) => text(each.querySelector('td.type')))).toEqual(['Migrations and code', 'Code only', 'Migrations only']);
    });

    it('names the author, with the approver beneath when there is one', async () => {
      await open();
      expect((await rows()).map((each) => text(each.querySelector('td.author')))).toEqual(['Cy ThomasApproved by Ada Okafor', 'Cy ThomasApproved by Ada Okafor', 'Ben Hughes']);
    });

    it('leaves the last column empty', async () => {
      await open();
      expect((await rows()).map((each) => each.querySelector('td:last-child')?.childNodes.length)).toEqual([0, 0, 0]);
    });

    it('does not open the change when a row is clicked away from its title', async () => {
      await open();
      const click = vi.spyOn(HTMLAnchorElement.prototype, 'click');
      fireEvent.click((await row('Winter offers')).querySelector('td.type') as HTMLElement);
      expect(click).not.toHaveBeenCalled();
      expect(location.pathname).toBe('/staging/releases');
    });

    it('says No changes for a branch that has none', async () => {
      await open({ changes: [] });
      expect(await screen.findByText('No changes')).toBeTruthy();
      expect(text(serverBar().querySelector('.pending'))).toBe('Up to date');
      expect(branches().querySelector('.level')).toBeNull();
    });
  });

  describe('statuses', () => {
    it('is Awaiting deployment since the merge while the server has applied none of the migrations of a change', async () => {
      await open({ url: '/development/releases' });
      expect((await statuses())[0]).toEqual(['Summer season dates', 'Awaiting deployment', `2 days ago · ${formatDateTime('2026-12-09T14:05:00.000Z')}`]);
    });

    it('is Deployed since the server applied the migrations of a change', async () => {
      await open({ url: '/development/releases', applied: [applied(18, '2026-12-11T08:00:00.000Z'), applied(15)] });
      expect((await statuses())[0]).toEqual(['Summer season dates', 'Deployed', `2 hours ago · ${formatDateTime('2026-12-11T08:00:00.000Z')}`]);
    });

    it('is Merged since the merge for a change that adds no migrations, and never Deployed', async () => {
      await open({ url: '/development/releases', applied: [applied(18), applied(17), applied(16), applied(15)] });
      expect((await statuses())[2]).toEqual(['Update dependencies', 'Merged', `8 days ago · ${formatDateTime('2026-12-03T10:05:00.000Z')}`]);
      expect((await statuses()).map(([, status]) => status)).toEqual(['Deployed', 'Deployed', 'Merged', 'Deployed']);
    });

    it('is Partially deployed, with a mark after it and on each migration that was not applied, and never says that a migration failed', async () => {
      await open({ url: '/development/releases', applied: [applied(16), applied(15)] });
      const parks = await row('New parks and their prices');
      expect(text(parks.querySelector('td.standing > div:first-child'))).toBe('Partially deployed');
      expect(parks.querySelector('td.standing > div:first-child .unapplied')).toBeTruthy();
      expect([...parks.querySelectorAll('.files li')].map((file) => [text(file), file.querySelector('.unapplied')?.getAttribute('aria-label') ?? null])).toEqual([
        ['0016.new-parks.yaml', null],
        ['0017.new-park-prices.yaml', 'Not applied'],
      ]);
      expect(text(serverBar().querySelector('.pending'))).toBe('2 changes pending');
      expect((await table()).querySelectorAll('.unapplied')).toHaveLength(2);
      expect(document.body.textContent).not.toMatch(/fail/i);
    });

    it('names the release first for a change that a release carried to the server', async () => {
      await open();
      expect((await statuses())[0]).toEqual(['New parks and their prices', 'Awaiting deployment', `Released by Ben Hughes, approved by Ada Okafor 3 minutes ago · ${formatDateTime('2026-12-11T09:57:00.000Z')}`]);
      expect((await statuses())[1]).toEqual(['Update dependencies', 'Merged', `Released by Ben Hughes, approved by Ada Okafor 7 days ago · ${formatDateTime('2026-12-04T10:05:00.000Z')}`]);
    });

    it('names the release on a line of its own for a deployed change, whose time is when the server applied it', async () => {
      await open();
      expect((await statuses())[2]).toEqual(['Winter offers', 'Deployed', 'Released by Ben Hughes, approved by Ada Okafor', `1 day ago · ${formatDateTime(APPLIED)}`]);
    });

    it('shows statuses as text, with none in a badge', async () => {
      await open();
      expect((await table()).querySelector('.badge')).toBeNull();
    });
  });

  describe('paging', () => {
    it('shows five rows to a page by default, with the paging control of the documents tables', async () => {
      await open({ changes: many(12), url: '/development/releases' });
      expect(await titles()).toEqual(['Change 12', 'Change 11', 'Change 10', 'Change 9', 'Change 8']);
      const pager = document.querySelector('.pager') as HTMLElement;
      expect(text(pager.querySelector('span'))).toBe('1–5 of 12');
      expect((within(pager).getByLabelText('Page size') as HTMLInputElement).value).toBe('5');
      fireEvent.click(within(pager).getByRole('button', { name: 'Next page' }));
      await waitFor(async () => expect(await titles()).toEqual(['Change 7', 'Change 6', 'Change 5', 'Change 4', 'Change 3']));
      expect(location.search).toBe('?fby_page=2');
    });

    it('takes another page size', async () => {
      await open({ changes: many(12), url: '/development/releases' });
      await table();
      fireEvent.change(within(document.querySelector('.pager') as HTMLElement).getByLabelText('Page size'), { target: { value: '10' } });
      await waitFor(async () => expect(await rows()).toHaveLength(10));
      expect(location.search).toBe('?fby_page_size=10');
    });
  });

  describe('refreshing', () => {
    it('counts down to the next refresh beside a Refresh button', async () => {
      await open();
      await table();
      expect(countdown()).toBe('Refreshes in 60s');
      expect(screen.getByRole('button', { name: 'Refresh' })).toBeTruthy();
      await vi.advanceTimersByTimeAsync(12000);
      expect(countdown()).toBe('Refreshes in 48s');
    });

    it('reads the branch and the server again every 60 seconds, and starts the countdown again', async () => {
      const { sent, staging } = await open();
      await table();
      expect([driverReads(sent), staging.reads.length]).toEqual([1, 1]);
      await vi.advanceTimersByTimeAsync(59000);
      expect([driverReads(sent), staging.reads.length]).toEqual([1, 1]);
      staging.applied = [applied(17, '2026-12-11T10:00:30.000Z'), applied(16, '2026-12-11T10:00:30.000Z'), applied(15)];
      await vi.advanceTimersByTimeAsync(1000);
      await waitFor(() => expect(text(serverBar().querySelector('.pending'))).toBe('Up to date'));
      expect([driverReads(sent), staging.reads.length]).toEqual([2, 2]);
      expect((await statuses())[0]).toEqual(['New parks and their prices', 'Deployed', 'Released by Ben Hughes, approved by Ada Okafor', `just now · ${formatDateTime('2026-12-11T10:00:30.000Z')}`]);
      await waitFor(() => expect(countdown()).toBe('Refreshes in 60s'));
    });

    it('refreshes at once when Refresh is pressed, and starts the countdown again', async () => {
      const { sent, staging } = await open();
      await table();
      await vi.advanceTimersByTimeAsync(20000);
      expect(countdown()).toBe('Refreshes in 40s');
      staging.applied = [applied(17), applied(16), applied(15)];
      fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
      await waitFor(() => expect(text(serverBar().querySelector('.pending'))).toBe('Up to date'));
      expect([driverReads(sent), staging.reads.length]).toEqual([2, 2]);
      await waitFor(() => expect(countdown()).toBe('Refreshes in 60s'));
    });

    it('keeps the table and its page on screen while it refreshes', async () => {
      await open({ changes: many(12), url: '/development/releases?fby_page=2' });
      expect(await titles()).toEqual(['Change 7', 'Change 6', 'Change 5', 'Change 4', 'Change 3']);
      fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
      expect(document.querySelector('table.releases')).toBeTruthy();
      expect(screen.queryByText('Loading…')).toBeNull();
      await waitFor(() => expect(countdown()).toBe('Refreshes in 60s'));
      expect(await titles()).toEqual(['Change 7', 'Change 6', 'Change 5', 'Change 4', 'Change 3']);
    });

    it('does not refresh while the browser tab is hidden, and refreshes when the tab is shown again', async () => {
      const { sent, staging } = await open();
      await table();
      setVisibility('hidden');
      await vi.advanceTimersByTimeAsync(180000);
      expect([driverReads(sent), staging.reads.length]).toEqual([1, 1]);
      setVisibility('visible');
      await waitFor(() => expect([driverReads(sent), staging.reads.length]).toEqual([2, 2]));
      await waitFor(() => expect(countdown()).toBe('Refreshes in 60s'));
    });

    it('stops refreshing when the user leaves the page', async () => {
      const { sent } = await open();
      await table();
      fireEvent.click(menu().getByRole('link', { name: /Hooks/ }));
      await waitFor(() => expect(location.pathname).toBe('/staging/hooks'));
      await vi.advanceTimersByTimeAsync(120000);
      expect(driverReads(sent)).toBe(1);
    });

    it('reads every page of the applied migrations', async () => {
      const { staging } = await open({ applied: [applied(17), applied(16), applied(15)] });
      await table();
      staging.pageMax = 2;
      fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
      await waitFor(() => expect(staging.reads.slice(1)).toEqual(['?fby_page=1&fby_page_size=1000', '?fby_page=2&fby_page_size=1000']));
      await waitFor(() => expect(text(serverBar().querySelector('.pending'))).toBe('Up to date'));
    });
  });

  describe('without a signed-in user', () => {
    it('shows the rows where the driver can read without one', async () => {
      await open();
      expect(await titles()).toHaveLength(3);
      expect(screen.queryByText(/You must be signed in/)).toBeNull();
    });

    it('shows a message and a sign-in button in place of the table where the driver can show nothing, and asks the driver for no changes', async () => {
      const { sent } = await open({ nobody: {} });
      expect(await screen.findByText('You must be signed in to In-Memory Repository to see release details')).toBeTruthy();
      expect(within(screen.getByRole('main')).getByRole('button', { name: SIGN_IN })).toBeTruthy();
      expect(document.querySelector('table.releases')).toBeNull();
      expect(driverReads(sent)).toBe(0);
      expect(texts(serverBar(), ':scope > span')).toEqual(['Staging', 'Migration level 15']);
      expect(texts(branches(), ':scope > span')).toEqual(['main', 'staging']);
    });

    it('starts the sign-in of the banner from the button, and shows the rows once the user has signed in', async () => {
      await open({ nobody: {} });
      fireEvent.click(await within(screen.getByRole('main')).findByRole('button', { name: SIGN_IN }));
      const banner = within(screen.getByRole('region', { name: 'Sign in' }));
      fireEvent.input(await banner.findByLabelText('User name'), { target: { value: 'ada' } });
      fireEvent.input(banner.getByLabelText('Password'), { target: { value: 'ada' } });
      fireEvent.click(banner.getByRole('button', { name: 'Sign in' }));
      expect(await titles()).toHaveLength(3);
      expect(screen.queryByText(/You must be signed in/)).toBeNull();
    });

    it('shows the message again once the user signs out', async () => {
      await open({ nobody: {}, user: 'ada' });
      expect(await titles()).toHaveLength(3);
      fireEvent.click(menu().getByRole('button', { name: 'Sign out' }));
      expect(await screen.findByText('You must be signed in to In-Memory Repository to see release details')).toBeTruthy();
      expect(document.querySelector('table.releases')).toBeNull();
    });
  });

  describe('a branch that cannot be read', () => {
    it('shows what the driver said in place of the table, and still shows the server', async () => {
      await open({ nobody: {}, cy: { development: READ }, user: 'cy' });
      expect(text(await screen.findByRole('alert'))).toBe('Cy Thomas is not permitted to read the changes on staging');
      expect(document.querySelector('table.releases')).toBeNull();
      expect(texts(serverBar(), ':scope > span')).toEqual(['Staging', 'Migration level 15']);
    });

    it('shows an error in place of the table when the driver fails', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const driver = createFilbyDriver({ options: { users: [], access: { nobody: { staging: ['READ_CHANGES'] } } }, servers: [{ id: 'staging', name: 'Staging', source: {} }] });
      driver.listChanges = async () => {
        throw new Error('The repository is down');
      };
      browse(createUi({ dist: DIST, servers: [{ name: 'Staging', filby: filby({ applied: [applied(15)], reads: [] }), source: { driver: DRIVER } }], drivers: { [DRIVER]: driver } }));
      renderAt('/staging/releases');
      expect(text(await screen.findByRole('alert'))).toBe(`Error 502 The driver '${DRIVER}' failed`);
      expect(texts(serverBar(), ':scope > span')).toEqual(['Staging', 'Migration level 15']);
    });
  });

  describe('a server that does not answer', () => {
    it('still shows the changes on the branch, with those that add migrations awaiting deployment', async () => {
      const { staging } = await open();
      await table();
      staging.down = 502;
      fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
      await waitFor(() => expect(text(serverBar().querySelector('.pending'))).toBe('Not responding'));
      expect((await statuses()).map(([title, status]) => [title, status])).toEqual([
        ['New parks and their prices', 'Awaiting deployment'],
        ['Update dependencies', 'Merged'],
        ['Winter offers', 'Awaiting deployment'],
      ]);
      expect(texts(serverBar(), ':scope > span')).toEqual(['Staging', 'Not responding']);
      expect(texts(branches(), ':scope > span')).toEqual(['main', 'staging', 'Migration level 17']);
      expect(document.body.textContent).not.toMatch(/fail|Up to date/i);
    });

    it('says so from the first reading, for a server at an address that cannot be reached', async () => {
      const servers = [{ name: 'Staging', url: 'http://localhost:1', source: { driver: DRIVER } }];
      const options = { users: [{ userName: 'ben', name: 'Ben Hughes', password: 'ben' }], access: { nobody: { staging: READ } }, seed: { changes: [{ ...WINTER, since: { staging: '2026-11-25T10:30:00.000Z' }, releasedBy: undefined }] } };
      browse(createUi({ dist: DIST, servers, drivers: { [DRIVER]: { factory: createFilbyDriver, options } } }));
      const toUi = globalThis.fetch;
      vi.stubGlobal('fetch', (input: string | URL, init?: RequestInit) => (String(input).startsWith('http://localhost:1') ? Promise.reject(new TypeError('fetch failed')) : toUi(input, init)));
      renderAt('/staging/releases');
      expect((await statuses()).map(([title, status]) => [title, status])).toEqual([['Winter offers', 'Awaiting deployment']]);
      expect(texts(serverBar(), ':scope > span')).toEqual(['Staging', 'Not responding']);
    });
  });

  describe('a server that answers without its applied migrations', () => {
    it.each([404, 500])('says that the migrations are unavailable, and not that the server is not responding, after a %i', async (status) => {
      const { staging } = await open();
      await table();
      staging.down = status;
      fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
      await waitFor(() => expect(texts(serverBar(), ':scope > span')).toEqual(['Staging', 'Migrations unavailable']));
      expect((await statuses()).map(([title, status]) => [title, status])).toEqual([
        ['New parks and their prices', 'Awaiting deployment'],
        ['Update dependencies', 'Merged'],
        ['Winter offers', 'Awaiting deployment'],
      ]);
    });
  });

  it('has no page for a server with no source', async () => {
    await open({ url: '/local/releases' });
    expect(text(await screen.findByRole('alert'))).toBe('Error 404 No screen for /local/releases');
  });
});
