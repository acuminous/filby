import path from 'node:path';
import { interfaceVersion } from '@filby/driver-interface';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { isDataRoute } from '../lib/create-ui.js';
import { createUi } from '../lib/index.js';
import { createServers } from '../lib/servers.js';
import { ADA, AUTHORIZE_LINK, CODE, DEVICE_LINK, type Method, PASSWORD, REJECTION, type StubDriver, stubDriver } from './stubDriver.js';
import { instance } from './upstream.js';

type Ui = ReturnType<typeof createUi>;
type Setup = { options: unknown; servers: unknown[] };

const DIST = path.resolve('test/fixtures/dist');
const ORIGIN = 'http://ui.test';
const OWN_PAGE = { 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json' };
const COOKIE = 'filby-ui-session-example-repository';

const source = { driver: '@example/repository', repository: 'example/reference-data' };
const staging = { name: 'Staging', filby: instance(), branch: 'main' };
const production = { name: 'Production (EU)', filby: instance(), branch: 'production' };
const parks = (...environments: { name: string; filby: ReturnType<typeof instance>; branch?: string }[]) => ({ name: 'Parks', source, environments });
const local = { name: 'Demo', environments: [{ name: 'Local', filby: instance() }] };

function ui(method: Method = 'PASSWORD', basePath = '') {
  const driver = stubDriver(interfaceVersion, method);
  return { driver, ui: createUi({ dist: DIST, basePath, spaces: [parks(staging, production), local], drivers: { '@example/repository': driver } }) };
}

function send(to: Ui, route: string, init: RequestInit = {}) {
  return to.fetch(new Request(`${ORIGIN}${route}`, init));
}

function post(to: Ui, route: string, body: unknown = {}, headers: Record<string, string> = {}) {
  return send(to, route, { method: 'POST', headers: { ...OWN_PAGE, ...headers }, body: JSON.stringify(body) });
}

function cookieOf(response: Response) {
  return (response.headers.get('Set-Cookie') ?? '').split('; ')[0] ?? '';
}

async function signedIn(to: Ui, base = '') {
  const response = await post(to, `${base}/drivers/example-repository/sign-in`, { userName: ADA.id, password: PASSWORD });
  return cookieOf(response);
}

describe('drivers', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('the configuration', () => {
    it('calls the factory of each driver once, with its options and the environments of the spaces that name it, each with the settings of its space and its own branch', () => {
      const setups: Record<string, Setup[]> = { first: [], second: [] };
      const factory = (name: string) => (setup: Setup) => {
        setups[name]?.push(setup);
        return stubDriver(interfaceVersion);
      };
      const other = { name: 'Offers', source: { driver: 'other-driver', project: 7 }, environments: [{ name: 'Preview', filby: instance() }] };
      createUi({ dist: DIST, spaces: [parks(staging, production), other, local], drivers: { '@example/repository': { factory: factory('first'), options: { token: 'hunter2' } }, 'other-driver': factory('second') } });
      expect(setups.first).toEqual([
        {
          options: { token: 'hunter2' },
          servers: [
            { id: 'parks-staging', name: 'Parks (Staging)', source: { repository: 'example/reference-data', branch: 'main' } },
            { id: 'parks-production-eu', name: 'Parks (Production (EU))', source: { repository: 'example/reference-data', branch: 'production' }, upstream: 'parks-staging' },
          ],
          sessionStore: expect.objectContaining({ get: expect.any(Function), exclusively: expect.any(Function) }),
        },
      ]);
      expect(setups.second).toEqual([{ options: {}, servers: [{ id: 'offers-preview', name: 'Offers (Preview)', source: { project: 7 } }], sessionStore: expect.objectContaining({ get: expect.any(Function), exclusively: expect.any(Function) }) }]);
    });

    describe('workbook', () => {
      const ZONE = "Invalid config: /workbook/timezone must be the IANA name of a time zone, such as Europe/London or UTC";
      const FOLDER = 'Invalid config: /spaces/0/drafts/migrations must be a path from the root of the repository, such as db/migrations, with no leading /, no \\ and no . or .. part';
      const drafted = (migrations = 'db/migrations') => ({ ...parks(staging, production), drafts: { migrations } });
      const unused = async () => {
        throw new Error('The stub driver creates no drafts');
      };
      const drafting = () => ({ ...stubDriver(interfaceVersion), createDraft: unused, listUndeployed: unused });
      const made = (options: object, spaces: object[] = [drafted(), local]) => createUi({ dist: DIST, spaces, drivers: { '@example/repository': drafting() }, ...options } as never);
      const told = async (options: object, spaces?: object[]) => (await send(made(options, spaces), '/config.json')).json();

      it('tells the browser the workbook settings, with their defaults, and that the first environment of a space that has drafts takes them, and not where they go', async () => {
        const body = await (await send(made({ workbook: { timezone: 'Europe/London' } }), '/config.json')).text();
        const { workbook, servers } = JSON.parse(body);
        expect(body).not.toContain('migrations');
        expect(workbook).toEqual({ timezone: 'Europe/London', lockTimezone: false, rowLimit: 100000, keepAlive: 120000 });
        expect(servers.map(({ id, drafts }: { id: string; drafts?: boolean }) => [id, drafts])).toEqual([
          ['parks-staging', true],
          ['parks-production-eu', undefined],
          ['demo-local', undefined],
        ]);
      });

      it('tells the browser each workbook setting that the configuration gives', async () => {
        const { workbook } = await told({ workbook: { timezone: 'UTC', lockTimezone: true, rowLimit: 250000 } });
        expect(workbook).toEqual({ timezone: 'UTC', lockTimezone: true, rowLimit: 250000, keepAlive: 120000 });
      });

      it('tells the browser the types that the configuration gives the Workbook to edit as text, and nothing of them when it gives none', async () => {
        expect((await told({ workbook: { timezone: 'UTC', textTypes: ['citext', 'MONEY', 'public.postcode', 'geometry(Point,4326)'] } })).workbook.textTypes).toEqual(['citext', 'MONEY', 'public.postcode', 'geometry(Point,4326)']);
        expect((await told({ workbook: { timezone: 'UTC', textTypes: [] } })).workbook).toEqual({ timezone: 'UTC', lockTimezone: false, rowLimit: 100000, keepAlive: 120000 });
      });

      it.each(['TIME WITH TIME ZONE', 'time(3) with time zone', 'timetz', 'BYTEA', 'interval', 'INTERVAL YEAR TO MONTH', 'Point', 'CIRCLE', 'pg_catalog.bytea', 'citext[]', 'citext ARRAY', '', ' '])('rejects %j as a type for the Workbook to edit as text, whether or not a space has drafts', (type) => {
        const refusal = 'Invalid config: /workbook/textTypes/1 must name a type that the Workbook can edit as text, which no list is, nor TIME WITH TIME ZONE, BYTEA, INTERVAL, POINT or CIRCLE';
        expect(() => made({ workbook: { timezone: 'UTC', textTypes: ['citext', type] } })).toThrow(refusal);
        expect(() => made({ workbook: { textTypes: ['citext', type] } }, [local])).toThrow(refusal);
      });

      it('tells the browser to say that the user is active once in each tenth of the idle timeout, and no more than once a second', async () => {
        const keepAlive = async (idleTimeout: string) => (await told({ workbook: { timezone: 'UTC' }, sessions: { idleTimeout } })).workbook.keepAlive;
        expect(await keepAlive('1h')).toBe(360000);
        expect(await keepAlive('45s')).toBe(4500);
        expect(await keepAlive('5s')).toBe(1000);
      });

      it('says nothing of the Workbook to the browser when no space has drafts, whatever the workbook settings', async () => {
        const plain = await told({}, [parks(staging, production), local]);
        expect(plain.workbook).toBeUndefined();
        expect(await told({ workbook: { timezone: 'Europe/London', rowLimit: 5 } }, [parks(staging, production), local])).toEqual(plain);
        expect(await told({ workbook: {} }, [parks(staging, production), local])).toEqual(plain);
        const unsourced = createUi({ dist: DIST, spaces: [local], workbook: { timezone: 'Europe/London', rowLimit: 5 } });
        expect(await (await send(unsourced, '/config.json')).json()).toEqual({ hooks: { refreshInterval: 60000 }, servers: [{ id: 'demo-local', name: 'Demo (Local)', space: 'Demo', environment: 'Local' }] });
      });

      it('does not give the drafts of a space to its driver', () => {
        const setups: Setup[] = [];
        const factory = (setup: Setup) => {
          setups.push(setup);
          return drafting();
        };
        createUi({ dist: DIST, spaces: [drafted()], drivers: { '@example/repository': factory }, workbook: { timezone: 'Europe/London' } });
        expect(JSON.stringify(setups)).not.toContain('migrations');
      });

      it('stops when a space has drafts and there is no drafting time zone', () => {
        expect(() => made({})).toThrow("The space 'Parks' has drafts, and workbook.timezone is not set");
        expect(() => made({ workbook: { rowLimit: 5 } })).toThrow("The space 'Parks' has drafts, and workbook.timezone is not set");
      });

      it.each(['Mars/Phobos', 'London', 'GMT', 'BST', '+01:00', 'Europe', 'Etc/GMT-9', 'Etc/UTC', 'etc/utc', ''])('rejects the drafting time zone %j', (timezone) => {
        expect(() => made({ workbook: { timezone } })).toThrow(ZONE);
        expect(() => made({ workbook: { timezone } }, [local])).toThrow(ZONE);
      });

      it.each(['Europe/London', 'America/Argentina/Buenos_Aires', 'Asia/Tokyo', 'UTC', 'utc', 'europe/london'])('accepts the drafting time zone %j', (timezone) => {
        expect(() => made({ workbook: { timezone } })).not.toThrow();
      });

      it('stops when a space has drafts and no source', () => {
        const unsourced = { ...local, drafts: { migrations: 'migrations' } };
        expect(() => createUi({ dist: DIST, spaces: [unsourced], workbook: { timezone: 'Europe/London' } })).toThrow("The space 'Demo' has drafts, and it has no source");
      });

      it('stops when a space has drafts and its driver cannot create them', () => {
        const { createDraft, listUndeployed, ...reading } = drafting();
        const refusal = "The space 'Parks' has drafts, and the driver '@example/repository' cannot create them";
        const started = (driver: object, spaces: object[] = [drafted(), local]) => () => createUi({ dist: DIST, spaces, drivers: { '@example/repository': driver }, workbook: { timezone: 'Europe/London' } } as never);
        expect(started(reading)).toThrow(refusal);
        expect(started({ ...reading, createDraft })).toThrow(refusal);
        expect(started({ ...reading, listUndeployed })).toThrow(refusal);
        expect(started(() => reading)).toThrow(refusal);
        expect(started({ ...reading, createDraft, listUndeployed })).not.toThrow();
        expect(started(reading, [parks(staging, production), local])).not.toThrow();
      });

      it('names the time zone before the driver when a space has drafts and neither', () => {
        expect(() => createUi({ dist: DIST, spaces: [drafted()], drivers: { '@example/repository': stubDriver(interfaceVersion) } } as never)).toThrow("The space 'Parks' has drafts, and workbook.timezone is not set");
      });

      it.each(['/migrations', '../migrations', 'db/../migrations', 'db/..', './migrations', 'db/./migrations', 'db//migrations', '', '/', 'db\\migrations', 'C:/migrations', 'c:migrations'])('rejects the migrations folder %j', (migrations) => {
        expect(() => made({ workbook: { timezone: 'UTC' } }, [drafted(migrations)])).toThrow(FOLDER);
      });

      it.each([
        ['migrations', 'migrations'],
        ['db/migrations', 'db/migrations'],
        ['db/migrations/', 'db/migrations'],
        ['.config/reference data/..migrations', '.config/reference data/..migrations'],
      ])('accepts the migrations folder %j, and keeps it for the first environment of the space alone', (migrations, kept) => {
        expect(() => made({ workbook: { timezone: 'UTC' } }, [drafted(migrations)])).not.toThrow();
        expect(createServers([drafted(migrations)]).map(({ drafts }: { drafts?: object }) => drafts)).toEqual([{ migrations: kept }, undefined]);
      });

      it('rejects drafts and workbook settings of the wrong shape', () => {
        const spaced = (drafts: unknown) => () => made({ workbook: { timezone: 'UTC' } }, [{ ...parks(staging, production), drafts }]);
        expect(spaced({})).toThrow("Invalid config: /spaces/0/drafts must have required property 'migrations'");
        expect(spaced({ migrations: 7 })).toThrow('Invalid config: /spaces/0/drafts/migrations must be string');
        expect(spaced({ migrations: 'migrations', uploads: 'uploads' })).toThrow("Invalid config: /spaces/0/drafts must NOT have additional property 'uploads'");
        expect(spaced('migrations')).toThrow('Invalid config: /spaces/0/drafts must be object');
        expect(() => made({ workbook: { timezone: 'UTC', lockTimezone: 'yes' } })).toThrow('Invalid config: /workbook/lockTimezone must be boolean');
        expect(() => made({ workbook: { timezone: 'UTC', proposeNow: false } })).toThrow("Invalid config: /workbook must NOT have additional property 'proposeNow'");
        expect(() => made({ workbook: { timezone: 'UTC', rowLimit: 0 } })).toThrow('Invalid config: /workbook/rowLimit must be >= 1');
        expect(() => made({ workbook: { timezone: 'UTC', rowLimit: 1.5 } })).toThrow('Invalid config: /workbook/rowLimit must be integer');
        expect(() => made({ workbook: { timezone: 'UTC', rowLimit: '100000' } })).toThrow('Invalid config: /workbook/rowLimit must be integer');
        expect(() => made({ workbook: { timezone: 'UTC', textTypes: 'citext' } })).toThrow('Invalid config: /workbook/textTypes must be array');
        expect(() => made({ workbook: { timezone: 'UTC', textTypes: [7] } })).toThrow('Invalid config: /workbook/textTypes/0 must be string');
        expect(() => made({ workbook: { timezone: 'UTC', limit: 5 } })).toThrow("Invalid config: /workbook must NOT have additional property 'limit'");
        expect(() => made({ workbook: { timezone: 'UTC' }, drafting: { rowLimit: 5 } })).toThrow("Invalid config: / must NOT have additional property 'drafting'");
      });
    });

    it('uses a driver that is passed ready made', async () => {
      const { driver, ui: made } = ui();
      expect(await (await send(made, '/drivers/example-repository/capabilities')).json()).toEqual({ name: 'Example Repository', signIn: 'PASSWORD' });
      expect(driver.calls).toEqual([]);
    });

    it('tells the browser the driver and the upstream of each environment of a space that has a source, and nothing else about them', async () => {
      const made = createUi({ dist: DIST, spaces: [parks(staging, production), local], drivers: { '@example/repository': { factory: () => stubDriver(interfaceVersion), options: { token: 'hunter2' } } } });
      const body = await (await send(made, '/config.json')).text();
      expect(JSON.parse(body)).toEqual({
        hooks: { refreshInterval: 60000 },
        servers: [
          { id: 'parks-staging', name: 'Parks (Staging)', space: 'Parks', environment: 'Staging', driver: 'example-repository' },
          { id: 'parks-production-eu', name: 'Parks (Production (EU))', space: 'Parks', environment: 'Production (EU)', driver: 'example-repository', upstream: 'parks-staging' },
          { id: 'demo-local', name: 'Demo (Local)', space: 'Demo', environment: 'Local' },
        ],
        releases: { refreshInterval: 60000, retryInterval: 10000, retryTimeout: 60000, pageSize: 10 },
      });
      for (const kept of ['token', 'hunter2', 'reference-data', 'branch', 'main', '@example']) expect(body, kept).not.toContain(kept);
    });

    it('names an environment from its space and its own name, and gives each environment after the first the one before it in its space as its upstream', async () => {
      const seen: unknown[] = [];
      const factory = ({ servers }: { servers: unknown[] }) => {
        seen.push(...servers);
        return stubDriver(interfaceVersion);
      };
      const named = (name: string, ...environments: string[]) => ({ name, source: { driver: '@example/repository' }, environments: environments.map((environment) => ({ name: environment, filby: instance() })) });
      const made = createUi({ dist: DIST, spaces: [named('Park DB', 'development', 'staging', 'production'), named('Prices', 'staging')], drivers: { '@example/repository': factory } });
      expect((await (await send(made, '/config.json')).json()).servers).toEqual([
        { id: 'park-db-development', name: 'Park DB (development)', space: 'Park DB', environment: 'development', driver: 'example-repository' },
        { id: 'park-db-staging', name: 'Park DB (staging)', space: 'Park DB', environment: 'staging', driver: 'example-repository', upstream: 'park-db-development' },
        { id: 'park-db-production', name: 'Park DB (production)', space: 'Park DB', environment: 'production', driver: 'example-repository', upstream: 'park-db-staging' },
        { id: 'prices-staging', name: 'Prices (staging)', space: 'Prices', environment: 'staging', driver: 'example-repository' },
      ]);
      expect(seen).toEqual([
        { id: 'park-db-development', name: 'Park DB (development)', source: {} },
        { id: 'park-db-staging', name: 'Park DB (staging)', source: {}, upstream: 'park-db-development' },
        { id: 'park-db-production', name: 'Park DB (production)', source: {}, upstream: 'park-db-staging' },
        { id: 'prices-staging', name: 'Prices (staging)', source: {} },
      ]);
    });

    it('gives the environments of a space with no source no upstream and no driver', async () => {
      const made = createUi({ dist: DIST, spaces: [{ name: 'Demo', environments: [{ name: 'Local', filby: instance() }, { name: 'Preview', filby: instance() }] }] });
      expect((await (await send(made, '/config.json')).json()).servers).toEqual([
        { id: 'demo-local', name: 'Demo (Local)', space: 'Demo', environment: 'Local' },
        { id: 'demo-preview', name: 'Demo (Preview)', space: 'Demo', environment: 'Preview' },
      ]);
    });

    it('rejects a space or an environment it cannot use', () => {
      const environment = (name: string, rest: object = {}) => ({ name, filby: instance(), ...rest });
      const invalid = (space: object, supplied: object = { '@example/repository': stubDriver(interfaceVersion) }) => () => createUi({ dist: DIST, spaces: [{ name: 'Park DB', source: { driver: '@example/repository' }, ...space }], drivers: supplied } as never);
      expect(invalid({ name: '', environments: [environment('staging')] })).toThrow('Invalid config: /spaces/0/name must match pattern "[A-Za-z0-9]"');
      expect(invalid({ name: undefined, environments: [environment('staging')] })).toThrow("Invalid config: /spaces/0 must have required property 'name'");
      expect(invalid({})).toThrow("Invalid config: /spaces/0 must have required property 'environments'");
      expect(invalid({ environments: [] })).toThrow('Invalid config: /spaces/0/environments must NOT have fewer than 1 items');
      expect(invalid({ environments: [environment('')] })).toThrow('Invalid config: /spaces/0/environments/0/name must match pattern "[A-Za-z0-9]"');
      expect(invalid({ environments: [environment('staging'), environment('Staging')] })).toThrow("Environments 'Park DB (staging)' and 'Park DB (Staging)' have the same id 'park-db-staging'");
      expect(invalid({ environments: [environment('staging'), environment('production', { upstream: 'staging' })] })).toThrow("Invalid config: /spaces/0/environments/1 must NOT have additional property 'upstream'");
      expect(invalid({ environments: [environment('staging', { source: { driver: '@example/repository' } })] })).toThrow("Invalid config: /spaces/0/environments/0 must NOT have additional property 'source'");
      expect(invalid({ environments: [environment('staging', { environment: 'staging' })] })).toThrow("Invalid config: /spaces/0/environments/0 must NOT have additional property 'environment'");
      expect(invalid({ environments: [environment('staging', { branch: 7 })] })).toThrow('Invalid config: /spaces/0/environments/0/branch must be string');
      expect(invalid({ environments: [environment('staging', { branch: ' ' })] })).toThrow('Invalid config: /spaces/0/environments/0/branch must match pattern "\\S"');
      expect(invalid({ source: undefined, environments: [environment('staging'), environment('production', { branch: 'production' })] }, {})).toThrow("Environment 'Park DB (production)' has a branch, and the space 'Park DB' has no source");
      expect(invalid({ environments: [environment('staging'), environment('production', { branch: 'production' })] })).not.toThrow();
    });

    it('rejects a source it cannot use', () => {
      const driver = stubDriver(interfaceVersion);
      const drivers = { '@example/repository': driver };
      const invalid = (spaces: unknown[], supplied: unknown = drivers) => () => createUi({ spaces, drivers: supplied } as never);
      const other = { name: 'Offers', source: { driver: 'other-driver' }, environments: [{ name: 'Preview', filby: instance() }] };
      expect(invalid([{ ...parks(staging), source: 'main' }])).toThrow('Invalid config: /spaces/0/source must be object');
      expect(invalid([{ ...parks(staging), source: { repository: 'example/reference-data' } }])).toThrow("Invalid config: /spaces/0/source must have required property 'driver'");
      expect(invalid([{ ...parks(staging), source: { driver: '' } }])).toThrow('Invalid config: /spaces/0/source/driver must match pattern "[A-Za-z0-9]"');
      expect(invalid([parks(staging), other])).toThrow("Space 'Offers' names the driver 'other-driver', which was not supplied in the drivers option");
      expect(() => createUi({ spaces: [parks(staging)] })).toThrow("Space 'Parks' names the driver '@example/repository', which was not supplied in the drivers option");
      expect(invalid([parks(staging)], { ...drivers, 'other-driver': driver })).toThrow("The drivers option holds 'other-driver', which no space names in its source");
      expect(invalid([local], drivers)).toThrow("The drivers option holds '@example/repository', which no space names in its source");
      expect(invalid([parks(staging)], [driver])).toThrow('Invalid config: /drivers must be object');
      expect(invalid([parks(staging)], { '@example/repository': { token: 'hunter2' } })).toThrow("The driver '@example/repository' was given options and no factory");
      expect(invalid([parks(staging)], { '@example/repository': () => ({ token: 'hunter2' }) })).toThrow("The factory of the driver '@example/repository' did not return a driver");
      expect(invalid([parks(staging), { ...other, source: { driver: 'example repository' } }], { ...drivers, 'example repository': driver })).toThrow("Drivers '@example/repository' and 'example repository' have the same id 'example-repository'");
      expect(invalid([{ ...parks(staging), source: { driver: '@/' } }], { '@/': driver })).toThrow('Invalid config: /spaces/0/source/driver must match pattern "[A-Za-z0-9]"');
    });

    it('rejects a driver built against a version of the interface that is not compatible with its own', () => {
      const made = (version: string) => () => createUi({ spaces: [parks(staging)], drivers: { '@example/repository': () => stubDriver(version) } });
      expect(made('99.0.0')).toThrow(`The driver '@example/repository' was built against version 99.0.0 of @filby/driver-interface, which is not compatible with version ${interfaceVersion} that Filby UI uses`);
      expect(made('nonsense')).toThrow("The driver '@example/repository' was built against version nonsense of @filby/driver-interface");
      expect(made(interfaceVersion)).not.toThrow();
    });
  });

  describe('signing in with a password', () => {
    it('says that nobody is signed in, as an ordinary answer', async () => {
      const response = await send(ui().ui, '/drivers/example-repository/user');
      expect(response.status).toBe(200);
      expect(response.headers.get('Cache-Control')).toBe('no-store');
      expect(response.headers.get('Set-Cookie')).toBeNull();
      expect(await response.json()).toEqual({ ok: false, refusal: { reason: 'NOT_SIGNED_IN', message: 'Nobody is signed in' } });
    });

    it("keeps the driver's session in a cookie that scripts cannot read, and out of the answer", async () => {
      const { driver, ui: made } = ui();
      const response = await post(made, '/drivers/example-repository/sign-in', { userName: ADA.id, password: PASSWORD });
      expect(response.status).toBe(200);
      const body = await response.text();
      expect(JSON.parse(body)).toEqual({ ok: true, value: { status: 'SIGNED_IN', user: ADA } });
      expect(body).not.toContain('session');
      expect(body).not.toContain(PASSWORD);
      expect(response.headers.get('Set-Cookie')).toBe(`${COOKIE}=session%201%3B%3D; Path=/; HttpOnly; SameSite=Lax`);
      expect(driver.calls).toEqual([{ operation: 'signIn', request: { method: 'PASSWORD', userName: ADA.id, password: PASSWORD } }]);
    });

    it('acts as the signed-in user on later requests', async () => {
      const { driver, ui: made } = ui();
      const cookie = await signedIn(made);
      expect(await (await send(made, '/drivers/example-repository/user', { headers: { Cookie: `theme=dark; ${cookie}; other=1` } })).json()).toEqual({ ok: true, value: ADA });
      expect(await (await send(made, '/servers/parks-staging/access', { headers: { Cookie: cookie } })).json()).toEqual(['READ_CHANGES', 'READ_DRAFTS']);
      expect(driver.calls.slice(1)).toEqual([
        { operation: 'whoAmI', request: { session: 'session 1;=' } },
        { operation: 'access', request: { session: 'session 1;=', server: 'parks-staging' } },
      ]);
    });

    it('answers a rejected password with the reason, the message and the link, and sets no cookie', async () => {
      const response = await post(ui().ui, '/drivers/example-repository/sign-in', { userName: ADA.id, password: 'wrong horse' });
      expect(response.status).toBe(200);
      expect(response.headers.get('Set-Cookie')).toBeNull();
      const body = await response.text();
      expect(JSON.parse(body)).toEqual({ ok: false, refusal: REJECTION });
      expect(body).not.toContain('wrong horse');
    });

    it('needs a user name and a password', async () => {
      const { driver, ui: made } = ui();
      for (const body of [{}, { userName: ADA.id }, { password: PASSWORD }, { userName: 7, password: PASSWORD }]) {
        const response = await post(made, '/drivers/example-repository/sign-in', body);
        expect(response.status).toBe(400);
        expect(await response.json()).toEqual({ error: 'A sign-in with a password needs a userName and a password' });
      }
      expect(driver.calls).toEqual([]);
    });

    it('limits the cookie to the base path, and to https when the request came by https', async () => {
      const { ui: mounted } = ui('PASSWORD', '/filby/');
      const credentials = JSON.stringify({ userName: ADA.id, password: PASSWORD });
      const plain = await send(mounted, '/filby/drivers/example-repository/sign-in', { method: 'POST', headers: OWN_PAGE, body: credentials });
      expect(plain.headers.get('Set-Cookie')).toBe(`${COOKIE}=session%201%3B%3D; Path=/filby; HttpOnly; SameSite=Lax`);
      const secure = await mounted.fetch(new Request('https://ui.test/filby/drivers/example-repository/sign-in', { method: 'POST', headers: OWN_PAGE, body: credentials }));
      expect(secure.headers.get('Set-Cookie')).toBe(`${COOKIE}=session%202%3B%3D; Path=/filby; HttpOnly; SameSite=Lax; Secure`);
      const proxied = await send(mounted, '/filby/drivers/example-repository/sign-in', { method: 'POST', headers: { ...OWN_PAGE, 'X-Forwarded-Proto': 'https' }, body: credentials });
      expect(proxied.headers.get('Set-Cookie')).toBe(`${COOKIE}=session%203%3B%3D; Path=/filby; HttpOnly; SameSite=Lax; Secure`);
    });

    it('signs out by ending the session and removing the cookie', async () => {
      const { driver, ui: made } = ui();
      const cookie = await signedIn(made);
      const response = await post(made, '/drivers/example-repository/sign-out', undefined, { Cookie: cookie });
      expect(response.status).toBe(204);
      expect(response.headers.get('Set-Cookie')).toBe(`${COOKIE}=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax`);
      expect(driver.calls.at(-1)).toEqual({ operation: 'signOut', request: { session: 'session 1;=' } });
      expect(await (await send(made, '/drivers/example-repository/user', { headers: { Cookie: cookie } })).json()).toMatchObject({ ok: false, refusal: { reason: 'NOT_SIGNED_IN' } });
    });

    it('signs out without asking the driver when there is no session', async () => {
      const { driver, ui: made } = ui();
      const response = await send(made, '/drivers/example-repository/sign-out', { method: 'POST', headers: OWN_PAGE });
      expect(response.status).toBe(204);
      expect(driver.calls).toEqual([]);
    });

    it('removes the cookie of a session that the driver no longer knows', async () => {
      const { driver, ui: made } = ui();
      const cookie = await signedIn(made);
      driver.forget();
      const response = await send(made, '/drivers/example-repository/user', { headers: { Cookie: cookie } });
      expect(await response.json()).toEqual({ ok: false, refusal: { reason: 'NOT_SIGNED_IN', message: 'Nobody is signed in' } });
      expect(response.headers.get('Set-Cookie')).toBe(`${COOKIE}=; Max-Age=0; Path=/; HttpOnly; SameSite=Lax`);
    });

    it('signs out the session that the request carries once a new sign-in succeeds, and refuses that session afterwards', async () => {
      const { driver, ui: made } = ui();
      const first = await signedIn(made);
      const response = await post(made, '/drivers/example-repository/sign-in', { userName: ADA.id, password: PASSWORD }, { Cookie: first });
      expect(cookieOf(response)).toBe(`${COOKIE}=session%202%3B%3D`);
      expect(driver.calls.slice(1).map(({ operation, request }) => [operation, (request as { session?: string }).session])).toEqual([['signIn', undefined], ['signOut', 'session 1;=']]);
      expect(await (await send(made, '/drivers/example-repository/user', { headers: { Cookie: first } })).json()).toMatchObject({ ok: false, refusal: { reason: 'NOT_SIGNED_IN' } });
      expect(await (await send(made, '/drivers/example-repository/user', { headers: { Cookie: cookieOf(response) } })).json()).toEqual({ ok: true, value: ADA });
    });

    it('keeps the session that the request carries when the new sign-in is refused', async () => {
      const { driver, ui: made } = ui();
      const first = await signedIn(made);
      const response = await post(made, '/drivers/example-repository/sign-in', { userName: ADA.id, password: 'wrong horse' }, { Cookie: first });
      expect(await response.json()).toEqual({ ok: false, refusal: REJECTION });
      expect(driver.calls.map(({ operation }) => operation)).toEqual(['signIn', 'signIn']);
      expect(await (await send(made, '/drivers/example-repository/user', { headers: { Cookie: first } })).json()).toEqual({ ok: true, value: ADA });
    });

    it('signs in all the same when the driver fails to sign out the session that the request carries, logs the cause, and refuses that session afterwards', async () => {
      const driver = stubDriver(interfaceVersion);
      const cause = new Error('The repository is not answering');
      driver.signOut = async () => {
        throw cause;
      };
      const made = createUi({ dist: DIST, spaces: [parks(staging)], drivers: { '@example/repository': driver } });
      const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
      const first = await signedIn(made);
      const response = await post(made, '/drivers/example-repository/sign-in', { userName: ADA.id, password: PASSWORD }, { Cookie: first });
      expect(await response.json()).toEqual({ ok: true, value: { status: 'SIGNED_IN', user: ADA } });
      expect(cookieOf(response)).toBe(`${COOKIE}=session%202%3B%3D`);
      expect(logged).toHaveBeenCalledWith("The driver '@example/repository' could not sign out a session that ended", cause);
      await send(made, '/drivers/example-repository/user', { headers: { Cookie: first } });
      expect(driver.calls.at(-1)).toEqual({ operation: 'whoAmI', request: {} });
    });

    it('leaves the session alone when the driver gives the session that the request carries again', async () => {
      const driver = stubDriver(interfaceVersion);
      const signedOut: unknown[] = [];
      driver.signIn = async () => ({ ok: true, value: { status: 'SIGNED_IN', session: 'the only session', user: ADA } });
      driver.signOut = async (request) => void signedOut.push(request);
      driver.whoAmI = async ({ session }) => (session === 'the only session' ? { ok: true, value: ADA } : { ok: false, refusal: { reason: 'NOT_SIGNED_IN', message: 'Nobody is signed in' } });
      const made = createUi({ dist: DIST, spaces: [parks(staging)], drivers: { '@example/repository': driver } });
      const first = await signedIn(made);
      const response = await post(made, '/drivers/example-repository/sign-in', { userName: ADA.id, password: PASSWORD }, { Cookie: first });
      expect(cookieOf(response)).toBe(first);
      expect(signedOut).toEqual([]);
      expect(await (await send(made, '/drivers/example-repository/user', { headers: { Cookie: first } })).json()).toEqual({ ok: true, value: ADA });
    });

    it('keeps one cookie for each driver', async () => {
      const first = stubDriver(interfaceVersion);
      const second = stubDriver(interfaceVersion, 'PASSWORD', 'Other Repository');
      const other = { name: 'Offers', source: { driver: 'other-driver' }, environments: [{ name: 'Preview', filby: instance() }] };
      const made = createUi({ dist: DIST, spaces: [parks(staging), other], drivers: { '@example/repository': first, 'other-driver': second } });
      const cookie = await signedIn(made);
      const response = await post(made, '/drivers/other-driver/sign-in', { userName: ADA.id, password: PASSWORD });
      expect(cookieOf(response)).toBe('filby-ui-session-other-driver=session%201%3B%3D');
      expect(await (await send(made, '/drivers/other-driver/user', { headers: { Cookie: cookie } })).json()).toMatchObject({ ok: false });
      expect(second.calls.at(-1)).toEqual({ operation: 'whoAmI', request: {} });
      expect(await (await send(made, '/servers/offers-preview/access', { headers: { Cookie: `${cookie}; ${cookieOf(response)}` } })).json()).toEqual(['READ_CHANGES', 'READ_DRAFTS']);
    });
  });

  describe('signing in on another device', () => {
    it('answers with the code and the link, and sets the cookie once the driver says the user is signed in', async () => {
      const { driver, ui: made } = ui('DEVICE');
      const started = await post(made, '/drivers/example-repository/sign-in');
      const awaiting = { status: 'AWAITING_CODE', attempt: 'attempt-1', code: CODE, link: DEVICE_LINK, expiresAt: '2026-07-01T01:15:00.000Z', retryAfterSeconds: 5 };
      expect(await started.json()).toEqual({ ok: true, value: awaiting });
      expect(started.headers.get('Set-Cookie')).toBeNull();

      const waiting = await post(made, '/drivers/example-repository/sign-in/continue', { attempt: 'attempt-1' });
      expect(await waiting.json()).toEqual({ ok: true, value: awaiting });
      expect(waiting.headers.get('Set-Cookie')).toBeNull();

      driver.approve();
      const finished = await post(made, '/drivers/example-repository/sign-in/continue', { attempt: 'attempt-1' });
      expect(await finished.json()).toEqual({ ok: true, value: { status: 'SIGNED_IN', user: ADA } });
      expect(cookieOf(finished)).toBe(`${COOKIE}=session%202%3B%3D`);
      expect(driver.calls.map(({ request }) => request)).toEqual([{ method: 'DEVICE' }, { attempt: 'attempt-1' }, { attempt: 'attempt-1' }]);
    });

    it('signs out the session that the request carries once the driver says the user is signed in, and not before', async () => {
      const { driver, ui: made } = ui('DEVICE');
      const { attempt } = (await (await post(made, '/drivers/example-repository/sign-in')).json()).value;
      driver.approve();
      const first = cookieOf(await post(made, '/drivers/example-repository/sign-in/continue', { attempt }));
      const started = (await (await post(made, '/drivers/example-repository/sign-in', {}, { Cookie: first })).json()).value;
      await post(made, '/drivers/example-repository/sign-in/continue', { attempt: 'attempt-9' }, { Cookie: first });
      expect(driver.calls.some(({ operation }) => operation === 'signOut')).toBe(false);
      const second = cookieOf(await post(made, '/drivers/example-repository/sign-in/continue', { attempt: started.attempt }, { Cookie: first }));
      expect(second).not.toBe(first);
      expect(driver.calls.at(-1)).toEqual({ operation: 'signOut', request: { session: decodeURIComponent(first.split('=')[1] as string) } });
      expect(await (await send(made, '/drivers/example-repository/user', { headers: { Cookie: first } })).json()).toMatchObject({ ok: false });
      expect(await (await send(made, '/drivers/example-repository/user', { headers: { Cookie: second } })).json()).toEqual({ ok: true, value: ADA });
    });

    it('answers a sign-in that cannot be continued with the refusal', async () => {
      const response = await post(ui('DEVICE').ui, '/drivers/example-repository/sign-in/continue', { attempt: 'attempt-9' });
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ ok: false, refusal: { reason: 'NOT_FOUND', message: 'There is no such sign-in' } });
    });

    it('needs the attempt to continue', async () => {
      const { driver, ui: made } = ui('DEVICE');
      for (const body of [{}, { attempt: '' }, { attempt: 7 }]) expect((await post(made, '/drivers/example-repository/sign-in/continue', body)).status).toBe(400);
      expect((await post(made, '/drivers/example-repository/sign-in/continue', { attempt: 'attempt-1', returned: { code: 7 } })).status).toBe(400);
      expect(driver.calls).toEqual([]);
    });
  });

  describe('signing in by redirect', () => {
    it('gives the driver an address of its own to return to, and passes on the link to follow', async () => {
      const { driver, ui: made } = ui('REDIRECT', '/filby');
      const returnTo = `${ORIGIN}/filby/?fby_sign_in=example-repository`;
      const response = await post(made, '/filby/drivers/example-repository/sign-in', { returnTo }, { Origin: ORIGIN });
      expect(await response.json()).toEqual({ ok: true, value: { status: 'AWAITING_RETURN', attempt: 'attempt-1', link: `${AUTHORIZE_LINK}?return=${encodeURIComponent(returnTo)}` } });
      expect(driver.calls).toEqual([{ operation: 'signIn', request: { method: 'REDIRECT', returnTo } }]);
    });

    it('refuses to return to an address that is not its own', async () => {
      const { driver, ui: made } = ui('REDIRECT', '/filby');
      for (const returnTo of [undefined, 'nonsense', '/filby/', 'https://elsewhere.example.com/filby/', `${ORIGIN}/`, `${ORIGIN}/filbyx/`, 'https://ui.test/filby/']) {
        const response = await post(made, '/filby/drivers/example-repository/sign-in', { returnTo }, { Origin: ORIGIN });
        expect(response.status, String(returnTo)).toBe(400);
        expect(await response.json()).toEqual({ error: 'A sign-in by redirect needs a returnTo that is an address of this Filby UI' });
      }
      expect(driver.calls).toEqual([]);
    });

    it('finishes the sign-in with the parameters of the address the user returned to', async () => {
      const { driver, ui: made } = ui('REDIRECT');
      await post(made, '/drivers/example-repository/sign-in', { returnTo: `${ORIGIN}/` });
      const declined = await post(made, '/drivers/example-repository/sign-in/continue', { attempt: 'attempt-1', returned: { error: 'access_denied' } });
      expect(await declined.json()).toEqual({ ok: false, refusal: { reason: 'CREDENTIALS_REJECTED', message: 'The sign-in was declined' } });
      const finished = await post(made, '/drivers/example-repository/sign-in/continue', { attempt: 'attempt-1', returned: { code: 'granted', state: 'abc' } });
      expect(await finished.json()).toEqual({ ok: true, value: { status: 'SIGNED_IN', user: ADA } });
      expect(cookieOf(finished)).toBe(`${COOKIE}=session%202%3B%3D`);
      expect(driver.calls.at(-1)).toEqual({ operation: 'continueSignIn', request: { attempt: 'attempt-1', returned: { code: 'granted', state: 'abc' } } });
    });
  });

  describe('requests that change something', () => {
    const credentials = JSON.stringify({ userName: ADA.id, password: PASSWORD });
    const routes = ['/drivers/example-repository/sign-in', '/drivers/example-repository/sign-in/continue', '/drivers/example-repository/sign-out'];

    async function refusedWith(driver: StubDriver, made: Ui, headers: Record<string, string>, status: number, error: string, body = credentials) {
      for (const route of routes) {
        const response = await send(made, route, { method: 'POST', headers, body });
        expect(response.status, route).toBe(status);
        expect(await response.json()).toEqual({ error });
        expect(response.headers.get('Set-Cookie')).toBeNull();
      }
      expect(driver.calls).toEqual([]);
    }

    it('are accepted from a page of the same origin, by what the browser says of the request', async () => {
      const { ui: made } = ui();
      expect(cookieOf(await send(made, routes[0] as string, { method: 'POST', headers: { 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json; charset=utf-8' }, body: credentials }))).not.toBe('');
      expect(cookieOf(await send(made, routes[0] as string, { method: 'POST', headers: { Origin: ORIGIN, 'Content-Type': 'application/json' }, body: credentials }))).not.toBe('');
    });

    it('are refused from another site', async () => {
      const error = 'This request is accepted only from a page of this Filby UI';
      for (const site of ['cross-site', 'same-site', 'none']) {
        const { driver, ui: made } = ui();
        await refusedWith(driver, made, { 'Sec-Fetch-Site': site, Origin: ORIGIN, 'Content-Type': 'application/json' }, 403, error);
      }
      for (const origin of ['https://elsewhere.example.com', 'http://ui.test:8080', 'null', 'nonsense']) {
        const { driver, ui: made } = ui();
        await refusedWith(driver, made, { Origin: origin, 'Content-Type': 'application/json' }, 403, error);
      }
    });

    it('are refused when the request says nothing of where it came from', async () => {
      const { driver, ui: made } = ui();
      await refusedWith(driver, made, { 'Content-Type': 'application/json' }, 403, 'This request is accepted only from a page of this Filby UI');
    });

    it('are refused unless the body is JSON', async () => {
      const error = 'The body of this request must be JSON, with the content type application/json';
      for (const type of ['text/plain', 'application/x-www-form-urlencoded', 'multipart/form-data']) {
        const { driver, ui: made } = ui();
        await refusedWith(driver, made, { 'Sec-Fetch-Site': 'same-origin', 'Content-Type': type }, 415, error);
      }
      const { driver, ui: made } = ui();
      await refusedWith(driver, made, { ...OWN_PAGE }, 400, 'The body of this request must be a JSON object', '{"userName":');
      await refusedWith(driver, made, { ...OWN_PAGE }, 400, 'The body of this request must be a JSON object', '["ada"]');
      await refusedWith(driver, made, { ...OWN_PAGE }, 400, 'The body of this request must be a JSON object', JSON.stringify({ userName: 'a'.repeat(20000), password: PASSWORD }));
    });

    it('are refused when the body is longer than 16384 bytes, however few characters that is', async () => {
      const { driver, ui: made } = ui();
      const filled = (bytes: number) => JSON.stringify({ userName: 'a'.repeat(bytes - JSON.stringify({ userName: '', password: PASSWORD }).length), password: PASSWORD });
      await refusedWith(driver, made, { ...OWN_PAGE }, 400, 'The body of this request must be a JSON object', filled(16385));
      await refusedWith(driver, made, { ...OWN_PAGE }, 400, 'The body of this request must be a JSON object', JSON.stringify({ userName: '€'.repeat(6000), password: PASSWORD }));
      const response = await send(made, routes[0] as string, { method: 'POST', headers: OWN_PAGE, body: filled(16384) });
      expect([response.status, await response.json()]).toEqual([200, { ok: false, refusal: REJECTION }]);
    });

    it('stop reading a body once it is longer than 16384 bytes', async () => {
      const { driver, ui: made } = ui();
      const chunk = new TextEncoder().encode('a'.repeat(4096));
      let [sent, cancelled] = [0, false];
      const body = new ReadableStream({
        pull(controller) {
          sent++;
          controller.enqueue(chunk);
        },
        cancel() {
          cancelled = true;
        },
      });
      const response = await send(made, routes[0] as string, { method: 'POST', headers: OWN_PAGE, body, duplex: 'half' } as RequestInit);
      expect([response.status, await response.json()]).toEqual([400, { error: 'The body of this request must be a JSON object' }]);
      expect(cancelled).toBe(true);
      expect(sent).toBeLessThan(10);
      expect(driver.calls).toEqual([]);
    });

    it('are the only requests that may be posted, and may only be posted', async () => {
      const { driver, ui: made } = ui();
      for (const route of routes) {
        const response = await send(made, route);
        expect(response.status, route).toBe(405);
        expect(response.headers.get('Allow')).toBe('POST');
      }
      for (const route of ['/drivers/example-repository/capabilities', '/drivers/example-repository/user', '/servers/parks-staging/access', '/config.json', '/servers/parks-staging/api/echo', '/']) {
        const response = await post(made, route);
        expect(response.status, route).toBe(405);
        expect(response.headers.get('Allow')).toBe('GET, HEAD');
        expect(await response.json()).toEqual({ error: 'Method POST is not allowed' });
      }
      expect(driver.calls).toEqual([]);
    });
  });

  describe('faults and unknown names', () => {
    it('answers 502 without the cause when a driver throws, and logs the cause', async () => {
      const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
      const fault = new Error('connect ECONNREFUSED 10.0.0.7:443 with token hunter2');
      const failing = (operation: string) => ({ ...stubDriver(interfaceVersion), [operation]: () => Promise.reject(fault) });
      const made = (operation: string) => createUi({ dist: DIST, spaces: [parks(staging)], drivers: { '@example/repository': failing(operation) } });
      const responses = [
        await send(made('capabilities'), '/drivers/example-repository/capabilities'),
        await send(made('whoAmI'), '/drivers/example-repository/user'),
        await send(made('access'), '/servers/parks-staging/access'),
        await post(made('signIn'), '/drivers/example-repository/sign-in', { userName: ADA.id, password: PASSWORD }),
        await post(made('continueSignIn'), '/drivers/example-repository/sign-in/continue', { attempt: 'attempt-1' }),
      ];
      for (const response of responses) {
        expect(response.status).toBe(502);
        expect(await response.text()).toBe(JSON.stringify({ error: "The driver '@example/repository' failed" }));
      }
      expect(logged.mock.calls).toEqual(responses.map(() => ["The driver '@example/repository' failed", fault]));
      expect(JSON.stringify(logged.mock.calls)).not.toContain(PASSWORD);
    });

    it('answers 404 for a driver or a server it does not have, and for a server with no source', async () => {
      const { ui: made } = ui();
      const expectations: [string, string][] = [
        ['/drivers/other-driver/capabilities', "Driver 'other-driver' does not exist"],
        ['/drivers/@example%2Frepository/user', "Driver '@example%2Frepository' does not exist"],
        ['/servers/preview/access', "Server 'preview' does not exist"],
        ['/servers/demo-local/access', "Server 'demo-local' has no source"],
      ];
      for (const [route, error] of expectations) {
        const response = await send(made, route);
        expect(response.status, route).toBe(404);
        expect(await response.json()).toEqual({ error });
      }
      const posted = await post(made, '/drivers/other-driver/sign-in', { userName: ADA.id, password: PASSWORD });
      expect(posted.status).toBe(404);
    });

    it('answers HEAD without a body', async () => {
      const response = await send(ui().ui, '/drivers/example-repository/capabilities', { method: 'HEAD' });
      expect(response.status).toBe(200);
      expect(await response.text()).toBe('');
    });
  });

  describe('with no source on any server', () => {
    it('serves the page at the addresses of the driver routes, and refuses to be posted to, as it did before', async () => {
      const made = createUi({ dist: DIST, spaces: [local] });
      for (const route of ['/drivers/example-repository/capabilities', '/drivers/enums/user', '/servers/demo-local/access']) {
        const response = await send(made, route);
        expect(response.status, route).toBe(200);
        expect(await response.text(), route).toContain('<div id="app">');
      }
      const posted = await post(made, '/drivers/example-repository/sign-in', { userName: ADA.id, password: PASSWORD });
      expect(posted.status).toBe(405);
      expect(posted.headers.get('Allow')).toBe('GET, HEAD');
      expect(await (await send(made, '/config.json')).json()).toEqual({ hooks: { refreshInterval: 60000 }, servers: [{ id: 'demo-local', name: 'Demo (Local)', space: 'Demo', environment: 'Local' }] });
    });
  });

  describe('the development server', () => {
    it('passes the routes of a driver to the handler, and leaves the pages to Vite', () => {
      for (const route of ['/drivers/example-repository/capabilities', '/drivers/example-repository/user', '/drivers/example-repository/sign-in', '/drivers/example-repository/sign-in/continue', '/drivers/example-repository/sign-out', '/servers/parks-staging/access']) expect(isDataRoute(route), route).toBe(true);
      for (const route of ['/drivers', '/drivers/projections', '/drivers/example-repository', '/drivers/example-repository/sign-in/again', '/servers/parks-staging/access/all', '/staging/access']) expect(isDataRoute(route), route).toBe(false);
    });
  });
});
