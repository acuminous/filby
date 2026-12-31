import fs from 'node:fs';
import path from 'node:path';
import { strictEqual as eq, deepEqual as deq, rejects } from 'node:assert';
import { describe, it, before, beforeEach, after } from 'node:test';
import YAML from 'yaml';
import Ajv from 'ajv/dist/2020.js';

import TestFilby from './TestFilby.js';

const ENTITIES = ['park_v1', 'park_v2', 'amenity_v1', 'season_v1', 'park_amenity_v1', 'rate_v1', 'region_v1'];

const config = {
  nukeCustomObjects: async (tx) => {
    for (const entity of ENTITIES) {
      await tx.query(`DROP TABLE IF EXISTS ${entity}`);
      await tx.query(`DROP FUNCTION IF EXISTS get_${entity}_aggregate`);
    }
    await tx.query('DROP TYPE IF EXISTS park_code');
    await tx.query('DROP TYPE IF EXISTS amenity_code');
  },
};

const PARK = { operation: 'ADD_ENTITY', name: 'Park', fields: { Code: 'TEXT', Name: 'TEXT' }, key: ['Code'] };
const PARK_V2 = { ...PARK, version: 2 };
const AMENITY = { operation: 'ADD_ENTITY', name: 'Amenity', fields: { Code: 'TEXT', Name: 'TEXT' }, key: ['Code'] };
const SEASON = { operation: 'ADD_ENTITY', name: 'Season', fields: { 'Park Code': 'TEXT', Type: 'TEXT', Start: 'DATE', End: 'DATE' }, key: ['Park Code', 'Type', 'Start'] };
const PARK_AMENITY = {
  operation: 'ADD_ENTITY',
  name: 'Park Amenity',
  fields: { 'Park Code': { type: 'TEXT', references: 'Park@1' }, 'Amenity Code': { type: 'TEXT', references: 'Amenity@1' } },
  key: ['Park Code', 'Amenity Code'],
};
const RATE = {
  operation: 'ADD_ENTITY',
  name: 'Rate',
  fields: { 'Park Code': 'TEXT', 'Season Type': 'TEXT', 'Season Start': 'DATE', Band: 'TEXT', Amount: { type: 'NUMERIC(10,2)', json: 'string' } },
  key: ['Park Code', 'Band'],
  references: [{ entity: 'Season@1', on: { 'Season Start': 'Start', 'Park Code': 'Park Code', 'Season Type': 'Type' } }],
};
const PARK_REFERENCE = { entity: { name: 'Park', version: 1 }, on: [{ field: 'park_code', key: 'code' }] };
const AMENITY_REFERENCE = { entity: { name: 'Amenity', version: 1 }, on: [{ field: 'amenity_code', key: 'code' }] };
const SEASON_REFERENCE = { entity: { name: 'Season', version: 1 }, on: [{ field: 'park_code', key: 'park_code' }, { field: 'season_type', key: 'type' }, { field: 'season_start', key: 'start' }] };

describe('References', () => {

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

  describe('Add Entity', () => {

    it('should record a reference declared on a field', async (t) => {
      await apply(t, PARK, AMENITY, PARK_AMENITY);

      deq(await getReferences('Park Amenity'), [PARK_REFERENCE, AMENITY_REFERENCE]);
    });

    it('should record a reference declared on the entity in the order of the key referred to', async (t) => {
      await apply(t, SEASON, RATE);

      deq(await getReferences('Rate'), [SEASON_REFERENCE]);
    });

    it('should record the references declared on fields before those declared on the entity', async (t) => {
      await apply(t, PARK, SEASON, withField(RATE, 'Park Code', { type: 'TEXT', references: 'Park@1' }));

      deq(await getReferences('Rate'), [PARK_REFERENCE, SEASON_REFERENCE]);
    });

    it('should record a reference declared on a field in a list of fields', async (t) => {
      const fields = [{ name: 'Park Code', type: 'TEXT', references: 'Park@1' }, { name: 'Amenity Code', type: 'TEXT', references: 'Amenity@1' }];
      await apply(t, PARK, AMENITY, { ...PARK_AMENITY, fields });

      deq(await getReferences('Park Amenity'), [PARK_REFERENCE, AMENITY_REFERENCE]);
    });

    it('should record the references declared by a JSON migration', async (t) => {
      await filby.applyJson(t.name, JSON.stringify([SEASON, RATE]));

      deq(await getReferences('Rate'), [SEASON_REFERENCE]);
    });

    it('should accept a reference declared on the entity to a key of one field', async (t) => {
      await apply(t, PARK, { ...SEASON, references: [{ entity: 'Park@1', on: { 'Park Code': 'Code' } }] });

      deq(await getReferences('Season'), [PARK_REFERENCE]);
    });

    it('should accept a reference from a field outside the key', async (t) => {
      await apply(t, PARK, withField(AMENITY, 'Park Code', { type: 'TEXT', references: 'Park@1' }));

      deq(await getReferences('Amenity'), [PARK_REFERENCE]);
    });

    it('should accept a reference to the entity itself', async (t) => {
      await apply(t, withField(PARK, 'Parent Code', { type: 'TEXT', references: 'Park@1' }));

      deq(await getReferences('Park'), [{ entity: { name: 'Park', version: 1 }, on: [{ field: 'parent_code', key: 'code' }] }]);
    });

    it('should accept two references from one entity to another on different fields', async (t) => {
      const twinned = withField(withField(AMENITY, 'Park Code', { type: 'TEXT', references: 'Park@1' }), 'Twin Park Code', { type: 'TEXT', references: 'Park@1' });
      await apply(t, PARK, twinned);

      deq(await getReferences('Amenity'), [PARK_REFERENCE, { entity: { name: 'Park', version: 1 }, on: [{ field: 'twin_park_code', key: 'code' }] }]);
    });

    it('should accept fields whose types differ only in how they are written or in their length', async (t) => {
      const park = withField(withField(PARK, 'Code', 'INT'), 'Name', 'VARCHAR(10)');
      const amenity = withField(withField(AMENITY, 'Park Code', 'INTEGER'), 'Park Name', 'character varying(20)');
      await apply(t, { ...park, key: ['Code', 'Name'] }, { ...amenity, references: [{ entity: 'Park@1', on: { 'Park Code': 'Code', 'Park Name': 'Name' } }] });

      deq(await getReferences('Amenity'), [{ entity: { name: 'Park', version: 1 }, on: [{ field: 'park_code', key: 'code' }, { field: 'park_name', key: 'name' }] }]);
    });

    it('should accept fields of the same enum', async (t) => {
      const parkCode = { operation: 'ADD_ENUM', name: 'Park Code', values: ['DC', 'GA'] };
      await apply(t, parkCode, withField(PARK, 'Code', 'Park Code'), withField(AMENITY, 'Park Code', { type: 'Park Code', references: 'Park@1' }));

      deq(await getReferences('Amenity'), [PARK_REFERENCE]);
    });

    it('should not enforce a reference', async (t) => {
      const changeSet = { operation: 'ADD_CHANGE_SET', description: 'Amenities', effective: '2020-01-01T00:00:00Z', changes: [{ entity: 'Park Amenity@1', action: 'SET', data: [{ 'Park Code': 'XX', 'Amenity Code': 'YY' }] }] };
      await apply(t, PARK, AMENITY, PARK_AMENITY, changeSet);

      const { rows } = await filby.withTransaction((tx) => tx.query('SELECT park_code, amenity_code FROM park_amenity_v1'));
      deq(rows, [{ park_code: 'XX', amenity_code: 'YY' }]);
    });

    describe('Refused from the file alone', () => {

      it('should refuse a reference on a field to an entity whose key has several fields', async (t) => {
        await refuses(t, [SEASON, withField(RATE, 'Park Code', { type: 'TEXT', references: 'Season@1' })], "Entity 'Rate v1' field 'Park Code' cannot reference entity 'Season v1' because its key has more than one field ('Park Code', 'Type', 'Start'). Declare the reference with 'on', naming each field of the key");
      });

      it('should refuse an on that leaves out a field of the key', async (t) => {
        await refuses(t, [SEASON, { ...RATE, references: [{ entity: 'Season@1', on: { 'Park Code': 'Park Code', 'Season Type': 'Type' } }] }], "Entity 'Rate v1' reference to entity 'Season v1' does not map a field to 'Start', which is a field of its key");
      });

      it('should refuse an on that names a field outside the key', async (t) => {
        await refuses(t, [SEASON, { ...RATE, references: [{ entity: 'Season@1', on: { 'Park Code': 'Park Code', 'Season Type': 'Type', 'Season Start': 'End' } }] }], "Entity 'Rate v1' reference to entity 'Season v1' maps field 'Season Start' to 'End', which is not a field of its key ('Park Code', 'Type', 'Start')");
      });

      it('should refuse an on that maps two fields to one field of the key', async (t) => {
        await refuses(t, [SEASON, { ...RATE, references: [{ entity: 'Season@1', on: { 'Park Code': 'Park Code', 'Season Type': 'Type', 'Season Start': 'Start', Band: 'type' } }] }], "Entity 'Rate v1' reference to entity 'Season v1' maps more than one field to 'type'");
      });

      it('should refuse an on that names one field twice', async (t) => {
        await refuses(t, [SEASON, { ...RATE, references: [{ entity: 'Season@1', on: { 'Park Code': 'Park Code', 'Season Type': 'Type', 'Season Start': 'Start', park_code: 'Type' } }] }], "Entity 'Rate v1' reference to entity 'Season v1' names field 'park_code' more than once");
      });

      it('should refuse a referring field that the entity does not have', async (t) => {
        await refuses(t, [PARK, { ...AMENITY, references: [{ entity: 'Park@1', on: { 'Park Code': 'Code' } }] }], "Entity 'Amenity v1' reference to entity 'Park v1' names field 'Park Code', which the entity does not have");
      });

      it('should refuse a reference to an entity declared later in the file', async (t) => {
        await refuses(t, [AMENITY, PARK_AMENITY, PARK], "Entity 'Park Amenity v1' references a non existent entity 'Park v1'; it is declared later in this file");
      });

      it('should refuse a reference to an entity dropped earlier in the file', async (t) => {
        await refuses(t, [PARK, AMENITY, { operation: 'DROP_ENTITY', name: 'Park', version: 1 }, PARK_AMENITY], "Entity 'Park Amenity v1' references a non existent entity 'Park v1'; this file dropped it");
      });

      it('should refuse referring and key fields of different types', async (t) => {
        await refuses(t, [PARK, withField(AMENITY, 'Park Code', { type: 'INTEGER', references: 'Park@1' })], "Entity 'Amenity v1' field 'Park Code' is INTEGER, but it references field 'Code' of entity 'Park v1', which is TEXT");
      });

      it('should refuse a field against an array of its type', async (t) => {
        await refuses(t, [PARK, withField(AMENITY, 'Park Code', { type: 'TEXT[]', references: 'Park@1' })], "Entity 'Amenity v1' field 'Park Code' is TEXT[], but it references field 'Code' of entity 'Park v1', which is TEXT");
      });

      it('should refuse the same reference declared twice', async (t) => {
        await refuses(t, [PARK, { ...withField(AMENITY, 'Park Code', { type: 'TEXT', references: 'Park@1' }), references: [{ entity: 'Park@1', on: { 'Park Code': 'Code' } }] }], "Entity 'Amenity v1' already references entity 'Park v1' on 'Park Code'");
      });

      it('should refuse a reference that does not name an entity version', async (t) => {
        await rejects(() => apply(t, PARK, withField(AMENITY, 'Park Code', { type: 'TEXT', references: 'Park' })), (err) => {
          eq(err.message, `${filename(t)}: /1/fields/Park Code/references must match pattern "@[0-9]+$"`);
          return true;
        });
      });

      it('should refuse a reference on the entity given as a list of fields', async (t) => {
        await rejects(() => apply(t, PARK, { ...AMENITY, references: [{ entity: 'Park@1', on: ['Code'] }] }), (err) => {
          eq(err.message, `${filename(t)}: /1/references/0/on must be of type 'object'`);
          return true;
        });
      });
    });

    describe('Refused by the database', () => {

      it('should refuse a reference to an entity that does not exist', async (t) => {
        await refuses(t, [AMENITY, PARK_AMENITY], "Entity 'Park Amenity v1' references a non existent entity 'Park v1'; existing entities are 'Amenity v1', 'Park Amenity v1'");
      });

      it('should refuse a reference to a version of an entity that does not exist', async (t) => {
        await apply(t, PARK_V2, AMENITY);

        await refusesLater(t, [PARK_AMENITY], "Entity 'Park Amenity v1' references a non existent entity 'Park v1'; existing entities are 'Amenity v1', 'Park v2', 'Park Amenity v1'");
      });

      it('should refuse a reference on a field to an entity in an earlier file whose key has several fields', async (t) => {
        await apply(t, SEASON);

        await refusesLater(t, [withField(RATE, 'Park Code', { type: 'TEXT', references: 'Season@1' })], "Entity 'Rate v1' field 'Park Code' cannot reference entity 'Season v1' because its key has more than one field ('Park Code', 'Type', 'Start'). Declare the reference with 'on', naming each field of the key");
      });

      it('should refuse an on that leaves out a field of the key of an entity in an earlier file', async (t) => {
        await apply(t, SEASON);

        await refusesLater(t, [{ ...RATE, references: [{ entity: 'Season@1', on: { 'Park Code': 'Park Code', 'Season Type': 'Type' } }] }], "Entity 'Rate v1' reference to entity 'Season v1' does not map a field to 'Start', which is a field of its key");
      });

      it('should refuse an on that names a field outside the key of an entity in an earlier file', async (t) => {
        await apply(t, SEASON);

        await refusesLater(t, [{ ...RATE, references: [{ entity: 'Season@1', on: { 'Park Code': 'Park Code', 'Season Type': 'Type', 'Season Start': 'End' } }] }], "Entity 'Rate v1' reference to entity 'Season v1' maps field 'Season Start' to 'End', which is not a field of its key ('Park Code', 'Type', 'Start')");
      });

      it('should refuse referring and key fields of different types when the key is in an earlier file', async (t) => {
        await apply(t, PARK);

        await refusesLater(t, [withField(AMENITY, 'Park Code', { type: 'INTEGER', references: 'Park@1' })], "Entity 'Amenity v1' field 'Park Code' is INTEGER, but it references field 'Code' of entity 'Park v1', which is TEXT");
      });

      it('should refuse fields of different types whose names are longer than PostgreSQL keeps', async (t) => {
        const code = `Code ${'x'.repeat(70)}`;
        const parkCode = `Park Code ${'x'.repeat(70)}`;
        await apply(t, { ...PARK, fields: { [code]: 'TEXT' }, key: [code] });

        await refusesLater(t, [withField(AMENITY, parkCode, { type: 'INTEGER', references: 'Park@1' })], `Entity 'Amenity v1' field '${parkCode}' is INTEGER, but it references field '${code}' of entity 'Park v1', which is TEXT`);
      });

      it('should refuse a text field that references an enum key', async (t) => {
        const parkCode = { operation: 'ADD_ENUM', name: 'Park Code', values: ['DC', 'GA'] };

        await refuses(t, [parkCode, withField(PARK, 'Code', 'Park Code'), withField(AMENITY, 'Park Code', { type: 'TEXT', references: 'Park@1' })], "Entity 'Amenity v1' field 'Park Code' is TEXT, but it references field 'Code' of entity 'Park v1', which is park_code");
      });

      it('should record nothing from a file that is refused', async (t) => {
        await apply(t, PARK);

        await rejects(() => applyLater(t, AMENITY, PARK_AMENITY, withField(SEASON, 'Park Code', { type: 'INTEGER', references: 'Park@1' })));

        deq(await getReferencedBy('Park'), []);
      });
    });
  });

  describe('Alter Entity', () => {

    const ALTER_AMENITY = { operation: 'ALTER_ENTITY', name: 'Amenity', version: 1 };

    it('should record a reference declared on a field it adds', async (t) => {
      await apply(t, PARK, AMENITY, { ...ALTER_AMENITY, add: { 'Park Code': { type: 'TEXT', references: 'Park@1' } } });

      deq(await getReferences('Amenity'), [PARK_REFERENCE]);
    });

    it('should add a reference to a field the entity already has', async (t) => {
      await apply(t, PARK, withField(AMENITY, 'Park Code', 'TEXT'));

      await applyLater(t, { ...ALTER_AMENITY, references: { add: [{ entity: 'Park@1', on: { 'Park Code': 'Code' } }] } });

      deq(await getReferences('Amenity'), [PARK_REFERENCE]);
    });

    it('should add a reference to a field it adds in the same instruction', async (t) => {
      await apply(t, SEASON, { ...RATE, references: undefined, fields: { 'Park Code': 'TEXT', Band: 'TEXT' } });

      await applyLater(t, { operation: 'ALTER_ENTITY', name: 'Rate', version: 1, add: { 'Season Type': 'TEXT', 'Season Start': 'DATE' }, references: { add: RATE.references } });

      deq(await getReferences('Rate'), [SEASON_REFERENCE]);
    });

    it('should let two entities refer to each other', async (t) => {
      await apply(t, withField(PARK, 'Main Amenity Code', 'TEXT'), withField(AMENITY, 'Park Code', { type: 'TEXT', references: 'Park@1' }), { operation: 'ALTER_ENTITY', name: 'Park', version: 1, references: { add: [{ entity: 'Amenity@1', on: { 'Main Amenity Code': 'Code' } }] } });

      deq(await getReferences('Park'), [{ entity: { name: 'Amenity', version: 1 }, on: [{ field: 'main_amenity_code', key: 'code' }] }]);
      deq(await getReferencedBy('Park'), [{ entity: { name: 'Amenity', version: 1 }, on: [{ field: 'park_code', key: 'code' }] }]);
    });

    it('should drop a reference', async (t) => {
      await apply(t, PARK, AMENITY, PARK_AMENITY);

      await applyLater(t, { operation: 'ALTER_ENTITY', name: 'Park Amenity', version: 1, references: { drop: [{ entity: 'Park@1', on: { 'Park Code': 'Code' } }] } });

      deq(await getReferences('Park Amenity'), [AMENITY_REFERENCE]);
      deq(await getReferencedBy('Park'), []);
    });

    it('should drop one of two references to the same entity', async (t) => {
      const twinned = withField(withField(AMENITY, 'Park Code', { type: 'TEXT', references: 'Park@1' }), 'Twin Park Code', { type: 'TEXT', references: 'Park@1' });
      await apply(t, PARK, twinned, { ...ALTER_AMENITY, references: { drop: [{ entity: 'Park@1', on: { 'Park Code': 'Code' } }] } });

      deq(await getReferences('Amenity'), [{ entity: { name: 'Park', version: 1 }, on: [{ field: 'twin_park_code', key: 'code' }] }]);
    });

    it('should move a reference to a new version of the entity referred to', async (t) => {
      await apply(t, PARK, AMENITY, PARK_AMENITY);

      await applyLater(t, PARK_V2, {
        operation: 'ALTER_ENTITY',
        name: 'Park Amenity',
        version: 1,
        references: { drop: [{ entity: 'Park@1', on: { 'Park Code': 'Code' } }], add: [{ entity: 'Park@2', on: { 'Park Code': 'Code' } }] },
      });

      deq(await getReferences('Park Amenity'), [AMENITY_REFERENCE, { entity: { name: 'Park', version: 2 }, on: [{ field: 'park_code', key: 'code' }] }]);
    });

    it('should drop a compound reference whatever the order of its on', async (t) => {
      await apply(t, SEASON, RATE, { operation: 'ALTER_ENTITY', name: 'Rate', version: 1, references: { drop: [{ entity: 'Season@1', on: { 'Season Type': 'Type', 'Park Code': 'Park Code', 'Season Start': 'Start' } }] } });

      deq(await getReferences('Rate'), []);
    });

    it('should leave the fields and data of the entity as they were when only its references change', async (t) => {
      const changeSet = { operation: 'ADD_CHANGE_SET', description: 'Amenities', effective: '2020-01-01T00:00:00Z', changes: [{ entity: 'Amenity@1', action: 'SET', data: [{ Code: 'POOL', Name: 'Pool', 'Park Code': 'DC' }] }] };
      await apply(t, PARK, withField(AMENITY, 'Park Code', 'TEXT'), changeSet);

      await applyLater(t, { ...ALTER_AMENITY, references: { add: [{ entity: 'Park@1', on: { 'Park Code': 'Code' } }] } });

      const { rows: [{ id }] } = await filby.withTransaction((tx) => tx.query('SELECT id FROM fby_change_set'));
      deq(await filby.getAggregates(id, 'Amenity', 1), [{ code: 'POOL', name: 'Pool', park_code: 'DC' }]);
    });

    it('should require something to add or a change to the references', async (t) => {
      await rejects(() => apply(t, AMENITY, ALTER_AMENITY), (err) => {
        eq(err.message, `${filename(t)}: /1 must have required property 'add'`);
        return true;
      });
    });

    it('should refuse references with nothing to add or drop', async (t) => {
      await rejects(() => apply(t, AMENITY, { ...ALTER_AMENITY, references: {} }), (err) => {
        eq(err.message, `${filename(t)}: /1/references must NOT have fewer than 1 properties`);
        return true;
      });
    });

    it('should refuse to drop a reference declared earlier in the file that the entity does not have', async (t) => {
      await refuses(t, [PARK, AMENITY, PARK_AMENITY, { operation: 'ALTER_ENTITY', name: 'Park Amenity', version: 1, references: { drop: [{ entity: 'Park@1', on: { 'Amenity Code': 'Code' } }] } }], "Entity 'Park Amenity v1' has no reference to entity 'Park v1' on 'Amenity Code'");
    });

    it('should refuse to drop a reference that the entity in an earlier file does not have', async (t) => {
      await apply(t, PARK, AMENITY, PARK_AMENITY);

      await refusesLater(t, [{ operation: 'ALTER_ENTITY', name: 'Park Amenity', version: 1, references: { drop: [{ entity: 'Park@2', on: { 'Park Code': 'Code' } }] } }], "Entity 'Park Amenity v1' has no reference to entity 'Park v2' on 'Park Code'");
    });

    it('should refuse to drop a reference by the right fields and the wrong key', async (t) => {
      await apply(t, PARK, AMENITY, PARK_AMENITY);

      await refusesLater(t, [{ operation: 'ALTER_ENTITY', name: 'Park Amenity', version: 1, references: { drop: [{ entity: 'Park@1', on: { 'Park Code': 'Name' } }] } }], "Entity 'Park Amenity v1' has no reference to entity 'Park v1' on 'Park Code'");
      deq(await getReferences('Park Amenity'), [PARK_REFERENCE, AMENITY_REFERENCE]);
    });

    it('should refuse to add a reference the entity already has', async (t) => {
      await apply(t, PARK, AMENITY, PARK_AMENITY);

      await refusesLater(t, [{ operation: 'ALTER_ENTITY', name: 'Park Amenity', version: 1, references: { add: [{ entity: 'Park@1', on: { 'Park Code': 'Code' } }] } }], "Entity 'Park Amenity v1' already references entity 'Park v1' on 'Park Code'");
    });

    it('should refuse to add a reference from a field that the entity in an earlier file does not have', async (t) => {
      await apply(t, PARK, AMENITY);

      await refusesLater(t, [{ ...ALTER_AMENITY, references: { add: [{ entity: 'Park@1', on: { 'Park Code': 'Code' } }] } }], "Entity 'Amenity v1' reference to entity 'Park v1' names field 'Park Code', which the entity does not have");
    });

    it('should refuse to add a reference from a field that the entity in the same file does not have', async (t) => {
      await refuses(t, [PARK, AMENITY, { ...ALTER_AMENITY, references: { add: [{ entity: 'Park@1', on: { 'Park Code': 'Code' } }] } }], "Entity 'Amenity v1' reference to entity 'Park v1' names field 'Park Code', which the entity does not have");
    });

    it('should refuse to add a reference of a different type to the key in an earlier file', async (t) => {
      await apply(t, PARK, withField(AMENITY, 'Park Code', 'INTEGER'));

      await refusesLater(t, [{ ...ALTER_AMENITY, references: { add: [{ entity: 'Park@1', on: { 'Park Code': 'Code' } }] } }], "Entity 'Amenity v1' field 'Park Code' is INTEGER, but it references field 'Code' of entity 'Park v1', which is TEXT");
    });

    it('should refuse to add a reference to an entity that does not exist', async (t) => {
      await apply(t, withField(AMENITY, 'Park Code', 'TEXT'));

      await refusesLater(t, [{ ...ALTER_AMENITY, references: { add: [{ entity: 'Park@1', on: { 'Park Code': 'Code' } }] } }], "Entity 'Amenity v1' references a non existent entity 'Park v1'; existing entities are 'Amenity v1'");
    });
  });

  describe('Drop Entity', () => {

    const DROP_PARK = { operation: 'DROP_ENTITY', name: 'Park', version: 1 };
    const DROP_AMENITY = { operation: 'DROP_ENTITY', name: 'Amenity', version: 1 };
    const DROP_PARK_AMENITY = { operation: 'DROP_ENTITY', name: 'Park Amenity', version: 1 };

    it('should refuse to drop an entity that an entity in the same file refers to', async (t) => {
      await rejects(() => apply(t, PARK, AMENITY, PARK_AMENITY, DROP_PARK), (err) => {
        eq(err.message, "Entity 'Park v1' cannot be dropped because entity 'Park Amenity v1' refers to it");
        return true;
      });
    });

    it('should refuse to drop an entity that an entity in an earlier file refers to', async (t) => {
      await apply(t, PARK, AMENITY, PARK_AMENITY);

      await rejects(() => applyLater(t, DROP_PARK), (err) => {
        eq(err.message, "Entity 'Park v1' cannot be dropped because entity 'Park Amenity v1' refers to it");
        return true;
      });
    });

    it('should name every entity that refers to the entity', async (t) => {
      await apply(t, PARK, AMENITY, PARK_AMENITY, { ...SEASON, references: [{ entity: 'Park@1', on: { 'Park Code': 'Code' } }] });

      await rejects(() => applyLater(t, DROP_PARK), (err) => {
        eq(err.message, "Entity 'Park v1' cannot be dropped because entities 'Park Amenity v1', 'Season v1' refer to it");
        return true;
      });
    });

    it('should drop an entity that refers to itself', async (t) => {
      await apply(t, withField(PARK, 'Parent Code', { type: 'TEXT', references: 'Park@1' }));

      await applyLater(t, DROP_PARK);

      eq((await get('/entities/Park/v1')).status, 404);
    });

    it('should remove the references of an entity that is dropped', async (t) => {
      await apply(t, PARK, AMENITY, PARK_AMENITY);

      await applyLater(t, DROP_PARK_AMENITY);

      deq(await getReferencedBy('Park'), []);
      deq(await getReferencedBy('Amenity'), []);
    });

    it('should drop an entity once the entity that referred to it is dropped', async (t) => {
      await apply(t, PARK, AMENITY, PARK_AMENITY, DROP_PARK_AMENITY, DROP_PARK, DROP_AMENITY);

      deq(await (await get('/entities')).json(), []);
    });

    it('should drop an entity once the reference to it is dropped', async (t) => {
      await apply(t, PARK, AMENITY, PARK_AMENITY);

      await applyLater(t, { operation: 'ALTER_ENTITY', name: 'Park Amenity', version: 1, references: { drop: [{ entity: 'Park@1', on: { 'Park Code': 'Code' } }] } }, DROP_PARK);

      eq((await get('/entities/Park/v1')).status, 404);
    });
  });

  describe('A new version of the entity referred to', () => {

    it('should leave the reference on the version it names', async (t) => {
      await apply(t, PARK, AMENITY, PARK_AMENITY);

      await applyLater(t, PARK_V2);

      deq(await getReferences('Park Amenity'), [PARK_REFERENCE, AMENITY_REFERENCE]);
      deq(await getReferencedBy('Park', 2), []);
    });
  });

  describe('Declaration route', () => {

    it('should report no references for an entity that declares none and that nothing refers to', async (t) => {
      await apply(t, PARK);

      const declaration = await (await get('/entities/Park/v1')).json();
      deq(declaration.references, []);
      deq(declaration.referencedBy, []);
    });

    it('should report the entities that refer to an entity by name then version, with a reference to itself', async (t) => {
      const park = withField(PARK, 'Parent Code', { type: 'TEXT', references: 'Park@1' });
      await apply(t, park, { ...SEASON, references: [{ entity: 'Park@1', on: { 'Park Code': 'Code' } }] }, AMENITY, PARK_AMENITY);

      deq(await getReferencedBy('Park'), [
        { entity: { name: 'Park', version: 1 }, on: [{ field: 'parent_code', key: 'code' }] },
        { entity: { name: 'Park Amenity', version: 1 }, on: [{ field: 'park_code', key: 'code' }] },
        { entity: { name: 'Season', version: 1 }, on: [{ field: 'park_code', key: 'code' }] },
      ]);
    });

    it('should describe the references in the OpenAPI document', async (t) => {
      await apply(t, PARK, AMENITY, PARK_AMENITY, SEASON, RATE);

      const document = await (await get('/openapi.json')).json();
      const ajv = new Ajv({ strict: false });
      ajv.addSchema({ $id: 'declarations', ...document });
      const validate = ajv.compile({ $ref: 'declarations#/components/schemas/EntityDeclaration' });

      for (const route of ['/entities/Park/v1', '/entities/Park%20Amenity/v1', '/entities/Rate/v1', '/entities/Season/v1']) {
        const body = await (await get(route)).json();
        eq(validate(body), true, JSON.stringify(validate.errors));
      }
      const parkAmenity = await (await get('/entities/Park%20Amenity/v1')).json();
      eq(validate({ ...parkAmenity, references: [{ ...parkAmenity.references[0], extra: true }] }), false);
    });
  });

  async function getReferences(name, version = 1) {
    return (await (await get(`/entities/${encodeURIComponent(name)}/v${version}`)).json()).references;
  }

  async function getReferencedBy(name, version = 1) {
    return (await (await get(`/entities/${encodeURIComponent(name)}/v${version}`)).json()).referencedBy;
  }

  async function get(route) {
    return filby.fetchAdmin(new Request(`http://localhost${route}`));
  }

  async function apply(t, ...instructions) {
    return filby.applyYaml(t.name, YAML.stringify(instructions));
  }

  async function applyLater(t, ...instructions) {
    await fs.promises.rm(path.join(import.meta.dirname, 'migrations', filename(t)), { force: true });
    await fs.promises.writeFile(path.join(import.meta.dirname, 'migrations', filename(t, 2)), YAML.stringify(instructions), { encoding: 'utf-8' });
    return filby.init();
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

  function withField(entity, name, definition) {
    return { ...entity, fields: { ...entity.fields, [name]: definition } };
  }
});
