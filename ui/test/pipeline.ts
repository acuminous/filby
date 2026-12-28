import path from 'node:path';
import { createFilbyDriver } from '@filby/in-memory-driver';
import { screen, waitFor, within } from '@testing-library/preact';

import { createUi } from '../lib/index.js';
import type { Applied } from '../src/releases';
import type { HookStatus } from '../src/types';
import { browse } from './browser';
import { polling } from './fixtures';
import { renderAt } from './render';

const DIST = path.resolve(import.meta.dirname, 'fixtures/dist');
const DRIVER = '@filby/in-memory-driver';
const FIRST = ['READ_CHANGES', 'READ_DRAFTS', 'PROPOSE_DRAFT', 'APPROVE_DRAFT', 'MERGE_DRAFT', 'WITHDRAW_DRAFT'];
const LATER = ['READ_CHANGES', 'PROPOSE_RELEASE', 'APPROVE_RELEASE', 'MERGE_RELEASE', 'WITHDRAW_RELEASE'];
const NAMES = { ada: 'Ada Okafor', ben: 'Ben Hughes', cy: 'Cy Thomas' };

export const NOW = '2026-12-11T10:00:00.000Z';
export const APPLIED = '2026-12-10T08:00:00.000Z';

export type UserName = keyof typeof NAMES;
export type SeedMigration = { namespace: string; level: number; name: string; link?: string };
export type SeedChange = { id: string; title: string; comment: string; author: string; approver?: string; migrations: SeedMigration[]; changeTypes: ('MIGRATIONS' | 'CODE' | 'MIGRATION_EDITS')[]; packageVersion?: string; link?: string; since: Record<string, string>; releasedBy?: Record<string, { proposer: string; approver: string }> };
export type SeedDraft = { id: string; server: string; title: string; comment: string; author: string; migrations: SeedMigration[]; changeTypes: ('MIGRATIONS' | 'CODE' | 'MIGRATION_EDITS')[]; link?: string; preparedAt: string; proposer?: string; proposedAt?: string; approver?: string; approvedAt?: string };
export type SeedRelease = { id: string; server: string; upTo: string; proposer: string; proposedAt: string; approvals?: { approver: string; approvedAt: string }[]; squashed?: { merger: string; mergedAt: string }; name?: string; link?: string };
export type Target = { applied: Applied[]; hooks: HookStatus[]; down?: number; statusDown?: number; reads: string[]; versions?: (string | null)[]; instances?: number | 'no connection' };
export type Setup = { changes?: SeedChange[]; drafts?: SeedDraft[]; releases?: SeedRelease[]; applied?: Partial<Record<'development' | 'staging', Applied[]>>; versions?: Partial<Record<'development' | 'staging', (string | null)[]>>; instances?: Partial<Record<'development' | 'staging', Target['instances']>>; nobody?: Record<string, string[]>; hooks?: Partial<Record<'development' | 'staging', HookStatus[]>>; alter?: (driver: ReturnType<typeof createFilbyDriver>) => void; url?: string; user?: UserName; options?: Record<string, string | number>; hookOptions?: { refreshInterval: string }; access?: Partial<Record<UserName, Record<string, string[]>>> };

export function migration(level: number, slug = 'change', namespace = 'default'): SeedMigration {
  const name = `${String(level).padStart(4, '0')}.${slug}.yaml`;
  return { namespace, level, name, link: `https://repository.example.com/migrations/${name}` };
}

export function applied(...levels: number[]): Applied[] {
  return levels.map((level) => ({ namespace: 'default', level, applied: APPLIED }));
}

export function change(number: number, merged: string, overrides: Partial<SeedChange> = {}): SeedChange {
  return { id: `change-${number}`, title: `Change ${number}`, comment: '', author: 'ada', approver: 'ben', migrations: [migration(number)], changeTypes: ['MIGRATIONS'], link: `https://repository.example.com/changes/${number}`, since: { 'parks-development': merged }, ...overrides };
}

export function released(number: number, merged: string, at: string, overrides: Partial<SeedChange> = {}): SeedChange {
  return change(number, merged, { since: { 'parks-development': merged, 'parks-staging': at }, releasedBy: { 'parks-staging': { proposer: 'ben', approver: 'ada' } }, ...overrides });
}

export function draft(number: number, preparedAt: string, overrides: Partial<SeedDraft> = {}): SeedDraft {
  return { id: `draft-${number}`, server: 'parks-development', title: `Draft ${number}`, comment: '', author: 'ada', migrations: [], changeTypes: ['CODE'], link: `https://repository.example.com/drafts/${number}`, preparedAt, ...overrides };
}

function filby(target: Target) {
  const answer = (body: unknown, headers: Record<string, string> = {}, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
  return {
    fetchProjections: async () => answer([]),
    fetchAdmin: async (request: Request) => {
      const url = new URL(request.url);
      if (url.pathname.endsWith('/status') && target.statusDown) return answer({ error: `No answer for ${url.pathname}` }, {}, target.statusDown);
      if (url.pathname.endsWith('/status')) return answer({ hooks: target.hooks, notifications: { instance: polling({ lastSuccessfulPollAt: NOW }) } });
      if (url.pathname.endsWith('/instances')) {
        if (target.instances === 'no connection') throw new TypeError('fetch failed');
        if (target.instances) return answer({ error: `No answer for ${url.pathname}` }, {}, target.instances);
        return answer((target.versions ?? []).map((version, index) => ({ id: `00000000-0000-4000-8000-00000000000${index}`, version, started: APPLIED, refreshed: NOW })));
      }
      if (!url.pathname.endsWith('/migrations')) return answer([]);
      target.reads.push(url.search);
      if (target.down) return answer({ error: `No answer for ${url.pathname}` }, {}, target.down);
      return answer(
        target.applied.map((each) => ({ ...each, comment: '', file: null })),
        { 'X-Total-Count': String(target.applied.length) },
      );
    },
  };
}

const UNSTATED = '0.0.0';

export async function open({ changes = [], drafts = [], releases = [], applied: reported = {}, versions = {}, instances = {}, nobody = { 'parks-development': ['READ_CHANGES'], 'parks-staging': ['READ_CHANGES'] }, hooks = {}, alter, url = '/parks-staging/releases', user, options, hookOptions, access = {} }: Setup = {}) {
  const development: Target = { applied: reported.development ?? [], hooks: hooks.development ?? [], reads: [], versions: versions.development, instances: instances.development };
  const staging: Target = { applied: reported.staging ?? [], hooks: hooks.staging ?? [], reads: [], versions: versions.staging, instances: instances.staging };
  const settings = {
    users: Object.entries(NAMES).map(([userName, name]) => ({ userName, name, password: userName })),
    access: { nobody, users: Object.fromEntries(Object.keys(NAMES).map((userName) => [userName, access[userName as UserName] ?? { 'parks-development': FIRST, 'parks-staging': LATER }])) },
    seed: { changes: changes.map((each) => ({ packageVersion: UNSTATED, ...each })), drafts: drafts.map((each) => ({ packageVersion: UNSTATED, ...each })), releases },
  };
  const servers = [
    { name: 'Parks', environment: 'Development', filby: filby(development), source: { driver: DRIVER, branch: 'main' } },
    { name: 'Parks', environment: 'Staging', filby: filby(staging), source: { driver: DRIVER }, upstream: 'Development' },
  ];
  const driver = createFilbyDriver({ options: settings as Parameters<typeof createFilbyDriver>[0]['options'], servers: [{ id: 'parks-development', name: 'Development', source: { branch: 'main' } }, { id: 'parks-staging', name: 'Staging', source: {}, upstream: 'parks-development' }] });
  alter?.(driver);
  const browser = browse(createUi({ dist: DIST, servers, drivers: { [DRIVER]: driver }, ...(options && { releases: options }), ...(hookOptions && { hooks: hookOptions }) } as never));
  if (user) await fetch('/drivers/filby-in-memory-driver/sign-in', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userName: user, password: user }) });
  renderAt(url);
  const acting = async (userName: UserName) => {
    const step = await driver.signIn({ method: 'PASSWORD', userName, password: userName });
    if (!step.ok || step.value.status !== 'SIGNED_IN') throw new Error(`${userName} could not sign in`);
    return step.value.session;
  };
  return { ...browser, development, staging, driver, acting };
}

export function menu() {
  return within(screen.getByRole('complementary'));
}

export function text(element: Element | null | undefined) {
  return element?.textContent?.replace(/\s+/g, ' ').trim();
}

export function texts(parent: ParentNode, selector: string) {
  return [...parent.querySelectorAll(selector)].map(text);
}

export async function table() {
  return waitFor(() => {
    const found = document.querySelector('table.releases');
    if (!found) throw new Error('The table of changes is not on the page');
    return found;
  });
}

export async function rows() {
  return [...(await table()).querySelectorAll('tbody tr:not(.notices)')];
}

export async function row(title: string) {
  const found = (await rows()).find((each) => text(each.querySelector('.name')) === title);
  if (!found) throw new Error(`No row for ${title}`);
  return found;
}

export async function titles() {
  return (await rows()).map((each) => text(each.querySelector('.name')));
}

export async function statuses() {
  return (await rows()).map((each) => [text(each.querySelector('.name')), text(each.querySelector('td.standing > div:first-child')), ...texts(each, 'td.standing .detail')]);
}

export function serverBar() {
  return screen.getByRole('region', { name: 'Server' });
}

export function pager() {
  return text(document.querySelector('.pager span'));
}

export function requests(sent: { path: string }[], server: string) {
  return sent.filter(({ path: sentPath }) => sentPath.startsWith(`/servers/${server}/`)).map(({ path: sentPath }) => sentPath.slice(`/servers/${server}/`.length));
}
