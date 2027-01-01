import fs from 'node:fs';
import path from 'node:path';
import { strictEqual as eq, deepEqual as deq, deepStrictEqual, match } from 'node:assert';
import { describe, it, before, beforeEach, after } from 'node:test';
import pg from 'pg';
import YAML from 'yaml';
import { Validator } from '@seriousme/openapi-schema-validator';
import Ajv from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';

import TestFilby from './TestFilby.js';

const config = {
  nukeCustomObjects: async (tx) => {
    await tx.query('DROP FUNCTION IF EXISTS get_vat_rates_v1');
    await tx.query('DROP TABLE IF EXISTS vat_rate_v1');
    await tx.query('DROP FUNCTION IF EXISTS get_vat_rate_v1_aggregate');
    await tx.query('DROP TABLE IF EXISTS park_v1');
    await tx.query('DROP FUNCTION IF EXISTS get_park_v1_aggregate');
    await tx.query('DROP TABLE IF EXISTS season_v1');
    await tx.query('DROP FUNCTION IF EXISTS get_season_v1_aggregate');
    await tx.query('DROP TABLE IF EXISTS rate_v1');
    await tx.query('DROP FUNCTION IF EXISTS get_rate_v1_aggregate');
    await tx.query('DROP FUNCTION IF EXISTS get_rate_v1_aggregate_in_key_order');
    await tx.query('DROP TABLE IF EXISTS keyed_v1');
    await tx.query('DROP FUNCTION IF EXISTS get_keyed_v1_aggregate');
    await tx.query('DROP TYPE IF EXISTS grade');
  },
};

const ADD_ENTITY = loadYaml('ADD_ENTITY');
const ADD_ROOT_PROJECTION = loadYaml('ADD_ROOT_PROJECTION');
const ADD_PARK_ENTITIES = loadYaml('ADD_PARK_ENTITIES');
const ADD_PARK_CHANGE_SET = loadYaml('ADD_PARK_CHANGE_SET');
const ADD_CHANGE_SET_1 = loadYaml('ADD_CHANGE_SET_1');
const ADD_CHANGE_SET_2 = loadYaml('ADD_CHANGE_SET_2');
const ADD_JSON_ENTITIES = loadYaml('ADD_JSON_ENTITIES');
const ADD_JSON_CHANGE_SET = loadYaml('ADD_JSON_CHANGE_SET');

const ADD_CHANGE_SET_2022 = addChangeSet('2022 VAT Rates', '2022-04-05T00:00:00.000Z', [
  { entity: 'VAT Rate', version: 1, action: 'SET', data: [{ type: 'standard', rate: 0.125 }, { type: 'reduced', rate: 0.08 }, { type: 'exempt', rate: 0 }] },
  { entity: 'VAT Rate', version: 1, action: 'DELETE', data: [{ type: 'zero' }] },
]);

const ADD_RATES = addChangeSet('2020 Rates', '2020-01-01T00:00:00.000Z', [
  { entity: 'rate', version: 1, action: 'SET', data: [
    { park_code: 'PV', season_type: 'Guests', band: 'A', amount: 100 },
    { park_code: 'DC', season_type: 'Owners', band: 'A', amount: 90 },
    { park_code: 'DC', season_type: 'Guests', band: 'B', amount: 80 },
    { park_code: 'DC', season_type: 'Guests', band: 'A', amount: 120 },
  ] },
]);

const ADD_JSON_CHANGE_SET_2021 = addChangeSet('2021 Parks', '2021-01-01T00:00:00.000Z', [
  { entity: 'park', version: 1, action: 'SET', data: [{ code: 'DC', rating: '5.00', visitors: '9007199254740995', scores: '{2.00}', ledger: '{1.00}', counts: '{2}', ids: '{3}' }] },
  { entity: 'park', version: 1, action: 'DELETE', data: [{ code: 'PV' }] },
]);

const CHANGE_RATES = addChangeSet('2021 Rates', '2021-01-01T00:00:00.000Z', [
  { entity: 'rate', version: 1, action: 'SET', data: [
    { park_code: 'DC', season_type: 'Guests', band: 'B', amount: 85 },
    { park_code: 'DC', season_type: 'Owners', band: 'B', amount: 95 },
    { park_code: 'KC', season_type: 'Guests', band: 'A', amount: 70 },
  ] },
  { entity: 'rate', version: 1, action: 'DELETE', data: [{ park_code: 'DC', season_type: 'Owners', band: 'A' }] },
]);

const REVISE_VAT_RATES = addChangeSet('2021 VAT Rates', '2021-04-05T00:00:00.000Z', [
  { entity: 'VAT Rate', version: 1, action: 'SET', data: [{ type: 'f', rate: 9 }, { type: 'c', rate: 9 }] },
  { entity: 'VAT Rate', version: 1, action: 'DELETE', data: [{ type: 'g' }, { type: 'b' }] },
]);

const ADD_OWNER_RATES = addChangeSet('2022 Rates', '2022-01-01T00:00:00.000Z', [
  { entity: 'rate', version: 1, action: 'SET', data: [
    { park_code: 'PV', season_type: 'Owners', band: 'A', amount: 110 },
    { park_code: 'KC', season_type: 'Owners', band: 'A', amount: 75 },
  ] },
]);

const FAST_PAGES = [
  {
    key: 'a key of one field',
    setUp: [loadYaml('ADD_ENTITY'), setRates(['h', 'g', 'f', 'e', 'd', 'c', 'b', 'a']), REVISE_VAT_RATES],
    entity: 'VAT Rate',
    description: '2021 VAT Rates',
    fn: 'get_vat_rate_v1_aggregate',
    after: ['c'],
    first: [['a'], ['c']],
    middle: [['d'], ['e']],
  },
  {
    key: 'a key of several fields',
    setUp: [loadYaml('ADD_PARK_ENTITIES'), ADD_RATES, CHANGE_RATES, ADD_OWNER_RATES],
    entity: 'rate',
    description: '2022 Rates',
    fn: 'get_rate_v1_aggregate',
    after: ['DC', 'Guests', 'B'],
    first: [['DC', 'Guests', 'A'], ['DC', 'Guests', 'B']],
    middle: [['DC', 'Owners', 'B'], ['KC', 'Guests', 'A']],
  },
];

const KEY_TYPES = [
  { type: 'TEXT', values: ['a', 'b', 'c'] },
  { type: 'INTEGER', values: [-5, 9, 10, 100] },
  { type: { type: 'NUMERIC', json: 'string' }, name: 'NUMERIC', values: ['-1.5', '2', '10.25'] },
  { type: 'DATE', values: ['2019-12-31', '2020-01-01', '2020-10-01'] },
  { type: 'TIMESTAMP WITH TIME ZONE', values: ['2020-01-01T00:00:00.000001Z', '2020-01-01T00:00:00.000002Z', '2020-01-01T10:00:00.000003+10:00'] },
  { type: 'grade', values: ['Gold', 'Bronze', 'Silver'] },
  { type: 'BOOLEAN', values: [false, true] },
];

const VAT_RATE = '/entities/VAT%20Rate/v1';
const VIEWS = ['aggregate', 'delta'];

describe('Entity data', () => {

  let filby;

  before(async () => {
    filby = new TestFilby(config);
    await filby.reset();
  });

  beforeEach(async () => {
    await filby.wipe();
  });

  after(async () => {
    await filby.stop();
  });

  describe('Change sets', () => {

    it('should list the change sets that hold a frame for the entity, oldest first, with their counts and migration files', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_PARK_ENTITIES, ADD_PARK_CHANGE_SET, ADD_CHANGE_SET_1, ADD_CHANGE_SET_2, ADD_CHANGE_SET_2022);
      const [first, second, third] = await getChangeSets('2020 VAT Rates', '2021 VAT Rates', '2022 VAT Rates');
      const migration = { name: '001.should-list-the-change-sets-that-hold-a-frame-for-the-entity,-oldest-first,-with-their-counts-and-migration-files.yaml', url: null };

      const response = await get(`${VAT_RATE}/change-sets`);
      eq(response.status, 200);
      eq(response.headers.get('Content-Type'), 'application/json');
      eq(response.headers.get('Cache-Control'), 'no-cache');
      deq(await response.json(), [
        { id: first.id, effective: '2020-04-05T00:00:00.000Z', description: '2020 VAT Rates', lastModified: first.lastModified.toISOString(), entityTag: first.entityTag, migration, set: 3, deleted: 0 },
        { id: second.id, effective: '2021-04-05T00:00:00.000Z', description: '2021 VAT Rates', lastModified: second.lastModified.toISOString(), entityTag: second.entityTag, migration, set: 2, deleted: 0 },
        { id: third.id, effective: '2022-04-05T00:00:00.000Z', description: '2022 VAT Rates', lastModified: third.lastModified.toISOString(), entityTag: third.entityTag, migration, set: 3, deleted: 1 },
      ]);
    });

    it('should leave out superseded change sets and list the change sets that re-issue them', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_CHANGE_SET_2);
      const superseded = await getChangeSetId('2021 VAT Rates');
      await applyLater(t.name, ADD_CHANGE_SET_1);

      const changeSets = await (await get(`${VAT_RATE}/change-sets`)).json();
      deq(changeSets.map(({ id, description, reissuedFrom, migration, set, deleted }) => ({ id, description, reissuedFrom, migration, set, deleted })), [
        { id: superseded + 1, description: '2020 VAT Rates', reissuedFrom: undefined, migration: { name: '002.should-leave-out-superseded-change-sets-and-list-the-change-sets-that-re-issue-them.yaml', url: null }, set: 3, deleted: 0 },
        { id: superseded + 2, description: '2021 VAT Rates', reissuedFrom: superseded, migration: { name: '001.should-leave-out-superseded-change-sets-and-list-the-change-sets-that-re-issue-them.yaml', url: null }, set: 2, deleted: 0 },
      ]);
    });

    it('should keep only the change sets with a frame for the record a key filter names, and count only those frames', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_CHANGE_SET_1, ADD_CHANGE_SET_2, ADD_CHANGE_SET_2022);

      const changeSets = await (await get(`${VAT_RATE}/change-sets?type=zero`)).json();
      deq(changeSets.map(({ description, set, deleted }) => ({ description, set, deleted })), [
        { description: '2020 VAT Rates', set: 1, deleted: 0 },
        { description: '2022 VAT Rates', set: 0, deleted: 1 },
      ]);
    });

    it('should list no change sets for an entity without frames', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_PARK_ENTITIES, ADD_PARK_CHANGE_SET);

      const response = await get(`${VAT_RATE}/change-sets`);
      eq(response.status, 200);
      deq(await response.json(), []);
    });

    it('should reject a parameter that is not a key field of the entity', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_CHANGE_SET_1);

      for (const parameter of ['rate=0.10', 'colour=red', 'fby_page=1', 'fby_change_set_id=1']) {
        const response = await get(`${VAT_RATE}/change-sets?${parameter}`);
        eq(response.status, 400, parameter);
        eq(response.headers.get('Cache-Control'), 'no-cache', parameter);
        deq(await response.json(), { error: `Entity 'VAT Rate v1' has no key field '${parameter.split('=')[0]}'; its key fields are 'type'` }, parameter);
      }
    });
  });

  describe('Aggregate', () => {

    it('should return the records getAggregates returns, ordered by key', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_CHANGE_SET_1, ADD_CHANGE_SET_2, ADD_CHANGE_SET_2022);

      for (const description of ['2020 VAT Rates', '2021 VAT Rates', '2022 VAT Rates']) {
        const changeSetId = await getChangeSetId(description);
        const expected = await filby.getAggregates(changeSetId, 'VAT Rate', 1);

        const response = await get(`${VAT_RATE}/aggregate?fby_change_set_id=${changeSetId}`);
        eq(response.status, 200, description);
        eq(response.headers.get('Content-Type'), 'application/json', description);
        eq(response.headers.get('Cache-Control'), 'no-cache', description);
        eq(response.headers.get('X-Total-Count'), String(expected.length), description);
        eq(response.headers.get('Link'), null, description);
        deq(await response.json(), expected.sort((a, b) => a.type.localeCompare(b.type)), description);
      }

      const latest = await (await get(`${VAT_RATE}/aggregate?fby_change_set_id=${await getChangeSetId('2022 VAT Rates')}`)).json();
      deq(latest, [{ type: 'exempt', rate: '0' }, { type: 'reduced', rate: '0.08' }, { type: 'standard', rate: '0.125' }]);
    });

    it('should order the records by each field of the key in turn', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_RATES);
      const changeSetId = await getChangeSetId('2020 Rates');

      const records = await (await get(`/entities/rate/v1/aggregate?fby_change_set_id=${changeSetId}`)).json();
      deq(records, [
        { park_code: 'DC', season_type: 'Guests', band: 'A', amount: '120.00' },
        { park_code: 'DC', season_type: 'Guests', band: 'B', amount: '80.00' },
        { park_code: 'DC', season_type: 'Owners', band: 'A', amount: '90.00' },
        { park_code: 'PV', season_type: 'Guests', band: 'A', amount: '100.00' },
      ]);
    });

    it('should write values as getAggregates returns them', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_PARK_CHANGE_SET);
      const changeSetId = await getChangeSetId('2019 Parks');
      const expected = await filby.getAggregates(changeSetId, 'season', 1);

      const records = await (await get(`/entities/season/v1/aggregate?fby_change_set_id=${changeSetId}`)).json();
      eq(records.length, 4);
      deq(records[0], { park_code: 'DC', type: 'Guests', start: '2019-02-01T00:00:00.000Z', end: '2019-02-28T00:00:00.000Z' });
      deq(records, JSON.parse(JSON.stringify(expected.sort((a, b) => `${a.park_code} ${a.type} ${a.start.toISOString()}`.localeCompare(`${b.park_code} ${b.type} ${b.start.toISOString()}`)))));
    });

    it('should serve each field as a string or a number as the entity declares', async (t) => {
      await filby.applyYaml(t.name, ADD_JSON_ENTITIES, ADD_JSON_CHANGE_SET);
      const changeSetId = await getChangeSetId('2020 Parks');

      const records = await (await get(`/entities/park/v1/aggregate?fby_change_set_id=${changeSetId}`)).json();
      deepStrictEqual(records, [
        { code: 'DC', rating: 4.5, visitors: '9007199254740993', scores: [1.5, null, 20], ledger: ['12345678901234567890.10', '0.50'], counts: [1, 9007199254740991], ids: ['9007199254740993'] },
        { code: 'PV', rating: null, visitors: null, scores: null, ledger: null, counts: null, ids: null },
      ]);
      deepStrictEqual(records, await filby.getAggregates(changeSetId, 'park', 1));
    });

    it('should return no records for an entity without frames', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_PARK_ENTITIES, ADD_PARK_CHANGE_SET);

      const response = await get(`${VAT_RATE}/aggregate?fby_change_set_id=${await getChangeSetId('2019 Parks')}`);
      eq(response.status, 200);
      eq(response.headers.get('X-Total-Count'), '0');
      deq(await response.json(), []);
    });

    it('should serve the aggregate at a superseded change set', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_CHANGE_SET_2);
      const superseded = await getChangeSetId('2021 VAT Rates');
      await applyLater(t.name, ADD_CHANGE_SET_1);

      const response = await get(`${VAT_RATE}/aggregate?fby_change_set_id=${superseded}`);
      eq(response.status, 200);
      deq(await response.json(), [{ type: 'reduced', rate: '0.07' }, { type: 'standard', rate: '0.125' }]);
    });
  });

  describe('Delta', () => {

    it('should return an entry for each frame of the change set, ordered by key, with the record as it stood before', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_CHANGE_SET_1, ADD_CHANGE_SET_2, ADD_CHANGE_SET_2022);

      const response = await get(`${VAT_RATE}/delta?fby_change_set_id=${await getChangeSetId('2022 VAT Rates')}`);
      eq(response.status, 200);
      eq(response.headers.get('Content-Type'), 'application/json');
      eq(response.headers.get('Cache-Control'), 'no-cache');
      eq(response.headers.get('X-Total-Count'), '4');
      eq(response.headers.get('Link'), null);
      deq(await response.json(), [
        { action: 'SET', record: { type: 'exempt', rate: '0' }, previous: null },
        { action: 'SET', record: { type: 'reduced', rate: '0.08' }, previous: { type: 'reduced', rate: '0.07' } },
        { action: 'SET', record: { type: 'standard', rate: '0.125' }, previous: { type: 'standard', rate: '0.125' } },
        { action: 'DELETE', record: { type: 'zero' }, previous: { type: 'zero', rate: '0' } },
      ]);
    });

    it('should serve each field of the record and of the previous record as a string or a number as the entity declares', async (t) => {
      await filby.applyYaml(t.name, ADD_JSON_ENTITIES, ADD_JSON_CHANGE_SET, ADD_JSON_CHANGE_SET_2021);

      const entries = await (await get(`/entities/park/v1/delta?fby_change_set_id=${await getChangeSetId('2021 Parks')}`)).json();
      deepStrictEqual(entries, [
        {
          action: 'SET',
          record: { code: 'DC', rating: 5, visitors: '9007199254740995', scores: [2], ledger: ['1.00'], counts: [2], ids: ['3'] },
          previous: { code: 'DC', rating: 4.5, visitors: '9007199254740993', scores: [1.5, null, 20], ledger: ['12345678901234567890.10', '0.50'], counts: [1, 9007199254740991], ids: ['9007199254740993'] },
        },
        { action: 'DELETE', record: { code: 'PV' }, previous: { code: 'PV', rating: null, visitors: null, scores: null, ledger: null, counts: null, ids: null } },
      ]);
    });

    it('should include a record set again with the values it already had, with previous equal to record', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_CHANGE_SET_1, ADD_CHANGE_SET_2, ADD_CHANGE_SET_2022);

      const entries = await (await get(`${VAT_RATE}/delta?fby_change_set_id=${await getChangeSetId('2022 VAT Rates')}&type=standard`)).json();
      eq(entries.length, 1);
      eq(entries[0].action, 'SET');
      deq(entries[0].previous, entries[0].record);
    });

    it('should give every entry of the first change set no previous record', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_CHANGE_SET_1);

      const entries = await (await get(`${VAT_RATE}/delta?fby_change_set_id=${await getChangeSetId('2020 VAT Rates')}`)).json();
      deq(entries, [
        { action: 'SET', record: { type: 'reduced', rate: '0.05' }, previous: null },
        { action: 'SET', record: { type: 'standard', rate: '0.10' }, previous: null },
        { action: 'SET', record: { type: 'zero', rate: '0' }, previous: null },
      ]);
    });

    it('should take previous from the change set before, whether or not it holds a frame for the entity', async (t) => {
      const parks = addChangeSet('2020 Parks', '2020-06-01T00:00:00.000Z', [{ entity: 'park', version: 1, action: 'SET', data: [{ code: 'DC', name: 'Devon Cliffs' }] }]);
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_PARK_ENTITIES, ADD_CHANGE_SET_1, parks, ADD_CHANGE_SET_2);

      const entries = await (await get(`${VAT_RATE}/delta?fby_change_set_id=${await getChangeSetId('2021 VAT Rates')}`)).json();
      deq(entries, [
        { action: 'SET', record: { type: 'reduced', rate: '0.07' }, previous: { type: 'reduced', rate: '0.05' } },
        { action: 'SET', record: { type: 'standard', rate: '0.125' }, previous: { type: 'standard', rate: '0.10' } },
      ]);
    });

    it('should give a record that an earlier change set deleted no previous record', async (t) => {
      const remove = addChangeSet('2021 VAT Rates', '2021-04-05T00:00:00.000Z', [{ entity: 'VAT Rate', version: 1, action: 'DELETE', data: [{ type: 'zero' }, { type: 'exempt' }] }]);
      const restore = addChangeSet('2022 VAT Rates', '2022-04-05T00:00:00.000Z', [{ entity: 'VAT Rate', version: 1, action: 'SET', data: [{ type: 'zero', rate: 0 }] }]);
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_CHANGE_SET_1, remove, restore);

      deq(await (await get(`${VAT_RATE}/delta?fby_change_set_id=${await getChangeSetId('2021 VAT Rates')}`)).json(), [
        { action: 'DELETE', record: { type: 'exempt' }, previous: null },
        { action: 'DELETE', record: { type: 'zero' }, previous: { type: 'zero', rate: '0' } },
      ]);
      deq(await (await get(`${VAT_RATE}/delta?fby_change_set_id=${await getChangeSetId('2022 VAT Rates')}`)).json(), [
        { action: 'SET', record: { type: 'zero', rate: '0' }, previous: null },
      ]);
    });

    it('should take previous from the live change set before, passing over superseded change sets', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_CHANGE_SET_2);
      const superseded = await getChangeSetId('2021 VAT Rates');
      await applyLater(t.name, ADD_CHANGE_SET_1);

      deq(await (await get(`${VAT_RATE}/delta?fby_change_set_id=${superseded + 1}`)).json(), [
        { action: 'SET', record: { type: 'reduced', rate: '0.05' }, previous: null },
        { action: 'SET', record: { type: 'standard', rate: '0.10' }, previous: null },
        { action: 'SET', record: { type: 'zero', rate: '0' }, previous: null },
      ]);
      deq(await (await get(`${VAT_RATE}/delta?fby_change_set_id=${superseded + 2}`)).json(), [
        { action: 'SET', record: { type: 'reduced', rate: '0.07' }, previous: { type: 'reduced', rate: '0.05' } },
        { action: 'SET', record: { type: 'standard', rate: '0.125' }, previous: { type: 'standard', rate: '0.10' } },
      ]);
    });

    it('should serve the delta of a superseded change set', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_CHANGE_SET_2);
      const superseded = await getChangeSetId('2021 VAT Rates');
      await applyLater(t.name, ADD_CHANGE_SET_1);

      const response = await get(`${VAT_RATE}/delta?fby_change_set_id=${superseded}`);
      eq(response.status, 200);
      deq(await response.json(), [
        { action: 'SET', record: { type: 'reduced', rate: '0.07' }, previous: null },
        { action: 'SET', record: { type: 'standard', rate: '0.125' }, previous: null },
      ]);
    });

    it('should return no entries for a change set without frames for the entity', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_PARK_ENTITIES, ADD_PARK_CHANGE_SET);

      const response = await get(`${VAT_RATE}/delta?fby_change_set_id=${await getChangeSetId('2019 Parks')}`);
      eq(response.status, 200);
      eq(response.headers.get('X-Total-Count'), '0');
      deq(await response.json(), []);
    });
  });

  describe('Key filters', () => {

    it('should keep the records of the aggregate whose key field equals the value', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_CHANGE_SET_1, ADD_CHANGE_SET_2);

      const response = await get(`${VAT_RATE}/aggregate?fby_change_set_id=${await getChangeSetId('2021 VAT Rates')}&type=reduced`);
      eq(response.status, 200);
      eq(response.headers.get('X-Total-Count'), '1');
      deq(await response.json(), [{ type: 'reduced', rate: '0.07' }]);
    });

    it('should keep the entries of the delta whose key field equals the value', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_CHANGE_SET_1, ADD_CHANGE_SET_2, ADD_CHANGE_SET_2022);

      const response = await get(`${VAT_RATE}/delta?type=zero&fby_change_set_id=${await getChangeSetId('2022 VAT Rates')}`);
      eq(response.status, 200);
      eq(response.headers.get('X-Total-Count'), '1');
      deq(await response.json(), [{ action: 'DELETE', record: { type: 'zero' }, previous: { type: 'zero', rate: '0' } }]);
    });

    it('should match the whole value of a key field', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_CHANGE_SET_1);
      const changeSetId = await getChangeSetId('2020 VAT Rates');

      deq(await (await get(`${VAT_RATE}/aggregate?fby_change_set_id=${changeSetId}&type=stand`)).json(), []);
      deq(await (await get(`${VAT_RATE}/delta?fby_change_set_id=${changeSetId}&type=STANDARD`)).json(), []);
      deq(await (await get(`${VAT_RATE}/change-sets?type=stand`)).json(), []);
    });

    it('should combine filters on several key fields', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_RATES);
      const changeSetId = await getChangeSetId('2020 Rates');

      const records = await (await get(`/entities/rate/v1/aggregate?fby_change_set_id=${changeSetId}&park_code=DC&season_type=Guests`)).json();
      deq(records.map(({ band }) => band), ['A', 'B']);
      const entries = await (await get(`/entities/rate/v1/delta?fby_change_set_id=${changeSetId}&park_code=DC&band=A`)).json();
      deq(entries.map(({ record }) => record.season_type), ['Guests', 'Owners']);
      const changeSets = await (await get('/entities/rate/v1/change-sets?park_code=DC&season_type=Guests&band=B')).json();
      deq(changeSets.map(({ description, set }) => ({ description, set })), [{ description: '2020 Rates', set: 1 }]);
    });

    it('should compare a key field that is not text as its own type', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_PARK_CHANGE_SET);
      const changeSetId = await getChangeSetId('2019 Parks');

      const records = await (await get(`/entities/season/v1/aggregate?fby_change_set_id=${changeSetId}&start=2019-03-15T01:00:00%2B01:00`)).json();
      deq(records.map(({ park_code, type, start }) => ({ park_code, type, start })), [
        { park_code: 'DC', type: 'Guests', start: '2019-03-15T00:00:00.000Z' },
        { park_code: 'PV', type: 'Guests', start: '2019-03-15T00:00:00.000Z' },
      ]);
    });

    it('should respond with 400 for a value that cannot be converted to the type of the key field', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_PARK_CHANGE_SET);
      const changeSetId = await getChangeSetId('2019 Parks');

      for (const route of [`aggregate?fby_change_set_id=${changeSetId}&start=wombat`, `delta?fby_change_set_id=${changeSetId}&start=wombat`, 'change-sets?start=wombat']) {
        const response = await get(`/entities/season/v1/${route}`);
        eq(response.status, 400, route);
        eq(response.headers.get('Cache-Control'), 'no-cache', route);
        match((await response.json()).error, /invalid input syntax for type timestamp with time zone: "wombat"/, route);
      }
    });

    it('should respond with 400 for a filter on a field that is not part of the key', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_CHANGE_SET_1);
      const changeSetId = await getChangeSetId('2020 VAT Rates');

      for (const route of [`aggregate?fby_change_set_id=${changeSetId}&rate=0.10`, `delta?fby_change_set_id=${changeSetId}&rate=0.10`, 'change-sets?rate=0.10']) {
        const response = await get(`${VAT_RATE}/${route}`);
        eq(response.status, 400, route);
        eq(response.headers.get('Cache-Control'), 'no-cache', route);
        deq(await response.json(), { error: "Entity 'VAT Rate v1' has no key field 'rate'; its key fields are 'type'" }, route);
      }
    });

    it('should respond with 400 for a parameter that is neither a key field nor one of its own', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_RATES);
      const changeSetId = await getChangeSetId('2020 Rates');

      for (const view of VIEWS) {
        for (const parameter of ['colour', 'fby_colour']) {
          const response = await get(`/entities/rate/v1/${view}?fby_change_set_id=${changeSetId}&${parameter}=red`);
          eq(response.status, 400, view);
          deq(await response.json(), { error: `Entity 'rate v1' has no key field '${parameter}'; its key fields are 'park_code', 'season_type', 'band'` }, view);
        }
      }
    });

    it('should respond with 400 for a key field that is repeated', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_CHANGE_SET_1);
      const changeSetId = await getChangeSetId('2020 VAT Rates');

      for (const route of [`aggregate?fby_change_set_id=${changeSetId}&type=zero&type=reduced`, `delta?fby_change_set_id=${changeSetId}&type=zero&type=reduced`, 'change-sets?type=zero&type=reduced']) {
        const response = await get(`${VAT_RATE}/${route}`);
        eq(response.status, 400, route);
        deq(await response.json(), { error: "Query parameter 'type' must not be repeated" }, route);
      }
    });
  });

  describe('Changes made while a page is read', () => {

    it('should serve the records there were when the first page of the aggregate was counted', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, setRates(['r0', 'r1', 'r2', 'r3', 'r4']));
      const route = `${VAT_RATE}/aggregate?fby_change_set_id=${await getChangeSetId('2020 VAT Rates')}`;
      interrupt(t, { after: 'COUNT(*)' }, () => deleteRate('r3'));

      const response = await get(route);
      eq(response.headers.get('X-Total-Count'), '5');
      deq(await getTypes(response), ['r0', 'r1', 'r2', 'r3', 'r4']);

      eq((await get(route)).headers.get('X-Total-Count'), '4');
    });

    for (const view of VIEWS) {
      it(`should serve the ${view} when the entity is changed as the request starts`, async (t) => {
        await filby.applyYaml(t.name, ADD_ENTITY, setRates(['r0', 'r1']));
        const route = `${VAT_RATE}/${view}?fby_change_set_id=${await getChangeSetId('2020 VAT Rates')}`;
        interrupt(t, { before: 'FOR SHARE' }, () => filby.withTransaction((tx) => tx.query("UPDATE fby_entity SET description = 'Changed' WHERE name = 'VAT Rate'")));

        const response = await get(route);
        eq(response.status, 200);
        deq(await getTypes(response), ['r0', 'r1']);
      });
    }

    function deleteRate(type) {
      return filby.withTransaction((tx) => tx.query('DELETE FROM fby_data_frame WHERE id = (SELECT fby_frame_id FROM vat_rate_v1 WHERE type = $1)', [type]));
    }

    function interrupt(t, { before, after }, act) {
      const { query } = pg.Client.prototype;
      let pending = true;
      t.mock.method(pg.Client.prototype, 'query', async function intercept(...args) {
        const text = typeof args[0] === 'string' ? args[0] : args[0]?.text ?? '';
        const due = (pattern) => pending && pattern !== undefined && text.includes(pattern);
        if (due(before)) {
          pending = false;
          await act();
        }
        const waiting = due(after);
        if (waiting) pending = false;
        const result = await query.apply(this, args);
        if (waiting) await act();
        return result;
      });
    }
  });

  describe('Paging', () => {

    for (const view of VIEWS) {

      it(`should page the ${view} by key with Link headers, and count the entries on the first page`, async (t) => {
        await filby.applyYaml(t.name, ADD_ENTITY, setRates(['a', 'b', 'c', 'd', 'e']));
        const changeSetId = await getChangeSetId('2020 VAT Rates');
        const link = (name, type) => `${VAT_RATE}/${view}?${name}=%5B%22${type}%22%5D&fby_change_set_id=${changeSetId}&fby_page_size=2`;

        const page1 = await get(`${VAT_RATE}/${view}?fby_change_set_id=${changeSetId}&fby_page_size=2`);
        deq(await getTypes(page1), ['a', 'b']);
        eq(page1.headers.get('X-Total-Count'), '5');
        eq(page1.headers.get('Link'), `<${link('fby_after', 'b')}>; rel="next"`);

        const page2 = await get(link('fby_after', 'b'));
        deq(await getTypes(page2), ['c', 'd']);
        eq(page2.headers.get('X-Total-Count'), null);
        eq(page2.headers.get('Link'), `<${link('fby_before', 'c')}>; rel="prev", <${link('fby_after', 'd')}>; rel="next"`);

        const page3 = await get(link('fby_after', 'd'));
        deq(await getTypes(page3), ['e']);
        eq(page3.headers.get('X-Total-Count'), null);
        eq(page3.headers.get('Link'), `<${link('fby_before', 'e')}>; rel="prev"`);
      });

      it(`should page the ${view} backwards from the previous links`, async (t) => {
        await filby.applyYaml(t.name, ADD_ENTITY, setRates(['a', 'b', 'c', 'd', 'e']));
        const changeSetId = await getChangeSetId('2020 VAT Rates');
        const link = (name, type) => `${VAT_RATE}/${view}?${name}=%5B%22${type}%22%5D&fby_change_set_id=${changeSetId}&fby_page_size=2`;

        const page2 = await get(link('fby_before', 'e'));
        deq(await getTypes(page2), ['c', 'd']);
        eq(page2.headers.get('X-Total-Count'), null);
        eq(page2.headers.get('Link'), `<${link('fby_before', 'c')}>; rel="prev", <${link('fby_after', 'd')}>; rel="next"`);

        const page1 = await get(link('fby_before', 'c'));
        deq(await getTypes(page1), ['a', 'b']);
        eq(page1.headers.get('X-Total-Count'), null);
        eq(page1.headers.get('Link'), `<${link('fby_after', 'b')}>; rel="next"`);
      });

      it(`should return no entries of the ${view} after the last key or before the first`, async (t) => {
        await filby.applyYaml(t.name, ADD_ENTITY, setRates(['a', 'b', 'c', 'd', 'e']));
        const changeSetId = await getChangeSetId('2020 VAT Rates');

        for (const cursor of ['fby_after=%5B%22e%22%5D', 'fby_before=%5B%22a%22%5D']) {
          const response = await get(`${VAT_RATE}/${view}?fby_change_set_id=${changeSetId}&fby_page_size=2&${cursor}`);
          eq(response.status, 200, cursor);
          deq(await response.json(), [], cursor);
          eq(response.headers.get('X-Total-Count'), null, cursor);
          eq(response.headers.get('Link'), null, cursor);
        }
      });

      it(`should start the ${view} after a key that no entry has`, async (t) => {
        await filby.applyYaml(t.name, ADD_ENTITY, setRates(['a', 'b', 'd', 'e']));
        const changeSetId = await getChangeSetId('2020 VAT Rates');

        deq(await getTypes(await get(`${VAT_RATE}/${view}?fby_change_set_id=${changeSetId}&fby_page_size=2&fby_after=%5B%22c%22%5D`)), ['d', 'e']);
        deq(await getTypes(await get(`${VAT_RATE}/${view}?fby_change_set_id=${changeSetId}&fby_page_size=2&fby_before=%5B%22c%22%5D`)), ['a', 'b']);
      });

      it(`should count and page the ${view} after applying a key filter`, async (t) => {
        await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_RATES);
        const changeSetId = await getChangeSetId('2020 Rates');
        const link = (name, key) => `/entities/rate/v1/${view}?${name}=${encodeURIComponent(JSON.stringify(key))}&fby_change_set_id=${changeSetId}&fby_page_size=2&park_code=DC`;

        const first = await get(`/entities/rate/v1/${view}?fby_change_set_id=${changeSetId}&park_code=DC&fby_page_size=2`);
        eq((await first.json()).length, 2);
        eq(first.headers.get('X-Total-Count'), '3');
        eq(first.headers.get('Link'), `<${link('fby_after', ['DC', 'Guests', 'B'])}>; rel="next"`);

        const last = await get(link('fby_after', ['DC', 'Guests', 'B']));
        deq((await last.json()).map((entry) => (entry.record ?? entry).season_type), ['Owners']);
        eq(last.headers.get('Link'), `<${link('fby_before', ['DC', 'Owners', 'A'])}>; rel="prev"`);
      });

      it(`should page the ${view} in the order of a key of several fields`, async (t) => {
        await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_RATES, CHANGE_RATES);
        const changeSetId = await getChangeSetId(view === 'aggregate' ? '2021 Rates' : '2020 Rates');
        const route = `/entities/rate/v1/${view}?fby_change_set_id=${changeSetId}`;
        const whole = await (await get(route)).json();
        eq(whole.length, view === 'aggregate' ? 5 : 4);

        const { forwards, backwards } = await walk(`${route}&fby_page_size=1`);
        deq(forwards, whole);
        deq(backwards, whole.toReversed());
      });

      for (const { type, name = type, values } of KEY_TYPES) {
        it(`should page the ${view} by a key field of type ${name} in the order of the type`, async (t) => {
          await filby.applyYaml(t.name, addKeyed(type, values));
          const route = `/entities/keyed/v1/${view}?fby_change_set_id=${await getChangeSetId('Keyed')}&fby_page_size=1`;
          const notes = values.map((_, index) => `n${index}`);

          const { forwards, backwards } = await walk(route);
          deq(forwards.map((entry) => (entry.record ?? entry).note), notes);
          deq(backwards.map((entry) => (entry.record ?? entry).note), notes.toReversed());
        });
      }

      it(`should return 100 entries of the ${view} by default and 1000 at most`, async (t) => {
        await filby.applyYaml(t.name, ADD_ENTITY, setRates(Array.from({ length: 1001 }, (_, index) => `r${String(index).padStart(4, '0')}`)));
        const changeSetId = await getChangeSetId('2020 VAT Rates');
        const base = `${VAT_RATE}/${view}?fby_change_set_id=${changeSetId}`;

        const byDefault = await get(base);
        const first = await getTypes(byDefault);
        eq(first.length, 100);
        eq(first[0], 'r0000');
        eq(first[99], 'r0099');
        eq(byDefault.headers.get('X-Total-Count'), '1001');
        eq(byDefault.headers.get('Link'), `<${VAT_RATE}/${view}?fby_after=%5B%22r0099%22%5D&fby_change_set_id=${changeSetId}>; rel="next"`);

        const reduced = await get(`${base}&fby_page_size=1001`);
        eq((await getTypes(reduced)).length, 1000);
        eq(reduced.headers.get('X-Total-Count'), '1001');
        eq(reduced.headers.get('Link'), `<${VAT_RATE}/${view}?fby_after=%5B%22r0999%22%5D&fby_change_set_id=${changeSetId}&fby_page_size=1001>; rel="next"`);

        const last = await get(`${base}&fby_page_size=1001&fby_after=%5B%22r0999%22%5D`);
        deq(await getTypes(last), ['r1000']);
      });

      it(`should return at most the configured number of entries of the ${view}`, async (t) => {
        await filby.applyYaml(t.name, ADD_ENTITY, setRates(['r0', 'r1', 'r2', 'r3', 'r4']));
        const changeSetId = await getChangeSetId('2020 VAT Rates');
        const base = `${VAT_RATE}/${view}?fby_change_set_id=${changeSetId}`;

        await withFilby({ admin: { entityPageMax: 2 } }, async (capped) => {
          const byDefault = await capped.fetchAdmin(new Request(`http://localhost${base}`));
          deq(await getTypes(byDefault), ['r0', 'r1']);
          eq(byDefault.headers.get('X-Total-Count'), '5');
          eq(byDefault.headers.get('Link'), `<${VAT_RATE}/${view}?fby_after=%5B%22r1%22%5D&fby_change_set_id=${changeSetId}>; rel="next"`);

          const reduced = await capped.fetchAdmin(new Request(`http://localhost${base}&fby_page_size=4&fby_after=%5B%22r3%22%5D`));
          deq(await getTypes(reduced), ['r4']);
          eq(reduced.headers.get('Link'), `<${VAT_RATE}/${view}?fby_before=%5B%22r4%22%5D&fby_change_set_id=${changeSetId}&fby_page_size=4>; rel="prev"`);
        });

        await withFilby({ admin: { entityPageMax: 1500 } }, async (raised) => {
          const response = await raised.fetchAdmin(new Request(`http://localhost${base}&fby_page_size=1500`));
          eq((await getTypes(response)).length, 5);
        });
      });

      it(`should respond with 400 for a page size of the ${view} that is not a positive integer`, async (t) => {
        await filby.applyYaml(t.name, ADD_ENTITY, ADD_CHANGE_SET_1);
        const base = `${VAT_RATE}/${view}?fby_change_set_id=${await getChangeSetId('2020 VAT Rates')}`;

        for (const value of ['0', '-1', '1.5', 'two', '']) {
          const response = await get(`${base}&fby_page_size=${value}`);
          eq(response.status, 400, value);
          deq(await response.json(), { error: "Query parameter 'fby_page_size' must be a positive integer" }, value);
        }
      });

      it(`should respond with 400 for a page of the ${view} asked for by number`, async (t) => {
        await filby.applyYaml(t.name, ADD_ENTITY, ADD_CHANGE_SET_1);
        const base = `${VAT_RATE}/${view}?fby_change_set_id=${await getChangeSetId('2020 VAT Rates')}`;

        for (const value of ['1', '2', '']) {
          const response = await get(`${base}&fby_page=${value}`);
          eq(response.status, 400, value);
          deq(await response.json(), { error: "Query parameter 'fby_page' is not supported. Follow the Link header to the next page" }, value);
        }
      });

      it(`should respond with 400 for a key to page the ${view} from that is not a JSON array with a string for each key field`, async (t) => {
        await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_RATES);
        const base = `/entities/rate/v1/${view}?fby_change_set_id=${await getChangeSetId('2020 Rates')}`;

        for (const name of ['fby_after', 'fby_before']) {
          for (const value of ['', 'DC', '"DC"', '{}', '["DC","Guests"]', '["DC","Guests","A","B"]', '["DC","Guests",1]', '["DC","Guests",null]']) {
            const response = await get(`${base}&${name}=${encodeURIComponent(value)}`);
            eq(response.status, 400, `${name}=${value}`);
            deq(await response.json(), { error: `Query parameter '${name}' must be a JSON array of 3 strings, one for each key field of entity 'rate v1'` }, `${name}=${value}`);
          }
        }
      });

      it(`should respond with 400 for a key to page the ${view} from that cannot be converted to the type of its key field`, async (t) => {
        await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_PARK_CHANGE_SET);
        const base = `/entities/season/v1/${view}?fby_change_set_id=${await getChangeSetId('2019 Parks')}`;

        for (const name of ['fby_after', 'fby_before']) {
          const response = await get(`${base}&${name}=${encodeURIComponent('["DC","Guests","soon"]')}`);
          eq(response.status, 400, name);
          match((await response.json()).error, /soon/, name);
        }
      });

      it(`should respond with 400 for keys to page the ${view} both after and before`, async (t) => {
        await filby.applyYaml(t.name, ADD_ENTITY, ADD_CHANGE_SET_1);
        const base = `${VAT_RATE}/${view}?fby_change_set_id=${await getChangeSetId('2020 VAT Rates')}`;

        const response = await get(`${base}&fby_after=%5B%22reduced%22%5D&fby_before=%5B%22zero%22%5D`);
        eq(response.status, 400);
        deq(await response.json(), { error: "Query parameter 'fby_after' cannot be combined with 'fby_before'" });
      });

      it(`should respond with 400 for a change set id, key to page from or page size of the ${view} that is repeated`, async (t) => {
        await filby.applyYaml(t.name, ADD_ENTITY, ADD_CHANGE_SET_1);
        const pinned = `fby_change_set_id=${await getChangeSetId('2020 VAT Rates')}`;
        const key = '%5B%22reduced%22%5D';

        for (const [name, query] of [['fby_change_set_id', `${pinned}&${pinned}`], ['fby_after', `${pinned}&fby_after=${key}&fby_after=${key}`], ['fby_before', `${pinned}&fby_before=${key}&fby_before=${key}`], ['fby_page_size', `${pinned}&fby_page_size=1&fby_page_size=2`]]) {
          const response = await get(`${VAT_RATE}/${view}?${query}`);
          eq(response.status, 400, query);
          deq(await response.json(), { error: `Query parameter '${name}' must not be repeated` }, query);
        }
      });
    }

    it('should page the aggregate through records that later change sets set and deleted', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_RATES, CHANGE_RATES);
      const changeSetId = await getChangeSetId('2021 Rates');

      const { forwards } = await walk(`/entities/rate/v1/aggregate?fby_change_set_id=${changeSetId}&fby_page_size=2`);
      deq(forwards, [
        { park_code: 'DC', season_type: 'Guests', band: 'A', amount: '120.00' },
        { park_code: 'DC', season_type: 'Guests', band: 'B', amount: '85.00' },
        { park_code: 'DC', season_type: 'Owners', band: 'B', amount: '95.00' },
        { park_code: 'KC', season_type: 'Guests', band: 'A', amount: '70.00' },
        { park_code: 'PV', season_type: 'Guests', band: 'A', amount: '100.00' },
      ]);
    });

    it('should give each entry of a later page of the delta the record as it stood before', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_RATES, CHANGE_RATES);
      const changeSetId = await getChangeSetId('2021 Rates');

      const { forwards, backwards } = await walk(`/entities/rate/v1/delta?fby_change_set_id=${changeSetId}&fby_page_size=1`);
      deq(forwards, [
        { action: 'SET', record: { park_code: 'DC', season_type: 'Guests', band: 'B', amount: '85.00' }, previous: { park_code: 'DC', season_type: 'Guests', band: 'B', amount: '80.00' } },
        { action: 'DELETE', record: { park_code: 'DC', season_type: 'Owners', band: 'A' }, previous: { park_code: 'DC', season_type: 'Owners', band: 'A', amount: '90.00' } },
        { action: 'SET', record: { park_code: 'DC', season_type: 'Owners', band: 'B', amount: '95.00' }, previous: null },
        { action: 'SET', record: { park_code: 'KC', season_type: 'Guests', band: 'A', amount: '70.00' }, previous: null },
      ]);
      deq(backwards, forwards.toReversed());
    });

    it('should include the base path in the Link header', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_CHANGE_SET_1);
      const changeSetId = await getChangeSetId('2020 VAT Rates');
      const base = `/admin${VAT_RATE}/aggregate?fby_change_set_id=${changeSetId}&fby_page_size=1`;

      const response = await get(base, { basePath: '/admin' });
      eq(response.status, 200);
      eq(response.headers.get('Link'), `</admin${VAT_RATE}/aggregate?fby_after=%5B%22reduced%22%5D&fby_change_set_id=${changeSetId}&fby_page_size=1>; rel="next"`);
    });

    for (const size of [1, 2, 4]) {
      it(`should page the aggregate ${size} to a page in key order when its function returns the records in another order`, async (t) => {
        await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_RATES, CHANGE_RATES);
        const route = `/entities/rate/v1/aggregate?fby_change_set_id=${await getChangeSetId('2021 Rates')}`;
        const whole = await (await get(route)).json();
        eq(whole.length, 5);
        await reverseAggregate('get_rate_v1_aggregate', 'park_code DESC, season_type DESC, band DESC');

        const { forwards, backwards } = await walk(`${route}&fby_page_size=${size}`);
        deq(forwards, whole);
        deq(backwards, whole.toReversed());
      });
    }

    for (const { key, setUp, entity, description, fn, after, first, middle } of FAST_PAGES) {
      for (const [where, cursor, statements, expected] of [['first', '', 3, first], ['middle', `&fby_after=${encodeURIComponent(JSON.stringify(after))}`, 2, middle]]) {
        it(`should read the ${where} page of an aggregate with ${key} once, because its function returns the records in key order`, async (t) => {
          await filby.applyYaml(t.name, ...setUp);
          const route = `/entities/${encodeURIComponent(entity)}/v1/aggregate?fby_change_set_id=${await getChangeSetId(description)}&fby_page_size=2${cursor}`;
          const issued = watchStatements(t);

          const page = await (await get(route)).json();

          deq(page.map((record) => Object.values(record).slice(0, after.length)), expected);
          const onFunction = issued.filter((text) => text.includes(fn));
          eq(onFunction.length, statements, `Paging found the records of ${fn} out of key order and read the page again by ORDER BY key LIMIT:\n${onFunction.join('\n')}`);
        });
      }
    }

    function watchStatements(t) {
      const { query } = pg.Client.prototype;
      const issued = [];
      t.mock.method(pg.Client.prototype, 'query', function watch(...args) {
        issued.push(typeof args[0] === 'string' ? args[0] : args[0]?.text ?? '');
        return query.apply(this, args);
      });
      return issued;
    }

    function reverseAggregate(fn, order) {
      return filby.withTransaction(async (tx) => {
        const { rows: [{ result }] } = await tx.query('SELECT pg_get_function_result($1::regproc) AS result', [fn]);
        await tx.query(`ALTER FUNCTION ${fn} RENAME TO ${fn}_in_key_order`);
        await tx.query(`CREATE FUNCTION ${fn}(p_change_set_id INTEGER) RETURNS ${result} AS $$ SELECT * FROM ${fn}_in_key_order(p_change_set_id) ORDER BY ${order} $$ LANGUAGE sql STABLE`);
      });
    }

    async function walk(route) {
      const forwards = [];
      const backwards = [];
      let last;
      for (let next = route; next; next = linkOf(last, 'next')) {
        last = await get(next);
        forwards.push(...await last.clone().json());
      }
      backwards.push(...(await last.json()).toReversed());
      for (let prev = linkOf(last, 'prev'); prev; prev = linkOf(last, 'prev')) {
        last = await get(prev);
        backwards.push(...(await last.clone().json()).toReversed());
      }
      return { forwards, backwards };
    }

    function linkOf(response, rel) {
      return response.headers.get('Link')?.split(', ').map((entry) => entry.match(/^<(.*)>; rel="(.*)"$/)).find((found) => found[2] === rel)?.[1];
    }
  });

  describe('CSV', () => {

    it('should write the aggregate with a header of field names and a row for each record', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_CHANGE_SET_1, ADD_CHANGE_SET_2, ADD_CHANGE_SET_2022);

      const response = await get(`${VAT_RATE}/aggregate?fby_change_set_id=${await getChangeSetId('2022 VAT Rates')}&fby_format=csv`);
      eq(response.status, 200);
      eq(response.headers.get('Content-Type'), 'text/csv; charset=utf-8');
      eq(response.headers.get('Cache-Control'), 'no-cache');
      eq(response.headers.get('X-Total-Count'), '3');
      eq(await response.text(), 'type,rate\r\nexempt,0\r\nreduced,0.08\r\nstandard,0.125\r\n');
    });

    it('should write the header when the page has no rows', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_CHANGE_SET_1);
      const changeSetId = await getChangeSetId('2020 VAT Rates');

      eq(await (await get(`${VAT_RATE}/aggregate?fby_change_set_id=${changeSetId}&fby_format=csv&type=exempt`)).text(), 'type,rate\r\n');
    });

    it('should filter and page as it does for JSON', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_RATES);
      const changeSetId = await getChangeSetId('2020 Rates');

      const aggregate = `/entities/rate/v1/aggregate?fby_change_set_id=${changeSetId}&fby_format=csv&park_code=DC&fby_page_size=2`;
      const link = (name, key) => `/entities/rate/v1/aggregate?${name}=${encodeURIComponent(JSON.stringify(key))}&fby_change_set_id=${changeSetId}&fby_format=csv&fby_page_size=2&park_code=DC`;
      const records = await get(aggregate);
      eq(await records.text(), 'park_code,season_type,band,amount\r\nDC,Guests,A,120.00\r\nDC,Guests,B,80.00\r\n');
      eq(records.headers.get('X-Total-Count'), '3');
      eq(records.headers.get('Link'), `<${link('fby_after', ['DC', 'Guests', 'B'])}>; rel="next"`);

      const last = await get(link('fby_after', ['DC', 'Guests', 'B']));
      eq(await last.text(), 'park_code,season_type,band,amount\r\nDC,Owners,A,90.00\r\n');
      eq(last.headers.get('X-Total-Count'), null);
      eq(last.headers.get('Link'), `<${link('fby_before', ['DC', 'Owners', 'A'])}>; rel="prev"`);
    });

    it('should write values as a projection served as CSV writes them', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_PARK_CHANGE_SET);

      const response = await get(`/entities/season/v1/aggregate?fby_change_set_id=${await getChangeSetId('2019 Parks')}&fby_format=csv&fby_page_size=1`);
      eq(await response.text(), 'park_code,type,start,end\r\nDC,Guests,2019-02-01T00:00:00.000Z,2019-02-28T00:00:00.000Z\r\n');
    });

    it('should write a field served as a number as the number, and a field served as a string as stored', async (t) => {
      await filby.applyYaml(t.name, ADD_JSON_ENTITIES, ADD_JSON_CHANGE_SET, ADD_JSON_CHANGE_SET_2021);

      const aggregate = await get(`/entities/park/v1/aggregate?fby_change_set_id=${await getChangeSetId('2020 Parks')}&fby_format=csv`);
      eq(await aggregate.text(), [
        'code,rating,visitors,scores,ledger,counts,ids',
        'DC,4.5,9007199254740993,"[1.5,null,20]","[""12345678901234567890.10"",""0.50""]","[1,9007199254740991]","[""9007199254740993""]"',
        'PV,,,,,,',
        '',
      ].join('\r\n'));

      const later = await get(`/entities/park/v1/aggregate?fby_change_set_id=${await getChangeSetId('2021 Parks')}&fby_format=csv`);
      eq(await later.text(), [
        'code,rating,visitors,scores,ledger,counts,ids',
        'DC,5,9007199254740995,[2],"[""1.00""]",[2],"[""3""]"',
        '',
      ].join('\r\n'));
    });

    it('should respond with 400 for a format other than json or csv', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_CHANGE_SET_1);
      const changeSetId = await getChangeSetId('2020 VAT Rates');

      const response = await get(`${VAT_RATE}/aggregate?fby_change_set_id=${changeSetId}&fby_format=xml`);
      eq(response.status, 400);
      deq(await response.json(), { error: "Query parameter 'fby_format' must be 'json' or 'csv'" });
      eq((await get(`${VAT_RATE}/aggregate?fby_change_set_id=${changeSetId}&fby_format=json`)).headers.get('Content-Type'), 'application/json');
    });

    it('should respond with 400 for a format that is repeated', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_CHANGE_SET_1);
      const changeSetId = await getChangeSetId('2020 VAT Rates');

      const response = await get(`${VAT_RATE}/aggregate?fby_change_set_id=${changeSetId}&fby_format=csv&fby_format=csv`);
      eq(response.status, 400);
      deq(await response.json(), { error: "Query parameter 'fby_format' must not be repeated" });
    });

    it('should not serve the delta in a format', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_CHANGE_SET_1);
      const changeSetId = await getChangeSetId('2020 VAT Rates');

      for (const format of ['csv', 'json']) {
        const response = await get(`${VAT_RATE}/delta?fby_change_set_id=${changeSetId}&fby_format=${format}`);
        eq(response.status, 400, format);
        deq(await response.json(), { error: "Entity 'VAT Rate v1' has no key field 'fby_format'; its key fields are 'type'" }, format);
      }
    });
  });

  describe('Fields added later', () => {

    const ALTER_PARK = YAML.stringify([{ operation: 'ALTER_ENTITY', name: 'park', version: 1, add: { opened: 'DATE' } }]);
    const ADD_2020_PARKS = addChangeSet('2020 Parks', '2020-01-01T00:00:00.000Z', [{ entity: 'park', version: 1, action: 'SET', data: [{ code: 'DC', name: 'Devon Cliffs', opened: '1998-05-01' }] }]);
    const ADD_2021_PARKS = addChangeSet('2021 Parks', '2021-01-01T00:00:00.000Z', [{ entity: 'park', version: 1, action: 'SET', data: [{ code: 'DC', name: 'Devon Cliffs', opened: '1998-05-01' }] }]);

    it('should leave a field that ALTER_ENTITY added out of the aggregate below its since', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_PARK_CHANGE_SET, ALTER_PARK, ADD_2020_PARKS);
      const before = `/entities/park/v1/aggregate?fby_change_set_id=${await getChangeSetId('2019 Parks')}`;
      const from = `/entities/park/v1/aggregate?fby_change_set_id=${await getChangeSetId('2020 Parks')}`;

      deq(await (await get(before)).json(), [{ code: 'DC', name: 'Devon Cliffs' }, { code: 'GA', name: 'Greenacres' }, { code: 'PV', name: 'Primrose Valley' }]);
      deq(await (await get(from)).json(), [{ code: 'DC', name: 'Devon Cliffs', opened: '1998-05-01' }, { code: 'GA', name: 'Greenacres', opened: null }, { code: 'PV', name: 'Primrose Valley', opened: null }]);
      eq(await getHeader(before), 'code,name');
      eq(await getHeader(from), 'code,name,opened');
    });

    it('should leave a field that ALTER_ENTITY added out of the delta below its since, and out of previous at the change set that first carries it', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_PARK_CHANGE_SET, ALTER_PARK, ADD_2020_PARKS, ADD_2021_PARKS);
      const before = `/entities/park/v1/delta?fby_change_set_id=${await getChangeSetId('2019 Parks')}`;
      const from = `/entities/park/v1/delta?fby_change_set_id=${await getChangeSetId('2020 Parks')}`;
      const after = `/entities/park/v1/delta?fby_change_set_id=${await getChangeSetId('2021 Parks')}`;

      deq((await (await get(before)).json())[0], { action: 'SET', record: { code: 'DC', name: 'Devon Cliffs' }, previous: null });
      deq(await (await get(from)).json(), [{ action: 'SET', record: { code: 'DC', name: 'Devon Cliffs', opened: '1998-05-01' }, previous: { code: 'DC', name: 'Devon Cliffs' } }]);
      deq(await (await get(after)).json(), [{ action: 'SET', record: { code: 'DC', name: 'Devon Cliffs', opened: '1998-05-01' }, previous: { code: 'DC', name: 'Devon Cliffs', opened: '1998-05-01' } }]);
    });

    it('should serve a field that ALTER_ENTITY added as a string or a number as it declares, from its since', async (t) => {
      const alter = YAML.stringify([{ operation: 'ALTER_ENTITY', name: 'park', version: 1, add: { rating: { type: 'NUMERIC(3,1)', json: 'number' }, visitors: { type: 'BIGINT', json: 'string' } } }]);
      const rate = (description, effective, rating) => addChangeSet(description, effective, [{ entity: 'park', version: 1, action: 'SET', data: [{ code: 'DC', name: 'Devon Cliffs', rating, visitors: '9007199254740993' }] }]);
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_PARK_CHANGE_SET, alter, rate('2020 Parks', '2020-01-01T00:00:00.000Z', '4.50'), rate('2021 Parks', '2021-01-01T00:00:00.000Z', '5.00'));
      const first = await getChangeSetId('2020 Parks');
      const second = await getChangeSetId('2021 Parks');

      const records = await (await get(`/entities/park/v1/aggregate?fby_change_set_id=${first}&code=DC`)).json();
      deepStrictEqual(records, [{ code: 'DC', name: 'Devon Cliffs', rating: 4.5, visitors: '9007199254740993' }]);

      deepStrictEqual(await (await get(`/entities/park/v1/delta?fby_change_set_id=${first}`)).json(), [
        { action: 'SET', record: { code: 'DC', name: 'Devon Cliffs', rating: 4.5, visitors: '9007199254740993' }, previous: { code: 'DC', name: 'Devon Cliffs' } },
      ]);
      deepStrictEqual(await (await get(`/entities/park/v1/delta?fby_change_set_id=${second}`)).json(), [
        { action: 'SET', record: { code: 'DC', name: 'Devon Cliffs', rating: 5, visitors: '9007199254740993' }, previous: { code: 'DC', name: 'Devon Cliffs', rating: 4.5, visitors: '9007199254740993' } },
      ]);
      eq(await (await get(`/entities/park/v1/aggregate?fby_change_set_id=${second}&code=DC&fby_format=csv`)).text(), 'code,name,rating,visitors\r\nDC,Devon Cliffs,5,9007199254740993\r\n');
    });
  });

  describe('Errors', () => {

    it('should respond with 400 when fby_change_set_id is missing', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_CHANGE_SET_1);

      for (const view of VIEWS) {
        const response = await get(`${VAT_RATE}/${view}`);
        eq(response.status, 400, view);
        eq(response.headers.get('Cache-Control'), 'no-cache', view);
        deq(await response.json(), { error: "Missing query parameter 'fby_change_set_id'" }, view);
      }
    });

    it('should respond with 400 for a change set that does not exist', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_CHANGE_SET_1);

      for (const view of VIEWS) {
        const response = await get(`${VAT_RATE}/${view}?fby_change_set_id=2000000000`);
        eq(response.status, 400, view);
        eq(response.headers.get('Cache-Control'), 'no-cache', view);
        deq(await response.json(), { error: 'Change set 2000000000 does not exist' }, view);
      }
    });

    it('should respond with 400 for a change set id that is not an integer', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_CHANGE_SET_1);

      for (const view of VIEWS) {
        const response = await get(`${VAT_RATE}/${view}?fby_change_set_id=latest`);
        eq(response.status, 400, view);
        deq(await response.json(), { error: "Query parameter 'fby_change_set_id' must be an integer" }, view);
      }
    });

    it('should respond with 404 for an entity that does not exist', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_CHANGE_SET_1);
      const changeSetId = await getChangeSetId('2020 VAT Rates');

      for (const route of ['change-sets', `aggregate?fby_change_set_id=${changeSetId}`, `delta?fby_change_set_id=${changeSetId}`, 'aggregate', 'delta']) {
        const response = await get(`/entities/VAT%20Rate/v2/${route}`);
        eq(response.status, 404, route);
        eq(response.headers.get('Cache-Control'), 'no-cache', route);
        deq(await response.json(), { error: "Entity 'VAT Rate v2' does not exist" }, route);
      }
    });

    it('should respond with 400 for an entity name that cannot be decoded', async () => {
      for (const route of ['change-sets', 'aggregate?fby_change_set_id=1', 'delta?fby_change_set_id=1']) {
        const response = await get(`/entities/VAT%E0%A4%A/v1/${route}`);
        eq(response.status, 400, route);
        deq(await response.json(), { error: "Malformed entity name 'VAT%E0%A4%A'" }, route);
      }
    });

    it('should respond with 404 for a path beneath an entity that is not one of the routes', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_CHANGE_SET_1);

      for (const route of ['records', 'aggregate/1', 'delta/', 'change-sets/1']) {
        eq((await get(`${VAT_RATE}/${route}`)).status, 404, route);
      }
    });
  });

  describe('Routing', () => {

    it('should respond to HEAD requests with the status and headers of GET and no body', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_CHANGE_SET_1);
      const changeSetId = await getChangeSetId('2020 VAT Rates');

      for (const route of ['change-sets', `aggregate?fby_change_set_id=${changeSetId}&fby_page_size=2&fby_format=csv`, `delta?fby_change_set_id=${changeSetId}&fby_page_size=2`]) {
        const expected = await get(`${VAT_RATE}/${route}`);
        const response = await filby.fetchAdmin(new Request(`http://localhost${VAT_RATE}/${route}`, { method: 'HEAD' }));
        eq(response.status, 200, route);
        deq([...response.headers], [...expected.headers], route);
        eq(await response.text(), '', route);
      }
    });

    it('should leave the entity declaration and the other administrative routes as they were', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);

      for (const route of ['/entities', VAT_RATE, '/projections/VAT%20Rates/v1/change-sets', `${VAT_RATE}?fby_change_set_id=1&colour=red`]) {
        const response = await get(route);
        eq(response.status, 200, route);
        eq(response.headers.get('Content-Type'), 'application/json', route);
        eq(response.headers.get('Cache-Control'), 'no-cache', route);
        eq(response.headers.get('X-Total-Count'), null, route);
      }
      eq((await get('/status')).headers.get('Cache-Control'), 'no-store');
    });

    it('should not serve entity data from fetchProjections', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);
      const changeSetId = await getChangeSetId('2020 VAT Rates');

      for (const route of ['change-sets', `aggregate?fby_change_set_id=${changeSetId}`, `delta?fby_change_set_id=${changeSetId}`]) {
        const response = await filby.fetchProjections(new Request(`http://localhost${VAT_RATE}/${route}`));
        eq(response.status, 404, route);
      }
    });
  });

  describe('OpenAPI', () => {

    it('should describe the three routes in the administrative document', async () => {
      const document = await (await get('/openapi.json')).json();

      const { valid, errors } = await new Validator().validate(document);
      deq(errors, undefined);
      eq(valid, true);

      const changeSets = document.paths['/entities/{name}/v{version}/change-sets'].get;
      deq(changeSets.parameters.map(({ name, required }) => ({ name, required })), [{ name: 'name', required: true }, { name: 'version', required: true }, { name: 'key', required: undefined }]);
      deq(Object.keys(changeSets.responses), ['200', '400', '404']);
      deq(Object.keys(changeSets.responses['200'].content), ['application/json']);

      const paged = [
        { name: 'name', required: true },
        { name: 'version', required: true },
        { name: 'fby_change_set_id', required: true },
        { name: 'key', required: undefined },
        { name: 'fby_after', required: undefined },
        { name: 'fby_before', required: undefined },
        { name: 'fby_page_size', required: undefined },
      ];
      for (const view of VIEWS) {
        const operation = document.paths[`/entities/{name}/v{version}/${view}`].get;
        deq(operation.parameters.find(({ name }) => name === 'fby_page_size').schema, { type: 'integer', minimum: 1, default: 100, maximum: 1000 }, view);
        deq(Object.keys(operation.responses), ['200', '400', '404', '500'], view);
        deq(Object.keys(operation.responses['200'].headers), ['Cache-Control', 'X-Total-Count', 'Link'], view);
      }

      const aggregate = document.paths['/entities/{name}/v{version}/aggregate'].get;
      deq(aggregate.parameters.map(({ name, required }) => ({ name, required })), [...paged, { name: 'fby_format', required: undefined }]);
      deq(aggregate.parameters.find(({ name }) => name === 'fby_format').schema, { type: 'string', enum: ['json', 'csv'], default: 'json' });
      deq(Object.keys(aggregate.responses['200'].content), ['application/json', 'text/csv']);

      const delta = document.paths['/entities/{name}/v{version}/delta'].get;
      deq(delta.parameters.map(({ name, required }) => ({ name, required })), paged);
      deq(Object.keys(delta.responses['200'].content), ['application/json']);
    });

    it('should describe the configured page cap of the aggregate and the delta', async () => {
      const pageSize = async (config, route) => {
        const document = await withFilby(config, async (configured) => (await configured.fetchAdmin(new Request('http://localhost/openapi.json'))).json());
        return document.paths[route].get.parameters.find(({ name }) => name === 'fby_page_size').schema;
      };

      for (const view of VIEWS) {
        deq(await pageSize({ admin: { entityPageMax: 25000 } }, `/entities/{name}/v{version}/${view}`), { type: 'integer', minimum: 1, default: 100, maximum: 25000 }, view);
        deq(await pageSize({ admin: { entityPageMax: 40 } }, `/entities/{name}/v{version}/${view}`), { type: 'integer', minimum: 1, default: 40, maximum: 40 }, view);
        deq(await pageSize({ admin: {} }, `/entities/{name}/v{version}/${view}`), { type: 'integer', minimum: 1, default: 100, maximum: 1000 }, view);
      }
      deq(await pageSize({ admin: { entityPageMax: 40 } }, '/migrations'), { type: 'integer', minimum: 1, default: 100, maximum: 1000 });
    });

    it('should describe the responses of the three routes', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_CHANGE_SET_2);
      await applyLater(t.name, [ADD_CHANGE_SET_1, ADD_CHANGE_SET_2022].join('\n'));
      const changeSetId = await getChangeSetId('2022 VAT Rates');

      const document = await (await get('/openapi.json')).json();
      const ajv = new Ajv({ strict: false });
      addFormats(ajv);
      ajv.addSchema({ $id: 'admin', ...document });
      const schemaOf = (route) => ajv.compile(JSON.parse(JSON.stringify(document.paths[`/entities/{name}/v{version}/${route}`].get.responses['200'].content['application/json'].schema).replaceAll('#/components', 'admin#/components')));

      const changeSets = await (await get(`${VAT_RATE}/change-sets`)).json();
      deq(changeSets.map(({ reissuedFrom }) => reissuedFrom !== undefined), [false, true, true]);
      const listed = schemaOf('change-sets');
      eq(listed(changeSets), true, JSON.stringify(listed.errors));
      eq(listed([{ ...changeSets[0], migration: null }]), true, JSON.stringify(listed.errors));
      eq(listed([{ ...changeSets[0], migration: { name: '0002.parks.yaml', url: 'https://github.com/acme/refdata/blob/main/migrations/0002.parks.yaml' } }]), true, JSON.stringify(listed.errors));
      eq(listed([{ ...changeSets[0], migration: '0002.parks.yaml' }]), false);
      eq(listed([{ ...changeSets[0], extra: true }]), false);
      eq(listed([{ ...changeSets[0], set: undefined }]), false);

      const records = await (await get(`${VAT_RATE}/aggregate?fby_change_set_id=${changeSetId}`)).json();
      const aggregate = schemaOf('aggregate');
      eq(records.length, 3);
      eq(aggregate(records), true, JSON.stringify(aggregate.errors));

      const entries = await (await get(`${VAT_RATE}/delta?fby_change_set_id=${changeSetId}`)).json();
      const delta = schemaOf('delta');
      deq(entries.map(({ action, previous }) => `${action} ${previous === null ? 'new' : 'existing'}`), ['SET new', 'SET existing', 'SET existing', 'DELETE existing']);
      eq(delta(entries), true, JSON.stringify(delta.errors));
      eq(delta([{ ...entries[0], action: 'POST' }]), false);
      eq(delta([{ ...entries[0], extra: true }]), false);
    });

    it('should leave the three routes out of the document that fetchProjections serves', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);

      const admin = await (await get('/openapi.json')).json();
      deq(Object.keys(admin.paths).filter((route) => /\/(change-sets|aggregate|delta)$/.test(route)), ['/projections/{name}/v{version}/change-sets', '/entities/{name}/v{version}/change-sets', '/entities/{name}/v{version}/aggregate', '/entities/{name}/v{version}/delta']);

      const response = await filby.fetchProjections(new Request('http://localhost/openapi.json'));
      eq(response.status, 200);
      const text = await response.text();
      deq(Object.keys(JSON.parse(text).paths), ['/projections', '/changelog', '/changeset', '/projections/VAT%20Rates/v1']);
      for (const term of ['/entities', 'change-sets', 'aggregate', 'delta', 'EntityChangeSet', 'EntityDelta']) eq(text.includes(term), false, term);
    });
  });

  async function get(route, options) {
    return filby.fetchAdmin(new Request(`http://localhost${route}`), options);
  }

  async function withFilby(settings, use) {
    const configured = new TestFilby({ ...config, ...settings });
    try {
      return await use(configured);
    } finally {
      await configured.stop();
    }
  }

  async function getTypes(response) {
    return (await response.json()).map((entry) => (entry.record ?? entry).type);
  }

  async function getHeader(route) {
    const text = await (await get(`${route}&fby_format=csv`)).text();
    return text.split('\r\n')[0];
  }

  async function getChangeSetId(description) {
    const { rows } = await filby.withTransaction((tx) => tx.query('SELECT id FROM fby_change_set WHERE description = $1 AND superseded_by IS NULL', [description]));
    return rows[0].id;
  }

  async function getChangeSets(...descriptions) {
    const changeSets = [];
    for (const description of descriptions) changeSets.push(await filby.getChangeSet(await getChangeSetId(description)));
    return changeSets;
  }

  async function applyLater(name, script) {
    const slug = name.replace(/ /g, '-').toLowerCase();
    await fs.promises.rm(path.join(import.meta.dirname, 'migrations', `001.${slug}.yaml`), { force: true });
    await fs.promises.writeFile(path.join(import.meta.dirname, 'migrations', `002.${slug}.yaml`), script, { encoding: 'utf-8' });
    return filby.init();
  }
});

function setRates(types) {
  return addChangeSet('2020 VAT Rates', '2020-04-05T00:00:00.000Z', [{ entity: 'VAT Rate', version: 1, action: 'SET', data: types.map((type, index) => ({ type, rate: index })) }]);
}

function addKeyed(type, values) {
  const records = values.map((id, index) => ({ id, note: `n${index}` })).toReversed();
  return YAML.stringify([
    { operation: 'ADD_ENUM', name: 'grade', values: ['Gold', 'Bronze', 'Silver'] },
    { operation: 'ADD_ENTITY', name: 'keyed', version: 1, fields: { id: type, note: 'TEXT' }, key: ['id'] },
    { operation: 'ADD_CHANGE_SET', description: 'Keyed', effective: '2020-01-01T00:00:00.000Z', changes: [{ entity: 'keyed', version: 1, action: 'SET', data: records }] },
  ]);
}

function addChangeSet(description, effective, changes) {
  return YAML.stringify([{ operation: 'ADD_CHANGE_SET', description, effective, changes }]);
}

function loadYaml(filename) {
  return fs.readFileSync(path.join(import.meta.dirname, 'dsl', 'snippets', `${filename}.yaml`), { encoding: 'utf-8' });
}
