import path from 'node:path';
import { createControlledDriver } from '@filby/in-memory-driver';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { isDataRoute } from '../lib/create-ui.js';
import { createUi } from '../lib/index.js';
import { instance } from './upstream.js';

type Ui = ReturnType<typeof createUi>;

const DIST = path.resolve('test/fixtures/dist');
const ORIGIN = 'http://ui.test';
const DRIVER = '@filby/in-memory-driver';
const OWN_PAGE = { 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json' };
const AUTHOR = ['READ_CHANGES', 'READ_DRAFTS', 'CREATE_DRAFT', 'UPDATE_DRAFT', 'PROPOSE_DRAFT'];
const UPDATE = '/servers/parks-staging/update-draft';
const ORIGIN_OF = '/servers/parks-staging/origin';
const FOLDER = 'data/migrations';

const changeSet = (entity: string, effective: string) => JSON.stringify([{ operation: 'ADD_CHANGE_SET', description: `${entity} changes`, effective, changes: [{ entity: `${entity}@1`, action: 'SET', data: [{ code: 'A' }] }] }]);

const SEED = { changes: [{ id: 'change-1', title: 'Park changes', comment: '', author: 'ben', approver: 'ada', migrations: [{ namespace: 'default', level: 1, name: '0001.park-changes.yaml' }], changeTypes: ['MIGRATIONS'], packageVersion: '1.0.0', link: 'https://repository.example.com/commits/abc', since: { 'parks-staging': '2026-12-01T09:00:00.000Z' } }] };

function memory(seed?: object) {
  const configuration = {
    users: ['ada', 'ben', 'cy'].map((userName) => ({ userName, name: { ada: 'Ada Okafor', ben: 'Ben Hughes', cy: 'Cy Thomas' }[userName] as string, password: userName })),
    servers: [{ name: 'parks-staging', branch: 'main' }, { name: 'parks-production', upstream: 'parks-staging' }],
    migrations: [{ folder: FOLDER }],
    access: { nobody: { 'parks-staging': ['READ_CHANGES'] }, users: { ada: { 'parks-staging': AUTHOR }, cy: { 'parks-staging': ['READ_CHANGES', 'READ_DRAFTS', 'CREATE_DRAFT'] } } },
  };
  return createControlledDriver(configuration as never, seed as never);
}

function ui(driver: unknown) {
  const space = { name: 'Parks', source: { driver: DRIVER }, drafts: { migrations: `${FOLDER}/` }, environments: [{ name: 'Staging', filby: instance(), branch: 'main' }, { name: 'Production', filby: instance() }] };
  return createUi({ dist: DIST, spaces: [space], drivers: { [DRIVER]: driver }, drafting: { timezone: 'Europe/London' } } as never);
}

function send(to: Ui, route: string, init: RequestInit = {}) {
  return to.fetch(new Request(`${ORIGIN}${route}`, init));
}

async function signedIn(to: Ui, userName: string) {
  const response = await send(to, '/drivers/filby-in-memory-driver/sign-in', { method: 'POST', headers: OWN_PAGE, body: JSON.stringify({ userName, password: userName }) });
  return { Cookie: (response.headers.get('Set-Cookie') ?? '').split('; ')[0] ?? '' };
}

async function post(to: Ui, userName: string | undefined, route: string, body: unknown) {
  const response = await send(to, route, { method: 'POST', headers: { ...OWN_PAGE, ...(userName && (await signedIn(to, userName))) }, body: JSON.stringify(body) });
  return [response.status, await response.json()];
}

async function read(to: Ui, userName: string | undefined, route: string) {
  const response = await send(to, route, { headers: userName ? await signedIn(to, userName) : {} });
  return [response.status, await response.json()];
}

async function drafted(to: Ui, entity = 'Park') {
  await post(to, 'ada', '/servers/parks-staging/create-draft', { title: 'Park names', comment: '', migrations: [{ migration: { name: 'park-names.yaml', content: changeSet(entity, '2027-06-01T00:00:00Z') }, files: [] }], proposed: false });
}

function arrives(controller: ReturnType<typeof memory>['controller'], entity: string, effective: string) {
  const level = (controller.state().servers[0]?.changes.length ?? 0) + 1;
  const name = `000${level}.${entity.toLowerCase()}-changes.yaml`;
  return controller.changeArrives('parks-staging', { author: 'ben', title: `${entity} changes`, comment: '', migrations: [{ namespace: 'default', level, name, content: changeSet(entity, effective) }], changeTypes: ['MIGRATIONS'], packageVersion: '1.0.0' } as never);
}

function draftOf(controller: ReturnType<typeof memory>['controller']) {
  const [draft] = controller.state().servers[0]?.drafts ?? [];
  return { currency: draft?.currency, migrations: draft?.migrations.map(({ name }) => name) };
}

describe('the route that updates a draft', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('is a data route', () => {
    expect(isDataRoute(UPDATE)).toBe(true);
    expect(isDataRoute(ORIGIN_OF)).toBe(true);
  });

  it('has the driver give a draft that is behind the next number, which makes it current', async () => {
    const { driver, controller } = memory();
    const to = ui(driver);
    await drafted(to);
    arrives(controller, 'Beach', '2027-05-01T00:00:00Z');
    expect(draftOf(controller)).toEqual({ currency: 'BEHIND', migrations: ['0001.park-names.yaml'] });
    expect(await post(to, 'ada', UPDATE, { draft: 'draft-1' })).toEqual([200, { ok: true, value: {} }]);
    expect(draftOf(controller)).toEqual({ currency: 'CURRENT', migrations: ['0002.park-names.yaml'] });
  });

  it('answers with the refusal of the driver, and leaves the draft as it was, when the draft is overtaken', async () => {
    const { driver, controller } = memory();
    const to = ui(driver);
    await drafted(to);
    arrives(controller, 'Park', '2027-05-01T00:00:00Z');
    expect(await post(to, 'ada', UPDATE, { draft: 'draft-1' })).toEqual([200, { ok: false, refusal: { reason: 'WRONG_STATE', message: 'The draft has been overtaken by a migration on main' } }]);
    expect(draftOf(controller)).toEqual({ currency: 'OVERTAKEN', migrations: ['0001.park-names.yaml'] });
  });

  it('answers with the refusal of the driver for a draft that is current, a user without the access and a visitor', async () => {
    const { driver, controller } = memory();
    const to = ui(driver);
    await drafted(to);
    expect((await post(to, 'ada', UPDATE, { draft: 'draft-1' }))[1]).toMatchObject({ ok: false, refusal: { reason: 'WRONG_STATE' } });
    arrives(controller, 'Beach', '2027-05-01T00:00:00Z');
    expect((await post(to, 'cy', UPDATE, { draft: 'draft-1' }))[1]).toMatchObject({ ok: false, refusal: { reason: 'NOT_PERMITTED' } });
    expect((await post(to, undefined, UPDATE, { draft: 'draft-1' }))[1]).toMatchObject({ ok: false, refusal: { reason: 'NOT_SIGNED_IN' } });
    expect(draftOf(controller).currency).toBe('BEHIND');
  });

  it('needs the draft, and is only posted from a page of this Filby UI', async () => {
    const { driver } = memory();
    const to = ui(driver);
    expect(await post(to, 'ada', UPDATE, {})).toEqual([400, { error: "This request needs 'draft', as text" }]);
    expect((await send(to, UPDATE)).status).toBe(405);
    expect((await send(to, UPDATE, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"draft":"draft-1"}' })).status).toBe(403);
  });

  it('answers 404 for a driver that cannot update a draft', async () => {
    const { driver } = memory();
    const { updateDraft: _, ...without } = driver;
    expect(await post(ui(without), 'ada', UPDATE, { draft: 'draft-1' })).toEqual([404, { error: "Server 'parks-staging' takes no drafts made in Filby UI" }]);
  });

  it('answers 502 when the driver fails', async () => {
    const { driver, controller } = memory();
    controller.fail('updateDraft');
    expect(await post(ui(driver), 'ada', UPDATE, { draft: 'draft-1' })).toEqual([502, { error: "The driver '@filby/in-memory-driver' failed" }]);
  });
});

describe('the route that reads who authored and approved a migration', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('answers with the names of the author and the approver and the link to the change, and nothing else', async () => {
    const { driver } = memory(SEED);
    expect(await read(ui(driver), undefined, `${ORIGIN_OF}?namespace=default&level=1`)).toEqual([200, { ok: true, value: { author: { name: 'Ben Hughes' }, approver: { name: 'Ada Okafor' }, link: 'https://repository.example.com/commits/abc' } }]);
  });

  it('answers with the refusal of the driver for a migration that no change added', async () => {
    const { driver } = memory();
    expect((await read(ui(driver), 'ada', `${ORIGIN_OF}?namespace=default&level=7`))[1]).toMatchObject({ ok: false, refusal: { reason: 'NOT_FOUND' } });
  });

  it('needs a namespace and a whole level', async () => {
    const { driver } = memory();
    const to = ui(driver);
    for (const query of ['', '?namespace=default', '?level=1', '?namespace=default&level=one', '?namespace=default&level=1.5']) expect((await read(to, 'ada', `${ORIGIN_OF}${query}`))[0]).toBe(400);
  });
});
