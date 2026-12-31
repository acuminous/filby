import { ok, strictEqual as eq, deepEqual as deq, match, rejects } from 'node:assert';
import { describe, it, before, beforeEach, after, afterEach } from 'node:test';
import pipsqueak from 'pipsqueak';
import { Client } from 'pg';

import TestFilby from './TestFilby.js';
import { until, once, reportNotifications } from './until.js';

const schedulers = [];
const { promiseApi } = pipsqueak;
pipsqueak.promiseApi = (options) => {
  const scheduler = promiseApi(options);
  schedulers.push(scheduler);
  return scheduler;
};

const config = {
  notifications: {
    initialDelay: '0ms',
    interval: '100ms',
    maxAttempts: 3,
    maxRescheduleDelay: '100ms',
  },
  nukeCustomObjects: async (tx) => {
    await tx.query('DROP TABLE IF EXISTS vat_rate_v1');
  },
};

describe('Notifications', () => {

  let filby;

  before(async () => {
    filby = new TestFilby(config);
    reportNotifications(filby);
    await filby.reset();
  });

  beforeEach(async () => {
    filby.unsubscribeAll();
    schedulers.length = 0;
    await filby.wipe();
  });

  afterEach(async () => {
    filby.unsubscribeAll();
    await filby.stopNotifications();
  });

  after(async () => {
    await filby.stop();
  });

  async function setup() {
    await filby.withTransaction(async (tx) => {
      await tx.query(`INSERT INTO fby_projection (id, name, version, function_name) VALUES
        (1, 'VAT Rates', 1, 'get_vat_rates_v1'),
        (2, 'CGT Rates', 1, 'get_cgt_rates_v1')`);
      await tx.query(`INSERT INTO fby_hook (id, name, event, projection_id) VALUES
        (1, 'VAT Rate Changed', 'ADD_CHANGE_SET', 1),
        (2, 'CGT Rate Changed', 'ADD_CHANGE_SET', 2)`);
      await tx.query(`INSERT INTO fby_notification (hook_id, projection_name, projection_version) VALUES
        (1, 'VAT Rates', 1)`);
    });
  }

  async function getDatabaseTime() {
    const { rows } = await filby.withTransaction((tx) => tx.query('SELECT now()'));
    return rows[0].now;
  }

  async function getNotifications() {
    const { rows } = await filby.withTransaction(async (tx) => tx.query('SELECT * FROM fby_notification WHERE hook_id = 1 ORDER BY id'));
    return rows;
  }

  async function pollCompleted(since) {
    await until(async () => ((await filby.getNotificationStatus()).lastSuccessfulPollAt?.getTime() ?? 0) > since);
  }

  it('should notify interested parties of projection changes', async () => {
    await setup();

    const notified = once(filby, 'VAT Rate Changed');
    filby.startNotifications();
    const notification = await notified;

    deq(notification.hook, { name: 'VAT Rate Changed', event: 'ADD_CHANGE_SET' });
    deq(notification.projection, { name: 'VAT Rates', version: 1, key: 'VAT Rates v1' });
    eq(notification.attempts, 1);
  });

  it('should not redeliver successful notifications', async () => {
    await setup();

    let attempts = 0;
    filby.subscribe('VAT Rate Changed', () => {
      attempts++;
    });

    const checkpoint = await getDatabaseTime();
    filby.startNotifications();

    await until(async () => (await getNotifications())[0].status === 'OK');
    const cgtDelivered = once(filby, 'CGT Rate Changed');
    await filby.withTransaction(async (tx) => {
      await tx.query(`INSERT INTO fby_notification (hook_id, projection_name, projection_version) VALUES
        (2, 'CGT Rates', 1)`);
    });
    await cgtDelivered;

    const notifications = await getNotifications();
    eq(attempts, 1);
    eq(notifications.length, 1);
    eq(notifications[0].status, 'OK');
    ok(notifications[0].last_attempted >= checkpoint);
    eq(notifications[0].last_error, null);
  });

  it('should keep the successful notifications of other projections when passing a notification from a general hook', async () => {
    const { rows: [pending] } = await filby.withTransaction(async (tx) => {
      await tx.query(`INSERT INTO fby_hook (id, name, event) VALUES
        (3, 'Rate Changed', 'ADD_CHANGE_SET')`);
      await tx.query(`INSERT INTO fby_notification (hook_id, projection_name, projection_version, status) VALUES
        (3, 'VAT Rates', 1, 'OK'),
        (3, 'CGT Rates', 1, 'OK')`);
      return tx.query(`INSERT INTO fby_notification (hook_id, projection_name, projection_version, status, attempts, last_attempted) VALUES
        (3, 'VAT Rates', 1, 'CLAIMED', 1, now()) RETURNING id`);
    });

    await filby.withTransaction((tx) => tx.query('SELECT fby_pass_notification($1)', [pending.id]));

    const { rows } = await filby.withTransaction((tx) => tx.query('SELECT projection_name, status FROM fby_notification WHERE hook_id = 3 ORDER BY projection_name'));
    deq(rows, [
      { projection_name: 'CGT Rates', status: 'OK' },
      { projection_name: 'VAT Rates', status: 'OK' },
    ]);
  });

  it('should redeliver unsuccessful notifications up to the maximum number of attempts', async () => {
    await setup();

    let attempt = 0;
    filby.subscribe('VAT Rate Changed', async () => {
      attempt++;
      throw new Error('Oh Noes!');
    });

    filby.startNotifications();

    await until(async () => (await getNotifications())[0].attempts === 3);
    const cgtDelivered = once(filby, 'CGT Rate Changed');
    await filby.withTransaction(async (tx) => {
      await tx.query(`INSERT INTO fby_notification (hook_id, projection_name, projection_version) VALUES
        (2, 'CGT Rates', 1)`);
    });
    await cgtDelivered;

    eq(attempt, 3);
  });

  it('should capture the last delivery error', async () => {
    await setup();

    let attempt = 0;
    filby.subscribe('VAT Rate Changed', () => {
      throw new Error(`Oh Noes! ${++attempt}`);
    });

    const checkpoint = await getDatabaseTime();
    filby.startNotifications();

    await until(async () => {
      const [notification] = await getNotifications();
      return notification.attempts === 3 && notification.status === 'PENDING';
    });

    const notifications = await getNotifications();
    eq(notifications.length, 1);
    eq(notifications[0].status, 'PENDING');
    ok(notifications[0].last_attempted >= checkpoint);
    match(notifications[0].last_error, /Oh Noes! 3/);
  });

  it('should schedule a retry by the database clock when the application clock is ahead of it', async (t) => {
    await setup();
    t.mock.timers.enable({ apis: ['Date'], now: Date.now() + 3600000 });

    filby.subscribe('VAT Rate Changed', () => {
      throw new Error('Oh Noes!');
    });

    const failed = once(filby, TestFilby.NOTIFICATION_ERROR);
    filby.startNotifications();
    await failed;
    await filby.stopNotifications();

    const [{ scheduled_for, last_attempted }] = await getNotifications();
    ok(scheduled_for > last_attempted);
    ok(scheduled_for.getTime() - last_attempted.getTime() < 60000, `Attempted at ${last_attempted.toISOString()} and rescheduled for ${scheduled_for.toISOString()}`);
  });

  it('should fail a notification that has no subscriber until one subscribes', async () => {
    await setup();

    const checkpoint = await getDatabaseTime();
    const firstFailure = once(filby, TestFilby.NOTIFICATION_ERROR);
    filby.startNotifications();
    await firstFailure;
    await filby.stopNotifications();

    const failed = (await getNotifications())[0];
    eq(failed.status, 'PENDING');
    eq(failed.attempts, 1);
    ok(failed.last_attempted >= checkpoint);
    match(failed.last_error, /No subscribers for hook 'VAT Rate Changed'/);

    const notified = once(filby, 'VAT Rate Changed');
    filby.startNotifications();
    const notification = await notified;
    eq(notification.attempts, 2);

    await until(async () => (await getNotifications())[0].status === 'OK');

    const delivered = (await getNotifications())[0];
    eq(delivered.attempts, 2);
    eq(delivered.last_error, null);
  });

  it('should emit a notification error for each failed attempt', async () => {
    await setup();

    filby.subscribe('VAT Rate Changed', (notification) => {
      throw new Error(`Oh Noes! ${notification.attempts}`);
    });

    const errors = [];
    filby.subscribe(TestFilby.NOTIFICATION_ERROR, (payload) => errors.push(payload));

    filby.startNotifications();

    for (let attempt = 1; attempt <= 3; attempt++) {
      await until(() => errors.length >= attempt);
      const { error, notification } = errors[attempt - 1];
      eq(error.message, `Oh Noes! ${attempt}`);
      deq(notification.hook, { name: 'VAT Rate Changed', event: 'ADD_CHANGE_SET' });
      deq(notification.projection, { name: 'VAT Rates', version: 1, key: 'VAT Rates v1' });
      eq(notification.attempts, attempt);
    }

    const [row] = await getNotifications();
    eq(row.attempts, 3);
    match(row.last_error, /Oh Noes! 3/);
  });

  it('should emit an event when the last notification attempt fails', async () => {
    await setup();

    filby.subscribe('VAT Rate Changed', () => {
      throw new Error('Oh Noes!');
    });

    const errors = [];
    filby.subscribe(TestFilby.NOTIFICATION_ERROR, (payload) => errors.push(payload));

    const exhausted = once(filby, TestFilby.HOOK_MAX_ATTEMPTS_EXHAUSTED);
    filby.startNotifications();
    const { error, notification } = await exhausted;

    eq(error.message, 'Oh Noes!');
    deq(notification.hook, { name: 'VAT Rate Changed', event: 'ADD_CHANGE_SET' });
    deq(notification.projection, { name: 'VAT Rates', version: 1, key: 'VAT Rates v1' });
    eq(notification.attempts, 3);
    eq(errors.length, 3);
    deq(errors[2], { error, notification });
  });

  it('should keep polling when an error listener throws', async () => {
    await setup();

    const rejections = [];
    const exceptions = [];
    const onUnhandledRejection = (err) => rejections.push(err);
    const onUncaughtException = (err) => exceptions.push(err);
    process.on('unhandledRejection', onUnhandledRejection);
    process.on('uncaughtException', onUncaughtException);
    try {
      filby.subscribe('VAT Rate Changed', () => {
        throw new Error('Oh Noes!');
      });
      filby.subscribe(TestFilby.NOTIFICATION_ERROR, () => {
        throw new Error('Logging is down');
      });
      filby.subscribe(TestFilby.HOOK_MAX_ATTEMPTS_EXHAUSTED, () => {
        throw new Error('Alerting is down');
      });

      filby.startNotifications();

      await until(async () => (await getNotifications())[0].attempts === 3);

      const cgtDelivered = once(filby, 'CGT Rate Changed');
      await filby.withTransaction(async (tx) => {
        await tx.query(`INSERT INTO fby_notification (hook_id, projection_name, projection_version) VALUES
          (2, 'CGT Rates', 1)`);
      });
      await cgtDelivered;

      const [exhausted] = await getNotifications();
      eq(exhausted.attempts, 3);
      match(exhausted.last_error, /Oh Noes!/);
      eq(rejections.length, 0);
      eq(exceptions.length, 0);
    } finally {
      process.off('unhandledRejection', onUnhandledRejection);
      process.off('uncaughtException', onUncaughtException);
    }
  });

  it('should pass an abort signal to handlers', async () => {
    await setup();

    let context;
    filby.subscribe('VAT Rate Changed', (_notification, ctx) => {
      context = ctx;
    });

    filby.startNotifications();

    await until(async () => (await getNotifications())[0].status === 'OK');

    ok(context.signal instanceof AbortSignal);
    eq(context.signal.aborted, false);
  });

  it('should fail a notification when the handler times out', async () => {
    await setup();

    const other = new TestFilby({ ...config, notifications: { ...config.notifications, handlerTimeout: '100ms' } });
    const signals = [];
    other.subscribe('VAT Rate Changed', (_notification, { signal }) => {
      signals.push(signal);
      return new Promise(() => {});
    });

    const checkpoint = await getDatabaseTime();
    try {
      const firstFailure = once(other, TestFilby.NOTIFICATION_ERROR);
      other.startNotifications();
      await firstFailure;
      await other.stopNotifications();

      const notifications = await getNotifications();
      eq(notifications[0].status, 'PENDING');
      eq(notifications[0].attempts, 1);
      ok(notifications[0].last_attempted >= checkpoint);
      match(notifications[0].last_error, /timed out after 100ms/);
      eq(signals.length, 1);
      eq(signals[0].aborted, true);
      match(signals[0].reason.message, /timed out after 100ms/);

      const secondFailure = once(other, TestFilby.NOTIFICATION_ERROR);
      other.startNotifications();
      await secondFailure;
      await other.stopNotifications();

      eq((await getNotifications())[0].attempts, 2);
      eq(signals.length, 2);
      match(signals[1].reason.message, /timed out after 100ms/);
    } finally {
      await other.stop();
    }
  });

  it('should emit an event when the last notification attempt times out', async () => {
    await setup();

    const other = new TestFilby({ ...config, notifications: { ...config.notifications, handlerTimeout: '100ms' } });
    other.subscribe('VAT Rate Changed', () => new Promise(() => {}));

    try {
      const exhausted = once(other, TestFilby.HOOK_MAX_ATTEMPTS_EXHAUSTED);
      other.startNotifications();
      const { error, notification } = await exhausted;

      match(error.message, /timed out after 100ms/);
      eq(notification.attempts, 3);
    } finally {
      await other.stop();
    }
  });

  it('should abort inflight deliveries when stopping', async () => {
    await setup();

    const entered = Promise.withResolvers();
    let signal;
    filby.subscribe('VAT Rate Changed', (_notification, ctx) => {
      signal = ctx.signal;
      entered.resolve();
      return new Promise(() => {});
    });

    filby.startNotifications();
    await entered.promise;
    await filby.stopNotifications();

    eq(signal.aborted, true);
    const notifications = await getNotifications();
    eq(notifications[0].status, 'PENDING');
    eq(notifications[0].attempts, 1);
    match(notifications[0].last_error, /stopped/);
  });

  it('should unsubscribe interested parties', async () => {
    await setup();

    let called = false;
    function fail() {
      called = true;
    }

    filby.subscribe('VAT Rate Changed', fail);
    filby.unsubscribe('VAT Rate Changed', fail);

    filby.startNotifications();

    await until(async () => (await getNotifications())[0].attempts > 0);

    eq(called, false);
  });

  it('should unsubscribe all interested parties from an event when no handler is specified', async () => {
    await setup();

    let calledFirst = false;
    let calledSecond = false;
    function first() {
      calledFirst = true;
    }
    function second() {
      calledSecond = true;
    }

    filby.subscribe('VAT Rate Changed', first);
    filby.subscribe('VAT Rate Changed', second);
    filby.unsubscribe('VAT Rate Changed');

    filby.startNotifications();

    await until(async () => (await getNotifications())[0].attempts > 0);

    eq(calledFirst, false);
    eq(calledSecond, false);
  });

  it('should unsubscribe all interested parties from only the named event', async () => {
    await setup();

    let called = false;
    function fail() {
      called = true;
    }

    filby.subscribe('VAT Rate Changed', fail);
    const notificationError = once(filby, TestFilby.NOTIFICATION_ERROR);
    filby.unsubscribeAll('VAT Rate Changed');

    filby.startNotifications();

    const { error } = await notificationError;

    eq(error.message, "No subscribers for hook 'VAT Rate Changed'");
    eq(called, false);
  });

  it('should ignore startNotifications when already polling', async () => {
    await filby.startNotifications();
    await filby.startNotifications();

    eq(schedulers.length, 1);
  });

  it('should stop polling after startNotifications was called twice', async () => {
    await filby.startNotifications();
    await filby.startNotifications();
    await filby.stopNotifications();

    deq(schedulers.map((scheduler) => scheduler.status('filby')), ['stopped']);
  });

  it('should start polling again after stopNotifications', async () => {
    await setup();

    const vatDelivered = once(filby, 'VAT Rate Changed');
    await filby.startNotifications();
    await vatDelivered;
    await filby.stopNotifications();

    const cgtDelivered = once(filby, 'CGT Rate Changed');
    await filby.withTransaction(async (tx) => {
      await tx.query(`INSERT INTO fby_notification (hook_id, projection_name, projection_version) VALUES
        (2, 'CGT Rates', 1)`);
    });
    await filby.startNotifications();
    await cgtDelivered;

    eq(schedulers.length, 2);
  });

  it('should report that notifications have not started', async () => {
    const other = new TestFilby(config);
    try {
      const status = await other.getNotificationStatus();

      eq(status.started, false);
      eq(status.poller, undefined);
      eq(status.lastSuccessfulPollAt, undefined);
      eq(status.failuresSinceLastSuccess, 0);
      eq(status.lastError, undefined);
    } finally {
      await other.stop();
    }
  });

  it('should report the poller status once notifications have started', async () => {
    await filby.startNotifications();

    const status = await filby.getNotificationStatus();

    eq(status.started, true);
    ok(['idle', 'running'].includes(status.poller));
  });

  it('should report the last successful poll', async () => {
    const other = new TestFilby(config);
    try {
      const checkpoint = Date.now();
      await other.startNotifications();

      await until(async () => (await other.getNotificationStatus()).lastSuccessfulPollAt);

      const status = await other.getNotificationStatus();
      ok(status.lastSuccessfulPollAt >= checkpoint);
      eq(status.failuresSinceLastSuccess, 0);
      eq(status.lastError, undefined);
    } finally {
      await other.stop();
    }
  });

  it('should report polling failures', async () => {
    await setup();

    await filby.withTransaction((tx) => tx.query('ALTER TABLE fby_notification RENAME TO fby_notification_hidden'));
    const failed = once(filby, TestFilby.NOTIFICATION_ERROR);
    const checkpoint = Date.now();
    try {
      filby.startNotifications();
      await failed;
      await filby.stopNotifications();
    } finally {
      await filby.withTransaction((tx) => tx.query('ALTER TABLE fby_notification_hidden RENAME TO fby_notification'));
    }

    const status = await filby.getNotificationStatus();
    eq(status.started, false);
    eq(status.poller, undefined);
    eq(status.failuresSinceLastSuccess, 1);
    ok(status.lastError.at >= checkpoint);
    match(status.lastError.message, /fby_notification/);
  });

  it('should reset the failure count when polling succeeds again', async () => {
    await setup();

    await filby.withTransaction((tx) => tx.query('ALTER TABLE fby_notification RENAME TO fby_notification_hidden'));
    const failed = once(filby, TestFilby.NOTIFICATION_ERROR);
    try {
      filby.startNotifications();
      await failed;
    } finally {
      await filby.withTransaction((tx) => tx.query('ALTER TABLE fby_notification_hidden RENAME TO fby_notification'));
    }

    await until(async () => (await filby.getNotificationStatus()).failuresSinceLastSuccess === 0);

    const status = await filby.getNotificationStatus();
    ok(status.lastSuccessfulPollAt);
    match(status.lastError.message, /fby_notification/);
  });

  it('should count pending, overdue and exhausted notifications', async () => {
    await setup();
    await filby.withTransaction(async (tx) => {
      await tx.query(`INSERT INTO fby_notification (hook_id, projection_name, projection_version, scheduled_for, attempts, status) VALUES
        (2, 'CGT Rates', 1, now() + INTERVAL '1 hour', 0, 'PENDING'),
        (1, 'CGT Rates', 1, now() - INTERVAL '1 hour', 3, 'PENDING'),
        (2, 'CGT Rates', 1, now() - INTERVAL '1 hour', 1, 'OK')`);
    });

    const status = await filby.getNotificationStatus();

    eq(status.pending, 3);
    eq(status.overdue, 1);
    eq(status.exhausted, 1);
  });

  it('should count a notification whose last attempt has failed as exhausted and not overdue', async () => {
    await setup();

    const other = new TestFilby({ ...config, notifications: { ...config.notifications, maxAttempts: 1, maxRescheduleDelay: '1h' } });
    other.subscribe('VAT Rate Changed', () => {
      throw new Error('Oh Noes!');
    });

    try {
      const exhausted = once(other, TestFilby.HOOK_MAX_ATTEMPTS_EXHAUSTED);
      other.startNotifications();
      await exhausted;
      await other.stopNotifications();

      const status = await other.getNotificationStatus();
      eq(status.pending, 1);
      eq(status.overdue, 0);
      eq(status.exhausted, 1);
    } finally {
      await other.stop();
    }
  });

  it('should not count an exhausted notification as overdue after its scheduled time has passed', async () => {
    await setup();
    await filby.withTransaction((tx) => tx.query("UPDATE fby_notification SET attempts = 3, scheduled_for = now() - INTERVAL '1 hour'"));

    const status = await filby.getNotificationStatus();

    eq(status.pending, 1);
    eq(status.overdue, 0);
    eq(status.exhausted, 1);
  });

  it('should count a late notification that will be retried as overdue and not exhausted', async () => {
    await setup();
    await filby.withTransaction((tx) => tx.query("UPDATE fby_notification SET attempts = 2, scheduled_for = now() - INTERVAL '1 hour'"));

    const status = await filby.getNotificationStatus();

    eq(status.pending, 1);
    eq(status.overdue, 1);
    eq(status.exhausted, 0);
  });

  it('should throw when the notification status cannot be read', async () => {
    await filby.withTransaction((tx) => tx.query('ALTER TABLE fby_notification RENAME TO fby_notification_hidden'));
    try {
      await rejects(() => filby.getNotificationStatus(), /fby_notification/);
    } finally {
      await filby.withTransaction((tx) => tx.query('ALTER TABLE fby_notification_hidden RENAME TO fby_notification'));
    }
  });

  it('should deliver a notification to only one of several instances polling concurrently', async () => {
    await setup();

    const other = new TestFilby(config);
    const deliveries = [];
    const entered = Promise.withResolvers();
    const released = Promise.withResolvers();
    const handler = async (notification) => {
      deliveries.push(notification);
      entered.resolve();
      await released.promise;
    };

    try {
      filby.subscribe('VAT Rate Changed', handler);
      other.subscribe('VAT Rate Changed', handler);

      filby.startNotifications();
      await entered.promise;

      let polls = 0;
      other.startNotifications();
      schedulers[1].on('end', () => polls++);
      await until(() => polls > 0);

      released.resolve();
      await until(async () => (await getNotifications())[0].status === 'OK');

      eq(deliveries.length, 1);
      eq((await getNotifications()).length, 1);
    } finally {
      released.resolve();
      await other.stop();
    }
  });
  it('should emit an event when polling fails and keep polling', async () => {
    await setup();

    const rejections = [];
    const onUnhandledRejection = (err) => rejections.push(err);
    process.on('unhandledRejection', onUnhandledRejection);
    try {
      await filby.withTransaction((tx) => tx.query('ALTER TABLE fby_notification RENAME TO fby_notification_hidden'));
      const failed = once(filby, TestFilby.NOTIFICATION_ERROR);
      let error;
      try {
        filby.startNotifications();
        ({ error } = await failed);
      } finally {
        await filby.withTransaction((tx) => tx.query('ALTER TABLE fby_notification_hidden RENAME TO fby_notification'));
      }

      eq(error.code, '42P01');
      match(error.message, /fby_notification/);

      const cgtDelivered = once(filby, 'CGT Rate Changed');
      await filby.withTransaction(async (tx) => {
        await tx.query(`INSERT INTO fby_notification (hook_id, projection_name, projection_version) VALUES
          (2, 'CGT Rates', 1)`);
      });
      await cgtDelivered;

      eq(rejections.length, 0);
    } finally {
      process.off('unhandledRejection', onUnhandledRejection);
    }
  });

  it('should keep polling when a polling error handler throws', async () => {
    await setup();

    const rejections = [];
    const onUnhandledRejection = (err) => rejections.push(err);
    process.on('unhandledRejection', onUnhandledRejection);
    try {
      await filby.withTransaction((tx) => tx.query('ALTER TABLE fby_notification RENAME TO fby_notification_hidden'));
      const failed = once(filby, TestFilby.NOTIFICATION_ERROR);
      filby.subscribe(TestFilby.NOTIFICATION_ERROR, () => {
        throw new Error('Oh Noes!');
      });
      try {
        filby.startNotifications();
        await failed;
      } finally {
        await filby.withTransaction((tx) => tx.query('ALTER TABLE fby_notification_hidden RENAME TO fby_notification'));
      }

      const cgtDelivered = once(filby, 'CGT Rate Changed');
      await filby.withTransaction(async (tx) => {
        await tx.query(`INSERT INTO fby_notification (hook_id, projection_name, projection_version) VALUES
          (2, 'CGT Rates', 1)`);
      });
      await cgtDelivered;

      eq(rejections.length, 0);
    } finally {
      process.off('unhandledRejection', onUnhandledRejection);
    }
  });

  it('should report pool errors as notification errors', async () => {
    const { rows: [{ pg_backend_pid: pid }] } = await filby.withTransaction((tx) => tx.query('SELECT pg_backend_pid()'));
    const failed = once(filby, TestFilby.NOTIFICATION_ERROR);

    const client = new Client(filby.config.database);
    await client.connect();
    try {
      await client.query('SELECT pg_terminate_backend($1)', [pid]);
    } finally {
      await client.end();
    }

    const { error } = await failed;
    eq(error.message, 'terminating connection due to administrator command');
  });

  it('should count the attempt and record the error when a handler throws undefined', async () => {
    await setup();

    filby.subscribe('VAT Rate Changed', () => {
      throw undefined;
    });

    const exhausted = once(filby, TestFilby.HOOK_MAX_ATTEMPTS_EXHAUSTED);
    filby.startNotifications();

    let first;
    await until(async () => {
      [first] = await getNotifications();
      return first.attempts >= 1 && first.status === 'PENDING';
    });
    eq(first.last_error, 'undefined');
    ok(first.scheduled_for > first.last_attempted);

    const { error, notification } = await exhausted;
    eq(error, undefined);
    eq(notification.attempts, 3);
    eq((await getNotifications())[0].attempts, 3);
  });

  it('should count the attempt and record the error when a handler throws null', async () => {
    await setup();

    filby.subscribe('VAT Rate Changed', () => {
      throw null;
    });

    filby.startNotifications();

    await until(async () => {
      const [notification] = await getNotifications();
      return notification.attempts === 3 && notification.status === 'PENDING';
    });
    const [notification] = await getNotifications();
    eq(notification.status, 'PENDING');
    eq(notification.last_error, 'null');
  });

  it('should count the attempt before running the handlers', async () => {
    await setup();

    const observed = Promise.withResolvers();
    filby.subscribe('VAT Rate Changed', async () => {
      observed.resolve((await getNotifications())[0]);
    });

    filby.startNotifications();
    const notification = await observed.promise;

    eq(notification.status, 'CLAIMED');
    eq(notification.attempts, 1);
    ok(notification.last_attempted);
    await until(async () => (await getNotifications())[0].status === 'OK');
    eq((await getNotifications())[0].attempts, 1);
  });

  it('should record the failure before emitting an event for the last attempt', async () => {
    await setup();

    filby.subscribe('VAT Rate Changed', () => {
      throw new Error('Oh Noes!');
    });

    const recorded = Promise.withResolvers();
    filby.subscribe(TestFilby.HOOK_MAX_ATTEMPTS_EXHAUSTED, () => {
      getNotifications().then(recorded.resolve, recorded.reject);
    });

    filby.startNotifications();
    const [notification] = await recorded.promise;

    eq(notification.status, 'PENDING');
    eq(notification.attempts, 3);
    match(notification.last_error, /Oh Noes!/);
  });

  it('should release an expired claim and redeliver the notification', async () => {
    await setup();
    await filby.withTransaction((tx) => tx.query("UPDATE fby_notification SET status = 'CLAIMED', attempts = 1, last_attempted = now() - INTERVAL '1 hour'"));

    const notified = once(filby, 'VAT Rate Changed');
    filby.startNotifications();
    const notification = await notified;

    eq(notification.attempts, 2);
    await until(async () => (await getNotifications())[0].status === 'OK');
    eq((await getNotifications())[0].attempts, 2);
  });

  it('should exhaust a notification whose claims keep expiring', async () => {
    await setup();
    await filby.withTransaction((tx) => tx.query("UPDATE fby_notification SET status = 'CLAIMED', attempts = 3, last_attempted = now() - INTERVAL '1 hour'"));

    let deliveries = 0;
    filby.subscribe('VAT Rate Changed', () => {
      deliveries++;
    });

    filby.startNotifications();

    await until(async () => (await getNotifications())[0].status === 'PENDING');
    const [notification] = await getNotifications();
    eq(notification.attempts, 3);
    eq(notification.last_error, 'Delivery did not complete within 35000ms');
    eq(deliveries, 0);

    const status = await filby.getNotificationStatus();
    eq(status.claimed, 0);
    eq(status.exhausted, 1);
  });

  it('should not release a claim that has not expired', async () => {
    await setup();
    await filby.withTransaction((tx) => tx.query("UPDATE fby_notification SET status = 'CLAIMED', attempts = 1, last_attempted = now() - INTERVAL '30 seconds'"));

    let deliveries = 0;
    filby.subscribe('VAT Rate Changed', () => {
      deliveries++;
    });

    const since = Date.now();
    filby.startNotifications();
    await pollCompleted(since);

    const [notification] = await getNotifications();
    eq(notification.status, 'CLAIMED');
    eq(notification.attempts, 1);
    eq(deliveries, 0);
  });

  it('should delete an expired claim when a newer notification is pending for the same hook and projection', async () => {
    await setup();
    const { rows: [pending] } = await filby.withTransaction(async (tx) => {
      await tx.query("UPDATE fby_notification SET status = 'CLAIMED', attempts = 1, last_attempted = now() - INTERVAL '1 hour'");
      return tx.query(`INSERT INTO fby_notification (hook_id, projection_name, projection_version) VALUES
        (1, 'VAT Rates', 1) RETURNING id`);
    });

    const notified = once(filby, 'VAT Rate Changed');
    filby.startNotifications();
    const notification = await notified;

    eq(notification.id, pending.id);
    eq(notification.attempts, 1);
    await until(async () => (await getNotifications())[0]?.status === 'OK');
    const notifications = await getNotifications();
    eq(notifications.length, 1);
    eq(notifications[0].id, pending.id);
  });

  it('should deliver a change set added while the handlers run after the running delivery passes', async () => {
    await setup();

    const entered = Promise.withResolvers();
    const released = Promise.withResolvers();
    const deliveries = [];
    filby.subscribe('VAT Rate Changed', async (notification) => {
      deliveries.push(notification);
      if (deliveries.length > 1) return;
      entered.resolve();
      await released.promise;
    });

    filby.startNotifications();
    await entered.promise;
    await filby.withTransaction((tx) => tx.query("SELECT fby_schedule_notification(1, 'VAT Rates', 1)"));

    const during = await getNotifications();
    deq(during.map(({ status, attempts }) => ({ status, attempts })), [
      { status: 'CLAIMED', attempts: 1 },
      { status: 'PENDING', attempts: 0 },
    ]);

    released.resolve();
    await until(async () => {
      const notifications = await getNotifications();
      return deliveries.length === 2 && notifications.length === 1 && notifications[0].status === 'OK';
    });

    eq(deliveries[1].id, during[1].id);
    eq(deliveries[1].attempts, 1);
    const notifications = await getNotifications();
    eq(notifications.length, 1);
    eq(notifications[0].id, during[1].id);
  });

  it('should deliver a change set added while the handlers run after the running delivery fails', async () => {
    await setup();

    const entered = Promise.withResolvers();
    const released = Promise.withResolvers();
    const deliveries = [];
    filby.subscribe('VAT Rate Changed', async (notification) => {
      deliveries.push(notification);
      if (deliveries.length > 1) return;
      entered.resolve();
      await released.promise;
      throw new Error('Oh Noes!');
    });

    filby.startNotifications();
    await entered.promise;
    await filby.withTransaction((tx) => tx.query("SELECT fby_schedule_notification(1, 'VAT Rates', 1)"));
    const [claimed, pending] = await getNotifications();
    eq(claimed.status, 'CLAIMED');
    eq(pending.status, 'PENDING');

    released.resolve();
    await until(async () => {
      const notifications = await getNotifications();
      return deliveries.length === 2 && notifications.length === 1 && notifications[0].status === 'OK';
    });

    eq(deliveries[1].id, pending.id);
    eq(deliveries[1].attempts, 1);
    const notifications = await getNotifications();
    eq(notifications.length, 1);
    eq(notifications[0].id, pending.id);
  });

  it('should not claim a notification while another for the same hook and projection is being delivered', async () => {
    await setup();
    await filby.withTransaction(async (tx) => {
      await tx.query("UPDATE fby_notification SET status = 'CLAIMED', attempts = 1, last_attempted = now()");
      await tx.query(`INSERT INTO fby_notification (hook_id, projection_name, projection_version) VALUES
        (1, 'VAT Rates', 1)`);
    });

    let deliveries = 0;
    filby.subscribe('VAT Rate Changed', () => {
      deliveries++;
    });

    const since = Date.now();
    filby.startNotifications();
    await pollCompleted(since);

    const notifications = await getNotifications();
    deq(notifications.map(({ status, attempts }) => ({ status, attempts })), [
      { status: 'CLAIMED', attempts: 1 },
      { status: 'PENDING', attempts: 0 },
    ]);
    eq(deliveries, 0);
  });

  it('should claim a commencement notification while another commencement for the same hook and projection is being delivered', async () => {
    await setup();
    const { rows: [pending] } = await filby.withTransaction(async (tx) => {
      await tx.query('DELETE FROM fby_notification');
      await tx.query(`INSERT INTO fby_hook (id, name, event, projection_id) VALUES
        (3, 'VAT Rate Commenced', 'COMMENCE_CHANGE_SET', 1)`);
      await tx.query(`INSERT INTO fby_notification (hook_id, projection_name, projection_version, scheduled_for, status, attempts, last_attempted) VALUES
        (3, 'VAT Rates', 1, now() - INTERVAL '2 minutes', 'CLAIMED', 1, now())`);
      return tx.query(`INSERT INTO fby_notification (hook_id, projection_name, projection_version, scheduled_for) VALUES
        (3, 'VAT Rates', 1, now() - INTERVAL '1 minute') RETURNING id`);
    });

    const notified = once(filby, 'VAT Rate Commenced');
    filby.startNotifications();
    const notification = await notified;

    eq(notification.id, pending.id);
  });

  it('should claim due notifications in scheduled order, then in insertion order', async () => {
    await setup();
    await filby.withTransaction(async (tx) => {
      await tx.query('DELETE FROM fby_notification');
      await tx.query(`INSERT INTO fby_hook (id, name, event) VALUES
        (3, 'Rate Changed', 'ADD_CHANGE_SET')`);
      await tx.query(`INSERT INTO fby_notification (hook_id, projection_name, projection_version, scheduled_for) VALUES
        (3, 'A', 1, '2020-01-01T00:00:03Z'),
        (3, 'B', 1, '2020-01-01T00:00:01Z'),
        (3, 'C', 1, '2020-01-01T00:00:02Z'),
        (3, 'D', 1, '2020-01-01T00:00:01Z')`);
    });

    const names = [];
    filby.subscribe('Rate Changed', (notification) => {
      names.push(notification.projection.name);
    });

    filby.startNotifications();
    await until(() => names.length === 4);

    deq(names, ['B', 'D', 'C', 'A']);
  });

  it('should count claimed notifications separately', async () => {
    await setup();
    await filby.withTransaction(async (tx) => {
      await tx.query(`INSERT INTO fby_notification (hook_id, projection_name, projection_version, scheduled_for, attempts, status, last_attempted) VALUES
        (2, 'CGT Rates', 1, now() - INTERVAL '1 hour', 3, 'CLAIMED', now())`);
    });

    const status = await filby.getNotificationStatus();

    eq(status.claimed, 1);
    eq(status.pending, 1);
    eq(status.overdue, 1);
    eq(status.exhausted, 0);
  });
});
