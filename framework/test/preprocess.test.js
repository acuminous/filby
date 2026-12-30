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
    await tx.query('DROP TYPE IF EXISTS surface');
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

const ADD_TARIFF = YAML.stringify([
  { operation: 'ADD_ENTITY', name: 'Tariff', version: 1, fields: { Code: 'TEXT', Price: { type: 'NUMERIC', json: 'string' }, Notes: 'JSON' }, key: ['Code'] },
]);

const PITCH = '/entities/Pitch/v1/preprocess';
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
          { row: 1, field: 'number', message: 'invalid input syntax for type integer: "two"' },
          { row: 1, field: 'surface', message: 'invalid input value for enum surface: "Sand"' },
          { row: 1, field: 'length', message: 'invalid input syntax for type numeric: "long"' },
          { row: 1, field: 'opens', message: 'invalid input syntax for type timestamp with time zone: "soon"' },
          { row: 1, field: 'visitors', message: 'invalid input syntax for type bigint: "1.5"' },
          { row: 2, field: 'park_code', message: 'value too long for type character varying(2)' },
          { row: 2, field: 'opens', message: 'date/time field value out of range: "2027-02-30T09:00:00Z"' },
          { row: 3, field: 'number', message: 'invalid input syntax for type integer: "two"' },
          { row: 3, field: 'surface', message: 'invalid input value for enum surface: "Sand"' },
          { row: 3, field: 'width', message: 'numeric field overflow' },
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
          { row: 0, field: 'length', message: "Value '10.55' would be stored as '10.6' to fit NUMERIC(4,1)" },
          { row: 0, field: 'checked', message: "Value '2027-03-01T09:00:00.6Z' would be stored as '2027-03-01 09:00:01+00' to fit TIMESTAMP(0) WITH TIME ZONE" },
        ],
      });
    });

    it('should report a value with no time zone for a field that has one', async (t) => {
      await filby.applyYaml(t.name, ADD_PITCH);

      const response = await check(['park_code', 'number', 'pitch_name', 'opens'], [['DC', '1', 'One', '2027-03-01 09:00:00'], ['DC', '2', 'Two', '2027-03-01 09:00:00 Europe/London']]);

      deq(await response.json(), {
        failures: [{ row: 0, field: 'opens', message: "Value '2027-03-01 09:00:00' has no time zone or offset, which a TIMESTAMP WITH TIME ZONE field needs" }],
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
          { row: 0, field: 'length', message: 'invalid input syntax for type numeric: "long"' },
          { row: 0, field: 'opens', message: "Value '2027-03-01 09:00:00' has no time zone or offset, which a TIMESTAMP WITH TIME ZONE field needs" },
          { row: 1, field: 'length', message: "Value '10.55' would be stored as '10.6' to fit NUMERIC(4,1)" },
          { row: 2, message: "Fails the check 'longer_than_wide'" },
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
          { row: 0, field: 'length', message: "Fails the check 'long_enough'" },
          { row: 0, message: "Fails the check 'longer_than_wide'" },
          { row: 2, message: "Fails the check 'longer_than_wide'" },
        ],
      });
    });

    it('should not test a check constraint against a value that could not be converted', async (t) => {
      await filby.applyYaml(t.name, ADD_PITCH);

      const response = await check(['park_code', 'number', 'pitch_name', 'length', 'width'], [['DC', '1', 'One', '4', 'wide']]);

      deq(await response.json(), {
        failures: [
          { row: 0, field: 'length', message: "Fails the check 'long_enough'" },
          { row: 0, field: 'width', message: 'invalid input syntax for type numeric: "wide"' },
        ],
      });
    });

    it('should report a missing value for a key field or a field that is not nullable', async (t) => {
      await filby.applyYaml(t.name, ADD_PITCH);

      const response = await check(['park_code', 'number', 'pitch_name', 'surface'], [['DC', null, null, null], [null, '2', 'Two', 'Grass'], ['DC', '3', '', null]]);

      deq(await response.json(), {
        failures: [
          { row: 0, field: 'number', message: 'A value is required' },
          { row: 0, field: 'pitch_name', message: 'A value is required' },
          { row: 1, field: 'park_code', message: 'A value is required' },
        ],
      });
    });

    it('should report a whole number that a JSON number cannot hold exactly', async (t) => {
      await filby.applyYaml(t.name, ADD_PITCH);

      const response = await check(['park_code', 'number', 'pitch_name', 'visitors'], [['DC', '1', 'One', '9007199254740993'], ['DC', '2', 'Two', '9007199254740991']]);

      deq(await response.json(), {
        failures: [{ row: 0, field: 'visitors', message: 'Is outside the range a JSON number holds exactly, which is -9007199254740991 to 9007199254740991' }],
      });
    });

    it('should report every row whose key another row of the request has, comparing the converted values', async (t) => {
      await filby.applyYaml(t.name, ADD_PITCH);

      const response = await check(['park_code', 'number', 'pitch_name'], [['DC', '1', 'One'], ['DC', '2', 'Two'], ['PV', '1', 'Three'], ['DC', '01', 'Four'], ['DC', ' 1', 'Five'], [null, '1', 'Six'], [null, '1', 'Seven']]);

      deq(await response.json(), {
        failures: [
          { row: 0, message: 'More than one row has the key (park_code=DC, number=1)' },
          { row: 3, message: 'More than one row has the key (park_code=DC, number=01)' },
          { row: 4, message: 'More than one row has the key (park_code=DC, number= 1)' },
          { row: 5, field: 'park_code', message: 'A value is required' },
          { row: 6, field: 'park_code', message: 'A value is required' },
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
          { row: 0, field: 'number', message: 'invalid input syntax for type integer: "one"' },
          { row: 0, field: 'length', message: "Fails the check 'long_enough'" },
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
        deq(Object.keys(path.post.responses), ['200', '400', '404', '413'], route);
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
