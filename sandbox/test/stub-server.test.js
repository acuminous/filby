import assert from 'node:assert/strict';
import { request as send } from 'node:http';
import { afterEach, beforeEach, describe, it } from 'node:test';

import { createStubServer } from '../lib/index.js';

const NOW = '2026-12-25T12:00:00.000Z';
const PARKS = { name: 'Parks', version: 1 };
const APPLIED = [
  { namespace: 'default', level: 1, comment: 'define-schema', applied: '2026-12-01T09:00:00.000Z', file: { name: '0001.define-schema.yaml', url: 'https://example.com/0001' } },
  { namespace: 'filby', level: 1, applied: '2026-11-01T09:00:00Z' },
  { namespace: 'default', level: 2, comment: 'parks', applied: '2026-12-02T09:00:00.000Z', file: { name: '0002.parks.yaml', url: null } },
];
const HOOKS = [
  { name: 'website/commence', event: 'COMMENCE_CHANGE_SET', projection: PARKS, state: 'GAVE_UP' },
  { name: 'booking/add', description: 'Tells the booking system', projection: PARKS },
  { name: 'ledger/add', projection: { name: 'VAT Rates', version: 2 }, state: 'FAILING' },
];

describe('The Filby server stub', () => {
  let stub;

  beforeEach(async () => {
    stub = createStubServer({ name: 'Staging', now: () => new Date(NOW) });
    await stub.set({ applied: APPLIED, versions: ['1.4.0', null], hooks: HOOKS });
    await stub.start();
  });

  afterEach(async () => {
    await stub.stop();
  });

  async function get(path, init) {
    const response = await fetch(`${stub.url}${path}`, init);
    const text = await response.text();
    return { status: response.status, headers: response.headers, text, body: parsed(text) };
  }

  describe('while answering', () => {
    it('lists the applied migrations, most recently applied first, with their total', async () => {
      const { status, headers, body } = await get('/admin/migrations');
      assert.equal(status, 200);
      assert.equal(headers.get('Content-Type'), 'application/json');
      assert.equal(headers.get('Cache-Control'), 'no-cache');
      assert.equal(headers.get('X-Total-Count'), '3');
      assert.equal(headers.get('Link'), null);
      assert.deepEqual(body, [
        { namespace: 'default', level: 2, comment: 'parks', applied: '2026-12-02T09:00:00.000Z', file: { name: '0002.parks.yaml', url: null } },
        { namespace: 'default', level: 1, comment: 'define-schema', applied: '2026-12-01T09:00:00.000Z', file: { name: '0001.define-schema.yaml', url: 'https://example.com/0001' } },
        { namespace: 'filby', level: 1, comment: '', applied: '2026-11-01T09:00:00.000Z', file: null },
      ]);
    });

    it('pages the applied migrations as a Filby server does', async () => {
      const first = await get('/admin/migrations?fby_page=1&fby_page_size=2');
      assert.deepEqual(first.body.map(({ level, namespace }) => `${namespace} ${level}`), ['default 2', 'default 1']);
      assert.equal(first.headers.get('X-Total-Count'), '3');
      assert.equal(first.headers.get('Link'), '</admin/migrations?fby_page=2&fby_page_size=2>; rel="next"');
      const second = await get('/admin/migrations?fby_page=2&fby_page_size=2');
      assert.deepEqual(second.body.map(({ level, namespace }) => `${namespace} ${level}`), ['filby 1']);
      assert.equal(second.headers.get('Link'), '</admin/migrations?fby_page=1&fby_page_size=2>; rel="prev"');
      assert.deepEqual((await get('/admin/migrations?fby_page=3&fby_page_size=2')).body, []);
    });

    it('refuses a page that is not a positive integer', async () => {
      assert.equal((await get('/admin/migrations?fby_page=0')).status, 400);
      assert.equal((await get('/admin/migrations?fby_page_size=many')).status, 400);
    });

    it('lists an instance for each version', async () => {
      const { status, body } = await get('/admin/instances');
      assert.equal(status, 200);
      assert.deepEqual(body.map(({ version, started, refreshed }) => ({ version, started, refreshed })), [
        { version: '1.4.0', started: '2026-12-25T11:00:00.000Z', refreshed: NOW },
        { version: null, started: '2026-12-25T11:00:00.000Z', refreshed: NOW },
      ]);
      assert.match(body[0].id, /^[0-9a-f-]{36}$/);
      assert.notEqual(body[0].id, body[1].id);
    });

    it('lists no instances when it has no versions', async () => {
      await stub.set({ versions: [] });
      assert.deepEqual((await get('/admin/instances')).body, []);
    });

    it('declares its hooks, ordered by name', async () => {
      assert.deepEqual((await get('/admin/hooks')).body, [
        { name: 'booking/add', description: 'Tells the booking system', event: 'ADD_CHANGE_SET', projection: PARKS },
        { name: 'ledger/add', description: null, event: 'ADD_CHANGE_SET', projection: { name: 'VAT Rates', version: 2 } },
        { name: 'website/commence', description: null, event: 'COMMENCE_CHANGE_SET', projection: PARKS },
      ]);
      assert.deepEqual((await get('/admin/hooks/booking%2Fadd')).body, { name: 'booking/add', description: 'Tells the booking system', event: 'ADD_CHANGE_SET', projection: PARKS });
      assert.deepEqual(await get('/admin/hooks/missing').then(({ status, body }) => ({ status, body })), { status: 404, body: { error: "Hook 'missing' does not exist" } });
    });

    it('reports the status of each hook and of notifications', async () => {
      const { status, headers, body } = await get('/admin/status');
      assert.equal(status, 200);
      assert.equal(headers.get('Cache-Control'), 'no-store');
      const delivered = '2026-12-25T11:00:00.000Z';
      assert.deepEqual(body, {
        hooks: [
          { name: 'booking/add', event: 'ADD_CHANGE_SET', projection: PARKS, subscribers: 1, maxAttempts: 10, deliveries: [{ projection: PARKS, lastDelivered: delivered, pending: [] }] },
          {
            name: 'ledger/add',
            event: 'ADD_CHANGE_SET',
            projection: { name: 'VAT Rates', version: 2 },
            subscribers: 1,
            maxAttempts: 10,
            deliveries: [{ projection: { name: 'VAT Rates', version: 2 }, lastDelivered: delivered, pending: [{ status: 'PENDING', scheduledFor: NOW, lastAttempted: NOW, attempts: 3, exhausted: false }] }],
          },
          {
            name: 'website/commence',
            event: 'COMMENCE_CHANGE_SET',
            projection: PARKS,
            subscribers: 1,
            maxAttempts: 10,
            deliveries: [{ projection: PARKS, lastDelivered: delivered, pending: [{ status: 'PENDING', scheduledFor: NOW, lastAttempted: NOW, attempts: 10, exhausted: true }] }],
          },
        ],
        notifications: {
          counts: { pending: 2, claimed: 0, overdue: 0, exhausted: 1 },
          instance: { started: true, poller: 'idle', lastSuccessfulPollAt: NOW, failuresSinceLastSuccess: 0, lastError: null },
        },
      });
      assert.deepEqual((await get('/admin/hooks/ledger%2Fadd/status')).body, body.hooks[1]);
      assert.equal((await get('/admin/hooks/missing/status')).status, 404);
    });

    it('changes the state of one hook', async () => {
      stub.setHook('booking/add', 'FAILING');
      stub.setHook('ledger/add', 'OK');
      const { hooks } = (await get('/admin/status')).body;
      assert.deepEqual(hooks.map(({ deliveries }) => deliveries[0].pending.length), [1, 0, 1]);
      assert.throws(() => stub.setHook('missing', 'OK'), { message: 'Staging has no hook named missing' });
      assert.throws(() => stub.setHook('booking/add', 'BROKEN'), { message: 'A hook is OK, FAILING, GAVE_UP, not BROKEN' });
    });

    it('has no projections, entities or enums', async () => {
      for (const path of ['/admin/projections', '/admin/entities', '/admin/enums']) assert.deepEqual(await get(path).then(({ status, body }) => ({ status, body })), { status: 200, body: [] });
    });

    it('answers 404 for anything else', async () => {
      assert.deepEqual(await get('/admin/entities/Park/v1').then(({ status, body }) => ({ status, body })), { status: 404, body: { error: 'The stub for Staging has nothing at /admin/entities/Park/v1' } });
      assert.equal((await get('/api/changelog?projection=Parks&version=1')).status, 404);
      assert.equal((await get('/migrations')).status, 404);
    });

    it('answers a HEAD request with no body, and no other method', async () => {
      const head = await get('/admin/migrations', { method: 'HEAD' });
      assert.deepEqual({ status: head.status, text: head.text, total: head.headers.get('X-Total-Count') }, { status: 200, text: '', total: '3' });
      const posted = await get('/admin/migrations', { method: 'POST' });
      assert.deepEqual({ status: posted.status, allow: posted.headers.get('Allow') }, { status: 405, allow: 'GET, HEAD' });
    });
  });

  describe('when silent', () => {
    it('accepts no connection, and answers again on the same port afterwards', async () => {
      const { url, port } = stub;
      assert.equal((await get('/admin/migrations')).status, 200);
      await stub.setMode({ kind: 'SILENT' });
      await assert.rejects(fetch(`${url}/admin/migrations`), (err) => err.cause.code === 'ECONNREFUSED');
      await assert.rejects(fetch(`${url}/admin/instances`), (err) => err.cause.code === 'ECONNREFUSED');
      assert.deepEqual(stub.state().mode, { kind: 'SILENT' });
      await stub.setMode('ANSWERING');
      assert.equal(stub.port, port);
      assert.equal((await get('/admin/migrations')).body.length, 3);
    });

    it('can start that way, on the port it answers on later', async () => {
      const silent = createStubServer({ name: 'Production' });
      await silent.set({ mode: 'SILENT' });
      await silent.start();
      try {
        const { port, url } = silent;
        assert.notEqual(port, 0);
        await assert.rejects(fetch(`${url}/admin/enums`));
        await silent.setMode('ANSWERING');
        assert.equal(silent.port, port);
        assert.equal((await fetch(`${url}/admin/enums`)).status, 200);
      } finally {
        await silent.stop();
      }
    });
  });

  describe('when told to answer with a status', () => {
    it('answers every request with it', async () => {
      await stub.setMode({ kind: 'STATUS', status: 503 });
      for (const path of ['/admin/migrations', '/admin/instances', '/admin/status', '/admin/hooks', '/admin/projections', '/api/anything']) {
        assert.deepEqual(await get(path).then(({ status, body }) => ({ status, body })), { status: 503, body: { error: 'The stub for Staging was told to answer every request with 503' } });
      }
    });

    it('needs a status that is an error', async () => {
      await assert.rejects(stub.setMode({ kind: 'STATUS' }), { message: 'The STATUS mode needs a status from 400 to 599' });
      await assert.rejects(stub.setMode({ kind: 'STATUS', status: 200 }), { message: 'The STATUS mode needs a status from 400 to 599' });
      await assert.rejects(stub.setMode({ kind: 'ASLEEP' }), { message: 'A mode here is ANSWERING, SILENT, STATUS, MALFORMED, not ASLEEP' });
    });
  });

  describe('when told to answer with a malformed body', () => {
    it('answers every request with JSON that cannot be parsed', async () => {
      await stub.setMode('MALFORMED');
      for (const path of ['/admin/migrations', '/admin/instances', '/admin/status']) {
        const { status, headers, text, body } = await get(path);
        assert.deepEqual({ status, type: headers.get('Content-Type'), text, body }, { status: 200, type: 'application/json', text: '{"malformed":', body: undefined });
      }
    });
  });

  describe('when a mode is set for one route', () => {
    it('answers the others as usual', async () => {
      await stub.setMode({ kind: 'STATUS', status: 500 }, 'instances');
      await stub.setMode('MALFORMED', 'status');
      assert.equal((await get('/admin/instances')).status, 500);
      assert.equal((await get('/admin/status')).text, '{"malformed":');
      assert.equal((await get('/admin/hooks/booking%2Fadd/status')).text, '{"malformed":');
      assert.equal((await get('/admin/migrations')).body.length, 3);
      assert.equal((await get('/admin/hooks')).body.length, 3);
      assert.deepEqual(stub.state().routes, { instances: { kind: 'STATUS', status: 500 }, status: { kind: 'MALFORMED' } });
      await stub.setMode('ANSWERING', 'instances');
      assert.equal((await get('/admin/instances')).body.length, 2);
      assert.deepEqual(stub.state().routes, { status: { kind: 'MALFORMED' } });
    });

    it('covers the declarations together', async () => {
      await stub.setMode({ kind: 'STATUS', status: 404 }, 'declarations');
      for (const path of ['/admin/projections', '/admin/entities', '/admin/enums', '/admin/hooks']) assert.equal((await get(path)).status, 404);
      assert.equal((await get('/admin/status')).status, 200);
    });

    it('cannot be silent, and is for a route the stub has', async () => {
      await assert.rejects(stub.setMode('SILENT', 'instances'), { message: 'A mode here is ANSWERING, STATUS, MALFORMED, not SILENT' });
      await assert.rejects(stub.setMode('MALFORMED', 'entities'), { message: 'A mode can be set for migrations, instances, status, declarations, not entities' });
    });
  });

  describe('when given a state that is not valid', () => {
    it('refuses it and keeps the state it had', async () => {
      const before = stub.state();
      await assert.rejects(stub.set({ applied: [{ namespace: 'default', level: 1 }] }), { message: 'An applied migration needs the date and time it was applied' });
      await assert.rejects(stub.set({ applied: [{ level: 1, applied: NOW }] }), { message: 'An applied migration needs a namespace' });
      await assert.rejects(stub.set({ versions: [1.4] }), { message: 'The versions must be a list with a string or null for each instance' });
      await assert.rejects(stub.set({ hooks: [{ name: 'a', projection: PARKS }, { name: 'a', projection: PARKS }] }), { message: 'More than one hook is named a' });
      await assert.rejects(stub.set({ hooks: [{ name: 'a' }] }), { message: 'The hook a needs a projection with a name and a version' });
      await assert.rejects(stub.set({ hooks: [{ name: 'a', projection: PARKS, event: 'RENAME' }] }), /The hook a has the event RENAME/);
      await assert.rejects(stub.set({ versions: ['2.0.0'], routes: { everything: 'MALFORMED' } }), /A mode can be set for/);
      assert.deepEqual(stub.state(), before);
    });
  });

  it('answers 400 for a request it cannot read, and carries on', async () => {
    const statusOf = (options) =>
      new Promise((resolve, reject) => {
        send({ host: '127.0.0.1', port: stub.port, ...options }, (response) => {
          response.resume();
          resolve(response.statusCode);
        })
          .on('error', reject)
          .end();
      });
    assert.equal(await statusOf({ path: '//' }), 400);
    assert.equal(await statusOf({ path: '/admin/instances', headers: { Host: 'not a host' } }), 200);
    assert.equal((await get('/admin/instances')).status, 200);
  });

  it('reports that its port is in use', async () => {
    const second = createStubServer({ name: 'Production', port: stub.port });
    await assert.rejects(second.start(), { message: `Port ${stub.port} is in use, so the stub for Production cannot listen on it` });
  });
});

function parsed(text) {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
