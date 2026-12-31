import { strictEqual as eq, deepEqual as deq, match } from 'node:assert';
import { describe, it, before, beforeEach, afterEach, after } from 'node:test';
import { Validator } from '@seriousme/openapi-schema-validator';
import Ajv from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';

import TestFilby from './TestFilby.js';
import { until, once, reportNotifications } from './until.js';

const config = {
  notifications: {
    initialDelay: '0ms',
    interval: '100ms',
    maxAttempts: 3,
    maxRescheduleDelay: '100ms',
  },
};

describe('Status', () => {

  let filby;

  before(async () => {
    filby = new TestFilby(config);
    reportNotifications(filby);
    await filby.reset();
  });

  beforeEach(async () => {
    filby.unsubscribeAll();
    await filby.wipe();
    await filby.withTransaction(async (tx) => {
      await tx.query(`INSERT INTO fby_projection (id, name, version, function_name) VALUES
        (1, 'Parks', 1, 'get_parks_v1'),
        (2, 'Parks', 2, 'get_parks_v2'),
        (3, 'VAT Rates', 1, 'get_vat_rates_v1')`);
    });
  });

  afterEach(async () => {
    filby.unsubscribeAll();
    await filby.stopNotifications();
  });

  after(async () => {
    await filby.stop();
  });

  describe('Routing', () => {

    it('should respond with 404 for an unknown path', async () => {
      const response = await get('/wombats');
      eq(response.status, 404);
      deq(await response.json(), { error: 'No route for /wombats' });
    });

    it('should respond with 405 for a method other than GET or HEAD on a known path', async () => {
      const response = await filby.fetchAdmin(new Request('http://localhost/status', { method: 'POST' }));
      eq(response.status, 405);
      eq(response.headers.get('Allow'), 'GET, HEAD');
      deq(await response.json(), { error: 'Method POST is not allowed' });
    });

    it('should respond to HEAD requests with the status and headers of GET and no body', async () => {
      await addHooks([1, 'data-lake/add-change-set/*', 'ADD_CHANGE_SET', null]);
      const expected = await get('/hooks/data-lake%2Fadd-change-set%2F*/status');

      const response = await filby.fetchAdmin(new Request('http://localhost/hooks/data-lake%2Fadd-change-set%2F*/status', { method: 'HEAD' }));
      eq(response.status, 200);
      deq([...response.headers], [...expected.headers]);
      eq(await response.text(), '');
    });

    it('should serve routes relative to the base path', async () => {
      await addHooks([1, 'data-lake', 'ADD_CHANGE_SET', null]);

      eq((await get('/admin/status', { basePath: '/admin' })).status, 200);
      eq((await get('/admin/hooks/data-lake/status', { basePath: '/admin/' })).status, 200);
      eq((await get('/admin/openapi.json', { basePath: '/admin' })).status, 200);
      eq((await get('/status', { basePath: '/admin' })).status, 404);
    });

    it('should respond with JSON that caches must not store', async () => {
      await addHooks([1, 'data-lake', 'ADD_CHANGE_SET', null]);

      for (const route of ['/status', '/hooks/data-lake/status']) {
        const response = await get(route);
        eq(response.headers.get('Content-Type'), 'application/json', route);
        eq(response.headers.get('Cache-Control'), 'no-store', route);
      }
    });

    it('should respond with errors that caches must revalidate', async () => {
      const response = await get('/hooks/data-lake/status');
      eq(response.status, 404);
      eq(response.headers.get('Cache-Control'), 'no-cache');
    });
  });

  describe('Hooks', () => {

    it('should list every hook by name with the projection it is limited to', async () => {
      await addHooks(
        [1, 'sns/commence-change-set/parks-v1', 'COMMENCE_CHANGE_SET', 1],
        [2, 'audit/add-projection', 'ADD_PROJECTION', null],
        [3, 'data-lake/add-change-set/*', 'ADD_CHANGE_SET', null],
      );

      const response = await get('/status');
      eq(response.status, 200);
      deq((await response.json()).hooks, [
        { name: 'audit/add-projection', event: 'ADD_PROJECTION', projection: null, subscribers: 0, maxAttempts: 3, deliveries: [] },
        { name: 'data-lake/add-change-set/*', event: 'ADD_CHANGE_SET', projection: null, subscribers: 0, maxAttempts: 3, deliveries: [] },
        { name: 'sns/commence-change-set/parks-v1', event: 'COMMENCE_CHANGE_SET', projection: { name: 'Parks', version: 1 }, subscribers: 0, maxAttempts: 3, deliveries: [] },
      ]);
    });

    it('should respond with an empty list when there are no hooks', async () => {
      deq(await getHooks(), []);
    });

    it('should report a delivered notification as the last delivery, with nothing pending', async () => {
      await addHooks([1, 'data-lake/add-change-set/*', 'ADD_CHANGE_SET', null]);
      await addNotifications({ hook: 1, projection: ['Parks', 1] });
      filby.subscribe('data-lake/add-change-set/*', () => {});

      await filby.startNotifications();
      await until(async () => (await getNotifications())[0]?.status === 'OK');
      const [{ last_attempted }] = await getNotifications();

      deq((await getHook('data-lake/add-change-set/*')).deliveries, [
        { projection: { name: 'Parks', version: 1 }, lastDelivered: last_attempted.toISOString(), pending: [] },
      ]);
    });

    it('should report a failing notification with its attempts but not its error', async () => {
      await addHooks([1, 'data-lake/add-change-set/*', 'ADD_CHANGE_SET', null]);
      await addNotifications(
        { hook: 1, projection: ['Parks', 1], status: 'OK', attempts: 1, lastAttempted: '2026-11-20T09:14:03Z' },
        { hook: 1, projection: ['Parks', 1], status: 'PENDING', attempts: 2, scheduledFor: '2026-11-23T10:02:16Z', lastAttempted: '2026-11-23T10:02:00Z', lastError: 'Error: POST https://example.com responded with 503\n    at secret' },
      );

      deq(await getHook('data-lake/add-change-set/*'), {
        name: 'data-lake/add-change-set/*',
        event: 'ADD_CHANGE_SET',
        projection: null,
        subscribers: 0,
        maxAttempts: 3,
        deliveries: [
          {
            projection: { name: 'Parks', version: 1 },
            lastDelivered: '2026-11-20T09:14:03.000Z',
            pending: [
              { status: 'PENDING', scheduledFor: '2026-11-23T10:02:16.000Z', attempts: 2, lastAttempted: '2026-11-23T10:02:00.000Z', exhausted: false },
            ],
          },
        ],
      });
    });

    it('should report a notification that has not been attempted', async () => {
      await addHooks([1, 'data-lake/add-change-set/*', 'ADD_CHANGE_SET', null]);
      await addNotifications({ hook: 1, projection: ['Parks', 1], scheduledFor: '2026-11-23T10:02:16Z' });

      deq((await getHook('data-lake/add-change-set/*')).deliveries, [
        {
          projection: { name: 'Parks', version: 1 },
          lastDelivered: null,
          pending: [{ status: 'PENDING', scheduledFor: '2026-11-23T10:02:16.000Z', attempts: 0, lastAttempted: null, exhausted: false }],
        },
      ]);
    });

    it('should report a pending notification as exhausted once it has reached the maximum attempts', async () => {
      await addHooks(
        [1, 'a/add-change-set', 'ADD_CHANGE_SET', null],
        [2, 'b/add-change-set', 'ADD_CHANGE_SET', null],
        [3, 'c/add-change-set', 'ADD_CHANGE_SET', null],
      );
      await addNotifications(
        { hook: 1, projection: ['Parks', 1], attempts: 2, lastAttempted: '2026-11-23T10:02:00Z' },
        { hook: 2, projection: ['Parks', 1], attempts: 3, lastAttempted: '2026-11-23T10:02:00Z' },
        { hook: 3, projection: ['Parks', 1], status: 'CLAIMED', attempts: 3, lastAttempted: '2026-11-23T10:02:00Z' },
      );

      const exhausted = (await getHooks()).map(({ name, deliveries }) => [name, deliveries[0].pending[0].exhausted]);
      deq(exhausted, [
        ['a/add-change-set', false],
        ['b/add-change-set', true],
        ['c/add-change-set', false],
      ]);
    });

    it('should compare attempts with the default maximum when none is configured', async () => {
      const unconfigured = new TestFilby({});
      try {
        await addHooks(
          [1, 'a/add-change-set', 'ADD_CHANGE_SET', null],
          [2, 'b/add-change-set', 'ADD_CHANGE_SET', null],
        );
        await addNotifications(
          { hook: 1, projection: ['Parks', 1], attempts: 9 },
          { hook: 2, projection: ['Parks', 1], attempts: 10 },
        );

        const response = await unconfigured.fetchAdmin(new Request('http://localhost/status'));
        deq((await response.json()).hooks.map(({ maxAttempts, deliveries }) => [maxAttempts, deliveries[0].pending[0].exhausted]), [[10, false], [10, true]]);
      } finally {
        await unconfigured.stop();
      }
    });

    it('should list each future change set of a COMMENCE_CHANGE_SET hook in scheduled order', async () => {
      await addHooks([1, 'sns/commence-change-set/parks-v1', 'COMMENCE_CHANGE_SET', 1]);
      await addNotifications(
        { hook: 1, projection: ['Parks', 1], scheduledFor: '2027-01-01T00:00:00Z' },
        { hook: 1, projection: ['Parks', 1], scheduledFor: '2026-12-01T00:00:00Z' },
      );

      deq((await getHook('sns/commence-change-set/parks-v1')).deliveries, [
        {
          projection: { name: 'Parks', version: 1 },
          lastDelivered: null,
          pending: [
            { status: 'PENDING', scheduledFor: '2026-12-01T00:00:00.000Z', attempts: 0, lastAttempted: null, exhausted: false },
            { status: 'PENDING', scheduledFor: '2027-01-01T00:00:00.000Z', attempts: 0, lastAttempted: null, exhausted: false },
          ],
        },
      ]);
    });

    it('should report a delivery for each projection by name then version', async () => {
      await addHooks([1, 'data-lake/add-change-set/*', 'ADD_CHANGE_SET', null]);
      await addNotifications(
        { hook: 1, projection: ['VAT Rates', 1], status: 'OK', lastAttempted: '2026-11-21T00:00:00Z' },
        { hook: 1, projection: ['Parks', 2], status: 'CLAIMED', attempts: 1, scheduledFor: '2026-11-22T00:00:00Z', lastAttempted: '2026-11-22T00:00:01Z' },
        { hook: 1, projection: ['Parks', 1], status: 'OK', lastAttempted: '2026-11-20T00:00:00Z' },
      );

      deq((await getHook('data-lake/add-change-set/*')).deliveries, [
        { projection: { name: 'Parks', version: 1 }, lastDelivered: '2026-11-20T00:00:00.000Z', pending: [] },
        {
          projection: { name: 'Parks', version: 2 },
          lastDelivered: null,
          pending: [{ status: 'CLAIMED', scheduledFor: '2026-11-22T00:00:00.000Z', attempts: 1, lastAttempted: '2026-11-22T00:00:01.000Z', exhausted: false }],
        },
        { projection: { name: 'VAT Rates', version: 1 }, lastDelivered: '2026-11-21T00:00:00.000Z', pending: [] },
      ]);
    });

    it('should count the handlers subscribed to the hook on this instance', async () => {
      await addHooks(
        [1, 'a/add-change-set', 'ADD_CHANGE_SET', null],
        [2, 'b/add-change-set', 'ADD_CHANGE_SET', null],
      );
      filby.subscribe('a/add-change-set', () => {});
      filby.subscribe('a/add-change-set', () => {});

      deq((await getHooks()).map(({ subscribers }) => subscribers), [2, 0]);
      eq((await getHook('a/add-change-set')).subscribers, 2);

      filby.unsubscribe('a/add-change-set');
      eq((await getHook('a/add-change-set')).subscribers, 0);
    });

    it('should report a hook named status', async () => {
      await addHooks([1, 'status', 'ADD_CHANGE_SET', null]);
      await addNotifications({ hook: 1, projection: ['Parks', 1], status: 'OK', attempts: 1, lastAttempted: '2026-11-20T09:14:03Z' });

      deq(await getHook('status'), {
        name: 'status',
        event: 'ADD_CHANGE_SET',
        projection: null,
        subscribers: 0,
        maxAttempts: 3,
        deliveries: [{ projection: { name: 'Parks', version: 1 }, lastDelivered: '2026-11-20T09:14:03.000Z', pending: [] }],
      });
      deq(await (await get('/hooks/status')).json(), { name: 'status', description: null, event: 'ADD_CHANGE_SET', projection: null });
    });

    it('should respond with 404 for a hook that does not exist', async () => {
      const response = await get('/hooks/data-lake%2Fadd-change-set%2F*/status');
      eq(response.status, 404);
      deq(await response.json(), { error: "Hook 'data-lake/add-change-set/*' does not exist" });
    });

    it('should respond with 400 for a hook name that cannot be URL-decoded', async () => {
      const response = await get('/hooks/%E0%A4%A/status');
      eq(response.status, 400);
      deq(await response.json(), { error: "Malformed hook name '%E0%A4%A'" });
    });
  });

  describe('Notifications', () => {

    it('should report the overall notification figures beside the hooks', async () => {
      const other = new TestFilby(config);
      try {
        const response = await other.fetchAdmin(new Request('http://localhost/status'));
        eq(response.status, 200);
        deq(await response.json(), {
          hooks: [],
          notifications: {
            counts: { pending: 0, claimed: 0, overdue: 0, exhausted: 0 },
            instance: { started: false, poller: null, lastSuccessfulPollAt: null, failuresSinceLastSuccess: 0, lastError: null },
          },
        });
      } finally {
        await other.stop();
      }
    });

    it('should count the pending, claimed, overdue and exhausted notifications of every hook', async () => {
      const past = new Date(Date.now() - 3600000);
      const future = new Date(Date.now() + 3600000);
      await addHooks(
        [1, 'a/add-change-set', 'ADD_CHANGE_SET', null],
        [2, 'b/add-change-set', 'ADD_CHANGE_SET', null],
      );
      await addNotifications(
        { hook: 1, projection: ['Parks', 1], scheduledFor: future },
        { hook: 1, projection: ['Parks', 2], attempts: 2, scheduledFor: past },
        { hook: 2, projection: ['Parks', 1], attempts: 3, scheduledFor: past },
        { hook: 2, projection: ['Parks', 2], status: 'CLAIMED', attempts: 1, scheduledFor: past },
        { hook: 2, projection: ['VAT Rates', 1], status: 'OK', attempts: 1, scheduledFor: past },
      );

      const response = await get('/status');
      eq(response.status, 200);
      deq((await response.json()).notifications.counts, { pending: 3, claimed: 1, overdue: 1, exhausted: 1 });
    });

    it('should count exhausted notifications against the default maximum when none is configured', async () => {
      const unconfigured = new TestFilby({});
      try {
        await addHooks([1, 'a/add-change-set', 'ADD_CHANGE_SET', null]);
        await addNotifications(
          { hook: 1, projection: ['Parks', 1], attempts: 9 },
          { hook: 1, projection: ['Parks', 2], attempts: 10 },
        );

        eq((await getFigures(unconfigured)).counts.exhausted, 1);
      } finally {
        await unconfigured.stop();
      }
    });

    it('should report the poller once the instance has started notifications', async () => {
      await filby.startNotifications();

      const { instance } = await getFigures();
      eq(instance.started, true);
      eq(['idle', 'running'].includes(instance.poller), true, instance.poller);
    });

    it('should report the last successful poll as an ISO 8601 string in UTC', async () => {
      const other = new TestFilby(config);
      try {
        await other.startNotifications();
        await until(async () => (await other.getNotificationStatus()).lastSuccessfulPollAt);
        await other.stopNotifications();
        const { lastSuccessfulPollAt } = await other.getNotificationStatus();

        deq((await getFigures(other)).instance, {
          started: false,
          poller: null,
          lastSuccessfulPollAt: lastSuccessfulPollAt.toISOString(),
          failuresSinceLastSuccess: 0,
          lastError: null,
        });
      } finally {
        await other.stop();
      }
    });

    it('should report failed polls and the last error without judging whether the instance is healthy', async () => {
      await addHooks([1, 'data-lake', 'ADD_CHANGE_SET', null]);
      const other = new TestFilby(config);
      try {
        await failPoll(other);
        const { lastError } = await other.getNotificationStatus();

        const response = await other.fetchAdmin(new Request('http://localhost/status'));
        eq(response.status, 200);
        const { instance } = (await response.json()).notifications;
        deq(instance, {
          started: false,
          poller: null,
          lastSuccessfulPollAt: null,
          failuresSinceLastSuccess: 1,
          lastError: { at: lastError.at.toISOString(), message: lastError.message },
        });
        match(instance.lastError.message, /fby_notification/);
      } finally {
        await other.stop();
      }
    });

    it('should not report a failed delivery as a failed poll or serve the error its handler threw', async () => {
      await addHooks([1, 'data-lake/add-change-set/*', 'ADD_CHANGE_SET', null]);
      await addNotifications({ hook: 1, projection: ['Parks', 1] });
      const other = new TestFilby(config);
      other.subscribe('data-lake/add-change-set/*', () => {
        throw new Error('POST https://example.com responded with 503');
      });
      try {
        const failed = once(other, TestFilby.NOTIFICATION_ERROR);
        await other.startNotifications();
        const { error } = await failed;
        await other.stopNotifications();
        eq(error.message, 'POST https://example.com responded with 503');

        const body = await (await other.fetchAdmin(new Request('http://localhost/status'))).text();
        const { instance } = JSON.parse(body).notifications;
        eq(instance.failuresSinceLastSuccess, 0);
        eq(instance.lastError, null);
        eq(body.includes('responded with 503'), false);
      } finally {
        await other.stop();
      }
    });

    it('should report the same counts from every instance and the polling state of the one that answered', async () => {
      await addHooks([1, 'data-lake/add-change-set/*', 'ADD_CHANGE_SET', null]);
      await addNotifications({ hook: 1, projection: ['Parks', 1], attempts: 3 });
      const other = new TestFilby(config);
      try {
        await filby.startNotifications();

        const started = await getFigures(filby);
        const idle = await getFigures(other);
        deq(started.counts, { pending: 1, claimed: 0, overdue: 0, exhausted: 1 });
        deq(idle.counts, started.counts);
        eq(started.instance.started, true);
        eq(idle.instance.started, false);
      } finally {
        await other.stop();
      }
    });

    it('should leave the figures out of the status of one hook', async () => {
      await addHooks([1, 'data-lake', 'ADD_CHANGE_SET', null]);

      deq(Object.keys(await getHook('data-lake')), ['name', 'event', 'projection', 'subscribers', 'maxAttempts', 'deliveries']);
    });
  });

  describe('OpenAPI', () => {

    it('should serve a document that validates against the OpenAPI 3.1 schema', async () => {
      const response = await get('/admin/openapi.json', { basePath: '/admin', info: { title: 'Operations', version: '2.0.0' } });
      eq(response.status, 200);
      const document = await response.json();
      deq(document.info, { title: 'Operations', version: '2.0.0' });
      deq(document.servers, [{ url: '/admin' }]);
      deq(Object.keys(document.paths).filter((route) => route.endsWith('/status')), ['/hooks/{name}/status', '/status']);
      const { valid, errors } = await new Validator().validate(document);
      deq(errors, undefined);
      eq(valid, true);
    });

    it('should describe the responses of the hook routes', async () => {
      await addHooks(
        [1, 'sns/commence-change-set/parks-v1', 'COMMENCE_CHANGE_SET', 1],
        [2, 'data-lake/add-change-set/*', 'ADD_CHANGE_SET', null],
      );
      await addNotifications(
        { hook: 1, projection: ['Parks', 1], scheduledFor: '2027-01-01T00:00:00Z' },
        { hook: 2, projection: ['Parks', 1], status: 'OK', attempts: 1, lastAttempted: '2026-11-20T09:14:03Z' },
        { hook: 2, projection: ['Parks', 1], status: 'CLAIMED', attempts: 1, lastAttempted: '2026-11-23T10:02:00Z' },
      );

      const document = await (await get('/openapi.json')).json();
      const ajv = new Ajv({ strict: false });
      addFormats(ajv);
      ajv.addSchema({ $id: 'status', ...document });
      const status = ajv.compile({ $ref: 'status#/components/schemas/Status' });
      const hook = ajv.compile({ $ref: 'status#/components/schemas/HookStatus' });

      const body = await (await get('/status')).json();
      eq(status(body), true, JSON.stringify(status.errors));
      eq(status({ ...body, extra: true }), false);
      eq(hook(await getHook('data-lake/add-change-set/*')), true, JSON.stringify(hook.errors));
      eq(hook({ ...body.hooks[0], extra: true }), false);
    });

    it('should describe the notification figures of the status route', async () => {
      await addHooks([1, 'data-lake', 'ADD_CHANGE_SET', null]);
      const other = new TestFilby(config);
      try {
        const document = await (await get('/openapi.json')).json();
        const ajv = new Ajv({ strict: false });
        addFormats(ajv);
        ajv.addSchema({ $id: 'status', ...document });
        const status = ajv.compile({ $ref: 'status#/components/schemas/Status' });

        const idle = await (await other.fetchAdmin(new Request('http://localhost/status'))).json();
        eq(idle.notifications.instance.lastSuccessfulPollAt, null);
        eq(status(idle), true, JSON.stringify(status.errors));

        await failPoll(other);
        await other.startNotifications();
        await until(async () => (await other.getNotificationStatus()).lastSuccessfulPollAt);
        const polled = await (await other.fetchAdmin(new Request('http://localhost/status'))).json();
        const { counts, instance } = polled.notifications;
        eq(typeof instance.poller, 'string');
        eq(typeof instance.lastSuccessfulPollAt, 'string');
        eq(typeof instance.lastError.at, 'string');
        eq(status(polled), true, JSON.stringify(status.errors));

        eq(status({ hooks: polled.hooks }), false);
        eq(status({ ...polled, notifications: { counts } }), false);
        eq(status({ ...polled, notifications: { instance } }), false);
        eq(status({ ...polled, notifications: { counts, instance, extra: true } }), false);
        eq(status({ ...polled, notifications: { counts: { ...counts, extra: true }, instance } }), false);
        eq(status({ ...polled, notifications: { counts, instance: { ...instance, extra: true } } }), false);
        eq(status({ ...polled, notifications: { counts, instance: { ...instance, poller: 'disabled' } } }), false);
        eq(status({ ...polled, notifications: { counts, instance: { ...instance, lastError: { ...instance.lastError, extra: true } } } }), false);
      } finally {
        await other.stop();
      }
    });
  });

  async function addHooks(...hooks) {
    await filby.withTransaction(async (tx) => {
      for (const [id, name, event, projectionId] of hooks) {
        await tx.query('INSERT INTO fby_hook (id, name, event, projection_id) VALUES ($1, $2, $3, $4)', [id, name, event, projectionId]);
      }
    });
  }

  async function addNotifications(...notifications) {
    await filby.withTransaction(async (tx) => {
      for (const { hook, projection: [name, version], status = 'PENDING', attempts = 0, scheduledFor = null, lastAttempted = null, lastError = null } of notifications) {
        await tx.query(`INSERT INTO fby_notification (hook_id, projection_name, projection_version, status, attempts, scheduled_for, last_attempted, last_error)
          VALUES ($1, $2, $3, $4, $5, COALESCE($6, now()), $7, $8)`, [hook, name, version, status, attempts, scheduledFor, lastAttempted, lastError]);
      }
    });
  }

  async function getNotifications() {
    const { rows } = await filby.withTransaction((tx) => tx.query('SELECT * FROM fby_notification ORDER BY id'));
    return rows;
  }

  async function getHooks() {
    const { hooks } = await (await get('/status')).json();
    return hooks;
  }

  async function getFigures(instance = filby) {
    const { notifications } = await (await instance.fetchAdmin(new Request('http://localhost/status'))).json();
    return notifications;
  }

  async function failPoll(instance) {
    await filby.withTransaction((tx) => tx.query('ALTER TABLE fby_notification RENAME TO fby_notification_hidden'));
    const failed = once(instance, TestFilby.NOTIFICATION_ERROR);
    try {
      await instance.startNotifications();
      await failed;
      await instance.stopNotifications();
    } finally {
      await filby.withTransaction((tx) => tx.query('ALTER TABLE fby_notification_hidden RENAME TO fby_notification'));
    }
  }

  async function getHook(name) {
    const response = await get(`/hooks/${encodeURIComponent(name)}/status`);
    eq(response.status, 200);
    return response.json();
  }

  async function get(route, options) {
    return filby.fetchAdmin(new Request(`http://localhost${route}`), options);
  }
});
