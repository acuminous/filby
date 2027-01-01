import path from 'node:path';
import { createControlledDriver } from '@filby/in-memory-driver';
import { fireEvent, screen, waitFor, within } from '@testing-library/preact';

import { expect } from 'vitest';

import { createUi } from '../lib/index.js';
import { workbookOf } from '../src/screens/workbook/store';
import type { Document, EntityChangeSet, EntityDeclaration } from '../src/types';
import { browse, emptyFilby } from './browser';
import { entity, field, polling, touching } from './fixtures';
import { renderAt } from './render';

const DIST = path.resolve(import.meta.dirname, 'fixtures/dist');
const DRIVER = '@filby/in-memory-driver';
const USER = 'ada';
const ACCESS = ['READ_CHANGES', 'READ_DRAFTS'];
const SERVERS = [{ name: 'parks-development' }, { name: 'parks-staging', upstream: 'parks-development' }];

function settings(access: string[]) {
  return { users: [{ userName: USER, name: 'Ada Okafor', password: USER }], servers: SERVERS, access: { nobody: { 'parks-development': ['READ_CHANGES'], 'parks-staging': ['READ_CHANGES'] }, users: { [USER]: { 'parks-development': access, 'parks-staging': ['READ_CHANGES'] } } } };
}

export const FIRST = 'parks-development';
export const SECOND = 'parks-staging';
export const URL_OF = { workbook: `/${FIRST}/workbook`, entities: `/${FIRST}/entities` };

export type Held = { entity: string; changeSetId: number; page: number; size: number; release: () => void };

export type Park = { declaration: EntityDeclaration; changeSets: EntityChangeSet[]; rows: (changeSetId: number) => Document[] };

export type Preprocess = (entity: string, body: { effective: string; compare: boolean; fields: string[]; rows: (string | null)[][] }) => Response | Promise<Response>;

export type Setup = { url?: string; signedIn?: boolean; entities?: Park[]; rowLimit?: number; textTypes?: string[]; timezone?: string; lockTimezone?: boolean; drafts?: boolean; idleTimeout?: string; pageMax?: number | null; hold?: boolean; failing?: (entity: string, page: number, attempt: number) => boolean; preprocess?: Preprocess; access?: string[]; applied?: { namespace: string; level: number }[] };

export function rows(count: number, prefix = 'P'): Document[] {
  return Array.from({ length: count }, (_, index) => ({ code: `${prefix}${String(index + 1).padStart(3, '0')}`, name: `Park ${index + 1}` }));
}

export function park(name = 'Park', count = 3, changeSets: EntityChangeSet[] = [touching({ id: 3, effective: '2024-10-01T00:00:00.000Z' }), touching({ id: 8, effective: '2026-03-01T00:00:00.000Z' })]): Park {
  return { declaration: entity({ name, fields: [field('code', 'TEXT', { key: true }), field('name')] }), changeSets, rows: () => rows(count, name.charAt(0)) };
}

export function answer(body: unknown, headers: Record<string, string> = {}, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
}

function openApi(pageMax: number) {
  return { paths: { '/entities/{name}/v{version}/aggregate': { get: { parameters: [{ name: 'fby_change_set_id' }, { name: 'fby_page_size', schema: { type: 'integer', maximum: pageMax } }] } } } };
}

export async function open({ url = URL_OF.workbook, signedIn = true, entities = [park(), park('Beach', 2)], rowLimit, textTypes, timezone = 'UTC', lockTimezone = false, drafts = true, idleTimeout, pageMax = 1000, hold = false, failing = () => false, preprocess = () => answer({ failures: [] }), access = ACCESS, applied = [] }: Setup = {}) {
  const held: Held[] = [];
  const asked: { entity: string; changeSetId: number; page: number; size: number }[] = [];
  const attempts = new Map<string, number>();
  const filby = {
    fetchProjections: async () => answer([]),
    fetchAdmin: async (request: Request) => {
      const { pathname, searchParams } = new URL(request.url);
      const route = pathname.slice(pathname.indexOf('/admin') + '/admin'.length);
      if (route === '/status') return answer({ hooks: [], notifications: { instance: polling() } });
      if (route === '/openapi.json') return pageMax === null ? answer({ error: 'No route' }, {}, 404) : answer(openApi(pageMax));
      if (route === '/migrations') return answer(applied.map((each) => ({ ...each, applied: '2026-12-10T08:00:00.000Z', comment: '', file: null })), { 'X-Total-Count': String(applied.length) });
      if (route === '/entities') return answer(entities.map(({ declaration: { name, version, description } }) => ({ name, version, description })));
      const [, name, part] = route.match(/^\/entities\/([^/]+)\/v1(?:\/(.+))?$/) ?? [];
      const found = entities.find(({ declaration }) => declaration.name === decodeURIComponent(name ?? ''));
      if (!found) return name === undefined ? answer([]) : answer({ error: `Entity ${decodeURIComponent(name)} v1 was not found` }, {}, 404);
      if (part === undefined) return answer(found.declaration);
      if (part === 'change-sets') return answer(found.changeSets);
      if (part === 'preprocess') return request.method === 'POST' ? preprocess(found.declaration.name, await request.json()) : answer({ error: `Method ${request.method} is not allowed` }, { Allow: 'POST' }, 405);
      const [changeSetId, asking] = ['fby_change_set_id', 'fby_page_size'].map((key) => Number(searchParams.get(key)));
      const size = Math.min(asking ?? 100, pageMax ?? 1000);
      const all = found.rows(changeSetId ?? 0);
      const keyOf = (row: Document) => JSON.stringify(found.declaration.fields.filter((each) => each.key).map((each) => String(row[each.name])));
      const after = searchParams.get('fby_after');
      const start = after === null ? 0 : all.findIndex((row) => keyOf(row) === after) + 1;
      const page = Math.floor(start / size) + 1;
      const key = `${found.declaration.name}/${page}`;
      const attempt = (attempts.get(key) ?? 0) + 1;
      attempts.set(key, attempt);
      asked.push({ entity: found.declaration.name, changeSetId: changeSetId ?? 0, page: page ?? 0, size: asking ?? 0 });
      if (hold) await new Promise<void>((release) => held.push({ entity: found.declaration.name, changeSetId: changeSetId ?? 0, page: page ?? 0, size, release }));
      if (failing(found.declaration.name, page ?? 0, attempt)) return answer({ error: 'The database is down' }, {}, 500);
      const records = all.slice(start, start + size);
      const lost = records.flatMap((row, index) => Object.entries(row).flatMap(([name, value]) => (typeof value === 'number' && !Number.isFinite(value) ? [{ path: [index, name], value: String(value) }] : [])))[0];
      if (lost) return answer({ error: `JSON cannot hold the value ${lost.value} at /${lost.path.join('/')}`, ...lost }, {}, 500);
      const next = new URLSearchParams({ fby_after: keyOf(records.at(-1) ?? {}), fby_change_set_id: String(changeSetId), fby_page_size: String(asking) });
      return answer(records, { ...(after === null && { 'X-Total-Count': String(all.length) }), ...(start + size < all.length && { Link: `<${pathname}?${next}>; rel="next"` }) });
    },
  };
  const spaces = [{ name: 'Parks', source: { driver: DRIVER }, ...(drafts && { drafts: { migrations: 'migrations' } }), environments: [{ name: 'Development', filby }, { name: 'Staging', filby: emptyFilby() }] }];
  const { driver, controller } = createControlledDriver(settings(access) as never);
  const browser = browse(createUi({ dist: DIST, spaces, drivers: { [DRIVER]: driver }, workbook: { timezone, lockTimezone, ...(rowLimit !== undefined && { rowLimit }), ...(textTypes !== undefined && { textTypes }) }, ...(idleTimeout !== undefined && { sessions: { idleTimeout } }) } as never));
  if (signedIn) await fetch('/drivers/filby-in-memory-driver/sign-in', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userName: USER, password: USER }) });
  renderAt(url);
  const page = async (name: string, number: number) => {
    await waitFor(() => expect(held.some((each) => each.entity === name && each.page === number)).toBe(true));
    return held.find((each) => each.entity === name && each.page === number) as Held;
  };
  return { ...browser, held, asked, page, controller, workbook: () => workbookOf(FIRST, 'filby-in-memory-driver', USER, { timezone, lockTimezone, rowLimit: rowLimit ?? 100000, ...(textTypes !== undefined && { textTypes }) }) };
}

export function menu() {
  return within(screen.getByRole('complementary'));
}

export async function items(environment: string) {
  const list = await menu().findByRole('list', { name: environment });
  await waitFor(() => expect(list.querySelector('.count')).toBeTruthy());
  return within(list)
    .getAllByRole('link')
    .map((link) => link.querySelector('span')?.textContent);
}

export function box(label: string) {
  return screen.getByLabelText(label) as HTMLInputElement;
}

export async function describeWorkbook(date = '2027-01-01', description = '2027 prices') {
  fireEvent.change(await screen.findByLabelText('Effective from'), { target: { value: date } });
  fireEvent.input(box('Description'), { target: { value: description } });
}

export function adder() {
  return screen.getByRole('combobox', { name: 'Add an entity' }) as HTMLSelectElement;
}

export function add(name: string) {
  fireEvent.change(adder(), { target: { value: `${name}@1` } });
}

export function tabs() {
  return screen.queryAllByRole('tab').map((tab) => tab.textContent);
}

export function tab(name: string) {
  return screen.getByRole('tab', { name: new RegExp(`^${name}`) });
}

export async function loaded(name: string) {
  await waitFor(() => expect(within(tab(name)).queryByRole('progressbar')).toBeNull());
  await waitFor(() => expect(document.querySelector('.workbook-body .workbook-progress')).toBeNull());
}

export function sheetOf(workbook: ReturnType<typeof workbookOf>, name: string) {
  const found = workbook.state.value.tabs.find((each) => each.name === name);
  if (found?.load.status !== 'ready') throw new Error(`${name} has not loaded`);
  return found.load.sheet;
}
