import fs from 'node:fs/promises';
import path from 'node:path';
import { ok, strictEqual as eq } from 'node:assert';
import { describe, it, before, beforeEach, after, afterEach } from 'node:test';
import { Client } from 'pg';

import TestFilby from './TestFilby.js';
import { until, reportNotifications } from './until.js';

const config = {
  notifications: {
    initialDelay: '0ms',
    interval: '100ms',
    maxAttempts: 3,
    maxRescheduleDelay: '100ms',
  },
  nukeCustomObjects: async (tx) => {
    await tx.query('DROP FUNCTION IF EXISTS get_vat_rates_v1');
    await tx.query('DROP TABLE IF EXISTS vat_rate_v1');
    await tx.query('DROP FUNCTION IF EXISTS get_vat_rate_v1_aggregate');
  },
};

const VAT_RATES = `
- operation: ADD_ENTITY
  name: VAT Rate
  version: 1
  fields:
    - name: type
      type: TEXT
    - name: rate
      type: NUMERIC
      json: string
  identified_by:
    - type
- operation: ADD_PROJECTION
  name: VAT Rates
  version: 1
  dependencies:
    - entity: VAT Rate
      version: 1
  query: SELECT type, rate FROM get_vat_rate_v1_aggregate(fby_change_set_id) ORDER BY type
`;

const ADD_VAT_RATES = `
- operation: ADD_HOOK
  name: VAT Rates Changed
  event: ADD_CHANGE_SET
  projection: VAT Rates
  version: 1
`;

describe('Migration Lock', () => {

  let filby;

  before(async () => {
    filby = new TestFilby(config);
    reportNotifications(filby);
    await filby.reset();
  });

  beforeEach(async () => {
    filby.unsubscribeAll();
    await filby.wipe();
  });

  afterEach(async () => {
    filby.unsubscribeAll();
    await filby.stopNotifications();
  });

  after(async () => {
    await filby.stop();
  });

  async function getNotifications(hookName) {
    const { rows } = await filby.withTransaction((tx) => tx.query(`
      SELECT n.*
      FROM fby_notification n
      INNER JOIN fby_hook h ON h.id = n.hook_id
      WHERE h.name = $1
      ORDER BY n.id`, [hookName]));
    return rows;
  }

  async function getLastSuccessfulPollAt() {
    const { lastSuccessfulPollAt } = await filby.getNotificationStatus();
    return lastSuccessfulPollAt?.getTime() ?? 0;
  }

  it('should not deliver notifications while a migration holds the lock', async (t) => {
    await filby.applyYaml(t.name, VAT_RATES, ADD_VAT_RATES, changeSet('2020 VAT Rates', '2020-04-05T00:00:00.000Z'));

    let deliveries = 0;
    filby.subscribe('VAT Rates Changed', () => {
      deliveries++;
    });

    const client = new Client(filby.config.database);
    await client.connect();
    try {
      await client.query('SELECT pg_advisory_lock($1)', [TestFilby.MIGRATION_LOCK_KEY]);
      const lockedAt = Date.now();

      filby.startNotifications();
      await until(async () => (await getLastSuccessfulPollAt()) > lockedAt);
      const firstTickAt = await getLastSuccessfulPollAt();
      await until(async () => (await getLastSuccessfulPollAt()) > firstTickAt);

      eq(deliveries, 0);
      const [notification] = await getNotifications('VAT Rates Changed');
      eq(notification.status, 'PENDING');
      eq(notification.attempts, 0);
      eq(notification.last_attempted, null);

      await client.query('SELECT pg_advisory_unlock($1)', [TestFilby.MIGRATION_LOCK_KEY]);
    } finally {
      await client.end();
    }

    await until(async () => (await getNotifications('VAT Rates Changed'))[0].status === 'OK');
    eq(deliveries, 1);
  });

  it('should migrate during an in-flight delivery and then deliver a fresh notification', async () => {
    await filby.applyYaml('setup', VAT_RATES, ADD_VAT_RATES, changeSet('2020 VAT Rates', '2020-04-05T00:00:00.000Z'));

    let deliveries = 0;
    let completeDelivery;
    const inFlight = new Promise((resolve) => {
      completeDelivery = resolve;
    });
    filby.subscribe('VAT Rates Changed', () => {
      deliveries++;
      if (deliveries === 1) return inFlight;
    });

    filby.startNotifications();
    await until(() => deliveries === 1);

    await fs.unlink(path.join(path.resolve(filby.config.migrations[0]), '001.setup.yaml'));
    await filby.applyYaml('add 2021 vat rates', changeSet('2021 VAT Rates', '2021-04-05T00:00:00.000Z'));

    const [original, fresh] = await getNotifications('VAT Rates Changed');
    eq(original.status, 'CLAIMED');
    eq(original.attempts, 1);
    eq(fresh.status, 'PENDING');
    eq(fresh.attempts, 0);
    ok(fresh.id > original.id);

    completeDelivery();
    await until(async () => {
      const notifications = await getNotifications('VAT Rates Changed');
      return notifications.length === 1 && notifications[0].status === 'OK';
    });

    const notifications = await getNotifications('VAT Rates Changed');
    eq(deliveries, 2);
    eq(notifications[0].id, fresh.id);
    eq(notifications[0].attempts, 1);
  });
});

function changeSet(description, effective) {
  return `
- operation: ADD_CHANGE_SET
  description: ${description}
  effective: ${effective}
  frames:
    - entity: VAT Rate
      version: 1
      action: SET
      data:
        - type: standard
          rate: 0.2
`;
}
