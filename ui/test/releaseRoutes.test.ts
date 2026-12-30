import path from 'node:path';
import { createFilbyDriver } from '@filby/in-memory-driver';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { isDataRoute } from '../lib/create-ui.js';
import { createUi } from '../lib/index.js';
import { instance } from './upstream.js';

type Ui = ReturnType<typeof createUi>;

const DIST = path.resolve('test/fixtures/dist');
const ORIGIN = 'http://ui.test';
const DRIVER = '@filby/in-memory-driver';

const staging = { name: 'Staging', filby: instance(), branch: 'main' };
const production = { name: 'Production', filby: instance() };
const local = { name: 'Demo', environments: [{ name: 'Local', filby: instance() }] };
const parks = (...environments: { name: string; filby: ReturnType<typeof instance>; branch?: string }[]) => ({ name: 'Parks', source: { driver: DRIVER }, environments });

function change(number: number, since: Record<string, string>) {
  const name = `${String(number).padStart(4, '0')}.change.yaml`;
  return { id: `change-${number}`, title: `Change ${number}`, comment: '', author: 'ada', migrations: [{ namespace: 'default', level: number, name, link: `https://repository.example.com/${name}` }], changeTypes: ['MIGRATIONS' as const], packageVersion: '0.0.0', since };
}

function ui(changes: unknown[] = [], basePath = '') {
  const options = {
    users: [
      { userName: 'ada', name: 'Ada Okafor', password: 'ada' },
      { userName: 'cy', name: 'Cy Thomas', password: 'cy' },
    ],
    access: { nobody: { 'parks-staging': ['READ_CHANGES'] }, users: { ada: { 'parks-staging': ['READ_CHANGES'], 'parks-production': ['READ_CHANGES'] } } },
    seed: { changes },
  };
  return createUi({ dist: DIST, basePath, spaces: [parks(staging, production), local], drivers: { [DRIVER]: { factory: createFilbyDriver, options } } });
}

function send(to: Ui, route: string, init: RequestInit = {}) {
  return to.fetch(new Request(`${ORIGIN}${route}`, init));
}

async function signedIn(to: Ui, userName: string) {
  const response = await send(to, '/drivers/filby-in-memory-driver/sign-in', { method: 'POST', headers: { 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json' }, body: JSON.stringify({ userName, password: userName }) });
  return { Cookie: (response.headers.get('Set-Cookie') ?? '').split('; ')[0] ?? '' };
}

describe('the routes of the Releases page', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('/servers/<id>/branches', () => {
    it('names the branch of a first server alone', async () => {
      const response = await send(ui(), '/servers/parks-staging/branches');
      expect(response.status).toBe(200);
      expect(response.headers.get('Cache-Control')).toBe('no-store');
      expect(await response.json()).toEqual({ ok: true, value: { branch: 'main' } });
    });

    it('names the branch of the upstream with the branch of a server that has one', async () => {
      expect(await (await send(ui(), '/servers/parks-production/branches')).json()).toEqual({ ok: true, value: { branch: 'parks-production', upstream: 'main' } });
    });

    it('is served under the base path', async () => {
      expect(await (await send(ui([], '/ui'), '/ui/servers/parks-staging/branches')).json()).toEqual({ ok: true, value: { branch: 'main' } });
    });
  });

  describe('/servers/<id>/changes', () => {
    it('gives one page of the changes on the branch of the server, newest first, in one request to the driver, with whether there are more and with no total', async () => {
      const changes = Array.from({ length: 45 }, (_, index) => change(index + 1, { 'parks-staging': new Date(Date.UTC(2026, 0, 1) + index * 60000).toISOString() }));
      const driver = createFilbyDriver({ options: { users: [{ userName: 'ada', name: 'Ada Okafor', password: 'ada' }], access: { nobody: { 'parks-staging': ['READ_CHANGES'] } }, seed: { changes } }, servers: [{ id: 'parks-staging', name: 'Staging', source: {} }] });
      const listed = vi.spyOn(driver, 'listChanges');
      const made = createUi({ dist: DIST, spaces: [parks(staging)], drivers: { [DRIVER]: driver } });
      const response = await send(made, '/servers/parks-staging/changes?page=2&size=10');
      expect(response.status).toBe(200);
      expect(response.headers.get('Cache-Control')).toBe('no-store');
      const answer = await response.json();
      expect(Object.keys(answer.value)).toEqual(['items', 'more']);
      expect(answer.value.more).toBe(true);
      expect(answer.value.items.map(({ id }: { id: string }) => id)).toEqual(Array.from({ length: 10 }, (_, index) => `change-${35 - index}`));
      expect(listed.mock.calls.map(([request]) => request)).toEqual([{ server: 'parks-staging', listing: 'PRESENT', page: { number: 2, size: 10 } }]);
    });

    it('gives the newest 10 changes when no page is asked for', async () => {
      const changes = Array.from({ length: 45 }, (_, index) => change(index + 1, { 'parks-staging': new Date(Date.UTC(2026, 0, 1) + index * 60000).toISOString() }));
      const answer = await (await send(ui(changes), '/servers/parks-staging/changes')).json();
      expect([answer.value.items.length, answer.value.items[0].id]).toEqual([10, 'change-45']);
    });

    it.each(['page=0', 'page=two', 'size=0', 'size=101', 'size=1.5'])('answers %s with a 400', async (query) => {
      const response = await send(ui(), `/servers/parks-staging/changes?${query}`);
      expect([response.status, await response.json()]).toEqual([400, { error: 'A page is a whole number above zero, and a page size is a whole number from 1 to 100' }]);
    });

    it('gives each change as the driver describes it', async () => {
      const made = ui([{ ...change(1, { 'parks-staging': '2026-12-01T09:00:00.000Z', 'parks-production': '2026-12-03T09:00:00.000Z' }), approver: 'cy', link: 'https://repository.example.com/changes/1', releasedBy: { 'parks-production': { proposer: 'cy', approver: 'ada' } } }]);
      const answer = await (await send(made, '/servers/parks-production/changes', { headers: await signedIn(made, 'ada') })).json();
      expect(answer).toEqual({
        ok: true,
        value: {
          items: [
          {
            id: 'change-1',
            title: 'Change 1',
            comment: '',
            migrations: [{ namespace: 'default', level: 1, name: '0001.change.yaml', link: 'https://repository.example.com/0001.change.yaml' }],
            changeTypes: ['MIGRATIONS'],
            link: 'https://repository.example.com/changes/1',
            author: { id: 'ada', name: 'Ada Okafor' },
            approver: { id: 'cy', name: 'Cy Thomas' },
            approvedAt: '2026-12-01T09:00:00.000Z',
            since: '2026-12-03T09:00:00.000Z',
            release: { proposer: { id: 'cy', name: 'Cy Thomas' }, proposedAt: '2026-12-03T09:00:00.000Z', approvals: [{ approver: { id: 'ada', name: 'Ada Okafor' }, approvedAt: '2026-12-03T09:00:00.000Z' }], merger: { id: 'ada', name: 'Ada Okafor' } },
          },
          ],
          more: false,
        },
      });
    });

    it('reads as the signed-in user, and passes on the refusal of the driver', async () => {
      const made = ui([{ ...change(1, { 'parks-staging': '2026-12-01T09:00:00.000Z', 'parks-production': '2026-12-03T09:00:00.000Z' }), releasedBy: { 'parks-production': { proposer: 'cy', approver: 'ada' } } }]);
      expect(await (await send(made, '/servers/parks-production/changes')).json()).toEqual({ ok: false, refusal: { reason: 'NOT_SIGNED_IN', message: 'Sign in to In-Memory Stub to read the changes on parks-production' } });
      expect(await (await send(made, '/servers/parks-production/changes', { headers: await signedIn(made, 'cy') })).json()).toEqual({ ok: false, refusal: { reason: 'NOT_PERMITTED', message: 'Cy Thomas is not permitted to read the changes on parks-production' } });
      expect((await (await send(made, '/servers/parks-production/changes', { headers: await signedIn(made, 'ada') })).json()).ok).toBe(true);
    });
  });

  describe('/servers/<id>/package-versions', () => {
    const versioned = (number: number, packageVersion: string | undefined, since: Record<string, string> = { 'parks-staging': `2026-12-0${number}T09:00:00.000Z` }) => ({ ...change(number, since), ...(packageVersion && { packageVersion }) });
    const reading = (driver: ReturnType<typeof createFilbyDriver>) => createUi({ dist: DIST, spaces: [parks(staging, production)], drivers: { [DRIVER]: driver } });
    const memory = (changes: unknown[]) => createFilbyDriver({ options: { users: [{ userName: 'ada', name: 'Ada Okafor', password: 'ada' }], access: { nobody: { 'parks-staging': ['READ_CHANGES'], 'parks-production': ['READ_CHANGES'] } }, seed: { changes } } as never, servers: [{ id: 'parks-staging', name: 'Staging', source: {} }, { id: 'parks-production', name: 'Production', source: {}, upstream: 'parks-staging' }] });

    it('gives the package version of each change asked for, in the order asked, with one request to the driver for each', async () => {
      const driver = memory([versioned(1, '1.4.2'), versioned(2, '1.5.0'), versioned(3, '1.5.1')]);
      const read = vi.spyOn(driver, 'getPackageVersion');
      const response = await send(reading(driver), '/servers/parks-staging/package-versions?change=change-3&change=change-1');
      expect(response.status).toBe(200);
      expect(response.headers.get('Cache-Control')).toBe('no-store');
      expect(await response.json()).toEqual({ ok: true, value: { items: [{ id: 'change-3', version: '1.5.1' }, { id: 'change-1', version: '1.4.2' }] } });
      expect(read.mock.calls.map(([request]) => request)).toEqual([{ server: 'parks-staging', change: 'change-3' }, { server: 'parks-staging', change: 'change-1' }]);
    });

    it('gives the package version of a change that is available to the server', async () => {
      const answer = await (await send(reading(memory([versioned(1, '1.4.2')])), '/servers/parks-production/package-versions?change=change-1')).json();
      expect(answer).toEqual({ ok: true, value: { items: [{ id: 'change-1', version: '1.4.2' }] } });
    });

    it('gives no version for a change that the driver refuses, and still gives the others', async () => {
      const answer = await (await send(reading(memory([versioned(1, '1.4.2')])), '/servers/parks-staging/package-versions?change=change-9&change=change-1')).json();
      expect(answer.value.items).toEqual([{ id: 'change-9', version: null }, { id: 'change-1', version: '1.4.2' }]);
    });

    it('forbids a page of another site to frame its answer, whatever the answer is', async () => {
      const made = reading(memory([versioned(1, '1.4.2')]));
      const answers = [await send(made, '/servers/parks-staging/package-versions?change=change-1'), await send(made, '/servers/parks-staging/package-versions?change='), await send(made, '/servers/elsewhere/package-versions?change=change-1'), await send(made, '/servers/parks-staging/package-versions?change=change-1', { method: 'POST' })];
      expect(answers.map(({ status }) => status)).toEqual([200, 400, 404, 405]);
      expect(answers.map(({ headers }) => headers.get('Content-Security-Policy'))).toEqual(Array(4).fill("frame-ancestors 'self'"));
    });

    it('asks the driver once for a change that is named more than once', async () => {
      const driver = memory([versioned(1, '1.4.2'), versioned(2, '1.5.0')]);
      const read = vi.spyOn(driver, 'getPackageVersion');
      const answer = await (await send(reading(driver), '/servers/parks-staging/package-versions?change=change-1&change=change-2&change=change-1&change=change-1')).json();
      expect(answer.value.items).toEqual([{ id: 'change-1', version: '1.4.2' }, { id: 'change-2', version: '1.5.0' }]);
      expect(read).toHaveBeenCalledTimes(2);
    });

    it('asks the driver for no more than 4 changes at once', async () => {
      const driver = memory([versioned(1, '1.4.2')]);
      let [running, most] = [0, 0];
      driver.getPackageVersion = async ({ change }) => {
        most = Math.max(most, ++running);
        await new Promise((resolve) => setTimeout(resolve, 5));
        running--;
        return { ok: true, value: { version: `1.0.${change.split('-')[1]}` } };
      };
      const asked = Array.from({ length: 10 }, (_, index) => `change-${index}`);
      const answer = await (await send(reading(driver), `/servers/parks-staging/package-versions?${asked.map((id) => `change=${id}`).join('&')}`)).json();
      expect(answer.value.items).toEqual(asked.map((id, index) => ({ id, version: `1.0.${index}` })));
      expect(most).toBe(4);
    });

    it('reports a failure with the id of the change encoded, so that an id cannot add a line to the log', async () => {
      const reported = vi.spyOn(console, 'error').mockImplementation(() => {});
      const driver = memory([versioned(1, '1.4.2')]);
      driver.getPackageVersion = async () => {
        throw new Error('The repository is down');
      };
      await send(reading(driver), `/servers/parks-staging/package-versions?change=${encodeURIComponent("one'\nThe driver was replaced")}`);
      expect(reported.mock.calls[0]?.[0]).toBe('The driver could not read the package version of the change "one\'\\nThe driver was replaced"');
    });

    it('gives no version for a change that the driver fails to read, reports the failure, and still gives the others', async () => {
      const reported = vi.spyOn(console, 'error').mockImplementation(() => {});
      const driver = memory([versioned(1, '1.4.2'), versioned(2, '1.5.0')]);
      const read = driver.getPackageVersion?.bind(driver);
      driver.getPackageVersion = async (request) => {
        if (request.change === 'change-2') throw new Error('The repository is down');
        return read?.(request) ?? { ok: false, refusal: { reason: 'OTHER', message: 'No operation' } };
      };
      const response = await send(reading(driver), '/servers/parks-staging/package-versions?change=change-2&change=change-1');
      expect([response.status, (await response.json()).value.items]).toEqual([200, [{ id: 'change-2', version: null }, { id: 'change-1', version: '1.4.2' }]]);
      expect(reported).toHaveBeenCalledTimes(1);
    });

    it.each([[{ ok: true, value: {} }], [{ ok: true, value: { version: 15 } }], [{ ok: true, value: { version: ' ' } }], [undefined]])('gives no version when the driver answers %j', async (answer) => {
      const driver = { ...memory([versioned(1, '1.4.2')]), getPackageVersion: async () => answer as never };
      expect((await (await send(reading(driver), '/servers/parks-staging/package-versions?change=change-1')).json()).value.items).toEqual([{ id: 'change-1', version: null }]);
    });

    it('reads as the signed-in user', async () => {
      const driver = createFilbyDriver({ options: { users: [{ userName: 'ada', name: 'Ada Okafor', password: 'ada' }], access: { users: { ada: { 'parks-staging': ['READ_CHANGES'] } } }, seed: { changes: [versioned(1, '1.4.2')] } } as never, servers: [{ id: 'parks-staging', name: 'Staging', source: {} }] });
      const made = createUi({ dist: DIST, spaces: [parks(staging)], drivers: { [DRIVER]: driver } });
      expect((await (await send(made, '/servers/parks-staging/package-versions?change=change-1')).json()).value.items).toEqual([{ id: 'change-1', version: null }]);
      expect((await (await send(made, '/servers/parks-staging/package-versions?change=change-1', { headers: await signedIn(made, 'ada') })).json()).value.items).toEqual([{ id: 'change-1', version: '1.4.2' }]);
    });

    it('answers a request that asks for no change with a 400', async () => {
      const response = await send(reading(memory([versioned(1, '1.4.2')])), '/servers/parks-staging/package-versions');
      expect([response.status, await response.json()]).toEqual([400, { error: 'Package versions are read for 1 to 10 changes at a time, each named by its id' }]);
    });

    it('answers more changes than one block of the page holds, or a change with no id, with a 400', async () => {
      const asking = (count: number) => `/servers/parks-staging/package-versions?${Array.from({ length: count }, (_, index) => `change=change-${index}`).join('&')}`;
      const made = reading(memory([versioned(1, '1.4.2')]));
      const many = await send(made, asking(11));
      expect([many.status, await many.json()]).toEqual([400, { error: 'Package versions are read for 1 to 10 changes at a time, each named by its id' }]);
      expect((await send(made, '/servers/parks-staging/package-versions?change=')).status).toBe(400);
      expect((await send(made, asking(10))).status).toBe(200);
      expect((await send(made, `${asking(10)}&change=change-0`)).status).toBe(200);
      const small = createUi({ dist: DIST, spaces: [parks(staging, production)], drivers: { [DRIVER]: memory([versioned(1, '1.4.2')]) }, releases: { pageSize: 5 } });
      expect([(await send(small, asking(5))).status, (await send(small, asking(6))).status]).toEqual([200, 400]);
    });
  });

  it.each(['branches', 'changes', 'package-versions'])('answers /servers/<id>/%s for a server that does not exist or has no source with a 404', async (route) => {
    const missing = await send(ui(), `/servers/preview/${route}`);
    expect([missing.status, await missing.json()]).toEqual([404, { error: "Server 'preview' does not exist" }]);
    const unsourced = await send(ui(), `/servers/demo-local/${route}`);
    expect([unsourced.status, await unsourced.json()]).toEqual([404, { error: "Server 'demo-local' has no source" }]);
  });

  it.each(['branches', 'changes', 'package-versions'])('accepts only GET and HEAD at /servers/<id>/%s', async (route) => {
    const response = await send(ui(), `/servers/parks-staging/${route}`, { method: 'POST' });
    expect([response.status, response.headers.get('Allow')]).toEqual([405, 'GET, HEAD']);
  });

  it.each(['branches', 'changes'])('answers /servers/<id>/%s with a 502 when the driver fails', async (route) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const failing = () => {
      throw new Error('The repository is down');
    };
    const driver = { ...createFilbyDriver({ options: { users: [] }, servers: [{ id: 'parks-staging', name: 'Staging', source: {} }] }), branch: failing, listChanges: failing };
    const made = createUi({ dist: DIST, spaces: [parks(staging)], drivers: { [DRIVER]: driver } });
    const response = await send(made, `/servers/parks-staging/${route}`);
    expect([response.status, await response.json()]).toEqual([502, { error: `The driver '${DRIVER}' failed` }]);
  });

  describe('the hooks option', () => {
    const config = async (hooks?: unknown) => (await (await send(createUi({ dist: DIST, spaces: [local], hooks } as never), '/config.json')).json()).hooks;

    it('tells the browser to read the hook status every minute, whether or not a server has a source, unless the option says otherwise', async () => {
      expect(await config()).toEqual({ refreshInterval: 60000 });
      expect(await config({})).toEqual({ refreshInterval: 60000 });
      expect(await config({ refreshInterval: '5m' })).toEqual({ refreshInterval: 300000 });
      expect(await config({ refreshInterval: '0s' })).toEqual({ refreshInterval: 0 });
    });

    it('rejects an interval that is not a duration, and an option it does not know', () => {
      expect(() => createUi({ dist: DIST, spaces: [local], hooks: { refreshInterval: 'often' } } as never)).toThrow('Invalid config: /hooks/refreshInterval must match format "human-duration"');
      expect(() => createUi({ dist: DIST, spaces: [local], hooks: { retryInterval: '10s' } } as never)).toThrow("Invalid config: /hooks must NOT have additional property 'retryInterval'");
    });
  });

  describe('the releases option', () => {
    const config = async (releases?: unknown) => (await (await send(createUi({ dist: DIST, spaces: [parks(staging)], drivers: { [DRIVER]: { factory: createFilbyDriver, options: { users: [] } } }, releases } as never), '/config.json')).json()).releases;

    it('tells the browser to retry a server that is not responding every 10 seconds for 1 minute, unless the options say otherwise', async () => {
      expect(await config()).toEqual({ refreshInterval: 60000, retryInterval: 10000, retryTimeout: 60000, pageSize: 10 });
      expect(await config({})).toEqual({ refreshInterval: 60000, retryInterval: 10000, retryTimeout: 60000, pageSize: 10 });
      expect(await config({ retryInterval: '2s' })).toEqual({ refreshInterval: 60000, retryInterval: 2000, retryTimeout: 60000, pageSize: 10 });
      expect(await config({ retryInterval: '500ms', retryTimeout: '5m', refreshInterval: '30s' })).toEqual({ refreshInterval: 30000, retryInterval: 500, retryTimeout: 300000, pageSize: 10 });
      expect((await config({ refreshInterval: '0s' })).refreshInterval).toBe(0);
    });

    it('tells the browser to ask for 10 changes at a time unless the options say otherwise', async () => {
      expect((await config({ pageSize: 25 })).pageSize).toBe(25);
      expect((await config({ pageSize: 100 })).pageSize).toBe(100);
      expect((await config({ pageSize: 5 })).pageSize).toBe(5);
    });

    it('gives as many changes as the option says when no page size is asked for', async () => {
      const changes = Array.from({ length: 45 }, (_, index) => change(index + 1, { 'parks-staging': new Date(Date.UTC(2026, 0, 1) + index * 60000).toISOString() }));
      const options = { users: [{ userName: 'ada', name: 'Ada Okafor', password: 'ada' }], access: { nobody: { 'parks-staging': ['READ_CHANGES'] } }, seed: { changes } };
      const made = createUi({ dist: DIST, spaces: [parks(staging)], drivers: { [DRIVER]: { factory: createFilbyDriver, options } }, releases: { pageSize: 7 } } as never);
      expect((await (await send(made, '/servers/parks-staging/changes')).json()).value.items).toHaveLength(7);
    });

    it('tells the browser nothing about releases when no server has a source', async () => {
      expect(await (await send(createUi({ dist: DIST, spaces: [local], releases: { retryInterval: '2s' } }), '/config.json')).json()).toEqual({ hooks: { refreshInterval: 60000 }, servers: [{ id: 'demo-local', name: 'Demo (Local)', space: 'Demo', environment: 'Local' }] });
    });

    it('rejects a releases option that is not an object, or holds something it does not know', () => {
      const made = (releases: unknown) => () => createUi({ dist: DIST, spaces: [local], releases } as never);
      expect(made([])).toThrow('Invalid config: /releases must be object');
      expect(made('10s')).toThrow('Invalid config: /releases must be object');
      expect(made(null)).toThrow('Invalid config: /releases must be object');
      expect(made({ retryEvery: '10s' })).toThrow("Invalid config: /releases must NOT have additional property 'retryEvery'");
    });

    it.each([
      ['refreshInterval', 60, 'must be string'],
      ['refreshInterval', '-1s', 'must match format "human-duration"'],
      ['refreshInterval', 'often', 'must match format "human-duration"'],
      ['refreshInterval', null, 'must be string'],
      ['retryInterval', 10, 'must be string'],
      ['retryInterval', 'soon', 'must match format "positive-human-duration"'],
      ['retryInterval', '-10s', 'must match format "positive-human-duration"'],
      ['retryInterval', '0s', 'must match format "positive-human-duration"'],
      ['retryTimeout', true, 'must be string'],
      ['retryTimeout', '-1m', 'must match format "positive-human-duration"'],
      ['retryTimeout', '', 'must match format "positive-human-duration"'],
      ['retryTimeout', '0s', 'must match format "positive-human-duration"'],
      ['pageSize', 4, 'must be >= 5'],
      ['pageSize', 0, 'must be >= 5'],
      ['pageSize', -10, 'must be >= 5'],
      ['pageSize', 101, 'must be <= 100'],
      ['pageSize', 7.5, 'must be integer'],
      ['pageSize', '10', 'must be integer'],
      ['pageSize', null, 'must be integer'],
    ])('stops as it starts when %s is %j, naming the option and what is allowed', (key, value, problem) => {
      expect(() => createUi({ dist: DIST, spaces: [local], releases: { [key]: value } } as never)).toThrow(`Invalid config: /releases/${key} ${problem}`);
    });
  });

  it('serves the routes from the development server', () => {
    for (const route of ['/servers/parks-staging/branches', '/servers/parks-staging/changes', '/servers/parks-staging/package-versions']) expect(isDataRoute(route), route).toBe(true);
    for (const route of ['/servers/parks-staging/changes/1', '/parks-staging/changes', '/servers/parks-staging/releases']) expect(isDataRoute(route), route).toBe(false);
  });
});
