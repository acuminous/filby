import { strictEqual as eq, deepStrictEqual as deq } from 'node:assert';
import { describe, it, before, beforeEach, after } from 'node:test';
import YAML from 'yaml';
import { Validator } from '@seriousme/openapi-schema-validator';
import Ajv from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';

import TestFilby from './TestFilby.js';

const config = {
  nukeCustomObjects: async (tx) => {
    await tx.query('DROP TABLE IF EXISTS pitch_v1');
    await tx.query('DROP FUNCTION IF EXISTS get_pitch_v1_aggregate');
    await tx.query('DROP TABLE IF EXISTS tariff_v1');
    await tx.query('DROP FUNCTION IF EXISTS get_tariff_v1_aggregate');
    await tx.query('DROP TABLE IF EXISTS gauge_v1');
    await tx.query('DROP FUNCTION IF EXISTS get_gauge_v1_aggregate');
    await tx.query('DROP TYPE IF EXISTS surface');
    for (const entity of ['lodge_v1', 'park_v1', 'region_v1', 'warden_v1']) {
      await tx.query(`DROP TABLE IF EXISTS ${entity}`);
      await tx.query(`DROP FUNCTION IF EXISTS get_${entity}_aggregate`);
    }
  },
};

const ADD_PITCH = YAML.stringify([
  { operation: 'ADD_ENUM', name: 'Surface', values: ['Grass', 'Gravel'] },
  {
    operation: 'ADD_ENTITY',
    name: 'Pitch',
    version: 1,
    fields: {
      'Park Code': 'VARCHAR(2)',
      Number: 'INTEGER',
      'Pitch Name': { type: 'TEXT', nullable: false },
      Surface: 'Surface',
      Length: { type: 'NUMERIC(4,1)', json: 'string' },
      Width: { type: 'NUMERIC(4,1)', json: 'string' },
      Opens: 'TIMESTAMP WITH TIME ZONE',
      Checked: 'TIMESTAMP(0) WITH TIME ZONE',
      Visitors: { type: 'BIGINT', json: 'number' },
    },
    key: ['Park Code', 'Number'],
    checks: {
      long_enough: 'length >= 5',
      longer_than_wide: 'length >= width',
    },
  },
]);

const ADD_GAUGE = YAML.stringify([
  {
    operation: 'ADD_ENTITY',
    name: 'Gauge',
    version: 1,
    fields: {
      Code: 'TEXT',
      Level: 'REAL',
      Flow: 'DOUBLE PRECISION',
      Depth: { type: 'NUMERIC', json: 'string' },
      Capacity: { type: 'NUMERIC(6,2)', json: 'number' },
      Read: 'TIMESTAMP WITH TIME ZONE',
      Levels: 'REAL[]',
      Reads: 'TIMESTAMPTZ[]',
      Installed: 'DATE',
    },
    key: ['Code'],
  },
]);

const ADD_TARIFF = YAML.stringify([
  { operation: 'ADD_ENTITY', name: 'Tariff', version: 1, fields: { Code: 'TEXT', Price: { type: 'NUMERIC', json: 'string' }, Notes: 'JSON' }, key: ['Code'] },
]);

const ADD_PARKS = [
  { operation: 'ADD_ENTITY', name: 'Park', version: 1, fields: { Code: 'TEXT', Name: 'TEXT' }, key: ['Code'] },
  { operation: 'ADD_ENTITY', name: 'Lodge', version: 1, fields: { Code: 'TEXT', 'Park Code': { type: 'TEXT', references: 'Park@1' }, Sleeps: 'INTEGER' }, key: ['Code'] },
  { operation: 'ADD_ENTITY', name: 'Warden', version: 1, fields: { Code: 'TEXT', 'Park Code': { type: 'TEXT', references: 'Park@1' } }, key: ['Code'] },
  { operation: 'ADD_ENTITY', name: 'Region', version: 1, fields: { Code: 'TEXT', 'Parent Code': { type: 'TEXT', references: 'Region@1' } }, key: ['Code'] },
];

const PITCH = '/entities/Pitch/v1/preprocess';
const PARK = '/entities/Park/v1/preprocess';
const LODGE = '/entities/Lodge/v1/preprocess';
const REGION = '/entities/Region/v1/preprocess';
const LODGE_FIELDS = ['code', 'park_code'];
const PARK_FIELDS = ['code', 'name'];
const LONG_AGO = '2001-01-01T00:00:00Z';
const SCHEDULED = '2999-03-01T00:00:00Z';
const TARIFF = '/entities/Tariff/v1/preprocess';
const PITCH_FIELDS = ['park_code', 'number', 'pitch_name', 'surface', 'length', 'width', 'opens', 'checked', 'visitors'];
const EFFECTIVE = '2027-01-01T00:00:00Z';

describe('Preprocess', () => {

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

  describe('Questions', () => {

    it('should ask for the time zone of each field with a time zone that holds a value naming none', async (t) => {
      await filby.applyYaml(t.name, ADD_PITCH);

      const response = await post(`${PITCH}/questions`, {
        fields: ['park_code', 'number', 'checked', 'opens', 'pitch_name'],
        rows: [
          ['DC', '1', '2027-03-01T09:00:00Z', '2027-03-01 09:00:00+01:00', '2027-03-01 09:00:00'],
          ['DC', '2', '2027-03-01 09:00:00', '2027-03-01 09:00:00', 'Two'],
          ['DC', '3', null, '2027-03-01', 'Three'],
        ],
      });

      eq(response.status, 200);
      eq(response.headers.get('Content-Type'), 'application/json');
      eq(response.headers.get('Cache-Control'), 'no-store');
      deq(await response.json(), { questions: [{ type: 'time zone', field: 'checked' }, { type: 'time zone', field: 'opens' }] });
    });

    it('should have no questions when every such value names a zone, an offset or neither needs one', async (t) => {
      await filby.applyYaml(t.name, ADD_PITCH);

      const response = await post(`${PITCH}/questions`, {
        fields: ['park_code', 'number', 'opens'],
        rows: [['DC', '1', '2027-03-01 09:00:00 Europe/London'], ['DC', '2', '2027-03-01T09:00:00Z'], ['DC', '3', '2027-03-01T09:00:00+01:00'], ['DC', '4', 'infinity'], ['DC', '5', null]],
      });

      eq(response.status, 200);
      deq(await response.json(), { questions: [] });
    });

    it('should leave a value that cannot be read for the second step', async (t) => {
      await filby.applyYaml(t.name, ADD_PITCH);

      const response = await post(`${PITCH}/questions`, {
        fields: ['park_code', 'number', 'opens', 'checked', 'length'],
        rows: [['DC', 'one', 'soon', '2027-03-01 09:00:00', '1.55'], ['DC', '2', '2027-03-01T09:00:00Z', '2027-03-01T09:00:00Z', 'long']],
      });

      eq(response.status, 200);
      deq(await response.json(), { questions: [{ type: 'time zone', field: 'checked' }] });
    });

    it('should need no effective date and ignore one', async (t) => {
      await filby.applyYaml(t.name, ADD_PITCH);

      for (const effective of [undefined, EFFECTIVE, 'whenever']) {
        const response = await post(`${PITCH}/questions`, { effective, fields: ['park_code', 'number'], rows: [] });
        eq(response.status, 200, effective);
        deq(await response.json(), { questions: [] }, effective);
      }
    });
  });

  describe('Failures', () => {

    it('should report every value that cannot be converted to the type of its field', async (t) => {
      await filby.applyYaml(t.name, ADD_PITCH);

      const response = await check(PITCH_FIELDS, [
        ['DC', '1', 'One', 'Grass', '10', '5', '2027-03-01T09:00:00Z', '2027-03-01T09:00:00Z', '10'],
        ['DC', 'two', 'Two', 'Sand', 'long', '5', 'soon', '2027-03-01T09:00:00Z', '1.5'],
        ['DCX', '3', 'Three', 'Gravel', '10', '5', '2027-02-30T09:00:00Z', null, '10'],
        ['PV', 'two', 'Four', 'Sand', '10', '12345', null, null, null],
      ]);

      eq(response.status, 200);
      eq(response.headers.get('Cache-Control'), 'no-store');
      deq(await response.json(), {
        failures: [
          { row: 1, field: 'number', message: "Number 'two' is not a valid whole number." },
          { row: 1, field: 'surface', message: "Surface 'Sand' is not one of Grass, Gravel." },
          { row: 1, field: 'length', message: "Length 'long' is not a valid number." },
          { row: 1, field: 'opens', message: "Opens 'soon' is not a valid date and time." },
          { row: 1, field: 'visitors', message: "Visitors '1.5' is not a valid whole number." },
          { row: 2, field: 'park_code', message: "Park Code 'DCX' is longer than 2 characters." },
          { row: 2, field: 'opens', message: "Opens '2027-02-30T09:00:00Z' is not a valid date and time." },
          { row: 3, field: 'number', message: "Number 'two' is not a valid whole number." },
          { row: 3, field: 'surface', message: "Surface 'Sand' is not one of Grass, Gravel." },
          { row: 3, field: 'width', message: "Width '12345' is not between -999.9 and 999.9." },
        ],
      });
    });

    it('should say what is wrong with a value of each kind of field', async (t) => {
      await filby.applyYaml(t.name, YAML.stringify([{
        operation: 'ADD_ENTITY',
        name: 'Warden',
        version: 1,
        fields: { Code: 'TEXT', Sleeps: 'INTEGER', Opened: 'DATE', Opens: 'TIME', Open: 'BOOLEAN', Dates: 'DATERANGE', Expires: 'TIMESTAMPTZ(3)', Sizes: 'INTEGER[]', Codes: 'VARCHAR(2)[]' },
        key: ['Code'],
      }]));

      const response = await post('/entities/Warden/v1/preprocess', {
        compare: false,
        fields: ['code', 'sleeps', 'opened', 'opens', 'open', 'dates', 'expires', 'sizes', 'codes'],
        rows: [
          ['A', 'four', 'next week', 'noon-ish', 'maybe', '[2027-07-01', '2027-03-01T00:00:00.1234Z', '{1,four}', '{DC,DCX}'],
          ['B', '99999999999', '1968-04-31', null, null, null, null, 'four', null],
          ['C', null, null, null, null, null, null, '{1,99999999999}', null],
          ['D', null, null, null, null, null, null, null, null],
          ['D', null, null, null, null, null, null, null, null],
        ],
      });

      deq(await response.json(), {
        failures: [
          { row: 0, field: 'sleeps', message: "Sleeps 'four' is not a valid whole number." },
          { row: 0, field: 'opened', message: "Opened 'next week' is not a valid date." },
          { row: 0, field: 'opens', message: "Opens 'noon-ish' is not a valid time." },
          { row: 0, field: 'open', message: "Open 'maybe' is not true or false." },
          { row: 0, field: 'dates', message: "Dates '[2027-07-01' is not a valid DATERANGE." },
          { row: 0, field: 'expires', message: "Expires '2027-03-01T00:00:00.1234Z' has more than 3 decimal places in its seconds." },
          { row: 0, field: 'sizes', message: "Sizes '{1,four}' has a value that is not a valid whole number." },
          { row: 0, field: 'codes', message: "Codes '{DC,DCX}' has a value longer than 2 characters." },
          { row: 1, field: 'sleeps', message: "Sleeps '99999999999' is not between -2147483648 and 2147483647." },
          { row: 1, field: 'opened', message: "Opened '1968-04-31' is not a valid date." },
          { row: 1, field: 'sizes', message: "Sizes 'four' is not a valid INTEGER[]." },
          { row: 2, field: 'sizes', message: "Sizes '{1,99999999999}' has a value that is not between -2147483648 and 2147483647." },
          { row: 3, message: "Code 'D' is in more than one row of this change set." },
          { row: 4, message: "Code 'D' is in more than one row of this change set." },
        ],
      });
    });

    it('should report a value that PostgreSQL would alter to fit its field', async (t) => {
      await filby.applyYaml(t.name, ADD_PITCH);

      const response = await check(['park_code', 'number', 'pitch_name', 'length', 'checked'], [
        ['DC', '1', 'One', '10.55', '2027-03-01T09:00:00.6Z'],
        ['DC', '2', 'Two', '10.50', '2027-03-01T09:00:00.000Z'],
      ]);

      deq(await response.json(), {
        failures: [
          { row: 0, field: 'length', message: "Length '10.55' has more than 1 decimal place." },
          { row: 0, field: 'checked', message: "Checked '2027-03-01T09:00:00.6Z' is not in whole seconds." },
        ],
      });
    });

    it('should report a value with no time zone for a field that has one', async (t) => {
      await filby.applyYaml(t.name, ADD_PITCH);

      const response = await check(['park_code', 'number', 'pitch_name', 'opens'], [['DC', '1', 'One', '2027-03-01 09:00:00'], ['DC', '2', 'Two', '2027-03-01 09:00:00 Europe/London']]);

      deq(await response.json(), {
        failures: [{ row: 0, field: 'opens', message: "Opens '2027-03-01 09:00:00' has no time zone. Add one, such as Z or +01:00." }],
      });
    });

    it('should report a value that is not finite', async (t) => {
      await filby.applyYaml(t.name, ADD_GAUGE);

      const response = await post('/entities/Gauge/v1/preprocess', {
        effective: EFFECTIVE,
        fields: ['code', 'level', 'flow', 'depth', 'capacity', 'read', 'levels', 'reads', 'installed'],
        rows: [
          ['A', 'NaN', 'Infinity', '-Infinity', 'nan', 'infinity', '{1.5,NaN}', '{2027-03-01T09:00:00Z,-infinity}', 'infinity'],
          ['B', '1.5', '2.5', '3.5', '4.5', '2027-03-01T09:00:00Z', '{1.5,NULL}', '{2027-03-01T09:00:00Z}', '2027-03-01'],
        ],
      });

      deq(await response.json(), {
        failures: [
          { row: 0, field: 'level', message: "Level 'NaN' is not a valid number." },
          { row: 0, field: 'flow', message: "Flow 'Infinity' is not a valid number." },
          { row: 0, field: 'depth', message: "Depth '-Infinity' is not a valid number." },
          { row: 0, field: 'capacity', message: "Capacity 'nan' is not a valid number." },
          { row: 0, field: 'read', message: "Read 'infinity' is not a valid date and time." },
          { row: 0, field: 'levels', message: "Levels '{1.5,NaN}' has a value that is not a valid number." },
          { row: 0, field: 'reads', message: "Reads '{2027-03-01T09:00:00Z,-infinity}' has a value that is not a valid date and time." },
          { row: 0, field: 'installed', message: "Installed 'infinity' is not a valid date." },
        ],
      });
    });

    it('should report a value that cannot be converted, an altered value and a failing check in one answer', async (t) => {
      await filby.applyYaml(t.name, ADD_PITCH);

      const response = await check(['park_code', 'number', 'pitch_name', 'length', 'width', 'opens'], [
        ['DC', '1', 'One', 'long', '5', '2027-03-01 09:00:00'],
        ['DC', '2', 'Two', '10.55', '5', '2027-03-01T09:00:00Z'],
        ['DC', '3', 'Three', '6', '8', '2027-03-01T09:00:00Z'],
        ['DC', '4', 'Four', '10', '5', '2027-03-01T09:00:00Z'],
      ]);

      deq(await response.json(), {
        failures: [
          { row: 0, field: 'length', message: "Length 'long' is not a valid number." },
          { row: 0, field: 'opens', message: "Opens '2027-03-01 09:00:00' has no time zone. Add one, such as Z or +01:00." },
          { row: 1, field: 'length', message: "Length '10.55' has more than 1 decimal place." },
          { row: 2, message: "This row fails the check 'longer_than_wide'.", check: 'longer_than_wide' },
        ],
      });
    });

    it('should report every check constraint a row fails, naming the field when the check reads only one', async (t) => {
      await filby.applyYaml(t.name, ADD_PITCH);

      const response = await check(['park_code', 'number', 'pitch_name', 'length', 'width'], [
        ['DC', '1', 'One', '4', '4.5'],
        ['DC', '2', 'Two', '10', '5'],
        ['DC', '3', 'Three', '10', '12'],
        ['DC', '4', 'Four', null, '12'],
      ]);

      deq(await response.json(), {
        failures: [
          { row: 0, field: 'length', message: "Length '4' fails the check 'long_enough'.", check: 'long_enough' },
          { row: 0, message: "This row fails the check 'longer_than_wide'.", check: 'longer_than_wide' },
          { row: 2, message: "This row fails the check 'longer_than_wide'.", check: 'longer_than_wide' },
        ],
      });
    });

    it('should not test a check constraint against a value that could not be converted', async (t) => {
      await filby.applyYaml(t.name, ADD_PITCH);

      const response = await check(['park_code', 'number', 'pitch_name', 'length', 'width'], [['DC', '1', 'One', '4', 'wide']]);

      deq(await response.json(), {
        failures: [
          { row: 0, field: 'length', message: "Length '4' fails the check 'long_enough'.", check: 'long_enough' },
          { row: 0, field: 'width', message: "Width 'wide' is not a valid number." },
        ],
      });
    });

    it('should report a missing value for a key field or a field that is not nullable', async (t) => {
      await filby.applyYaml(t.name, ADD_PITCH);

      const response = await check(['park_code', 'number', 'pitch_name', 'surface'], [['DC', null, null, null], [null, '2', 'Two', 'Grass'], ['DC', '3', '', null]]);

      deq(await response.json(), {
        failures: [
          { row: 0, field: 'number', message: 'Number needs a value.' },
          { row: 0, field: 'pitch_name', message: 'Pitch Name needs a value.' },
          { row: 1, field: 'park_code', message: 'Park Code needs a value.' },
        ],
      });
    });

    it('should report a whole number that a JSON number cannot hold exactly', async (t) => {
      await filby.applyYaml(t.name, ADD_PITCH);

      const response = await check(['park_code', 'number', 'pitch_name', 'visitors'], [['DC', '1', 'One', '9007199254740993'], ['DC', '2', 'Two', '9007199254740991']]);

      deq(await response.json(), {
        failures: [{ row: 0, field: 'visitors', message: "Visitors '9007199254740993' is not between -9007199254740991 and 9007199254740991." }],
      });
    });

    it('should report every row whose key another row of the request has, comparing the converted values', async (t) => {
      await filby.applyYaml(t.name, ADD_PITCH);

      const response = await check(['park_code', 'number', 'pitch_name'], [['DC', '1', 'One'], ['DC', '2', 'Two'], ['PV', '1', 'Three'], ['DC', '01', 'Four'], ['DC', ' 1', 'Five'], [null, '1', 'Six'], [null, '1', 'Seven']]);

      deq(await response.json(), {
        failures: [
          { row: 0, message: "Park Code 'DC' with Number '1' is in more than one row of this change set." },
          { row: 3, message: "Park Code 'DC' with Number '01' is in more than one row of this change set." },
          { row: 4, message: "Park Code 'DC' with Number ' 1' is in more than one row of this change set." },
          { row: 5, field: 'park_code', message: 'Park Code needs a value.' },
          { row: 6, field: 'park_code', message: 'Park Code needs a value.' },
        ],
      });
    });

    it('should test only the fields the request holds', async (t) => {
      await filby.applyYaml(t.name, ADD_PITCH);

      const response = await check(['number', 'park_code'], [['1', 'DC'], ['2', 'DC']]);

      deq(await response.json(), { failures: [], rows: ['new', 'new'], missing: [] });
    });

    it('should write nothing', async (t) => {
      await filby.applyYaml(t.name, ADD_PITCH, setPitches('2026 Pitches', '2026-01-01T00:00:00Z', [{ 'Park Code': 'DC', Number: 1, 'Pitch Name': 'One' }]));
      const before = await counts();

      await check(['park_code', 'number', 'pitch_name', 'length'], [['DC', '1', 'Renamed', '10'], ['DC', '2', 'Two', '10']]);
      await check(['park_code', 'number', 'pitch_name', 'length'], [['DC', '1', 'Renamed', 'long'], ['DC', '1', 'Two', '1']]);
      await post(`${PITCH}/questions`, { fields: ['park_code', 'number', 'opens'], rows: [['DC', '1', '2027-03-01 09:00:00']] });

      deq(await counts(), before);
    });
  });

  describe('References', () => {

    const parks = (...data) => ({ entity: 'Park', version: 1, action: 'SET', data });
    const lodges = (...data) => ({ entity: 'Lodge', version: 1, action: 'SET', data });
    const wardens = (...data) => ({ entity: 'Warden', version: 1, action: 'SET', data });
    const without = (entity, ...data) => ({ entity, version: 1, action: 'DELETE', data });
    const changeSet = (description, effective, ...frames) => ({ operation: 'ADD_CHANGE_SET', description, effective, frames });
    const DC = { Code: 'DC', Name: 'Devon Cliffs' };
    const GA = { Code: 'GA', Name: 'Greenacres' };

    async function applyParks(t, ...changeSets) {
      await filby.applyYaml(t.name, YAML.stringify([...ADD_PARKS, ...changeSets]));
    }

    async function failures(route, body) {
      const response = await post(route, { compare: false, effective: EFFECTIVE, ...body });
      eq(response.status, 200);
      return (await response.json()).failures;
    }

    it('should pass a row that names a row in force at the effective date', async (t) => {
      await applyParks(t, changeSet('Parks', LONG_AGO, parks(DC)));

      deq(await failures(LODGE, { fields: LODGE_FIELDS, rows: [['L1', 'DC']] }), []);
    });

    it('should report every row that names a row which was never set, on the field that names it', async (t) => {
      await applyParks(t, changeSet('Parks', LONG_AGO, parks(DC)));

      deq(await failures(LODGE, { fields: ['code', 'sleeps', 'park_code'], rows: [['L1', '4', 'ZZ'], ['L2', '4', 'DC'], ['L3', '6', 'YY']] }), [
        { row: 0, field: 'park_code', message: "Unknown Park Code 'ZZ'. No Park v1 record with this code exists." },
        { row: 2, field: 'park_code', message: "Unknown Park Code 'YY'. No Park v1 record with this code exists." },
      ]);
    });

    it('should report a row that names a row not in force at the effective date', async (t) => {
      await applyParks(t, changeSet('Parks', LONG_AGO, parks(DC)), changeSet('Closure', '2026-06-01T00:00:00Z', without('Park', { Code: 'DC' })));

      deq(await failures(LODGE, { fields: LODGE_FIELDS, rows: [['L1', 'DC']] }), [
        { row: 0, field: 'park_code', message: "Park Code 'DC' exists, but no Park v1 record with this code is in force on 1 January 2027." },
      ]);
    });

    it('should report a row that names a row which only a later change set adds', async (t) => {
      await applyParks(t, changeSet('Parks', SCHEDULED, parks(DC)));

      deq(await failures(LODGE, { fields: LODGE_FIELDS, rows: [['L1', 'DC']] }), [
        { row: 0, field: 'park_code', message: "Park Code 'DC' exists, but no Park v1 record with this code is in force on 1 January 2027." },
      ]);
    });

    it('should not check a referring field that is empty or that the request does not hold', async (t) => {
      await applyParks(t);

      deq(await failures(LODGE, { fields: LODGE_FIELDS, rows: [['L1', null]] }), []);
      deq(await failures(LODGE, { fields: ['code'], rows: [['L1']] }), []);
    });

    it('should report a row that names a row which a later change set deletes, with that change set', async (t) => {
      await applyParks(t, changeSet('Parks', LONG_AGO, parks(DC)), changeSet('Closure', SCHEDULED, without('Park', { Code: 'DC' })));

      deq(await failures(LODGE, { fields: LODGE_FIELDS, rows: [['L1', 'DC']] }), [
        { row: 0, field: 'park_code', message: "Park Code 'DC' exists, but no Park v1 record with this code is in force on 1 March 2999 (change set 'Closure')." },
      ]);
    });

    it('should report each deleted row that rows in force still name, after the rows set and on the whole row', async (t) => {
      await applyParks(t, changeSet('Parks', LONG_AGO, parks(DC, GA, { Code: 'SX', Name: 'Seashore' }), lodges({ Code: 'L1', 'Park Code': 'DC' }, { Code: 'L2', 'Park Code': 'DC' }, { Code: 'L3', 'Park Code': 'GA' })));

      deq(await failures(PARK, { fields: PARK_FIELDS, rows: [['TP', 'Thorpe Park']], deleted: [['GA'], ['SX'], ['DC']] }), [
        { row: 1, message: "Code 'GA' is still referenced by 1 Lodge v1 record." },
        { row: 3, message: "Code 'DC' is still referenced by 2 Lodge v1 records." },
      ]);
    });

    it('should read the key of a deleted row in the order its fields have in the request', async (t) => {
      await filby.applyYaml(t.name, ADD_PITCH, YAML.stringify([
        { operation: 'ADD_ENTITY', name: 'Warden', version: 1, fields: { Code: 'TEXT', 'Park Code': 'VARCHAR(2)', Number: 'INTEGER' }, key: ['Code'], references: [{ entity: 'Pitch@1', on: { 'Park Code': 'Park Code', Number: 'Number' } }] },
        changeSet('Pitches', LONG_AGO, { entity: 'Pitch', version: 1, action: 'SET', data: [{ 'Park Code': 'DC', Number: 7, 'Pitch Name': 'Seven' }] }, { entity: 'Warden', version: 1, action: 'SET', data: [{ Code: 'W1', 'Park Code': 'DC', Number: 7 }] }),
      ]));

      deq(await failures(PITCH, { fields: ['pitch_name', 'number', 'park_code'], rows: [], deleted: [['7', 'DC']] }), [
        { row: 0, message: "Park Code 'DC' with Number '7' is still referenced by 1 Warden v1 record." },
      ]);
    });

    it('should report a deleted row once when rows of two entities still name it', async (t) => {
      await applyParks(t, changeSet('Parks', LONG_AGO, parks(DC), lodges({ Code: 'L1', 'Park Code': 'DC' }), wardens({ Code: 'W1', 'Park Code': 'DC' })));

      deq(await failures(PARK, { fields: PARK_FIELDS, rows: [], deleted: [['DC']] }), [{ row: 0, message: "Code 'DC' is still referenced by 1 Lodge v1 record." }]);
    });

    it('should report a deleted row that a later change set names, with that change set', async (t) => {
      await applyParks(t, changeSet('Parks', LONG_AGO, parks(DC)), changeSet('Lodges', SCHEDULED, lodges({ Code: 'L1', 'Park Code': 'DC' })));

      deq(await failures(PARK, { fields: PARK_FIELDS, rows: [], deleted: [['DC']] }), [
        { row: 0, message: "Code 'DC' is still referenced by 1 Lodge v1 record on 1 March 2999 (change set 'Lodges')." },
      ]);
    });

    it('should report the rows in the order of the request, whichever effective date breaks each', async (t) => {
      await applyParks(t, changeSet('Parks', LONG_AGO, parks(DC)), changeSet('Closure', SCHEDULED, without('Park', { Code: 'DC' })));

      deq(await failures(LODGE, { fields: LODGE_FIELDS, rows: [['L1', 'DC'], ['L2', 'ZZ']] }), [
        { row: 0, field: 'park_code', message: "Park Code 'DC' exists, but no Park v1 record with this code is in force on 1 March 2999 (change set 'Closure')." },
        { row: 1, field: 'park_code', message: "Unknown Park Code 'ZZ'. No Park v1 record with this code exists." },
      ]);
    });

    it('should name the later change set that breaks the reference, and not another with the same effective date', async (t) => {
      await applyParks(t,
        changeSet('Parks', LONG_AGO, parks(DC, GA)),
        changeSet('Closure', SCHEDULED, without('Park', { Code: 'DC' }), lodges({ Code: 'L9', 'Park Code': 'GA' })),
        changeSet('Also scheduled', SCHEDULED, parks({ Code: 'PV', Name: 'Primrose Valley' })));

      deq(await failures(LODGE, { fields: LODGE_FIELDS, rows: [['L1', 'DC']] }), [
        { row: 0, field: 'park_code', message: "Park Code 'DC' exists, but no Park v1 record with this code is in force on 1 March 2999 (change set 'Closure')." },
      ]);
      deq(await failures(PARK, { fields: PARK_FIELDS, rows: [], deleted: [['GA']] }), [
        { row: 0, message: "Code 'GA' is still referenced by 1 Lodge v1 record on 1 March 2999 (change set 'Closure')." },
      ]);
    });

    it('should pass a deleted row that only rows no longer in force name', async (t) => {
      await applyParks(t, changeSet('Parks', LONG_AGO, parks(DC), lodges({ Code: 'L1', 'Park Code': 'DC' })), changeSet('Moved', '2026-06-01T00:00:00Z', parks(GA), lodges({ Code: 'L1', 'Park Code': 'GA' })));

      deq(await failures(PARK, { fields: PARK_FIELDS, rows: [], deleted: [['DC']] }), []);
    });

    it('should pass a row that names a row which the same change set sets in another entity', async (t) => {
      await applyParks(t);

      deq(await failures(LODGE, { fields: LODGE_FIELDS, rows: [['L1', 'TP']], others: [{ name: 'Park', version: 1, fields: PARK_FIELDS, rows: [['TP', 'Thorpe Park']] }] }), []);
    });

    it('should report a row that names a row which the same change set deletes from another entity', async (t) => {
      await applyParks(t, changeSet('Parks', LONG_AGO, parks(DC)));

      deq(await failures(LODGE, { fields: LODGE_FIELDS, rows: [['L1', 'DC']], others: [{ name: 'Park', version: 1, fields: ['code'], rows: [], deleted: [['DC']] }] }), [
        { row: 0, field: 'park_code', message: "Park Code 'DC' exists, but no Park v1 record with this code is in force on 1 January 2027." },
      ]);
    });

    it('should pass a deleted row when the same change set deletes or moves the rows of another entity that name it', async (t) => {
      await applyParks(t, changeSet('Parks', LONG_AGO, parks(DC, GA), lodges({ Code: 'L1', 'Park Code': 'DC' }, { Code: 'L2', 'Park Code': 'DC' })));

      deq(await failures(PARK, { fields: PARK_FIELDS, rows: [], deleted: [['DC']], others: [{ name: 'Lodge', version: 1, fields: LODGE_FIELDS, rows: [['L1', 'GA']], deleted: [['L2']] }] }), []);
    });

    it('should leave a fault on a row of another entity to the request for that entity', async (t) => {
      await applyParks(t, changeSet('Parks', LONG_AGO, parks(DC), lodges({ Code: 'L1', 'Park Code': 'DC' })));

      deq(await failures(LODGE, { fields: LODGE_FIELDS, rows: [['L2', 'DC']], others: [{ name: 'Park', version: 1, fields: ['code'], rows: [], deleted: [['DC']] }] }), [
        { row: 0, field: 'park_code', message: "Park Code 'DC' exists, but no Park v1 record with this code is in force on 1 January 2027." },
      ]);
      deq(await failures(LODGE, { fields: LODGE_FIELDS, rows: [['L2', null]], others: [{ name: 'Park', version: 1, fields: ['code'], rows: [], deleted: [['DC']] }] }), []);
    });

    it('should check no reference, and say which other entity has failures of its own, when its rows cannot be stored', async (t) => {
      await applyParks(t);
      const result = async (route, body) => (await post(route, { compare: false, effective: EFFECTIVE, ...body })).json();

      deq(await result(LODGE, { fields: LODGE_FIELDS, rows: [['L1', 'ZZ']], others: [{ name: 'Warden', version: 1, fields: ['code', 'park_code'], rows: [['W1', 'DC'], ['W1', 'DC']] }] }), { failures: [], unchecked: [{ name: 'Warden', version: 1 }] });
      deq(await result(PARK, { fields: PARK_FIELDS, rows: [['DC', 'Devon Cliffs']], others: [{ name: 'Lodge', version: 1, fields: ['code', 'sleeps'], rows: [['L2', 'four']] }, { name: 'Warden', version: 1, fields: ['code'], rows: [['W1']] }] }), {
        failures: [],
        unchecked: [{ name: 'Lodge', version: 1 }],
      });
    });

    it('should leave the sequence of frame ids as it was', async (t) => {
      await applyParks(t, changeSet('Parks', LONG_AGO, parks(DC, GA), lodges({ Code: 'L1', 'Park Code': 'DC' })));
      const sequence = () => filby.withTransaction((tx) => tx.query("SELECT last_value, is_called FROM pg_sequences s, LATERAL (SELECT is_called FROM fby_data_frame_id_seq) c WHERE s.sequencename = 'fby_data_frame_id_seq'").then(({ rows }) => rows[0]));
      const before = await sequence();
      const until = { effective: SCHEDULED, rows: [['L1', 'DC']], deleted: [['L2']] };
      const park = { name: 'Park', version: 1, fields: PARK_FIELDS, rows: [['PV', 'Primrose Valley']], deleted: [['GA']], until: { rows: [['GA', 'Greenacres']], deleted: [['PV']] } };

      deq(await failures(LODGE, { fields: LODGE_FIELDS, rows: [['L1', 'PV'], ['L2', 'ZZ']], deleted: [['L3']], others: [park], until }), [{ row: 1, field: 'park_code', message: "Unknown Park Code 'ZZ'. No Park v1 record with this code exists." }]);
      deq(await failures(LODGE, { fields: LODGE_FIELDS, rows: [['L1', 'PV']], others: [{ ...park, rows: [['PV', 'Primrose Valley'], ['PV', 'Primrose']] }], until }), []);
      deq(await failures(LODGE, { fields: ['code', 'sleeps', 'park_code'], rows: [['L1', '4', 'PV']], until: { effective: SCHEDULED, rows: [['L1', 'four', 'DC']] } }).then((found) => found.length), 2);

      await filby.withTransaction((tx) => tx.query("CREATE UNIQUE INDEX one_name ON park_v1 (name)"));
      const unstorable = await post(LODGE, { compare: false, effective: EFFECTIVE, fields: LODGE_FIELDS, rows: [['L1', 'PV']], others: [{ ...park, rows: [['PV', 'Devon Cliffs']] }], until });
      eq(unstorable.status, 422);
      deq(await unstorable.json(), { error: 'The rows cannot be stored to check their references: duplicate key value violates unique constraint "one_name"' });

      deq(await sequence(), before);
    });

    it('should check a row against the rows of its own entity in the request', async (t) => {
      await applyParks(t, changeSet('Regions', LONG_AGO, { entity: 'Region', version: 1, action: 'SET', data: [{ Code: 'N' }, { Code: 'NE', 'Parent Code': 'N' }] }));
      const fields = ['code', 'parent_code'];

      deq(await failures(REGION, { fields, rows: [['SW', 'S'], ['S', null]] }), []);
      deq(await failures(REGION, { fields, rows: [['SW', 'W']] }), [{ row: 0, field: 'parent_code', message: "Unknown Parent Code 'W'. No Region v1 record with this code exists." }]);
      deq(await failures(REGION, { fields, rows: [], deleted: [['N']] }), [{ row: 0, message: "Code 'N' is still referenced by 1 Region v1 record." }]);
      deq(await failures(REGION, { fields, rows: [], deleted: [['N'], ['NE']] }), []);
    });

    it('should report the key of a deleted row that cannot be converted to the type of its field', async (t) => {
      await filby.applyYaml(t.name, ADD_PITCH);

      deq(await failures(PITCH, { fields: ['park_code', 'number', 'pitch_name'], rows: [['DC', '1', 'One']], deleted: [['DC', '2'], ['DCX', 'seven']] }), [
        { row: 2, field: 'park_code', message: "Park Code 'DCX' is longer than 2 characters." },
        { row: 2, field: 'number', message: "Number 'seven' is not a valid whole number." },
      ]);
    });

    it('should report a deleted row whose key a row set or another deleted row has, comparing the converted values', async (t) => {
      await filby.applyYaml(t.name, ADD_PITCH);

      deq(await failures(PITCH, { fields: ['park_code', 'number', 'pitch_name'], rows: [['DC', '1', 'One'], ['DC', '2', 'Two']], deleted: [['DC', '01'], ['DC', '3'], ['DC', '4'], ['DC', ' 4']] }), [
        { row: 0, message: "Park Code 'DC' with Number '1' is in more than one row of this change set." },
        { row: 2, message: "Park Code 'DC' with Number '01' is in more than one row of this change set." },
        { row: 4, message: "Park Code 'DC' with Number '4' is in more than one row of this change set." },
        { row: 5, message: "Park Code 'DC' with Number ' 4' is in more than one row of this change set." },
      ]);
    });

    it('should check references while a migration that is not yet committed holds the next change set', async (t) => {
      await applyParks(t, changeSet('Parks', LONG_AGO, parks(DC)));

      await filby.withTransaction(async (tx) => {
        await tx.query("INSERT INTO fby_change_set (id, effective, description) VALUES (fby_next_change_set_id(), '2026-06-01T00:00:00Z', 'In flight')");
        deq(await failures(LODGE, { fields: LODGE_FIELDS, rows: [['L1', 'ZZ']] }), [{ row: 0, field: 'park_code', message: "Unknown Park Code 'ZZ'. No Park v1 record with this code exists." }]);
      });
    });

    it('should report the other failures alone when a row has one', async (t) => {
      await applyParks(t);

      deq(await failures(LODGE, { fields: ['code', 'park_code', 'sleeps'], rows: [['L1', 'ZZ', 'four']] }), [{ row: 0, field: 'sleeps', message: "Sleeps 'four' is not a valid whole number." }]);
    });

    it('should report a broken reference in place of the comparison', async (t) => {
      await applyParks(t);

      const response = await post(LODGE, { effective: EFFECTIVE, fields: LODGE_FIELDS, rows: [['L1', 'ZZ']] });

      deq(await response.json(), { failures: [{ row: 0, field: 'park_code', message: "Unknown Park Code 'ZZ'. No Park v1 record with this code exists." }] });
    });

    it('should check no reference without an effective date', async (t) => {
      await applyParks(t);

      for (const effective of [undefined, null, 'whenever']) deq(await failures(LODGE, { effective, fields: LODGE_FIELDS, rows: [['L1', 'ZZ']] }), [], effective);
    });

    describe('A second change set that ends the change', () => {

      const JUNE = '2027-06-01T00:00:00Z';
      const JULY = '2027-07-01T00:00:00Z';
      const SEPTEMBER = '2027-09-01T00:00:00Z';
      const PV = { Code: 'PV', Name: 'Primrose Valley' };
      const L1_AT_DC = { Code: 'L1', 'Park Code': 'DC' };
      const ending = (rest) => ({ effective: SEPTEMBER, description: 'Summer expiry', ...rest });

      it('should report a row the second change set puts back, which names a row that is no longer in force when the change ends', async (t) => {
        await applyParks(t, changeSet('Parks', LONG_AGO, parks(DC, GA, PV), lodges(L1_AT_DC)), changeSet('July', JULY, without('Park', { Code: 'DC' }), lodges({ Code: 'L1', 'Park Code': 'GA' })));

        deq(await failures(LODGE, { effective: JUNE, fields: LODGE_FIELDS, rows: [['L1', 'PV']] }), []);
        deq(await failures(LODGE, { effective: JUNE, fields: LODGE_FIELDS, rows: [['L1', 'PV']], until: ending({ rows: [['L1', 'DC']] }) }), [
          { row: 0, field: 'park_code', message: "Park Code 'DC' exists, but no Park v1 record with this code is in force on 1 September 2027 (change set 'Summer expiry').", until: true },
        ]);
      });

      it('should pass a second change set that puts back rows which name rows in force when the change ends', async (t) => {
        await applyParks(t, changeSet('Parks', LONG_AGO, parks(DC, GA, PV), lodges(L1_AT_DC)), changeSet('July', JULY, without('Park', { Code: 'GA' })));

        deq(await failures(LODGE, { effective: JUNE, fields: LODGE_FIELDS, rows: [['L1', 'PV']], until: ending({ rows: [['L1', 'DC']] }) }), []);
      });

      it('should report the failures of the first change set before those of the second', async (t) => {
        await applyParks(t, changeSet('Parks', LONG_AGO, parks(DC, GA), lodges(L1_AT_DC)), changeSet('July', JULY, without('Park', { Code: 'DC' }), lodges({ Code: 'L1', 'Park Code': 'GA' })));

        deq(await failures(LODGE, { effective: JUNE, fields: LODGE_FIELDS, rows: [['L1', 'ZZ']], until: ending({ rows: [['L1', 'DC']] }) }), [
          { row: 0, field: 'park_code', message: "Unknown Park Code 'ZZ'. No Park v1 record with this code exists." },
          { row: 0, field: 'park_code', message: "Park Code 'DC' exists, but no Park v1 record with this code is in force on 1 September 2027 (change set 'Summer expiry').", until: true },
        ]);
      });

      it('should report a row the second change set deletes, which a row in force still names when the change ends, counted on from the rows it sets', async (t) => {
        await applyParks(t, changeSet('Parks', LONG_AGO, parks(DC)));
        const lodge = { name: 'Lodge', version: 1, fields: LODGE_FIELDS, rows: [['L9', 'PV']] };

        deq(await failures(PARK, { effective: JUNE, fields: PARK_FIELDS, rows: [['PV', 'Primrose Valley'], ['DC', 'Cliffs']], others: [lodge], until: ending({ rows: [['DC', 'Devon Cliffs']], deleted: [['PV']] }) }), [
          { row: 1, message: "Code 'PV' is still referenced by 1 Lodge v1 record on 1 September 2027 (change set 'Summer expiry').", until: true },
        ]);
      });

      it('should take into account what the second change set writes to other entities', async (t) => {
        await applyParks(t, changeSet('Parks', LONG_AGO, parks(DC)));
        const lodge = { name: 'Lodge', version: 1, fields: LODGE_FIELDS, rows: [['L9', 'PV']], until: { rows: [], deleted: [['L9']] } };

        deq(await failures(PARK, { effective: JUNE, fields: PARK_FIELDS, rows: [['PV', 'Primrose Valley']], others: [lodge], until: ending({ rows: [], deleted: [['PV']] }) }), []);
      });

      it('should report a row the second change set puts back, which a later change set leaves naming a row not in force', async (t) => {
        await applyParks(t, changeSet('Parks', LONG_AGO, parks(DC, GA, PV), lodges(L1_AT_DC)), changeSet('July', JULY, lodges({ Code: 'L1', 'Park Code': 'GA' })), changeSet('Closure', SCHEDULED, without('Park', { Code: 'DC' })));

        deq(await failures(LODGE, { effective: JUNE, fields: LODGE_FIELDS, rows: [['L1', 'PV']] }), []);
        deq(await failures(LODGE, { effective: JUNE, fields: LODGE_FIELDS, rows: [['L1', 'PV']], until: ending({ rows: [['L1', 'DC']] }) }), [
          { row: 0, field: 'park_code', message: "Park Code 'DC' exists, but no Park v1 record with this code is in force on 1 March 2999 (change set 'Closure').", until: true },
        ]);
      });

      it('should report the references the first change set breaks, and each value of the second that cannot be stored, when the second cannot be stored', async (t) => {
        await applyParks(t, changeSet('Parks', LONG_AGO, parks(DC), lodges(L1_AT_DC)));

        deq(await failures(LODGE, { effective: JUNE, fields: ['code', 'sleeps', 'park_code'], rows: [['L1', '4', 'ZZ']], until: ending({ rows: [['L1', 'four', 'DC']] }) }), [
          { row: 0, field: 'park_code', message: "Unknown Park Code 'ZZ'. No Park v1 record with this code exists." },
          { row: 0, field: 'sleeps', message: "Sleeps 'four' is not a valid whole number.", until: true },
        ]);
      });

      it('should check no reference, and say which other entity has failures of its own, when what the second change set writes to it cannot be stored', async (t) => {
        await applyParks(t, changeSet('Parks', LONG_AGO, parks(DC), lodges(L1_AT_DC)));
        const park = { name: 'Park', version: 1, fields: PARK_FIELDS, rows: [], until: { rows: [['PV', 'Primrose Valley'], ['PV', 'Primrose']] } };

        deq(await (await post(LODGE, { compare: false, effective: JUNE, fields: LODGE_FIELDS, rows: [['L1', 'ZZ']], others: [park], until: ending({ rows: [['L1', 'DC']] }) })).json(), { failures: [], unchecked: [{ name: 'Park', version: 1 }] });
      });

      it('should respond with 400 for a second change set of the wrong shape, or one that does not take effect later than the first', async (t) => {
        await applyParks(t);
        const request = (until, rest) => post(LODGE, { compare: false, effective: JUNE, fields: LODGE_FIELDS, rows: [], until, ...rest });

        eq((await request('September')).status, 400);
        eq((await request({ effective: JUNE, rows: [] })).status, 400);
        eq((await request({ effective: 'September', rows: [] })).status, 400);
        eq((await request({ effective: SEPTEMBER })).status, 400);
        eq((await request({ effective: SEPTEMBER, rows: [['L1']] })).status, 400);
        eq((await request({ effective: SEPTEMBER, rows: [], description: 1 })).status, 400);
        eq((await request({ effective: SEPTEMBER, rows: [] }, { effective: undefined })).status, 400);
        eq((await request({ effective: SEPTEMBER, rows: [] }, { others: [{ name: 'Park', version: 1, fields: PARK_FIELDS, rows: [], until: { rows: [['DC']] } }] })).status, 400);
      });

      it('should write nothing', async (t) => {
        await applyParks(t, changeSet('Parks', LONG_AGO, parks(DC, GA), lodges(L1_AT_DC)));
        const written = () => filby.withTransaction((tx) => tx.query('SELECT (SELECT COUNT(*) FROM lodge_v1) AS lodges, (SELECT COUNT(*) FROM fby_data_frame) AS frames, (SELECT COUNT(*) FROM fby_change_set) AS change_sets').then(({ rows }) => rows[0]));
        const before = await written();

        await failures(LODGE, { effective: JUNE, fields: LODGE_FIELDS, rows: [['L1', 'GA']], until: ending({ rows: [['L1', 'DC']] }) });

        deq(await written(), before);
      });
    });

    it('should write nothing when it checks references', async (t) => {
      await applyParks(t, changeSet('Parks', LONG_AGO, parks(DC), lodges({ Code: 'L1', 'Park Code': 'DC' })));
      const written = () => filby.withTransaction((tx) => tx.query('SELECT (SELECT COUNT(*) FROM park_v1) AS parks, (SELECT COUNT(*) FROM lodge_v1) AS lodges, (SELECT COUNT(*) FROM fby_data_frame) AS frames, (SELECT COUNT(*) FROM fby_change_set) AS change_sets, (SELECT COUNT(*) FROM fby_change_set_entity) AS entities, (SELECT last_id FROM fby_change_set_counter) AS last_id')).then(({ rows }) => rows[0]);
      const before = await written();

      await failures(LODGE, { fields: LODGE_FIELDS, rows: [['L2', 'DC'], ['L3', 'ZZ']], deleted: [['L1']], others: [{ name: 'Park', version: 1, fields: PARK_FIELDS, rows: [['GA', 'Greenacres']], deleted: [['DC']] }] });
      await failures(LODGE, { fields: LODGE_FIELDS, rows: [['L2', 'DC']], others: [{ name: 'Warden', version: 1, fields: ['code'], rows: [['W1'], ['W1']] }] });

      deq(await written(), before);
    });

    it('should respond with 400 for deleted rows or other entities of the wrong shape', async (t) => {
      await applyParks(t);
      const bodies = [
        [{ deleted: {} }, "'deleted' must be an array"],
        [{ deleted: [['L1'], 'L2'] }, 'Deleted row 1 must be an array of 1 values, each a string'],
        [{ deleted: [['L1', 'DC']] }, 'Deleted row 0 must be an array of 1 values, each a string'],
        [{ deleted: [[null]] }, 'Deleted row 0 must be an array of 1 values, each a string'],
        [{ others: {} }, "'others' must be an array of objects"],
        [{ others: [null] }, "'others' must be an array of objects"],
        [{ others: [{ name: 'Park', version: '1', fields: ['code'], rows: [] }] }, "Each of 'others' must have a name and a version"],
        [{ others: [{ version: 1, fields: ['code'], rows: [] }] }, "Each of 'others' must have a name and a version"],
        [{ others: [{ name: 'Camp', version: 1, fields: ['code'], rows: [] }] }, "Entity 'Camp v1' does not exist"],
        [{ others: [{ name: 'Lodge', version: 1, fields: ['code'], rows: [] }] }, "'others' lists 'Lodge v1', which is the entity of the request"],
        [{ others: [{ name: 'Park', version: 1, fields: ['code'], rows: [] }, { name: 'Park', version: 1, fields: ['code'], rows: [] }] }, "'others' lists 'Park v1' more than once"],
        [{ others: [{ name: 'Park', version: 1, fields: ['name'], rows: [] }] }, "'fields' must include every key field of entity 'Park v1'; it has no 'code'"],
        [{ others: [{ name: 'Park', version: 1, fields: ['code'], rows: [['DC', 'Devon Cliffs']] }] }, 'Row 0 must be an array of 1 values, each a string or null'],
        [{ others: [{ name: 'Park', version: 1, fields: ['code'], rows: [], deleted: [[1]] }] }, 'Deleted row 0 must be an array of 1 values, each a string'],
      ];

      for (const [body, error] of bodies) {
        const response = await post(LODGE, { effective: EFFECTIVE, fields: LODGE_FIELDS, rows: [], ...body });
        eq(response.status, 400, error);
        deq(await response.json(), { error });
      }
    });
  });

  describe('Comparison', () => {

    it('should compare each row with the entity as it stands at the effective date', async (t) => {
      await filby.applyYaml(
        t.name,
        ADD_PITCH,
        setPitches('2026 Pitches', '2026-01-01T00:00:00Z', [
          { 'Park Code': 'DC', Number: 1, 'Pitch Name': 'One', Length: 10, Width: 5, Opens: '2026-03-01T09:00:00Z' },
          { 'Park Code': 'DC', Number: 2, 'Pitch Name': 'Two', Length: 10, Width: 5 },
          { 'Park Code': 'DC', Number: 3, 'Pitch Name': 'Three' },
          { 'Park Code': 'PV', Number: 1, 'Pitch Name': 'One' },
        ]),
        setPitches('2028 Pitches', '2028-01-01T00:00:00Z', [{ 'Park Code': 'DC', Number: 4, 'Pitch Name': 'Four' }, { 'Park Code': 'DC', Number: 2, 'Pitch Name': 'Second' }]),
      );

      const response = await check(['park_code', 'number', 'pitch_name', 'length', 'width', 'opens'], [
        ['DC', '4', 'Four', null, null, null],
        ['DC', '2', 'Two', '10.0', '5', null],
        ['DC', '1', 'One', '10', '5', '2026-03-01T10:00:00+01:00'],
        ['DC', '3', 'Three', '10', null, null],
        ['DC', '5', 'Five', null, null, null],
      ]);

      eq(response.status, 200);
      deq(await response.json(), { failures: [], rows: ['new', 'identical', 'identical', 'changed', 'new'], missing: [{ park_code: 'PV', number: 1 }] });
    });

    it('should count a change set that takes effect at the effective date and leave out a later one', async (t) => {
      await filby.applyYaml(
        t.name,
        ADD_PITCH,
        setPitches('2026 Pitches', '2026-01-01T00:00:00Z', [{ 'Park Code': 'DC', Number: 1, 'Pitch Name': 'One' }, { 'Park Code': 'DC', Number: 2, 'Pitch Name': 'Two' }]),
        setPitches('2027 Pitches', EFFECTIVE, [{ 'Park Code': 'DC', Number: 1, 'Pitch Name': 'First' }]),
        deletePitches('2027 Closures', '2027-01-01T00:00:01Z', [{ 'Park Code': 'DC', Number: 2 }]),
      );
      const rows = [['DC', '1', 'First'], ['DC', '2', 'Two']];

      deq(await (await check(['park_code', 'number', 'pitch_name'], rows, '2026-12-31T23:59:59Z')).json(), { failures: [], rows: ['changed', 'identical'], missing: [] });
      deq(await (await check(['park_code', 'number', 'pitch_name'], rows, EFFECTIVE)).json(), { failures: [], rows: ['identical', 'identical'], missing: [] });
      deq(await (await check(['park_code', 'number', 'pitch_name'], rows, '2027-01-01T01:00:01+01:00')).json(), { failures: [], rows: ['identical', 'new'], missing: [] });
    });

    it('should find every row new when no change set has taken effect by the effective date', async (t) => {
      await filby.applyYaml(t.name, ADD_PITCH, setPitches('2028 Pitches', '2028-01-01T00:00:00Z', [{ 'Park Code': 'DC', Number: 1, 'Pitch Name': 'One' }]));

      deq(await (await check(['park_code', 'number', 'pitch_name'], [['DC', '1', 'One']])).json(), { failures: [], rows: ['new'], missing: [] });
      deq(await (await check(['park_code', 'number', 'pitch_name'], [])).json(), { failures: [], rows: [], missing: [] });
    });

    it('should list every record as missing, ordered by key, when the request has no rows', async (t) => {
      await filby.applyYaml(t.name, ADD_PITCH, setPitches('2026 Pitches', '2026-01-01T00:00:00Z', [{ 'Park Code': 'PV', Number: 1, 'Pitch Name': 'One' }, { 'Park Code': 'DC', Number: 10, 'Pitch Name': 'Ten' }, { 'Park Code': 'DC', Number: 9, 'Pitch Name': 'Nine' }]));

      deq(await (await check(['park_code', 'number'], [])).json(), { failures: [], rows: [], missing: [{ park_code: 'DC', number: 9 }, { park_code: 'DC', number: 10 }, { park_code: 'PV', number: 1 }] });
    });

    it('should compare only the fields the request holds', async (t) => {
      await filby.applyYaml(t.name, ADD_PITCH, setPitches('2026 Pitches', '2026-01-01T00:00:00Z', [{ 'Park Code': 'DC', Number: 1, 'Pitch Name': 'One', Length: 10 }]));

      deq(await (await check(['park_code', 'number'], [['DC', '1']])).json(), { failures: [], rows: ['identical'], missing: [] });
      deq(await (await check(['park_code', 'number', 'pitch_name'], [['DC', '1', 'One']])).json(), { failures: [], rows: ['identical'], missing: [] });
      deq(await (await check(['park_code', 'number', 'length'], [['DC', '1', null]])).json(), { failures: [], rows: ['changed'], missing: [] });
    });

    it('should find a number written another way identical, and compare a field whose type has no equality operator', async (t) => {
      await filby.applyYaml(t.name, ADD_TARIFF, YAML.stringify([{
        operation: 'ADD_CHANGE_SET',
        description: '2026 Tariffs',
        effective: '2026-01-01T00:00:00Z',
        frames: [{ entity: 'Tariff', version: 1, action: 'SET', data: [{ Code: 'A', Price: '1.50', Notes: 'peak' }, { Code: 'B', Price: '2', Notes: 'low' }] }],
      }]));

      const response = await post(TARIFF, { effective: EFFECTIVE, fields: ['code', 'price', 'notes'], rows: [['A', '1.5', 'peak'], ['B', '2.0', 'high']] });

      deq(await response.json(), { failures: [], rows: ['identical', 'changed'], missing: [] });
    });
  });

  describe('Without the comparison', () => {

    it('should return only the failures, and none of the comparison, when compare is false', async (t) => {
      await filby.applyYaml(t.name, ADD_PITCH, setPitches('2026 Pitches', '2026-01-01T00:00:00Z', [{ 'Park Code': 'DC', Number: 1, 'Pitch Name': 'One' }, { 'Park Code': 'DC', Number: 2, 'Pitch Name': 'Two' }]));
      const fields = ['park_code', 'number', 'pitch_name', 'length'];

      const clean = await post(PITCH, { compare: false, effective: EFFECTIVE, fields, rows: [['DC', '1', 'Renamed', '10']] });
      eq(clean.status, 200);
      deq(await clean.json(), { failures: [] });

      const failing = await post(PITCH, { compare: false, effective: EFFECTIVE, fields, rows: [['DC', 'one', 'One', '4']] });
      eq(failing.status, 200);
      deq(await failing.json(), {
        failures: [
          { row: 0, field: 'number', message: "Number 'one' is not a valid whole number." },
          { row: 0, field: 'length', message: "Length '4' fails the check 'long_enough'.", check: 'long_enough' },
        ],
      });
    });

    it('should need no effective date, and ignore one, when compare is false', async (t) => {
      await filby.applyYaml(t.name, ADD_PITCH);

      for (const effective of [undefined, null, 'whenever', EFFECTIVE]) {
        const response = await post(PITCH, { compare: false, effective, fields: ['park_code', 'number'], rows: [['DC', '1']] });
        eq(response.status, 200, effective);
        deq(await response.json(), { failures: [] }, effective);
      }
    });

    it('should compare when compare is true or absent', async (t) => {
      await filby.applyYaml(t.name, ADD_PITCH);

      for (const compare of [undefined, true]) {
        deq(await (await post(PITCH, { compare, effective: EFFECTIVE, fields: ['park_code', 'number'], rows: [['DC', '1']] })).json(), { failures: [], rows: ['new'], missing: [] });
        eq((await post(PITCH, { compare, fields: ['park_code', 'number'], rows: [] })).status, 400);
      }
    });

    it('should respond with 400 for a compare that is not a boolean', async (t) => {
      await filby.applyYaml(t.name, ADD_PITCH);

      for (const compare of [null, 'false', 0, 1, []]) {
        const response = await post(PITCH, { compare, effective: EFFECTIVE, fields: ['park_code', 'number'], rows: [] });
        eq(response.status, 400, JSON.stringify(compare));
        deq(await response.json(), { error: "'compare' must be a boolean" });
      }
    });
  });

  describe('Errors', () => {

    it('should respond with 400 for a body that is not JSON', async (t) => {
      await filby.applyYaml(t.name, ADD_PITCH);

      for (const route of [PITCH, `${PITCH}/questions`]) {
        for (const body of ['', 'park_code,number\nDC,1', '{"fields":']) {
          const response = await filby.fetchAdmin(new Request(`http://localhost${route}`, { method: 'POST', body }));
          eq(response.status, 400, `${route} ${body}`);
          eq(response.headers.get('Cache-Control'), 'no-cache');
          deq(await response.json(), { error: 'The request body must be JSON' });
        }
      }
    });

    it('should respond with 400 for a body of the wrong shape', async (t) => {
      await filby.applyYaml(t.name, ADD_PITCH);
      const fields = ['park_code', 'number'];
      const bodies = [
        [null, 'The request body must be an object'],
        [[], 'The request body must be an object'],
        [{ rows: [] }, "'fields' must be an array of field names"],
        [{ fields: 'park_code', rows: [] }, "'fields' must be an array of field names"],
        [{ fields: ['park_code', 1], rows: [] }, "'fields' must be an array of field names"],
        [{ fields: ['park_code', 'number', 'Pitch Name'], rows: [] }, "Entity 'Pitch v1' has no field 'Pitch Name'; its fields are 'park_code', 'number', 'pitch_name', 'surface', 'length', 'width', 'opens', 'checked', 'visitors'"],
        [{ fields: ['park_code', 'number', 'fby_action'], rows: [] }, "Entity 'Pitch v1' has no field 'fby_action'; its fields are 'park_code', 'number', 'pitch_name', 'surface', 'length', 'width', 'opens', 'checked', 'visitors'"],
        [{ fields: ['park_code', 'number', 'park_code'], rows: [] }, "'fields' lists 'park_code' more than once"],
        [{ fields: ['pitch_name'], rows: [] }, "'fields' must include every key field of entity 'Pitch v1'; it has no 'park_code', 'number'"],
        [{ fields }, "'rows' must be an array"],
        [{ fields, rows: {} }, "'rows' must be an array"],
        [{ fields, rows: [['DC', '1'], { park_code: 'DC', number: '2' }] }, 'Row 1 must be an array of 2 values, each a string or null'],
        [{ fields, rows: [['DC', '1', 'One']] }, 'Row 0 must be an array of 2 values, each a string or null'],
        [{ fields, rows: [['DC']] }, 'Row 0 must be an array of 2 values, each a string or null'],
        [{ fields, rows: [['DC', '1'], ['DC', '2'], ['DC', 3]] }, 'Row 2 must be an array of 2 values, each a string or null'],
      ];

      for (const route of [PITCH, `${PITCH}/questions`]) {
        for (const [body, error] of bodies) {
          const response = await post(route, body === null || Array.isArray(body) ? body : { effective: EFFECTIVE, ...body });
          eq(response.status, 400, `${route} ${error}`);
          deq(await response.json(), { error });
        }
      }
    });

    it('should respond with 400 for an effective date that is missing or has no time zone offset', async (t) => {
      await filby.applyYaml(t.name, ADD_PITCH);

      for (const effective of [undefined, null, 1798761600000, '2027-01-01', '2027-01-01T00:00:00', 'now']) {
        const response = await post(PITCH, { effective, fields: ['park_code', 'number'], rows: [] });
        eq(response.status, 400, effective);
        deq(await response.json(), { error: "'effective' must be an ISO 8601 timestamp with a time zone offset" });
      }
    });

    it('should respond with 413 for a body larger than 32 MiB, whether or not it says how long it is', async (t) => {
      await filby.applyYaml(t.name, ADD_PITCH);
      const limit = 32 * 1024 * 1024;
      const body = JSON.stringify({ effective: EFFECTIVE, fields: ['park_code', 'number', 'pitch_name'], rows: [['DC', '1', 'x'.repeat(limit)]] });
      const stream = () => new ReadableStream({
        start(controller) {
          controller.enqueue(new TextEncoder().encode(body));
          controller.close();
        },
      });

      for (const route of [PITCH, `${PITCH}/questions`]) {
        for (const init of [{ body }, { body: stream(), duplex: 'half' }]) {
          const response = await filby.fetchAdmin(new Request(`http://localhost${route}`, { method: 'POST', ...init }));
          eq(response.status, 413, route);
          eq(response.headers.get('Cache-Control'), 'no-cache');
          deq(await response.json(), { error: `The request body is larger than ${limit} bytes` });
        }
      }
    });

    it('should respond with 404 for an entity that does not exist', async (t) => {
      await filby.applyYaml(t.name, ADD_PITCH);

      for (const route of ['/entities/Pitch/v2/preprocess', '/entities/Pitch/v2/preprocess/questions']) {
        const response = await post(route, { effective: EFFECTIVE, fields: ['park_code', 'number'], rows: [] });
        eq(response.status, 404, route);
        deq(await response.json(), { error: "Entity 'Pitch v2' does not exist" });
      }
    });

    it('should respond with 405 for a method other than POST', async (t) => {
      await filby.applyYaml(t.name, ADD_PITCH);

      for (const route of [PITCH, `${PITCH}/questions`]) {
        for (const method of ['GET', 'HEAD', 'PUT']) {
          const response = await filby.fetchAdmin(new Request(`http://localhost${route}`, { method }));
          eq(response.status, 405, `${method} ${route}`);
          eq(response.headers.get('Allow'), 'POST');
        }
      }
    });

    it('should not be served by fetchProjections', async (t) => {
      await filby.applyYaml(t.name, ADD_PITCH);

      for (const route of [PITCH, `${PITCH}/questions`]) {
        const response = await filby.fetchProjections(new Request(`http://localhost${route}`, { method: 'POST', body: JSON.stringify({ effective: EFFECTIVE, fields: ['park_code', 'number'], rows: [] }) }));
        eq(response.status, 404, route);
      }
    });
  });

  describe('OpenAPI', () => {

    it('should describe both routes in the administrative document', async (t) => {
      await filby.applyYaml(t.name, ADD_PITCH, setPitches('2026 Pitches', '2026-01-01T00:00:00Z', [{ 'Park Code': 'DC', Number: 1, 'Pitch Name': 'One' }, { 'Park Code': 'DC', Number: 2, 'Pitch Name': 'Two' }]));

      const document = await (await filby.fetchAdmin(new Request('http://localhost/openapi.json'))).json();
      const { valid, errors } = await new Validator().validate(document);
      deq(errors, undefined);
      eq(valid, true);

      const ajv = new Ajv({ strict: false });
      addFormats(ajv);
      ajv.addSchema({ $id: 'admin', ...document });
      const compile = (schema) => ajv.compile(JSON.parse(JSON.stringify(schema).replaceAll('#/components', 'admin#/components')));

      for (const route of ['preprocess', 'preprocess/questions']) {
        const path = document.paths[`/entities/{name}/v{version}/${route}`];
        deq(Object.keys(path), ['post'], route);
        deq(path.post.parameters.map(({ name }) => name), ['name', 'version'], route);
        deq(Object.keys(path.post.responses), route.endsWith('/questions') ? ['200', '400', '404', '413'] : ['200', '400', '404', '413', '422'], route);
        eq(path.post.requestBody.required, true, route);
      }

      const operation = document.paths['/entities/{name}/v{version}/preprocess'].post;
      const request = compile(operation.requestBody.content['application/json'].schema);
      const result = compile(operation.responses['200'].content['application/json'].schema);
      const body = { effective: EFFECTIVE, fields: ['park_code', 'number', 'pitch_name', 'length'], rows: [['DC', '1', 'One', null], ['DC', '3', 'Three', null]] };
      const failing = { ...body, rows: [['DC', 'one', 'One', '1'], ['DC', '3', 'Three', '1']] };
      eq(request(body), true, JSON.stringify(request.errors));
      eq(request({ ...body, effective: undefined, compare: false }), true, JSON.stringify(request.errors));
      eq(request({ ...body, compare: 'no' }), false);
      eq(request({ ...body, deleted: [['DC', '2']], others: [{ name: 'Tariff', version: 1, fields: ['code'], rows: [['A']], deleted: [['B']] }] }), true, JSON.stringify(request.errors));
      eq(request({ ...body, deleted: [['DC', 2]] }), false);
      eq(request({ ...body, others: [{ name: 'Tariff', fields: ['code'], rows: [] }] }), false);
      eq(result({ failures: [] }), true, JSON.stringify(result.errors));
      eq(request({ ...body, rows: [['DC', 1, 'One', null]] }), false);
      const compared = await (await post(PITCH, body)).json();
      deq(compared, { failures: [], rows: ['identical', 'new'], missing: [{ park_code: 'DC', number: 2 }] });
      eq(result(compared), true, JSON.stringify(result.errors));
      const failed = await (await post(PITCH, failing)).json();
      eq(failed.failures.length, 3);
      eq(result(failed), true, JSON.stringify(result.errors));
      eq(result({ failures: [{ row: 0 }] }), false);
      eq(result({ ...compared, rows: ['missing', 'new'] }), false);

      const questions = document.paths['/entities/{name}/v{version}/preprocess/questions'].post;
      const asked = compile(questions.responses['200'].content['application/json'].schema);
      const unzoned = { fields: ['park_code', 'number', 'opens'], rows: [['DC', '1', '2027-03-01']] };
      eq(compile(questions.requestBody.content['application/json'].schema)(unzoned), true);
      const answer = await (await post(`${PITCH}/questions`, unzoned)).json();
      eq(answer.questions.length, 1);
      eq(asked(answer), true, JSON.stringify(asked.errors));
      eq(asked({ questions: [{ type: 'colour', field: 'opens' }] }), false);
    });

    it('should leave both routes out of the document that fetchProjections serves', async () => {
      const text = await (await filby.fetchProjections(new Request('http://localhost/openapi.json'))).text();
      eq(text.includes('preprocess'), false);
      eq(text.includes('Preprocess'), false);
    });
  });

  async function post(route, body) {
    return filby.fetchAdmin(new Request(`http://localhost${route}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }));
  }

  async function check(fields, rows, effective = EFFECTIVE) {
    return post(PITCH, { effective, fields, rows });
  }

  async function counts() {
    const { rows } = await filby.withTransaction((tx) => tx.query('SELECT (SELECT COUNT(*) FROM pitch_v1) AS records, (SELECT COUNT(*) FROM fby_data_frame) AS frames, (SELECT COUNT(*) FROM fby_change_set) AS change_sets, (SELECT COUNT(*) FROM pg_class) AS relations'));
    return rows[0];
  }
});

function setPitches(description, effective, data) {
  return addChangeSet(description, effective, 'SET', data);
}

function deletePitches(description, effective, data) {
  return addChangeSet(description, effective, 'DELETE', data);
}

function addChangeSet(description, effective, action, data) {
  return YAML.stringify([{ operation: 'ADD_CHANGE_SET', description, effective, frames: [{ entity: 'Pitch', version: 1, action, data }] }]);
}
