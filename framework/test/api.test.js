import { ok, strictEqual as eq, deepEqual as deq, rejects } from 'node:assert';
import { describe, it, before, beforeEach, after, afterEach } from 'node:test';

import TestFilby from './TestFilby.js';

const config = {
  nukeCustomObjects: async (tx) => {
    await tx.query('DROP FUNCTION IF EXISTS get_vat_rates_v1');
    await tx.query('DROP TABLE IF EXISTS vat_rate_v1');
    await tx.query('DROP FUNCTION IF EXISTS get_vat_rate_v1_aggregate');
    await tx.query('DROP TYPE IF EXISTS tax_rate_type');
  },
};

describe('API', () => {

  let filby;

  before(async () => {
    filby = new TestFilby(config);
    await filby.reset();
  });

  beforeEach(async () => {
    await filby.wipe();
  });

  afterEach(async () => {
    await filby.stopNotifications();
  });

  after(async () => {
    await filby.stop();
  });

  describe('Projections', () => {

    it('should list projections', async () => {
      await filby.withTransaction(async (tx) => {
        await tx.query(`INSERT INTO fby_projection (id, name, version, function_name) VALUES
          (1, 'VAT Rates', 1, 'get_vat_rates_v1'),
          (2, 'VAT Rates', 2, 'get_vat_rates_v2'),
          (3, 'CGT Rates', 1, 'get_cgt_rates_v1')`);
      });

      const projections = await filby.getProjections();
      eq(projections.length, 3);
      deq(projections[0], { id: 3, name: 'CGT Rates', version: 1, key: 'CGT Rates v1' });
      deq(projections[1], { id: 1, name: 'VAT Rates', version: 1, key: 'VAT Rates v1' });
      deq(projections[2], { id: 2, name: 'VAT Rates', version: 2, key: 'VAT Rates v2' });
    });

    it('should get projection by name and version', async () => {
      await filby.withTransaction(async (tx) => {
        await tx.query(`INSERT INTO fby_projection (id, name, version, function_name) VALUES
          (1, 'VAT Rates', 1, 'get_vat_rates_v1'),
          (2, 'VAT Rates', 2, 'get_vat_rates_v2'),
          (3, 'CGT Rates', 1, 'get_cgt_rates_v1')`);
      });

      const projection = await filby.getProjection('VAT Rates', 2);
      deq(projection, { id: 2, name: 'VAT Rates', version: 2, key: 'VAT Rates v2' });
    });
  });

  describe('Change Sets', () => {

    it('should yield current change set for the given projection', async () => {
      const currentYear = new Date().getFullYear();
      const previousYear = currentYear - 1;
      const nextYear = currentYear + 1;

      await filby.withTransaction(async (tx) => {
        await tx.query(`INSERT INTO fby_projection (id, name, version, function_name) VALUES
            (1, 'VAT Rates', 1, 'get_vat_rates_v1'),
            (2, 'CGT Rates', 1, 'get_cgt_rates_v1')`);
        await tx.query(`INSERT INTO fby_entity (id, name, version, table_name, aggregate_function) VALUES
            (1, 'VAT Rate', 1, 'vat_rate_v1', 'get_vat_rate_v1_aggregate'),
            (2, 'CGT Rate', 1, 'cgt_rate_v1', 'get_cgt_rate_v1_aggregate')
          `);
        await tx.query(`INSERT INTO fby_projection_entity (projection_id, entity_id) VALUES
            (1, 1),
            (2, 2)`);
        await tx.query(`INSERT INTO fby_change_set (id, effective, description) VALUES
            (1, '${previousYear}-01-05T00:00:00.000Z', '${previousYear} VAT Rates'),
            (2, '${previousYear}-01-05T00:00:00.000Z', '${previousYear} CGT Rates'),
            (3, '${currentYear}-01-05T00:00:00.000Z', '${currentYear} VAT Rates'),
            (4, '${currentYear}-01-05T00:00:00.000Z', '${currentYear} CGT Rates'),
            (5, '${nextYear}-01-01T00:00:00.000Z', '${nextYear} VAT Rates'),
            (6, '${nextYear}-01-01T00:00:00.000Z', '${nextYear} CGT Rates')`);
        await tx.query(`INSERT INTO fby_data_frame (change_set_id, entity_id, action) VALUES
            (1, 1, 'SET'),
            (2, 2, 'SET'),
            (3, 1, 'SET'),
            (4, 2, 'SET'),
            (5, 1, 'SET'),
            (6, 2, 'SET')`);
      });

      const projection = await filby.getProjection('VAT Rates', 1);
      const changeSet = await filby.getCurrentChangeSet(projection);
      eq(changeSet.id, 3);
    });

    it('should not assume change sets are in order of effective date', async () => {
      const currentYear = new Date().getFullYear();
      const previousYear = currentYear - 1;
      const nextYear = currentYear + 1;

      await filby.withTransaction(async (tx) => {
        await tx.query(`INSERT INTO fby_projection (id, name, version, function_name) VALUES
            (1, 'VAT Rates', 1, 'get_vat_rates_v1'),
            (2, 'CGT Rates', 1, 'get_cgt_rates_v1')`);
        await tx.query(`INSERT INTO fby_entity (id, name, version, table_name, aggregate_function) VALUES
            (1, 'VAT Rate', 1, 'vat_rate_v1', 'get_vat_rate_v1_aggregate'),
            (2, 'CGT Rate', 1, 'cgt_rate_v1', 'get_cgt_rate_v1_aggregate')
          `);
        await tx.query(`INSERT INTO fby_projection_entity (projection_id, entity_id) VALUES
            (1, 1),
            (2, 2)`);
        await tx.query(`INSERT INTO fby_change_set (id, effective, description) VALUES
            (1, '${nextYear}-01-01T00:00:00.000Z', '${nextYear} CGT Rates'),
            (2, '${nextYear}-01-01T00:00:00.000Z', '${nextYear} VAT Rates'),
            (3, '${currentYear}-01-05T00:00:00.000Z', '${currentYear} CGT Rates'),
            (4, '${currentYear}-01-05T00:00:00.000Z', '${currentYear} VAT Rates'),
            (5, '${previousYear}-01-05T00:00:00.000Z', '${previousYear} CGT Rates'),
            (6, '${previousYear}-01-05T00:00:00.000Z', '${previousYear} VAT Rates')`);
        await tx.query(`INSERT INTO fby_data_frame (change_set_id, entity_id, action) VALUES
            (1, 1, 'SET'),
            (2, 2, 'SET'),
            (3, 1, 'SET'),
            (4, 2, 'SET'),
            (5, 1, 'SET'),
            (6, 2, 'SET')`);
      });

      const projection = await filby.getProjection('VAT Rates', 1);
      const changeSet = await filby.getCurrentChangeSet(projection);
      eq(changeSet.id, 3);
    });

    it('should yield undefined for the given projection when there is no current data', async () => {
      const currentYear = new Date().getFullYear();
      const nextYear = currentYear + 1;

      await filby.withTransaction(async (tx) => {
        await tx.query(`INSERT INTO fby_projection (id, name, version, function_name) VALUES
            (1, 'VAT Rates', 1, 'get_vat_rates_v1'),
            (2, 'CGT Rates', 1, 'get_cgt_rates_v1')`);
        await tx.query(`INSERT INTO fby_entity (id, name, version, table_name, aggregate_function) VALUES
            (1, 'VAT Rate', 1, 'vat_rate_v1', 'get_vat_rate_v1_aggregate'),
            (2, 'CGT Rate', 1, 'cgt_rate_v1', 'get_cgt_rate_v1_aggregate')
          `);
        await tx.query(`INSERT INTO fby_projection_entity (projection_id, entity_id) VALUES
            (1, 1),
            (2, 2)`);
        await tx.query(`INSERT INTO fby_change_set (id, effective, description) VALUES
            (1, '${nextYear}-01-05T00:00:00.000Z', '${nextYear} VAT Rates'),
            (2, '${nextYear}-01-05T00:00:00.000Z', '${nextYear} CGT Rates')`);
        await tx.query(`INSERT INTO fby_data_frame (change_set_id, entity_id, action) VALUES
            (1, 1, 'SET'),
            (2, 2, 'SET')`);
      });

      const projection = await filby.getProjection('VAT Rates', 1);
      const changeSet = await filby.getCurrentChangeSet(projection);
      eq(changeSet, undefined);
    });

    it('should list change sets for the given projection', async () => {
      await filby.withTransaction(async (tx) => {
        await tx.query(`INSERT INTO fby_projection (id, name, version, function_name) VALUES
          (1, 'VAT Rates', 1, 'get_vat_rates_v1'),
          (2, 'CGT Rates', 1, 'get_cgt_rates_v1')`);
        await tx.query(`INSERT INTO fby_entity (id, name, version, table_name, aggregate_function) VALUES
          (1, 'Country', 1, 'country_v1', 'get_country_v1_aggregate'),
          (2, 'VAT Rate', 1, 'vat_rate_v1', 'get_vat_rate_v1_aggregate'),
          (3, 'CGT Rate', 1, 'cgt_rate_v1', 'get_cgt_rate_v1_aggregate')
        `);
        await tx.query(`INSERT INTO fby_projection_entity (projection_id, entity_id) VALUES
          (1, 1),
          (1, 2),
          (2, 1),
          (2, 3)`);
        await tx.query(`INSERT INTO fby_change_set (id, effective, description) VALUES
          (1, '2020-04-05T00:00:00.000Z', 'Countries'),
          (2, '2020-04-05T00:00:00.000Z', '2020 VAT Rates'),
          (3, '2020-04-05T00:00:00.000Z', '2020 CGT Rates'),
          (4, '2021-04-05T00:00:00.000Z', '2021 VAT Rates'),
          (5, '2021-04-05T00:00:00.000Z', '2021 CGT Rates')`);
        await tx.query(`INSERT INTO fby_data_frame (change_set_id, entity_id, action) VALUES
          (1, 1, 'SET'),
          (2, 2, 'SET'),
          (3, 3, 'SET'),
          (4, 2, 'SET'),
          (5, 3, 'SET')`);
      });

      const projection = await filby.getProjection('VAT Rates', 1);
      const changelog = (await filby.getChangeLog(projection)).map(({ id, effective, description }) => ({ id, effective: effective.toISOString(), description }));

      eq(changelog.length, 3);
      deq(changelog[0], { id: 1, effective: '2020-04-05T00:00:00.000Z', description: 'Countries' });
      deq(changelog[1], { id: 2, effective: '2020-04-05T00:00:00.000Z', description: '2020 VAT Rates' });
      deq(changelog[2], { id: 4, effective: '2021-04-05T00:00:00.000Z', description: '2021 VAT Rates' });
    });

    it('should dedupe change sets', async () => {
      await filby.withTransaction(async (tx) => {
        await tx.query(`INSERT INTO fby_projection (id, name, version, function_name) VALUES
          (1, 'VAT Rates', 1, 'get_vat_rates_v1')`);
        await tx.query(`INSERT INTO fby_entity (id, name, version, table_name, aggregate_function) VALUES
          (1, 'Country', 1, 'country_v1', 'get_country_v1_aggregate'),
          (2, 'VAT Rate', 1, 'vat_rate_v1', 'get_vat_rate_v1_aggregate')
        `);
        await tx.query(`INSERT INTO fby_projection_entity (projection_id, entity_id) VALUES
          (1, 1),
          (1, 2)`);
        await tx.query(`INSERT INTO fby_change_set (id, effective, description) VALUES
          (1, '2020-04-05T00:00:00.000Z', 'Everything')`);
        await tx.query(`INSERT INTO fby_data_frame (change_set_id, entity_id, action) VALUES
          (1, 1, 'SET'),
          (1, 2, 'SET'),
          (1, 2, 'SET')`);
      });

      const projection = await filby.getProjection('VAT Rates', 1);
      const changelog = (await filby.getChangeLog(projection)).map(({ id, effective, description }) => ({ id, effective: effective.toISOString(), description }));
      eq(changelog.length, 1);
      deq(changelog[0], { id: 1, effective: '2020-04-05T00:00:00.000Z', description: 'Everything' });
    });

    it('should exclude superseded change sets from the change log', async () => {
      await filby.withTransaction(async (tx) => {
        await tx.query(`INSERT INTO fby_projection (id, name, version, function_name) VALUES
          (1, 'VAT Rates', 1, 'get_vat_rates_v1')`);
        await tx.query(`INSERT INTO fby_entity (id, name, version, table_name, aggregate_function) VALUES
          (1, 'VAT Rate', 1, 'vat_rate_v1', 'get_vat_rate_v1_aggregate')`);
        await tx.query(`INSERT INTO fby_projection_entity (projection_id, entity_id) VALUES
          (1, 1)`);
        await tx.query(`INSERT INTO fby_change_set (id, effective, description) VALUES
          (1, '2021-04-05T00:00:00.000Z', '2021 VAT Rates'),
          (2, '2020-04-05T00:00:00.000Z', '2020 VAT Rates'),
          (3, '2021-04-05T00:00:00.000Z', '2021 VAT Rates')`);
        await tx.query(`INSERT INTO fby_data_frame (change_set_id, entity_id, action) VALUES
          (1, 1, 'SET'),
          (2, 1, 'SET'),
          (3, 1, 'SET')`);
        await tx.query('UPDATE fby_change_set SET superseded_by = 3 WHERE id = 1');
        await tx.query('UPDATE fby_change_set SET reissued_from = 1 WHERE id = 3');
      });

      const projection = await filby.getProjection('VAT Rates', 1);
      const changelog = await filby.getChangeLog(projection);
      deq(changelog.map(({ id }) => id), [2, 3]);

      const superseded = await filby.getChangeSet(1);
      eq(superseded.id, 1);
      eq(superseded.reissuedFrom, undefined);

      const reissued = await filby.getChangeSet(3);
      eq(reissued.reissuedFrom, 1);
      eq(changelog.find(({ id }) => id === 3).reissuedFrom, 1);
    });

    it('should not yield a superseded change set as current', async () => {
      const currentYear = new Date().getFullYear();
      const previousYear = currentYear - 1;
      const nextYear = currentYear + 1;

      await filby.withTransaction(async (tx) => {
        await tx.query(`INSERT INTO fby_projection (id, name, version, function_name) VALUES
          (1, 'VAT Rates', 1, 'get_vat_rates_v1')`);
        await tx.query(`INSERT INTO fby_entity (id, name, version, table_name, aggregate_function) VALUES
          (1, 'VAT Rate', 1, 'vat_rate_v1', 'get_vat_rate_v1_aggregate')`);
        await tx.query(`INSERT INTO fby_projection_entity (projection_id, entity_id) VALUES
          (1, 1)`);
        await tx.query(`INSERT INTO fby_change_set (id, effective, description) VALUES
          (1, '${previousYear}-01-01T00:00:00.000Z', 'January VAT Rates'),
          (2, '${previousYear}-06-01T00:00:00.000Z', 'June VAT Rates'),
          (3, '${nextYear}-01-01T00:00:00.000Z', 'Next Year VAT Rates')`);
        await tx.query(`INSERT INTO fby_data_frame (change_set_id, entity_id, action) VALUES
          (1, 1, 'SET'),
          (2, 1, 'SET'),
          (3, 1, 'SET')`);
        await tx.query('UPDATE fby_change_set SET superseded_by = 3 WHERE id = 2');
      });

      const projection = await filby.getProjection('VAT Rates', 1);
      const changeSet = await filby.getCurrentChangeSet(projection);
      eq(changeSet.id, 1);
    });

    it('should yield the change set in force at a time for the given projection', async () => {
      await insertRatesChangeSets();

      const projection = await filby.getProjection('VAT Rates', 1);
      eq((await filby.getChangeSetInForce({ projection, at: new Date('2021-04-04T23:59:59.999Z') })).id, 1);
      eq((await filby.getChangeSetInForce({ projection, at: new Date('2021-04-05T00:00:00.000Z') })).id, 4);
      eq((await filby.getChangeSetInForce({ projection, at: '2021-04-05T00:30:00+01:00' })).id, 1);
      eq((await filby.getChangeSetInForce({ projection, at: new Date('2020-04-04T23:59:59.999Z') })), undefined);

      const changeSet = await filby.getChangeSetInForce({ projection, at: new Date('2020-06-01T00:00:00.000Z') });
      deq({ ...changeSet, lastModified: undefined, entityTag: undefined }, { id: 1, effective: new Date('2020-04-05T00:00:00.000Z'), description: '2020 VAT Rates', lastModified: undefined, entityTag: undefined, reissuedFrom: undefined });
      deq(changeSet, await filby.getChangeSet(1));
    });

    it('should yield the newest change set in force at a time across all projections', async () => {
      await insertRatesChangeSets();

      eq((await filby.getChangeSetInForce({ at: new Date('2020-04-04T23:59:59.999Z') })), undefined);
      eq((await filby.getChangeSetInForce({ at: new Date('2020-06-01T00:00:00.000Z') })).id, 1);
      eq((await filby.getChangeSetInForce({ at: new Date('2020-12-01T00:00:00.000Z') })).id, 2);
      eq((await filby.getChangeSetInForce({ at: new Date('2021-06-01T00:00:00.000Z') })).id, 4);
      deq(await filby.getChangeSetInForce({ at: new Date('2021-06-01T00:00:00.000Z') }), await filby.getChangeSet(4));
    });

    it('should yield the change set in force now when no time is given', async () => {
      await insertRatesChangeSets();

      const projection = await filby.getProjection('CGT Rates', 1);
      eq((await filby.getChangeSetInForce({ projection })).id, 2);
      eq((await filby.getChangeSetInForce()).id, 4);
      deq(await filby.getCurrentChangeSet(projection), await filby.getChangeSetInForce({ projection }));
    });

    it('should not yield a superseded change set as in force at a time', async () => {
      await insertRatesChangeSets();

      const projection = await filby.getProjection('VAT Rates', 1);
      eq((await filby.getChangeSetInForce({ projection, at: new Date('2021-01-01T00:00:00.000Z') })).id, 1);
      eq((await filby.getChangeSetInForce({ at: new Date('2021-01-01T00:00:00.000Z') })).id, 2);
    });

    it('should list change sets in order of change set id when added out of effective order', async (t) => {
      await filby.applyYaml(t.name, `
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
  query: SELECT type, rate FROM get_vat_rate_v1_aggregate(fby_change_set_id) ORDER BY type`, vatRate('2020', 0.1), vatRate('2023', 0.25), vatRate('2022', 0.2), vatRate('2021', 0.15));

      const { rows } = await filby.withTransaction((tx) => tx.query('SELECT id FROM fby_change_set WHERE superseded_by IS NOT NULL'));
      const supersededIds = rows.map(({ id }) => id);
      eq(supersededIds.length, 2);

      const projection = await filby.getProjection('VAT Rates', 1);
      const changelog = await filby.getChangeLog(projection);
      const ids = changelog.map(({ id }) => id);
      deq(ids, [...ids].sort((a, b) => a - b));
      deq(changelog.map(({ description }) => description), ['2020 VAT Rates', '2021 VAT Rates', '2022 VAT Rates', '2023 VAT Rates']);
      eq(ids.some((id) => supersededIds.includes(id)), false);

      const current = await filby.getCurrentChangeSet(projection);
      eq(current.id, ids[3]);
      eq(supersededIds.includes(current.reissuedFrom), true);

      for (const id of supersededIds) {
        eq((await filby.getChangeSet(id)).id, id);
      }
    });

    it('should list change sets since a change set id', async () => {
      await filby.withTransaction(async (tx) => {
        await tx.query(`INSERT INTO fby_projection (id, name, version, function_name) VALUES
          (1, 'VAT Rates', 1, 'get_vat_rates_v1'),
          (2, 'CGT Rates', 1, 'get_cgt_rates_v1')`);
        await tx.query(`INSERT INTO fby_entity (id, name, version, table_name, aggregate_function) VALUES
          (1, 'Country', 1, 'country_v1', 'get_country_v1_aggregate'),
          (2, 'VAT Rate', 1, 'vat_rate_v1', 'get_vat_rate_v1_aggregate'),
          (3, 'CGT Rate', 1, 'cgt_rate_v1', 'get_cgt_rate_v1_aggregate')
        `);
        await tx.query(`INSERT INTO fby_projection_entity (projection_id, entity_id) VALUES
          (1, 1),
          (1, 2),
          (2, 1),
          (2, 3)`);
        await tx.query(`INSERT INTO fby_change_set (id, effective, description) VALUES
          (1, '2020-04-05T00:00:00.000Z', 'Countries'),
          (2, '2020-04-05T00:00:00.000Z', '2020 VAT Rates'),
          (3, '2020-04-05T00:00:00.000Z', '2020 CGT Rates'),
          (4, '2021-04-05T00:00:00.000Z', '2021 VAT Rates'),
          (5, '2021-04-05T00:00:00.000Z', '2021 CGT Rates')`);
        await tx.query(`INSERT INTO fby_data_frame (change_set_id, entity_id, action) VALUES
          (1, 1, 'SET'),
          (2, 2, 'SET'),
          (3, 3, 'SET'),
          (4, 2, 'SET'),
          (5, 3, 'SET')`);
      });

      const projection = await filby.getProjection('VAT Rates', 1);

      deq((await filby.getChangeLog(projection, {})).map(({ id }) => id), [1, 2, 4]);
      deq((await filby.getChangeLog(projection, { since: 0 })).map(({ id }) => id), [1, 2, 4]);
      deq((await filby.getChangeLog(projection, { since: 1 })).map(({ id }) => id), [2, 4]);
      deq((await filby.getChangeLog(projection, { since: 3 })).map(({ id }) => id), [4]);
      deq((await filby.getChangeLog(projection, { since: 4 })).map(({ id }) => id), []);

      const [changeSet] = await filby.getChangeLog(projection, { since: 2 });
      eq(changeSet.id, 4);
      eq(changeSet.effective.toISOString(), '2021-04-05T00:00:00.000Z');
      eq(changeSet.description, '2021 VAT Rates');
    });

    it('should exclude superseded change sets when listing since a change set id', async (t) => {
      await filby.applyYaml(t.name, `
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
  query: SELECT type, rate FROM get_vat_rate_v1_aggregate(fby_change_set_id) ORDER BY type`, vatRate('2020', 0.1), vatRate('2022', 0.2), vatRate('2021', 0.15));

      const { rows } = await filby.withTransaction((tx) => tx.query('SELECT id FROM fby_change_set WHERE superseded_by IS NOT NULL'));
      const supersededIds = rows.map(({ id }) => id);
      eq(supersededIds.length, 1);

      const projection = await filby.getProjection('VAT Rates', 1);
      const changelog = await filby.getChangeLog(projection);
      deq(changelog.map(({ description }) => description), ['2020 VAT Rates', '2021 VAT Rates', '2022 VAT Rates']);
      eq(changelog.some(({ id }) => supersededIds.includes(id)), false);

      const since = changelog[0].id;
      const resumed = await filby.getChangeLog(projection, { since });
      deq(resumed.map(({ id }) => id), changelog.slice(1).map(({ id }) => id));
      deq(resumed.map(({ description }) => description), ['2021 VAT Rates', '2022 VAT Rates']);
      eq(resumed.some(({ id }) => supersededIds.includes(id)), false);
      eq(resumed.every(({ id }) => id > since), true);
    });

    it('should not read data frames to find the current change set', async () => {
      const { rows } = await filby.withTransaction((tx) => tx.query(`
        EXPLAIN (FORMAT JSON)
        SELECT change_set_id
        FROM fby_projection_change_log_vw
        WHERE projection_id = 1 AND effective <= now()
        ORDER BY effective DESC, change_set_id DESC
        LIMIT 1`));
      const plan = JSON.stringify(rows[0]['QUERY PLAN']);
      ok(plan.includes('fby_change_set_entity'), plan);
      ok(!plan.includes('fby_data_frame'), plan);
    });

    it('should get change set by id', async () => {
      await filby.withTransaction(async (tx) => {
        await tx.query(`INSERT INTO fby_change_set (id, effective, description) VALUES
          (1, '2020-04-05T00:00:00.000Z', 'Countries'),
          (2, '2020-04-05T00:00:00.000Z', '2020 VAT Rates'),
          (3, '2020-04-05T00:00:00.000Z', '2020 CGT Rates')`);
      });

      const changeSet = await filby.getChangeSet(2);
      eq(changeSet.id, 2);
      eq(changeSet.effective.toISOString(), '2020-04-05T00:00:00.000Z');
      eq(changeSet.description, '2020 VAT Rates');
    });
  });

  describe('Aggregates', () => {

    it('should report change sets that do not exist', async (t) => {
      await filby.applyYaml(t.name, `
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
    - type`);

      await rejects(filby.getAggregates(999, 'VAT Rate', 1), { message: 'Change set 999 does not exist' });
    });
  });

  describe('Transactions', () => {

    it('should roll back when the callback throws', async () => {
      await rejects(filby.withTransaction(async (tx) => {
        await tx.query(`INSERT INTO fby_projection (id, name, version, function_name) VALUES (1, 'VAT Rates', 1, 'get_vat_rates_v1')`);
        throw new Error('Oh Noes!');
      }), { message: 'Oh Noes!' });

      const projections = await filby.getProjections();
      eq(projections.length, 0);
    });

    it('should leave the pool healthy when a query fails inside the callback', async () => {
      await rejects(filby.withTransaction((tx) => tx.query('SELECT 1/0')), { message: 'division by zero' });

      const { rows } = await filby.withTransaction((tx) => tx.query('SELECT 1 AS one'));
      eq(rows[0].one, 1);
    });

    describe('with a single pooled connection', () => {

      let single;

      before(() => {
        single = new TestFilby({ ...config, database: { ...filby.config.database, max: 1 } });
      });

      after(async () => {
        await single.stop();
      });

      it('should keep the pooled connection after rolling back', async () => {
        const pid = await backendPid(single);

        await rejects(single.withTransaction(() => {
          throw new Error('Oh Noes!');
        }), { message: 'Oh Noes!' });
        await rejects(single.withTransaction((tx) => tx.query('SELECT 1/0')), { message: 'division by zero' });
        await rejects(single.getAggregates(1, 'Missing', 1), { message: "Function 'get_missing_v1_aggregate' does not exist" });

        eq(await backendPid(single), pid);
      });

      it('should discard the pooled connection when the rollback fails', async () => {
        const pid = await backendPid(single);

        await rejects(single.withTransaction(async () => {
          await filby.withTransaction((tx) => tx.query('SELECT pg_terminate_backend($1)', [pid]));
          throw new Error('Oh Noes!');
        }), { message: 'Oh Noes!' });

        const replacement = await backendPid(single);
        ok(replacement !== pid);
      });
    });
  });

  describe('Stopping', () => {

    it('should resolve when stopped more than once', async () => {
      const instance = new TestFilby(config);
      await instance.stop();
      await instance.stop();
    });

    it('should resolve concurrent stops after the same shutdown', async () => {
      const instance = new TestFilby(config);
      await Promise.all([instance.stop(), instance.stop()]);
      await rejects(instance.withTransaction((tx) => tx.query('SELECT 1')), { message: 'Cannot use a pool after calling end on the pool' });
    });

    it('should resolve when stopped more than once with notifications started', async () => {
      const instance = new TestFilby({ ...config, notifications: { listen: true } });
      await instance.startNotifications();
      await Promise.all([instance.stop(), instance.stop()]);
      await instance.stop();
    });
  });

  async function backendPid(instance) {
    const { rows } = await instance.withTransaction((tx) => tx.query('SELECT pg_backend_pid() AS pid'));
    return rows[0].pid;
  }

  async function insertRatesChangeSets() {
    const nextYear = new Date().getFullYear() + 1;
    await filby.withTransaction(async (tx) => {
      await tx.query(`INSERT INTO fby_projection (id, name, version, function_name) VALUES
        (1, 'VAT Rates', 1, 'get_vat_rates_v1'),
        (2, 'CGT Rates', 1, 'get_cgt_rates_v1')`);
      await tx.query(`INSERT INTO fby_entity (id, name, version, table_name, aggregate_function) VALUES
        (1, 'VAT Rate', 1, 'vat_rate_v1', 'get_vat_rate_v1_aggregate'),
        (2, 'CGT Rate', 1, 'cgt_rate_v1', 'get_cgt_rate_v1_aggregate')`);
      await tx.query(`INSERT INTO fby_projection_entity (projection_id, entity_id) VALUES
        (1, 1),
        (2, 2)`);
      await tx.query(`INSERT INTO fby_change_set (id, effective, description) VALUES
        (1, '2020-04-05T00:00:00.000Z', '2020 VAT Rates'),
        (2, '2020-10-01T00:00:00.000Z', '2020 CGT Rates'),
        (3, '2020-11-01T00:00:00.000Z', 'Superseded VAT Rates'),
        (4, '2021-04-05T00:00:00.000Z', '2021 VAT Rates'),
        (5, '${nextYear}-04-05T00:00:00.000Z', '${nextYear} VAT Rates')`);
      await tx.query(`INSERT INTO fby_data_frame (change_set_id, entity_id, action) VALUES
        (1, 1, 'SET'),
        (2, 2, 'SET'),
        (3, 1, 'SET'),
        (4, 1, 'SET'),
        (5, 1, 'SET')`);
      await tx.query('UPDATE fby_change_set SET superseded_by = 5 WHERE id = 3');
    });
  }

  function vatRate(year, rate) {
    return `
- operation: ADD_CHANGE_SET
  description: ${year} VAT Rates
  effective: ${year}-04-05T00:00:00.000Z
  frames:
    - entity: VAT Rate
      version: 1
      action: SET
      data:
        - type: standard
          rate: ${rate}`;
  }
});
