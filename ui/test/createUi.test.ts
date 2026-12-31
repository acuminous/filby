import { interfaceVersion } from '@filby/driver-interface';
import http from 'node:http';
import path from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { stubDriver } from './stubDriver';
import { createUi } from '../lib/index.js';
import { rewritePrefix } from '../lib/servers.js';
import { type Call, type Seen, type Server, application, close, instance, listen } from './upstream.js';

type Ui = ReturnType<typeof createUi>;

const DIST = path.resolve('test/fixtures/dist');

describe('createUi', () => {
  describe('the server list', () => {
    const servers = [
      { name: 'Production', url: 'http://production.internal:3000', headers: { Authorization: 'Bearer secret' } },
      { name: 'Staging (EU)', filby: instance() },
      { name: 'localhost:3000', url: 'http://localhost:3000' },
    ];

    it('lists the id and name of each server in the configured order, with the API address of a server given as a url, and nothing else', async () => {
      const response = await get(createUi({ spaces: spaced(servers), dist: DIST }), '/config.json');
      expect(response.status).toBe(200);
      expect(response.headers.get('Content-Type')).toBe('application/json');
      expect(response.headers.get('Cache-Control')).toBe('no-cache');
      expect(await response.json()).toEqual({
        hooks: { refreshInterval: 60000 },
        servers: [
          { id: 'example-production', name: 'Example (Production)', space: 'Example', environment: 'Production', apiUrl: 'http://production.internal:3000/api' },
          { id: 'example-staging-eu', name: 'Example (Staging (EU))', space: 'Example', environment: 'Staging (EU)' },
          { id: 'example-localhost-3000', name: 'Example (localhost:3000)', space: 'Example', environment: 'localhost:3000', apiUrl: 'http://localhost:3000/api' },
        ],
      });
    });

    it('builds the API address from the url and the api path, without a closing slash, and leaves the admin address out', async () => {
      const mounted = [
        { name: 'Production', url: 'https://filby.example.com/', apiPath: '/reference/', adminPath: '/manage' },
        { name: 'Staging', url: 'https://example.com/staging//', apiPath: 'reference//' },
        { name: 'Local', url: 'http://localhost:3000', apiPath: '/' },
        { name: 'Bare', url: 'http://localhost:3001', apiPath: '' },
      ];
      const response = await get(createUi({ spaces: spaced(mounted), dist: DIST }), '/config.json');
      expect(await response.json()).toEqual({
        hooks: { refreshInterval: 60000 },
        servers: [
          { id: 'example-production', name: 'Example (Production)', space: 'Example', environment: 'Production', apiUrl: 'https://filby.example.com/reference' },
          { id: 'example-staging', name: 'Example (Staging)', space: 'Example', environment: 'Staging', apiUrl: 'https://example.com/staging/reference' },
          { id: 'example-local', name: 'Example (Local)', space: 'Example', environment: 'Local', apiUrl: 'http://localhost:3000' },
          { id: 'example-bare', name: 'Example (Bare)', space: 'Example', environment: 'Bare', apiUrl: 'http://localhost:3001' },
        ],
      });
    });

    it("never tells the browser a server's headers, or a user name and password in its url", async () => {
      const guarded = [{ name: 'Production', url: 'https://reader:hunter2@filby.example.com', headers: { Authorization: 'Bearer secret', 'X-Api-Key': 'abc123' } }];
      const response = await get(createUi({ spaces: spaced(guarded), dist: DIST }), '/config.json');
      const body = await response.text();
      expect(JSON.parse(body)).toEqual({ hooks: { refreshInterval: 60000 }, servers: [{ id: 'example-production', name: 'Example (Production)', space: 'Example', environment: 'Production', apiUrl: 'https://filby.example.com/api' }] });
      for (const kept of ['headers', 'Authorization', 'Bearer', 'secret', 'X-Api-Key', 'abc123', 'reader', 'hunter2']) expect(body, kept).not.toContain(kept);
    });

    it('makes an id from the names of the space and the environment in lower case, with a hyphen for each run of other characters and none at either end', async () => {
      const names = ['Production', 'Staging (EU)', '(EU) Staging', '  Blue -- Green!  ', 'localhost:3000', 'Año 2026'];
      const response = await get(createUi({ spaces: spaced(names.map((name) => ({ name, filby: instance() }))), dist: DIST }), '/config.json');
      const { servers: listed } = await response.json();
      expect(listed.map(({ id }: { id: string }) => id)).toEqual(['example-production', 'example-staging-eu', 'example-eu-staging', 'example-blue-green', 'example-localhost-3000', 'example-a-o-2026']);
      const spaces = [{ name: '  Park -- DB!  ', environments: [{ name: 'Staging', filby: instance() }] }];
      expect((await (await get(createUi({ spaces, dist: DIST }), '/config.json')).json()).servers).toEqual([{ id: 'park-db-staging', name: '  Park -- DB!   (Staging)', space: '  Park -- DB!  ', environment: 'Staging' }]);
    });

    it('accepts an empty list', async () => {
      const response = await get(createUi({ spaces: [], dist: DIST }), '/config.json');
      expect(await response.json()).toEqual({ hooks: { refreshInterval: 60000 }, servers: [] });
    });

    it('tells the browser a time format of precise, says nothing of the default, and rejects any other', async () => {
      const told = async (timeFormat?: string) => (await get(createUi({ spaces: [], dist: DIST, ...(timeFormat && { timeFormat }) } as never), '/config.json')).json();
      expect(await told('precise')).toEqual({ hooks: { refreshInterval: 60000 }, servers: [], timeFormat: 'precise' });
      expect(await told('relative')).toEqual({ hooks: { refreshInterval: 60000 }, servers: [] });
      expect(await told()).toEqual({ hooks: { refreshInterval: 60000 }, servers: [] });
      expect(() => createUi({ spaces: [], dist: DIST, timeFormat: 'iso' } as never)).toThrow("Invalid config: /timeFormat must be one of 'relative', 'precise'");
    });

    it('rejects two environments whose names give the same id', () => {
      const duplicates = [
        { name: 'Blue Green', url: 'http://localhost:3000' },
        { name: 'blue-green', url: 'http://localhost:3001' },
      ];
      expect(() => createUi({ spaces: spaced(duplicates) })).toThrow("Environments 'Example (Blue Green)' and 'Example (blue-green)' have the same id 'example-blue-green'");
      expect(invalid([{ name: 'Staging (EU)', filby: instance() }, { name: 'staging-eu', filby: instance() }])).toThrow("Environments 'Example (Staging (EU))' and 'Example (staging-eu)' have the same id 'example-staging-eu'");
      const twice = [
        { name: 'Park DB', environments: [{ name: 'Staging', filby: instance() }] },
        { name: 'park-db', environments: [{ name: 'staging', filby: instance() }] },
      ];
      expect(() => createUi({ spaces: twice })).toThrow("Environments 'Park DB (Staging)' and 'park-db (staging)' have the same id 'park-db-staging'");
    });

    it('rejects two spaces with the same name', () => {
      const halves = [
        { name: 'Park DB', environments: [{ name: 'Staging', filby: instance() }] },
        { name: 'Park DB', environments: [{ name: 'Production', filby: instance() }] },
      ];
      expect(() => createUi({ spaces: halves })).toThrow("Two spaces have the name 'Park DB'");
    });

    it('refuses the list of servers that spaces replaced, and says what to change', () => {
      const servers = [
        { name: 'Park DB', environment: 'Staging', url: 'http://localhost:3000', source: { driver: '@example/repository', branch: 'main' } },
        { name: 'Park DB', environment: 'Production', url: 'http://localhost:3001', source: { driver: '@example/repository', branch: 'production' }, upstream: 'Staging' },
      ];
      const message = [
        "Invalid config: 'servers' is no longer read. Use 'spaces' instead.",
        "A space has the 'name' that its servers shared, their 'source' without the branch, and 'environments'.",
        "List the servers there in the order that releases pass through them, each with its old 'environment' as its 'name' and with its 'branch'.",
        "Remove 'upstream', which that order replaces.",
      ].join(' ');
      const refused = (options: unknown) => {
        try {
          createUi(options as never);
        } catch (err) {
          return (err as Error).message;
        }
        return undefined;
      };
      expect(refused({ dist: DIST, servers, drivers: { '@example/repository': stubDriver(interfaceVersion) } })).toBe(message);
      expect(refused({ servers: [] })).toBe(message);
      expect(refused({ spaces: [], servers: [] })).toBe(message);
    });

    it('rejects a space or an environment it cannot use', () => {
      expect(() => createUi({} as never)).toThrow("Invalid config: / must have required property 'spaces'");
      expect(() => createUi({ spaces: 'Example' } as never)).toThrow('Invalid config: /spaces must be array');
      expect(() => createUi({ spaces: [null] } as never)).toThrow('Invalid config: /spaces/0 must be object');
      expect(() => createUi({ spaces: [{ name: 'Example', environments: 'Production' }] } as never)).toThrow('Invalid config: /spaces/0/environments must be array');
      expect(invalid([null])).toThrow('Invalid config: /spaces/0/environments/0 must be object');
      expect(invalid([{ url: 'http://localhost:3000' }])).toThrow("Invalid config: /spaces/0/environments/0 must have required property 'name'");
      expect(invalid([{ name: 'Production', url: 'http://localhost:3000' }, { name: '', url: 'http://localhost:3001' }])).toThrow('Invalid config: /spaces/0/environments/1/name must match pattern "[A-Za-z0-9]"');
      expect(invalid([{ name: '!!!', url: 'http://localhost:3000' }])).toThrow('Invalid config: /spaces/0/environments/0/name must match pattern "[A-Za-z0-9]"');
      expect(invalid([{ name: ' - ', filby: instance() }])).toThrow('Invalid config: /spaces/0/environments/0/name must match pattern "[A-Za-z0-9]"');
      expect(invalid([{ name: 'Production' }])).toThrow("Environment 'Example (Production)' needs a url or a filby instance");
      expect(invalid([{ name: 'Production', url: 'http://localhost:3000', filby: instance() }])).toThrow("Environment 'Example (Production)' has both a url and a filby instance");
      expect(invalid([{ name: 'Production', url: 'localhost:3000' }])).toThrow('Invalid config: /spaces/0/environments/0/url must be an http:// or https:// address');
      expect(invalid([{ name: 'Production', url: 'nonsense' }])).toThrow('Invalid config: /spaces/0/environments/0/url must be an http:// or https:// address');
      expect(invalid([{ name: 'Production', url: 3000 }])).toThrow('Invalid config: /spaces/0/environments/0/url must be string');
    });

    it('rejects a path or a header that is not text, on a server given as a url', () => {
      const production = { name: 'Production', url: 'http://localhost:3000' };
      expect(invalid([{ ...production, apiPath: '/reference', adminPath: '/manage', headers: { Authorization: 'Bearer secret' } }])).not.toThrow();
      expect(invalid([{ ...production, apiPath: 7 }])).toThrow('Invalid config: /spaces/0/environments/0/apiPath must be string');
      expect(invalid([{ ...production, adminPath: false }])).toThrow('Invalid config: /spaces/0/environments/0/adminPath must be string');
      expect(invalid([{ ...production, headers: 'Bearer secret' }])).toThrow('Invalid config: /spaces/0/environments/0/headers must be object');
      expect(invalid([{ ...production, headers: { 'X-Attempt': 1 } }])).toThrow('Invalid config: /spaces/0/environments/0/headers/X-Attempt must be string');
    });

    it('rejects a base path or a build directory that is not text', () => {
      expect(() => createUi({ spaces: [], dist: DIST, basePath: '/filby' })).not.toThrow();
      expect(() => createUi({ spaces: [], basePath: 7 } as never)).toThrow('Invalid config: /basePath must be string');
      expect(() => createUi({ spaces: [], dist: 7 } as never)).toThrow('Invalid config: /dist must be string');
    });

    it('rejects a base path that is not empty and does not start with /', () => {
      for (const basePath of ['', '/', '/filby', '/filby/']) expect(() => createUi({ spaces: [], dist: DIST, basePath }), basePath).not.toThrow();
      for (const basePath of ['filby', 'filby/', ' /filby', 'http://ui.test/filby']) expect(() => createUi({ spaces: [], dist: DIST, basePath }), basePath).toThrow('Invalid config: /basePath must match pattern "^(/|$)"');
    });

    it('rejects an option or a property of a server that it does not know', () => {
      expect(() => createUi({ spaces: [], dist: DIST, $schema: './node_modules/@filby/ui/schema.json' } as never)).not.toThrow();
      expect(() => createUi({ spaces: [], port: 4000 } as never)).toThrow("Invalid config: / must NOT have additional property 'port'");
      expect(invalid([{ name: 'Production', url: 'http://localhost:3000', colour: 'red' }])).toThrow("Invalid config: /spaces/0/environments/0 must NOT have additional property 'colour'");
    });

    it('reports every fault at once, one to a line', () => {
      expect(invalid([{ name: 'Production', url: 'nonsense', apiPath: 7 }])).toThrow('Invalid config: /spaces/0/environments/0/url must be an http:// or https:// address\nInvalid config: /spaces/0/environments/0/apiPath must be string');
    });
  });

  describe('a tour', () => {
    const steps = [
      { path: '/projections', target: 'table.index', title: 'Projections', text: 'Each row is one projection.' },
      { path: '/entities', title: 'Entities', text: 'Entities hold the records.' },
    ];

    it("tells the browser a server's tour, and nothing about a tour for a server without one", async () => {
      const servers = [
        { name: 'Example', url: 'http://localhost:3000', tour: { steps } },
        { name: 'Local', filby: instance(), tour: { steps: steps.slice(1) } },
        { name: 'Production', url: 'http://production.internal:3000' },
      ];
      const response = await get(createUi({ spaces: spaced(servers), dist: DIST }), '/config.json');
      expect(await response.json()).toEqual({
        hooks: { refreshInterval: 60000 },
        servers: [
          { id: 'example-example', name: 'Example (Example)', space: 'Example', environment: 'Example', apiUrl: 'http://localhost:3000/api', tour: { steps } },
          { id: 'example-local', name: 'Example (Local)', space: 'Example', environment: 'Local', tour: { steps: steps.slice(1) } },
          { id: 'example-production', name: 'Example (Production)', space: 'Example', environment: 'Production', apiUrl: 'http://production.internal:3000/api' },
        ],
      });
    });

    it('tells the browser which server a step for another environment opens, and which user a step needs', async () => {
      const toured = [...steps, { path: '/releases', signIn: 'rose', title: 'Sign in', text: 'Sign in as rose.' }, { path: '/releases', environment: 'Production', title: 'Production', text: 'Changes to Production.' }];
      const spaces = [
        {
          name: 'Parks',
          source: { driver: '@example/repository' },
          environments: [
            { name: 'Staging', url: 'http://localhost:3000', tour: { steps: toured } },
            { name: 'Production', url: 'http://localhost:3001' },
          ],
        },
        { name: 'Prices', environments: [{ name: 'Production', url: 'http://localhost:3002' }] },
      ];
      const response = await createUi({ dist: DIST, spaces, drivers: { '@example/repository': stubDriver(interfaceVersion) } }).fetch(new Request('http://localhost/config.json'));
      const [staging] = (await response.json()).servers;
      expect(staging.tour.steps).toEqual([...steps, toured[2], { path: '/releases', server: 'parks-production', title: 'Production', text: 'Changes to Production.' }]);
    });

    it('accepts, as its types describe them, a step for another environment and a step that signs in', () => {
      const options: Parameters<typeof createUi>[0] = {
        dist: DIST,
        spaces: [
          {
            name: 'Parks',
            source: { driver: '@example/repository' },
            environments: [
              { name: 'Staging', url: 'http://localhost:3000', branch: 'main', tour: { steps: [{ path: '/releases', signIn: 'rose', title: 'Sign in', text: 'Sign in as rose.' }, { path: '/releases', environment: 'Production', title: 'Production', text: 'Changes to Production.' }] } },
              { name: 'Production', url: 'http://localhost:3001', branch: 'production' },
            ],
          },
        ],
        drivers: { '@example/repository': stubDriver(interfaceVersion) },
      };
      expect(() => createUi(options)).not.toThrow();
    });

    it('rejects a step for an environment the space does not have', () => {
      const spaces = [
        { name: 'Parks', environments: [{ name: 'Staging', url: 'http://localhost:3000', tour: { steps: [{ ...steps[0], environment: 'Production' }] } }] },
        { name: 'Prices', environments: [{ name: 'Production', url: 'http://localhost:3002' }] },
      ];
      expect(() => createUi({ spaces } as never)).toThrow("The tour of environment 'Parks (Staging)' has a step for 'Production', which is not an environment of the space 'Parks'");
    });

    it('rejects a step that signs in on an environment of a space with no source', () => {
      const spaces = [{ name: 'Parks', environments: [{ name: 'Staging', url: 'http://localhost:3000', tour: { steps: [{ ...steps[0], signIn: 'rose' }] } }] }];
      expect(() => createUi({ spaces } as never)).toThrow("The tour of environment 'Parks (Staging)' has a step that signs in, and the space 'Parks' has no source to sign in to");
    });

    it('rejects a property of a tour or of a step that the tour does not read', () => {
      const toured = (tour: unknown) => () => createUi({ spaces: spaced([{ name: 'Example', url: 'http://localhost:3000', tour }]) } as never);
      expect(toured({ steps: [{ ...steps[0], onNextClick: 'alert(1)' }] })).toThrow("Invalid config: /spaces/0/environments/0/tour/steps/0 must NOT have additional property 'onNextClick'");
      expect(toured({ steps, secret: 'hunter2' })).toThrow("Invalid config: /spaces/0/environments/0/tour must NOT have additional property 'secret'");
    });

    it('rejects a tour that could not be shown', () => {
      const toured = (tour: unknown) => () => createUi({ spaces: spaced([{ name: 'Example', url: 'http://localhost:3000', tour }]) } as never);
      expect(toured({})).toThrow("Invalid config: /spaces/0/environments/0/tour must have required property 'steps'");
      expect(toured({ steps: [] })).toThrow('Invalid config: /spaces/0/environments/0/tour/steps must NOT have fewer than 1 items');
      expect(toured(steps)).toThrow('Invalid config: /spaces/0/environments/0/tour must be object');
      expect(toured({ steps: [steps[0], { ...steps[1], path: 'entities' }] })).toThrow('Invalid config: /spaces/0/environments/0/tour/steps/1/path must match pattern "^/"');
      expect(toured({ steps: [{ ...steps[0], path: undefined }] })).toThrow("Invalid config: /spaces/0/environments/0/tour/steps/0 must have required property 'path'");
      expect(toured({ steps: [{ ...steps[0], target: '' }] })).toThrow('Invalid config: /spaces/0/environments/0/tour/steps/0/target must NOT have fewer than 1 characters');
      expect(toured({ steps: [{ ...steps[0], target: 7 }] })).toThrow('Invalid config: /spaces/0/environments/0/tour/steps/0/target must be string');
      expect(toured({ steps: [{ ...steps[0], title: '' }] })).toThrow('Invalid config: /spaces/0/environments/0/tour/steps/0/title must NOT have fewer than 1 characters');
      expect(toured({ steps: [{ ...steps[0], text: undefined }] })).toThrow("Invalid config: /spaces/0/environments/0/tour/steps/0 must have required property 'text'");
      expect(toured({ steps: [null] })).toThrow('Invalid config: /spaces/0/environments/0/tour/steps/0 must be object');
    });
  });

  describe('a server given as a url', () => {
    const seen: Seen[] = [];
    let upstream: Server;
    let origin: string;
    let ui: Ui;

    beforeAll(async () => {
      const mounts = { '/api': 'projections', '/admin': 'admin', '/staging/reference': 'projections', '/staging/manage': 'admin' } as const;
      const { server, port } = await listen(application(mounts, seen));
      upstream = server;
      origin = `http://localhost:${port}`;
      ui = createUi({
        dist: DIST,
        spaces: spaced([
          { name: 'Production', url: origin, headers: { Authorization: 'Bearer secret' } },
          { name: 'Staging', url: `${origin}/staging/`, apiPath: '/reference/', adminPath: '/manage' },
        ]),
      });
    });

    beforeEach(() => {
      seen.length = 0;
    });

    afterAll(async () => {
      await close(upstream);
    });

    it('passes a request under the api prefix to the url and api path, with the configured headers', async () => {
      const response = await get(ui, '/servers/example-production/api/echo?types=a&types=b&code=D%20C');
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ handler: 'projections', path: '/echo', query: '?types=a&types=b&code=D%20C' });
      expect(seen).toHaveLength(1);
      expect(seen[0]).toMatchObject({ method: 'GET', path: '/api/echo?types=a&types=b&code=D%20C', headers: { authorization: 'Bearer secret' } });
    });

    describe('credentials from the environment', () => {
      const made = (environments: unknown[], name = 'Example') => createUi({ dist: DIST, spaces: [{ name, environments }] } as never);
      const sent = async (made: Ui, id: string) => {
        seen.length = 0;
        await get(made, `/servers/${id}/api/echo`);
        return seen[0]?.headers;
      };

      afterEach(() => {
        vi.unstubAllEnvs();
        vi.restoreAllMocks();
      });

      it('sends the variable named from the id of the server as Authorization, in place of one in its headers, and keeps the other headers', async () => {
        vi.stubEnv('FILBY_UI_EXAMPLE_PRE_PROD_EU_AUTHORIZATION', 'Bearer from-the-environment');
        const headers = await sent(made([{ name: 'Pre-prod (EU)', url: origin, headers: { authorization: 'Bearer from-the-file', 'X-Team': 'parks' } }]), 'example-pre-prod-eu');
        expect(headers).toMatchObject({ authorization: 'Bearer from-the-environment', 'x-team': 'parks' });
      });

      it('names the variable from the names of the space and the environment', async () => {
        vi.stubEnv('FILBY_UI_PARK_DB_PRODUCTION_AUTHORIZATION', 'Bearer production');
        const both = made([{ name: 'production', url: origin }, { name: 'staging', url: `${origin}/staging/` }], 'Park DB');
        expect((await sent(both, 'park-db-production'))?.authorization).toBe('Bearer production');
        expect((await sent(both, 'park-db-staging'))?.authorization).toBeUndefined();
      });

      it('sends it for a server with no headers, and to that server alone', async () => {
        vi.stubEnv('FILBY_UI_EXAMPLE_PRODUCTION_AUTHORIZATION', 'Basic abc123');
        const both = made([{ name: 'Production', url: origin }, { name: 'Staging', url: `${origin}/staging/`, apiPath: '/reference/' }]);
        expect((await sent(both, 'example-production'))?.authorization).toBe('Basic abc123');
        expect((await sent(both, 'example-staging'))?.authorization).toBeUndefined();
      });

      it('sends what the headers give when the server has no variable', async () => {
        expect((await sent(made([{ name: 'Production', url: origin, headers: { Authorization: 'Bearer secret' } }]), 'example-production'))?.authorization).toBe('Bearer secret');
      });

      it('warns about a variable that matches no environment with a url, and not about one that does', () => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        vi.stubEnv('FILBY_UI_EXAMPLE_PRODUCTION_AUTHORIZATION', 'Bearer a');
        vi.stubEnv('FILBY_UI_EXAMPLE_STAGING_AUTHORIZATION', 'Bearer b');
        vi.stubEnv('FILBY_UI_EXAMPLE_LOCAL_AUTHORIZATION', 'Bearer c');
        made([{ name: 'Production', url: origin }, { name: 'Local', filby: instance() }]);
        expect(warn.mock.calls.map(([message]) => message).sort()).toEqual(['The environment variable FILBY_UI_EXAMPLE_LOCAL_AUTHORIZATION matches no environment with a url', 'The environment variable FILBY_UI_EXAMPLE_STAGING_AUTHORIZATION matches no environment with a url']);
      });
    });

    it('passes a request under the admin prefix to the url and admin path, with the configured headers', async () => {
      const response = await get(ui, '/servers/example-production/admin/echo?name=Parks');
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ handler: 'admin', path: '/echo', query: '?name=Parks' });
      expect(seen).toHaveLength(1);
      expect(seen[0]).toMatchObject({ method: 'GET', path: '/admin/echo?name=Parks', headers: { authorization: 'Bearer secret' } });
    });

    it('passes on a hook name that has / and * in it as the one encoded path segment it arrived as', async () => {
      for (const route of ['/hooks/httpbin%2Fadd-change-set%2F*', '/hooks/httpbin%2Fadd-change-set%2F*/status']) {
        const response = await get(ui, `/servers/example-production/admin${route}`);
        expect(await response.json(), route).toEqual({ error: `No route for /admin${route}` });
      }
      expect(seen.map(({ method, path }) => [method, path])).toEqual([
        ['GET', '/admin/hooks/httpbin%2Fadd-change-set%2F*'],
        ['GET', '/admin/hooks/httpbin%2Fadd-change-set%2F*/status'],
      ]);
    });

    it('honours a path in the url, the api path and the admin path', async () => {
      expect(await (await get(ui, '/servers/example-staging/api/echo')).json()).toEqual({ handler: 'projections', path: '/echo', query: '' });
      expect(await (await get(ui, '/servers/example-staging/admin/echo')).json()).toEqual({ handler: 'admin', path: '/echo', query: '' });
      expect(seen.map(({ path }) => path)).toEqual(['/staging/reference/echo', '/staging/manage/echo']);
    });

    it('keeps the headers of the browser and of other servers to itself', async () => {
      await get(ui, '/servers/example-staging/api/echo', { headers: { Cookie: 'session=1', Authorization: 'Bearer browser' } });
      expect(seen[0]?.headers).not.toHaveProperty('cookie');
      expect(seen[0]?.headers).not.toHaveProperty('authorization');
    });

    it('passes back the listed headers only', async () => {
      const echo = await get(ui, '/servers/example-production/api/echo');
      expect(echo.headers.get('Content-Type')).toBe('application/json');
      expect(echo.headers.get('Cache-Control')).toBe('no-cache');
      expect(echo.headers.get('X-Secret')).toBeNull();
      expect(echo.headers.get('Set-Cookie')).toBeNull();

      const documents = await get(ui, '/servers/example-production/api/projections/Parks/v1?fby_change_set_id=3');
      expect(documents.status).toBe(200);
      expect(documents.headers.get('ETag')).toBe('"abc"');
      expect(documents.headers.get('Last-Modified')).toBe('Mon, 01 Jan 2024 00:00:00 GMT');
      expect(documents.headers.get('Cache-Control')).toBe('max-age=31536000, immutable');
      expect(documents.headers.get('X-Total-Count')).toBe('7');
      expect(await documents.json()).toEqual([{ code: 'DC' }]);
    });

    it('passes If-None-Match on and the 304 back', async () => {
      const response = await get(ui, '/servers/example-production/api/projections/Parks/v1?fby_change_set_id=3', { headers: { 'If-None-Match': '"abc"' } });
      expect(seen[0]?.headers).toMatchObject({ 'if-none-match': '"abc"' });
      expect(response.status).toBe(304);
      expect(response.headers.get('ETag')).toBe('"abc"');
      expect(response.headers.get('Cache-Control')).toBe('max-age=31536000, immutable');
      expect(await response.text()).toBe('');
    });

    it('passes HEAD on as HEAD', async () => {
      const response = await get(ui, '/servers/example-production/api/projections/Parks/v1?fby_change_set_id=3', { method: 'HEAD' });
      expect(seen[0]).toMatchObject({ method: 'HEAD', path: '/api/projections/Parks/v1?fby_change_set_id=3' });
      expect(response.status).toBe(200);
      expect(response.headers.get('X-Total-Count')).toBe('7');
      expect(await response.text()).toBe('');
    });

    it('returns a redirect with its Location under the same prefix, without following it', async () => {
      const api = await get(ui, '/servers/example-production/api/projections/Parks/v1');
      expect(api.status).toBe(307);
      expect(api.headers.get('Location')).toBe('/servers/example-production/api/projections/Parks/v1?fby_change_set_id=3');
      expect(api.headers.get('Cache-Control')).toBe('no-cache');

      const admin = await get(ui, '/servers/example-staging/admin/projections/Parks/v1');
      expect(admin.status).toBe(307);
      expect(admin.headers.get('Location')).toBe('/servers/example-staging/admin/projections/Parks/v1?fby_change_set_id=3');
      expect(seen).toHaveLength(2);
    });

    it('returns paging links under the same prefix', async () => {
      const api = await get(ui, '/servers/example-production/api/projections/Parks/v1?fby_change_set_id=3');
      expect(api.headers.get('Link')).toBe(links('/servers/example-production/api/projections/Parks/v1'));

      const staging = await get(ui, '/servers/example-staging/api/projections/Parks/v1?fby_change_set_id=3');
      expect(staging.headers.get('Link')).toBe(links('/servers/example-staging/api/projections/Parks/v1'));
    });

    it("drops the server's address from an absolute Location", async () => {
      const response = await get(ui, '/servers/example-staging/api/moved');
      expect(response.status).toBe(307);
      expect(response.headers.get('Location')).toBe('/servers/example-staging/api/echo');
    });

    it('withholds a Location or Link that still names an address', async () => {
      const response = await get(ui, '/servers/example-production/api/elsewhere');
      expect(response.status).toBe(307);
      expect(response.headers.get('Location')).toBeNull();
      expect(response.headers.get('Link')).toBeNull();
    });

    it('passes errors back', async () => {
      const response = await get(ui, '/servers/example-production/admin/missing');
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: 'No route for /admin/missing' });
    });

    it('answers 502 without the address when the server cannot be reached', async () => {
      const { server, port } = await listen(() => new Response(null));
      await close(server);
      const unreachable = createUi({ dist: DIST, spaces: spaced([{ name: 'Production', url: `http://localhost:${port}` }]) });
      const response = await get(unreachable, '/servers/example-production/api/projections');
      expect(response.status).toBe(502);
      expect(response.headers.get('Cache-Control')).toBe('no-cache');
      expect(response.headers.get('Content-Security-Policy')).toBe("frame-ancestors 'self'");
      const body = await response.text();
      expect(JSON.parse(body)).toEqual({ error: "Server 'Example (Production)' could not be reached" });
      expect(body).not.toContain(String(port));
    });

    it('answers 502 after the request timeout when the server accepts a request and never answers', async () => {
      const { server, port } = await listen(() => new Promise<Response>(() => {}));
      const slow = createUi({ dist: DIST, requestTimeout: '1s', spaces: spaced([{ name: 'Production', url: `http://localhost:${port}` }]) });
      const response = await get(slow, '/servers/example-production/api/projections');
      expect(response.status).toBe(502);
      expect(await response.json()).toEqual({ error: "Server 'Example (Production)' could not be reached" });
      await close(server);
      await slow.close();
    });

    it('gives up after the request timeout on an answer that stops part way through', async () => {
      const stalled = () => new Response(new ReadableStream({ start: (controller) => controller.enqueue(new TextEncoder().encode('{"projections":')) }), { headers: { 'Content-Type': 'application/json' } });
      const { server, port } = await listen(stalled);
      const slow = createUi({ dist: DIST, requestTimeout: '1s', spaces: spaced([{ name: 'Production', url: `http://localhost:${port}` }]) });
      const response = await get(slow, '/servers/example-production/api/projections');
      await expect(response.text()).rejects.toThrow();
      await close(server);
      await slow.close();
    });

    it('stops waiting for the server when the browser gives up on its request', async () => {
      const { server, port } = await listen(() => new Promise<Response>(() => {}));
      const patient = createUi({ dist: DIST, requestTimeout: '1m', spaces: spaced([{ name: 'Production', url: `http://localhost:${port}` }]) });
      const browser = new AbortController();
      const answering = patient.fetch(new Request('http://ui.test/servers/example-production/api/projections', { signal: browser.signal }));
      browser.abort();
      expect((await answering).status).toBe(502);
      await close(server);
      await patient.close();
    });

    it('asks again, once, when the server answers a GET or a HEAD with a 5xx, and passes back the second answer', async () => {
      const statuses = [503, 200, 500, 502, 503, 200];
      const asked: string[] = [];
      const { server, port } = await listen((request) => {
        asked.push(request.method);
        return new Response(JSON.stringify({ attempt: asked.length }), { status: statuses[asked.length - 1] ?? 200, headers: { 'Content-Type': 'application/json' } });
      });
      const made = createUi({ dist: DIST, spaces: spaced([{ name: 'Production', url: `http://localhost:${port}` }]) });
      const recovered = await get(made, '/servers/example-production/api/projections');
      expect([recovered.status, await recovered.json()]).toEqual([200, { attempt: 2 }]);
      const failed = await get(made, '/servers/example-production/admin/status');
      expect([failed.status, await failed.json()]).toEqual([502, { attempt: 4 }]);
      const head = await get(made, '/servers/example-production/api/projections', { method: 'HEAD' });
      expect(head.status).toBe(200);
      expect(asked).toEqual(['GET', 'GET', 'GET', 'GET', 'HEAD', 'HEAD']);
      await close(server);
    });

    it('asks once when the server answers with anything below 500', async () => {
      const statuses = [200, 304, 307, 400, 404];
      let asked = 0;
      const { server, port } = await listen(() => new Response(null, { status: statuses[asked++] }));
      const made = createUi({ dist: DIST, spaces: spaced([{ name: 'Production', url: `http://localhost:${port}` }]) });
      const answered = [];
      for (const _ of statuses) answered.push((await get(made, '/servers/example-production/api/projections')).status);
      expect(answered).toEqual(statuses);
      expect(asked).toBe(statuses.length);
      await close(server);
    });

    it('asks again, once, when the connection to the server fails', async () => {
      let asked = 0;
      const dropping = http.createServer((request, response) => (++asked === 1 || asked > 2 ? request.socket.destroy() : response.setHeader('Content-Type', 'application/json').end('{"attempt":2}')));
      await new Promise<void>((resolve) => dropping.listen(0, resolve));
      const { port } = dropping.address() as { port: number };
      const made = createUi({ dist: DIST, spaces: spaced([{ name: 'Production', url: `http://localhost:${port}` }]) });
      const recovered = await get(made, '/servers/example-production/api/projections');
      expect([recovered.status, await recovered.json()]).toEqual([200, { attempt: 2 }]);
      const failed = await get(made, '/servers/example-production/api/projections');
      expect([failed.status, await failed.json()]).toEqual([502, { error: "Server 'Example (Production)' could not be reached" }]);
      expect(asked).toBe(4);
      await new Promise((resolve) => dropping.close(resolve));
    });

    it('does not ask again when the server does not answer within the request timeout, or when the browser gives up', async () => {
      let asked = 0;
      const { server, port } = await listen(() => {
        asked++;
        return new Promise<Response>(() => {});
      });
      const slow = createUi({ dist: DIST, requestTimeout: '1s', spaces: spaced([{ name: 'Production', url: `http://localhost:${port}` }]) });
      const started = Date.now();
      expect((await get(slow, '/servers/example-production/api/projections')).status).toBe(502);
      expect(Date.now() - started).toBeLessThan(1900);
      expect(asked).toBe(1);
      const browser = new AbortController();
      const answering = slow.fetch(new Request('http://ui.test/servers/example-production/api/projections', { signal: browser.signal }));
      await vi.waitFor(() => expect(asked).toBe(2));
      browser.abort();
      expect((await answering).status).toBe(502);
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(asked).toBe(2);
      (server as http.Server).closeAllConnections();
      await close(server);
      await slow.close();
    });

    describe('reporting a failure', () => {
      const REFUSED = /^Server 'Example \(Production\)' could not be reached: GET \/api\/projections\?fby_page=2 failed after \d+ ms$/;
      const ASKED_AGAIN = /^Server 'Example \(Production\)' did not answer GET \/api\/projections\?fby_page=2 after \d+ ms, and is asked again$/;
      let warned: ReturnType<typeof vi.spyOn>;
      let failed: ReturnType<typeof vi.spyOn>;

      beforeEach(() => {
        warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
        failed = vi.spyOn(console, 'error').mockImplementation(() => {});
      });

      afterEach(() => {
        vi.restoreAllMocks();
      });

      it('logs the error of each attempt when the connection to the server fails twice, and keeps both from the browser', async () => {
        const dropping = http.createServer((request) => request.socket.destroy());
        await new Promise<void>((resolve) => dropping.listen(0, resolve));
        const { port } = dropping.address() as { port: number };
        const made = createUi({ dist: DIST, spaces: spaced([{ name: 'Production', url: `http://localhost:${port}` }]) });
        const response = await get(made, '/servers/example-production/api/projections?fby_page=2');
        expect([response.status, await response.json()]).toEqual([502, { error: "Server 'Example (Production)' could not be reached" }]);
        expect(warned.mock.calls).toEqual([[expect.stringMatching(ASKED_AGAIN), expect.objectContaining({ cause: expect.objectContaining({ code: expect.stringMatching(/^(ECONNRESET|UND_ERR_SOCKET)$/) }) })]]);
        expect(failed.mock.calls).toEqual([[expect.stringMatching(REFUSED), expect.objectContaining({ cause: expect.objectContaining({ code: expect.stringMatching(/^(ECONNRESET|UND_ERR_SOCKET)$/) }) })]]);
        await new Promise((resolve) => dropping.close(resolve));
      });

      it('logs the error of a first attempt that the second attempt recovered from', async () => {
        let asked = 0;
        const dropping = http.createServer((request, response) => (++asked === 1 ? request.socket.destroy() : response.setHeader('Content-Type', 'application/json').end('{}')));
        await new Promise<void>((resolve) => dropping.listen(0, resolve));
        const { port } = dropping.address() as { port: number };
        const made = createUi({ dist: DIST, spaces: spaced([{ name: 'Production', url: `http://localhost:${port}` }]) });
        expect((await get(made, '/servers/example-production/api/projections?fby_page=2')).status).toBe(200);
        expect(warned.mock.calls).toEqual([[expect.stringMatching(ASKED_AGAIN), expect.objectContaining({ cause: expect.objectContaining({ code: expect.stringMatching(/^(ECONNRESET|UND_ERR_SOCKET)$/) }) })]]);
        expect(failed).not.toHaveBeenCalled();
        await new Promise((resolve) => dropping.close(resolve));
      });

      it('logs the status of a first answer of 5xx, and nothing for the second answer that it passes back', async () => {
        const { server, port } = await listen(() => new Response(null, { status: 503 }));
        const made = createUi({ dist: DIST, spaces: spaced([{ name: 'Production', url: `http://localhost:${port}` }]) });
        expect((await get(made, '/servers/example-production/api/projections?fby_page=2')).status).toBe(503);
        expect(warned.mock.calls).toEqual([[expect.stringMatching(/^Server 'Example \(Production\)' answered 503 to GET \/api\/projections\?fby_page=2 after \d+ ms, and is asked again$/)]]);
        expect(failed).not.toHaveBeenCalled();
        await close(server);
      });

      it('logs a request timeout as the reason, with the time waited', async () => {
        const { server, port } = await listen(() => new Promise<Response>(() => {}));
        const slow = createUi({ dist: DIST, requestTimeout: '1s', spaces: spaced([{ name: 'Production', url: `http://localhost:${port}` }]) });
        expect((await get(slow, '/servers/example-production/api/projections?fby_page=2')).status).toBe(502);
        expect(warned).not.toHaveBeenCalled();
        expect(failed.mock.calls).toEqual([[expect.stringMatching(REFUSED), expect.objectContaining({ name: 'TimeoutError' })]]);
        expect(Number(/after (\d+) ms/.exec(failed.mock.calls[0]?.[0] as string)?.[1])).toBeGreaterThanOrEqual(900);
        (server as http.Server).closeAllConnections();
        await close(server);
        await slow.close();
      });

      it('logs nothing when the browser gives up', async () => {
        let asked = 0;
        const { server, port } = await listen(() => {
          asked++;
          return new Promise<Response>(() => {});
        });
        const patient = createUi({ dist: DIST, spaces: spaced([{ name: 'Production', url: `http://localhost:${port}` }]) });
        const browser = new AbortController();
        const answering = patient.fetch(new Request('http://ui.test/servers/example-production/api/projections?fby_page=2', { signal: browser.signal }));
        await vi.waitFor(() => expect(asked).toBe(1));
        browser.abort();
        expect((await answering).status).toBe(502);
        expect(warned).not.toHaveBeenCalled();
        expect(failed).not.toHaveBeenCalled();
        (server as http.Server).closeAllConnections();
        await close(server);
        await patient.close();
      });
    });

    it('refuses a request timeout that is shorter than 1 second, longer than 5 minutes, or not a whole number of milliseconds', () => {
      const timed = (requestTimeout: string) => () => createUi({ dist: DIST, requestTimeout, spaces: spaced([{ name: 'Production', url: 'http://localhost:1' }]) });
      for (const requestTimeout of ['1s', '1000ms', '1.5s', '30s', '5m', '300000ms']) expect(timed(requestTimeout), requestTimeout).not.toThrow();
      for (const requestTimeout of ['999ms', '100ms', '5m 1ms', '6m', '1h', '1000.5ms', '30d']) expect(timed(requestTimeout), requestTimeout).toThrow("requestTimeout must be a whole number of milliseconds from 1 second to 5 minutes, such as '30s'");
    });

    it('refuses a request timeout that is not a positive duration', () => {
      for (const requestTimeout of ['soon', '0s', 10]) expect(() => createUi({ dist: DIST, requestTimeout, spaces: spaced([{ name: 'Production', url: 'http://localhost:1' }]) } as never)).toThrow('/requestTimeout');
    });
  });

  describe('a server given as a filby instance', () => {
    const calls: Call[] = [];
    const ui = createUi({ dist: DIST, spaces: spaced([{ name: 'Production', filby: instance(calls) }]) });

    beforeEach(() => {
      calls.length = 0;
      vi.spyOn(globalThis, 'fetch');
    });

    afterEach(() => {
      expect(fetch).not.toHaveBeenCalled();
      vi.restoreAllMocks();
    });

    it('answers the api prefix by calling fetchProjections, with no HTTP request', async () => {
      const response = await get(ui, '/servers/example-production/api/echo?types=a&types=b&code=D%20C');
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ handler: 'projections', path: '/echo', query: '?types=a&types=b&code=D%20C' });
      expect(calls).toEqual([{ handler: 'projections', method: 'GET', path: '/servers/example-production/api/echo?types=a&types=b&code=D%20C', basePath: '/servers/example-production/api' }]);
    });

    it('answers the admin prefix by calling fetchAdmin, with no HTTP request', async () => {
      const response = await get(ui, '/servers/example-production/admin/echo?name=Parks');
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ handler: 'admin', path: '/echo', query: '?name=Parks' });
      expect(calls).toEqual([{ handler: 'admin', method: 'GET', path: '/servers/example-production/admin/echo?name=Parks', basePath: '/servers/example-production/admin' }]);
    });

    it('passes on a hook name that has / and * in it as the one encoded path segment it arrived as', async () => {
      await get(ui, '/servers/example-production/admin/hooks/httpbin%2Fadd-change-set%2F*');
      await get(ui, '/servers/example-production/admin/hooks/httpbin%2Fadd-change-set%2F*/status');
      expect(calls).toEqual([
        { handler: 'admin', method: 'GET', path: '/servers/example-production/admin/hooks/httpbin%2Fadd-change-set%2F*', basePath: '/servers/example-production/admin' },
        { handler: 'admin', method: 'GET', path: '/servers/example-production/admin/hooks/httpbin%2Fadd-change-set%2F*/status', basePath: '/servers/example-production/admin' },
      ]);
    });

    it('passes back the listed headers only', async () => {
      const echo = await get(ui, '/servers/example-production/api/echo');
      expect(echo.headers.get('Content-Type')).toBe('application/json');
      expect(echo.headers.get('X-Secret')).toBeNull();
      expect(echo.headers.get('Set-Cookie')).toBeNull();

      const documents = await get(ui, '/servers/example-production/api/projections/Parks/v1?fby_change_set_id=3');
      expect(documents.headers.get('ETag')).toBe('"abc"');
      expect(documents.headers.get('Last-Modified')).toBe('Mon, 01 Jan 2024 00:00:00 GMT');
      expect(documents.headers.get('Cache-Control')).toBe('max-age=31536000, immutable');
      expect(documents.headers.get('X-Total-Count')).toBe('7');
      expect(await documents.json()).toEqual([{ code: 'DC' }]);
    });

    it('passes If-None-Match on and the 304 back', async () => {
      const response = await get(ui, '/servers/example-production/api/projections/Parks/v1?fby_change_set_id=3', { headers: { 'If-None-Match': '"abc"' } });
      expect(response.status).toBe(304);
      expect(response.headers.get('ETag')).toBe('"abc"');
      expect(await response.text()).toBe('');
    });

    it('passes HEAD on as HEAD', async () => {
      const response = await get(ui, '/servers/example-production/admin/echo', { method: 'HEAD' });
      expect(calls).toMatchObject([{ handler: 'admin', method: 'HEAD' }]);
      expect(response.status).toBe(200);
      expect(response.headers.get('Content-Type')).toBe('application/json');
      expect(await response.text()).toBe('');
    });

    it('returns a redirect and paging links under the same prefix', async () => {
      const redirect = await get(ui, '/servers/example-production/api/projections/Parks/v1');
      expect(redirect.status).toBe(307);
      expect(redirect.headers.get('Location')).toBe('/servers/example-production/api/projections/Parks/v1?fby_change_set_id=3');

      const documents = await get(ui, '/servers/example-production/api/projections/Parks/v1?fby_change_set_id=3');
      expect(documents.headers.get('Link')).toBe(links('/servers/example-production/api/projections/Parks/v1'));
    });

    it('passes errors back', async () => {
      const response = await get(ui, '/servers/example-production/admin/missing');
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: 'No route for /servers/example-production/admin/missing' });
    });
  });

  describe('framing', () => {
    it("lets only a page of the UI's own origin frame a page, the configuration or the answer of a driver route", async () => {
      const ui = createUi({ dist: DIST, basePath: '/filby', spaces: spaced([{ name: 'Production', filby: instance() }]) });
      for (const route of ['/filby/', '/filby/production/releases', '/filby/config.json', '/filby/missing.js', '/elsewhere', '/filby/servers/example-staging/api/echo']) {
        const response = await get(ui, route);
        expect(response.headers.get('Content-Security-Policy'), route).toBe("frame-ancestors 'self'");
      }
      expect((await get(ui, '/filby/config.json', { method: 'POST' })).headers.get('Content-Security-Policy')).toBe("frame-ancestors 'self'");
    });
  });

  describe('methods and unknown servers', () => {
    const calls: Call[] = [];
    const ui = createUi({ dist: DIST, spaces: spaced([{ name: 'Production', filby: instance(calls) }]) });

    it('refuses anything but GET and HEAD', async () => {
      for (const route of ['/', '/config.json', '/servers/example-production/api/echo', '/servers/example-production/admin/echo']) {
        const response = await get(ui, route, { method: 'POST' });
        expect(response.status, route).toBe(405);
        expect(response.headers.get('Allow')).toBe('GET, HEAD');
        expect(response.headers.get('Cache-Control')).toBe('no-cache');
        expect(await response.json()).toEqual({ error: 'Method POST is not allowed' });
      }
      expect(calls).toEqual([]);
    });

    it('answers 404 for a server that is not in the list', async () => {
      for (const route of ['/servers/example-staging/api/projections', '/servers/example-staging/admin/projections', '/servers/Production/api/projections']) {
        const response = await get(ui, route);
        expect(response.status, route).toBe(404);
        expect(response.headers.get('Cache-Control')).toBe('no-cache');
        expect(await response.json()).toEqual({ error: `Server '${route.split('/')[2]}' does not exist` });
      }
    });
  });

  describe('the built UI', () => {
    const ui = createUi({ dist: DIST, spaces: spaced([{ name: 'Production', filby: instance() }]) });

    it('serves the bundle, cached for a year because its file names are hashed', async () => {
      const response = await get(ui, '/assets/app.js');
      expect(response.status).toBe(200);
      expect(response.headers.get('Content-Type')).toMatch(/javascript/);
      expect(response.headers.get('Cache-Control')).toBe('public, max-age=31536000, immutable');
      expect(await response.text()).toBe('console.log(1);\n');
    });

    it('falls back to the page for any other path, revalidated on every load', async () => {
      for (const route of ['/', '/index.html', '/production/projections/Parks/v1/change-sets/3?code=DC', '/servers/example-production/projections', '/assets']) {
        const response = await get(ui, route);
        expect(response.status, route).toBe(200);
        expect(response.headers.get('Content-Type')).toMatch(/text\/html/);
        expect(response.headers.get('Cache-Control')).toBe('no-cache');
        expect(await response.text()).toContain('<div id="app">');
      }
    });

    it('answers 404 for a file under /assets/ that the build does not have, revalidated on every load', async () => {
      for (const route of ['/assets/missing.js', '/assets/app.css', '/assets/', '/assets/deeper/app.js']) {
        const response = await get(ui, route);
        expect(response.status, route).toBe(404);
        expect(response.headers.get('Content-Type')).toBe('application/json');
        expect(response.headers.get('Cache-Control')).toBe('no-cache');
        expect(response.headers.get('Content-Security-Policy')).toBe("frame-ancestors 'self'");
        expect(await response.json()).toEqual({ error: `No file at ${route}` });
      }
      const mounted = createUi({ dist: DIST, basePath: '/filby', spaces: [] });
      expect((await get(mounted, '/filby/assets/missing.js')).status).toBe(404);
      expect((await get(mounted, '/filby/assets/app.js')).status).toBe(200);
    });

    it('serves the page for the address of a hook whose name has / and * in it, as a reload asks for it', async () => {
      const response = await get(ui, '/production/hooks/httpbin%2Fadd-change-set%2F*');
      expect(response.status).toBe(200);
      expect(response.headers.get('Content-Type')).toMatch(/text\/html/);
      expect(await response.text()).toContain('<div id="app">');
    });

    it('answers HEAD without a body', async () => {
      const response = await get(ui, '/assets/app.js', { method: 'HEAD' });
      expect(response.status).toBe(200);
      expect(response.headers.get('Content-Type')).toMatch(/javascript/);
      expect(await response.text()).toBe('');
    });

    it('serves nothing from outside the build', async () => {
      for (const route of ['/..%2Fservers.json', '/..%5Cservers.json', '/%2e%2e/servers.json']) {
        const response = await get(ui, route);
        expect(response.status, route).toBe(200);
        expect(await response.text(), route).toContain('<div id="app">');
      }
      for (const route of ['/assets/..%2F..%2Fservers.json', '/assets/%00']) {
        const response = await get(ui, route);
        expect(response.status, route).toBe(404);
        expect(await response.text(), route).not.toContain('Production');
      }
    });
  });

  describe('mounted under a base path', () => {
    const seen: Seen[] = [];
    let upstream: Server;
    let origin: string;
    let ui: Ui;

    beforeAll(async () => {
      const { server, port } = await listen(application({ '/api': 'projections', '/admin': 'admin' }, seen));
      upstream = server;
      origin = `http://localhost:${port}`;
      ui = createUi({
        basePath: '/filby/',
        dist: DIST,
        spaces: spaced([
          { name: 'Production', url: origin },
          { name: 'Staging', filby: instance() },
        ]),
      });
    });

    afterAll(async () => {
      await close(upstream);
    });

    it('serves the page with a base element ahead of its assets, so that they and the routes resolve under the path', async () => {
      for (const route of ['/filby', '/filby/', '/filby/production/projections/Parks/v1']) {
        const html = await (await get(ui, route)).text();
        expect(html, route).toContain('<head><base href="/filby/"><title>');
        expect(html).toContain('src="./assets/app.js"');
      }
    });

    it('serves the page with a root base element when there is no base path', async () => {
      const root = createUi({ dist: DIST, spaces: [] });
      expect(await (await get(root, '/production/projections')).text()).toContain('<head><base href="/"><title>');
    });

    it('serves the bundle and the server list under the path', async () => {
      const bundle = await get(ui, '/filby/assets/app.js');
      expect(bundle.headers.get('Cache-Control')).toBe('public, max-age=31536000, immutable');
      expect(await bundle.text()).toBe('console.log(1);\n');

      const config = await get(ui, '/filby/config.json');
      expect(await config.json()).toEqual({
        hooks: { refreshInterval: 60000 },
        servers: [
          { id: 'example-production', name: 'Example (Production)', space: 'Example', environment: 'Production', apiUrl: `${origin}/api` },
          { id: 'example-staging', name: 'Example (Staging)', space: 'Example', environment: 'Staging' },
        ],
      });
    });

    it('serves each server under the path, with redirects and paging links that stay under it', async () => {
      for (const id of ['example-production', 'example-staging']) {
        const prefix = `/filby/servers/${id}`;
        expect(await (await get(ui, `${prefix}/api/echo`)).json()).toMatchObject({ handler: 'projections', path: '/echo' });
        expect(await (await get(ui, `${prefix}/admin/echo`)).json()).toMatchObject({ handler: 'admin', path: '/echo' });

        const redirect = await get(ui, `${prefix}/api/projections/Parks/v1`);
        expect(redirect.headers.get('Location'), id).toBe(`${prefix}/api/projections/Parks/v1?fby_change_set_id=3`);

        const documents = await get(ui, `${prefix}/api/projections/Parks/v1?fby_change_set_id=3`);
        expect(documents.headers.get('Link'), id).toBe(links(`${prefix}/api/projections/Parks/v1`));
      }
      expect(seen.map(({ path }) => path)).toEqual(['/api/echo', '/admin/echo', '/api/projections/Parks/v1', '/api/projections/Parks/v1?fby_change_set_id=3']);
    });

    it('answers 404 outside the path', async () => {
      for (const route of ['/', '/config.json', '/filbyx', '/servers/example-production/api/echo']) {
        const response = await get(ui, route);
        expect(response.status, route).toBe(404);
        expect(await response.json()).toEqual({ error: `No route for ${route}` });
      }
    });
  });
});

describe('rewritePrefix', () => {
  const origin = 'http://localhost:3000';

  it('rewrites a location', () => {
    expect(rewritePrefix('/reference/projections/Parks/v1?fby_change_set_id=3', origin, '/reference', '/servers/example-production/api')).toBe('/servers/example-production/api/projections/Parks/v1?fby_change_set_id=3');
  });

  it('rewrites every link', () => {
    const link = '</reference/projections/Parks/v1?fby_change_set_id=3&fby_page=1>; rel="prev", </reference/projections/Parks/v1?fby_change_set_id=3&fby_page=3>; rel="next"';
    expect(rewritePrefix(link, origin, '/reference', '/ui/servers/a/api')).toBe('</ui/servers/a/api/projections/Parks/v1?fby_change_set_id=3&fby_page=1>; rel="prev", </ui/servers/a/api/projections/Parks/v1?fby_change_set_id=3&fby_page=3>; rel="next"');
  });

  it("drops the server's origin", () => {
    expect(rewritePrefix('http://localhost:3000/reference/projections/Parks/v1', origin, '/reference', '/servers/a/api')).toBe('/servers/a/api/projections/Parks/v1');
    expect(rewritePrefix('<http://localhost:3000/reference?fby_page=2>; rel="next"', origin, '/reference', '/servers/a/api')).toBe('</servers/a/api?fby_page=2>; rel="next"');
  });

  it('prefixes a root path', () => {
    expect(rewritePrefix('</projections/Parks/v1?fby_page=2>; rel="next"', origin, '', '/servers/a/api')).toBe('</servers/a/api/projections/Parks/v1?fby_page=2>; rel="next"');
  });

  it('leaves other paths and other origins alone', () => {
    expect(rewritePrefix('/references/projections', origin, '/reference', '/servers/a/api')).toBe('/references/projections');
    expect(rewritePrefix('http://localhost:3001/reference/projections', origin, '/reference', '/servers/a/api')).toBe('http://localhost:3001/reference/projections');
  });

  it('treats the new prefix as text', () => {
    expect(rewritePrefix('/reference/projections', origin, '/reference', '/$1/servers/a/api')).toBe('/$1/servers/a/api/projections');
  });
});

function get(ui: Ui, route: string, init?: RequestInit) {
  return ui.fetch(new Request(`http://ui.test${route}`, init));
}

function links(route: string) {
  return `<${route}?fby_change_set_id=3&fby_page=1>; rel="prev", <${route}?fby_change_set_id=3&fby_page=3>; rel="next"`;
}

function spaced(environments: unknown[]) {
  return [{ name: 'Example', environments }] as Parameters<typeof createUi>[0]['spaces'];
}

function invalid(environments: unknown[]) {
  return () => createUi({ spaces: spaced(environments) });
}
