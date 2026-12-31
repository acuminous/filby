import http from 'node:http';
import path from 'node:path';
import { createFilbyDriver } from '@filby/in-memory-driver';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { createUi } from '../lib/index.js';
import { BODY_LIMIT } from '../lib/servers.js';
import { type Server, close, listen } from './upstream.js';

type Ui = ReturnType<typeof createUi>;
type Got = { method: string; path: string; contentType: string | null; authorization: string | null; cookie: string | null; body: string };

const DIST = path.resolve('test/fixtures/dist');
const ORIGIN = 'http://ui.test';
const DRIVER = '@filby/in-memory-driver';
const OWN_PAGE = { 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json' };
const ROWS = { compare: false, fields: ['code', 'name'], rows: [['DC', 'Devon Cliffs']] };
const PREPROCESS = '/admin/entities/Park%20Season/v2/preprocess';
const FAILURES = { failures: [{ row: 0, field: 'name', message: 'A value is required' }] };
const SETTINGS = { users: [{ userName: 'ada', name: 'Ada Okafor', password: 'ada' }], access: { nobody: {}, users: { ada: { 'parks-staging': ['READ_CHANGES', 'READ_DRAFTS'] } } }, seed: { changes: [], drafts: [], releases: [] } };

function answering(got: Got[]) {
  return async (request: Request) => {
    const url = new URL(request.url);
    got.push({ method: request.method, path: `${url.pathname}${url.search}`, contentType: request.headers.get('Content-Type'), authorization: request.headers.get('Authorization'), cookie: request.headers.get('Cookie'), body: await request.text() });
    return new Response(JSON.stringify(FAILURES), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  };
}

function send(to: Ui, route: string, init: RequestInit = {}) {
  return to.fetch(new Request(`${ORIGIN}${route}`, init));
}

async function signedIn(to: Ui) {
  const response = await send(to, '/drivers/filby-in-memory-driver/sign-in', { method: 'POST', headers: OWN_PAGE, body: JSON.stringify({ userName: 'ada', password: 'ada' }) });
  return { Cookie: (response.headers.get('Set-Cookie') ?? '').split('; ')[0] ?? '' };
}

async function post(to: Ui, route: string, body: string, headers: Record<string, string> = OWN_PAGE) {
  return send(to, route, { method: 'POST', headers: { ...headers, ...(await signedIn(to)) }, body });
}

describe('the routes that preprocess rows', () => {
  const got: Got[] = [];

  beforeEach(() => {
    got.length = 0;
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('for a server given as a url', () => {
    let upstream: Server;
    let ui: Ui;

    beforeAll(async () => {
      const { server, port } = await listen(answering(got));
      upstream = server;
      ui = createUi({ dist: DIST, spaces: [{ name: 'Parks', source: { driver: DRIVER }, environments: [{ name: 'Staging', url: `http://localhost:${port}`, headers: { Authorization: 'Bearer secret' } }] }], drivers: { [DRIVER]: { factory: createFilbyDriver, options: SETTINGS } } });
    });

    afterAll(async () => {
      await close(upstream);
    });

    it('pass the body of a POST on with the headers of the server, and the answer back', async () => {
      for (const route of [PREPROCESS, `${PREPROCESS}/questions`]) {
        const response = await post(ui, `/servers/parks-staging${route}`, JSON.stringify(ROWS));
        expect(response.status, route).toBe(200);
        expect(response.headers.get('Cache-Control')).toBe('no-store');
        expect(await response.json()).toEqual(FAILURES);
        expect(got.at(-1)).toEqual({ method: 'POST', path: route, contentType: 'application/json', authorization: 'Bearer secret', cookie: null, body: JSON.stringify(ROWS) });
      }
    });

    it('do not ask the server a second time when it answers a POST with a 5xx', async () => {
      const { server, port } = await listen(async (request) => {
        got.push({ method: request.method, path: '', contentType: null, authorization: null, cookie: null, body: await request.text() });
        return new Response(JSON.stringify({ error: 'The database is down' }), { status: 500, headers: { 'Content-Type': 'application/json' } });
      });
      const failing = createUi({ dist: DIST, spaces: [{ name: 'Parks', source: { driver: DRIVER }, environments: [{ name: 'Staging', url: `http://localhost:${port}` }] }], drivers: { [DRIVER]: { factory: createFilbyDriver, options: SETTINGS } } });
      const response = await post(failing, `/servers/parks-staging${PREPROCESS}`, JSON.stringify(ROWS));
      await close(server);
      expect(response.status).toBe(500);
      expect(await response.json()).toEqual({ error: 'The database is down' });
      expect(got).toHaveLength(1);
    });

    it('answer 502 when the server cannot be reached', async () => {
      const { server, port } = await listen(() => new Response(null));
      await close(server);
      const unreachable = createUi({ dist: DIST, spaces: [{ name: 'Parks', source: { driver: DRIVER }, environments: [{ name: 'Staging', url: `http://localhost:${port}` }] }], drivers: { [DRIVER]: { factory: createFilbyDriver, options: SETTINGS } } });
      const response = await post(unreachable, `/servers/parks-staging${PREPROCESS}`, JSON.stringify(ROWS));
      expect(response.status).toBe(502);
      expect(await response.json()).toEqual({ error: "Server 'Parks (Staging)' could not be reached" });
    });

    it('log the error once, and do not ask again, when the connection to the server fails on a POST', async () => {
      let asked = 0;
      const dropping = http.createServer((request) => {
        asked++;
        request.socket.destroy();
      });
      await new Promise<void>((resolve) => dropping.listen(0, resolve));
      const { port } = dropping.address() as { port: number };
      const unreachable = createUi({ dist: DIST, spaces: [{ name: 'Parks', source: { driver: DRIVER }, environments: [{ name: 'Staging', url: `http://localhost:${port}` }] }], drivers: { [DRIVER]: { factory: createFilbyDriver, options: SETTINGS } } });
      const failed = vi.spyOn(console, 'error').mockImplementation(() => {});
      const response = await post(unreachable, `/servers/parks-staging${PREPROCESS}`, JSON.stringify(ROWS));
      expect([response.status, await response.json()]).toEqual([502, { error: "Server 'Parks (Staging)' could not be reached" }]);
      expect(asked).toBe(1);
      expect(failed.mock.calls).toEqual([[expect.stringMatching(new RegExp(`^Server 'Parks \\(Staging\\)' could not be reached: POST ${PREPROCESS} failed after \\d+ ms$`)), expect.objectContaining({ cause: expect.objectContaining({ code: expect.stringMatching(/^(ECONNRESET|UND_ERR_SOCKET)$/) }) })]]);
      vi.restoreAllMocks();
      await new Promise((resolve) => dropping.close(resolve));
    });

    it('refuse a body over the limit with a 413, and send the server nothing', async () => {
      const response = await post(ui, `/servers/parks-staging${PREPROCESS}`, 'x'.repeat(BODY_LIMIT + 1));
      expect(response.status).toBe(413);
      expect(response.headers.get('Cache-Control')).toBe('no-store');
      expect(await response.json()).toEqual({ error: 'The request body is larger than 33554432 bytes' });
      expect(got).toEqual([]);
    });

    it('take a body of exactly the limit', async () => {
      const response = await post(ui, `/servers/parks-staging${PREPROCESS}`, 'x'.repeat(BODY_LIMIT));
      expect(response.status).toBe(200);
      expect(got[0]?.body).toHaveLength(BODY_LIMIT);
    });
  });

  describe('for a server given as a filby instance', () => {
    const filby = { fetchProjections: answering(got), fetchAdmin: answering(got) };
    const local = { name: 'Demo', environments: [{ name: 'Local', filby }] };
    const ui = createUi({ dist: DIST, basePath: '/filby', spaces: [{ name: 'Parks', source: { driver: DRIVER }, environments: [{ name: 'Staging', filby }] }, local], drivers: { [DRIVER]: { factory: createFilbyDriver, options: SETTINGS } } });
    const signIn = async () => {
      const response = await send(ui, '/filby/drivers/filby-in-memory-driver/sign-in', { method: 'POST', headers: OWN_PAGE, body: JSON.stringify({ userName: 'ada', password: 'ada' }) });
      return { Cookie: (response.headers.get('Set-Cookie') ?? '').split('; ')[0] ?? '' };
    };

    it('hand the body to fetchAdmin, without the cookies of the browser', async () => {
      for (const route of [PREPROCESS, `${PREPROCESS}/questions`]) {
        const response = await send(ui, `/filby/servers/parks-staging${route}`, { method: 'POST', headers: { ...OWN_PAGE, ...(await signIn()) }, body: JSON.stringify(ROWS) });
        expect(response.status, route).toBe(200);
        expect(await response.json()).toEqual(FAILURES);
        expect(got.at(-1)).toEqual({ method: 'POST', path: `/filby/servers/parks-staging${route}`, contentType: 'application/json', authorization: null, cookie: null, body: JSON.stringify(ROWS) });
      }
    });

    it('refuse a body over the limit with a 413', async () => {
      const response = await send(ui, `/filby/servers/parks-staging${PREPROCESS}`, { method: 'POST', headers: { ...OWN_PAGE, ...(await signIn()) }, body: 'x'.repeat(BODY_LIMIT + 1) });
      expect(response.status).toBe(413);
      expect(await response.json()).toEqual({ error: 'The request body is larger than 33554432 bytes' });
      expect(got).toEqual([]);
    });

    it('refuse a POST from anywhere but a page of the UI', async () => {
      const cookie = await signIn();
      for (const headers of [{ 'Sec-Fetch-Site': 'cross-site' }, { Origin: 'http://elsewhere.test' }, {}] as Record<string, string>[]) {
        const response = await send(ui, `/filby/servers/parks-staging${PREPROCESS}`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...headers, ...cookie }, body: JSON.stringify(ROWS) });
        expect(response.status).toBe(403);
        expect(await response.json()).toEqual({ error: 'This request is accepted only from a page of this Filby UI' });
      }
      expect(got).toEqual([]);
    });

    it('refuse a POST from someone who has not signed in, or whose session has ended', async () => {
      for (const cookie of [{}, { Cookie: 'filby-ui-session-filby-in-memory-driver=gone' }] as Record<string, string>[]) {
        const response = await send(ui, `/filby/servers/parks-staging${PREPROCESS}`, { method: 'POST', headers: { ...OWN_PAGE, ...cookie }, body: JSON.stringify(ROWS) });
        expect(response.status).toBe(401);
        expect(response.headers.get('Cache-Control')).toBe('no-store');
        expect(await response.json()).toEqual({ error: 'Sign in to send rows to this environment' });
      }
      expect(got).toEqual([]);
    });

    it('refuse a POST to a server with no source, which nobody can sign in to', async () => {
      const response = await send(ui, `/filby/servers/demo-local${PREPROCESS}`, { method: 'POST', headers: { ...OWN_PAGE, ...(await signIn()) }, body: JSON.stringify(ROWS) });
      expect(response.status).toBe(401);
      expect(got).toEqual([]);
    });

    it('refuse a POST to any other route of a server, and to the projection API', async () => {
      const cookie = await signIn();
      for (const route of ['/admin/entities/Park/v1', '/admin/entities/Park/v1/aggregate', '/admin/entities/Park/v1/preprocess/questions/more', '/admin/preprocess', '/api/entities/Park/v1/preprocess']) {
        const response = await send(ui, `/filby/servers/parks-staging${route}`, { method: 'POST', headers: { ...OWN_PAGE, ...cookie }, body: JSON.stringify(ROWS) });
        expect(response.status, route).toBe(405);
        expect(response.headers.get('Allow')).toBe('GET, HEAD');
      }
      expect(got).toEqual([]);
    });

    it('still pass a GET on, for the server to refuse', async () => {
      const response = await send(ui, `/filby/servers/parks-staging${PREPROCESS}`);
      expect(response.status).toBe(200);
      expect(got).toMatchObject([{ method: 'GET', body: '' }]);
    });

    it('answer 404 for a server that is not in the list', async () => {
      const response = await send(ui, `/filby/servers/parks-production${PREPROCESS}`, { method: 'POST', headers: { ...OWN_PAGE, ...(await signIn()) }, body: JSON.stringify(ROWS) });
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: "Server 'parks-production' does not exist" });
    });
  });
});
