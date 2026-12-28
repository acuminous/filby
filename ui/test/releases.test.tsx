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
const SIGN_IN = 'Sign in to In-Memory Stub';
const READ = ['READ_CHANGES'];

type SeedChange = { id: string; title: string; comment: string; author: string; approver?: string; migrations: { namespace: string; level: number; name: string; link?: string }[]; changeTypes: ('MIGRATIONS' | 'CODE' | 'MIGRATION_EDITS')[]; packageVersion?: string; link?: string; since: Record<string, string>; releasedBy?: Record<string, { proposer: string; proposedAt?: string; approver: string; approvedAt?: string; merger?: string }> };
type Down = number | 'no connection' | 'timeout' | 'malformed';
type Target = { applied: Applied[]; down?: Down; pageMax?: number; reads: string[]; versions?: (string | null)[]; instances?: Down | { body: unknown } };
type Memory = { arrive(title: string): void };
type Setup = { changes?: SeedChange[]; applied?: Applied[]; nobody?: Record<string, string[]>; cy?: Record<string, string[]>; url?: string; user?: string; hidden?: string[]; releases?: Record<string, string | number>; between?: (page: number, memory: Memory) => void; versions?: Target['versions']; instances?: Target['instances']; packageVersions?: boolean };

function migration(level: number, slug: string, namespace = 'default') {
  const name = `${String(level).padStart(4, '0')}.${slug}.yaml`;
  return { namespace, level, name, link: `https://repository.example.com/migrations/${name}` };
}

function applied(level: number, at = APPLIED, namespace = 'default'): Applied {
  return { namespace, level, applied: at };
}

function released(merged: string, at: string) {
  return { since: { 'parks-development': merged, 'parks-staging': at }, releasedBy: { 'parks-staging': { proposer: 'ben', approver: 'ada' } } };
}

const DEPENDENCIES: SeedChange = { id: 'dependencies', title: 'Update dependencies', comment: 'Routine upgrade of the HTTP client', author: 'cy', approver: 'ada', migrations: [], changeTypes: ['CODE'], link: 'https://repository.example.com/changes/5', ...released('2026-12-03T10:05:00.000Z', '2026-12-04T10:05:00.000Z') };
const WINTER: SeedChange = { id: 'winter', title: 'Winter offers', comment: '', author: 'ben', migrations: [migration(15, 'winter-offers')], changeTypes: ['MIGRATIONS'], link: 'https://repository.example.com/changes/6', ...released('2026-11-24T10:30:00.000Z', '2026-11-25T10:30:00.000Z') };
const PARKS: SeedChange = { id: 'parks', title: 'New parks and their prices', comment: 'Adds Kiln Park and Rockley Park with their 2027 prices', author: 'cy', approver: 'ada', migrations: [migration(16, 'new-parks'), migration(17, 'new-park-prices')], changeTypes: ['MIGRATIONS', 'CODE'], link: 'https://repository.example.com/changes/7', ...released('2026-12-05T11:20:00.000Z', '2026-12-11T09:57:00.000Z') };
const SEASON: SeedChange = { id: 'season', title: 'Summer season dates', comment: '', author: 'cy', approver: 'ben', migrations: [migration(18, 'summer-season-dates')], changeTypes: ['MIGRATIONS'], since: { 'parks-development': '2026-12-09T14:05:00.000Z' } };
const WORDING: SeedChange = { id: 'wording', title: 'VAT rate wording', comment: '', author: 'ben', migrations: [], changeTypes: ['MIGRATION_EDITS'], since: { 'parks-development': '2026-12-11T09:00:00.000Z' } };
const CHANGES = [WINTER, DEPENDENCIES, PARKS, SEASON];

function filby(target: Target) {
  const answer = (body: unknown, headers: Record<string, string> = {}, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
  return {
    fetchProjections: async () => answer([]),
    fetchAdmin: async (request: Request) => {
      const url = new URL(request.url);
      if (url.pathname.endsWith('/status')) return answer({ hooks: [], notifications: { instance: polling() } });
      const instances = url.pathname.endsWith('/instances');
      if (!instances && !url.pathname.endsWith('/migrations')) return answer([]);
      if (!instances) target.reads.push(url.search);
      const down = target.down ?? (instances ? target.instances : undefined);
      if (down === 'no connection') throw new TypeError('fetch failed');
      if (down === 'timeout') throw new DOMException('The operation timed out', 'TimeoutError');
      if (down === 'malformed') return new Response('<html>Welcome</html>', { headers: { 'Content-Type': 'text/html' } });
      if (typeof down === 'object') return answer(down.body);
      if (down) return answer({ error: `No answer for ${url.pathname}` }, {}, down);
      if (instances) return answer((target.versions ?? []).map((version, index) => ({ id: `00000000-0000-4000-8000-00000000000${index}`, version, started: APPLIED, refreshed: NOW })));
      const size = Math.min(Number(url.searchParams.get('fby_page_size') ?? 100), target.pageMax ?? 1000);
      const number = Number(url.searchParams.get('fby_page') ?? 1);
      const rows = target.applied.slice((number - 1) * size, number * size).map((each) => ({ ...each, comment: '', file: null }));
      const more = number * size < target.applied.length;
      return answer(rows, { 'X-Total-Count': String(target.applied.length), ...(more && { Link: `<${url.pathname}?fby_page=${number + 1}>; rel="next"` }) });
    },
  };
}

async function open({ changes = CHANGES, applied: reported = [applied(15)], nobody = { 'parks-development': READ, 'parks-staging': READ }, cy = { 'parks-development': READ, 'parks-staging': READ }, url = '/parks-staging/releases', user, hidden = [], releases, between, versions, instances }: Setup = {}) {
  const development: Target = url.startsWith('/parks-development') ? { applied: reported, reads: [], versions, instances } : { applied: reported, reads: [] };
  const staging: Target = { applied: reported, reads: [], versions, instances };
  const options = {
    users: ['ada', 'ben', 'cy'].map((userName) => ({ userName, name: { ada: 'Ada Okafor', ben: 'Ben Hughes', cy: 'Cy Thomas' }[userName], password: userName })),
    access: { nobody, users: { ada: { 'parks-development': READ, 'parks-staging': READ }, cy } },
    seed: { changes: changes.map((each) => ({ packageVersion: '0.0.0', ...each })) },
  };
  const servers = [
    { name: 'Parks', environment: 'Development', filby: filby(development), source: { driver: DRIVER, branch: 'main' } },
    { name: 'Parks', environment: 'Staging', filby: filby(staging), source: { driver: DRIVER }, upstream: 'Development' },
    { name: 'Local', filby: filby({ applied: [], reads: [] }) },
  ];
  const made = createFilbyDriver({ options: options as Parameters<typeof createFilbyDriver>[0]['options'], servers: [{ id: 'parks-development', name: 'Development', source: { branch: 'main' } }, { id: 'parks-staging', name: 'Staging', source: {}, upstream: 'parks-development' }] });
  const unseen = new Set(hidden);
  const driver: Memory = { arrive: (title) => void unseen.delete(title) };
  const listChanges = made.listChanges.bind(made);
  made.listChanges = async (request) => {
    const every = await listChanges({ ...request, page: { number: 1, size: 1000 } });
    if (!every.ok) return every;
    const seen = every.value.items.filter(({ title }) => !unseen.has(title));
    const start = (request.page.number - 1) * request.page.size;
    if (url.startsWith(`/${request.server}/`)) between?.(request.page.number, driver);
    return { ok: true, value: { items: seen.slice(start, start + request.page.size), more: start + request.page.size < seen.length } };
  };
  const browser = browse(createUi({ dist: DIST, servers, drivers: { [DRIVER]: made }, ...(releases && { releases }) } as never));
  if (user) await fetch('/drivers/filby-in-memory-driver/sign-in', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userName: user, password: user }) });
  renderAt(url);
  return { ...browser, development, staging, driver };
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
  return [...(await table()).querySelectorAll('tbody tr:not(.notices)')];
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
  return sent.filter(({ path: sentPath }) => sentPath.startsWith('/servers/parks-staging/changes?')).length;
}

function setVisibility(state: 'visible' | 'hidden') {
  Object.defineProperty(document, 'visibilityState', { value: state, configurable: true });
  document.dispatchEvent(new Event('visibilitychange'));
}

function many(count: number): SeedChange[] {
  return Array.from({ length: count }, (_, index) => ({ id: `change-${index + 1}`, title: `Change ${index + 1}`, comment: '', author: 'ada', migrations: [migration(index + 1, 'change')], changeTypes: ['MIGRATIONS'], since: { 'parks-development': new Date(Date.UTC(2026, 10, 1) + index * 3600000).toISOString() } }));
}

function authorOf(row: Element) {
  const cell = row.querySelector('td.author')?.cloneNode(true) as HTMLElement;
  for (const moment of cell.querySelectorAll('.moment')) moment.remove();
  return [...cell.children].map((line) => (line.textContent ?? '').trim()).join(' / ');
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
      await open({ url: '/parks-staging/projections' });
      const list = await menu().findByRole('list', { name: 'Staging' });
      await waitFor(() => expect(texts(list, 'a > span:first-of-type')).toEqual(['Projections', 'Entities', 'Enums', 'Hooks', 'Releases']));
      expect(within(list).getByRole('link', { name: 'Releases' }).getAttribute('href')).toBe('/parks-staging/releases');
    });

    it('has no Releases entry for a server with no source', async () => {
      await open({ url: '/local/projections' });
      const list = await menu().findByRole('list', { name: 'Local' });
      await waitFor(() => expect(texts(list, 'a > span:first-of-type')).toEqual(['Projections', 'Entities', 'Enums', 'Hooks']));
    });

    it('opens the Releases page of the server, and marks the entry as the page on screen', async () => {
      await open({ url: '/parks-staging/projections' });
      fireEvent.click(await menu().findByRole('link', { name: 'Releases' }));
      await waitFor(() => expect(location.pathname).toBe('/parks-staging/releases'));
      expect(await screen.findByRole('heading', { level: 1, name: 'Releases' })).toBeTruthy();
      expect(menu().getByRole('link', { name: 'Releases' }).getAttribute('aria-current')).toBe('page');
      expect(menu().getByRole('link', { name: /Projections/ }).getAttribute('aria-current')).toBeNull();
    });

    it('gives each server a server icon, and none a database icon', async () => {
      await open({ url: '/parks-staging/projections' });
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
    it('names the page, then the server, in the title of the browser tab', async () => {
      await open();
      await table();
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(document.title).toBe('Releases · Parks Staging · Filby');
    });

    it('names the server in the breadcrumb above the title', async () => {
      await open();
      await table();
      expect(text(screen.getByRole('navigation', { name: 'Breadcrumb' }))).toBe('ParksStaging');
      expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Releases');
    });

    it('shows the branch of the upstream and the branch of the server, then the highest migration level on that branch', async () => {
      await open();
      await table();
      expect(texts(branches(), ':scope > span')).toEqual(['main', 'parks-staging', 'Migration level 17']);
      expect(within(branches()).getByRole('img', { name: 'to' })).toBeTruthy();
      expect(branches().querySelector('.level .lucide-database')).toBeTruthy();
    });

    it('shows one branch for a server with no upstream', async () => {
      await open({ url: '/parks-development/releases' });
      await table();
      expect(texts(branches(), ':scope > span')).toEqual(['main', 'Migration level 18']);
      expect(within(branches()).queryByRole('img', { name: 'to' })).toBeNull();
    });

    it('shows the server, the highest migration level applied to it, and how many changes are pending on every page together', async () => {
      const changes = [...many(8)];
      await open({ changes, applied: [applied(2), applied(1)], url: '/parks-development/releases' });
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

    it('shows an upward arrow before the count, hidden from assistive technology and with no title', async () => {
      await open({ applied: [applied(15)] });
      await table();
      const arrow = serverBar().querySelector('.pending > .lucide-arrow-up:first-child');
      expect(arrow?.getAttribute('aria-hidden')).toBe('true');
      expect(serverBar().querySelector('.pending [title], .pending title')).toBeNull();
      expect(serverBar().querySelector('.pending .lucide-check')).toBeNull();
    });

    it('says Up to date beside a tick when nothing is pending', async () => {
      await open({ applied: [applied(17), applied(16), applied(15)] });
      await table();
      expect(text(serverBar().querySelector('.pending'))).toBe('Up to date');
      expect(serverBar().querySelector('.pending .lucide-check')).toBeTruthy();
      expect(serverBar().querySelector('.pending .lucide-arrow-up')).toBeNull();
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
      expect(texts(await table(), 'thead th')).toEqual(['Change', 'Author', 'Status', '']);
      expect(await titles()).toEqual(['Summer season dates', 'New parks and their prices', 'Update dependencies', 'Winter offers']);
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

    it('marks a change that edits existing migrations with a tag of its own, after whatever other tags the change has', async () => {
      await open({ url: '/parks-development/releases', changes: [WINTER, DEPENDENCIES, PARKS, { ...SEASON, changeTypes: ['MIGRATIONS', 'MIGRATION_EDITS'] }, WORDING] });
      const cell = (await row('VAT rate wording')).querySelector('td.change') as HTMLElement;
      expect([...cell.children].map((child) => child.className)).toEqual(['name', 'tags']);
      expect(texts(cell.querySelector('.tags') as HTMLElement, ':scope > span')).toEqual(['Migration edits']);
      expect(cell.querySelector('.tags .edits .lucide-file-pen')).toBeTruthy();
      expect(texts((await row('Summer season dates')).querySelector('.tags') as HTMLElement, ':scope > span')).toEqual(['Migration level 18', 'Migration edits']);
      expect(texts(await table(), '.edits')).toEqual(['Migration edits', 'Migration edits']);
    });

    it('puts the tags of a change on a row of their own, beneath the title and above the comment', async () => {
      await open({ versions: ['1.5.0'] });
      const cell = (await row('New parks and their prices')).querySelector('td.change') as HTMLElement;
      expect([...cell.children].map((child) => child.className)).toEqual(['name', 'tags', 'detail comment', 'files']);
      await waitFor(() => expect(texts(cell.querySelector('.tags') as HTMLElement, ':scope > span')).toEqual(['Migration level 16–17', 'Package version 0.0.0']));
      expect(cell.querySelector('.name .level, .name .version')).toBeNull();
      expect([...((await row('Winter offers')).querySelector('td.change') as HTMLElement).children].map((child) => child.className)).toEqual(['name', 'tags', 'files']);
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

    it('puts the line of branches between the server bar and the table of changes', async () => {
      await open();
      await table();
      expect(branches().previousElementSibling).toBe(serverBar());
      expect(branches().nextElementSibling?.querySelector('table.releases')).toBeTruthy();
    });

    it('names the author, with the approver beneath when there is one', async () => {
      await open();
      expect((await rows()).map((each) => authorOf(each))).toEqual(['Cy Thomas / Approved on Development by Ben Hughes', 'Cy Thomas / Approved on Development by Ada Okafor', 'Cy Thomas / Approved on Development by Ada Okafor', 'Ben Hughes']);
    });

    it('says on which server a change was approved as a draft, and when', async () => {
      await open();
      const lines = [...((await rows())[2]?.querySelectorAll('td.author .detail') ?? [])].map(text);
      expect(lines).toEqual([`Approved on Development by Ada Okafor 8 days ago · ${formatDateTime('2026-12-03T10:05:00.000Z')}`]);
    });

    it('leaves the last column empty', async () => {
      await open();
      expect((await rows()).map((each) => each.querySelector('td:last-child')?.childNodes.length)).toEqual([0, 0, 0, 0]);
    });

    it('does not open the change when a row is clicked away from its title', async () => {
      await open();
      const click = vi.spyOn(HTMLAnchorElement.prototype, 'click');
      fireEvent.click((await row('Winter offers')).querySelector('td.author') as HTMLElement);
      expect(click).not.toHaveBeenCalled();
      expect(location.pathname).toBe('/parks-staging/releases');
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
      await open({ url: '/parks-development/releases' });
      expect((await statuses())[0]).toEqual(['Summer season dates', 'Awaiting deployment', `2 days ago · ${formatDateTime('2026-12-09T14:05:00.000Z')}`]);
    });

    it('is Merged since the merge for a change that only edits existing migrations, which is not counted as pending', async () => {
      await open({ url: '/parks-development/releases', changes: [...CHANGES, WORDING], applied: [applied(15)] });
      expect((await statuses())[0]).toEqual(['VAT rate wording', 'Merged', `1 hour ago · ${formatDateTime('2026-12-11T09:00:00.000Z')}`]);
      expect((await statuses()).map(([, status]) => status)).toEqual(['Merged', 'Awaiting deployment', 'Awaiting deployment', 'Merged', 'Deployed']);
      expect(text(serverBar().querySelector('.pending'))).toBe('2 changes pending');
    });

    it('is Deployed since the server applied the migrations of a change', async () => {
      await open({ url: '/parks-development/releases', applied: [applied(18, '2026-12-11T08:00:00.000Z'), applied(15)] });
      expect((await statuses())[0]).toEqual(['Summer season dates', 'Deployed', `2 hours ago · ${formatDateTime('2026-12-11T08:00:00.000Z')}`]);
    });

    it('is Merged since the merge for a change that adds no migrations, and never Deployed', async () => {
      await open({ url: '/parks-development/releases', applied: [applied(15)] });
      expect((await statuses())[2]).toEqual(['Update dependencies', 'Merged', `8 days ago · ${formatDateTime('2026-12-03T10:05:00.000Z')}`]);
      expect((await statuses()).map(([, status]) => status)).toEqual(['Awaiting deployment', 'Awaiting deployment', 'Merged', 'Deployed']);
    });

    it('is Partially deployed, with a mark after it and on each migration that was not applied, and never says that a migration failed', async () => {
      await open({ url: '/parks-development/releases', applied: [applied(16), applied(15)] });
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

    it('says who proposed, approved and merged the release that carried a change to the server, each with its time', async () => {
      await open();
      expect((await statuses())[1]).toEqual(['New parks and their prices', 'Awaiting deployment', `Proposed by Ben Hughes 3 minutes ago · ${formatDateTime('2026-12-11T09:57:00.000Z')}`, `Approved by Ada Okafor 3 minutes ago · ${formatDateTime('2026-12-11T09:57:00.000Z')}`, `Merged by Ada Okafor 3 minutes ago · ${formatDateTime('2026-12-11T09:57:00.000Z')}`]);
      expect((await statuses())[2]).toEqual(['Update dependencies', 'Merged', `Proposed by Ben Hughes 7 days ago · ${formatDateTime('2026-12-04T10:05:00.000Z')}`, `Approved by Ada Okafor 7 days ago · ${formatDateTime('2026-12-04T10:05:00.000Z')}`, `Merged by Ada Okafor 7 days ago · ${formatDateTime('2026-12-04T10:05:00.000Z')}`]);
    });

    it('shows a release that was proposed, approved and merged at different times, and merged by someone other than its approver', async () => {
      const by = { proposer: 'ben', proposedAt: '2026-12-11T09:50:00.000Z', approver: 'ada', approvedAt: '2026-12-11T09:52:00.000Z', merger: 'cy' };
      await open({ changes: [WINTER, DEPENDENCIES, { ...PARKS, releasedBy: { 'parks-staging': by } }, SEASON] });
      expect((await statuses())[1]).toEqual([
        'New parks and their prices',
        'Awaiting deployment',
        `Proposed by Ben Hughes 10 minutes ago · ${formatDateTime(by.proposedAt)}`,
        `Approved by Ada Okafor 8 minutes ago · ${formatDateTime(by.approvedAt)}`,
        `Merged by Cy Thomas 3 minutes ago · ${formatDateTime('2026-12-11T09:57:00.000Z')}`,
      ]);
    });

    it('changes every time to the date and time when any part of a status cell is clicked, however many times the cell holds, and back on the next click', async () => {
      await open();
      const cell = (await rows())[3]?.querySelector('td.standing') as HTMLElement;
      expect(cell.querySelectorAll('.moment')).toHaveLength(4);
      const formats = () => new Set([...document.querySelectorAll('.moment')].map((each) => each.className));
      fireEvent.click(cell.querySelector('.lead') as HTMLElement);
      await waitFor(() => expect(formats()).toEqual(new Set(['moment precise'])));
      fireEvent.click(cell);
      await waitFor(() => expect(formats()).toEqual(new Set(['moment relative'])));
    });

    it('adds Deployed and when the server applied it beneath the release of a deployed change', async () => {
      await open();
      expect((await statuses())[3]).toEqual(['Winter offers', 'Deployed', `Proposed by Ben Hughes 16 days ago · ${formatDateTime('2026-11-25T10:30:00.000Z')}`, `Approved by Ada Okafor 16 days ago · ${formatDateTime('2026-11-25T10:30:00.000Z')}`, `Merged by Ada Okafor 16 days ago · ${formatDateTime('2026-11-25T10:30:00.000Z')}`, `Deployed 1 day ago · ${formatDateTime(APPLIED)}`]);
    });

    it('shows statuses as text, with none in a badge', async () => {
      await open();
      expect((await table()).querySelector('.badge')).toBeNull();
    });
  });

  describe('paging', () => {
    it('shows five rows to a page by default, with the paging control of the documents tables', async () => {
      await open({ changes: many(12), url: '/parks-development/releases' });
      expect(await titles()).toEqual(['Change 12', 'Change 11', 'Change 10', 'Change 9', 'Change 8']);
      const pager = document.querySelector('.pager') as HTMLElement;
      expect(text(pager.querySelector('span'))).toBe('1–5');
      expect((within(pager).getByLabelText('Page size') as HTMLInputElement).value).toBe('5');
      fireEvent.click(within(pager).getByRole('button', { name: 'Next page' }));
      await waitFor(async () => expect(await titles()).toEqual(['Change 7', 'Change 6', 'Change 5', 'Change 4', 'Change 3']));
      expect(location.search).toBe('?fby_page=2');
    });

    it('takes another page size', async () => {
      await open({ changes: many(12), url: '/parks-development/releases' });
      await table();
      fireEvent.change(within(document.querySelector('.pager') as HTMLElement).getByLabelText('Page size'), { target: { value: '10' } });
      await waitFor(async () => expect(await rows()).toHaveLength(10));
      expect(location.search).toBe('?fby_page_size=10');
    });

    it('keeps the paging control, with both steps disabled, when the chosen page size holds every change, so that it can be changed back', async () => {
      await open({ changes: many(12), url: '/parks-development/releases' });
      await table();
      const size = () => within(document.querySelector('.pager') as HTMLElement).getByLabelText('Page size') as HTMLInputElement;
      fireEvent.change(size(), { target: { value: '12' } });
      await waitFor(async () => expect(await rows()).toHaveLength(12));
      expect(size().value).toBe('12');
      expect(['Previous page', 'Next page'].map((name) => (screen.getByRole('button', { name }) as HTMLButtonElement).disabled)).toEqual([true, true]);
      fireEvent.change(size(), { target: { value: '4' } });
      await waitFor(async () => expect(await rows()).toHaveLength(4));
    });
  });

  describe('refreshing', () => {
    it('counts down to the next refresh inside the Refresh button', async () => {
      await open();
      await table();
      expect(countdown()).toBe('60s');
      expect(screen.getByRole('button', { name: /^Refresh/ }).textContent).toBe('Refresh60s');
      await vi.advanceTimersByTimeAsync(12000);
      expect(countdown()).toBe('48s');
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
      expect((await statuses())[1]).toEqual(['New parks and their prices', 'Deployed', `Proposed by Ben Hughes 4 minutes ago · ${formatDateTime('2026-12-11T09:57:00.000Z')}`, `Approved by Ada Okafor 4 minutes ago · ${formatDateTime('2026-12-11T09:57:00.000Z')}`, `Merged by Ada Okafor 4 minutes ago · ${formatDateTime('2026-12-11T09:57:00.000Z')}`, `Deployed just now · ${formatDateTime('2026-12-11T10:00:30.000Z')}`]);
      await waitFor(() => expect(countdown()).toBe('60s'));
    });

    it('refreshes at once when Refresh is pressed, and starts the countdown again', async () => {
      const { sent, staging } = await open();
      await table();
      await vi.advanceTimersByTimeAsync(20000);
      expect(countdown()).toBe('40s');
      staging.applied = [applied(17), applied(16), applied(15)];
      fireEvent.click(screen.getByRole('button', { name: /^Refresh/ }));
      await waitFor(() => expect(text(serverBar().querySelector('.pending'))).toBe('Up to date'));
      expect([driverReads(sent), staging.reads.length]).toEqual([2, 2]);
      await waitFor(() => expect(countdown()).toBe('60s'));
    });

    it('keeps the table and its page on screen while it refreshes', async () => {
      await open({ changes: many(12), url: '/parks-development/releases?fby_page=2' });
      expect(await titles()).toEqual(['Change 7', 'Change 6', 'Change 5', 'Change 4', 'Change 3']);
      fireEvent.click(screen.getByRole('button', { name: /^Refresh/ }));
      expect(document.querySelector('table.releases')).toBeTruthy();
      expect(screen.queryByText('Loading…')).toBeNull();
      await waitFor(() => expect(countdown()).toBe('60s'));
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
      await waitFor(() => expect(countdown()).toBe('60s'));
    });

    it('refreshes as often as the releases option says', async () => {
      const { sent } = await open({ releases: { refreshInterval: '15s' } });
      await table();
      expect(countdown()).toBe('15s');
      await vi.advanceTimersByTimeAsync(15000);
      await waitFor(() => expect(driverReads(sent)).toBe(2));
    });

    describe('with a refresh interval of 0', () => {
      it('never refreshes by itself, shows no countdown, and still refreshes when Refresh is pressed', async () => {
        const { sent, staging } = await open({ releases: { refreshInterval: '0s' } });
        await table();
        expect(countdown()).toBeUndefined();
        await vi.advanceTimersByTimeAsync(180000);
        setVisibility('hidden');
        setVisibility('visible');
        await vi.advanceTimersByTimeAsync(1000);
        expect([driverReads(sent), staging.reads.length]).toEqual([1, 1]);
        staging.applied = [applied(17), applied(16), applied(15)];
        fireEvent.click(screen.getByRole('button', { name: /^Refresh/ }));
        await waitFor(() => expect(text(serverBar().querySelector('.pending'))).toBe('Up to date'));
        expect([driverReads(sent), staging.reads.length]).toEqual([2, 2]);
        expect(countdown()).toBeUndefined();
      });

      it('still retries a server that is not responding, and stops once it answers', async () => {
        const { sent, staging } = await open({ releases: { refreshInterval: '0s' } });
        await table();
        staging.down = 502;
        fireEvent.click(screen.getByRole('button', { name: /^Refresh/ }));
        await waitFor(() => expect(countdown()).toBe('10s'));
        await vi.advanceTimersByTimeAsync(10000);
        await waitFor(() => expect(staging.reads.length).toBe(3));
        staging.down = undefined;
        await vi.advanceTimersByTimeAsync(10000);
        await waitFor(() => expect(text(serverBar().querySelector('.pending'))).toBe('1 change pending'));
        expect(countdown()).toBeUndefined();
        await vi.advanceTimersByTimeAsync(120000);
        expect([driverReads(sent), staging.reads.length]).toEqual([2, 4]);
      });
    });

    it('stops refreshing when the user leaves the page', async () => {
      const { sent } = await open();
      await table();
      fireEvent.click(menu().getByRole('link', { name: /Hooks/ }));
      await waitFor(() => expect(location.pathname).toBe('/parks-staging/hooks'));
      await vi.advanceTimersByTimeAsync(120000);
      expect(driverReads(sent)).toBe(1);
    });

    it('reads every page of the applied migrations', async () => {
      const { staging } = await open({ applied: [applied(17), applied(16), applied(15)] });
      await table();
      staging.pageMax = 2;
      fireEvent.click(screen.getByRole('button', { name: /^Refresh/ }));
      await waitFor(() => expect(staging.reads.slice(1)).toEqual(['?fby_page=1&fby_page_size=1000', '?fby_page=2&fby_page_size=1000']));
      await waitFor(() => expect(text(serverBar().querySelector('.pending'))).toBe('Up to date'));
    });
  });

  describe('what the page reads and shows', () => {
    const FIRST = 'page=1&size=20';
    const SECOND = 'page=2&size=20';

    function open20(setup: Setup) {
      return open({ releases: { pageSize: 20 }, ...setup });
    }

    function reads(sent: { path: string }[]) {
      return sent.filter(({ path: sentPath }) => sentPath.startsWith('/servers/parks-development/changes?') || sentPath.startsWith('/servers/parks-staging/changes?')).map(({ path: sentPath }) => sentPath.split('?')[1]);
    }

    function levels(from: number, to: number) {
      return Array.from({ length: from - to + 1 }, (_, index) => applied(from - index));
    }

    function codeOnly(changes: SeedChange[], numbers: number[]) {
      return changes.map((each, index) => (numbers.includes(index + 1) ? { ...each, migrations: [], changeTypes: ['CODE' as const] } : each));
    }

    function carried(changes: SeedChange[], releases: Record<number, string>) {
      return changes.map((each, index) => {
        const at = releases[index + 1];
        return at ? { ...each, since: { ...each.since, 'parks-staging': at }, releasedBy: { 'parks-staging': { proposer: 'ben', approver: 'ada' } } } : each;
      });
    }

    function pager() {
      return text(document.querySelector('.pager span'));
    }

    function pending() {
      return text(serverBar().querySelector('.pending'));
    }

    function next() {
      return screen.getByRole('button', { name: 'Next page' }) as HTMLButtonElement;
    }

    async function turnTo(range: string) {
      fireEvent.click(next());
      await waitFor(() => expect(pager()).toBe(range));
    }

    it('asks the driver for 10 changes at a time unless the releases option says otherwise', async () => {
      const { sent } = await open({ changes: many(65), applied: levels(53, 1), url: '/parks-development/releases?fby_page=2' });
      await table();
      expect([pager(), pending()]).toEqual(['6–10', '10+ changes pending']);
      expect(serverBar().querySelector('.pending > .lucide-arrow-up:first-child')).toBeTruthy();
      expect(reads(sent)).toEqual(['page=1&size=10']);
      await turnTo('11–13 of 13');
      expect(await titles()).toEqual(['Change 55', 'Change 54', 'Change 53']);
      expect(pending()).toBe('12 changes pending');
      expect(next().disabled).toBe(true);
      expect(reads(sent)).toEqual(['page=1&size=10', 'page=2&size=10']);
    });

    it('asks the driver for as many changes at a time as the releases option says', async () => {
      const { sent } = await open({ changes: many(65), applied: levels(58, 1), releases: { pageSize: 5 }, url: '/parks-development/releases' });
      await table();
      expect([pager(), pending()]).toEqual(['1–5', '5+ changes pending']);
      await turnTo('6–8 of 8');
      expect(pending()).toBe('7 changes pending');
      expect(reads(sent)).toEqual(['page=1&size=5', 'page=2&size=5']);
    });

    it('shows the newest deployed change alone, and asks the driver once, for a first server that is up to date', async () => {
      const { sent } = await open20({ changes: many(65), applied: levels(65, 1), url: '/parks-development/releases' });
      expect(await titles()).toEqual(['Change 65']);
      expect(texts(branches(), '.level')).toEqual(['Migration level 65']);
      expect(pending()).toBe('Up to date');
      expect(text(document.querySelector('.pager span'))).toBe('1–1 of 1');
      expect(['Previous page', 'Next page'].map((name) => (screen.getByRole('button', { name }) as HTMLButtonElement).disabled)).toEqual([true, true]);
      expect(reads(sent)).toEqual([FIRST]);
    });

    it('shows the three pending changes above the newest deployed change, and asks the driver once', async () => {
      const { sent } = await open20({ changes: many(65), applied: levels(62, 1), url: '/parks-development/releases' });
      expect(await titles()).toEqual(['Change 65', 'Change 64', 'Change 63', 'Change 62']);
      expect(pending()).toBe('3 changes pending');
      expect(texts(serverBar(), '.level')).toEqual(['Migration level 62']);
      expect(reads(sent)).toEqual([FIRST]);
    });

    it('asks the driver once on first load however many changes are pending, counts them as a minimum, and shows no total', async () => {
      const { sent } = await open20({ changes: many(65), applied: levels(40, 1), url: '/parks-development/releases' });
      await table();
      expect(pending()).toBe('20+ changes pending');
      expect(pager()).toBe('1–5');
      expect(next().disabled).toBe(false);
      expect(reads(sent)).toEqual([FIRST]);
    });

    it('asks for the next 20 only when Next is pressed on the last page it holds, and stops at the newest deployed change', async () => {
      const { sent } = await open20({ changes: many(65), applied: levels(40, 1), url: '/parks-development/releases' });
      await table();
      await turnTo('6–10');
      await turnTo('11–15');
      await turnTo('16–20');
      expect(reads(sent)).toEqual([FIRST]);
      await turnTo('21–25 of 26');
      expect(reads(sent)).toEqual([FIRST, SECOND]);
      expect(await titles()).toEqual(['Change 45', 'Change 44', 'Change 43', 'Change 42', 'Change 41']);
      expect(pending()).toBe('25 changes pending');
      await turnTo('26–26 of 26');
      expect((await statuses()).map(([title, status]) => [title, status])).toEqual([['Change 40', 'Deployed']]);
      expect(next().disabled).toBe(true);
      expect(reads(sent)).toEqual([FIRST, SECOND]);
    });

    it('stops at the end of the branch, and then counts exactly', async () => {
      const { sent } = await open20({ changes: many(25), applied: [], url: '/parks-development/releases?fby_page=4' });
      await table();
      expect([pager(), pending()]).toEqual(['16–20', '20+ changes pending']);
      await turnTo('21–25 of 25');
      expect(pending()).toBe('25 changes pending');
      expect(next().disabled).toBe(true);
      expect(reads(sent)).toEqual([FIRST, SECOND]);
    });

    it('keeps the rows that the reader has paged in when it refreshes, and asks only for the newest', async () => {
      const { sent } = await open20({ changes: many(65), applied: levels(40, 1), url: '/parks-development/releases?fby_page=4' });
      await table();
      await turnTo('21–25 of 26');
      fireEvent.click(screen.getByRole('button', { name: /^Refresh/ }));
      await waitFor(() => expect(reads(sent)).toEqual([FIRST, SECOND, FIRST]));
      await waitFor(() => expect(countdown()).toBe('60s'));
      expect(pager()).toBe('21–25 of 26');
      expect(await titles()).toEqual(['Change 45', 'Change 44', 'Change 43', 'Change 42', 'Change 41']);
      expect(pending()).toBe('25 changes pending');
    });

    it('shows every change of the release that carried the newest deployed change, with the changes above it', async () => {
      const at = '2026-12-10T09:00:00.000Z';
      const changes = carried(codeOnly(many(8), [8, 6, 4]), { 8: '2026-12-11T09:00:00.000Z', 7: '2026-12-11T09:00:00.000Z', 6: at, 5: at, 4: at, 3: '2026-12-09T09:00:00.000Z' }).slice(2);
      const { sent } = await open20({ changes, applied: levels(5, 1) });
      expect((await statuses()).map(([title, status]) => [title, status])).toEqual([
        ['Change 8', 'Merged'],
        ['Change 7', 'Awaiting deployment'],
        ['Change 6', 'Merged'],
        ['Change 5', 'Deployed'],
        ['Change 4', 'Merged'],
      ]);
      expect(pending()).toBe('1 change pending');
      expect(reads(sent)).toEqual([FIRST]);
    });

    it('offers more for a release whose changes run over two pages of the driver, and ends with the whole release', async () => {
      const at = (number: number) => (number > 14 && number < 26 ? '2026-12-05T09:00:00.000Z' : new Date(Date.UTC(2026, 11, number > 14 ? 6 : 1) + number * 3600000).toISOString());
      const changes = carried(many(40), Object.fromEntries(Array.from({ length: 40 }, (_, index) => [index + 1, at(index + 1)])));
      const { sent } = await open20({ changes, applied: levels(25, 1), url: '/parks-staging/releases?fby_page=4' });
      await table();
      expect([pager(), pending()]).toEqual(['16–20', '15 changes pending']);
      await turnTo('21–25 of 26');
      expect(pending()).toBe('15 changes pending');
      await turnTo('26–26 of 26');
      expect(await titles()).toEqual(['Change 15']);
      expect(reads(sent)).toEqual([FIRST, SECOND]);
    });

    it('passes over a newest release that added no migrations, and ends with the release that holds the newest deployed change', async () => {
      const changes = carried(codeOnly(many(8), [8, 7]), { 8: '2026-12-11T09:00:00.000Z', 7: '2026-12-11T09:00:00.000Z', 6: '2026-12-10T09:00:00.000Z', 5: '2026-12-10T09:00:00.000Z', 4: '2026-12-09T09:00:00.000Z' }).slice(3);
      const { sent } = await open20({ changes, applied: levels(6, 1) });
      expect((await statuses()).map(([title, status]) => [title, status])).toEqual([
        ['Change 8', 'Merged'],
        ['Change 7', 'Merged'],
        ['Change 6', 'Deployed'],
        ['Change 5', 'Deployed'],
      ]);
      expect(pending()).toBe('Up to date');
      expect(texts(branches(), '.level')).toEqual(['Migration level 6']);
      expect(reads(sent)).toEqual([FIRST]);
    });

    it('takes the level of the branch from the pending change beneath newest changes that add no migrations', async () => {
      const { sent } = await open20({ changes: codeOnly(many(65), [65, 64, 62]), applied: levels(61, 1), url: '/parks-development/releases' });
      expect(await titles()).toEqual(['Change 65', 'Change 64', 'Change 63', 'Change 62', 'Change 61']);
      expect(texts(branches(), '.level')).toEqual(['Migration level 63']);
      expect(pending()).toBe('1 change pending');
      expect(reads(sent)).toEqual([FIRST]);
    });

    it('finds and counts a partially deployed change', async () => {
      const changes = many(65);
      (changes[63] as SeedChange).migrations.push(migration(165, 'second'));
      const { sent } = await open20({ changes, applied: levels(64, 1), url: '/parks-development/releases' });
      expect((await statuses()).map(([title, status]) => [title, status])).toEqual([
        ['Change 65', 'Awaiting deployment'],
        ['Change 64', 'Partially deployed'],
        ['Change 63', 'Deployed'],
      ]);
      expect(pending()).toBe('2 changes pending');
      expect(reads(sent)).toEqual([FIRST]);
    });

    it('shows a change in a namespace that is not applied above a deployed change in one that is', async () => {
      const changes = many(65);
      (changes[64] as SeedChange).migrations = [migration(9, 'prices', 'prices')];
      const { sent } = await open20({ changes, applied: [...levels(64, 1), applied(8, APPLIED, 'prices')], url: '/parks-development/releases' });
      expect(await titles()).toEqual(['Change 65', 'Change 64']);
      expect(texts(branches(), '.level')).toEqual(['Migration level default 64', 'Migration level prices 9']);
      expect(texts(serverBar(), ':scope > span')).toEqual(['Development', 'Migration level default 64', 'Migration level prices 8', '1 change pending']);
      expect(reads(sent)).toEqual([FIRST]);
    });

    it('shows on the branch only the namespaces of the changes it has read', async () => {
      const changes = many(65);
      (changes[4] as SeedChange).migrations = [migration(8, 'prices', 'prices')];
      const { sent } = await open20({ changes, applied: [...levels(65, 1), applied(8, APPLIED, 'prices')], url: '/parks-development/releases' });
      await table();
      expect(texts(branches(), '.level')).toEqual(['Migration level default 65']);
      expect(texts(serverBar(), '.level')).toEqual(['Migration level default 65', 'Migration level prices 8']);
      expect(reads(sent)).toEqual([FIRST]);
    });

    it('stops at a deployed change whatever levels are missing', async () => {
      const changes = many(65).map((each, index) => ({ ...each, migrations: [migration((index + 1) * 3, 'change')] }));
      const { sent } = await open20({ changes, applied: Array.from({ length: 63 }, (_, index) => applied((63 - index) * 3)), url: '/parks-development/releases' });
      expect(await titles()).toEqual(['Change 65', 'Change 64', 'Change 63']);
      expect(texts(branches(), '.level')).toEqual(['Migration level 195']);
      expect(pending()).toBe('2 changes pending');
      expect(reads(sent)).toEqual([FIRST]);
    });

    it('shows the whole of a short branch that adds no migrations, with one request', async () => {
      const { sent } = await open20({ changes: codeOnly(many(4), [4, 3, 2, 1]), applied: [], url: '/parks-development/releases' });
      expect(await titles()).toEqual(['Change 4', 'Change 3', 'Change 2', 'Change 1']);
      expect(branches().querySelector('.level')).toBeNull();
      expect(pending()).toBe('Up to date');
      expect(text(document.querySelector('.pager span'))).toBe('1–4 of 4');
      expect((within(document.querySelector('.pager') as HTMLElement).getByLabelText('Page size') as HTMLInputElement).value).toBe('5');
      expect(reads(sent)).toEqual([FIRST]);
    });

    it('says Up to date once a deployed change is held, before the whole of its release is', async () => {
      const changes = carried(many(40), Object.fromEntries(Array.from({ length: 40 }, (_, index) => [index + 1, '2026-12-05T09:00:00.000Z'])));
      const { sent } = await open20({ changes, applied: levels(40, 1), url: '/parks-staging/releases' });
      await table();
      expect([pager(), pending()]).toEqual(['1–5', 'Up to date']);
      expect(next().disabled).toBe(false);
      expect(reads(sent)).toEqual([FIRST]);
    });

    it('shows no count, and does not say Up to date, for a long branch whose newest 20 changes add no migrations', async () => {
      const { sent } = await open20({ changes: codeOnly(many(65), Array.from({ length: 65 }, (_, index) => index + 1)), applied: levels(65, 1), url: '/parks-development/releases' });
      await table();
      expect(branches().querySelector('.level')).toBeNull();
      expect(serverBar().querySelector('.pending')).toBeNull();
      expect(texts(serverBar(), ':scope > span')).toEqual(['Development', 'Migration level 65']);
      expect(pager()).toBe('1–5');
      expect(reads(sent)).toEqual([FIRST]);
    });

    it('asks the driver once on a refresh, and puts a change that has arrived above those it holds', async () => {
      const { sent, driver } = await open20({ changes: many(66), hidden: ['Change 66'], applied: levels(62, 1), url: '/parks-development/releases' });
      expect(await titles()).toEqual(['Change 65', 'Change 64', 'Change 63', 'Change 62']);
      driver.arrive('Change 66');
      fireEvent.click(screen.getByRole('button', { name: /^Refresh/ }));
      await waitFor(async () => expect(await titles()).toEqual(['Change 66', 'Change 65', 'Change 64', 'Change 63', 'Change 62']));
      expect(pending()).toBe('4 changes pending');
      expect(texts(branches(), '.level')).toEqual(['Migration level 66']);
      expect(reads(sent)).toEqual([FIRST, FIRST]);
    });

    it('moves rows from Awaiting deployment to Deployed on a refresh after the server applied migrations, with one request to the driver', async () => {
      const { sent, development } = await open20({ changes: many(65), applied: levels(62, 1), url: '/parks-development/releases' });
      expect((await statuses()).map(([, status]) => status)).toEqual(['Awaiting deployment', 'Awaiting deployment', 'Awaiting deployment', 'Deployed']);
      development.applied = levels(64, 1);
      fireEvent.click(screen.getByRole('button', { name: /^Refresh/ }));
      await waitFor(async () => expect((await statuses()).map(([title, status]) => [title, status])).toEqual([['Change 65', 'Awaiting deployment'], ['Change 64', 'Deployed']]));
      expect(pending()).toBe('1 change pending');
      expect(reads(sent)).toEqual([FIRST, FIRST]);
    });

    it('reads no further down on a refresh when the server has applied less than it had, and offers more', async () => {
      const { sent, development } = await open20({ changes: many(65), applied: levels(65, 1), url: '/parks-development/releases' });
      expect(await titles()).toEqual(['Change 65']);
      development.applied = levels(30, 1);
      fireEvent.click(screen.getByRole('button', { name: /^Refresh/ }));
      await waitFor(() => expect(pending()).toBe('20+ changes pending'));
      expect(pager()).toBe('1–5');
      expect(reads(sent)).toEqual([FIRST, FIRST]);
    });

    it('reads on from the top on a refresh until it meets a change it holds, when more than a page of changes has arrived', async () => {
      const late = Array.from({ length: 25 }, (_, index) => `Change ${66 + index}`);
      const { sent, driver } = await open20({ changes: many(90), hidden: late, applied: levels(65, 1), url: '/parks-development/releases' });
      expect(await titles()).toEqual(['Change 65']);
      for (const title of late) driver.arrive(title);
      fireEvent.click(screen.getByRole('button', { name: /^Refresh/ }));
      await waitFor(() => expect(pending()).toBe('25 changes pending'));
      expect(pager()).toBe('1–5 of 26');
      expect(reads(sent)).toEqual([FIRST, FIRST, SECOND]);
    });

    it('holds each change once, with none missing, when changes arrive between two pages', async () => {
      const arriving = (number: number, memory: { arrive(title: string): void }) => {
        if (number === 1) for (const title of ['Change 66', 'Change 67']) memory.arrive(title);
      };
      const { sent } = await open20({ changes: many(67), hidden: ['Change 66', 'Change 67'], applied: levels(40, 1), url: '/parks-development/releases?fby_page_size=50', between: arriving });
      expect(await titles()).toEqual(Array.from({ length: 20 }, (_, index) => `Change ${65 - index}`));
      fireEvent.click(next());
      await waitFor(async () => expect(await titles()).toEqual(Array.from({ length: 26 }, (_, index) => `Change ${65 - index}`)));
      expect(pending()).toBe('25 changes pending');
      expect(reads(sent)).toEqual([FIRST, SECOND]);
      fireEvent.click(screen.getByRole('button', { name: /^Refresh/ }));
      await waitFor(async () => expect(await titles()).toEqual(Array.from({ length: 28 }, (_, index) => `Change ${67 - index}`)));
      expect(reads(sent)).toEqual([FIRST, SECOND, FIRST]);
    });

    it('reads everything again for another user, and holds nothing from the one before', async () => {
      const { sent } = await open20({ changes: many(65), applied: levels(40, 1), nobody: {}, user: 'ada', url: '/parks-development/releases?fby_page=4' });
      await table();
      await turnTo('21–25 of 26');
      expect(reads(sent)).toEqual([FIRST, SECOND]);
      fireEvent.click(menu().getByRole('button', { name: 'Sign out' }));
      await screen.findByText(/You must be signed in/);
      expect(document.querySelector('table.releases')).toBeNull();
      fireEvent.click(within(screen.getByRole('main')).getByRole('button', { name: SIGN_IN }));
      const banner = within(screen.getByRole('region', { name: 'Sign in' }));
      fireEvent.input(await banner.findByLabelText('User name'), { target: { value: 'ada' } });
      fireEvent.input(banner.getByLabelText('Password'), { target: { value: 'ada' } });
      fireEvent.click(banner.getByRole('button', { name: 'Sign in' }));
      await table();
      expect(pending()).toBe('20+ changes pending');
      expect(reads(sent)).toEqual([FIRST, SECOND, FIRST]);
    });
  });

  describe('without a signed-in user', () => {
    it('shows the rows where the driver can read without one', async () => {
      await open();
      expect(await titles()).toHaveLength(4);
      expect(screen.queryByText(/You must be signed in/)).toBeNull();
    });

    it('shows a message and a sign-in button in place of the table where the driver can show nothing, and asks the driver for no changes', async () => {
      const { sent } = await open({ nobody: {} });
      expect(await screen.findByText('You must be signed in to In-Memory Stub to see release details')).toBeTruthy();
      expect(within(screen.getByRole('main')).getByRole('button', { name: SIGN_IN })).toBeTruthy();
      expect(document.querySelector('table.releases')).toBeNull();
      expect(driverReads(sent)).toBe(0);
      expect(texts(serverBar(), ':scope > span')).toEqual(['Staging', 'Migration level 15']);
      expect(texts(branches(), ':scope > span')).toEqual(['main', 'parks-staging']);
    });

    it('starts the sign-in of the banner from the button, and shows the rows once the user has signed in', async () => {
      await open({ nobody: {} });
      fireEvent.click(await within(screen.getByRole('main')).findByRole('button', { name: SIGN_IN }));
      const banner = within(screen.getByRole('region', { name: 'Sign in' }));
      fireEvent.input(await banner.findByLabelText('User name'), { target: { value: 'ada' } });
      fireEvent.input(banner.getByLabelText('Password'), { target: { value: 'ada' } });
      fireEvent.click(banner.getByRole('button', { name: 'Sign in' }));
      expect(await titles()).toHaveLength(4);
      expect(screen.queryByText(/You must be signed in/)).toBeNull();
    });

    it('shows the message again once the user signs out', async () => {
      await open({ nobody: {}, user: 'ada' });
      expect(await titles()).toHaveLength(4);
      fireEvent.click(menu().getByRole('button', { name: 'Sign out' }));
      expect(await screen.findByText('You must be signed in to In-Memory Stub to see release details')).toBeTruthy();
      expect(document.querySelector('table.releases')).toBeNull();
    });
  });

  describe('a branch that cannot be read', () => {
    it('shows what the driver said in place of the table, and still shows the server', async () => {
      await open({ nobody: {}, cy: { 'parks-development': READ }, user: 'cy' });
      expect(text(await screen.findByRole('alert'))).toBe('Cy Thomas is not permitted to read the changes on parks-staging');
      expect(document.querySelector('table.releases')).toBeNull();
      expect(texts(serverBar(), ':scope > span')).toEqual(['Staging', 'Migration level 15']);
    });

    it('shows an error in place of the table when the driver fails as the page opens', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const driver = createFilbyDriver({ options: { users: [], access: { nobody: { 'parks-staging': ['READ_CHANGES'] } } }, servers: [{ id: 'parks-staging', name: 'Staging', source: {} }] });
      driver.listChanges = async () => {
        throw new Error('The repository is down');
      };
      browse(createUi({ dist: DIST, servers: [{ name: 'Parks', environment: 'Staging', filby: filby({ applied: [applied(15)], reads: [] }), source: { driver: DRIVER } }], drivers: { [DRIVER]: driver } }));
      renderAt('/parks-staging/releases');
      expect(text(await screen.findByRole('alert'))).toBe(`Error 502 The driver '${DRIVER}' failed`);
      expect(document.querySelector('table.releases')).toBeNull();
      expect(texts(serverBar(), ':scope > span')).toEqual(['Staging', 'Migration level 15']);
    });
  });

  describe('a server that may be restarting', () => {
    const CONFIRMED = [
      ['Summer season dates', 'Blocked by deployment'],
      ['New parks and their prices', 'Awaiting deployment'],
      ['Update dependencies', 'Merged'],
      ['Winter offers', 'Deployed'],
    ];

    async function confirmed() {
      return (await statuses()).map(([title, status]) => [title, status]);
    }

    async function stop(staging: Target, down: Target['down']) {
      await table();
      staging.down = down;
      fireEvent.click(screen.getByRole('button', { name: /^Refresh/ }));
      await waitFor(() => expect(texts(serverBar(), ':scope > span')).toEqual(['Staging', 'Migration level 15', 'Not responding']));
    }

    it.each([502, 504, 'no connection', 'timeout'] as const)('keeps the rows, statuses and server level it last confirmed, says Not responding, and retries every 10 seconds after %s', async (down) => {
      const { sent, staging } = await open();
      await stop(staging, down);
      expect(await confirmed()).toEqual(CONFIRMED);
      expect(texts(branches(), ':scope > span')).toEqual(['main', 'parks-staging', 'Migration level 17', 'Package version 0.0.0']);
      expect(countdown()).toBe('10s');
      expect([driverReads(sent), staging.reads.length]).toEqual([1, 2]);
      await vi.advanceTimersByTimeAsync(9000);
      expect(countdown()).toBe('1s');
      expect(staging.reads.length).toBe(2);
      await vi.advanceTimersByTimeAsync(1000);
      await waitFor(() => expect(staging.reads.length).toBe(3));
      await waitFor(() => expect(countdown()).toBe('10s'));
      expect(texts(serverBar(), ':scope > span')).toEqual(['Staging', 'Migration level 15', 'Not responding']);
      expect(await confirmed()).toEqual(CONFIRMED);
      expect(driverReads(sent)).toBe(1);
      expect(document.body.textContent).not.toMatch(/fail|Up to date|pending/i);
    });

    it('returns to normal as soon as the server answers, and reads the branch again', async () => {
      const { sent, staging } = await open();
      await stop(staging, 502);
      staging.down = undefined;
      staging.applied = [applied(17, '2026-12-11T10:00:05.000Z'), applied(16, '2026-12-11T10:00:05.000Z'), applied(15)];
      await vi.advanceTimersByTimeAsync(10000);
      await waitFor(() => expect(texts(serverBar(), ':scope > span')).toEqual(['Staging', 'Migration level 17', 'Up to date']));
      await waitFor(() => expect(countdown()).toBe('60s'));
      expect(await confirmed()).toEqual([
        ['Summer season dates', 'Available'],
        ['New parks and their prices', 'Deployed'],
      ]);
      expect(driverReads(sent)).toBe(2);
    });

    it('gives up after 1 minute, shows the error as other pages show an unreachable server, and reads nothing more until Refresh is pressed', async () => {
      const { sent, staging } = await open();
      await stop(staging, 502);
      await vi.advanceTimersByTimeAsync(50000);
      await waitFor(() => expect(staging.reads.length).toBe(7));
      expect(texts(serverBar(), ':scope > span')).toEqual(['Staging', 'Migration level 15', 'Not responding']);
      await vi.advanceTimersByTimeAsync(10000);
      expect(text(await screen.findByRole('alert'))).toBe('Error 502 No answer for /servers/parks-staging/admin/migrations');
      expect(serverBar().className).toBe('server-bar failed');
      expect(document.querySelector('table.releases')).not.toBeNull();
      expect(countdown()).toBeUndefined();
      expect(staging.reads.length).toBe(8);
      await vi.advanceTimersByTimeAsync(180000);
      expect(staging.reads.length).toBe(8);
      staging.down = undefined;
      fireEvent.click(screen.getByRole('button', { name: /^Refresh/ }));
      await waitFor(() => expect(texts(serverBar(), ':scope > span')).toEqual(['Staging', 'Migration level 15', '1 change pending']));
      expect(await confirmed()).toEqual(CONFIRMED);
      expect(driverReads(sent)).toBe(2);
    });

    it('starts the minute again when Refresh is pressed while the server is not responding', async () => {
      const { staging } = await open();
      await stop(staging, 502);
      await vi.advanceTimersByTimeAsync(50000);
      await waitFor(() => expect(staging.reads.length).toBe(7));
      fireEvent.click(screen.getByRole('button', { name: /^Refresh/ }));
      await waitFor(() => expect(staging.reads.length).toBe(8));
      await vi.advanceTimersByTimeAsync(50000);
      await waitFor(() => expect(staging.reads.length).toBe(13));
      expect(texts(serverBar(), ':scope > span')).toEqual(['Staging', 'Migration level 15', 'Not responding']);
      expect(screen.queryByRole('alert')).toBeNull();
    });

    it('retries as often, and gives up as soon, as the releases option says', async () => {
      const { staging } = await open({ releases: { retryInterval: '2s', retryTimeout: '6s' } });
      await stop(staging, 502);
      expect(countdown()).toBe('2s');
      await vi.advanceTimersByTimeAsync(2000);
      await waitFor(() => expect(staging.reads.length).toBe(3));
      await vi.advanceTimersByTimeAsync(2000);
      await waitFor(() => expect(staging.reads.length).toBe(4));
      expect(screen.queryByRole('alert')).toBeNull();
      await vi.advanceTimersByTimeAsync(2000);
      expect(text(await screen.findByRole('alert'))).toBe('Error 502 No answer for /servers/parks-staging/admin/migrations');
    });

    it('lists the changes with no status and no count when the server has not answered since the page opened, then gives up', async () => {
      const servers = [{ name: 'Parks', environment: 'Staging', url: 'http://localhost:1', source: { driver: DRIVER } }];
      const options = { users: [{ userName: 'ben', name: 'Ben Hughes', password: 'ben' }], access: { nobody: { 'parks-staging': READ } }, seed: { changes: [{ ...WINTER, packageVersion: '0.0.0', since: { 'parks-staging': '2026-11-25T10:30:00.000Z' }, releasedBy: undefined }] } };
      browse(createUi({ dist: DIST, servers, drivers: { [DRIVER]: { factory: createFilbyDriver, options } } }));
      const toUi = globalThis.fetch;
      vi.stubGlobal('fetch', (input: string | URL, init?: RequestInit) => (String(input).startsWith('http://localhost:1') ? Promise.reject(new TypeError('fetch failed')) : toUi(input, init)));
      renderAt('/parks-staging/releases');
      expect(await titles()).toEqual(['Winter offers']);
      expect((await rows()).map((each) => text(each.querySelector('td.standing')))).toEqual(['']);
      expect(texts(serverBar(), ':scope > span')).toEqual(['Staging', 'Not responding']);
      expect(texts(branches(), ':scope > span')).toEqual(['parks-staging', 'Migration level 15']);
      expect(countdown()).toBe('10s');
      await vi.advanceTimersByTimeAsync(60000);
      expect(text(await screen.findByRole('alert'))).toBe("Error 502 Server 'Parks (Staging)' could not be reached");
      expect(serverBar().className).toBe('server-bar failed');
      expect(document.querySelector('table.releases')).not.toBeNull();
    });
  });

  describe('the version the server is running', () => {
    const BAR = ['Staging', 'Migration level 15', '1 change pending'];
    const ERROR = 'Error retrieving Staging server package version';

    function versionError() {
      return document.querySelector('.version-error-row .notice.error');
    }

    async function bar(expected: string[]) {
      await table();
      await waitFor(() => expect(texts(serverBar(), ':scope > span')).toEqual(expected));
    }

    it('shows the version alone in a tag after the migration level, behind a package icon hidden from assistive technology and with no title', async () => {
      await open({ versions: ['1.5.0'] });
      await bar(['Staging', 'Migration level 15', 'Package version 1.5.0', '1 change pending']);
      const tag = serverBar().querySelector('.version') as HTMLElement;
      expect(tag.querySelector(':scope > .lucide-package:first-child')?.getAttribute('aria-hidden')).toBe('true');
      expect(text(tag.querySelector('.sr-only'))).toBe('Package version');
      expect(tag.lastChild?.textContent).toBe('1.5.0');
      expect(serverBar().querySelector('[title], title')).toBeNull();
      expect(versionError()).toBeNull();
    });

    it('shows the version the server is running nowhere but the server bar', async () => {
      await open({ versions: ['1.5.0'] });
      await bar(['Staging', 'Migration level 15', 'Package version 1.5.0', '1 change pending']);
      expect(serverBar().querySelectorAll('.version')).toHaveLength(1);
      expect(document.body.textContent?.match(/1\.5\.0/g)).toHaveLength(1);
    });

    it('shows one version when every instance reports the same one', async () => {
      await open({ versions: ['1.5.0', '1.5.0', '1.5.0'] });
      await bar(['Staging', 'Migration level 15', 'Package version 1.5.0', '1 change pending']);
    });

    it('shows the lowest then the highest when the instances differ, ordered as semantic versions', async () => {
      await open({ versions: ['1.10.0', '1.9.0', '1.9.3', '1.10.0'] });
      await bar(['Staging', 'Migration level 15', 'Package version 1.9.0 – 1.10.0', '1 change pending']);
    });

    describe.each([
      ['one of its instances reports no version', [null, '1.5.0']],
      ['none of its instances reports a version', [null, null]],
    ] as [string, (string | null)[]][])('a server that is misconfigured, because %s', (_, versions) => {
      it('has a red server bar that names the server, with no level, no version and no count of pending changes', async () => {
        await open({ versions });
        await bar(['Staging', 'No package version']);
        expect(serverBar().className).toBe('server-bar failed');
        expect(serverBar().querySelector('.level, .version')).toBeNull();
        const sign = serverBar().querySelector('.pending') as HTMLElement;
        expect([sign.getAttribute('role'), sign.textContent, sign.querySelector('.lucide-circle-alert')?.getAttribute('aria-hidden')]).toEqual(['alert', 'No package version', 'true']);
      });

      it('says so in the server bar alone, and goes on refreshing', async () => {
        await open({ versions });
        await bar(['Staging', 'No package version']);
        expect(versionError()).toBeNull();
        expect(screen.getAllByRole('alert').map((each) => each.textContent)).toEqual(['No package version']);
        expect(countdown()).toBe('60s');
      });

      it('lists the changes without the Status column, and keeps the level of the branch', async () => {
        await open({ versions });
        await bar(['Staging', 'No package version']);
        expect(texts(await table(), 'thead th')).toEqual(['Change', 'Author', '']);
        expect((await table()).className).toBe('index releases plain');
        expect(await titles()).toEqual(['Summer season dates', 'New parks and their prices', 'Update dependencies', 'Winter offers']);
        expect((await rows()).map((each) => each.children.length)).toEqual([3, 3, 3, 3]);
        expect(document.querySelector('td.standing, .unapplied')).toBeNull();
        expect(texts(branches(), ':scope > .level')).toEqual(['Migration level 17']);
      });
    });

    it.each([
      ['no instances', { versions: [] }],
      ['a framework without the route', { versions: ['1.5.0'], instances: 404 }],
    ] as [string, Setup][])('has no version tag and no error for a server that reports %s, and goes on refreshing', async (_, setup) => {
      await open(setup);
      await bar(BAR);
      expect(versionError()).toBeNull();
      expect(screen.queryByRole('alert')).toBeNull();
      expect(countdown()).toBe('60s');
    });

    it.each([
      ['a 500', 500],
      ['a 401', 401],
      ['an answer that is not JSON', 'malformed'],
      ['an answer that is not a list', { body: { instances: [] } }],
      ['an instance whose version is not text', { body: [{ id: 'one', version: 150 }] }],
      ['an instance that is not an object', { body: [null] }],
    ] as [string, Target['instances']][])('has no version tag, and an error under the title that names the server, after %s', async (_, instances) => {
      await open({ versions: ['1.5.0'], instances });
      await bar(BAR);
      expect(text(versionError())).toBe(ERROR);
      const header = document.querySelector('header.page-header') as HTMLElement;
      expect([...header.children].map((child) => child.className)).toEqual(['', 'aside', 'version-error-row']);
      expect(header.lastElementChild?.firstElementChild).toBe(versionError());
      expect(versionError()?.getAttribute('role')).toBe('alert');
      expect(versionError()?.querySelector(':scope > .lucide-triangle-alert:first-child')?.getAttribute('aria-hidden')).toBe('true');
      expect(versionError()?.querySelector('[title], title')).toBeNull();
      expect(screen.getAllByRole('alert')).toHaveLength(1);
      expect(await titles()).toEqual(['Summer season dates', 'New parks and their prices', 'Update dependencies', 'Winter offers']);
      expect(countdown()).toBe('60s');
    });

    it('names the server of the page in the error', async () => {
      await open({ instances: 500, url: '/parks-development/releases' });
      await table();
      await waitFor(() => expect(text(versionError())).toBe('Error retrieving Development server package version'));
    });

    it('reads the version again on every refresh', async () => {
      const { staging } = await open({ versions: ['1.5.0'] });
      await bar(['Staging', 'Migration level 15', 'Package version 1.5.0', '1 change pending']);
      staging.versions = ['1.5.0', '1.6.0'];
      await vi.advanceTimersByTimeAsync(60000);
      await bar(['Staging', 'Migration level 15', 'Package version 1.5.0 – 1.6.0', '1 change pending']);
      staging.versions = ['1.6.0'];
      fireEvent.click(screen.getByRole('button', { name: /^Refresh/ }));
      await bar(['Staging', 'Migration level 15', 'Package version 1.6.0', '1 change pending']);
    });

    it.each([
      ['a 500', 500],
      ['an answer that is not JSON', 'malformed'],
      ['an answer that is not a list', { body: {} }],
    ] as [string, Target['instances']][])('keeps the version it last confirmed and shows the error after %s, until the version is read again', async (_, instances) => {
      const { staging } = await open({ versions: ['1.5.0'] });
      await bar(['Staging', 'Migration level 15', 'Package version 1.5.0', '1 change pending']);
      staging.instances = instances;
      staging.versions = ['1.6.0'];
      fireEvent.click(screen.getByRole('button', { name: /^Refresh/ }));
      await waitFor(() => expect(text(versionError())).toBe(ERROR));
      expect(texts(serverBar(), ':scope > span')).toEqual(['Staging', 'Migration level 15', 'Package version 1.5.0', '1 change pending']);
      await vi.advanceTimersByTimeAsync(60000);
      await waitFor(() => expect(countdown()).toBe('60s'));
      expect(text(versionError())).toBe(ERROR);
      expect(texts(serverBar(), ':scope > span')).toEqual(['Staging', 'Migration level 15', 'Package version 1.5.0', '1 change pending']);
      staging.instances = undefined;
      fireEvent.click(screen.getByRole('button', { name: /^Refresh/ }));
      await bar(['Staging', 'Migration level 15', 'Package version 1.6.0', '1 change pending']);
      expect(versionError()).toBeNull();
    });

    it('keeps the version and the error while the server is not responding after a failed read', async () => {
      const { staging } = await open({ versions: ['1.5.0'] });
      await bar(['Staging', 'Migration level 15', 'Package version 1.5.0', '1 change pending']);
      staging.instances = 500;
      fireEvent.click(screen.getByRole('button', { name: /^Refresh/ }));
      await waitFor(() => expect(text(versionError())).toBe(ERROR));
      staging.down = 502;
      fireEvent.click(screen.getByRole('button', { name: /^Refresh/ }));
      await bar(['Staging', 'Migration level 15', 'Package version 1.5.0', 'Not responding']);
      expect(text(versionError())).toBe(ERROR);
    });

    it('drops the version it kept once the server has no list of instances', async () => {
      const { staging } = await open({ versions: ['1.5.0'] });
      await bar(['Staging', 'Migration level 15', 'Package version 1.5.0', '1 change pending']);
      staging.instances = 500;
      fireEvent.click(screen.getByRole('button', { name: /^Refresh/ }));
      await waitFor(() => expect(text(versionError())).toBe(ERROR));
      staging.instances = 404;
      fireEvent.click(screen.getByRole('button', { name: /^Refresh/ }));
      await bar(BAR);
      expect(versionError()).toBeNull();
    });

    it.each([502, 504, 'no connection', 'timeout'] as const)('keeps the version it last confirmed, with no error, while the server is not responding after %s', async (down) => {
      const { staging } = await open({ versions: ['1.5.0'] });
      await bar(['Staging', 'Migration level 15', 'Package version 1.5.0', '1 change pending']);
      staging.down = down;
      staging.versions = ['1.6.0'];
      fireEvent.click(screen.getByRole('button', { name: /^Refresh/ }));
      await bar(['Staging', 'Migration level 15', 'Package version 1.5.0', 'Not responding']);
      expect(versionError()).toBeNull();
      staging.down = undefined;
      await vi.advanceTimersByTimeAsync(10000);
      await bar(['Staging', 'Migration level 15', 'Package version 1.6.0', '1 change pending']);
    });

    it.each([502, 504, 'no connection', 'timeout'] as const)('says Not responding, and not the error, when only the request for the version meets %s', async (instances) => {
      const { staging } = await open({ versions: ['1.5.0'] });
      await bar(['Staging', 'Migration level 15', 'Package version 1.5.0', '1 change pending']);
      staging.instances = instances;
      fireEvent.click(screen.getByRole('button', { name: /^Refresh/ }));
      await bar(['Staging', 'Migration level 15', 'Package version 1.5.0', 'Not responding']);
      expect(versionError()).toBeNull();
      expect(countdown()).toBe('10s');
      expect(await titles()).toEqual(['Summer season dates', 'New parks and their prices', 'Update dependencies', 'Winter offers']);
    });

    it('gives up after 1 minute when only the request for the version goes unanswered, and shows what the server said', async () => {
      const { staging } = await open({ versions: ['1.5.0'] });
      await bar(['Staging', 'Migration level 15', 'Package version 1.5.0', '1 change pending']);
      staging.instances = 502;
      fireEvent.click(screen.getByRole('button', { name: /^Refresh/ }));
      await bar(['Staging', 'Migration level 15', 'Package version 1.5.0', 'Not responding']);
      await vi.advanceTimersByTimeAsync(60000);
      expect(text(await screen.findByRole('alert'))).toBe('Error 502 No answer for /servers/parks-staging/admin/instances');
      expect(serverBar().className).toBe('server-bar failed');
      expect(document.querySelector('table.releases')).not.toBeNull();
    });

    it('shows the level and the statuses, with no version, when only the request for the version goes unanswered as the page opens', async () => {
      const { staging } = await open({ versions: ['1.5.0'], instances: 502 });
      await bar(['Staging', 'Migration level 15', 'Not responding']);
      expect((await statuses()).map(([title, status]) => [title, status])).toEqual([
        ['Summer season dates', 'Blocked by deployment'],
        ['New parks and their prices', 'Awaiting deployment'],
        ['Update dependencies', 'Merged'],
        ['Winter offers', 'Deployed'],
      ]);
      expect(versionError()).toBeNull();
      expect(countdown()).toBe('10s');
      staging.instances = undefined;
      await vi.advanceTimersByTimeAsync(10000);
      await bar(['Staging', 'Migration level 15', 'Package version 1.5.0', '1 change pending']);
    });

    it('keeps the error while the server is not responding', async () => {
      const { staging } = await open({ instances: 500 });
      await bar(BAR);
      staging.down = 502;
      fireEvent.click(screen.getByRole('button', { name: /^Refresh/ }));
      await bar(['Staging', 'Migration level 15', 'Not responding']);
      expect(text(versionError())).toBe(ERROR);
    });

    it('shows the error of the page alone when the migrations cannot be read either', async () => {
      const { staging } = await open({ instances: 500 });
      await bar(BAR);
      staging.down = 500;
      fireEvent.click(screen.getByRole('button', { name: /^Refresh/ }));
      await bar(['Staging', 'Migration level 15', 'Error 500 No answer for /servers/parks-staging/admin/migrations']);
      await vi.advanceTimersByTimeAsync(60000);
      await waitFor(() => expect(versionError()).toBeNull());
      expect(screen.getAllByRole('alert').map(text)).toEqual(['Error 500 No answer for /servers/parks-staging/admin/migrations']);
    });
  });

  describe('a server in error', () => {
    it.each([404, 500, 503])('keeps the table, shows the error in the server bar and retries every 10 seconds after a %i, then shows the error in a red server bar with no tags, keeps the table and stops', async (status) => {
      const { staging } = await open();
      await table();
      staging.down = status;
      fireEvent.click(screen.getByRole('button', { name: /^Refresh/ }));
      await waitFor(() => expect(texts(serverBar(), ':scope > span')).toEqual(['Staging', 'Migration level 15', `Error ${status} No answer for /servers/parks-staging/admin/migrations`]));
      expect(serverBar().className).toBe('server-bar troubled');
      expect(await titles()).toHaveLength(4);
      expect(screen.queryByRole('alert')).toBeNull();
      expect(countdown()).toBe('10s');
      await vi.advanceTimersByTimeAsync(10000);
      await waitFor(() => expect(staging.reads.length).toBe(3));
      await vi.advanceTimersByTimeAsync(50000);
      expect(text(await screen.findByRole('alert'))).toBe(`Error ${status} No answer for /servers/parks-staging/admin/migrations`);
      expect(serverBar().className).toBe('server-bar failed');
      expect(texts(serverBar(), ':scope > span')).toEqual(['Staging', `Error ${status} No answer for /servers/parks-staging/admin/migrations`]);
      expect(await titles()).toHaveLength(4);
      expect(countdown()).toBeUndefined();
      const reads = staging.reads.length;
      await vi.advanceTimersByTimeAsync(120000);
      expect(staging.reads.length).toBe(reads);
    });

    it('stays in error, without another minute of retries, when Refresh is pressed after the minute and the server still fails', async () => {
      const { staging } = await open();
      await table();
      staging.down = 500;
      fireEvent.click(screen.getByRole('button', { name: /^Refresh/ }));
      await waitFor(() => expect(serverBar().className).toBe('server-bar troubled'));
      await vi.advanceTimersByTimeAsync(60000);
      await screen.findByRole('alert');
      staging.down = 404;
      const reads = staging.reads.length;
      fireEvent.click(screen.getByRole('button', { name: /^Refresh/ }));
      await waitFor(() => expect(text(screen.getByRole('alert'))).toBe('Error 404 No answer for /servers/parks-staging/admin/migrations'));
      expect(staging.reads.length).toBe(reads + 1);
      expect(serverBar().className).toBe('server-bar failed');
      expect(await titles()).toHaveLength(4);
      expect(countdown()).toBeUndefined();
      await vi.advanceTimersByTimeAsync(120000);
      expect(staging.reads.length).toBe(reads + 1);
      staging.down = undefined;
      fireEvent.click(screen.getByRole('button', { name: /^Refresh/ }));
      await waitFor(() => expect(serverBar().className).toBe('server-bar'));
      expect(await titles()).toHaveLength(4);
    });

    it('returns to normal when the server answers again before the minute is up', async () => {
      const { staging } = await open();
      await table();
      staging.down = 500;
      fireEvent.click(screen.getByRole('button', { name: /^Refresh/ }));
      await waitFor(() => expect(serverBar().className).toBe('server-bar troubled'));
      staging.down = undefined;
      await vi.advanceTimersByTimeAsync(10000);
      await waitFor(() => expect(texts(serverBar(), ':scope > span')).toEqual(['Staging', 'Migration level 15', '1 change pending']));
      expect(serverBar().className).toBe('server-bar');
    });

    it('treats an answer that does not list migrations in the same way', async () => {
      const { staging } = await open();
      await table();
      staging.down = 'malformed';
      fireEvent.click(screen.getByRole('button', { name: /^Refresh/ }));
      await waitFor(() => expect(texts(serverBar(), ':scope > span')).toEqual(['Staging', 'Migration level 15', 'Error The server did not list its applied migrations']));
      await vi.advanceTimersByTimeAsync(60000);
      expect(text(await screen.findByRole('alert'))).toBe('Error The server did not list its applied migrations');
      expect(serverBar().className).toBe('server-bar failed');
    });

    it('shows the error in the server bar on first opening the page, then alone with a Refresh button', async () => {
      const { staging } = await open({ url: '/local/projections' });
      staging.down = 404;
      fireEvent.click(await menu().findByRole('button', { name: 'Staging' }));
      fireEvent.click(await within(await menu().findByRole('list', { name: 'Staging' })).findByRole('link', { name: 'Releases' }));
      await waitFor(() => expect(texts(serverBar(), ':scope > span')).toEqual(['Staging', 'Error 404 No answer for /servers/parks-staging/admin/migrations']));
      await vi.advanceTimersByTimeAsync(60000);
      expect(text(await screen.findByRole('alert'))).toBe('Error 404 No answer for /servers/parks-staging/admin/migrations');
      staging.down = undefined;
      fireEvent.click(screen.getByRole('button', { name: /^Refresh/ }));
      expect(await titles()).toHaveLength(4);
    });
  });

  it('has no page for a server with no source', async () => {
    await open({ url: '/local/releases' });
    expect(text(await screen.findByRole('alert'))).toBe('Error 404 No screen for /local/releases');
  });
});
