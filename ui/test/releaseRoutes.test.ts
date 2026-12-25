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

const staging = { name: 'Staging', filby: instance(), source: { driver: DRIVER, branch: 'main' } };
const production = { name: 'Production', filby: instance(), source: { driver: DRIVER }, release: { from: 'Staging' } };
const local = { name: 'Local', filby: instance() };

function change(number: number, since: Record<string, string>) {
  const name = `${String(number).padStart(4, '0')}.change.yaml`;
  return { id: `change-${number}`, title: `Change ${number}`, comment: '', author: 'ada', migrations: [{ namespace: 'default', level: number, name, link: `https://repository.example.com/${name}` }], changesOtherThanMigrations: false, since };
}

function ui(changes: unknown[] = [], basePath = '') {
  const options = {
    users: [
      { userName: 'ada', name: 'Ada Okafor', password: 'ada' },
      { userName: 'cy', name: 'Cy Thomas', password: 'cy' },
    ],
    access: { nobody: { staging: ['READ_CHANGES'] }, users: { ada: { staging: ['READ_CHANGES'], production: ['READ_CHANGES'] } } },
    seed: { changes },
  };
  return createUi({ dist: DIST, basePath, servers: [production, staging, local], drivers: { [DRIVER]: { factory: createFilbyDriver, options } } });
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
      const response = await send(ui(), '/servers/staging/branches');
      expect(response.status).toBe(200);
      expect(response.headers.get('Cache-Control')).toBe('no-store');
      expect(await response.json()).toEqual({ ok: true, value: { branch: 'main' } });
    });

    it('names the branch of the upstream with the branch of a server that has one', async () => {
      expect(await (await send(ui(), '/servers/production/branches')).json()).toEqual({ ok: true, value: { branch: 'production', upstream: 'main' } });
    });

    it('is served under the base path', async () => {
      expect(await (await send(ui([], '/ui'), '/ui/servers/staging/branches')).json()).toEqual({ ok: true, value: { branch: 'main' } });
    });
  });

  describe('/servers/<id>/changes', () => {
    it('gives one page of the changes on the branch of the server, newest first, in one request to the driver and with no total', async () => {
      const changes = Array.from({ length: 45 }, (_, index) => change(index + 1, { staging: new Date(Date.UTC(2026, 0, 1) + index * 60000).toISOString() }));
      const driver = createFilbyDriver({ options: { users: [{ userName: 'ada', name: 'Ada Okafor', password: 'ada' }], access: { nobody: { staging: ['READ_CHANGES'] } }, seed: { changes } }, servers: [{ id: 'staging', name: 'Staging', source: {} }] });
      const listed = vi.spyOn(driver, 'listChanges');
      const made = createUi({ dist: DIST, servers: [staging], drivers: { [DRIVER]: driver } });
      const response = await send(made, '/servers/staging/changes?page=2&size=10');
      expect(response.status).toBe(200);
      expect(response.headers.get('Cache-Control')).toBe('no-store');
      const answer = await response.json();
      expect(Object.keys(answer.value)).toEqual(['items']);
      expect(answer.value.items.map(({ id }: { id: string }) => id)).toEqual(Array.from({ length: 10 }, (_, index) => `change-${35 - index}`));
      expect(listed.mock.calls.map(([request]) => request)).toEqual([{ server: 'staging', listing: 'PRESENT', page: { number: 2, size: 10 } }]);
    });

    it('gives the newest 10 changes when no page is asked for', async () => {
      const changes = Array.from({ length: 45 }, (_, index) => change(index + 1, { staging: new Date(Date.UTC(2026, 0, 1) + index * 60000).toISOString() }));
      const answer = await (await send(ui(changes), '/servers/staging/changes')).json();
      expect([answer.value.items.length, answer.value.items[0].id]).toEqual([10, 'change-45']);
    });

    it.each(['page=0', 'page=two', 'size=0', 'size=101', 'size=1.5'])('answers %s with a 400', async (query) => {
      const response = await send(ui(), `/servers/staging/changes?${query}`);
      expect([response.status, await response.json()]).toEqual([400, { error: 'A page is a whole number above zero, and a page size is a whole number from 1 to 100' }]);
    });

    it('gives each change as the driver describes it', async () => {
      const made = ui([{ ...change(1, { staging: '2026-12-01T09:00:00.000Z', production: '2026-12-03T09:00:00.000Z' }), approver: 'cy', link: 'https://repository.example.com/changes/1', releasedBy: { production: { proposer: 'cy', approver: 'ada' } } }]);
      const answer = await (await send(made, '/servers/production/changes', { headers: await signedIn(made, 'ada') })).json();
      expect(answer).toEqual({
        ok: true,
        value: {
          items: [
          {
            id: 'change-1',
            title: 'Change 1',
            comment: '',
            migrations: [{ namespace: 'default', level: 1, name: '0001.change.yaml', link: 'https://repository.example.com/0001.change.yaml' }],
            changesOtherThanMigrations: false,
            link: 'https://repository.example.com/changes/1',
            author: { id: 'ada', name: 'Ada Okafor' },
            approver: { id: 'cy', name: 'Cy Thomas' },
            since: '2026-12-03T09:00:00.000Z',
            release: { proposer: { id: 'cy', name: 'Cy Thomas' }, approver: { id: 'ada', name: 'Ada Okafor' }, approvedAt: '2026-12-03T09:00:00.000Z' },
          },
          ],
        },
      });
    });

    it('reads as the signed-in user, and passes on the refusal of the driver', async () => {
      const made = ui([{ ...change(1, { staging: '2026-12-01T09:00:00.000Z', production: '2026-12-03T09:00:00.000Z' }), releasedBy: { production: { proposer: 'cy', approver: 'ada' } } }]);
      expect(await (await send(made, '/servers/production/changes')).json()).toEqual({ ok: false, refusal: { reason: 'NOT_SIGNED_IN', message: 'Sign in to In-Memory Repository to read the changes on production' } });
      expect(await (await send(made, '/servers/production/changes', { headers: await signedIn(made, 'cy') })).json()).toEqual({ ok: false, refusal: { reason: 'NOT_PERMITTED', message: 'Cy Thomas is not permitted to read the changes on production' } });
      expect((await (await send(made, '/servers/production/changes', { headers: await signedIn(made, 'ada') })).json()).ok).toBe(true);
    });
  });

  it.each(['branches', 'changes'])('answers /servers/<id>/%s for a server that does not exist or has no source with a 404', async (route) => {
    const missing = await send(ui(), `/servers/preview/${route}`);
    expect([missing.status, await missing.json()]).toEqual([404, { error: "Server 'preview' does not exist" }]);
    const unsourced = await send(ui(), `/servers/local/${route}`);
    expect([unsourced.status, await unsourced.json()]).toEqual([404, { error: "Server 'local' has no source" }]);
  });

  it.each(['branches', 'changes'])('accepts only GET and HEAD at /servers/<id>/%s', async (route) => {
    const response = await send(ui(), `/servers/staging/${route}`, { method: 'POST' });
    expect([response.status, response.headers.get('Allow')]).toEqual([405, 'GET, HEAD']);
  });

  it.each(['branches', 'changes'])('answers /servers/<id>/%s with a 502 when the driver fails', async (route) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const failing = () => {
      throw new Error('The repository is down');
    };
    const driver = { ...createFilbyDriver({ options: { users: [] }, servers: [{ id: 'staging', name: 'Staging', source: {} }] }), branch: failing, listChanges: failing };
    const made = createUi({ dist: DIST, servers: [staging], drivers: { [DRIVER]: driver } });
    const response = await send(made, `/servers/staging/${route}`);
    expect([response.status, await response.json()]).toEqual([502, { error: `The driver '${DRIVER}' failed` }]);
  });

  it('serves both routes from the development server', () => {
    for (const route of ['/servers/staging/branches', '/servers/staging/changes']) expect(isDataRoute(route), route).toBe(true);
    for (const route of ['/servers/staging/changes/1', '/staging/changes', '/servers/staging/releases']) expect(isDataRoute(route), route).toBe(false);
  });
});
