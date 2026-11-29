import { vi } from 'vitest';

import type { ChangeSet, Document, EntityDeclaration, EntityField, EnumDeclaration, HookDeclaration, HookDelivery, HookStatus, OpenApi, Operation, Parameter, PendingNotification, ProjectionSummary, Schema, Server } from '../src/types';

export type Stub = { status?: number; body?: unknown; headers?: Record<string, string> };
export type Routes = Record<string, Stub | ((url: URL) => Stub)>;

export const SERVERS: Server[] = [
  { id: 'production', name: 'Production' },
  { id: 'staging', name: 'Staging' },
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
  return { name: declaration.name, event: declaration.event, projection: declaration.projection, subscribers, deliveries };
}

export type Model = { projections?: ProjectionSummary[]; entities?: EntityDeclaration[]; enums?: EnumDeclaration[]; hooks?: HookDeclaration[]; status?: HookStatus[]; changeLogs?: Record<string, ChangeSet[]> };

// The routes of one server behind the UI's handler: the four lists, each entity's, enum's and hook's declaration, the delivery status of every hook and of each, and each projection's change log, keyed by '<name> v<n>'.
// The admin handler serves the same change log with the migration file of each change set, which is null unless the change set names one.
export function serverRoutes(id: string, model: Model = {}, base = ''): Routes {
  const { projections = [], entities = [], enums = [], hooks = [], status = hooks.map((declaration) => hookStatus(declaration)), changeLogs = {} } = model;
  const admin = `${base}/servers/${id}/admin`;
  const logged = [...new Set([...projections.map(({ name, version }) => `${name} v${version}`), ...Object.keys(changeLogs)])];
  return {
    [`${admin}/projections`]: { body: projections },
    ...Object.fromEntries(logged.map((key) => [`${admin}/projections/${encodeURIComponent(key.replace(/ v\d+$/, ''))}/${key.replace(/^.* /, '')}/change-sets`, { body: (changeLogs[key] ?? []).map((entry) => ({ migration: null, ...entry })) }])),
    [`${admin}/entities`]: { body: entities.map(({ name, version, description }) => ({ name, version, description })) },
    ...Object.fromEntries(entities.map((declaration) => [`${admin}/entities/${encodeURIComponent(declaration.name)}/v${declaration.version}`, { body: declaration }])),
    [`${admin}/enums`]: { body: enums },
    ...Object.fromEntries(enums.map((declaration) => [`${admin}/enums/${encodeURIComponent(declaration.name)}`, { body: declaration }])),
    [`${admin}/hooks`]: { body: hooks },
    ...Object.fromEntries(hooks.map((declaration) => [`${admin}/hooks/${encodeURIComponent(declaration.name)}`, { body: declaration }])),
    ...Object.fromEntries(status.map((entry) => [`${admin}/hooks/${encodeURIComponent(entry.name)}/status`, { body: entry }])),
    [`${admin}/status`]: { body: { hooks: status } },
    [`${base}/servers/${id}/api/changelog`]: (url) => ({ body: changeLogs[`${url.searchParams.get('projection')} v${url.searchParams.get('version')}`] ?? [] }),
  };
}

export function changeSet(overrides: Partial<ChangeSet> = {}): ChangeSet {
  return { id: 1, effective: '2020-01-01T00:00:00.000Z', description: '2020 Parks', lastModified: '2019-12-01T10:30:00.000Z', entityTag: 'a1b2c3d4', ...overrides };
}

export function parameter(name: string, schema: Schema = { type: 'string' }, extra: Partial<Parameter> = {}): Parameter {
  return { name, in: 'query', schema, ...extra };
}

export const CHANGE_SET_ID = parameter('fby_change_set_id', { type: 'integer' });
export const PAGE = parameter('fby_page', { type: 'integer', minimum: 1 });
export const PAGE_SIZE = parameter('fby_page_size', { type: 'integer', minimum: 1, default: 2, maximum: 3 });

export const PARK_SCHEMA: Schema = {
  type: 'object',
  properties: {
    code: { type: 'string' },
    name: { type: ['string', 'null'] },
    seasons: {
      type: 'array',
      items: {
        type: 'object',
        properties: { type: { type: 'string', enum: ['Owners', 'Guests'] }, start: { type: 'string', format: 'date-time' }, end: { type: ['string', 'null'], format: 'date-time' } },
        required: ['type', 'start'],
        additionalProperties: false,
      },
    },
  },
  required: ['code', 'seasons'],
  additionalProperties: false,
};

export function operation(overrides: Partial<Operation> = {}): Operation {
  return {
    operationId: 'get_parks_v1',
    summary: 'Parks v1',
    description: 'Holiday parks and their seasons',
    parameters: [CHANGE_SET_ID, parameter('code'), PAGE, PAGE_SIZE],
    responses: { 200: { description: 'The documents', content: { 'application/json': { schema: { type: 'array', items: PARK_SCHEMA } } } } },
    ...overrides,
  };
}

export function openapi(operations: Record<string, Operation> = { '/projections/Parks/v1': operation() }): OpenApi {
  return { openapi: '3.1.0', paths: Object.fromEntries(Object.entries(operations).map(([path, get]) => [path, { get }])) };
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
    const { status = 200, body, headers = {} } = typeof route === 'function' ? route(url) : route;
    return new Response(body === undefined ? null : JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
  });
  return requests;
}

const AMENITY: Schema = { type: 'object', properties: { name: { type: 'string' }, category: { type: 'string', enum: ['Pool', 'Entertainment'] } }, required: ['name', 'category'], additionalProperties: false };

const BEACH: Schema = { type: 'object', properties: { code: { type: 'string' }, name: { type: 'string' }, surfaces: { type: 'array', items: { type: 'string', enum: ['Sandy', 'Rocky'] } }, surveyed: { type: 'string', format: 'date-time' } }, required: ['code', 'name', 'surfaces', 'surveyed'], additionalProperties: false };

export const DETAILED_SCHEMA: Schema = {
  type: 'object',
  properties: {
    code: { type: 'string' },
    name: { type: 'string' },
    amenities: {
      type: 'array',
      items: { type: 'object', properties: { amenity_code: { type: 'string' }, amenity: { anyOf: [AMENITY, { type: 'null' }] } }, required: ['amenity_code', 'amenity'], additionalProperties: false },
    },
    beach_routes: {
      type: 'array',
      items: { type: 'object', properties: { name: { type: 'string' }, distance_metres: { type: 'integer' }, beach: { anyOf: [BEACH, { type: 'null' }] } }, required: ['name', 'distance_metres', 'beach'], additionalProperties: false },
    },
  },
  required: ['code', 'name', 'amenities', 'beach_routes'],
  additionalProperties: false,
};

export function detailed(): Operation {
  return operation({ operationId: 'get_parks_detailed_v1', summary: 'Parks (Detailed) v1', parameters: [CHANGE_SET_ID], responses: { 200: { description: 'The documents', content: { 'application/json': { schema: { type: 'array', items: DETAILED_SCHEMA } } } } } });
}

export function detailedPark(overrides: Partial<Document> = {}): Document {
  return {
    code: 'DC',
    name: 'Devon Cliffs',
    amenities: [
      { amenity_code: 'INDOOR_POOL', amenity: { name: 'Indoor Pool', category: 'Pool' } },
      { amenity_code: 'LIDO', amenity: null },
    ],
    beach_routes: [{ name: 'Cliff path', distance_metres: 400, beach: { code: 'SANDY_BAY', name: 'Sandy Bay', surfaces: ['Sandy', 'Rocky'], surveyed: '2020-03-01T00:00:00.000Z' } }],
    ...overrides,
  };
}

export const DEEP_SCHEMA: Schema = {
  type: 'object',
  properties: {
    id: { type: 'integer' },
    a: { type: 'array', items: { type: 'object', properties: { b: { type: 'array', items: { type: 'object', properties: { c: { type: 'integer' } } } } } } },
  },
};

export function deep(): Operation {
  return operation({ parameters: [CHANGE_SET_ID], responses: { 200: { description: 'Deep', content: { 'application/json': { schema: { type: 'array', items: DEEP_SCHEMA } } } } } });
}

// Parks with the models they sell, as the holiday park example's Parks (Detailed) serves them from Filby 1.0.0. Each model is a link row that carries no fields of its own (fields: []),
// only the model lookup and a nest of offers.
export const LINK_ROW_SCHEMA: Schema = {
  type: 'object',
  properties: {
    code: { type: 'string' },
    models: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          offers: {
            type: 'array',
            items: { type: 'object', properties: { year: { type: 'integer' }, offer_price: { type: ['string', 'null'] } }, required: ['year'], additionalProperties: false },
          },
          model: { anyOf: [{ type: 'object', properties: { code: { type: 'string' }, name: { type: 'string' } }, required: ['code', 'name'], additionalProperties: false }, { type: 'null' }] },
        },
        required: ['offers', 'model'],
        additionalProperties: false,
      },
    },
  },
  required: ['code', 'models'],
  additionalProperties: false,
};

export function linkRows(): Operation {
  return operation({ parameters: [CHANGE_SET_ID], responses: { 200: { description: 'The documents', content: { 'application/json': { schema: { type: 'array', items: LINK_ROW_SCHEMA } } } } } });
}

export function linkRowPark(overrides: Partial<Document> = {}): Document {
  return { code: 'DC', models: [{ offers: [{ year: 2026, offer_price: '19995.00' }], model: { code: 'CLW', name: 'Willerby Clearwater Lodge' } }], ...overrides };
}

const REGIONS: Schema = { type: 'string', enum: ['South West', 'Yorkshire', 'Wales'] };

// Parks as Filby 1.0.0 serves a projection that renames fields with { field, as }, whose amenities are link rows carrying no fields of their own (fields: []), only a lookup.
// Filby writes each alias into the property name, so park_code is Code, area is Region and amenity_ref and amenity_name are the amenity's Code and Name.
export const RENAMED_SCHEMA: Schema = {
  type: 'object',
  properties: {
    park_code: { type: 'string' },
    name: { type: 'string' },
    area: REGIONS,
    amenities: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          amenity: { anyOf: [{ type: 'object', properties: { amenity_ref: { type: 'string' }, amenity_name: { type: 'string' }, category: { type: 'string', enum: ['Pool', 'Entertainment'] } }, required: ['amenity_ref', 'amenity_name', 'category'], additionalProperties: false }, { type: 'null' }] },
        },
        required: ['amenity'],
        additionalProperties: false,
      },
    },
  },
  required: ['park_code', 'name', 'area', 'amenities'],
  additionalProperties: false,
};

export function renamed(): Operation {
  return operation({
    operationId: 'get_parks_renamed_v1',
    summary: 'Parks (Renamed) v1',
    parameters: [CHANGE_SET_ID, parameter('park_code'), parameter('area', { type: 'array', items: REGIONS }), parameter('amenity_name')],
    responses: { 200: { description: 'The documents', content: { 'application/json': { schema: { type: 'array', items: RENAMED_SCHEMA } } } } },
  });
}

export function renamedPark(overrides: Partial<Document> = {}): Document {
  return {
    park_code: 'DC',
    name: 'Devon Cliffs',
    area: 'South West',
    amenities: [{ amenity: { amenity_ref: 'INDOOR_POOL', amenity_name: 'Indoor Pool', category: 'Pool' } }, { amenity: null }],
    ...overrides,
  };
}

// Storage that throws on every access, as a browser's does when storage is disabled or full.
export function unavailableStorage() {
  vi.stubGlobal('localStorage', {
    getItem() {
      throw new Error('SecurityError');
    },
    setItem() {
      throw new Error('QuotaExceededError');
    },
  });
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
