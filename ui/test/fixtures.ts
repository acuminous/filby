import { vi } from 'vitest';

import type { ChangeSet, Document, EntityChangeSet, EntityDeclaration, EntityField, EnumDeclaration, HookDeclaration, HookDelivery, HookStatus, Migration, PendingNotification, Polling, ProjectionSummary, Server } from '../src/types';

export type Stub = { status?: number; body?: unknown; text?: string; headers?: Record<string, string> };
export type Routes = Record<string, Stub | ((url: URL) => Stub)>;

export const SERVERS: Server[] = [
  { id: 'production', name: 'Example (Production)', space: 'Example', environment: 'Production' },
  { id: 'staging', name: 'Example (Staging)', space: 'Example', environment: 'Staging' },
];

export function projection(overrides: Partial<ProjectionSummary> = {}): ProjectionSummary {
  return { name: 'Parks', version: 1, description: 'Holiday parks and their seasons', root: { name: 'Park', version: 1 }, ...overrides };
}

export function field(name: string, type = 'TEXT', overrides: Partial<EntityField> = {}): EntityField {
  return { name, type, key: false, nullable: false, since: null, ...overrides };
}

export function entity(overrides: Partial<EntityDeclaration> = {}): EntityDeclaration {
  return { name: 'Park', version: 1, description: null, fields: [field('code', 'TEXT', { key: true }), field('name')], checks: [], projections: [{ name: 'Parks', version: 1 }], ...overrides };
}

export function enumeration(name = 'customer_type', values: (string | EnumDeclaration['values'][number])[] = ['Guest', 'Owner'], declaredName?: string): EnumDeclaration {
  return { name, ...(declaredName !== undefined && { declaredName }), values: values.map((value) => (typeof value === 'string' ? { value, since: null } : value)) };
}

export function hook(overrides: Partial<HookDeclaration> = {}): HookDeclaration {
  return { name: 'sns/add-change-set/*', description: null, event: 'ADD_CHANGE_SET', projection: null, ...overrides };
}

export function pending(overrides: Partial<PendingNotification> = {}): PendingNotification {
  return { status: 'PENDING', scheduledFor: '2026-07-01T01:00:00.000Z', attempts: 0, lastAttempted: null, exhausted: false, ...overrides };
}

export function delivery(overrides: Partial<HookDelivery> = {}): HookDelivery {
  return { projection: { name: 'Parks', version: 1 }, lastDelivered: '2026-06-01T09:00:00.000Z', pending: [], ...overrides };
}

export function hookStatus(declaration: HookDeclaration = hook(), deliveries: HookDelivery[] = [], subscribers = 1): HookStatus {
  return { name: declaration.name, event: declaration.event, projection: declaration.projection, subscribers, maxAttempts: 10, deliveries };
}

export function polling(overrides: Partial<Polling> = {}): Polling {
  return { started: true, lastSuccessfulPollAt: '2026-07-01T00:59:30.000Z', failuresSinceLastSuccess: 0, lastError: null, ...overrides };
}

export type Model = { projections?: ProjectionSummary[]; entities?: EntityDeclaration[]; enums?: EnumDeclaration[]; hooks?: HookDeclaration[]; status?: HookStatus[]; polling?: Polling; changeLogs?: Record<string, ChangeSet[]>; touched?: Record<string, EntityChangeSet[]> };

// The routes of one server behind the UI's handler: the four lists, each entity's, enum's and hook's declaration, the delivery status of every hook with the polling of the instance that answered, and each projection's change log, keyed by '<name> v<n>'.
// The admin handler serves the same change log with the migration file of each change set, which is null unless the change set names one.
// It also serves the change sets that touched each entity, keyed in the same way, which are none unless the model names some.
export function serverRoutes(id: string, model: Model = {}, base = ''): Routes {
  const { projections = [], entities = [], enums = [], hooks = [], status = hooks.map((declaration) => hookStatus(declaration)), polling: instance = polling(), changeLogs = {}, touched = {} } = model;
  const admin = `${base}/servers/${id}/admin`;
  const logged = [...new Set([...projections.map(({ name, version }) => `${name} v${version}`), ...Object.keys(changeLogs)])];
  return {
    [`${admin}/projections`]: { body: projections },
    ...Object.fromEntries(logged.map((key) => [`${admin}/projections/${encodeURIComponent(key.replace(/ v\d+$/, ''))}/${key.replace(/^.* /, '')}/change-sets`, { body: (changeLogs[key] ?? []).map((entry) => ({ migration: null, ...entry })) }])),
    [`${admin}/entities`]: { body: entities.map(({ name, version, description }) => ({ name, version, description })) },
    ...Object.fromEntries(entities.map((declaration) => [`${admin}/entities/${encodeURIComponent(declaration.name)}/v${declaration.version}`, { body: declaration }])),
    ...Object.fromEntries(entities.map(({ name, version }) => [`${admin}/entities/${encodeURIComponent(name)}/v${version}/change-sets`, { body: touched[`${name} v${version}`] ?? [] }])),
    [`${admin}/enums`]: { body: enums },
    ...Object.fromEntries(enums.map((declaration) => [`${admin}/enums/${encodeURIComponent(declaration.name)}`, { body: declaration }])),
    [`${admin}/hooks`]: { body: hooks },
    ...Object.fromEntries(hooks.map((declaration) => [`${admin}/hooks/${encodeURIComponent(declaration.name)}`, { body: declaration }])),
    [`${admin}/status`]: { body: { hooks: status, notifications: { counts: { pending: 0, claimed: 0, overdue: 0, exhausted: 0 }, instance } } },
    [`${base}/servers/${id}/api/changelog`]: (url) => ({ body: changeLogs[`${url.searchParams.get('projection')} v${url.searchParams.get('version')}`] ?? [] }),
  };
}

export function changeSet(overrides: Partial<ChangeSet> = {}): ChangeSet {
  return { id: 1, effective: '2020-01-01T00:00:00.000Z', description: '2020 Parks', lastModified: '2019-12-01T10:30:00.000Z', entityTag: 'a1b2c3d4', ...overrides };
}

export function migration(name: string, url: string | null = null): Migration {
  return { name, url };
}

export function touching(overrides: Partial<EntityChangeSet> = {}): EntityChangeSet {
  return { ...changeSet(), migration: migration('0002.parks.yaml'), set: 1, deleted: 0, ...overrides };
}

export function park(overrides: Partial<Document> = {}): Document {
  return { code: 'DC', name: 'Devon Cliffs', seasons: [{ type: 'Guests', start: '2020-03-01T00:00:00.000Z', end: '2020-11-01T00:00:00.000Z' }], ...overrides };
}

// The base element the UI's server puts in the page to name the path the UI is mounted under; test/setup.ts removes it after each test.
export function mountUnder(href: string) {
  const base = document.createElement('base');
  base.setAttribute('href', href);
  document.head.prepend(base);
}

// Every stub serves the two servers at /config.json unless the routes say otherwise.
export function stubApi(routes: Routes) {
  const requests: URL[] = [];
  const served: Routes = { '/config.json': { body: { servers: SERVERS } }, ...routes };
  vi.stubGlobal('fetch', async (input: string | URL) => {
    const url = new URL(String(input), 'http://localhost');
    requests.push(url);
    const route = served[url.pathname];
    if (!route) return new Response(JSON.stringify({ error: `No route for ${url.pathname}` }), { status: 404, headers: { 'Content-Type': 'application/json' } });
    const { status = 200, body, text, headers = {} } = typeof route === 'function' ? route(url) : route;
    return new Response(text ?? (body === undefined ? null : JSON.stringify(body)), { status, headers: { 'Content-Type': 'application/json', ...headers } });
  });
  return requests;
}

// happy-dom's document has no execCommand, so define one that records the command and the selected text box's value; test/setup.ts removes it after each test.
export function stubExecCommand(result = true) {
  const calls: { command: string; text: string | undefined }[] = [];
  const execCommand = (command: string) => {
    const active = document.activeElement;
    calls.push({ command, text: active instanceof HTMLTextAreaElement ? active.value.slice(active.selectionStart, active.selectionEnd) : undefined });
    return result;
  };
  Object.defineProperty(document, 'execCommand', { value: execCommand, configurable: true });
  return calls;
}

// happy-dom's navigator has no clipboard to spy on, so define one; test/setup.ts removes it after each test.
export function stubClipboard(writeText: (text: string) => Promise<void> = async () => {}) {
  const spy = vi.fn(writeText);
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: spy }, configurable: true });
  return spy;
}

export function captureDownloads() {
  const saved: { blob: Blob; name: string }[] = [];
  let latest: Blob | undefined;
  vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
    latest = blob as Blob;
    return 'blob:saved';
  });
  vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});
  vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
    if (latest && this.getAttribute('href') === 'blob:saved') saved.push({ blob: latest, name: this.download });
  });
  return saved;
}
