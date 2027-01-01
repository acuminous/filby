import fs from 'node:fs';
import path from 'node:path';
import { strictEqual as eq, deepEqual as deq, rejects } from 'node:assert';
import { describe, it, before, beforeEach, after } from 'node:test';
import YAML from 'yaml';
import { PostgresError } from 'pg-error-enum';

import TestFilby from './TestFilby.js';

const { DATA_EXCEPTION } = PostgresError;

const ENTITIES = ['park_v1', 'amenity_v1', 'season_v1', 'park_amenity_v1', 'rate_v1', 'region_v1', 'lodge_v1', 'manager_v1'];

const config = {
  nukeCustomObjects: async (tx) => {
    for (const entity of ENTITIES) {
      await tx.query(`DROP TABLE IF EXISTS ${entity}`);
      await tx.query(`DROP FUNCTION IF EXISTS get_${entity}_aggregate`);
    }
  },
};

const PARK = { operation: 'ADD_ENTITY', name: 'Park', fields: { Code: 'TEXT', Name: 'TEXT' }, key: ['Code'] };
const AMENITY = { operation: 'ADD_ENTITY', name: 'Amenity', fields: { Code: 'TEXT', Name: 'TEXT' }, key: ['Code'] };
const SEASON = { operation: 'ADD_ENTITY', name: 'Season', fields: { 'Park Code': 'TEXT', Type: 'TEXT', Start: 'DATE', End: 'DATE' }, key: ['Park Code', 'Type', 'Start'] };
const PARK_AMENITY = {
  operation: 'ADD_ENTITY',
  name: 'Park Amenity',
  fields: { 'Park Code': { type: 'TEXT', references: 'Park@1' }, 'Amenity Code': { type: 'TEXT', references: 'Amenity@1' } },
  key: ['Park Code', 'Amenity Code'],
};
const LODGE = { operation: 'ADD_ENTITY', name: 'Lodge', fields: { Code: 'TEXT', 'Park Code': { type: 'TEXT', references: 'Park@1' } }, key: ['Code'] };
const SEASON_REFERENCE = { entity: 'Season@1', on: { 'Season Start': 'Start', 'Park Code': 'Park Code', 'Season Type': 'Type' } };
const RATE = {
  operation: 'ADD_ENTITY',
  name: 'Rate',
  fields: { 'Park Code': 'TEXT', 'Season Type': 'TEXT', 'Season Start': 'DATE', Band: 'TEXT', Amount: { type: 'NUMERIC(10,2)', json: 'string' } },
  key: ['Band'],
  references: [SEASON_REFERENCE],
};
const PARK_RATE = { ...RATE, fields: { ...RATE.fields, 'Park Code': { type: 'TEXT', references: 'Park@1' } } };
const REGION = { operation: 'ADD_ENTITY', name: 'Region', fields: { Code: 'TEXT', 'Parent Code': { type: 'TEXT', references: 'Region@1' } }, key: ['Code'] };
const MANAGED_PARK = { operation: 'ADD_ENTITY', name: 'Park', fields: { Code: 'TEXT', 'Manager Code': 'TEXT' }, key: ['Code'] };
const MANAGER = { operation: 'ADD_ENTITY', name: 'Manager', fields: { Code: 'TEXT', 'Park Code': { type: 'TEXT', references: 'Park@1' } }, key: ['Code'] };
const REFER_TO_MANAGER = { operation: 'ALTER_ENTITY', name: 'Park', version: 1, references: { add: [{ entity: 'Manager@1', on: { 'Manager Code': 'Code' } }] } };

const JANUARY = '2027-01-01T00:00:00Z';
const FEBRUARY = '2027-02-01T00:00:00Z';
const MARCH = '2027-03-01T00:00:00Z';
const APRIL = '2027-04-01T00:00:00Z';
const MAY = '2027-05-01T00:00:00Z';

const DC = { Code: 'DC', Name: 'Devon Cliffs' };
const GA = { Code: 'GA', Name: 'Greenacres' };
const POOL = { Code: 'POOL', Name: 'Pool' };
const PEAK = { 'Park Code': 'DC', Type: 'Peak', Start: '2027-06-01', End: '2027-08-31' };

describe('Reference checks', () => {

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

  describe('Rows set', () => {

    it('should accept a row that names a row in force since an earlier change set', async (t) => {
      await apply(t, PARK, AMENITY, PARK_AMENITY, changeSet('January', JANUARY, set('Park', DC), set('Amenity', POOL)));
      await applyLater(t, changeSet('February', FEBRUARY, set('Park Amenity', { 'Park Code': 'DC', 'Amenity Code': 'POOL' })));

      deq(await getRows('park_amenity_v1'), [{ park_code: 'DC', amenity_code: 'POOL' }]);
    });

    it('should accept a row that names a row set later in the same change set', async (t) => {
      await apply(t, PARK, AMENITY, PARK_AMENITY, changeSet('January', JANUARY, set('Park Amenity', { 'Park Code': 'DC', 'Amenity Code': 'POOL' }), set('Amenity', POOL), set('Park', DC)));

      deq(await getRows('park_amenity_v1'), [{ park_code: 'DC', amenity_code: 'POOL' }]);
    });

    it('should refuse a row that names a row which was never set', async (t) => {
      await refuses(t, [PARK, AMENITY, PARK_AMENITY, changeSet('January', JANUARY, set('Park', DC), set('Amenity', POOL), set('Park Amenity', { 'Park Code': 'DC', 'Amenity Code': 'POOL' }, { 'Park Code': 'ZZ', 'Amenity Code': 'POOL' }))],
        "/3/changes/2/data/1 (Park Amenity v1) - Unknown Park Code 'ZZ'. No Park v1 record with this code exists.");
    });

    it('should report a broken reference with the code of a value fault', async (t) => {
      await rejects(() => apply(t, PARK, LODGE, changeSet('January', JANUARY, set('Lodge', { Code: 'L1', 'Park Code': 'ZZ' }))), (err) => {
        eq(err.code, DATA_EXCEPTION);
        return true;
      });
    });

    it('should apply none of a migration that breaks a reference', async (t) => {
      await rejects(() => apply(t, PARK, LODGE, changeSet('January', JANUARY, set('Lodge', { Code: 'L1', 'Park Code': 'ZZ' }))));

      deq(await query('SELECT (SELECT count(*)::INT FROM fby_entity) AS entities, (SELECT count(*)::INT FROM fby_change_set) AS change_sets'), [{ entities: 0, change_sets: 0 }]);
    });

    it('should refuse a row that names a row deleted by an earlier change set', async (t) => {
      await apply(t, PARK, LODGE, changeSet('January', JANUARY, set('Park', DC)), changeSet('February', FEBRUARY, remove('Park', { Code: 'DC' })));
      await refusesLater(t, [changeSet('March', MARCH, set('Lodge', { Code: 'L1', 'Park Code': 'DC' }))],
        "/0/changes/0/data/0 (Lodge v1) - Park Code 'DC' exists, but no Park v1 record with this code is in force on 1 March 2027.");
    });

    it('should refuse a row that names a row deleted by the same change set', async (t) => {
      await apply(t, PARK, LODGE, changeSet('January', JANUARY, set('Park', DC)));
      await refusesLater(t, [changeSet('February', FEBRUARY, set('Lodge', { Code: 'L1', 'Park Code': 'DC' }), remove('Park', { Code: 'DC' }))],
        "/0/changes/0/data/0 (Lodge v1) - Park Code 'DC' exists, but no Park v1 record with this code is in force on 1 February 2027.");
    });

    it('should refuse a row that names a row which only a later change set adds', async (t) => {
      await refuses(t, [PARK, LODGE, changeSet('January', JANUARY, set('Lodge', { Code: 'L1', 'Park Code': 'DC' })), changeSet('February', FEBRUARY, set('Park', DC))],
        "/2/changes/0/data/0 (Lodge v1) - Unknown Park Code 'DC'. No Park v1 record with this code exists.");
    });

    it('should accept a row that names a row set again after it was deleted', async (t) => {
      await apply(t, PARK, LODGE, changeSet('January', JANUARY, set('Park', DC)), changeSet('February', FEBRUARY, remove('Park', { Code: 'DC' })), changeSet('March', MARCH, set('Park', DC)));
      await applyLater(t, changeSet('April', APRIL, set('Lodge', { Code: 'L1', 'Park Code': 'DC' })));

      deq(await getRows('lodge_v1'), [{ code: 'L1', park_code: 'DC' }]);
    });

    it('should refuse a row whose reference is changed to a row not in force', async (t) => {
      await apply(t, PARK, LODGE, changeSet('January', JANUARY, set('Park', DC), set('Lodge', { Code: 'L1', 'Park Code': 'DC' })));
      await refusesLater(t, [changeSet('February', FEBRUARY, set('Lodge', { Code: 'L1', 'Park Code': 'GA' }))],
        "/0/changes/0/data/0 (Lodge v1) - Unknown Park Code 'GA'. No Park v1 record with this code exists.");
    });

    it('should check the second reference of a row whose first holds', async (t) => {
      await refuses(t, [PARK, AMENITY, PARK_AMENITY, changeSet('January', JANUARY, set('Park', DC), set('Park Amenity', { 'Park Code': 'DC', 'Amenity Code': 'SPA' }))],
        "/3/changes/1/data/0 (Park Amenity v1) - Unknown Amenity Code 'SPA'. No Amenity v1 record with this code exists.");
    });

    it('should report the first row that breaks a reference', async (t) => {
      await refuses(t, [PARK, AMENITY, PARK_AMENITY, changeSet('January', JANUARY, set('Park', DC), set('Amenity', POOL), set('Park Amenity', { 'Park Code': 'DC', 'Amenity Code': 'POOL' }, { 'Park Code': 'DC', 'Amenity Code': 'SPA' }, { 'Park Code': 'ZZ', 'Amenity Code': 'POOL' }))],
        "/3/changes/2/data/1 (Park Amenity v1) - Unknown Amenity Code 'SPA'. No Amenity v1 record with this code exists.");
    });

    it('should report the broken reference of the first frame before that of a later one', async (t) => {
      await refuses(t, [PARK, AMENITY, PARK_AMENITY, LODGE, changeSet('January', JANUARY, set('Park Amenity', { 'Park Code': 'DC', 'Amenity Code': 'POOL' }), set('Lodge', { Code: 'L1', 'Park Code': 'ZZ' }), set('Park', DC))],
        "/4/changes/0/data/0 (Park Amenity v1) - Unknown Amenity Code 'POOL'. No Amenity v1 record with this code exists.");
    });

    it('should not check a referring field that is empty', async (t) => {
      await apply(t, PARK, LODGE, changeSet('January', JANUARY, set('Lodge', { Code: 'L1' }, { Code: 'L2', 'Park Code': null }, { Code: 'L3', 'Park Code': '' })));

      deq(await getRows('lodge_v1'), [{ code: 'L1', park_code: null }, { code: 'L2', park_code: null }, { code: 'L3', park_code: null }]);
    });

    it('should not check the fields of a row that is deleted', async (t) => {
      await apply(t, PARK, LODGE, changeSet('January', JANUARY, set('Park', DC), set('Lodge', { Code: 'L1', 'Park Code': 'DC' })));
      await applyLater(t, changeSet('February', FEBRUARY, remove('Lodge', { Code: 'L1', 'Park Code': 'ZZ' })));

      deq(await getInForce('Lodge'), []);
    });

    it('should check each change set of a migration by itself', async (t) => {
      await refuses(t, [PARK, LODGE, changeSet('January', JANUARY, set('Park', DC), set('Lodge', { Code: 'L1', 'Park Code': 'DC' })), changeSet('February', FEBRUARY, set('Lodge', { Code: 'L2', 'Park Code': 'GA' })), changeSet('March', MARCH, set('Park', GA))],
        "/3/changes/0/data/0 (Lodge v1) - Unknown Park Code 'GA'. No Park v1 record with this code exists.");
    });

    it('should give the file and row of a broken reference in a csv file', async (t) => {
      const source = writeCsv(t, 'fby_action,Code,Park Code\nSET,L1,DC\n\nSET,L2,ZZ\n');
      await refuses(t, [PARK, LODGE, changeSet('January', JANUARY, set('Park', DC), { entity: 'Lodge@1', source })],
        `${source}:4 (Lodge v1) - Unknown Park Code 'ZZ'. No Park v1 record with this code exists.`);
    });

    it('should accept 2,500 rows of a csv file whose first row names its last', async (t) => {
      const source = writeCsv(t, ['fby_action,Code,Parent Code', 'SET,R0,R2499'].concat(Array.from({ length: 2499 }, (_, i) => `SET,R${i + 1},`)).join('\n'));
      await apply(t, REGION, changeSet('January', JANUARY, { entity: 'Region@1', source }));

      deq(await query("SELECT count(*)::INT AS rows, count(parent_code)::INT AS parents FROM region_v1"), [{ rows: 2500, parents: 1 }]);
    });

    it('should refuse 2,500 rows of a csv file whose only broken reference is in the last thousand', async (t) => {
      const source = writeCsv(t, ['fby_action,Code,Parent Code'].concat(Array.from({ length: 2500 }, (_, i) => `SET,R${i},${i === 2400 ? 'R9999' : i === 0 ? '' : `R${i - 1}`}`)).join('\n'));
      await refuses(t, [REGION, changeSet('January', JANUARY, { entity: 'Region@1', source })],
        `${source}:2402 (Region v1) - Unknown Parent Code 'R9999'. No Region v1 record with this code exists.`);
    });

    it('should check rows written after a reference is added to an entity', async (t) => {
      const lodge = { ...LODGE, fields: { Code: 'TEXT', 'Park Code': 'TEXT' } };
      await apply(t, PARK, lodge, changeSet('January', JANUARY, set('Lodge', { Code: 'L1' })), { operation: 'ALTER_ENTITY', name: 'Lodge', version: 1, references: { add: [{ entity: 'Park@1', on: { 'Park Code': 'Code' } }] } });
      await refusesLater(t, [changeSet('February', FEBRUARY, set('Lodge', { Code: 'L2', 'Park Code': 'YY' }))],
        "/0/changes/0/data/0 (Lodge v1) - Unknown Park Code 'YY'. No Park v1 record with this code exists.");
    });

    it('should refuse to delete a row named by a row written before the reference was added', async (t) => {
      const lodge = { ...LODGE, fields: { Code: 'TEXT', 'Park Code': 'TEXT' } };
      await apply(t, PARK, lodge, changeSet('January', JANUARY, set('Park', DC), set('Lodge', { Code: 'L1', 'Park Code': 'DC' })), { operation: 'ALTER_ENTITY', name: 'Lodge', version: 1, references: { add: [{ entity: 'Park@1', on: { 'Park Code': 'Code' } }] } });
      await refusesLater(t, [changeSet('February', FEBRUARY, remove('Park', { Code: 'DC' }))],
        "/0/changes/0/data/0 (Park v1) - Code 'DC' is still referenced by 1 Lodge v1 record.");
    });

    it('should not check rows written after a reference is dropped', async (t) => {
      await apply(t, PARK, LODGE, { operation: 'ALTER_ENTITY', name: 'Lodge', version: 1, references: { drop: [{ entity: 'Park@1', on: { 'Park Code': 'Code' } }] } });
      await applyLater(t, changeSet('January', JANUARY, set('Lodge', { Code: 'L1', 'Park Code': 'ZZ' })));

      deq(await getRows('lodge_v1'), [{ code: 'L1', park_code: 'ZZ' }]);
    });
  });

  describe('Compound references', () => {

    it('should accept a row that names every field of a key in force', async (t) => {
      await apply(t, SEASON, RATE, changeSet('January', JANUARY, set('Season', PEAK), set('Rate', { Band: 'A', 'Park Code': 'DC', 'Season Type': 'Peak', 'Season Start': '2027-06-01' })));

      deq((await getInForce('Rate')).map(({ band }) => band), ['A']);
    });

    it('should refuse a row whose fields together name no row in force', async (t) => {
      await refuses(t, [SEASON, RATE, changeSet('January', JANUARY, set('Season', PEAK), set('Rate', { Band: 'A', 'Park Code': 'DC', 'Season Type': 'Peak', 'Season Start': '2027-07-01' }))],
        "/2/changes/1/data/0 (Rate v1) - Unknown Park Code 'DC' with Season Type 'Peak' and Season Start '2027-07-01'. No Season v1 record with these values exists.");
    });

    it('should not check a compound reference when any of its fields is empty', async (t) => {
      await apply(t, SEASON, RATE, changeSet('January', JANUARY, set('Rate', { Band: 'A', 'Park Code': 'DC', 'Season Type': 'Peak' }, { Band: 'B', 'Season Start': '2027-06-01' })));

      deq((await getInForce('Rate')).map(({ band }) => band), ['A', 'B']);
    });

    it('should still check another reference on a field of a compound reference that is not checked', async (t) => {
      await refuses(t, [PARK, SEASON, PARK_RATE, changeSet('January', JANUARY, set('Rate', { Band: 'A', 'Park Code': 'DC' }))],
        "/3/changes/0/data/0 (Rate v1) - Unknown Park Code 'DC'. No Park v1 record with this code exists.");
    });

    it('should refuse to delete a row with a compound key that another row names', async (t) => {
      await apply(t, SEASON, RATE, changeSet('January', JANUARY, set('Season', PEAK), set('Rate', { Band: 'A', 'Park Code': 'DC', 'Season Type': 'Peak', 'Season Start': '2027-06-01' })));
      await refusesLater(t, [changeSet('February', FEBRUARY, remove('Season', { 'Park Code': 'DC', Type: 'Peak', Start: '2027-06-01' }))],
        "/0/changes/0/data/0 (Season v1) - Park Code 'DC' with Type 'Peak' and Start '2027-06-01' is still referenced by 1 Rate v1 record.");
    });

    it('should accept the delete of a row with a compound key that shares only some fields with a row in force', async (t) => {
      const offPeak = { 'Park Code': 'DC', Type: 'Off Peak', Start: '2027-06-01', End: '2027-08-31' };
      await apply(t, SEASON, RATE, changeSet('January', JANUARY, set('Season', PEAK, offPeak), set('Rate', { Band: 'A', 'Park Code': 'DC', 'Season Type': 'Peak', 'Season Start': '2027-06-01' })));
      await applyLater(t, changeSet('February', FEBRUARY, remove('Season', { 'Park Code': 'DC', Type: 'Off Peak', Start: '2027-06-01' })));

      deq((await getInForce('Season')).map(({ type }) => type), ['Peak']);
    });
  });

  describe('Rows deleted', () => {

    it('should refuse to delete a row that rows in force name', async (t) => {
      await apply(t, PARK, LODGE, changeSet('January', JANUARY, set('Park', DC, GA), set('Lodge', { Code: 'L1', 'Park Code': 'DC' }, { Code: 'L2', 'Park Code': 'DC' }, { Code: 'L3', 'Park Code': 'GA' })));
      await refusesLater(t, [changeSet('February', FEBRUARY, remove('Park', { Code: 'GA' }, { Code: 'DC' }))],
        "/0/changes/0/data/0 (Park v1) - Code 'GA' is still referenced by 1 Lodge v1 record.");
    });

    it('should say how many rows still name the row deleted', async (t) => {
      await apply(t, PARK, LODGE, changeSet('January', JANUARY, set('Park', DC, GA), set('Lodge', { Code: 'L1', 'Park Code': 'DC' }, { Code: 'L2', 'Park Code': 'DC' }, { Code: 'L3', 'Park Code': 'GA' })));
      await refusesLater(t, [changeSet('February', FEBRUARY, set('Park', GA), remove('Park', { Code: 'DC' }))],
        "/0/changes/1/data/0 (Park v1) - Code 'DC' is still referenced by 2 Lodge v1 records.");
    });

    it('should report a deleted row with the code of a value fault', async (t) => {
      await apply(t, PARK, LODGE, changeSet('January', JANUARY, set('Park', DC), set('Lodge', { Code: 'L1', 'Park Code': 'DC' })));
      await rejects(() => applyLater(t, changeSet('February', FEBRUARY, remove('Park', { Code: 'DC' }))), (err) => {
        eq(err.code, DATA_EXCEPTION);
        return true;
      });
    });

    it('should accept the delete of a row when the same change set deletes the rows that name it', async (t) => {
      await apply(t, PARK, LODGE, changeSet('January', JANUARY, set('Park', DC), set('Lodge', { Code: 'L1', 'Park Code': 'DC' })));
      await applyLater(t, changeSet('February', FEBRUARY, remove('Park', { Code: 'DC' }), remove('Lodge', { Code: 'L1' })));

      deq(await getInForce('Park'), []);
      deq(await getInForce('Lodge'), []);
    });

    it('should accept the delete of a row when the same change set moves the rows that name it', async (t) => {
      await apply(t, PARK, LODGE, changeSet('January', JANUARY, set('Park', DC, GA), set('Lodge', { Code: 'L1', 'Park Code': 'DC' })));
      await applyLater(t, changeSet('February', FEBRUARY, remove('Park', { Code: 'DC' }), set('Lodge', { Code: 'L1', 'Park Code': 'GA' })));

      deq(await getInForce('Lodge'), [{ code: 'L1', park_code: 'GA' }]);
    });

    it('should accept the delete of a row when the same change set empties the field that names it', async (t) => {
      await apply(t, PARK, LODGE, changeSet('January', JANUARY, set('Park', DC), set('Lodge', { Code: 'L1', 'Park Code': 'DC' })));
      await applyLater(t, changeSet('February', FEBRUARY, remove('Park', { Code: 'DC' }), set('Lodge', { Code: 'L1' })));

      deq(await getInForce('Lodge'), [{ code: 'L1', park_code: null }]);
    });

    it('should accept the delete of a row that only rows no longer in force name', async (t) => {
      await apply(t, PARK, LODGE,
        changeSet('January', JANUARY, set('Park', DC, GA), set('Lodge', { Code: 'L1', 'Park Code': 'DC' }, { Code: 'L2', 'Park Code': 'DC' })),
        changeSet('February', FEBRUARY, remove('Lodge', { Code: 'L1' }), set('Lodge', { Code: 'L2', 'Park Code': 'GA' })));
      await applyLater(t, changeSet('March', MARCH, remove('Park', { Code: 'DC' })));

      deq(await getInForce('Park'), [GA].map(lower));
    });

    it('should accept the delete of a row that no row names', async (t) => {
      await apply(t, PARK, LODGE, changeSet('January', JANUARY, set('Park', DC, GA), set('Lodge', { Code: 'L1', 'Park Code': 'DC' }, { Code: 'L2' })));
      await applyLater(t, changeSet('February', FEBRUARY, remove('Park', { Code: 'GA' })));

      deq(await getInForce('Park'), [DC].map(lower));
    });

    it('should report the deleted row named through the first reference when two entities name it', async (t) => {
      await apply(t, PARK, AMENITY, PARK_AMENITY, LODGE, changeSet('January', JANUARY, set('Park', DC), set('Amenity', POOL), set('Park Amenity', { 'Park Code': 'DC', 'Amenity Code': 'POOL' }), set('Lodge', { Code: 'L1', 'Park Code': 'DC' })));
      await refusesLater(t, [changeSet('February', FEBRUARY, remove('Park', { Code: 'DC' }))],
        "/0/changes/0/data/0 (Park v1) - Code 'DC' is still referenced by 1 Park Amenity v1 record.");
    });

    it('should report whichever of a row set and a row deleted comes first', async (t) => {
      await apply(t, PARK, LODGE, changeSet('January', JANUARY, set('Park', DC), set('Lodge', { Code: 'L1', 'Park Code': 'DC' })));
      await refusesLater(t, [changeSet('February', FEBRUARY, remove('Park', { Code: 'DC' }), set('Lodge', { Code: 'L2', 'Park Code': 'ZZ' }))],
        "/0/changes/0/data/0 (Park v1) - Code 'DC' is still referenced by 1 Lodge v1 record.");
    });

    it('should give the file and row of a deleted row in a csv file', async (t) => {
      const source = writeCsv(t, 'fby_action,Code,Name\nSET,GA,Greenacres\nDELETE,DC,\n');
      await apply(t, PARK, LODGE, changeSet('January', JANUARY, set('Park', DC), set('Lodge', { Code: 'L1', 'Park Code': 'DC' })));
      await refusesLater(t, [changeSet('February', FEBRUARY, { entity: 'Park@1', source })],
        `${source}:3 (Park v1) - Code 'DC' is still referenced by 1 Lodge v1 record.`);
    });
  });

  describe('References to the same entity', () => {

    it('should accept a row that names a row of its own entity set later in the same change set', async (t) => {
      await apply(t, REGION, changeSet('January', JANUARY, set('Region', { Code: 'DEVON', 'Parent Code': 'SW' }, { Code: 'SW' })));

      deq(await getInForce('Region'), [{ code: 'DEVON', parent_code: 'SW' }, { code: 'SW', parent_code: null }]);
    });

    it('should accept a row that names itself', async (t) => {
      await apply(t, REGION, changeSet('January', JANUARY, set('Region', { Code: 'UK', 'Parent Code': 'UK' })));

      deq(await getInForce('Region'), [{ code: 'UK', parent_code: 'UK' }]);
    });

    it('should refuse a row that names a row of its own entity not in force', async (t) => {
      await refuses(t, [REGION, changeSet('January', JANUARY, set('Region', { Code: 'SW' }, { Code: 'DEVON', 'Parent Code': 'SE' }))],
        "/1/changes/0/data/1 (Region v1) - Unknown Parent Code 'SE'. No Region v1 record with this code exists.");
    });

    it('should refuse to delete a row that a row of its own entity names', async (t) => {
      await apply(t, REGION, changeSet('January', JANUARY, set('Region', { Code: 'SW' }, { Code: 'DEVON', 'Parent Code': 'SW' })));
      await refusesLater(t, [changeSet('February', FEBRUARY, remove('Region', { Code: 'SW' }))],
        "/0/changes/0/data/0 (Region v1) - Code 'SW' is still referenced by 1 Region v1 record.");
    });

    it('should accept the delete of a row together with the rows of its own entity that name it', async (t) => {
      await apply(t, REGION, changeSet('January', JANUARY, set('Region', { Code: 'SW' }, { Code: 'DEVON', 'Parent Code': 'SW' })));
      await applyLater(t, changeSet('February', FEBRUARY, remove('Region', { Code: 'SW' }, { Code: 'DEVON' })));

      deq(await getInForce('Region'), []);
    });

    it('should accept the delete of a row that names itself', async (t) => {
      await apply(t, REGION, changeSet('January', JANUARY, set('Region', { Code: 'UK', 'Parent Code': 'UK' })));
      await applyLater(t, changeSet('February', FEBRUARY, remove('Region', { Code: 'UK' })));

      deq(await getInForce('Region'), []);
    });
  });

  describe('Entities that refer to each other', () => {

    it('should accept rows of two entities that name each other in one change set', async (t) => {
      await apply(t, MANAGED_PARK, MANAGER, REFER_TO_MANAGER, changeSet('January', JANUARY, set('Park', { Code: 'DC', 'Manager Code': 'M1' }), set('Manager', { Code: 'M1', 'Park Code': 'DC' })));

      deq(await getInForce('Park'), [{ code: 'DC', manager_code: 'M1' }]);
      deq(await getInForce('Manager'), [{ code: 'M1', park_code: 'DC' }]);
    });

    it('should refuse a row of the first entity that names a row of the second not in force', async (t) => {
      await refuses(t, [MANAGED_PARK, MANAGER, REFER_TO_MANAGER, changeSet('January', JANUARY, set('Park', { Code: 'DC', 'Manager Code': 'M2' }), set('Manager', { Code: 'M1', 'Park Code': 'DC' }))],
        "/3/changes/0/data/0 (Park v1) - Unknown Manager Code 'M2'. No Manager v1 record with this code exists.");
    });

    it('should refuse to delete one of two rows that name each other', async (t) => {
      await apply(t, MANAGED_PARK, MANAGER, REFER_TO_MANAGER, changeSet('January', JANUARY, set('Park', { Code: 'DC', 'Manager Code': 'M1' }), set('Manager', { Code: 'M1', 'Park Code': 'DC' })));
      await refusesLater(t, [changeSet('February', FEBRUARY, remove('Manager', { Code: 'M1' }))],
        "/0/changes/0/data/0 (Manager v1) - Code 'M1' is still referenced by 1 Park v1 record.");
    });

    it('should accept the delete of two rows that name each other in one change set', async (t) => {
      await apply(t, MANAGED_PARK, MANAGER, REFER_TO_MANAGER, changeSet('January', JANUARY, set('Park', { Code: 'DC', 'Manager Code': 'M1' }), set('Manager', { Code: 'M1', 'Park Code': 'DC' })));
      await applyLater(t, changeSet('February', FEBRUARY, remove('Manager', { Code: 'M1' }), remove('Park', { Code: 'DC' })));

      deq(await getInForce('Park'), []);
      deq(await getInForce('Manager'), []);
    });
  });

  describe('The date of a broken reference', () => {

    const DELETED = [PARK, LODGE, changeSet('January', JANUARY, set('Park', DC))];
    const names = (effective) => [changeSet('Closed', '2027-01-15T00:00:00Z', remove('Park', { Code: 'DC' })), changeSet('Lodges', effective, set('Lodge', { Code: 'L1', 'Park Code': 'DC' }))];
    const refused = (when) => `/1/changes/0/data/0 (Lodge v1) - Park Code 'DC' exists, but no Park v1 record with this code is in force on ${when}.`;

    it('should give the day alone when the change set takes effect at midnight UTC', async (t) => {
      await apply(t, ...DELETED);
      await refusesLater(t, names('2027-05-01T00:00:00Z'), refused('1 May 2027'));
    });

    it('should give the date in UTC when the effective date is written with an offset', async (t) => {
      await apply(t, ...DELETED);
      await refusesLater(t, names('2027-05-01T01:00:00+01:00'), refused('1 May 2027'));
    });

    it('should add the time when the change set does not take effect at midnight UTC', async (t) => {
      await apply(t, ...DELETED);
      await refusesLater(t, names('2027-12-31T23:30:00-03:00'), refused('1 January 2028 at 02:30 UTC'));
    });

    it('should add the seconds when they are not zero', async (t) => {
      await apply(t, ...DELETED);
      await refusesLater(t, names('2027-05-01T14:30:10Z'), refused('1 May 2027 at 14:30:10 UTC'));
    });

    it('should add a fraction of a second when there is one', async (t) => {
      await apply(t, ...DELETED);
      await refusesLater(t, names('2027-05-01T14:30:00.250Z'), refused('1 May 2027 at 14:30:00.25 UTC'));
    });

    it('should give the same date whatever the time zone of the session that applies the migration', async (t) => {
      const other = new TestFilby({ ...config, database: { user: 'fby_test', password: 'fby_test', options: '-c TimeZone=Pacific/Auckland' } });
      try {
        await fs.promises.writeFile(path.join(import.meta.dirname, 'migrations', filename(t)), YAML.stringify([...DELETED, ...names('2027-05-01T14:30:00Z')]), { encoding: 'utf-8' });
        await rejects(() => other.init(), (err) => {
          eq(err.message, `${filename(t)}: /4/changes/0/data/0 (Lodge v1) - Park Code 'DC' exists, but no Park v1 record with this code is in force on 1 May 2027 at 14:30 UTC.`);
          return true;
        });
        deq((await other.withTransaction((tx) => tx.query("SELECT current_setting('TimeZone') AS zone"))).rows, [{ zone: 'Pacific/Auckland' }]);
      } finally {
        await other.stop();
      }
    });

    it('should write the date the same whatever the time zone, date style and language of the session', async () => {
      const rows = await filby.withTransaction(async (tx) => {
        await tx.query("SET LOCAL TimeZone = 'Pacific/Auckland'");
        await tx.query("SET LOCAL DateStyle = 'German, DMY'");
        await tx.query("SET LOCAL lc_time = 'C'");
        return (await tx.query("SELECT now()::DATE::TEXT ~ '^\\d{2}\\.\\d{2}\\.\\d{4}$' AS german, fby_reference_date('2027-05-01T00:00:00Z') AS day, fby_reference_date('2027-12-31T23:30:00-03:00') AS time")).rows;
      });

      deq(rows, [{ german: true, day: '1 May 2027', time: '1 January 2028 at 02:30 UTC' }]);
    });
  });

  describe('Change sets with one effective date', () => {

    it('should check a change set after an earlier one with the same effective date', async (t) => {
      await apply(t, PARK, LODGE, changeSet('January', JANUARY, set('Park', DC)), changeSet('February', FEBRUARY, remove('Park', { Code: 'DC' })));
      await refusesLater(t, [changeSet('Also February', FEBRUARY, set('Lodge', { Code: 'L1', 'Park Code': 'DC' }))],
        "/0/changes/0/data/0 (Lodge v1) - Park Code 'DC' exists, but no Park v1 record with this code is in force on 1 February 2027.");
    });

    it('should accept a change set that names a row set by an earlier one with the same effective date', async (t) => {
      await apply(t, PARK, LODGE, changeSet('January', JANUARY, set('Park', DC)));
      await applyLater(t, changeSet('Also January', JANUARY, set('Lodge', { Code: 'L1', 'Park Code': 'DC' })));

      deq(await getInForce('Lodge'), [{ code: 'L1', park_code: 'DC' }]);
    });
  });

  describe('Change sets with an earlier effective date', () => {

    it('should accept a change set with an earlier effective date that breaks no later change set', async (t) => {
      await apply(t, PARK, LODGE, changeSet('January', JANUARY, set('Park', DC)), changeSet('March', MARCH, set('Lodge', { Code: 'L1', 'Park Code': 'DC' })));
      await applyLater(t, changeSet('February', FEBRUARY, set('Park', GA), set('Lodge', { Code: 'L2', 'Park Code': 'DC' })));

      deq(await getInForce('Lodge'), [{ code: 'L1', park_code: 'DC' }, { code: 'L2', park_code: 'DC' }]);
      deq(await getTimeline(), ['January', 'February', 'March']);
    });

    it('should refuse a row that names a row not in force at its own change set though a later one sets it', async (t) => {
      await apply(t, PARK, LODGE, changeSet('March', MARCH, set('Park', DC)));
      await refusesLater(t, [changeSet('February', FEBRUARY, set('Lodge', { Code: 'L1', 'Park Code': 'DC' }))],
        "/0/changes/0/data/0 (Lodge v1) - Park Code 'DC' exists, but no Park v1 record with this code is in force on 1 February 2027.");
    });

    it('should refuse a row that names a row which a later change set deletes', async (t) => {
      await apply(t, PARK, LODGE, changeSet('January', JANUARY, set('Park', DC, GA)), changeSet('March', MARCH, remove('Park', { Code: 'DC' })));
      await refusesLater(t, [changeSet('February', FEBRUARY, set('Lodge', { Code: 'L1', 'Park Code': 'GA' }, { Code: 'L2', 'Park Code': 'DC' }))],
        "/0/changes/0/data/1 (Lodge v1) - Park Code 'DC' exists, but no Park v1 record with this code is in force on 1 March 2027 (change set 'March').");
    });

    it('should report a break at a later change set with the code of a value fault', async (t) => {
      await apply(t, PARK, LODGE, changeSet('January', JANUARY, set('Park', DC)), changeSet('March', MARCH, remove('Park', { Code: 'DC' })));
      await rejects(() => applyLater(t, changeSet('February', FEBRUARY, set('Lodge', { Code: 'L1', 'Park Code': 'DC' }))), (err) => {
        eq(err.code, DATA_EXCEPTION);
        return true;
      });
    });

    it('should apply none of a change set that breaks a later one', async (t) => {
      await apply(t, PARK, LODGE, changeSet('January', JANUARY, set('Park', DC)), changeSet('March', MARCH, remove('Park', { Code: 'DC' })));
      await rejects(() => applyLater(t, changeSet('February', FEBRUARY, set('Lodge', { Code: 'L1', 'Park Code': 'DC' }))));

      deq(await getTimeline(), ['January', 'March']);
      deq(await getRows('lodge_v1'), []);
    });

    it('should refuse to delete a row that a later change set names', async (t) => {
      await apply(t, PARK, LODGE, changeSet('January', JANUARY, set('Park', DC)), changeSet('March', MARCH, set('Lodge', { Code: 'L1', 'Park Code': 'DC' }, { Code: 'L2', 'Park Code': 'DC' })));
      await refusesLater(t, [changeSet('February', FEBRUARY, remove('Park', { Code: 'DC' }))],
        "/0/changes/0/data/0 (Park v1) - Code 'DC' is still referenced by 2 Lodge v1 records on 1 March 2027 (change set 'March').");
    });

    it('should name the first later change set that is broken', async (t) => {
      await apply(t, PARK, AMENITY, LODGE,
        changeSet('January', JANUARY, set('Park', DC)),
        changeSet('March', MARCH, set('Amenity', POOL)),
        changeSet('April', APRIL, remove('Park', { Code: 'DC' })),
        changeSet('May', MAY, set('Amenity', POOL)));
      await refusesLater(t, [changeSet('February', FEBRUARY, set('Lodge', { Code: 'L1', 'Park Code': 'DC' }))],
        "/0/changes/0/data/0 (Lodge v1) - Park Code 'DC' exists, but no Park v1 record with this code is in force on 1 April 2027 (change set 'April').");
    });

    it('should accept a row that a later change set moves before it deletes the row named', async (t) => {
      await apply(t, PARK, LODGE, changeSet('January', JANUARY, set('Park', DC, GA)), changeSet('March', MARCH, set('Lodge', { Code: 'L1', 'Park Code': 'GA' }), remove('Park', { Code: 'DC' })));
      await applyLater(t, changeSet('February', FEBRUARY, set('Lodge', { Code: 'L1', 'Park Code': 'DC' })));

      deq(await getInForce('Lodge'), [{ code: 'L1', park_code: 'GA' }]);
      deq(await getTimeline(), ['January', 'February', 'March']);
    });

    it('should accept the delete of a row that a later change set sets again before naming it', async (t) => {
      await apply(t, PARK, LODGE, changeSet('January', JANUARY, set('Park', DC)), changeSet('March', MARCH, set('Park', DC), set('Lodge', { Code: 'L1', 'Park Code': 'DC' })));
      await applyLater(t, changeSet('February', FEBRUARY, remove('Park', { Code: 'DC' })));

      deq(await getInForce('Lodge'), [{ code: 'L1', park_code: 'DC' }]);
    });

    it('should refuse the delete of a row that a later change set names before another sets it again', async (t) => {
      await apply(t, PARK, LODGE,
        changeSet('January', JANUARY, set('Park', DC)),
        changeSet('March', MARCH, set('Lodge', { Code: 'L1', 'Park Code': 'DC' })),
        changeSet('April', APRIL, set('Park', DC)));
      await refusesLater(t, [changeSet('February', FEBRUARY, remove('Park', { Code: 'DC' }))],
        "/0/changes/0/data/0 (Park v1) - Code 'DC' is still referenced by 1 Lodge v1 record on 1 March 2027 (change set 'March').");
    });

    it('should give the file and row in a csv file of a row that breaks a later change set', async (t) => {
      const source = writeCsv(t, 'fby_action,Code,Park Code\nSET,L1,GA\nSET,L2,DC\n');
      await apply(t, PARK, LODGE, changeSet('January', JANUARY, set('Park', DC, GA)), changeSet('March', MARCH, remove('Park', { Code: 'DC' })));
      await refusesLater(t, [changeSet('February', FEBRUARY, { entity: 'Lodge@1', source })],
        `${source}:3 (Lodge v1) - Park Code 'DC' exists, but no Park v1 record with this code is in force on 1 March 2027 (change set 'March').`);
    });

    it('should refuse a change set that breaks a later one earlier in the same migration', async (t) => {
      await apply(t, PARK, LODGE, changeSet('January', JANUARY, set('Park', DC)));
      await refusesLater(t, [changeSet('March', MARCH, set('Lodge', { Code: 'L1', 'Park Code': 'DC' })), changeSet('February', FEBRUARY, remove('Park', { Code: 'DC' }))],
        "/1/changes/0/data/0 (Park v1) - Code 'DC' is still referenced by 1 Lodge v1 record on 1 March 2027 (change set 'March').");
    });

    it('should accept two change sets with earlier effective dates that leave every later change set whole between them', async (t) => {
      await apply(t, PARK, LODGE, changeSet('January', JANUARY, set('Park', DC)), changeSet('April', APRIL, set('Lodge', { Code: 'L1', 'Park Code': 'DC' })));
      await applyLater(t, changeSet('February', FEBRUARY, remove('Park', { Code: 'DC' })), changeSet('March', MARCH, set('Park', DC)));

      deq(await getInForce('Lodge'), [{ code: 'L1', park_code: 'DC' }]);
      deq(await getTimeline(), ['January', 'February', 'March', 'April']);
    });

    it('should give the row of a change set that was itself issued again', async (t) => {
      await apply(t, PARK, AMENITY, LODGE, changeSet('January', JANUARY, set('Park', DC, GA)), changeSet('May', MAY, remove('Park', { Code: 'DC' })));
      await refusesLater(t, [changeSet('March', MARCH, set('Lodge', { Code: 'L1', 'Park Code': 'GA' }, { Code: 'L2', 'Park Code': 'DC' })), changeSet('February', FEBRUARY, set('Amenity', POOL))],
        "/0/changes/0/data/1 (Lodge v1) - Park Code 'DC' exists, but no Park v1 record with this code is in force on 1 May 2027 (change set 'May').");
    });

    it('should judge a change set against the rows left by the last of later ones that have the same effective date as each other', async (t) => {
      await apply(t, PARK, LODGE,
        changeSet('January', JANUARY, set('Park', DC)),
        changeSet('March', MARCH, set('Lodge', { Code: 'L1', 'Park Code': 'DC' })),
        changeSet('Also March', MARCH, remove('Lodge', { Code: 'L1' })));
      await applyLater(t, changeSet('February', FEBRUARY, remove('Park', { Code: 'DC' })));

      deq(await getTimeline(), ['January', 'February', 'March', 'Also March']);
    });

    it('should refuse a change set that breaks the rows left by the last of later ones that have the same effective date as each other', async (t) => {
      await apply(t, PARK, LODGE,
        changeSet('January', JANUARY, set('Park', DC, GA)),
        changeSet('March', MARCH, set('Lodge', { Code: 'L1', 'Park Code': 'GA' })),
        changeSet('Also March', MARCH, set('Lodge', { Code: 'L1', 'Park Code': 'DC' })));
      await refusesLater(t, [changeSet('February', FEBRUARY, remove('Park', { Code: 'DC' }))],
        "/0/changes/0/data/0 (Park v1) - Code 'DC' is still referenced by 1 Lodge v1 record on 1 March 2027 (change set 'Also March').");
    });

    it('should accept a change set that names a row which one later change set deletes and another with the same effective date sets again', async (t) => {
      await apply(t, PARK, LODGE,
        changeSet('January', JANUARY, set('Park', DC)),
        changeSet('March', MARCH, remove('Park', { Code: 'DC' })),
        changeSet('Also March', MARCH, set('Park', DC)));
      await applyLater(t, changeSet('February', FEBRUARY, set('Lodge', { Code: 'L1', 'Park Code': 'DC' })));

      deq(await getInForce('Lodge'), [{ code: 'L1', park_code: 'DC' }]);
    });

    it('should name the later change set that wrote the row which still refers to a record, when a change set with an earlier effective date deletes it', async (t) => {
      await apply(t, PARK, LODGE,
        changeSet('January', JANUARY, set('Park', DC, GA)),
        changeSet('March', MARCH, set('Lodge', { Code: 'L1', 'Park Code': 'DC' })),
        changeSet('Also March', MARCH, set('Park', GA)));
      await refusesLater(t, [changeSet('February', FEBRUARY, remove('Park', { Code: 'DC' }))],
        "/0/changes/0/data/0 (Park v1) - Code 'DC' is still referenced by 1 Lodge v1 record on 1 March 2027 (change set 'March').");
    });

    it('should refuse a change set that names a row deleted by a later change set, when the same migration adds another with that later effective date', async (t) => {
      await apply(t, PARK, LODGE, changeSet('January', JANUARY, set('Park', DC, GA)), changeSet('March', MARCH, remove('Park', { Code: 'DC' })));
      await refusesLater(t, [changeSet('February', FEBRUARY, set('Lodge', { Code: 'L1', 'Park Code': 'DC' })), changeSet('Also March', MARCH, set('Park', GA))],
        "/0/changes/0/data/0 (Lodge v1) - Park Code 'DC' exists, but no Park v1 record with this code is in force on 1 March 2027 (change set 'March').");
    });

    it('should report the first broken reference in the order of the file when its first change set is issued again', async (t) => {
      await apply(t, PARK, LODGE, changeSet('January', JANUARY, set('Park', DC)), changeSet('May', MAY, remove('Park', { Code: 'DC' })));
      await refusesLater(t, [changeSet('March', MARCH, set('Lodge', { Code: 'L1', 'Park Code': 'DC' })), changeSet('February', FEBRUARY, set('Lodge', { Code: 'L2', 'Park Code': 'DC' }))],
        "/0/changes/0/data/0 (Lodge v1) - Park Code 'DC' exists, but no Park v1 record with this code is in force on 1 May 2027 (change set 'May').");
    });

    it('should report the first broken reference in the order of the file when a change set issued again holds rows of two entities', async (t) => {
      await apply(t, PARK, AMENITY, PARK_AMENITY, LODGE, changeSet('January', JANUARY, set('Park', DC), set('Amenity', POOL)), changeSet('May', MAY, remove('Park', { Code: 'DC' })));
      await refusesLater(t, [changeSet('March', MARCH, set('Lodge', { Code: 'L1', 'Park Code': 'DC' }), set('Park Amenity', { 'Park Code': 'DC', 'Amenity Code': 'POOL' })), changeSet('February', FEBRUARY, set('Amenity', POOL))],
        "/0/changes/0/data/0 (Lodge v1) - Park Code 'DC' exists, but no Park v1 record with this code is in force on 1 May 2027 (change set 'May').");
    });

    it('should refuse a change set that breaks a later one which an earlier migration had already caused to be issued again', async (t) => {
      await apply(t, PARK, LODGE, changeSet('January', JANUARY, set('Park', DC, GA)), changeSet('April', APRIL, remove('Park', { Code: 'DC' })));
      await applyLater(t, changeSet('February', FEBRUARY, set('Lodge', { Code: 'L1', 'Park Code': 'GA' })));
      await refusesThird(t, [changeSet('March', MARCH, set('Lodge', { Code: 'L2', 'Park Code': 'DC' }))],
        "/0/changes/0/data/0 (Lodge v1) - Park Code 'DC' exists, but no Park v1 record with this code is in force on 1 April 2027 (change set 'April').");
    });

    it('should accept a change set that breaks no later one which an earlier migration had already caused to be issued again', async (t) => {
      await apply(t, PARK, LODGE, changeSet('January', JANUARY, set('Park', DC, GA)), changeSet('April', APRIL, remove('Park', { Code: 'DC' })));
      await applyLater(t, changeSet('February', FEBRUARY, set('Lodge', { Code: 'L1', 'Park Code': 'GA' })));
      await applyThird(t, changeSet('March', MARCH, set('Lodge', { Code: 'L2', 'Park Code': 'GA' })));

      deq(await getInForce('Lodge'), [{ code: 'L1', park_code: 'GA' }, { code: 'L2', park_code: 'GA' }]);
      deq(await getTimeline(), ['January', 'February', 'March', 'April']);
    });

    it('should refuse a row that names a row of its own entity which a later change set deletes', async (t) => {
      await apply(t, REGION, changeSet('January', JANUARY, set('Region', { Code: 'SW' })), changeSet('March', MARCH, remove('Region', { Code: 'SW' })));
      await refusesLater(t, [changeSet('February', FEBRUARY, set('Region', { Code: 'DEVON', 'Parent Code': 'SW' }))],
        "/0/changes/0/data/0 (Region v1) - Parent Code 'SW' exists, but no Region v1 record with this code is in force on 1 March 2027 (change set 'March').");
    });

    it('should refuse to delete a row that a row of its own entity names at a later change set', async (t) => {
      await apply(t, REGION, changeSet('January', JANUARY, set('Region', { Code: 'SW' })), changeSet('March', MARCH, set('Region', { Code: 'DEVON', 'Parent Code': 'SW' })));
      await refusesLater(t, [changeSet('February', FEBRUARY, remove('Region', { Code: 'SW' }))],
        "/0/changes/0/data/0 (Region v1) - Code 'SW' is still referenced by 1 Region v1 record on 1 March 2027 (change set 'March').");
    });

    it('should refuse a row whose fields together name a row which a later change set deletes', async (t) => {
      await apply(t, SEASON, RATE, changeSet('January', JANUARY, set('Season', PEAK)), changeSet('March', MARCH, remove('Season', { 'Park Code': 'DC', Type: 'Peak', Start: '2027-06-01' })));
      await refusesLater(t, [changeSet('February', FEBRUARY, set('Rate', { Band: 'A', 'Park Code': 'DC', 'Season Type': 'Peak', 'Season Start': '2027-06-01' }))],
        "/0/changes/0/data/0 (Rate v1) - Park Code 'DC' with Season Type 'Peak' and Season Start '2027-06-01' exists, but no Season v1 record with these values is in force on 1 March 2027 (change set 'March').");
    });

    it('should refuse to delete a row with a compound key that a later change set names', async (t) => {
      await apply(t, SEASON, RATE, changeSet('January', JANUARY, set('Season', PEAK)), changeSet('March', MARCH, set('Rate', { Band: 'A', 'Park Code': 'DC', 'Season Type': 'Peak', 'Season Start': '2027-06-01' })));
      await refusesLater(t, [changeSet('February', FEBRUARY, remove('Season', { 'Park Code': 'DC', Type: 'Peak', Start: '2027-06-01' }))],
        "/0/changes/0/data/0 (Season v1) - Park Code 'DC' with Type 'Peak' and Start '2027-06-01' is still referenced by 1 Rate v1 record on 1 March 2027 (change set 'March').");
    });

    it('should not check a compound reference with an empty field against a later change set', async (t) => {
      await apply(t, SEASON, RATE, changeSet('January', JANUARY, set('Season', PEAK)), changeSet('March', MARCH, remove('Season', { 'Park Code': 'DC', Type: 'Peak', Start: '2027-06-01' })));
      await applyLater(t, changeSet('February', FEBRUARY, set('Rate', { Band: 'A', 'Park Code': 'DC', 'Season Type': 'Peak' })));

      deq((await getInForce('Rate')).map(({ band }) => band), ['A']);
      deq(await getTimeline(), ['January', 'February', 'March']);
    });

    it('should refuse a change set that breaks one later than every other, which the same migration added before it', async (t) => {
      await apply(t, PARK, AMENITY, LODGE, changeSet('January', JANUARY, set('Park', DC)), changeSet('March', MARCH, set('Amenity', POOL)));
      await refusesLater(t, [changeSet('May', MAY, remove('Park', { Code: 'DC' })), changeSet('February', FEBRUARY, set('Lodge', { Code: 'L1', 'Park Code': 'DC' }))],
        "/1/changes/0/data/0 (Lodge v1) - Park Code 'DC' exists, but no Park v1 record with this code is in force on 1 May 2027 (change set 'May').");
    });

    it('should accept a change set that breaks neither the later ones nor one later than every other, which the same migration added before it', async (t) => {
      await apply(t, PARK, AMENITY, LODGE, changeSet('January', JANUARY, set('Park', DC)), changeSet('March', MARCH, set('Amenity', POOL)));
      await applyLater(t, changeSet('May', MAY, set('Park', GA)), changeSet('February', FEBRUARY, set('Lodge', { Code: 'L1', 'Park Code': 'DC' })));

      deq(await getInForce('Lodge'), [{ code: 'L1', park_code: 'DC' }]);
      deq(await getTimeline(), ['January', 'February', 'March', 'May']);
    });

    it('should accept a change set when the later ones that touch neither entity are followed by one that leaves the reference whole', async (t) => {
      await apply(t, PARK, AMENITY, LODGE,
        changeSet('January', JANUARY, set('Park', DC)),
        changeSet('March', MARCH, set('Amenity', POOL)),
        changeSet('April', APRIL, set('Amenity', POOL)),
        changeSet('May', MAY, set('Park', GA)));
      await applyLater(t, changeSet('February', FEBRUARY, set('Lodge', { Code: 'L1', 'Park Code': 'DC' })));

      deq(await getInForce('Lodge'), [{ code: 'L1', park_code: 'DC' }]);
      deq(await getTimeline(), ['January', 'February', 'March', 'April', 'May']);
    });
  });

  describe('A reference added to an entity that has data', () => {

    const UNREFERRING_LODGE = { ...LODGE, fields: { Code: 'TEXT', 'Park Code': 'TEXT' } };
    const UNREFERRING_RATE = { ...RATE, references: undefined };
    const UNREFERRING_REGION = { ...REGION, fields: { Code: 'TEXT', 'Parent Code': 'TEXT' } };
    const REFER_TO_PARK = { operation: 'ALTER_ENTITY', name: 'Lodge', version: 1, references: { add: [{ entity: 'Park@1', on: { 'Park Code': 'Code' } }] } };
    const REFER_TO_SEASON = { operation: 'ALTER_ENTITY', name: 'Rate', version: 1, references: { add: [SEASON_REFERENCE] } };
    const REFER_TO_REGION = { operation: 'ALTER_ENTITY', name: 'Region', version: 1, references: { add: [{ entity: 'Region@1', on: { 'Parent Code': 'Code' } }] } };
    const L1_AT_DC = { Code: 'L1', 'Park Code': 'DC' };
    const L1_AT_ZZ = { Code: 'L1', 'Park Code': 'ZZ' };
    const RATE_A = { 'Park Code': 'DC', 'Season Type': 'Peak', 'Season Start': '2027-06-01', Band: 'A', Amount: '100.00' };

    const LONG_AGO = '2001-01-01T00:00:00Z';
    const LATER_LONG_AGO = '2001-02-01T00:00:00Z';
    const LATER_STILL_LONG_AGO = '2001-03-01T00:00:00Z';
    const LAST_LONG_AGO = '2001-04-01T00:00:00Z';
    const FAR_OFF = '2999-01-01T00:00:00Z';
    const LATER_FAR_OFF = '2999-02-01T00:00:00Z';

    it('should accept a reference that every change set keeps', async (t) => {
      await apply(t, PARK, UNREFERRING_LODGE,
        changeSet('First', LONG_AGO, set('Park', DC), set('Lodge', L1_AT_DC)),
        changeSet('Second', LATER_LONG_AGO, set('Park', GA), set('Lodge', { Code: 'L1', 'Park Code': 'GA' })),
        changeSet('Third', LATER_STILL_LONG_AGO, remove('Park', { Code: 'DC' })),
        changeSet('Scheduled', FAR_OFF, set('Park', DC), set('Lodge', { Code: 'L2', 'Park Code': 'DC' })),
        changeSet('Scheduled later', LATER_FAR_OFF, remove('Lodge', { Code: 'L1' }), remove('Park', { Code: 'GA' })));
      await applyLater(t, REFER_TO_PARK);

      deq(await getInForce('Lodge'), [{ code: 'L2', park_code: 'DC' }]);
    });

    it('should accept a reference added to an entity with no rows, where the entity referred to has rows', async (t) => {
      await apply(t, PARK, UNREFERRING_LODGE, changeSet('First', LONG_AGO, set('Park', DC)), changeSet('Second', LATER_LONG_AGO, remove('Park', { Code: 'DC' })));
      await applyLater(t, REFER_TO_PARK);

      deq(await getInForce('Lodge'), []);
    });

    it('should refuse a reference that only the oldest change set breaks, by a row corrected since', async (t) => {
      await apply(t, PARK, UNREFERRING_LODGE, changeSet('First', LONG_AGO, set('Lodge', L1_AT_ZZ)), changeSet('Second', LATER_LONG_AGO, set('Park', DC), set('Lodge', L1_AT_DC)));
      await refusesLater(t, [REFER_TO_PARK], "In change set 'First' (1 January 2001), Lodge v1 record 'L1' refers to Park Code 'ZZ', but no such Park v1 record exists");
    });

    it('should refuse a reference that only the oldest change set breaks, by a row deleted since', async (t) => {
      await apply(t, PARK, UNREFERRING_LODGE, changeSet('First', LONG_AGO, set('Lodge', L1_AT_ZZ)), changeSet('Second', LATER_LONG_AGO, remove('Lodge', { Code: 'L1' })));
      await refusesLater(t, [REFER_TO_PARK], "In change set 'First' (1 January 2001), Lodge v1 record 'L1' refers to Park Code 'ZZ', but no such Park v1 record exists");
    });

    it('should refuse a reference that only the oldest change set breaks, by naming a row that a later change set first sets', async (t) => {
      await apply(t, PARK, UNREFERRING_LODGE, changeSet('First', LONG_AGO, set('Lodge', L1_AT_DC)), changeSet('Second', LATER_LONG_AGO, set('Park', DC)));
      await refusesLater(t, [REFER_TO_PARK], "In change set 'First' (1 January 2001), Lodge v1 record 'L1' refers to Park Code 'DC', but Park v1 record 'DC' is not in force when it takes effect");
    });

    it('should refuse a reference that a change set between the oldest and the newest breaks, though the next puts it right', async (t) => {
      await apply(t, PARK, UNREFERRING_LODGE,
        changeSet('First', LONG_AGO, set('Park', DC), set('Lodge', L1_AT_DC)),
        changeSet('Second', LATER_LONG_AGO, remove('Park', { Code: 'DC' })),
        changeSet('Third', LATER_STILL_LONG_AGO, set('Park', DC)));
      await refusesLater(t, [REFER_TO_PARK], "In change set 'Second' (1 February 2001), Park v1 record 'DC' is deleted, but 1 Lodge v1 record still refers to it");
    });

    it('should refuse a reference that only a change set which has yet to take effect breaks, by a row it sets', async (t) => {
      await apply(t, PARK, UNREFERRING_LODGE, changeSet('First', LONG_AGO, set('Park', DC), set('Lodge', L1_AT_DC)), changeSet('Scheduled', FAR_OFF, set('Lodge', L1_AT_ZZ)));
      await refusesLater(t, [REFER_TO_PARK], "In change set 'Scheduled' (1 January 2999), Lodge v1 record 'L1' refers to Park Code 'ZZ', but no such Park v1 record exists");
    });

    it('should refuse a reference that only a change set which has yet to take effect breaks, by a row it deletes', async (t) => {
      await apply(t, PARK, UNREFERRING_LODGE, changeSet('First', LONG_AGO, set('Park', DC), set('Lodge', L1_AT_DC, { Code: 'L2', 'Park Code': 'DC' })), changeSet('Scheduled', FAR_OFF, remove('Park', { Code: 'DC' })));
      await refusesLater(t, [REFER_TO_PARK], "In change set 'Scheduled' (1 January 2999), Park v1 record 'DC' is deleted, but 2 Lodge v1 records still refer to it");
    });

    it('should report the earliest change set that breaks the reference, whatever the order they were applied in', async (t) => {
      await apply(t, PARK, UNREFERRING_LODGE,
        changeSet('First', LONG_AGO, set('Park', DC, GA), set('Lodge', L1_AT_DC, { Code: 'L2', 'Park Code': 'GA' })),
        changeSet('Scheduled', FAR_OFF, remove('Park', { Code: 'DC' })));
      await applyLater(t, changeSet('Third', LATER_STILL_LONG_AGO, remove('Park', { Code: 'GA' })));
      await refusesThird(t, [REFER_TO_PARK], "In change set 'Third' (1 March 2001), Park v1 record 'GA' is deleted, but 1 Lodge v1 record still refers to it");
    });

    it('should report the row written first when several rows of the earliest change set break the reference', async (t) => {
      await apply(t, PARK, UNREFERRING_LODGE, changeSet('First', LONG_AGO, set('Lodge', { Code: 'L2', 'Park Code': 'YY' }, L1_AT_ZZ)));
      await refusesLater(t, [REFER_TO_PARK], "In change set 'First' (1 January 2001), Lodge v1 record 'L2' refers to Park Code 'YY', but no such Park v1 record exists");
    });

    it('should report a reference broken by existing data with the code of a value fault', async (t) => {
      await apply(t, PARK, UNREFERRING_LODGE, changeSet('First', LONG_AGO, set('Lodge', L1_AT_ZZ)));
      await rejects(() => applyLater(t, REFER_TO_PARK), (err) => {
        eq(err.code, DATA_EXCEPTION);
        return true;
      });
    });

    it('should give the file and row of a row that the same migration wrote', async (t) => {
      await refuses(t, [PARK, UNREFERRING_LODGE, changeSet('First', LONG_AGO, set('Lodge', L1_AT_ZZ)), REFER_TO_PARK],
        "/2/changes/0/data/0 (Lodge v1) - Unknown Park Code 'ZZ'. No Park v1 record with this code exists.");
    });

    it('should not check a row whose referring field is empty', async (t) => {
      await apply(t, PARK, UNREFERRING_LODGE, changeSet('First', LONG_AGO, set('Lodge', { Code: 'L1' })), changeSet('Scheduled', FAR_OFF, set('Lodge', { Code: 'L2' })));
      await applyLater(t, REFER_TO_PARK);

      deq(await getInForce('Lodge'), [{ code: 'L1', park_code: null }, { code: 'L2', park_code: null }]);
    });

    it('should not check a change set that was superseded when a change set with an earlier effective date put the history right', async (t) => {
      await apply(t, PARK, UNREFERRING_LODGE, changeSet('Second', LATER_LONG_AGO, set('Lodge', L1_AT_DC)), changeSet('Third', LATER_STILL_LONG_AGO, set('Lodge', { Code: 'L2', 'Park Code': 'DC' })));
      await applyLater(t, changeSet('First', LONG_AGO, set('Park', DC)));
      await applyThird(t, REFER_TO_PARK);

      deq(await getInForce('Lodge'), [{ code: 'L1', park_code: 'DC' }, { code: 'L2', park_code: 'DC' }]);
    });

    it('should accept a reference that a change set breaks, once another with the same effective date corrects its row', async (t) => {
      await apply(t, PARK, UNREFERRING_LODGE, changeSet('First', LONG_AGO, set('Park', DC), set('Lodge', L1_AT_ZZ)), changeSet('Second', LATER_LONG_AGO, set('Park', GA)));
      await applyLater(t, changeSet('First corrected', LONG_AGO, set('Lodge', L1_AT_DC)));
      await applyThird(t, REFER_TO_PARK);

      deq(await getTimeline(), ['First', 'First corrected', 'Second']);
    });

    it('should accept a reference that a change set breaks, once another with the same effective date deletes its row', async (t) => {
      await apply(t, PARK, UNREFERRING_LODGE, changeSet('First', LONG_AGO, set('Lodge', L1_AT_ZZ)), changeSet('Also first', LONG_AGO, remove('Lodge', { Code: 'L1' })));
      await applyLater(t, REFER_TO_PARK);

      deq(await getInForce('Lodge'), []);
    });

    it('should accept a reference that a change set breaks by deleting a row, once another with the same effective date sets it again', async (t) => {
      await apply(t, PARK, UNREFERRING_LODGE,
        changeSet('First', LONG_AGO, set('Park', DC), set('Lodge', L1_AT_DC)),
        changeSet('Second', LATER_LONG_AGO, remove('Park', { Code: 'DC' })),
        changeSet('Also second', LATER_LONG_AGO, set('Park', DC)));
      await applyLater(t, REFER_TO_PARK);

      deq(await getInForce('Lodge'), [{ code: 'L1', park_code: 'DC' }]);
    });

    it('should refuse a reference that a change set breaks, when another with the same effective date leaves its row as it was', async (t) => {
      await apply(t, PARK, UNREFERRING_LODGE, changeSet('First', LONG_AGO, set('Lodge', L1_AT_ZZ)), changeSet('Also first', LONG_AGO, set('Lodge', { Code: 'L2' })), changeSet('Second', LATER_LONG_AGO, set('Lodge', { Code: 'L1' })));
      await refusesLater(t, [REFER_TO_PARK], "In change set 'First' (1 January 2001), Lodge v1 record 'L1' refers to Park Code 'ZZ', but no such Park v1 record exists");
    });

    it('should name the last change set of an effective date to write the record that breaks the reference', async (t) => {
      await apply(t, PARK, UNREFERRING_LODGE, changeSet('First', LONG_AGO, set('Lodge', L1_AT_ZZ)), changeSet('Also first', LONG_AGO, set('Lodge', { Code: 'L1', 'Park Code': 'YY' })), changeSet('First once more', LONG_AGO, set('Park', DC)));
      await refusesLater(t, [REFER_TO_PARK], "In change set 'Also first' (1 January 2001), Lodge v1 record 'L1' refers to Park Code 'YY', but no such Park v1 record exists");
    });

    it('should name the change set that deleted a record others still refer to, and not a later one with the same effective date', async (t) => {
      await apply(t, PARK, UNREFERRING_LODGE,
        changeSet('First', LONG_AGO, set('Park', DC), set('Lodge', L1_AT_DC)),
        changeSet('Second', LATER_LONG_AGO, remove('Park', { Code: 'DC' })),
        changeSet('Also second', LATER_LONG_AGO, set('Park', GA)));
      await refusesLater(t, [REFER_TO_PARK], "In change set 'Second' (1 February 2001), Park v1 record 'DC' is deleted, but 1 Lodge v1 record still refers to it");
    });

    it('should report the earliest effective date that breaks any of the references one instruction adds', async (t) => {
      const refer = { operation: 'ALTER_ENTITY', name: 'Rate', version: 1, references: { add: [SEASON_REFERENCE, { entity: 'Park@1', on: { 'Park Code': 'Code' } }] } };
      await apply(t, PARK, SEASON, UNREFERRING_RATE,
        changeSet('First', LONG_AGO, set('Park', DC), set('Season', PEAK)),
        changeSet('Second', LATER_LONG_AGO, set('Rate', RATE_A, { ...RATE_A, Band: 'B', 'Park Code': 'GA', 'Season Type': null, 'Season Start': null })),
        changeSet('Third', LATER_STILL_LONG_AGO, set('Park', GA), remove('Season', { 'Park Code': 'DC', Type: 'Peak', Start: '2027-06-01' })),
        changeSet('Fourth', LAST_LONG_AGO, remove('Rate', { Band: 'A' })));
      await refusesLater(t, [refer], "In change set 'Second' (1 February 2001), Rate v1 record 'B' refers to Park Code 'GA', but Park v1 record 'GA' is not in force when it takes effect");
    });

    it('should report a row the same migration wrote as it would have been reported when its change set was applied', async (t) => {
      await apply(t, PARK, UNREFERRING_LODGE, changeSet('First', LONG_AGO, set('Park', DC), set('Lodge', L1_AT_DC)));
      await refusesLater(t, [changeSet('Second', LATER_LONG_AGO, remove('Park', { Code: 'DC' })), REFER_TO_PARK], "/0/changes/0/data/0 (Park v1) - Code 'DC' is still referenced by 1 Lodge v1 record.");
    });

    it('should report the row written first of a change set that has been issued again twice', async (t) => {
      await apply(t, PARK, AMENITY, UNREFERRING_LODGE,
        changeSet('First', LONG_AGO, set('Park', DC), set('Lodge', L1_AT_DC)),
        changeSet('Fourth', LAST_LONG_AGO, set('Lodge', { Code: 'L2', 'Park Code': 'YY' }), remove('Park', { Code: 'DC' })));
      await applyLater(t, changeSet('Third', LATER_STILL_LONG_AGO, set('Amenity', POOL)));
      await applyThird(t, changeSet('Second', LATER_LONG_AGO, set('Amenity', POOL)));
      await fs.promises.rm(path.join(import.meta.dirname, 'migrations', filename(t, 3)), { force: true });
      t.after(() => fs.promises.rm(path.join(import.meta.dirname, 'migrations', filename(t, 4)), { force: true }));
      await fs.promises.writeFile(path.join(import.meta.dirname, 'migrations', filename(t, 4)), YAML.stringify([REFER_TO_PARK]), { encoding: 'utf-8' });

      await rejects(() => filby.init(), (err) => {
        eq(err.message, `${filename(t, 4)}: In change set 'Fourth' (1 April 2001), Lodge v1 record 'L2' refers to Park Code 'YY', but no such Park v1 record exists`);
        return true;
      });
    });

    it('should refuse a reference that a change set breaks, when the correction has a later effective date', async (t) => {
      await apply(t, PARK, UNREFERRING_LODGE, changeSet('First', LONG_AGO, set('Park', DC), set('Lodge', L1_AT_ZZ)), changeSet('Second', LATER_LONG_AGO, set('Lodge', L1_AT_DC)));
      await refusesLater(t, [REFER_TO_PARK], "In change set 'First' (1 January 2001), Lodge v1 record 'L1' refers to Park Code 'ZZ', but no such Park v1 record exists");
    });

    it('should accept a reference when the second of three change sets with one effective date breaks it and the third corrects the row', async (t) => {
      await apply(t, PARK, UNREFERRING_LODGE,
        changeSet('First', LONG_AGO, set('Park', DC), set('Lodge', L1_AT_DC)),
        changeSet('Also first', LONG_AGO, set('Lodge', L1_AT_ZZ)),
        changeSet('First once more', LONG_AGO, set('Lodge', L1_AT_DC)));
      await applyLater(t, REFER_TO_PARK);

      deq(await getInForce('Lodge'), [{ code: 'L1', park_code: 'DC' }]);
    });

    it('should refuse a reference when the third of three change sets with one effective date breaks it', async (t) => {
      await apply(t, PARK, UNREFERRING_LODGE,
        changeSet('First', LONG_AGO, set('Park', DC), set('Lodge', L1_AT_ZZ)),
        changeSet('Also first', LONG_AGO, set('Lodge', L1_AT_DC)),
        changeSet('First once more', LONG_AGO, set('Lodge', L1_AT_ZZ)));
      await refusesLater(t, [REFER_TO_PARK], "In change set 'First once more' (1 January 2001), Lodge v1 record 'L1' refers to Park Code 'ZZ', but no such Park v1 record exists");
    });

    it('should accept a reference when change sets with one effective date were issued again, and the last of them corrects the row', async (t) => {
      await apply(t, PARK, UNREFERRING_LODGE, changeSet('Second', LATER_LONG_AGO, set('Park', DC), set('Lodge', L1_AT_ZZ)), changeSet('Also second', LATER_LONG_AGO, set('Lodge', L1_AT_DC)));
      await applyLater(t, changeSet('First', LONG_AGO, set('Park', GA)));
      await applyThird(t, REFER_TO_PARK);

      deq(await getTimeline(), ['First', 'Second', 'Also second']);
    });

    it('should refuse a reference when change sets with one effective date were issued again, and the last of them breaks it', async (t) => {
      await apply(t, PARK, UNREFERRING_LODGE, changeSet('Second', LATER_LONG_AGO, set('Park', DC), set('Lodge', L1_AT_DC)), changeSet('Also second', LATER_LONG_AGO, set('Lodge', L1_AT_ZZ)));
      await applyLater(t, changeSet('First', LONG_AGO, set('Park', GA)));
      await refusesThird(t, [REFER_TO_PARK], "In change set 'Also second' (1 February 2001), Lodge v1 record 'L1' refers to Park Code 'ZZ', but no such Park v1 record exists");
    });

    it('should accept a reference once a change set with an earlier effective date sets the row that was missing', async (t) => {
      await apply(t, PARK, UNREFERRING_LODGE, changeSet('Second', LATER_LONG_AGO, set('Lodge', L1_AT_ZZ)), changeSet('Third', LATER_STILL_LONG_AGO, set('Park', DC), set('Lodge', L1_AT_DC)));
      await applyLater(t, changeSet('First', LONG_AGO, set('Park', { Code: 'ZZ', Name: 'Unknown' })));
      await applyThird(t, REFER_TO_PARK);

      deq(await getTimeline(), ['First', 'Second', 'Third']);
    });

    it('should accept a reference once a change set with an earlier effective date takes away the row that named a deleted one', async (t) => {
      await apply(t, PARK, UNREFERRING_LODGE, changeSet('First', LONG_AGO, set('Park', DC), set('Lodge', L1_AT_DC)), changeSet('Third', LATER_STILL_LONG_AGO, remove('Park', { Code: 'DC' })));
      await applyLater(t, changeSet('Second', LATER_LONG_AGO, remove('Lodge', { Code: 'L1' })));
      await applyThird(t, REFER_TO_PARK);

      deq(await getTimeline(), ['First', 'Second', 'Third']);
    });

    it('should accept a reference once the change set that broke it has been deleted', async (t) => {
      await apply(t, PARK, UNREFERRING_LODGE, changeSet('First', LONG_AGO, set('Park', DC), set('Lodge', { Code: 'L2', 'Park Code': 'DC' })), changeSet('Second', LATER_LONG_AGO, set('Lodge', L1_AT_ZZ)));
      await filby.withTransaction((tx) => tx.query("DELETE FROM fby_change_set WHERE description = 'Second'"));
      await applyLater(t, changeSet('Second again', LATER_LONG_AGO, set('Lodge', L1_AT_DC)), REFER_TO_PARK);

      deq(await getInForce('Lodge'), [{ code: 'L1', park_code: 'DC' }, { code: 'L2', park_code: 'DC' }]);
    });

    it('should check a change set that an earlier migration caused to be issued again', async (t) => {
      await apply(t, PARK, UNREFERRING_LODGE, changeSet('First', LONG_AGO, set('Park', DC)), changeSet('Scheduled later', LATER_FAR_OFF, remove('Park', { Code: 'DC' })));
      await applyLater(t, changeSet('Scheduled', FAR_OFF, set('Lodge', L1_AT_DC)));
      await refusesThird(t, [REFER_TO_PARK], "In change set 'Scheduled later' (1 February 2999), Park v1 record 'DC' is deleted, but 1 Lodge v1 record still refers to it");
    });

    it('should accept a compound reference that every change set keeps', async (t) => {
      await apply(t, SEASON, UNREFERRING_RATE, changeSet('First', LONG_AGO, set('Season', PEAK), set('Rate', RATE_A)), changeSet('Scheduled', FAR_OFF, remove('Rate', { Band: 'A' }), remove('Season', { 'Park Code': 'DC', Type: 'Peak', Start: '2027-06-01' })));
      await applyLater(t, REFER_TO_SEASON);

      deq(await getInForce('Rate'), []);
    });

    it('should refuse a compound reference that a change set breaks by a row it sets', async (t) => {
      await apply(t, SEASON, UNREFERRING_RATE, changeSet('First', LONG_AGO, set('Season', PEAK), set('Rate', { ...RATE_A, 'Season Start': '2027-07-01' })), changeSet('Second', LATER_LONG_AGO, set('Rate', RATE_A)));
      await refusesLater(t, [REFER_TO_SEASON], "In change set 'First' (1 January 2001), Rate v1 record 'A' refers to Park Code 'DC' with Season Type 'Peak' and Season Start '2027-07-01', but no such Season v1 record exists");
    });

    it('should refuse a compound reference that a change set breaks by a row it deletes', async (t) => {
      await apply(t, SEASON, UNREFERRING_RATE, changeSet('First', LONG_AGO, set('Season', PEAK), set('Rate', RATE_A)), changeSet('Scheduled', FAR_OFF, remove('Season', { 'Park Code': 'DC', Type: 'Peak', Start: '2027-06-01' })));
      await refusesLater(t, [REFER_TO_SEASON],
        "In change set 'Scheduled' (1 January 2999), Season v1 record 'DC', 'Peak', '2027-06-01' is deleted, but 1 Rate v1 record still refers to it");
    });

    it('should refuse a compound reference that a change set breaks by naming a row which a later change set first sets', async (t) => {
      await apply(t, SEASON, UNREFERRING_RATE, changeSet('First', LONG_AGO, set('Rate', RATE_A)), changeSet('Second', LATER_LONG_AGO, set('Season', PEAK)));
      await refusesLater(t, [REFER_TO_SEASON],
        "In change set 'First' (1 January 2001), Rate v1 record 'A' refers to Park Code 'DC' with Season Type 'Peak' and Season Start '2027-06-01', but Season v1 record 'DC', 'Peak', '2027-06-01' is not in force when it takes effect");
    });

    it('should name a record with a compound key by each value of its key', async (t) => {
      await apply(t, PARK, AMENITY, { ...PARK_AMENITY, fields: { 'Park Code': 'TEXT', 'Amenity Code': { type: 'TEXT', references: 'Amenity@1' } } }, changeSet('First', LONG_AGO, set('Amenity', POOL), set('Park Amenity', { 'Park Code': 'ZZ', 'Amenity Code': 'POOL' })));
      await refusesLater(t, [{ operation: 'ALTER_ENTITY', name: 'Park Amenity', version: 1, references: { add: [{ entity: 'Park@1', on: { 'Park Code': 'Code' } }] } }],
        "In change set 'First' (1 January 2001), Park Amenity v1 record 'ZZ', 'POOL' refers to Park Code 'ZZ', but no such Park v1 record exists");
    });

    it('should give the time of a change set that does not take effect at midnight UTC', async (t) => {
      await apply(t, PARK, UNREFERRING_LODGE, changeSet('First', '2001-05-31T23:00:00Z', set('Lodge', L1_AT_ZZ)));
      await refusesLater(t, [REFER_TO_PARK], "In change set 'First' (31 May 2001 at 23:00 UTC), Lodge v1 record 'L1' refers to Park Code 'ZZ', but no such Park v1 record exists");
    });

    it('should not check a row that leaves a field of a compound reference empty', async (t) => {
      await apply(t, SEASON, UNREFERRING_RATE, changeSet('First', LONG_AGO, set('Rate', { 'Park Code': 'DC', Band: 'A', Amount: '100.00' })));
      await applyLater(t, REFER_TO_SEASON);

      deq((await getInForce('Rate')).map(({ band }) => band), ['A']);
    });

    it('should accept a reference to the same entity that every change set keeps', async (t) => {
      await apply(t, UNREFERRING_REGION,
        changeSet('First', LONG_AGO, set('Region', { Code: 'DEVON', 'Parent Code': 'SW' }, { Code: 'SW' }, { Code: 'UK', 'Parent Code': 'UK' })),
        changeSet('Scheduled', FAR_OFF, remove('Region', { Code: 'SW' }, { Code: 'DEVON' })));
      await applyLater(t, REFER_TO_REGION);

      deq((await getInForce('Region')).map(({ code }) => code), ['UK']);
    });

    it('should refuse a reference to the same entity that a change set breaks by a row it sets', async (t) => {
      await apply(t, UNREFERRING_REGION, changeSet('First', LONG_AGO, set('Region', { Code: 'SW' })), changeSet('Second', LATER_LONG_AGO, set('Region', { Code: 'DEVON', 'Parent Code': 'SE' })));
      await refusesLater(t, [REFER_TO_REGION], "In change set 'Second' (1 February 2001), Region v1 record 'DEVON' refers to Parent Code 'SE', but no such Region v1 record exists");
    });

    it('should refuse a reference to the same entity that a change set breaks by a row it deletes', async (t) => {
      await apply(t, UNREFERRING_REGION, changeSet('First', LONG_AGO, set('Region', { Code: 'SW' }, { Code: 'DEVON', 'Parent Code': 'SW' })), changeSet('Scheduled', FAR_OFF, remove('Region', { Code: 'SW' })));
      await refusesLater(t, [REFER_TO_REGION], "In change set 'Scheduled' (1 January 2999), Region v1 record 'SW' is deleted, but 1 Region v1 record still refers to it");
    });

    it('should check every change set against the other version when a reference is moved to another version of the entity referred to', async (t) => {
      await apply(t, PARK, LODGE, changeSet('First', LONG_AGO, set('Park', DC), set('Lodge', L1_AT_DC)));
      await refusesLater(t, [{ ...PARK, version: 2 }, { operation: 'ALTER_ENTITY', name: 'Lodge', version: 1, references: { drop: [{ entity: 'Park@1', on: { 'Park Code': 'Code' } }], add: [{ entity: 'Park@2', on: { 'Park Code': 'Code' } }] } }],
        "In change set 'First' (1 January 2001), Lodge v1 record 'L1' refers to Park Code 'DC', but no such Park v2 record exists");
    });

    it('should refuse a reference that a change set with an earlier effective date breaks, which precedes it in the same migration and is followed by a change set for either entity', async (t) => {
      await apply(t, PARK, UNREFERRING_LODGE, changeSet('First', LONG_AGO, set('Park', DC)), changeSet('Third', LATER_STILL_LONG_AGO, set('Lodge', { Code: 'L9' })));
      await refusesLater(t, [changeSet('Second', LATER_LONG_AGO, set('Lodge', L1_AT_ZZ)), REFER_TO_PARK],
        "/0/changes/0/data/0 (Lodge v1) - Unknown Park Code 'ZZ'. No Park v1 record with this code exists.");
    });

    it('should refuse a reference that a change set with an earlier effective date breaks, which precedes it in the same migration and is followed by no change set for either entity', async (t) => {
      await apply(t, PARK, AMENITY, UNREFERRING_LODGE, changeSet('First', LONG_AGO, set('Park', DC)), changeSet('Third', LATER_STILL_LONG_AGO, set('Amenity', POOL)));
      await refusesLater(t, [changeSet('Second', LATER_LONG_AGO, set('Lodge', L1_AT_ZZ)), REFER_TO_PARK],
        "/0/changes/0/data/0 (Lodge v1) - Unknown Park Code 'ZZ'. No Park v1 record with this code exists.");
    });

    it('should refuse a reference that a change set with an earlier effective date breaks only at its own date, which precedes it in the same migration', async (t) => {
      await apply(t, PARK, UNREFERRING_LODGE,
        changeSet('First', LONG_AGO, set('Park', DC)),
        changeSet('Third', LATER_STILL_LONG_AGO, set('Lodge', { Code: 'L9' })),
        changeSet('Fourth', LAST_LONG_AGO, set('Lodge', L1_AT_DC)));
      await refusesLater(t, [changeSet('Second', LATER_LONG_AGO, set('Lodge', L1_AT_ZZ)), REFER_TO_PARK],
        "/0/changes/0/data/0 (Lodge v1) - Unknown Park Code 'ZZ'. No Park v1 record with this code exists.");
    });

    it('should refuse a reference that a change set with an earlier effective date breaks at a later change set, which precedes it in the same migration', async (t) => {
      await apply(t, PARK, UNREFERRING_LODGE, changeSet('First', LONG_AGO, set('Park', DC)), changeSet('Third', LATER_STILL_LONG_AGO, set('Lodge', L1_AT_DC)));
      await refusesLater(t, [changeSet('Second', LATER_LONG_AGO, remove('Park', { Code: 'DC' })), REFER_TO_PARK],
        "In change set 'Third' (1 March 2001), Lodge v1 record 'L1' refers to Park Code 'DC', but Park v1 record 'DC' is not in force when it takes effect");
    });

    it('should accept a reference that a change set with an earlier effective date puts right, which precedes it in the same migration', async (t) => {
      await apply(t, PARK, UNREFERRING_LODGE, changeSet('Second', LATER_LONG_AGO, set('Lodge', L1_AT_DC)), changeSet('Scheduled', FAR_OFF, set('Lodge', { Code: 'L2', 'Park Code': 'DC' })));
      await applyLater(t, changeSet('First', LONG_AGO, set('Park', DC)), REFER_TO_PARK);

      deq(await getInForce('Lodge'), [{ code: 'L1', park_code: 'DC' }, { code: 'L2', park_code: 'DC' }]);
      deq(await getTimeline(), ['First', 'Second', 'Scheduled']);
    });

    it('should check against later change sets a change set with an earlier effective date that follows the reference in the same migration', async (t) => {
      await apply(t, PARK, UNREFERRING_LODGE, changeSet('First', LONG_AGO, set('Park', DC)), changeSet('Third', LATER_STILL_LONG_AGO, remove('Park', { Code: 'DC' })), changeSet('Fourth', LAST_LONG_AGO, set('Lodge', { Code: 'L1' })));
      await refusesLater(t, [REFER_TO_PARK, changeSet('Second', LATER_LONG_AGO, set('Lodge', { Code: 'L2', 'Park Code': 'DC' }))],
        "/1/changes/0/data/0 (Lodge v1) - Park Code 'DC' exists, but no Park v1 record with this code is in force on 1 March 2001 (change set 'Third').");
    });
  });

  function changeSet(description, effective, ...changes) {
    return { operation: 'ADD_CHANGE_SET', description, effective, changes };
  }

  function set(entity, ...data) {
    return { entity: `${entity}@1`, action: 'SET', data };
  }

  function remove(entity, ...data) {
    return { entity: `${entity}@1`, action: 'DELETE', data };
  }

  function lower(row) {
    return Object.fromEntries(Object.entries(row).map(([name, value]) => [name.toLowerCase(), value]));
  }

  function writeCsv(t, text) {
    const name = `001.${t.name.replace(/[ ,]/g, '-').toLowerCase()}.csv`;
    fs.writeFileSync(path.join(import.meta.dirname, 'migrations', name), text);
    return `./${name}`;
  }

  async function getRows(table) {
    return query(`SELECT * FROM ${table} ORDER BY fby_frame_id`).then((rows) => rows.map(({ fby_frame_id: _id, fby_change_set_id: _cs, fby_action: _action, ...row }) => row));
  }

  async function getInForce(entity) {
    const [{ id }] = await query('SELECT id FROM fby_change_set WHERE superseded_by IS NULL ORDER BY effective DESC, id DESC LIMIT 1');
    return filby.getAggregates(id, entity, 1);
  }

  async function getTimeline() {
    return (await query('SELECT description FROM fby_change_set WHERE superseded_by IS NULL ORDER BY id')).map(({ description }) => description);
  }

  async function query(text, values) {
    const { rows } = await filby.withTransaction((tx) => tx.query(text, values));
    return rows;
  }

  async function apply(t, ...instructions) {
    return filby.applyYaml(t.name, YAML.stringify(instructions));
  }

  async function applyLater(t, ...instructions) {
    await fs.promises.rm(path.join(import.meta.dirname, 'migrations', filename(t)), { force: true });
    await fs.promises.writeFile(path.join(import.meta.dirname, 'migrations', filename(t, 2)), YAML.stringify(instructions), { encoding: 'utf-8' });
    return filby.init();
  }

  async function applyThird(t, ...instructions) {
    await fs.promises.rm(path.join(import.meta.dirname, 'migrations', filename(t, 2)), { force: true });
    await fs.promises.writeFile(path.join(import.meta.dirname, 'migrations', filename(t, 3)), YAML.stringify(instructions), { encoding: 'utf-8' });
    return filby.init();
  }

  async function refusesThird(t, instructions, message) {
    await rejects(() => applyThird(t, ...instructions), (err) => {
      eq(err.message, `${filename(t, 3)}: ${message}`);
      return true;
    });
  }

  async function refuses(t, instructions, message) {
    await rejects(() => apply(t, ...instructions), (err) => {
      eq(err.message, `${filename(t)}: ${message}`);
      return true;
    });
  }

  async function refusesLater(t, instructions, message) {
    await rejects(() => applyLater(t, ...instructions), (err) => {
      eq(err.message, `${filename(t, 2)}: ${message}`);
      return true;
    });
  }

  function filename(t, level = 1) {
    return `00${level}.${t.name.replace(/ /g, '-').toLowerCase()}.yaml`;
  }
});
