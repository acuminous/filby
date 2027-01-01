import { ok, strictEqual as eq, deepStrictEqual as deq, notStrictEqual as neq } from 'node:assert';
import { describe, it, before, after } from 'node:test';
import { Client } from 'pg';

import TestFilby from './TestFilby.js';
import { until, once } from './until.js';

const APPLICATION = 'fby_session_settings';
const STYLES = ['datestyle=German,DMY', 'datestyle=SQL,MDY', 'datestyle=Postgres,DMY', 'intervalstyle=sql_standard', 'intervalstyle=iso_8601', 'intervalstyle=postgres_verbose'];

const config = {
  notifications: {
    initialDelay: '0ms',
    interval: '100ms',
  },
  nukeCustomObjects: async (tx) => {
    await tx.query('DROP FUNCTION IF EXISTS get_openings_v1');
    await tx.query('DROP TABLE IF EXISTS opening_v1');
    await tx.query('DROP FUNCTION IF EXISTS get_opening_v1_aggregate');
  },
};

const ADD_OPENINGS = `
- operation: ADD_ENTITY
  name: Opening
  version: 1
  fields:
    - name: code
      type: TEXT
    - name: opens
      type: DATE
    - name: starts
      type: TIMESTAMP
    - name: recorded
      type: TIMESTAMP WITH TIME ZONE
    - name: lasts
      type: INTERVAL
  identified_by:
    - code
- operation: ADD_PROJECTION
  name: Openings
  version: 1
  root: Opening@1
- operation: ADD_HOOK
  name: Openings Changed
  event: ADD_CHANGE_SET
  projection: Openings
  version: 1
- operation: ADD_CHANGE_SET
  description: First opening
  effective: 2026-02-03T00:00:00Z
  frames:
    - entity: Opening
      version: 1
      action: POST
      data:
        - code: A
          opens: 2026-02-03
          starts: 2026-02-03T04:05:06
          recorded: 2026-02-03T04:05:06Z
          lasts: 1 year 2 months 3 days 04:05:06
`;

describe('Session Settings', () => {

  let filby;

  function start(style) {
    return async () => {
      filby = new TestFilby({ ...config, database: { user: 'fby_test', password: 'fby_test', options: `-c ${style} -c application_name=${APPLICATION}` } });
      await filby.reset();
      await filby.applyYaml('openings', ADD_OPENINGS);
    };
  }

  async function stop() {
    await filby.stopNotifications();
    await filby.wipe();
    await filby.stop();
  }

  async function query(text) {
    const { rows } = await filby.withTransaction((tx) => tx.query(text));
    return rows[0];
  }

  async function dropConnections() {
    const client = new Client({ user: 'fby_test', password: 'fby_test' });
    await client.connect();
    try {
      await client.query('SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = current_database() AND application_name = $1', [APPLICATION]);
    } finally {
      await client.end();
    }
  }

  for (const style of STYLES) {
    describe(`with ${style}`, () => {

      before(start(style));

      after(stop);

      it('should read when a change set takes effect and was last modified', async () => {
        const projection = await filby.getProjection('Openings', 1);
        const changeSet = await filby.getChangeSetInForce({ projection });

        eq(changeSet.effective.toISOString(), '2026-02-03T00:00:00.000Z');
        ok(Math.abs(Date.now() - changeSet.lastModified.getTime()) < 60000, `Last modified ${changeSet.lastModified.toISOString()}`);
      });

      it('should read date, timestamp and interval fields', async () => {
        const projection = await filby.getProjection('Openings', 1);
        const changeSet = await filby.getChangeSetInForce({ projection });
        const { documents } = await filby.getDocuments(projection, changeSet.id);

        deq(JSON.parse(JSON.stringify(documents)), [{
          code: 'A',
          opens: '2026-02-03',
          starts: '2026-02-03T04:05:06',
          recorded: '2026-02-03T04:05:06.000Z',
          lasts: { years: 1, months: 2, days: 3, hours: 4, minutes: 5, seconds: 6 },
        }]);
      });

      it('should deliver a notification', async () => {
        const notified = once(filby, 'Openings Changed');
        filby.startNotifications();
        const notification = await notified;
        await filby.stopNotifications();

        deq(notification.hook, { name: 'Openings Changed', event: 'ADD_CHANGE_SET' });
      });

      it('should leave the options of the connection in force', async () => {
        const { application } = await query("SELECT current_setting('application_name') AS application");

        eq(application, APPLICATION);
      });

      it('should set the styles of a connection that replaces a dropped one', async () => {
        const { pid: dropped } = await query('SELECT pg_backend_pid() AS pid');
        await dropConnections();

        let replacement;
        await until(async () => {
          replacement = await query("SELECT pg_backend_pid() AS pid, current_setting('datestyle') AS dates, current_setting('intervalstyle') AS intervals").catch(() => undefined);
          return replacement !== undefined;
        });

        neq(replacement.pid, dropped);
        eq(replacement.dates.split(', ')[0], 'ISO');
        eq(replacement.intervals, 'postgres');
      });
    });
  }

  describe('with datestyle=German,DMY, in SQL run on a connection', () => {

    before(start('datestyle=German,DMY'));

    after(stop);

    it('should read a date written day first as the session orders it', async () => {
      const { written, styles } = await query("SELECT '01.02.2026'::DATE AS written, current_setting('datestyle') AS styles");

      eq(written, '2026-02-01');
      eq(styles, 'ISO, DMY');
    });

    it('should write dates as text in the style the transaction sets, and in no later transaction', async () => {
      const { chosen } = await filby.withTransaction(async (tx) => {
        await tx.query('SET LOCAL datestyle = German');
        const { rows } = await tx.query("SELECT DATE '2026-02-01'::TEXT AS chosen");
        return rows[0];
      });
      const { later } = await query("SELECT DATE '2026-02-01'::TEXT AS later");

      eq(chosen, '01.02.2026');
      eq(later, '2026-02-01');
    });
  });
});
