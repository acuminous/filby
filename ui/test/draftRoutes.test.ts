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
const AUTHOR = ['READ_CHANGES', 'READ_DRAFTS', 'CREATE_DRAFT', 'PROPOSE_DRAFT'];
const CREATE = '/servers/parks-staging/create-draft';
const UNDEPLOYED = '/servers/parks-staging/undeployed';
const MIGRATION = ['- operation: ADD_CHANGE_SET', '  description: "2027 prices"', '  effective: 2027-06-01', '  timezone: Europe/London', '  changes:', '    - entity: "Park@1"', '      source: "./2027-prices.park.csv"', ''].join('\n');
const CSV = 'fby_action,code,name\nSET,DC,Devon Cliffs\nDELETE,GA,\n';
const CHANGE = { migration: { name: '2027-prices.yaml', content: MIGRATION }, files: [{ name: '2027-prices.park.csv', content: CSV }] };
const DRAFT = { title: '2027 prices', comment: 'Park: 1 changed, 1 deleted', migrations: [CHANGE], proposed: false };
const holding = (...files: { name: string; content: string }[]) => ({ ...DRAFT, migrations: [{ ...CHANGE, files }] });
const EXPIRY = ['- operation: ADD_CHANGE_SET', '  description: "2027 prices expiry"', '  effective: 2027-09-01', '  timezone: Europe/London', '  changes:', '    - entity: "Park@1"', '      source: "./2027-prices-expiry.park.csv"', ''].join('\n');
const BACK = 'fby_action,code,name\nSET,DC,Devon Cliffs Park\nSET,GA,Greenacres\n';
const REVERSAL = { migration: { name: '2027-prices-expiry.yaml', content: EXPIRY }, files: [{ name: '2027-prices-expiry.park.csv', content: BACK }] };
const ENDING = { ...DRAFT, migrations: [CHANGE, REVERSAL] };

const changeSet = (entity: string, effective: string) => JSON.stringify([{ operation: 'ADD_CHANGE_SET', description: `${entity} changes`, effective, changes: [{ entity: `${entity}@1`, action: 'SET', data: [{ code: 'A' }] }] }]);

function memory() {
  const configuration = {
    users: ['ada', 'cy'].map((userName) => ({ userName, name: { ada: 'Ada Okafor', cy: 'Cy Thomas' }[userName] as string, password: userName })),
    servers: [{ name: 'parks-staging', branch: 'main' }, { name: 'parks-production', upstream: 'parks-staging' }],
    migrations: [{ folder: 'data/migrations' }],
    access: { nobody: { 'parks-staging': ['READ_CHANGES'] }, users: { ada: { 'parks-staging': AUTHOR }, cy: { 'parks-staging': ['READ_CHANGES', 'READ_DRAFTS', 'CREATE_DRAFT'] } } },
  };
  return createControlledDriver(configuration as never);
}

function ui(driver: unknown, drafts: object | null = { migrations: 'data/migrations/' }) {
  const space = { name: 'Parks', source: { driver: DRIVER }, ...(drafts && { drafts }), environments: [{ name: 'Staging', filby: instance(), branch: 'main' }, { name: 'Production', filby: instance() }] };
  return createUi({ dist: DIST, spaces: [space], drivers: { [DRIVER]: driver }, ...(drafts && { drafting: { timezone: 'Europe/London' } }) } as never);
}

function send(to: Ui, route: string, init: RequestInit = {}) {
  return to.fetch(new Request(`${ORIGIN}${route}`, init));
}

async function signedIn(to: Ui, userName: string) {
  const response = await send(to, '/drivers/filby-in-memory-driver/sign-in', { method: 'POST', headers: OWN_PAGE, body: JSON.stringify({ userName, password: userName }) });
  return { Cookie: (response.headers.get('Set-Cookie') ?? '').split('; ')[0] ?? '' };
}

async function create(to: Ui, userName: string | undefined, body: unknown, route = CREATE) {
  const response = await send(to, route, { method: 'POST', headers: { ...OWN_PAGE, ...(userName && (await signedIn(to, userName))) }, body: typeof body === 'string' ? body : JSON.stringify(body) });
  return [response.status, await response.json()];
}

async function undeployed(to: Ui, userName: string | undefined, query = '') {
  const response = await send(to, `${UNDEPLOYED}${query}`, { headers: userName ? await signedIn(to, userName) : {} });
  return [response.status, await response.json()];
}

describe('the route that creates a draft', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('is a data route', () => {
    expect(isDataRoute(CREATE)).toBe(true);
    expect(isDataRoute(UNDEPLOYED)).toBe(true);
  });

  it('hands the migration and its files to the driver, in the migrations folder of the space, and answers with the draft', async () => {
    const { driver, controller } = memory();
    expect(await create(ui(driver), 'ada', DRAFT)).toEqual([200, { ok: true, value: { id: 'draft-1', state: 'DRAFT' } }]);
    const [draft] = controller.state().servers[0]?.drafts ?? [];
    expect(draft).toMatchObject({ id: 'draft-1', title: '2027 prices', comment: 'Park: 1 changed, 1 deleted', state: 'DRAFT', author: { id: 'ada', name: 'Ada Okafor' } });
    expect(draft?.files).toEqual({ 'data/migrations/0001.2027-prices.yaml': MIGRATION.replace('./2027-prices.park.csv', './0001.2027-prices.park.csv'), 'data/migrations/0001.2027-prices.park.csv': CSV });
  });

  it('hands two migrations to the driver in the order given, which keeps them as one draft', async () => {
    const { driver, controller } = memory();
    expect(await create(ui(driver), 'ada', ENDING)).toEqual([200, { ok: true, value: { id: 'draft-1', state: 'DRAFT' } }]);
    const drafts = controller.state().servers[0]?.drafts ?? [];
    expect(drafts.map(({ migrations }) => migrations)).toEqual([
      [
        { namespace: 'default', level: 1, name: '0001.2027-prices.yaml' },
        { namespace: 'default', level: 2, name: '0002.2027-prices-expiry.yaml' },
      ],
    ]);
    expect(drafts[0]?.files).toEqual({
      'data/migrations/0001.2027-prices.yaml': MIGRATION.replace('./2027-prices.park.csv', './0001.2027-prices.park.csv'),
      'data/migrations/0002.2027-prices-expiry.yaml': EXPIRY.replace('./2027-prices-expiry.park.csv', './0002.2027-prices-expiry.park.csv'),
      'data/migrations/0001.2027-prices.park.csv': CSV,
      'data/migrations/0002.2027-prices-expiry.park.csv': BACK,
    });
  });

  it('refuses both migrations when the framework cannot read one of them, and names that one', async () => {
    const { driver, controller } = memory();
    const asked = vi.spyOn(driver, 'createDraft');
    const made = ui(driver);
    const ending = (expiry: object, change: object = CHANGE) => create(made, 'ada', { ...ENDING, migrations: [change, expiry] });
    expect(await ending({ ...REVERSAL, files: [{ name: '2027-prices-expiry.park.csv', content: 'fby_action,code,name\nSET,DC\n' }] })).toEqual([422, { error: '2027-prices-expiry.yaml: Error parsing 2027-prices-expiry.park.csv:2 - Too few fields: expected 3 fields but parsed 2' }]);
    expect(await ending({ ...REVERSAL, migration: { name: '2027-prices-expiry.yaml', content: EXPIRY.replace('  timezone: Europe/London\n', '') } })).toEqual([422, { error: expect.stringMatching(/^2027-prices-expiry\.yaml: \/0\/effective /) }]);
    expect(await ending({ ...REVERSAL, files: [] })).toEqual([422, { error: expect.stringMatching(/^2027-prices-expiry\.yaml: .*ENOENT/) }]);
    expect(await ending({ migration: { ...REVERSAL.migration, content: EXPIRY.replace('2027-prices-expiry.park.csv', '2027-prices.park.csv') }, files: [] })).toEqual([422, { error: expect.stringMatching(/^2027-prices-expiry\.yaml: .*ENOENT.*2027-prices\.park\.csv/) }]);
    expect(await ending(REVERSAL, { ...CHANGE, files: [] })).toEqual([422, { error: expect.stringMatching(/^2027-prices\.yaml: .*ENOENT/) }]);
    expect(await ending({ ...REVERSAL, migration: { ...REVERSAL.migration, name: '2027-prices.yaml' } })).toEqual([422, { error: 'More than one file is named 2027-prices.yaml' }]);
    expect(await ending({ ...REVERSAL, files: [...REVERSAL.files, ...CHANGE.files] })).toEqual([422, { error: 'More than one file is named 2027-prices.park.csv' }]);
    expect(await ending({ ...REVERSAL, migration: { ...REVERSAL.migration, name: '../2027-prices-expiry.yaml' } })).toEqual([422, { error: "The file name '../2027-prices-expiry.yaml' is not the name of a file in a migrations folder" }]);
    expect(asked).not.toHaveBeenCalled();
    expect(controller.state().servers[0]?.drafts).toEqual([]);
  });

  it('creates the draft as proposed when asked to', async () => {
    const { driver, controller } = memory();
    expect(await create(ui(driver), 'ada', { ...DRAFT, proposed: true })).toEqual([200, { ok: true, value: { id: 'draft-1', state: 'PROPOSED' } }]);
    expect(controller.state().servers[0]?.drafts[0]).toMatchObject({ state: 'PROPOSED', proposer: { id: 'ada' } });
  });

  it('takes the folder from the configuration and never from the request', async () => {
    const { driver, controller } = memory();
    await create(ui(driver), 'ada', { ...DRAFT, folder: 'elsewhere', server: 'parks-production' });
    expect(Object.keys(controller.state().servers[0]?.drafts[0]?.files ?? {})).toEqual(['data/migrations/0001.2027-prices.yaml', 'data/migrations/0001.2027-prices.park.csv']);
  });

  it('refuses someone who has not signed in before it reads the change set', async () => {
    const { driver, controller } = memory();
    const made = ui(driver);
    const unread = new ReadableStream({
      pull() {
        throw new Error('The change set was read');
      },
    });
    const response = await send(made, CREATE, { method: 'POST', headers: OWN_PAGE, body: unread, duplex: 'half' } as RequestInit);
    expect([response.status, await response.json()]).toEqual([401, { error: 'Sign in to send rows to this environment' }]);
    expect(await create(made, undefined, DRAFT)).toEqual([401, { error: 'Sign in to send rows to this environment' }]);
    expect(controller.state().servers[0]?.drafts).toEqual([]);
  });

  it('answers with the refusal of the driver, and creates nothing', async () => {
    const { driver, controller } = memory();
    const made = ui(driver);
    expect(await create(made, 'cy', { ...DRAFT, proposed: true })).toEqual([200, { ok: false, refusal: { reason: 'NOT_PERMITTED', message: 'Cy Thomas is not permitted to propose a draft for parks-staging' } }]);
    expect(controller.state().servers[0]?.drafts).toEqual([]);
  });

  it('refuses a migration the framework cannot read, with the message of the framework, before the driver is asked', async () => {
    const { driver, controller } = memory();
    const asked = vi.spyOn(driver, 'createDraft');
    const made = ui(driver);
    expect(await create(made, 'ada', { ...DRAFT, migrations: [{ ...CHANGE, migration: { name: '2027-prices.yaml', content: MIGRATION.replace('  timezone: Europe/London\n', '') } }] })).toEqual([422, { error: expect.stringMatching(/^2027-prices\.yaml: \/0\/effective '2027-06-01' is a calendar date in the change set's timezone, but the change set has no timezone/) }]);
    expect(await create(made, 'ada', holding({ name: '2027-prices.park.csv', content: 'fby_action,code,name\nSET,DC\n' }))).toEqual([422, { error: '2027-prices.yaml: Error parsing 2027-prices.park.csv:2 - Too few fields: expected 3 fields but parsed 2' }]);
    expect(await create(made, 'ada', holding({ name: '2027-prices.park.csv', content: 'code,name\nDC,Devon Cliffs\n' }))).toEqual([422, { error: "2027-prices.yaml: Frame for entity 'Park v1' does not specify an action and 2027-prices.park.csv has no fby_action column" }]);
    expect(await create(made, 'ada', holding())).toEqual([422, { error: expect.stringMatching(/^2027-prices\.yaml: .*ENOENT/) }]);
    expect(asked).not.toHaveBeenCalled();
    expect(controller.state().servers[0]?.drafts).toEqual([]);
  });

  it('refuses a file name that would be written outside the folder', async () => {
    const { driver } = memory();
    const made = ui(driver);
    for (const name of ['../2027-prices.park.csv', 'csv/2027-prices.park.csv', '..', ' ', 'a\\b.csv']) expect(await create(made, 'ada', holding({ name, content: CSV }))).toEqual([422, { error: `The file name '${name}' is not the name of a file in a migrations folder` }]);
    expect(await create(made, 'ada', { ...DRAFT, migrations: [{ ...CHANGE, migration: { name: '/tmp/2027-prices.yaml', content: MIGRATION } }] })).toEqual([422, { error: "The file name '/tmp/2027-prices.yaml' is not the name of a file in a migrations folder" }]);
    expect(await create(made, 'ada', holding(...CHANGE.files, ...CHANGE.files))).toEqual([422, { error: 'More than one file is named 2027-prices.park.csv' }]);
  });

  it('refuses a body that is not a draft', async () => {
    const { driver } = memory();
    const made = ui(driver);
    const error = "This request needs a 'title' and a 'comment' as text, 'proposed' as true or false, and a list of at least one of 'migrations', each a 'migration' and a list of its 'files', with a name and content for each";
    for (const body of [{}, { ...DRAFT, title: 7 }, { ...DRAFT, comment: undefined }, { ...DRAFT, proposed: 'yes' }, { ...DRAFT, migrations: [{ migration: { name: 'a.yaml' }, files: [] }] }, { ...DRAFT, migrations: [] }, { ...DRAFT, migrations: CHANGE }, { ...DRAFT, migrations: [CHANGE.migration] }, { ...DRAFT, migrations: [{ migration: CHANGE.migration }] }, { ...DRAFT, migrations: undefined, migration: CHANGE.migration, files: CHANGE.files }, { ...DRAFT, migrations: [CHANGE.migration], files: CHANGE.files }, holding({ content: '' } as never), { ...DRAFT, migrations: [{ ...CHANGE, files: 'none' }] }]) expect(await create(made, 'ada', body)).toEqual([400, { error }]);
    expect(await create(made, 'ada', '[]')).toEqual([400, { error: 'The body of this request must be a JSON object' }]);
  });

  it('refuses a body larger than 32 MiB', async () => {
    const { driver, controller } = memory();
    expect(await create(ui(driver), 'ada', holding({ name: '2027-prices.park.csv', content: 'x'.repeat(32 * 1024 * 1024) }))).toEqual([413, { error: 'The change set is larger than 32 MiB' }]);
    expect(controller.state().servers[0]?.drafts).toEqual([]);
  });

  it('takes a body far larger than the other routes do', async () => {
    const { driver } = memory();
    const rows = Array.from({ length: 100000 }, (_, index) => `SET,P${index},Park ${index}`).join('\n');
    expect(await create(ui(driver), 'ada', holding({ name: '2027-prices.park.csv', content: `fby_action,code,name\n${rows}\n` }))).toEqual([200, { ok: true, value: { id: 'draft-1', state: 'DRAFT' } }]);
  });

  it('takes a CSV file of more rows than the framework reads by default, because the 32 MiB of the body is the limit', async () => {
    const { driver, controller } = memory();
    const rows = Array.from({ length: 500001 }, (_, index) => `SET,P${index},`).join('\n');
    expect(await create(ui(driver), 'ada', holding({ name: '2027-prices.park.csv', content: `fby_action,code,name\n${rows}\n` }))).toEqual([200, { ok: true, value: { id: 'draft-1', state: 'DRAFT' } }]);
    expect(controller.state().servers[0]?.drafts).toHaveLength(1);
  }, 60000);

  it('is refused from another site, by another method and with another content type', async () => {
    const { driver } = memory();
    const made = ui(driver);
    const cookie = await signedIn(made, 'ada');
    expect((await send(made, CREATE, { method: 'POST', headers: { ...cookie, 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'cross-site' }, body: JSON.stringify(DRAFT) })).status).toBe(403);
    expect((await send(made, CREATE, { method: 'POST', headers: { ...cookie, 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'text/plain' }, body: JSON.stringify(DRAFT) })).status).toBe(415);
    const got = await send(made, CREATE, { headers: cookie });
    expect([got.status, got.headers.get('Allow')]).toEqual([405, 'POST']);
  });

  it('is refused for an environment that takes no drafts', async () => {
    const { driver } = memory();
    expect(await create(ui(driver), 'ada', DRAFT, '/servers/parks-production/create-draft')).toEqual([404, { error: "Server 'parks-production' takes no drafts made in Filby UI" }]);
    expect(await create(ui(driver, null), 'ada', DRAFT)).toEqual([404, { error: "Server 'parks-staging' takes no drafts made in Filby UI" }]);
    expect(await create(ui(driver), 'ada', DRAFT, '/servers/nowhere/create-draft')).toEqual([404, { error: "Server 'nowhere' does not exist" }]);
  });

  it('is refused when the driver creates no drafts', async () => {
    const { driver } = memory();
    const { createDraft, listUndeployed, ...reading } = driver;
    expect(() => ui(reading)).toThrow("The space 'Parks' has drafts, and the driver '@filby/in-memory-driver' cannot create them");
    const made = ui(reading, null);
    expect(await create(made, 'ada', DRAFT)).toEqual([404, { error: "Server 'parks-staging' takes no drafts made in Filby UI" }]);
    expect(await undeployed(made, 'ada')).toEqual([404, { error: "Server 'parks-staging' takes no drafts made in Filby UI" }]);
  });

  it('answers 502 when the driver fails', async () => {
    const { driver, controller } = memory();
    controller.fail('createDraft');
    expect(await create(ui(driver), 'ada', DRAFT)).toEqual([502, { error: "The driver '@filby/in-memory-driver' failed" }]);
  });
});

describe('the route that lists the migrations merged and not deployed', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  function arrived() {
    const made = memory();
    const arrive = (level: number, name: string, content: string, namespace = 'default') => made.controller.changeArrives('parks-staging', { author: 'cy', title: name, comment: '', migrations: [{ namespace, level, name, content, link: `https://repository.example.com/${name}` }], changeTypes: ['MIGRATIONS'], packageVersion: '1.0.0' });
    arrive(1, '0001.parks.yaml', changeSet('Park', '2027-02-01T00:00:00Z'));
    arrive(2, '0002.beaches.yaml', changeSet('Beach', '2027-03-01T00:00:00Z'));
    arrive(3, '0003.indexes.sql', 'CREATE INDEX park_name ON park_v1 (name);');
    return made;
  }

  it('lists each migration above the levels deployed, newest first, with what it touches', async () => {
    const { driver } = arrived();
    const [status, body] = await undeployed(ui(driver), 'ada', '?deployed=default@1&deployed=filby@40');
    expect(status).toBe(200);
    expect(body).toEqual({
      ok: true,
      value: {
        items: [
          { namespace: 'default', level: 3, name: '0003.indexes.sql', link: 'https://repository.example.com/0003.indexes.sql', touched: { known: false } },
          { namespace: 'default', level: 2, name: '0002.beaches.yaml', link: 'https://repository.example.com/0002.beaches.yaml', touched: { known: true, operations: [{ operation: 'ADD_CHANGE_SET', description: 'Beach changes', effective: '2027-03-01T00:00:00.000Z', entities: [{ name: 'Beach', version: 1 }] }] } },
        ],
      },
    });
  });

  it('lists every migration when nothing is deployed, and none when all are', async () => {
    const { driver } = arrived();
    const made = ui(driver);
    expect((await undeployed(made, 'ada'))[1].value.items.map(({ level }: { level: number }) => level)).toEqual([3, 2, 1]);
    expect((await undeployed(made, 'ada', '?deployed=default@3'))[1].value.items).toEqual([]);
  });

  it('refuses a deployed level that is not a namespace and a whole number', async () => {
    const { driver } = arrived();
    const made = ui(driver);
    for (const query of ['?deployed=default', '?deployed=default@1.5', '?deployed=default@-1', '?deployed=default@1&deployed=']) expect(await undeployed(made, 'ada', query)).toEqual([400, { error: "Each 'deployed' names a namespace and the highest level applied in it, as namespace@level" }]);
  });

  it('answers with the refusal of the driver', async () => {
    const { driver } = arrived();
    expect(await undeployed(ui(driver), undefined, '?deployed=default@1')).toMatchObject([200, { ok: true }]);
    expect(await undeployed(ui(driver), 'ada', '?deployed=default@1')).toMatchObject([200, { ok: true }]);
    const [, body] = await (async () => {
      const response = await send(ui(driver), '/servers/parks-production/undeployed');
      return [response.status, await response.json()];
    })();
    expect(body).toEqual({ ok: false, refusal: { reason: 'NOT_SIGNED_IN', message: 'Sign in to In-Memory Stub to read the changes on parks-production' } });
  });
});
