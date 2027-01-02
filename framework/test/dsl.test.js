import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { ok, strictEqual as eq, deepEqual as deq, deepStrictEqual, rejects, doesNotThrow } from 'node:assert';
import { describe, it, before, beforeEach, after } from 'node:test';
import YAML from 'yaml';
import op from 'object-path-immutable';
import { PostgresError } from 'pg-error-enum';
import { Validator } from '@seriousme/openapi-schema-validator';

import TestFilby from './TestFilby.js';
import { table } from '../lib/naming.js';
import { validateMigration } from '../lib/migrations/validate-migration.js';
import { marvFilbyDriver as driver } from '../lib/migrations/marv-filby-driver.js';

const NON_FINITE = [
  { type: 'REAL', kind: 'number', values: ['NaN', 'Infinity', '-Infinity'] },
  { type: 'DOUBLE PRECISION', kind: 'number', values: ['NaN', 'Infinity', '-Infinity'] },
  { type: 'NUMERIC', json: 'string', kind: 'number', values: ['NaN', 'Infinity', '-Infinity'] },
  { type: 'NUMERIC(7,2)', json: 'number', kind: 'number', values: ['NaN'] },
  { type: 'TIMESTAMP WITH TIME ZONE', kind: 'date and time', values: ['infinity', '-infinity'] },
  { type: 'TIMESTAMP', kind: 'date and time', values: ['infinity', '-infinity'] },
  { type: 'DATE', kind: 'date', values: ['infinity', '-infinity'] },
];

const { INVALID_NAME, SYNTAX_ERROR, CHECK_VIOLATION, NOT_NULL_VIOLATION, FOREIGN_KEY_VIOLATION, INVALID_TEXT_REPRESENTATION, INVALID_DATETIME_FORMAT, DATA_EXCEPTION, UNSAFE_NEW_ENUM_VALUE_USAGE } = PostgresError;

const config = {
  nukeCustomObjects: async (tx) => {
    await tx.query('DROP FUNCTION IF EXISTS get_vat_rates_v1');
    await tx.query('DROP FUNCTION IF EXISTS get_parks_v1');
    await tx.query('DROP FUNCTION IF EXISTS get_parks_v2');
    await tx.query('DROP FUNCTION IF EXISTS get_vat_rates_v2');
    await tx.query('DROP FUNCTION IF EXISTS get_vat_rates_v3');
    await tx.query('DROP FUNCTION IF EXISTS get_rates_v1');
    await tx.query('DROP FUNCTION IF EXISTS get_holiday_park_accommodation_grade_attribute_value_override_v1');
    await tx.query('DROP FUNCTION IF EXISTS get_holiday_park_accommodation_grade_attribute_value_override_reason_v1');
    await tx.query('DROP TABLE IF EXISTS park_v1');
    await tx.query('DROP FUNCTION IF EXISTS get_park_v1_aggregate');
    await tx.query('DROP TABLE IF EXISTS season_v1');
    await tx.query('DROP FUNCTION IF EXISTS get_season_v1_aggregate');
    await tx.query('DROP TABLE IF EXISTS rate_v1');
    await tx.query('DROP FUNCTION IF EXISTS get_rate_v1_aggregate');
    await tx.query('DROP TABLE IF EXISTS operator_v1');
    await tx.query('DROP FUNCTION IF EXISTS get_operator_v1_aggregate');
    await tx.query('DROP TABLE IF EXISTS vat_rate_v1');
    await tx.query('DROP FUNCTION IF EXISTS get_vat_rate_v1_aggregate');
    await tx.query('DROP TABLE IF EXISTS vat_rate_v2');
    await tx.query('DROP FUNCTION IF EXISTS get_vat_rate_v2_aggregate');
    await tx.query('DROP TABLE IF EXISTS cgt_rate_v1');
    await tx.query('DROP FUNCTION IF EXISTS get_cgt_rate_v1_aggregate');
    await tx.query('DROP TABLE IF EXISTS thing_v1');
    await tx.query('DROP FUNCTION IF EXISTS get_thing_v1_aggregate');
    await tx.query('DROP TABLE IF EXISTS holiday_park_accommodation_grade_attribute_value_override_v1');
    await tx.query('DROP FUNCTION IF EXISTS get_holiday_park_accommodation_grade_attribute_value_override_v1_aggregate');
    await tx.query('DROP TABLE IF EXISTS holiday_park_accommodation_grade_attribute_value_exception_v1');
    await tx.query('DROP FUNCTION IF EXISTS get_holiday_park_accommodation_grade_attribute_value_exception_v1_aggregate');
    await tx.query('DROP TABLE IF EXISTS holiday_park_accommodation_grade_attribute_value_override_reason_v1');
    await tx.query('DROP FUNCTION IF EXISTS get_holiday_park_accommodation_grade_attribute_value_override_reason_v1_aggregate');
    await tx.query('DROP TABLE IF EXISTS holiday_park_accommodation_grade_attribute_value_default_v1');
    await tx.query('DROP FUNCTION IF EXISTS get_holiday_park_accommodation_grade_attribute_value_default_v1_aggregate');
    await tx.query('DROP FUNCTION IF EXISTS get_holiday_park_accommodation_grade_attribute_value_overrides_v1');
    await tx.query('DROP TYPE IF EXISTS holiday_park_accommodation_grade_attribute_value_override_category');
    await tx.query(`DROP TYPE IF EXISTS "${'é'.repeat(32)}a"`);
    await tx.query('DROP TYPE IF EXISTS vat_tax_rate');
    await tx.query('DROP TYPE IF EXISTS cgt_tax_rate');
    await tx.query('DROP TYPE IF EXISTS season_type');
    await tx.query('DROP TYPE IF EXISTS amenity_category');
    await tx.query('DROP SCHEMA IF EXISTS other CASCADE');
    await tx.query('DROP TYPE IF EXISTS pwned');
    await tx.query('DROP TYPE IF EXISTS "pwned_as_enum_();_raise_exception_$💀$you_have_been_pwned!$💀$;_create_type_vat_tax_rate"');
    await tx.query('DROP TABLE IF EXISTS "pwned\',_1);raise_exception_$💀$you_have_been_pwned!$💀$;_v1"');
    await tx.query('DROP FUNCTION IF EXISTS "get_pwned\',_1);raise_exception_$💀$you_have_been_pwned!$💀$;_v1_aggregate"');
  },
};

const ADD_ENUM = loadYaml('ADD_ENUM');
const ALTER_ENUM = loadYaml('ALTER_ENUM');
const DROP_ENUM = loadYaml('DROP_ENUM');
const TIME_ZONE_REFUSED = "is not accepted. Use 'UTC' or a region name such as 'Europe/London'";
const ADD_ENTITY = loadYaml('ADD_ENTITY');
const DROP_ENTITY = loadYaml('DROP_ENTITY');
const ADD_PROJECTION = loadYaml('ADD_PROJECTION');
const ADD_ROOT_PROJECTION = loadYaml('ADD_ROOT_PROJECTION');
const ADD_PARK_ENTITIES = loadYaml('ADD_PARK_ENTITIES');
const ADD_NESTED_PROJECTION = loadYaml('ADD_NESTED_PROJECTION');
const ADD_PARK_CHANGE_SET = loadYaml('ADD_PARK_CHANGE_SET');
const ADD_SEASON_CHANGE_SET = loadYaml('ADD_SEASON_CHANGE_SET');
const ADD_RATE_CHANGE_SET = loadYaml('ADD_RATE_CHANGE_SET');
const ADD_OPERATOR_ENTITY = loadYaml('ADD_OPERATOR_ENTITY');
const ADD_OPERATOR_CHANGE_SET = loadYaml('ADD_OPERATOR_CHANGE_SET');
const ADD_JSON_ENTITIES = loadYaml('ADD_JSON_ENTITIES');
const ADD_JSON_PROJECTION = loadYaml('ADD_JSON_PROJECTION');
const ADD_JSON_CHANGE_SET = loadYaml('ADD_JSON_CHANGE_SET');
const DROP_PROJECTION = loadYaml('DROP_PROJECTION');
const ADD_CHANGE_SET_1 = loadYaml('ADD_CHANGE_SET_1');
const ADD_HOOK_ADD_PROJECTION = loadYaml('ADD_HOOK_ADD_PROJECTION');
const ADD_HOOK_DROP_PROJECTION = loadYaml('ADD_HOOK_DROP_PROJECTION');
const ADD_HOOK_CHANGE_SET_PROJECTION = loadYaml('ADD_HOOK_CHANGE_SET_PROJECTION');
const ADD_HOOK_CHANGE_SET_GENERAL = loadYaml('ADD_HOOK_CHANGE_SET_GENERAL');
const DROP_HOOK_ADD_CHANGE_SET_PROJECTION = loadYaml('DROP_HOOK_ADD_CHANGE_SET_PROJECTION');
const DROP_HOOK_ADD_CHANGE_SET_GENERAL = loadYaml('DROP_HOOK_ADD_CHANGE_SET_GENERAL');

describe('DSL', () => {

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

  describe('General Validation', () => {
    it('should report unknown terms', async (t) => {
      await rejects(filby.applyYaml(t.name, '- operation: WOMBAT'), (err) => {
        eq(err.message, "001.should-report-unknown-terms.yaml: /0/operation must be equal to one of the allowed values 'ADD_ENUM', 'ADD_ENTITY', 'ADD_PROJECTION', 'ADD_HOOK', 'ADD_CHANGE_SET', 'ALTER_ENUM', 'ALTER_ENTITY', 'ALTER_PROJECTION', 'DROP_ENUM', 'DROP_ENTITY', 'DROP_PROJECTION' or 'DROP_HOOK'");
        return true;
      });
    });

    it('should report invalid operation type', async (t) => {
      await rejects(filby.applyYaml(t.name, '- operation: 1'), (err) => {
        eq(err.message, "001.should-report-invalid-operation-type.yaml: /0/operation must be of type 'string'");
        return true;
      });
    });
  });

  describe('Add Enum', () => {

    const ADD_VAT_RATES = `
- operation: ADD_PROJECTION
  name: VAT Rates
  version: 1
  root: VAT Rate@1
`;

    it('should add enum', async (t) => {
      await filby.applyYaml(t.name, ADD_ENUM);

      const { rows: labels } = await filby.withTransaction((tx) => tx.query("SELECT enumlabel AS label FROM pg_enum WHERE enumtypid = 'vat_tax_rate'::regtype"));
      eq(labels.length, 3);
      deq(labels[0], { label: 'standard' });
      deq(labels[1], { label: 'reduced' });
      deq(labels[2], { label: 'zero' });
    });

    it('should record enum values', async (t) => {
      await filby.applyYaml(t.name, ADD_ENUM);

      const { rows: values } = await filby.withTransaction((tx) => tx.query('SELECT name, position, value FROM fby_enum ORDER BY position'));
      deq(values, [
        { name: 'vat_tax_rate', position: 1, value: 'standard' },
        { name: 'vat_tax_rate', position: 2, value: 'reduced' },
        { name: 'vat_tax_rate', position: 3, value: 'zero' },
      ]);
    });

    it('should reject duplicate enum', async (t) => {
      await filby.applyYaml(t.name, ADD_ENUM);
      await rejects(() => filby.applyYaml(t.name, ADD_ENUM), (err) => {
        eq(err.message, "Enum 'vat_tax_rate' already exists");
        return true;
      });
    });

    it('should name both spellings and the canonical name when enums become the same name', async (t) => {
      await filby.applyYaml(t.name, ADD_ENUM);
      await rejects(() => filby.applyYaml(t.name, transform(ADD_ENUM).set('0.name', 'VAT Tax Rate')), (err) => {
        eq(err.message, "Enum 'VAT Tax Rate' cannot be added because enum 'vat_tax_rate' already exists, and both become 'vat_tax_rate'");
        return true;
      });
    });

    it('should name both enums when PostgreSQL truncates their names to the same name', async (t) => {
      await filby.applyYaml(t.name, transform(ADD_ENUM).set('0.name', 'Holiday Park Accommodation Grade Attribute Value Override Category'));
      await rejects(() => filby.applyYaml(t.name, transform(ADD_ENUM).set('0.name', 'Holiday Park Accommodation Grade Attribute Value Override Categories')), (err) => {
        eq(err.message, "Enum 'Holiday Park Accommodation Grade Attribute Value Override Categories' cannot be added because PostgreSQL truncates its object names to 63 characters, which makes them the same as those of enum 'Holiday Park Accommodation Grade Attribute Value Override Category'. Use a name that is unique when truncated to 63 characters.");
        return true;
      });
    });

    it('should truncate enum names to 63 bytes when comparing them', async (t) => {
      await filby.applyYaml(t.name, transform(ADD_ENUM).set('0.name', `${'é'.repeat(32)}a`));
      await rejects(() => filby.applyYaml(t.name, transform(ADD_ENUM).set('0.name', `${'é'.repeat(32)}b`)), (err) => {
        eq(err.message, `Enum '${'é'.repeat(32)}b' cannot be added because PostgreSQL truncates its object names to 63 characters, which makes them the same as those of enum '${'é'.repeat(32)}a'. Use a name that is unique when truncated to 63 characters.`);
        return true;
      });
    });

    it('should require a name', async (t) => {
      await rejects(() => filby.applyYaml(
        t.name,
        transform(ADD_ENUM).del('0.name'),
      ), (err) => {
        eq(err.message, "001.should-require-a-name.yaml: /0 must have required property 'name'");
        return true;
      });
    });

    it('should require name to be a string', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_ENUM).set('0.name', 1)), (err) => {
        eq(err.message, "001.should-require-name-to-be-a-string.yaml: /0/name must be of type 'string'");
        return true;
      });
    });

    it('should escape name', async (t) => {
      await filby.applyYaml(t.name, transform(ADD_ENUM).set('0.name', 'pwned AS ENUM (); RAISE EXCEPTION $💀$You have been pwned!$💀$; CREATE TYPE vat_tax_rate'));
      const { rows: labels } = await filby.withTransaction((tx) => tx.query("SELECT * FROM pg_type WHERE typname LIKE 'pwned%' AND typtype = 'e'"));
      eq(labels.length, 1);
    });

    it('should require at least one value', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_ENUM).del('0.values')), (err) => {
        eq(err.message, "001.should-require-at-least-one-value.yaml: /0 must have required property 'values'");
        return true;
      });

      await rejects(() => filby.applyYaml(t.name, transform(ADD_ENUM).set('0.values', 1)), (err) => {
        eq(err.message, "001.should-require-at-least-one-value.yaml: /0/values must be of type 'array'");
        return true;
      });

      await rejects(() => filby.applyYaml(t.name, transform(ADD_ENUM).set('0.values', [])), (err) => {
        eq(err.message, '001.should-require-at-least-one-value.yaml: /0/values must NOT have fewer than 1 items');
        return true;
      });
    });

    it('should require values to be strings', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_ENUM).set('0.values.0', 1)), (err) => {
        eq(err.message, "001.should-require-values-to-be-strings.yaml: /0/values/0 must be of type 'string'");
        return true;
      });
    });

    it('should escape values', async (t) => {
      await rejects(filby.applyYaml(t.name, transform(ADD_ENUM).set('0.values.0', "pwned'); RAISE EXCEPTION $💀$You have been pwned!$💀$; CREATE TYPE pwned AS ENUM ('standard")), (err) => {
        eq(err.code, INVALID_NAME);
        return true;
      });
    });

    it('should allow a description', async (t) => {
      await filby.applyYaml(t.name, transform(ADD_ENUM).merge('0.description', 'wombat'));
    });

    it('should require description to be a string', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_ENUM).merge('0.description', 1)), (err) => {
        eq(err.message, "001.should-require-description-to-be-a-string.yaml: /0/description must be of type 'string'");
        return true;
      });
    });

    it('should forbid additional properties', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_ENUM).merge('0', { wombat: 1 })), (err) => {
        eq(err.message, "001.should-forbid-additional-properties.yaml: /0 must NOT have additional property 'wombat'");
        return true;
      });
    });

    it('should serve an array of an enum as an array', async (t) => {
      await filby.applyYaml(
        t.name,
        transform(ADD_ENUM).set('0.values', ['standard', 'reduced', 'zero rated']),
        transform(ADD_ENTITY).set('0.fields.1', { name: 'rate', type: 'vat_tax_rate[]' }),
        ADD_VAT_RATES,
        transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, action: 'SET', data: [{ type: 'food', rate: '{"reduced","zero rated"}' }, { type: 'books', rate: null }] }]),
      );
      const changeSetId = await getChangeSetId('2020 VAT Rates');
      const projection = await filby.getProjection('VAT Rates', 1);
      const expected = [{ type: 'books', rate: null }, { type: 'food', rate: ['reduced', 'zero rated'] }];

      for (const aggregates of await Promise.all([filby.getAggregates(changeSetId, 'VAT Rate', 1), filby.getAggregates(changeSetId, 'VAT Rate', 1)])) deq(aggregates, expected);
      deq((await filby.getDocuments(projection, changeSetId)).documents, expected);
      deq(await (await filby.fetchProjections(new Request(`http://localhost/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}`))).json(), expected);
    });
  });

  describe('Alter Enum', () => {

    const ADD_CHANGE_SET_2 = loadYaml('ADD_CHANGE_SET_2');

    const ADD_ENUM_ENTITY = `
- operation: ADD_ENTITY
  name: VAT Rate
  version: 1
  fields:
    - name: type
      type: vat_tax_rate
    - name: rate
      type: NUMERIC
      json: string
  identified_by:
    - type
`;

    const ADD_EXEMPT_RATE = `
- operation: ADD_CHANGE_SET
  description: Exempt VAT Rate
  effective: 2020-04-05T00:00:00.000Z
  frames:
    - entity: VAT Rate
      version: 1
      action: SET
      data:
        - type: exempt
          rate: 0
`;

    it('should add values after the existing ones', async (t) => {
      await filby.applyYaml(t.name, ADD_ENUM, ALTER_ENUM);

      const { rows: labels } = await filby.withTransaction((tx) => tx.query("SELECT enumlabel AS label FROM pg_enum WHERE enumtypid = 'vat_tax_rate'::regtype ORDER BY enumsortorder"));
      deq(labels, [
        { label: 'standard' },
        { label: 'reduced' },
        { label: 'zero' },
        { label: 'exempt' },
        { label: 'outside_scope' },
      ]);
    });

    it('should record added values', async (t) => {
      await filby.applyYaml(t.name, ADD_ENUM, ALTER_ENUM);

      const { rows: values } = await filby.withTransaction((tx) => tx.query('SELECT name, position, value FROM fby_enum ORDER BY position'));
      deq(values, [
        { name: 'vat_tax_rate', position: 1, value: 'standard' },
        { name: 'vat_tax_rate', position: 2, value: 'reduced' },
        { name: 'vat_tax_rate', position: 3, value: 'zero' },
        { name: 'vat_tax_rate', position: 4, value: 'exempt' },
        { name: 'vat_tax_rate', position: 5, value: 'outside_scope' },
      ]);
    });

    it('should record added values with the first change set id allocated after them', async (t) => {
      await filby.applyYaml(t.name, ADD_ENUM, ADD_ENTITY, ADD_CHANGE_SET_1, ALTER_ENUM, ADD_CHANGE_SET_2);
      const since = await getChangeSetId('2021 VAT Rates');

      const { rows: values } = await filby.withTransaction((tx) => tx.query('SELECT value, since FROM fby_enum ORDER BY position'));
      deq(values, [
        { value: 'standard', since: null },
        { value: 'reduced', since: null },
        { value: 'zero', since: null },
        { value: 'exempt', since },
        { value: 'outside_scope', since },
      ]);
    });

    it('should record values added by separate alterations with the change set id allocated after each', async (t) => {
      await filby.applyYaml(t.name, ADD_ENUM, ADD_ENTITY, transform(ALTER_ENUM).set('0.add', ['exempt']), ADD_CHANGE_SET_1, transform(ALTER_ENUM).set('0.add', ['outside_scope']), ADD_CHANGE_SET_2);

      const { rows: values } = await filby.withTransaction((tx) => tx.query('SELECT value, since FROM fby_enum WHERE since IS NOT NULL ORDER BY position'));
      deq(values, [
        { value: 'exempt', since: await getChangeSetId('2020 VAT Rates') },
        { value: 'outside_scope', since: await getChangeSetId('2021 VAT Rates') },
      ]);
    });

    it('should look the enum up by its canonical name', async (t) => {
      const ADD_SEASON_TYPE = `
- operation: ADD_ENUM
  name: Season Type
  values:
    - Owners
    - Guests
`;

      const ALTER_SEASON_TYPE = `
- operation: ALTER_ENUM
  name: Season Type
  add:
    - Staff
`;

      await filby.applyYaml(t.name, ADD_SEASON_TYPE, ALTER_SEASON_TYPE);

      const { rows: labels } = await filby.withTransaction((tx) => tx.query("SELECT enumlabel AS label FROM pg_enum WHERE enumtypid = 'season_type'::regtype ORDER BY enumsortorder"));
      deq(labels, [
        { label: 'Owners' },
        { label: 'Guests' },
        { label: 'Staff' },
      ]);

      const { rows: values } = await filby.withTransaction((tx) => tx.query('SELECT name, position, value FROM fby_enum ORDER BY position'));
      deq(values, [
        { name: 'season_type', position: 1, value: 'Owners' },
        { name: 'season_type', position: 2, value: 'Guests' },
        { name: 'season_type', position: 3, value: 'Staff' },
      ]);
    });

    it('should allow a change set in a later file to use an added value', async (t) => {
      await filby.applyYaml(t.name, ADD_ENUM, ADD_ENUM_ENTITY, ALTER_ENUM);
      await applyLaterYaml(t.name, ADD_EXEMPT_RATE);

      const { rows } = await filby.withTransaction((tx) => tx.query('SELECT type FROM vat_rate_v1'));
      deq(rows, [{ type: 'exempt' }]);
    });

    it('should reject a change set in the same file that uses an added value', async (t) => {
      await filby.applyYaml(t.name, ADD_ENUM, ADD_ENUM_ENTITY);
      await rejects(() => applyLaterYaml(t.name, ALTER_ENUM, ADD_EXEMPT_RATE), (err) => {
        eq(err.code, UNSAFE_NEW_ENUM_VALUE_USAGE);
        eq(err.message, '002.should-reject-a-change-set-in-the-same-file-that-uses-an-added-value.yaml: /1/frames/0/data/0 (VAT Rate v1) - PostgreSQL refused this row: unsafe use of new value "exempt" of enum type vat_tax_rate');
        return true;
      });
    });

    it('should reject existing values', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_ENUM, transform(ALTER_ENUM).set('0.add', ['exempt', 'standard'])), (err) => {
        eq(err.message, "Enum 'vat_tax_rate' already has value 'standard'");
        return true;
      });
    });

    it('should reject duplicate values', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_ENUM, transform(ALTER_ENUM).set('0.add', ['exempt', 'exempt'])), (err) => {
        eq(err.message, "Enum 'vat_tax_rate' already has value 'exempt'");
        return true;
      });
    });

    it('should reject existing values that contain a percent sign', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_ENUM, transform(ALTER_ENUM).set('0.add', ['100%', '100%'])), (err) => {
        eq(err.message, "Enum 'vat_tax_rate' already has value '100%'");
        return true;
      });
    });

    it('should report missing enums', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ALTER_ENUM), (err) => {
        eq(err.message, "Enum 'vat_tax_rate' does not exist");
        return true;
      });
    });

    it('should require a name', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ALTER_ENUM).del('0.name')), (err) => {
        eq(err.message, "001.should-require-a-name.yaml: /0 must have required property 'name'");
        return true;
      });
    });

    it('should require name to be a string', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ALTER_ENUM).set('0.name', 1)), (err) => {
        eq(err.message, "001.should-require-name-to-be-a-string.yaml: /0/name must be of type 'string'");
        return true;
      });
    });

    it('should escape name', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_ENUM, transform(ALTER_ENUM).set('0.name', 'vat_tax_rate; RAISE EXCEPTION $💀$You have been pwned!$💀$;')), (err) => {
        eq(err.message, "Enum 'vat_tax_rate; RAISE EXCEPTION $💀$You have been pwned!$💀$;' does not exist");
        return true;
      });
    });

    it('should require at least one value', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ALTER_ENUM).del('0.add')), (err) => {
        eq(err.message, "001.should-require-at-least-one-value.yaml: /0 must have required property 'add'");
        return true;
      });

      await rejects(() => filby.applyYaml(t.name, transform(ALTER_ENUM).set('0.add', 1)), (err) => {
        eq(err.message, "001.should-require-at-least-one-value.yaml: /0/add must be of type 'array'");
        return true;
      });

      await rejects(() => filby.applyYaml(t.name, transform(ALTER_ENUM).set('0.add', [])), (err) => {
        eq(err.message, '001.should-require-at-least-one-value.yaml: /0/add must NOT have fewer than 1 items');
        return true;
      });
    });

    it('should require values to be strings', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ALTER_ENUM).set('0.add.0', 1)), (err) => {
        eq(err.message, "001.should-require-values-to-be-strings.yaml: /0/add/0 must be of type 'string'");
        return true;
      });
    });

    it('should escape values', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_ENUM, transform(ALTER_ENUM).set('0.add.0', "pwned'); RAISE EXCEPTION $💀$You have been pwned!$💀$; CREATE TYPE pwned AS ENUM ('standard")), (err) => {
        eq(err.code, INVALID_NAME);
        return true;
      });
    });

    it('should allow a description', async (t) => {
      await filby.applyYaml(t.name, ADD_ENUM, transform(ALTER_ENUM).merge('0.description', 'wombat'));
    });

    it('should require description to be a string', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ALTER_ENUM).merge('0.description', 1)), (err) => {
        eq(err.message, "001.should-require-description-to-be-a-string.yaml: /0/description must be of type 'string'");
        return true;
      });
    });

    it('should forbid additional properties', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ALTER_ENUM).merge('0', { wombat: 1 })), (err) => {
        eq(err.message, "001.should-forbid-additional-properties.yaml: /0 must NOT have additional property 'wombat'");
        return true;
      });
    });

    async function applyLaterYaml(name, ...script) {
      const slug = name.replace(/ /g, '-').toLowerCase();
      await fs.promises.unlink(path.join(import.meta.dirname, 'migrations', `001.${slug}.yaml`));
      await fs.promises.writeFile(path.join(import.meta.dirname, 'migrations', `002.${slug}.yaml`), script.join('\n'), { encoding: 'utf-8' });
      return filby.init();
    }
  });

  describe('Drop Enum', () => {

    it('should drop enum', async (t) => {
      await filby.applyYaml(t.name, ADD_ENUM, DROP_ENUM);

      const { rows: enums } = await filby.withTransaction((tx) => tx.query("SELECT * FROM pg_type WHERE typname LIKE '%_tax_rate' AND typtype = 'e'"));
      eq(enums.length, 0);
    });

    it('should remove recorded enum values', async (t) => {
      await filby.applyYaml(t.name, ADD_ENUM, DROP_ENUM);

      const { rows: values } = await filby.withTransaction((tx) => tx.query('SELECT * FROM fby_enum'));
      eq(values.length, 0);
    });

    it('should ignore other enums', async (t) => {
      const ADD_ANOTHER_ENUM = `
- operation: ADD_ENUM
  name: 'cgt_tax_rate'
  values:
  - residential_property
  - commercial_property
`;

      await filby.applyYaml(t.name, ADD_ENUM, ADD_ANOTHER_ENUM, DROP_ENUM);

      const { rows: enums } = await filby.withTransaction((tx) => tx.query("SELECT * FROM pg_type WHERE typname LIKE '%_tax_rate' AND typtype = 'e'"));
      eq(enums.length, 1);
    });

    it('should look the enum up by its canonical name', async (t) => {
      const ADD_SEASON_TYPE = `
- operation: ADD_ENUM
  name: Season Type
  values:
    - Owners
    - Guests
`;

      const DROP_SEASON_TYPE = `
- operation: DROP_ENUM
  name: Season Type
`;

      await filby.applyYaml(t.name, ADD_SEASON_TYPE, DROP_SEASON_TYPE);

      const { rows: enums } = await filby.withTransaction((tx) => tx.query("SELECT * FROM pg_type WHERE typname = 'season_type' AND typtype = 'e'"));
      eq(enums.length, 0);

      const { rows: values } = await filby.withTransaction((tx) => tx.query("SELECT * FROM fby_enum WHERE name = 'season_type'"));
      eq(values.length, 0);
    });

    it('should require a name', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(DROP_ENUM).del('0.name')), (err) => {
        eq(err.message, "001.should-require-a-name.yaml: /0 must have required property 'name'");
        return true;
      });
    });

    it('should require name to be a string', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(DROP_ENUM).set('0.name', 1)), (err) => {
        eq(err.message, "001.should-require-name-to-be-a-string.yaml: /0/name must be of type 'string'");
        return true;
      });
    });

    it('should escape name', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_ENUM, transform(DROP_ENUM).set('0.name', 'vat_tax_rate; RAISE EXCEPTION $💀$You have been pwned!$💀$;')), (err) => {
        eq(err.message, "Enum 'vat_tax_rate; RAISE EXCEPTION $💀$You have been pwned!$💀$;' does not exist");
        return true;
      });
    });

    it('should allow a description', async (t) => {
      await filby.applyYaml(t.name, ADD_ENUM, transform(DROP_ENUM).merge('0.description', 'wombat'));
    });

    it('should require description to be a string', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(DROP_ENUM).merge('0.description', 1)), (err) => {
        eq(err.message, "001.should-require-description-to-be-a-string.yaml: /0/description must be of type 'string'");
        return true;
      });
    });

    it('should forbid additional properties', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(DROP_ENUM).merge('0', { wombat: 1 })), (err) => {
        eq(err.message, "001.should-forbid-additional-properties.yaml: /0 must NOT have additional property 'wombat'");
        return true;
      });
    });

    it('should report missing enums', async (t) => {
      await rejects(() => filby.applyYaml(t.name, DROP_ENUM), (err) => {
        eq(err.message, "Enum 'vat_tax_rate' does not exist");
        return true;
      });
    });
  });

  describe('Add Entity', () => {

    const ADD_AMENITY_CATEGORY = `
- operation: ADD_ENUM
  name: Amenity Category
  values:
    - Pool
    - Entertainment
`;

    it('should add entity', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY);

      const { rows: entities } = await filby.withTransaction((tx) => tx.query('SELECT name, version FROM fby_entity'));
      eq(entities.length, 1);
      deq(entities[0], { name: 'VAT Rate', version: 1 });
    });

    it('should record entity fields', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY);

      deq(await getEntityFields(), [
        { position: 1, name: 'type', type: 'TEXT', identity: true },
        { position: 2, name: 'rate', type: 'NUMERIC', identity: false },
      ]);
    });

    it('should record canonical field names', async (t) => {
      await filby.applyYaml(t.name, transform(transform(ADD_ENTITY).set('0.fields.0.name', 'Tax Type')).set('0.identified_by.0', 'Tax Type'));

      const [field] = await getEntityFields();
      eq(field.name, 'tax_type');
    });

    it('should record entity checks', async (t) => {
      await filby.applyYaml(t.name, transform(ADD_ENTITY).merge('0.checks', { min_rate: '(rate >= 0)', max_rate: '(rate <= 1)' }));

      const { rows: checks } = await filby.withTransaction((tx) => tx.query('SELECT name, expression FROM fby_entity_check ORDER BY name'));
      deq(checks, [
        { name: 'max_rate', expression: '(rate <= 1)' },
        { name: 'min_rate', expression: '(rate >= 0)' },
      ]);
    });

    it('should constrain entity tables to one frame per key per change set', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY);

      const { rows: constraints } = await filby.withTransaction((tx) => tx.query(`
        SELECT c.contype AS type, array_agg(a.attname::TEXT ORDER BY k.ordinality) AS columns, c.confdeltype AS on_delete
        FROM pg_constraint c
        CROSS JOIN unnest(c.conkey) WITH ORDINALITY k (attnum, ordinality)
        INNER JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k.attnum
        WHERE c.conrelid = 'vat_rate_v1'::regclass
          AND c.contype IN ('u', 'f')
        GROUP BY c.oid, c.contype, c.confdeltype
        ORDER BY c.contype`));
      deq(constraints, [
        { type: 'f', columns: ['fby_frame_id', 'fby_change_set_id', 'fby_action'], on_delete: 'c' },
        { type: 'u', columns: ['fby_change_set_id', 'type'], on_delete: ' ' },
      ]);
    });

    for (const type of ['TIME WITH TIME ZONE', 'time  with time zone', 'TIMETZ', 'TIME(3) WITH TIME ZONE', 'timetz(3)', 'pg_catalog.timetz', 'TIMETZ[]', 'TIME WITH TIME ZONE[]', 'TIMETZ[3][3]', 'TIMETZ ARRAY']) {
      it(`should refuse a field of type ${type}`, async (t) => {
        const entity = transform(ADD_ENTITY).insert('0.fields', { name: 'opens', type }, 2);

        await rejects(() => filby.applyYaml(t.name, entity), (err) => {
          eq(err.message, `001.${t.name.replace(/ /g, '-').toLowerCase()}.yaml: Entity 'VAT Rate v1' field 'opens' cannot be '${type}'. Use TIME or TIMESTAMP WITH TIME ZONE`);
          return true;
        });
      });
    }

    it('should refuse a field of type TIME WITH TIME ZONE declared in a map of fields', async (t) => {
      const entity = `
- operation: ADD_ENTITY
  name: Opening
  fields:
    code: TEXT
    opens:
      type: TIMETZ
    closes: TIME WITH TIME ZONE
  key:
    - code
`;

      await rejects(() => filby.applyYaml(t.name, entity), (err) => {
        eq(err.message, "001.should-refuse-a-field-of-type-time-with-time-zone-declared-in-a-map-of-fields.yaml: Entity 'Opening v1' field 'opens' cannot be 'TIMETZ'. Use TIME or TIMESTAMP WITH TIME ZONE");
        return true;
      });
    });

    it('should accept fields of the other time types', async (t) => {
      const entity = transform(ADD_ENTITY).set('0.fields', [
        { name: 'type', type: 'TEXT' },
        { name: 'opens', type: 'TIME' },
        { name: 'closes', type: 'TIME(3) WITHOUT TIME ZONE' },
        { name: 'local', type: 'TIMESTAMP' },
        { name: 'expires', type: 'TIMESTAMP WITH TIME ZONE' },
        { name: 'reviews', type: 'TIMESTAMPTZ[]' },
      ]);

      await filby.applyYaml(t.name, entity);

      const { fields } = await (await filby.fetchAdmin(new Request('http://localhost/entities/VAT%20Rate/v1'))).json();
      deq(fields.map(({ type }) => type), ['TEXT', 'TIME', 'TIME(3) WITHOUT TIME ZONE', 'TIMESTAMP', 'TIMESTAMP WITH TIME ZONE', 'TIMESTAMPTZ[]']);
    });

    it('should reject duplicate entity', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY);
      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY), (err) => {
        eq(err.message, "Entity 'VAT Rate v1' already exists");
        return true;
      });
    });

    it('should name both spellings and the canonical name when entities become the same table', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY);
      await rejects(() => filby.applyYaml(t.name, transform(ADD_ENTITY).set('0.name', 'vat rate')), (err) => {
        eq(err.message, "Entity 'vat rate v1' cannot be added because entity 'VAT Rate v1' already exists, and both become 'vat_rate_v1'");
        return true;
      });
    });

    it('should name both spellings and the canonical name when entities with long names become the same table', async (t) => {
      await filby.applyYaml(t.name, `
- operation: ADD_ENTITY
  name: Holiday Park Accommodation Grade Attribute Value Override Reason
  fields:
    Code: TEXT
  key:
    - Code`);
      await rejects(() => filby.applyYaml(t.name, `
- operation: ADD_ENTITY
  name: holiday park accommodation grade attribute value override reason
  fields:
    Code: TEXT
  key:
    - Code`), (err) => {
        eq(err.message, "Entity 'holiday park accommodation grade attribute value override reason v1' cannot be added because entity 'Holiday Park Accommodation Grade Attribute Value Override Reason v1' already exists, and both become 'holiday_park_accommodation_grade_attribute_value_override_reason_v1'");
        return true;
      });
    });

    it('should name both entities when PostgreSQL truncates their object names to the same names', async (t) => {
      await filby.applyYaml(t.name, `
- operation: ADD_ENTITY
  name: Holiday Park Accommodation Grade Attribute Value Override
  fields:
    Code: TEXT
  key:
    - Code`);
      await rejects(() => filby.applyYaml(t.name, `
- operation: ADD_ENTITY
  name: Holiday Park Accommodation Grade Attribute Value Override
  version: 2
  fields:
    Code: TEXT
  key:
    - Code`), (err) => {
        eq(err.message, "Entity 'Holiday Park Accommodation Grade Attribute Value Override v2' cannot be added because PostgreSQL truncates its object names to 63 characters, which makes them the same as those of entity 'Holiday Park Accommodation Grade Attribute Value Override v1'. Use a name that is unique when truncated to 63 characters.");
        return true;
      });
    });

    it('should name both entities when PostgreSQL truncates their table names to the same name', async (t) => {
      await filby.applyYaml(t.name, `
- operation: ADD_ENTITY
  name: Holiday Park Accommodation Grade Attribute Value Override Reason
  fields:
    Code: TEXT
  key:
    - Code`);
      await rejects(() => filby.applyYaml(t.name, `
- operation: ADD_ENTITY
  name: Holiday Park Accommodation Grade Attribute Value Override Reasons
  fields:
    Code: TEXT
  key:
    - Code`), (err) => {
        eq(err.message, "Entity 'Holiday Park Accommodation Grade Attribute Value Override Reasons v1' cannot be added because PostgreSQL truncates its object names to 63 characters, which makes them the same as those of entity 'Holiday Park Accommodation Grade Attribute Value Override Reason v1'. Use a name that is unique when truncated to 63 characters.");
        return true;
      });
    });

    it('should name both entities when PostgreSQL truncates only their unique constraint names to the same name', async (t) => {
      await filby.applyYaml(t.name, `
- operation: ADD_ENTITY
  name: Holiday Park Accommodation Grade Attribute Value Default
  fields:
    Code: TEXT
  key:
    - Code`);
      await rejects(() => filby.applyYaml(t.name, `
- operation: ADD_ENTITY
  name: Holiday Park Accommodation Grade Attribute Value Default
  version: 2
  fields:
    Code: TEXT
  key:
    - Code`), (err) => {
        eq(err.message, "Entity 'Holiday Park Accommodation Grade Attribute Value Default v2' cannot be added because PostgreSQL truncates its object names to 63 characters, which makes them the same as those of entity 'Holiday Park Accommodation Grade Attribute Value Default v1'. Use a name that is unique when truncated to 63 characters.");
        return true;
      });
    });

    it('should name the projection when PostgreSQL truncates an entity object name to the same name as its function', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, `
- operation: ADD_PROJECTION
  name: Holiday Park Accommodation Grade Attribute Value Override
  root: VAT Rate@1`);
      await rejects(() => filby.applyYaml(t.name, `
- operation: ADD_ENTITY
  name: Holiday Park Accommodation Grade Attribute Value Override
  fields:
    Code: TEXT
  key:
    - Code`), (err) => {
        eq(err.message, "Entity 'Holiday Park Accommodation Grade Attribute Value Override v1' cannot be added because PostgreSQL truncates its object names to 63 characters, which makes them the same as those of projection 'Holiday Park Accommodation Grade Attribute Value Override v1'. Use a name that is unique when truncated to 63 characters.");
        return true;
      });
    });

    it('should add entities with long names that PostgreSQL truncates to different names', async (t) => {
      await filby.applyYaml(t.name, `
- operation: ADD_ENTITY
  name: Holiday Park Accommodation Grade Attribute Value Override
  fields:
    Code: TEXT
  key:
    - Code
- operation: ADD_ENTITY
  name: Holiday Park Accommodation Grade Attribute Value Exception
  fields:
    Code: TEXT
  key:
    - Code`);

      const { rows: entities } = await filby.withTransaction((tx) => tx.query('SELECT name, version FROM fby_entity ORDER BY name'));
      deq(entities, [
        { name: 'Holiday Park Accommodation Grade Attribute Value Exception', version: 1 },
        { name: 'Holiday Park Accommodation Grade Attribute Value Override', version: 1 },
      ]);
    });

    it('should name both spellings and the canonical name when fields become the same name', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_ENTITY).set('0.fields.1', { name: 'Type', type: 'TEXT' })), (err) => {
        eq(err.message, "Entity 'VAT Rate v1' cannot have both fields 'type' and 'Type', because both become 'type'");
        return true;
      });
    });

    it('should reject a field declared more than once', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_ENTITY).set('0.fields.1', { name: 'type', type: 'TEXT' })), (err) => {
        eq(err.message, "Entity 'VAT Rate v1' declares field 'type' more than once");
        return true;
      });
    });

    it('should reject a field with a reserved name', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_ENTITY).set('0.fields.1', { name: 'fby_action', type: 'TEXT' })), (err) => {
        eq(err.message, "Entity 'VAT Rate v1' field 'fby_action' uses a reserved name");
        return true;
      });
    });

    it('should reject a field whose canonical name begins with fby_', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_ENTITY).set('0.fields.1', { name: 'FBY Action', type: 'TEXT' })), (err) => {
        eq(err.message, "Entity 'VAT Rate v1' field 'FBY Action' uses a reserved name");
        return true;
      });
    });

    it('should reject a reserved field name declared in the map form of fields', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_ENTITY).set('0.fields', { type: 'TEXT', 'Fby Rate': { type: 'NUMERIC' } })), (err) => {
        eq(err.message, "Entity 'VAT Rate v1' field 'Fby Rate' uses a reserved name");
        return true;
      });
    });

    it('should reject a reserved field name before a duplicate field name', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_ENTITY).set('0.fields', [{ name: 'type', type: 'TEXT' }, { name: 'fby_rate', type: 'NUMERIC' }, { name: 'fby_rate', type: 'NUMERIC' }])), (err) => {
        eq(err.message, "Entity 'VAT Rate v1' field 'fby_rate' uses a reserved name");
        return true;
      });
    });

    it('should require a name', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_ENTITY).del('0.name')), (err) => {
        eq(err.message, "001.should-require-a-name.yaml: /0 must have required property 'name'");
        return true;
      });
    });

    it('should require name to be a string', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_ENTITY).set('0.name', 1)), (err) => {
        eq(err.message, "001.should-require-name-to-be-a-string.yaml: /0/name must be of type 'string'");
        return true;
      });
    });

    it('should escape name', async (t) => {
      await filby.applyYaml(t.name, transform(ADD_ENTITY).set('0.name', "pwned', 1);RAISE EXCEPTION $💀$You have been pwned!$💀$;"));
      const { rows: entities } = await filby.withTransaction((tx) => tx.query('SELECT name, version FROM fby_entity'));
      eq(entities.length, 1);
      deq(entities[0], { name: "pwned', 1);RAISE EXCEPTION $💀$You have been pwned!$💀$;", version: 1 });
    });

    it('should default version to 1', async (t) => {
      await filby.applyYaml(t.name, transform(ADD_ENTITY).del('0.version'), ADD_CHANGE_SET_1);

      const { rows: entities } = await filby.withTransaction((tx) => tx.query('SELECT name, version FROM fby_entity'));
      deq(entities, [{ name: 'VAT Rate', version: 1 }]);
      eq((await getDataFrames('2020 VAT Rates')).length, 3);
    });

    it('should require version to be an integer', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_ENTITY).set('0.version', 1.1)), (err) => {
        eq(err.message, "001.should-require-version-to-be-an-integer.yaml: /0/version must be of type 'integer'");
        return true;
      });
    });

    it('should accept fields as a map', async (t) => {
      await filby.applyYaml(t.name, transform(ADD_ENTITY).set('0.fields', { type: 'TEXT', rate: { type: 'NUMERIC', json: 'string' } }), ADD_CHANGE_SET_1);

      deq(await getEntityFields(), [
        { position: 1, name: 'type', type: 'TEXT', identity: true },
        { position: 2, name: 'rate', type: 'NUMERIC', identity: false },
      ]);
      eq((await getDataFrames('2020 VAT Rates')).length, 3);
    });

    it('should accept the long field form', async (t) => {
      await filby.applyYaml(t.name, transform(ADD_ENTITY).set('0.fields', { type: { type: 'TEXT' }, rate: { type: 'NUMERIC', json: 'string', nullable: false } }), ADD_CHANGE_SET_1);

      deq(await getEntityFields(), [
        { position: 1, name: 'type', type: 'TEXT', identity: true },
        { position: 2, name: 'rate', type: 'NUMERIC', identity: false },
      ]);
      eq((await getDataFrames('2020 VAT Rates')).length, 3);
    });

    it('should record nullable fields', async (t) => {
      await filby.applyYaml(t.name, transform(ADD_ENTITY).set('0.fields', { type: 'TEXT', rate: { type: 'NUMERIC', json: 'string', nullable: false }, notes: { type: 'TEXT', nullable: true }, source: 'TEXT' }));

      deq(await getEntityNullability(), [
        { name: 'type', nullable: false },
        { name: 'rate', nullable: false },
        { name: 'notes', nullable: true },
        { name: 'source', nullable: true },
      ]);
    });

    it('should record nullable fields in the list form', async (t) => {
      await filby.applyYaml(t.name, transform(ADD_ENTITY).set('0.fields.1.nullable', false));

      deq(await getEntityNullability(), [
        { name: 'type', nullable: false },
        { name: 'rate', nullable: false },
      ]);
    });

    it('should reject a SET frame that omits a field that is not nullable', async (t) => {
      await rejects(() => filby.applyYaml(
        t.name,
        transform(ADD_ENTITY).set('0.fields.1.nullable', false),
        transform(ADD_CHANGE_SET_1).set('0.frames.1.data.0', { type: 'reduced' }),
      ), (err) => {
        eq(err.code, CHECK_VIOLATION);
        eq(err.message, '001.should-reject-a-set-frame-that-omits-a-field-that-is-not-nullable.yaml: /1/frames/1/data/0 (VAT Rate v1) - rate needs a value.');
        return true;
      });
    });

    it('should reject a SET frame with a null value for a field that is not nullable', async (t) => {
      await rejects(() => filby.applyYaml(
        t.name,
        transform(ADD_ENTITY).set('0.fields.1.nullable', false),
        transform(ADD_CHANGE_SET_1).set('0.frames.2.data.0.rate', null),
      ), (err) => {
        eq(err.code, CHECK_VIOLATION);
        eq(err.message, '001.should-reject-a-set-frame-with-a-null-value-for-a-field-that-is-not-nullable.yaml: /1/frames/2/data/0 (VAT Rate v1) - rate needs a value.');
        return true;
      });
    });

    it('should reject a csv row with an empty cell for a field that is not nullable', async (t) => {
      const source = await writeCsvText(t.name, ['fby_action,type,rate', 'SET,standard,0.2', 'SET,reduced,'].join('\n'));
      const changeSet = transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, source }]);

      await rejects(() => filby.applyYaml(t.name, transform(ADD_ENTITY).set('0.fields.1.nullable', false), changeSet), (err) => {
        eq(err.code, CHECK_VIOLATION);
        eq(err.message, '001.should-reject-a-csv-row-with-an-empty-cell-for-a-field-that-is-not-nullable.yaml: ./001.should-reject-a-csv-row-with-an-empty-cell-for-a-field-that-is-not-nullable.csv:3 (VAT Rate v1) - rate needs a value.');
        return true;
      });
    });

    it('should accept a DELETE frame that omits a field that is not nullable', async (t) => {
      await filby.applyYaml(
        t.name,
        transform(ADD_ENTITY).set('0.fields.1.nullable', false),
        transform(transform(ADD_CHANGE_SET_1).set('0.frames.1.action', 'DELETE')).set('0.frames.1.data.0', { type: 'reduced' }),
      );

      const frames = await getDataFrames('2020 VAT Rates');
      deq(frames.map(({ action, type, rate }) => ({ action, type, rate })), [
        { action: 'SET', type: 'standard', rate: '0.1' },
        { action: 'DELETE', type: 'reduced', rate: null },
        { action: 'SET', type: 'zero', rate: '0' },
      ]);
    });

    it('should accept a SET frame that omits a nullable field', async (t) => {
      await filby.applyYaml(
        t.name,
        transform(ADD_ENTITY).set('0.fields', { type: 'TEXT', rate: { type: 'NUMERIC', json: 'string', nullable: true } }),
        transform(ADD_CHANGE_SET_1).set('0.frames.1.data.0', { type: 'reduced' }),
      );

      const frames = await getDataFrames('2020 VAT Rates');
      deq(frames.map(({ action, type, rate }) => ({ action, type, rate })), [
        { action: 'SET', type: 'standard', rate: '0.1' },
        { action: 'SET', type: 'reduced', rate: null },
        { action: 'SET', type: 'zero', rate: '0' },
      ]);
    });

    it('should require at least one field in the map form', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_ENTITY).set('0.fields', {})), (err) => {
        eq(err.message, '001.should-require-at-least-one-field-in-the-map-form.yaml: /0/fields must NOT have fewer than 1 properties');
        return true;
      });
    });

    it('should require map form fields to be a type or a definition', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_ENTITY).set('0.fields', { type: 1 })), (err) => {
        eq(err.message, "001.should-require-map-form-fields-to-be-a-type-or-a-definition.yaml: /0/fields/type must be of type 'string' or 'object'");
        return true;
      });
    });

    it('should require long form fields to have a type', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_ENTITY).set('0.fields', { type: { nullable: false } })), (err) => {
        eq(err.message, "001.should-require-long-form-fields-to-have-a-type.yaml: /0/fields/type must have required property 'type'");
        return true;
      });
    });

    it('should require nullable to be a boolean', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_ENTITY).set('0.fields', { type: { type: 'TEXT', nullable: 'wombat' } })), (err) => {
        eq(err.message, "001.should-require-nullable-to-be-a-boolean.yaml: /0/fields/type/nullable must be of type 'boolean'");
        return true;
      });

      await rejects(() => filby.applyYaml(t.name, transform(ADD_ENTITY).set('0.fields.0.nullable', 'wombat')), (err) => {
        eq(err.message, "001.should-require-nullable-to-be-a-boolean.yaml: /0/fields/0/nullable must be of type 'boolean'");
        return true;
      });
    });

    it('should forbid additional properties in long form fields', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_ENTITY).set('0.fields', { type: { type: 'TEXT', wombat: 1 } })), (err) => {
        eq(err.message, "001.should-forbid-additional-properties-in-long-form-fields.yaml: /0/fields/type must NOT have additional property 'wombat'");
        return true;
      });
    });

    it('should accept key as an equivalent of identified_by', async (t) => {
      await filby.applyYaml(t.name, transform(transform(ADD_ENTITY).del('0.identified_by')).set('0.key', ['type']), ADD_CHANGE_SET_1);

      deq(await getEntityFields(), [
        { position: 1, name: 'type', type: 'TEXT', identity: true },
        { position: 2, name: 'rate', type: 'NUMERIC', identity: false },
      ]);
      eq((await getDataFrames('2020 VAT Rates')).length, 3);
    });

    it('should require key columns to be entity field names', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(transform(ADD_ENTITY).del('0.identified_by')).set('0.key', ['wombat'])), (err) => {
        eq(err.message, "Identifier 'wombat' does not match one of the 'VAT Rate' entity field names");
        return true;
      });
    });

    it('should require at least one key column', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(transform(ADD_ENTITY).del('0.identified_by')).set('0.key', [])), (err) => {
        eq(err.message, '001.should-require-at-least-one-key-column.yaml: /0/key must NOT have fewer than 1 items');
        return true;
      });
    });

    it('should reject both key and identified_by', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_ENTITY).set('0.key', ['type'])), (err) => {
        eq(err.message, "Entity 'VAT Rate' must specify either 'key' or 'identified_by', not both");
        return true;
      });
    });

    it('should require at least one field', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_ENTITY).del('0.fields')), (err) => {
        eq(err.message, "001.should-require-at-least-one-field.yaml: /0 must have required property 'fields'");
        return true;
      });

      await rejects(() => filby.applyYaml(t.name, transform(ADD_ENTITY).set('0.fields', 1)), (err) => {
        eq(err.message, "001.should-require-at-least-one-field.yaml: /0/fields must be of type 'array'");
        return true;
      });

      await rejects(() => filby.applyYaml(t.name, transform(ADD_ENTITY).set('0.fields', [])), (err) => {
        eq(err.message, '001.should-require-at-least-one-field.yaml: /0/fields must NOT have fewer than 1 items');
        return true;
      });
    });

    it('should require fields to have a name', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_ENTITY).del('0.fields.0.name')), (err) => {
        eq(err.message, "001.should-require-fields-to-have-a-name.yaml: /0/fields/0 must have required property 'name'");
        return true;
      });
    });

    it('should require field name to be a string', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_ENTITY).set('0.fields.0.name', 1)), (err) => {
        eq(err.message, "001.should-require-field-name-to-be-a-string.yaml: /0/fields/0/name must be of type 'string'");
        return true;
      });
    });

    it('should escape field names', async (t) => {
      const injection = "pwned', 1);RAISE EXCEPTION $💀$You have been pwned!$💀$;";

      const transforms = [
        (yaml) => transform(yaml).set('0.fields.0.name', injection),
        (yaml) => transform(yaml).set('0.identified_by', [injection]),
      ];

      const yaml = transforms.reduce((document, tx) => {
        return tx(document);
      }, [ADD_ENTITY].join('\n'));

      await filby.applyYaml(t.name, yaml);

      const { rows: columns } = await filby.withTransaction((tx) => tx.query("SELECT column_name AS name FROM information_schema.columns WHERE table_name = 'vat_rate_v1' ORDER BY ordinal_position"));
      eq(columns.length, 5);
      eq(columns[3].name, "pwned',_1);raise_exception_$💀$you_have_been_pwned!$💀$;");
    });

    it('should require fields to have a type', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_ENTITY).del('0.fields.0.type')), (err) => {
        eq(err.message, "001.should-require-fields-to-have-a-type.yaml: /0/fields/0 must have required property 'type'");
        return true;
      });
    });

    it('should require field type to be a string', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_ENTITY).set('0.fields.0.type', 1)), (err) => {
        eq(err.message, "001.should-require-field-type-to-be-a-string.yaml: /0/fields/0/type must be of type 'string'");
        return true;
      });
    });

    it('should reject invalid field types', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_ENTITY).set('0.fields.0.type', 'INVALID TYPE')), (err) => {
        eq(err.code, SYNTAX_ERROR);
        return true;
      });
    });

    it('should protect field types from sql injections', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_ENTITY).set('0.fields.0.type', 'TEXT);RAISE EXCEPTION $💀$You have been pwned!$💀$;')), (err) => {
        eq(err.message, "Invalid PostgreSQL TYPE 'TEXT);RAISE EXCEPTION $💀$You have been pwned!$💀$;' for field 'type' of entity 'VAT Rate v1'");
        return true;
      });

      await rejects(() => filby.applyYaml(t.name, transform(ADD_ENTITY).set('0.fields.1', { name: 'rate', type: 'TEXT; DROP TABLE x' })), (err) => {
        eq(err.message, "Invalid PostgreSQL TYPE 'TEXT; DROP TABLE x' for field 'rate' of entity 'VAT Rate v1'");
        return true;
      });

      await rejects(() => filby.applyYaml(t.name, transform(ADD_ENTITY).set('0.fields.1', { name: 'rate', type: "TEXT'" })), (err) => {
        eq(err.message, "Invalid PostgreSQL TYPE 'TEXT'' for field 'rate' of entity 'VAT Rate v1'");
        return true;
      });
    });

    it('should accept numeric field types with a precision and scale', async (t) => {
      await filby.applyYaml(t.name, transform(ADD_ENTITY).set('0.fields.1.type', 'NUMERIC(10,2)'), setRate(12.3));

      eq(await getRate(), '12.30');
    });

    it('should accept decimal field types with a precision and scale', async (t) => {
      await filby.applyYaml(t.name, transform(ADD_ENTITY).set('0.fields.1.type', 'DECIMAL(5,2)'), setRate(123.4));

      eq(await getRate(), '123.40');
    });

    it('should accept array field types', async (t) => {
      await filby.applyYaml(t.name, transform(ADD_ENTITY).set('0.fields.1', { name: 'rate', type: 'TEXT[]' }), setRate('{"standard","default"}'));

      deq(await getRate(), ['standard', 'default']);
    });

    it('should accept multi word field types', async (t) => {
      await filby.applyYaml(t.name, transform(ADD_ENTITY).set('0.fields.1', { name: 'rate', type: 'TIMESTAMP WITH TIME ZONE' }), setRate('2020-04-05T00:00:00.000Z'));

      eq((await getRate()).toISOString(), '2020-04-05T00:00:00.000Z');
    });

    it('should accept double precision field types', async (t) => {
      await filby.applyYaml(t.name, transform(ADD_ENTITY).set('0.fields.1', { name: 'rate', type: 'DOUBLE PRECISION' }), setRate(1.5));

      eq(await getRate(), 1.5);
    });

    it('should accept schema qualified field types', async (t) => {
      await filby.withTransaction((tx) => tx.query("CREATE SCHEMA other; CREATE TYPE other.vat_rate_band AS ENUM ('low', 'high')"));

      await filby.applyYaml(t.name, transform(ADD_ENTITY).set('0.fields.1', { name: 'rate', type: 'other.vat_rate_band' }), setRate('low'));

      eq(await getRate(), 'low');
    });

    it('should accept an enum field type written as declared', async (t) => {
      await filby.applyYaml(t.name, ADD_AMENITY_CATEGORY, transform(ADD_ENTITY).set('0.fields.1', { name: 'rate', type: 'Amenity Category' }), setRate('Pool'));

      eq(await getRate(), 'Pool');
      eq(await getAggregatedRate(), 'Pool');
      eq((await getEntityFields())[1].type, 'amenity_category');
    });

    it('should constrain an enum field type written as declared to the enum values', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_AMENITY_CATEGORY, transform(ADD_ENTITY).set('0.fields.1', { name: 'rate', type: 'Amenity Category' }), setRate('Spa')), (err) => {
        eq(err.code, INVALID_TEXT_REPRESENTATION);
        return true;
      });
    });

    it('should accept an enum array field type written as declared', async (t) => {
      await filby.applyYaml(t.name, ADD_AMENITY_CATEGORY, transform(ADD_ENTITY).set('0.fields.1', { name: 'rate', type: 'Amenity Category[]' }), setRate('{"Pool","Entertainment"}'));

      deq(await getRate(), ['Pool', 'Entertainment']);
      deq(await getAggregatedRate(), ['Pool', 'Entertainment']);
      eq((await getEntityFields())[1].type, 'amenity_category[]');
    });

    it('should accept an enum field type declared in an earlier migration', async (t) => {
      await filby.applyYaml(t.name, ADD_AMENITY_CATEGORY);
      await applyLaterYaml(t.name, transform(ADD_ENTITY).set('0.fields.1', { name: 'rate', type: 'Amenity Category' }), setRate('Pool'));

      eq(await getRate(), 'Pool');
      eq((await getEntityFields())[1].type, 'amenity_category');
    });

    it('should leave built in field types as written', async (t) => {
      await filby.applyYaml(t.name, transform(ADD_ENTITY).set('0.fields', { type: 'TEXT', rate: 'double precision', band: { type: 'Numeric(5,2)', json: 'string' } }), setRate(1.5));

      eq(await getRate(), 1.5);
      deq((await getEntityFields()).map(({ type }) => type), ['TEXT', 'double precision', 'Numeric(5,2)']);
    });

    it('should reject a field served as a string or a number that does not say which', async (t) => {
      for (const type of ['BIGINT', 'INT8', 'NUMERIC', 'DECIMAL', 'NUMERIC(5,2)', 'DECIMAL(5)', 'numeric (5, 2)', 'BIGINT[]', 'NUMERIC(5,2)[]', 'Decimal[][]']) {
        await rejects(() => filby.applyYaml(t.name, transform(ADD_ENTITY).set('0.fields.1', { name: 'Rate', type })), (err) => {
          eq(err.message, `Entity 'VAT Rate v1' field 'Rate' has type '${type}', so it must specify 'json' as 'string' or 'number'`);
          return true;
        });
      }
    });

    it('should reject the short form of a field served as a string or a number', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_ENTITY).set('0.fields', { type: 'TEXT', Rate: 'NUMERIC(5,2)' })), (err) => {
        eq(err.message, "Entity 'VAT Rate v1' field 'Rate' has type 'NUMERIC(5,2)', so it must specify 'json' as 'string' or 'number'");
        return true;
      });
    });

    it('should reject json on a field of any other type', async (t) => {
      for (const type of ['TEXT', 'INTEGER', 'DOUBLE PRECISION', 'TEXT[]', 'JSONB', 'vat_tax_rate']) {
        await rejects(() => filby.applyYaml(t.name, ADD_ENUM, transform(ADD_ENTITY).set('0.fields.1', { name: 'Rate', type, json: 'string' })), (err) => {
          eq(err.message, "Entity 'VAT Rate v1' field 'Rate' must not specify 'json', which applies only to BIGINT, INT8, NUMERIC and DECIMAL fields and arrays of them");
          return true;
        });
      }
    });

    it('should require json to be string or number', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_ENTITY).set('0.fields.1.json', 'float')), (err) => {
        eq(err.message, "001.should-require-json-to-be-string-or-number.yaml: /0/fields/1/json must be equal to one of the allowed values 'string' or 'number'");
        return true;
      });

      await rejects(() => filby.applyYaml(t.name, transform(ADD_ENTITY).set('0.fields', { type: 'TEXT', rate: { type: 'NUMERIC', json: 'float' } })), (err) => {
        eq(err.message, "001.should-require-json-to-be-string-or-number.yaml: /0/fields/rate/json must be equal to one of the allowed values 'string' or 'number'");
        return true;
      });
    });

    it('should reject a numeric field served as a number whose precision is above 15', async (t) => {
      for (const type of ['NUMERIC(16,2)', 'DECIMAL(30)', 'NUMERIC(16,2)[]']) {
        await rejects(() => filby.applyYaml(t.name, transform(ADD_ENTITY).set('0.fields.1', { name: 'Rate', type, json: 'number' })), (err) => {
          eq(err.message, `Entity 'VAT Rate v1' field 'Rate' cannot specify 'json' as 'number', because '${type}' has a precision above 15`);
          return true;
        });
      }
    });

    it('should reject a numeric field served as a number that has no precision', async (t) => {
      for (const type of ['NUMERIC', 'DECIMAL', 'NUMERIC[]']) {
        await rejects(() => filby.applyYaml(t.name, transform(ADD_ENTITY).set('0.fields.1', { name: 'Rate', type, json: 'number' })), (err) => {
          eq(err.message, `Entity 'VAT Rate v1' field 'Rate' cannot specify 'json' as 'number', because '${type}' has no precision`);
          return true;
        });
      }
    });

    it('should record how each field is served', async (t) => {
      const fields = { type: 'TEXT', rate: { type: 'NUMERIC(15,2)', json: 'number' }, amount: { type: 'DECIMAL', json: 'string' }, count: { type: 'BIGINT', json: 'number' }, ids: { type: 'INT8[]', json: 'string' } };
      await filby.applyYaml(t.name, transform(ADD_ENTITY).set('0.fields', fields));

      const { fields: declared } = await (await filby.fetchAdmin(new Request('http://localhost/entities/VAT%20Rate/v1'))).json();
      deq(declared.map(({ name, json }) => ({ name, json })), [
        { name: 'type', json: null },
        { name: 'rate', json: 'number' },
        { name: 'amount', json: 'string' },
        { name: 'count', json: 'number' },
        { name: 'ids', json: 'string' },
      ]);
    });

    it('should reject a change set that gives a bigint field served as a number a value a number cannot hold', async (t) => {
      const entity = transform(ADD_ENTITY).set('0.fields.1', { name: 'rate', type: 'BIGINT', json: 'number' });

      for (const rate of ['9007199254740992', '-9007199254740992']) {
        await rejects(() => filby.applyYaml(t.name, entity, setRate(rate)), (err) => {
          eq(err.code, CHECK_VIOLATION);
          eq(err.message, `001.should-reject-a-change-set-that-gives-a-bigint-field-served-as-a-number-a-value-a-number-cannot-hold.yaml: /1/frames/0/data/0 (VAT Rate v1) - rate '${rate}' is not between -9007199254740991 and 9007199254740991.`);
          return true;
        });

        const { rows: entities } = await filby.withTransaction((tx) => tx.query('SELECT name FROM fby_entity'));
        deq(entities, []);
      }
    });

    it('should accept the largest and smallest values a number can hold in a bigint field served as a number', async (t) => {
      const entity = transform(ADD_ENTITY).set('0.fields', { type: 'TEXT', rate: { type: 'BIGINT', json: 'number' } });
      const changeSet = transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate@1', action: 'SET', data: [{ type: 'largest', rate: '9007199254740991' }, { type: 'smallest', rate: '-9007199254740991' }, { type: 'none' }] }]);
      await filby.applyYaml(t.name, entity, changeSet);

      deepStrictEqual(await filby.getAggregates(await getChangeSetId('2020 VAT Rates'), 'VAT Rate', 1), [
        { type: 'largest', rate: 9007199254740991 },
        { type: 'none', rate: null },
        { type: 'smallest', rate: -9007199254740991 },
      ]);
    });

    it('should reject a value a number cannot hold in a bigint array field served as a number', async (t) => {
      const entity = transform(ADD_ENTITY).set('0.fields.1', { name: 'rate', type: 'BIGINT[]', json: 'number' });

      await rejects(() => filby.applyYaml(t.name, entity, setRate('{1,9007199254740992}')), (err) => {
        eq(err.code, CHECK_VIOLATION);
        return true;
      });

      await filby.applyYaml(t.name, entity, setRate('{1,NULL,9007199254740991}'));
      deepStrictEqual(await getAggregatedRate(), [1, null, 9007199254740991]);
    });

    it('should accept any value in a bigint field served as a string', async (t) => {
      await filby.applyYaml(t.name, transform(ADD_ENTITY).set('0.fields.1', { name: 'rate', type: 'BIGINT', json: 'string' }), setRate('9007199254740993'));

      eq(await getAggregatedRate(), '9007199254740993');
    });

    it('should require at least one identifier column', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_ENTITY).del('0.identified_by')), (err) => {
        eq(err.message, "001.should-require-at-least-one-identifier-column.yaml: /0 must have required property 'identified_by'");
        return true;
      });

      await rejects(() => filby.applyYaml(t.name, transform(ADD_ENTITY).set('0.identified_by', 1)), (err) => {
        eq(err.message, "001.should-require-at-least-one-identifier-column.yaml: /0/identified_by must be of type 'array'");
        return true;
      });

      await rejects(() => filby.applyYaml(t.name, transform(ADD_ENTITY).set('0.identified_by', [])), (err) => {
        eq(err.message, '001.should-require-at-least-one-identifier-column.yaml: /0/identified_by must NOT have fewer than 1 items');
        return true;
      });
    });

    it('should require identifiers to be strings', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_ENTITY).set('0.identified_by.0', 1)), (err) => {
        eq(err.message, "001.should-require-identifiers-to-be-strings.yaml: /0/identified_by/0 must be of type 'string'");
        return true;
      });
    });

    it('should require identifiers to be entity field names', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_ENTITY).set('0.identified_by.0', 'wombat')), (err) => {
        eq(err.message, "Identifier 'wombat' does not match one of the 'VAT Rate' entity field names");
        return true;
      });
    });

    it('should forbid additional properties in fields', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_ENTITY).merge('0.fields.0', { wombat: 1 })), (err) => {
        eq(err.message, "001.should-forbid-additional-properties-in-fields.yaml: /0/fields/0 must NOT have additional property 'wombat'");
        return true;
      });
    });

    it('should allow a description', async (t) => {
      await filby.applyYaml(t.name, transform(ADD_ENTITY).merge('0.description', 'wombat'));
    });

    it('should require description to be a string', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_ENTITY).merge('0.description', 1)), (err) => {
        eq(err.message, "001.should-require-description-to-be-a-string.yaml: /0/description must be of type 'string'");
        return true;
      });
    });

    it('should escape description', async (t) => {
      const injection = "pwned');RAISE EXCEPTION $💀$You have been pwned!$💀$;";
      await filby.applyYaml(t.name, transform(ADD_ENTITY).set('0.description', injection));

      const { rows: entities } = await filby.withTransaction((tx) => tx.query('SELECT description FROM fby_entity'));
      eq(entities.length, 1);
      deq(entities[0], { description: "pwned');RAISE EXCEPTION $💀$You have been pwned!$💀$;" });
    });

    it('should honour checks when enabled', async (t) => {
      await rejects(() => filby.applyYaml(
        t.name,
        transform(ADD_ENTITY).merge('0.checks', { max_rate: '(rate <= 1)' }),
        transform(ADD_CHANGE_SET_1).set('0.frames.0.data.0.rate', 1.1),
      ), (err) => {
        eq(err.code, CHECK_VIOLATION);
        return true;
      });
    });

    it('should not apply checks to DELETE frames', async (t) => {
      await filby.applyYaml(
        t.name,
        transform(ADD_ENTITY).merge('0.checks', { rate_required: '(rate IS NOT NULL)' }),
        transform(transform(ADD_CHANGE_SET_1).set('0.frames.1.action', 'DELETE')).set('0.frames.1.data.0', { type: 'reduced' }),
      );

      const frames = await getDataFrames('2020 VAT Rates');
      deq(frames.map(({ action, type }) => ({ action, type })), [
        { action: 'SET', type: 'standard' },
        { action: 'DELETE', type: 'reduced' },
        { action: 'SET', type: 'zero' },
      ]);
    });

    it('should apply checks to SET frames', async (t) => {
      await rejects(() => filby.applyYaml(
        t.name,
        transform(ADD_ENTITY).merge('0.checks', { rate_required: '(rate IS NOT NULL)' }),
        transform(ADD_CHANGE_SET_1).set('0.frames.1.data.0.rate', null),
      ), (err) => {
        eq(err.code, CHECK_VIOLATION);
        eq(err.message, "001.should-apply-checks-to-set-frames.yaml: /1/frames/1/data/0 (VAT Rate v1) - This row fails the check 'rate_required'.");
        return true;
      });
    });

    it('should reject an empty check name', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_ENTITY).merge('0.checks', { '': '(rate >= 0)' })), (err) => {
        eq(err.message, '001.should-reject-an-empty-check-name.yaml: /0/checks must NOT have an empty property name');
        return true;
      });
    });

    it('should reject an empty check expression', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_ENTITY).merge('0.checks', { positive: '' })), (err) => {
        eq(err.message, '001.should-reject-an-empty-check-expression.yaml: /0/checks/positive must NOT be empty');
        return true;
      });
    });

    it('should require check expressions to be strings', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_ENTITY).merge('0.checks', { positive: 1 })), (err) => {
        eq(err.message, "001.should-require-check-expressions-to-be-strings.yaml: /0/checks/positive must be of type 'string'");
        return true;
      });
    });

    it('should forbid additional properties', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_ENTITY).merge('0', { wombat: 1 })), (err) => {
        eq(err.message, "001.should-forbid-additional-properties.yaml: /0 must NOT have additional property 'wombat'");
        return true;
      });
    });

    async function applyLaterYaml(name, ...script) {
      const slug = name.replace(/ /g, '-').toLowerCase();
      await fs.promises.unlink(path.join(import.meta.dirname, 'migrations', `001.${slug}.yaml`));
      await fs.promises.writeFile(path.join(import.meta.dirname, 'migrations', `002.${slug}.yaml`), script.join('\n'), { encoding: 'utf-8' });
      return filby.init();
    }

    async function getAggregatedRate() {
      const changeSetId = await getChangeSetId('2020 VAT Rates');
      const [{ rate }] = await filby.getAggregates(changeSetId, 'VAT Rate', 1);
      return rate;
    }
  });

  describe('Drop Entity', () => {

    it('should drop entity', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY);

      ok(await hasTable('vat_rate_v1'));
      ok(await hasFunction('get_vat_rate_v1_aggregate'));

      await filby.applyYaml(t.name, DROP_ENTITY);

      ok(!await hasTable('vat_rate_v1'));
      ok(!await hasFunction('get_vat_rate_v1_aggregate'));
    });

    it('should remove recorded fields and checks', async (t) => {
      await filby.applyYaml(t.name, transform(ADD_ENTITY).merge('0.checks', { max_rate: '(rate <= 1)' }), DROP_ENTITY);

      const { rows: fields } = await filby.withTransaction((tx) => tx.query('SELECT * FROM fby_entity_field'));
      eq(fields.length, 0);
      const { rows: checks } = await filby.withTransaction((tx) => tx.query('SELECT * FROM fby_entity_check'));
      eq(checks.length, 0);
    });

    it('should ignore other entities', async (t) => {
      const ADD_ANOTHER_ENTITY = `
- operation: ADD_ENTITY
  name: VAT Rate
  version: 2
  fields:
  - name: type
    type: TEXT
  - name: rate
    type: DECIMAL
    json: string
  identified_by:
  - type
`;
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ANOTHER_ENTITY, DROP_ENTITY);

      const { rows: entities } = await filby.withTransaction((tx) => tx.query('SELECT * FROM fby_entity'));
      eq(entities.length, 1);

      ok(await hasTable('vat_rate_v2'));
      ok(await hasFunction('get_vat_rate_v2_aggregate'));
    });

    it('should require an operation', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(DROP_ENTITY).del('0.operation')), (err) => {
        eq(err.message, "001.should-require-an-operation.yaml: /0 must have required property 'operation'");
        return true;
      });
    });

    it('should require a name', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(DROP_ENTITY).del('0.name')), (err) => {
        eq(err.message, "001.should-require-a-name.yaml: /0 must have required property 'name'");
        return true;
      });
    });

    it('should require name to be a string', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(DROP_ENTITY).set('0.name', 1)), (err) => {
        eq(err.message, "001.should-require-name-to-be-a-string.yaml: /0/name must be of type 'string'");
        return true;
      });
    });

    it('should escape name', async (t) => {
      const injection = "pwned', 1);RAISE EXCEPTION $💀$You have been pwned!$💀$;";
      const tableName = table(injection, 1);

      await filby.applyYaml(t.name, transform(ADD_ENTITY).set('0.name', injection));
      ok(await hasTable(tableName));

      await filby.applyYaml(t.name, transform(DROP_ENTITY).set('0.name', injection));
      ok(!await hasTable(tableName));
    });

    it('should require a version', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(DROP_ENTITY).del('0.version')), (err) => {
        eq(err.message, "001.should-require-a-version.yaml: /0 must have required property 'version'");
        return true;
      });
    });

    it('should require version to be a string', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(DROP_ENTITY).set('0.version', 'wombat')), (err) => {
        eq(err.message, "001.should-require-version-to-be-a-string.yaml: /0/version must be of type 'integer'");
        return true;
      });
    });

    it('should allow a description', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, transform(DROP_ENTITY).merge('0.description', 'wombat'));
    });

    it('should require description to be a string', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(DROP_ENTITY).merge('0.description', 1)), (err) => {
        eq(err.message, "001.should-require-description-to-be-a-string.yaml: /0/description must be of type 'string'");
        return true;
      });
    });

    it('should forbid additional properties', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(DROP_ENTITY).merge('0', { wombat: 1 })), (err) => {
        eq(err.message, "001.should-forbid-additional-properties.yaml: /0 must NOT have additional property 'wombat'");
        return true;
      });
    });

    it('should report missing entities', async (t) => {
      await rejects(() => filby.applyYaml(t.name, DROP_ENTITY), (err) => {
        eq(err.message, "Entity 'VAT Rate v1' does not exist");
        return true;
      });
    });

    it('should report the projection that depends on the entity', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION);

      await rejects(() => filby.applyYaml(t.name, DROP_ENTITY), (err) => {
        eq(err.message, "Entity 'VAT Rate v1' cannot be dropped because projection 'VAT Rates v1' depends on it");
        return true;
      });
    });

    it('should report every projection that depends on the entity by name then version', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_PROJECTION).set('0.version', 2), ADD_ROOT_PROJECTION, transform(ADD_PROJECTION).set('0.name', 'Rates'));

      await rejects(() => filby.applyYaml(t.name, DROP_ENTITY), (err) => {
        eq(err.message, "Entity 'VAT Rate v1' cannot be dropped because projections 'Rates v1', 'VAT Rates v1', 'VAT Rates v2' depend on it");
        return true;
      });
    });

    it('should report a projection that uses the entity only in a nest', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_NESTED_PROJECTION);

      await rejects(() => filby.applyYaml(t.name, transform(DROP_ENTITY).set('0.name', 'rate')), (err) => {
        eq(err.message, "Entity 'rate v1' cannot be dropped because projection 'Parks v1' depends on it");
        return true;
      });
    });

    it('should report a projection that uses the entity only in a lookup', async (t) => {
      const ADD_SEASON_PROJECTION = `
- operation: ADD_PROJECTION
  name: Parks
  version: 1
  root: season@1
  lookup:
    park:
      entity: park@1
      on:
        code: park_code
`;
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_SEASON_PROJECTION);

      await rejects(() => filby.applyYaml(t.name, transform(DROP_ENTITY).set('0.name', 'park')), (err) => {
        eq(err.message, "Entity 'park v1' cannot be dropped because projection 'Parks v1' depends on it");
        return true;
      });
    });

    it('should report a custom SQL projection that declares the entity as a dependency', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION);

      await rejects(() => filby.applyYaml(t.name, DROP_ENTITY), (err) => {
        eq(err.message, "Entity 'VAT Rate v1' cannot be dropped because projection 'VAT Rates v1' depends on it");
        return true;
      });
    });

    it('should drop an entity once the projections that depended on it are dropped', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, DROP_PROJECTION, DROP_ENTITY);

      ok(!await hasTable('vat_rate_v1'));
    });

    it('should report the change set that contains data for the entity', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_CHANGE_SET_1);

      await rejects(() => filby.applyYaml(t.name, DROP_ENTITY), (err) => {
        eq(err.message, "Entity 'VAT Rate v1' cannot be dropped because change set '2020 VAT Rates' contains data for it");
        return true;
      });
    });

    it('should report every change set that contains data for the entity in id order', async (t) => {
      const ADD_LATER_CHANGE_SET = transform(transform(ADD_CHANGE_SET_1).set('0.description', 'Autumn VAT Rates')).set('0.effective', '2020-10-01T00:00:00.000Z');
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_CHANGE_SET_1, ADD_LATER_CHANGE_SET);

      await rejects(() => filby.applyYaml(t.name, DROP_ENTITY), (err) => {
        eq(err.message, "Entity 'VAT Rate v1' cannot be dropped because change sets '2020 VAT Rates', 'Autumn VAT Rates' contain data for it");
        return true;
      });
    });

    it('should report a superseded change set by its re-issue', async (t) => {
      const ADD_LATER_CHANGE_SET = transform(transform(ADD_CHANGE_SET_1).set('0.description', 'Autumn VAT Rates')).set('0.effective', '2020-10-01T00:00:00.000Z');
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_LATER_CHANGE_SET, ADD_CHANGE_SET_1);

      await rejects(() => filby.applyYaml(t.name, DROP_ENTITY), (err) => {
        eq(err.message, "Entity 'VAT Rate v1' cannot be dropped because change sets '2020 VAT Rates', 'Autumn VAT Rates' contain data for it");
        return true;
      });
    });

    it('should report dependent projections before change sets', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);

      await rejects(() => filby.applyYaml(t.name, DROP_ENTITY), (err) => {
        eq(err.message, "Entity 'VAT Rate v1' cannot be dropped because projection 'VAT Rates v1' depends on it");
        return true;
      });
    });
  });

  describe('Alter Entity', () => {

    const ALTER_PARK = `
- operation: ALTER_ENTITY
  name: park
  version: 1
  add:
    opened: DATE
`;

    const ALTER_SEASON = `
- operation: ALTER_ENTITY
  name: season
  version: 1
  add:
    capacity: INTEGER
`;

    const ADD_2020_PARKS = `
- operation: ADD_CHANGE_SET
  description: 2020 Parks
  effective: 2020-01-01T00:00:00.000Z
  changes:
    - entity: park@1
      action: SET
      data:
        - code: DC
          name: Devon Cliffs Holiday Park
`;

    const BACKFILL_2019_PARKS = `
- operation: ADD_CHANGE_SET
  description: 2019 Parks Opened
  effective: 2019-01-01T00:00:00.000Z
  changes:
    - entity: park@1
      action: SET
      data:
        - code: DC
          name: Devon Cliffs
          opened: 1954-05-01
        - code: PV
          name: Primrose Valley
          opened: 1960-04-01
        - code: GA
          name: Greenacres
          opened: 1972-03-01
`;

    const BACKFILL_2020_PARKS = `
- operation: ADD_CHANGE_SET
  description: 2020 Parks Opened
  effective: 2020-01-01T00:00:00.000Z
  changes:
    - entity: park@1
      action: SET
      data:
        - code: DC
          name: Devon Cliffs Holiday Park
          opened: 1954-05-01
`;

    it('should refuse an added field of type TIME WITH TIME ZONE', async (t) => {
      const alter = transform(ALTER_PARK).set('0.add', { opened: 'DATE', opens: 'TIME WITH TIME ZONE' });

      await rejects(() => filby.applyYaml(t.name, ADD_PARK_ENTITIES, alter), (err) => {
        eq(err.message, "001.should-refuse-an-added-field-of-type-time-with-time-zone.yaml: Entity 'park v1' field 'opens' cannot be 'TIME WITH TIME ZONE'. Use TIME or TIMESTAMP WITH TIME ZONE");
        return true;
      });
    });

    it('should refuse an added field of type TIME WITH TIME ZONE given in a list', async (t) => {
      const alter = transform(ALTER_PARK).set('0.add', [{ name: 'opens', type: 'TIMETZ[]' }]);

      await rejects(() => filby.applyYaml(t.name, ADD_PARK_ENTITIES, alter), (err) => {
        eq(err.message, "001.should-refuse-an-added-field-of-type-time-with-time-zone-given-in-a-list.yaml: Entity 'park v1' field 'opens' cannot be 'TIMETZ[]'. Use TIME or TIMESTAMP WITH TIME ZONE");
        return true;
      });
    });

    it('should add a field to an entity without data', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ALTER_PARK, BACKFILL_2019_PARKS);

      const aggregates = await filby.getAggregates(await getChangeSetId('2019 Parks Opened'), 'park', 1);
      deq(aggregates.find(({ code }) => code === 'DC'), { code: 'DC', name: 'Devon Cliffs', opened: '1954-05-01' });
    });

    it('should record an added field after the existing ones with the first change set id allocated after it', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_PARK_CHANGE_SET, ALTER_PARK, ADD_SEASON_CHANGE_SET);
      const since = await getChangeSetId('2020 Seasons');

      const { fields } = await (await filby.fetchAdmin(new Request('http://localhost/entities/park/v1'))).json();
      deq(fields, [
        { name: 'code', declaredName: 'code', type: 'TEXT', json: null, key: true, nullable: false, since: null },
        { name: 'name', declaredName: 'name', type: 'TEXT', json: null, key: false, nullable: true, since: null },
        { name: 'opened', declaredName: 'opened', type: 'DATE', json: null, key: false, nullable: true, since },
      ]);
    });

    it('should add several fields in the order given', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ALTER_PARK).set('0.add', { Opened: 'DATE', Closed: { type: 'DATE', nullable: false } }));

      const { fields } = await (await filby.fetchAdmin(new Request('http://localhost/entities/park/v1'))).json();
      deq(fields.map(({ name, nullable }) => ({ name, nullable })), [
        { name: 'code', nullable: false },
        { name: 'name', nullable: true },
        { name: 'opened', nullable: true },
        { name: 'closed', nullable: false },
      ]);
    });

    it('should accept fields as a list', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ALTER_PARK).set('0.add', [{ name: 'opened', type: 'DATE' }]), BACKFILL_2019_PARKS);

      const aggregates = await filby.getAggregates(await getChangeSetId('2019 Parks Opened'), 'park', 1);
      eq(aggregates.find(({ code }) => code === 'PV').opened, '1960-04-01');
    });

    it('should leave an added field out of root documents before since and carry it from since', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_NESTED_PROJECTION, ADD_PARK_CHANGE_SET, ALTER_PARK, ADD_SEASON_CHANGE_SET);

      const before = await getDocuments('2019 Parks');
      deq(before.map(Object.keys), [['code', 'name', 'seasons'], ['code', 'name', 'seasons'], ['code', 'name', 'seasons']]);

      const after = await getDocuments('2020 Seasons');
      deq(after.map(Object.keys), [['code', 'name', 'opened', 'seasons'], ['code', 'name', 'opened', 'seasons'], ['code', 'name', 'opened', 'seasons']]);
      deq(after.map(({ opened }) => opened), [null, null, null]);
    });

    it('should leave an added field out of nested documents before since and carry it from since', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_NESTED_PROJECTION, ADD_PARK_CHANGE_SET, ALTER_SEASON, ADD_SEASON_CHANGE_SET);

      const [before] = await getDocuments('2019 Parks', { parameters: { code: 'DC' } });
      deq(before.seasons.map(Object.keys), [['type', 'start', 'end', 'rates'], ['type', 'start', 'end', 'rates'], ['type', 'start', 'end', 'rates']]);

      const [after] = await getDocuments('2020 Seasons', { parameters: { code: 'DC' } });
      deq(after.seasons.map(Object.keys), [['type', 'start', 'end', 'capacity', 'rates'], ['type', 'start', 'end', 'capacity', 'rates'], ['type', 'start', 'end', 'capacity', 'rates']]);
    });

    it('should leave an added field out of documents before since when the entity is altered during the request', async (t) => {
      await filby.applyYaml('setup', ADD_PARK_ENTITIES, ADD_NESTED_PROJECTION, ADD_PARK_CHANGE_SET);
      await fs.promises.unlink(path.join(path.resolve(filby.config.migrations[0]), '001.setup.yaml'));
      const projection = await filby.getProjection('Parks', 1);
      const changeSetId = await getChangeSetId('2019 Parks');

      const withTransaction = filby.withTransaction;
      let altered = false;
      const query = (tx) => async (config, values) => {
        if (!altered && (config.text ?? config).includes('get_season_v1_aggregate')) {
          altered = true;
          await filby.applyYaml(t.name, ALTER_SEASON, ADD_SEASON_CHANGE_SET);
        }
        return tx.query(config, values);
      };
      filby.withTransaction = (callback) => withTransaction.call(filby, (tx) => callback({ query: query(tx), getTypeParser: (oid, format) => tx.getTypeParser(oid, format) }));
      const { documents: [before] } = await filby.getDocuments(projection, changeSetId, { parameters: { code: 'DC' } }).finally(() => { filby.withTransaction = withTransaction; });

      ok(altered);
      deq(before.seasons.map(Object.keys), [['type', 'start', 'end', 'rates'], ['type', 'start', 'end', 'rates'], ['type', 'start', 'end', 'rates']]);

      const { documents: [after] } = await filby.getDocuments(projection, await getChangeSetId('2020 Seasons'), { parameters: { code: 'DC' } });
      deq(after.seasons.map(Object.keys), [['type', 'start', 'end', 'capacity', 'rates'], ['type', 'start', 'end', 'capacity', 'rates'], ['type', 'start', 'end', 'capacity', 'rates']]);
    });

    it('should leave a level that declares fields unchanged', async (t) => {
      const projection = transform(transform(ADD_NESTED_PROJECTION).set('0.fields', ['code', 'name'])).set('0.nest.seasons.fields', ['type', 'start']);
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, projection, ADD_PARK_CHANGE_SET, ALTER_PARK, ALTER_SEASON, ADD_SEASON_CHANGE_SET);

      const [after] = await getDocuments('2020 Seasons', { parameters: { code: 'DC' } });
      deq(Object.keys(after), ['code', 'name', 'seasons']);
      deq(after.seasons.map(Object.keys), [['type', 'start', 'rates'], ['type', 'start', 'rates'], ['type', 'start', 'rates']]);
    });

    it('should leave custom SQL projections working', async (t) => {
      const customProjection = transform(ADD_PROJECTION).set('0', { operation: 'ADD_PROJECTION', name: 'Parks', version: 1, dependencies: [{ entity: 'park', version: 1 }], query: 'SELECT code, name FROM get_park_v1_aggregate(fby_change_set_id) ORDER BY code' });
      await filby.applyYaml('custom', ADD_PARK_ENTITIES, customProjection, ADD_PARK_CHANGE_SET);
      await fs.promises.unlink(path.join(path.resolve(filby.config.migrations[0]), '001.custom.yaml'));
      await filby.applyYaml(t.name, ALTER_PARK);

      const { fields } = await (await filby.fetchAdmin(new Request('http://localhost/entities/park/v1'))).json();
      ok(fields.some(({ name }) => name === 'opened'));

      const documents = await getDocuments('2019 Parks');
      deq(documents, [
        { code: 'DC', name: 'Devon Cliffs' },
        { code: 'GA', name: 'Greenacres' },
        { code: 'PV', name: 'Primrose Valley' },
      ]);
    });

    it('should leave a custom SQL projection that selects every column with the columns it was added with', async (t) => {
      const customProjection = transform(ADD_PROJECTION).set('0', { operation: 'ADD_PROJECTION', name: 'Parks', version: 1, dependencies: [{ entity: 'park', version: 1 }], query: 'SELECT * FROM get_park_v1_aggregate(fby_change_set_id) ORDER BY name DESC' });
      await filby.applyYaml('custom', ADD_PARK_ENTITIES, customProjection, ADD_PARK_CHANGE_SET);
      await fs.promises.unlink(path.join(path.resolve(filby.config.migrations[0]), '001.custom.yaml'));
      await filby.applyYaml(t.name, ALTER_PARK);

      const documents = await getDocuments('2019 Parks');
      deq(documents, [
        { code: 'PV', name: 'Primrose Valley' },
        { code: 'GA', name: 'Greenacres' },
        { code: 'DC', name: 'Devon Cliffs' },
      ]);
    });

    it('should leave an added field out of aggregates before since and include it from since', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_PARK_CHANGE_SET, ALTER_PARK, ADD_SEASON_CHANGE_SET);

      const before = await filby.getAggregates(await getChangeSetId('2019 Parks'), 'park', 1);
      deq(before.map(Object.keys), [['code', 'name'], ['code', 'name'], ['code', 'name']]);

      const after = await filby.getAggregates(await getChangeSetId('2020 Seasons'), 'park', 1);
      deq(after.map(Object.keys), [['code', 'name', 'opened'], ['code', 'name', 'opened'], ['code', 'name', 'opened']]);
    });

    it('should leave an added field out of exported documents before since', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_NESTED_PROJECTION, ADD_PARK_CHANGE_SET, ALTER_PARK, ADD_SEASON_CHANGE_SET);

      const { documents } = await filby.export(await filby.getProjection('Parks', 1));
      deq(Object.keys(documents[await getChangeSetId('2019 Parks')][0]), ['code', 'name', 'seasons']);
      deq(Object.keys(documents[await getChangeSetId('2020 Seasons')][0]), ['code', 'name', 'opened', 'seasons']);
    });

    it('should backfill an added field in the same migration', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_NESTED_PROJECTION, ADD_PARK_CHANGE_SET, ALTER_PARK, BACKFILL_2019_PARKS);

      const before = await getDocuments('2019 Parks');
      ok(before.every((document) => !Object.hasOwn(document, 'opened')));

      const after = await getDocuments('2019 Parks Opened');
      deq(after.map(({ code, opened }) => ({ code, opened })), [
        { code: 'DC', opened: '1954-05-01' },
        { code: 'GA', opened: '1972-03-01' },
        { code: 'PV', opened: '1960-04-01' },
      ]);
    });

    it('should give a record a backfilled value only until its next frame', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_NESTED_PROJECTION, ADD_PARK_CHANGE_SET, ADD_2020_PARKS, ALTER_PARK, BACKFILL_2019_PARKS);

      const documents = await getLatestDocuments();
      deq(documents.map(({ code, name, opened }) => ({ code, name, opened })), [
        { code: 'DC', name: 'Devon Cliffs Holiday Park', opened: null },
        { code: 'GA', name: 'Greenacres', opened: '1972-03-01' },
        { code: 'PV', name: 'Primrose Valley', opened: '1960-04-01' },
      ]);
    });

    it('should give a record a backfilled value throughout its history when every change set with a frame for it is backfilled', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_NESTED_PROJECTION, ADD_PARK_CHANGE_SET, ADD_2020_PARKS, ALTER_PARK, BACKFILL_2019_PARKS, BACKFILL_2020_PARKS);

      const backfilled = await getDocuments('2019 Parks Opened', { parameters: { code: 'DC' } });
      deq(backfilled.map(({ name, opened }) => ({ name, opened })), [{ name: 'Devon Cliffs', opened: '1954-05-01' }]);

      const latest = await getLatestDocuments({ parameters: { code: 'DC' } });
      deq(latest.map(({ name, opened }) => ({ name, opened })), [{ name: 'Devon Cliffs Holiday Park', opened: '1954-05-01' }]);
    });

    it('should carry added fields when change sets are re-issued', async (t) => {
      const later = transform(transform(BACKFILL_2020_PARKS).set('0.description', '2021 Parks')).set('0.effective', '2021-01-01T00:00:00.000Z');
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_NESTED_PROJECTION, ADD_PARK_CHANGE_SET, ALTER_PARK, later, ADD_2020_PARKS);

      const latest = await getLatestDocuments({ parameters: { code: 'DC' } });
      deq(latest.map(({ name, opened }) => ({ name, opened })), [{ name: 'Devon Cliffs Holiday Park', opened: '1954-05-01' }]);
    });

    it('should carry each added field from its own since when an entity is altered in separate migrations', async (t) => {
      await filby.applyYaml('setup', ADD_PARK_ENTITIES, ADD_NESTED_PROJECTION, ADD_PARK_CHANGE_SET, ALTER_PARK, ALTER_SEASON, BACKFILL_2020_PARKS);
      await fs.promises.unlink(path.join(path.resolve(filby.config.migrations[0]), '001.setup.yaml'));
      await filby.applyYaml(t.name, transform(ALTER_PARK).set('0.add', { capacity: 'INTEGER' }), transform(ALTER_SEASON).set('0.add', { notes: 'TEXT' }), ADD_SEASON_CHANGE_SET);

      const [before] = await getDocuments('2019 Parks', { parameters: { code: 'DC' } });
      deq(Object.keys(before), ['code', 'name', 'seasons']);
      deq(before.seasons.map(Object.keys), [['type', 'start', 'end', 'rates'], ['type', 'start', 'end', 'rates'], ['type', 'start', 'end', 'rates']]);

      const [between] = await getDocuments('2020 Parks Opened', { parameters: { code: 'DC' } });
      deq(Object.keys(between), ['code', 'name', 'opened', 'seasons']);
      eq(between.opened, '1954-05-01');
      deq(between.seasons.map(Object.keys), [['type', 'start', 'end', 'capacity', 'rates'], ['type', 'start', 'end', 'capacity', 'rates'], ['type', 'start', 'end', 'capacity', 'rates']]);

      const [after] = await getDocuments('2020 Seasons', { parameters: { code: 'DC' } });
      deq(Object.keys(after), ['code', 'name', 'opened', 'capacity', 'seasons']);
      deq({ opened: after.opened, capacity: after.capacity }, { opened: '1954-05-01', capacity: null });
      deq(after.seasons.map(Object.keys), [['type', 'start', 'end', 'capacity', 'notes', 'rates'], ['type', 'start', 'end', 'capacity', 'notes', 'rates'], ['type', 'start', 'end', 'capacity', 'notes', 'rates']]);
    });

    it('should include each added field in aggregates from its own since when an entity is altered in separate migrations', async (t) => {
      await filby.applyYaml('setup', ADD_PARK_ENTITIES, ADD_PARK_CHANGE_SET, ALTER_PARK, BACKFILL_2020_PARKS);
      await fs.promises.unlink(path.join(path.resolve(filby.config.migrations[0]), '001.setup.yaml'));
      await filby.applyYaml(t.name, transform(ALTER_PARK).set('0.add', { capacity: 'INTEGER' }), ADD_SEASON_CHANGE_SET);

      const before = await filby.getAggregates(await getChangeSetId('2019 Parks'), 'park', 1);
      deq(before.find(({ code }) => code === 'DC'), { code: 'DC', name: 'Devon Cliffs' });

      const between = await filby.getAggregates(await getChangeSetId('2020 Parks Opened'), 'park', 1);
      deq(between.find(({ code }) => code === 'DC'), { code: 'DC', name: 'Devon Cliffs Holiday Park', opened: '1954-05-01' });

      const after = await filby.getAggregates(await getChangeSetId('2020 Seasons'), 'park', 1);
      deq(after.find(({ code }) => code === 'DC'), { code: 'DC', name: 'Devon Cliffs Holiday Park', opened: '1954-05-01', capacity: null });
    });

    it('should give fields added with no change set between their alterations the same since', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_NESTED_PROJECTION, ADD_PARK_CHANGE_SET, ALTER_PARK, transform(ALTER_PARK).set('0.add', { capacity: 'INTEGER' }), ADD_SEASON_CHANGE_SET);
      const since = await getChangeSetId('2020 Seasons');

      const { fields } = await (await filby.fetchAdmin(new Request('http://localhost/entities/park/v1'))).json();
      deq(fields.slice(2).map((field) => ({ name: field.name, since: field.since })), [
        { name: 'opened', since },
        { name: 'capacity', since },
      ]);

      const before = await getDocuments('2019 Parks');
      deq(before.map(Object.keys), [['code', 'name', 'seasons'], ['code', 'name', 'seasons'], ['code', 'name', 'seasons']]);

      const after = await getDocuments('2020 Seasons');
      deq(after.map(Object.keys), [['code', 'name', 'opened', 'capacity', 'seasons'], ['code', 'name', 'opened', 'capacity', 'seasons'], ['code', 'name', 'opened', 'capacity', 'seasons']]);
    });

    it('should accept a field that is not nullable while the entity has no data', async (t) => {
      await rejects(filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ALTER_PARK).set('0.add.opened', { type: 'DATE', nullable: false }), ADD_PARK_CHANGE_SET), (err) => {
        eq(err.code, CHECK_VIOLATION);
        return true;
      });

      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ALTER_PARK).set('0.add.opened', { type: 'DATE', nullable: false }), transform(BACKFILL_2019_PARKS).set('0.description', '2019 Parks'));
      const aggregates = await filby.getAggregates(await getChangeSetId('2019 Parks'), 'park', 1);
      eq(aggregates.length, 3);
    });

    it('should reject a field that is not nullable when the entity has data', async (t) => {
      await rejects(filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_PARK_CHANGE_SET, transform(ALTER_PARK).set('0.add.opened', { type: 'DATE', nullable: false })), (err) => {
        eq(err.message, "Entity 'park v1' field 'opened' must be nullable because the entity already has data");
        return true;
      });
    });

    it('should reject a missing entity', async (t) => {
      await rejects(filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ALTER_PARK).set('0.version', 2)), (err) => {
        eq(err.message, "Entity 'park v2' does not exist; existing entities are 'park v1', 'rate v1', 'season v1'");
        return true;
      });
    });

    it('should reject a field the entity already has', async (t) => {
      await rejects(filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ALTER_PARK).set('0.add', { name: 'TEXT' })), (err) => {
        eq(err.message, "Entity 'park v1' already has field 'name'");
        return true;
      });
    });

    it('should reject a field that becomes the same as an existing field', async (t) => {
      await rejects(filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ALTER_PARK).set('0.add', { Name: 'TEXT' })), (err) => {
        eq(err.message, "Entity 'park v1' cannot have both fields 'name' and 'Name', because both become 'name'");
        return true;
      });
    });

    it('should reject added fields that become the same as each other', async (t) => {
      await rejects(filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ALTER_PARK).set('0.add', { opened: 'DATE', Opened: 'DATE' })), (err) => {
        eq(err.message, "Entity 'park v1' cannot have both fields 'opened' and 'Opened', because both become 'opened'");
        return true;
      });
    });

    it('should reject a field with a reserved name', async (t) => {
      await rejects(filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ALTER_PARK).set('0.add', { 'FBY Opened': 'DATE' })), (err) => {
        eq(err.message, "Entity 'park v1' field 'FBY Opened' uses a reserved name");
        return true;
      });
    });

    it('should reject a field with an invalid type', async (t) => {
      await rejects(filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ALTER_PARK).set('0.add', { opened: 'DATE; DROP TABLE park_v1' })), (err) => {
        eq(err.message, "Invalid PostgreSQL TYPE 'DATE; DROP TABLE park_v1' for field 'opened' of entity 'park v1'");
        return true;
      });
    });

    it('should reject a field with the same name as a nest of a level that carries every field', async (t) => {
      await rejects(filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_NESTED_PROJECTION, transform(ALTER_PARK).set('0.add', { Seasons: 'TEXT' })), (err) => {
        eq(err.message, "Entity 'park v1' field 'Seasons' has the same name as nest 'seasons' of projection 'Parks v1'");
        return true;
      });

      await rejects(filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_NESTED_PROJECTION, transform(ALTER_SEASON).set('0.add', { rates: 'TEXT' })), (err) => {
        eq(err.message, "Entity 'season v1' field 'rates' has the same name as nest 'seasons.rates' of projection 'Parks v1'");
        return true;
      });
    });

    it('should accept a field with the same name as a nest of a level that declares fields', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).set('0.fields', ['code', 'name']), ADD_PARK_CHANGE_SET, transform(ALTER_PARK).set('0.add', { seasons: 'TEXT' }));

      const [document] = await getDocuments('2019 Parks', { parameters: { code: 'DC' } });
      eq(document.seasons.length, 3);
    });

    it('should reject changes other than added fields', async (t) => {
      await rejects(filby.applyYaml(t.name, transform(ALTER_PARK).set('0.key', ['name'])), (err) => {
        eq(err.message, "001.should-reject-changes-other-than-added-fields.yaml: /0 must NOT have additional property 'key'");
        return true;
      });
    });

    it('should require a version', async (t) => {
      await rejects(filby.applyYaml(t.name, transform(ALTER_PARK).del('0.version')), (err) => {
        eq(err.message, "001.should-require-a-version.yaml: /0 must have required property 'version'");
        return true;
      });
    });

    it('should require at least one field', async (t) => {
      await rejects(filby.applyYaml(t.name, transform(ALTER_PARK).set('0.add', {})), (err) => {
        eq(err.message, '001.should-require-at-least-one-field.yaml: /0/add must NOT have fewer than 1 properties');
        return true;
      });
    });

    it('should reject an added field served as a string or a number that does not say which', async (t) => {
      await rejects(filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ALTER_PARK).set('0.add', { Visitors: 'BIGINT' })), (err) => {
        eq(err.message, "Entity 'park v1' field 'Visitors' has type 'BIGINT', so it must specify 'json' as 'string' or 'number'");
        return true;
      });

      await rejects(filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ALTER_PARK).set('0.add', [{ name: 'Rating', type: 'NUMERIC(3,1)[]' }])), (err) => {
        eq(err.message, "Entity 'park v1' field 'Rating' has type 'NUMERIC(3,1)[]', so it must specify 'json' as 'string' or 'number'");
        return true;
      });
    });

    it('should reject json on an added field of any other type', async (t) => {
      await rejects(filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ALTER_PARK).set('0.add', { Opened: { type: 'DATE', json: 'number' } })), (err) => {
        eq(err.message, "Entity 'park v1' field 'Opened' must not specify 'json', which applies only to BIGINT, INT8, NUMERIC and DECIMAL fields and arrays of them");
        return true;
      });
    });

    it('should reject an added numeric field served as a number without a precision of 15 or less', async (t) => {
      await rejects(filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ALTER_PARK).set('0.add', { Rating: { type: 'NUMERIC(16,1)', json: 'number' } })), (err) => {
        eq(err.message, "Entity 'park v1' field 'Rating' cannot specify 'json' as 'number', because 'NUMERIC(16,1)' has a precision above 15");
        return true;
      });

      await rejects(filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ALTER_PARK).set('0.add', { Rating: { type: 'NUMERIC', json: 'number' } })), (err) => {
        eq(err.message, "Entity 'park v1' field 'Rating' cannot specify 'json' as 'number', because 'NUMERIC' has no precision");
        return true;
      });
    });

    it('should record how an added field is served', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ALTER_PARK).set('0.add', { opened: 'DATE', rating: { type: 'NUMERIC(3,1)', json: 'number' }, visitors: { type: 'BIGINT', json: 'string' } }));

      const { fields } = await (await filby.fetchAdmin(new Request('http://localhost/entities/park/v1'))).json();
      deq(fields.slice(2).map(({ name, json }) => ({ name, json })), [
        { name: 'opened', json: null },
        { name: 'rating', json: 'number' },
        { name: 'visitors', json: 'string' },
      ]);
    });

    it('should serve an added field as a number from since in a projection that carries every field', async (t) => {
      const alter = transform(ALTER_PARK).set('0.add', { rating: { type: 'NUMERIC(3,1)', json: 'number' }, visitors: { type: 'BIGINT', json: 'string' } });
      const rated = transform(ADD_2020_PARKS).merge('0.changes.0.data.0', { rating: '4.50', visitors: '9007199254740993' });
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_NESTED_PROJECTION, ADD_PARK_CHANGE_SET, alter, rated);

      const before = await getDocuments('2019 Parks');
      deq(before.map(Object.keys), [['code', 'name', 'seasons'], ['code', 'name', 'seasons'], ['code', 'name', 'seasons']]);

      const after = await getDocuments('2020 Parks');
      deepStrictEqual(after.map(({ code, rating, visitors }) => ({ code, rating, visitors })), [
        { code: 'DC', rating: 4.5, visitors: '9007199254740993' },
        { code: 'GA', rating: null, visitors: null },
        { code: 'PV', rating: null, visitors: null },
      ]);
    });

    it('should reject a value a number cannot hold in an added bigint field served as a number', async (t) => {
      const alter = transform(ALTER_PARK).set('0.add', { visitors: { type: 'BIGINT', json: 'number' } });

      await rejects(filby.applyYaml(t.name, ADD_PARK_ENTITIES, alter, transform(ADD_2020_PARKS).set('0.changes.0.data.0.visitors', '9007199254740992')), (err) => {
        eq(err.code, CHECK_VIOLATION);
        eq(err.message, "001.should-reject-a-value-a-number-cannot-hold-in-an-added-bigint-field-served-as-a-number.yaml: /4/changes/0/data/0 (park v1) - visitors '9007199254740992' is not between -9007199254740991 and 9007199254740991.");
        return true;
      });

      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, alter, transform(ADD_2020_PARKS).set('0.changes.0.data.0.visitors', '9007199254740991'));
      const aggregates = await filby.getAggregates(await getChangeSetId('2020 Parks'), 'park', 1);
      deepStrictEqual(aggregates, [{ code: 'DC', name: 'Devon Cliffs Holiday Park', visitors: 9007199254740991 }]);
    });

    it('should describe an added field in the OpenAPI document', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_NESTED_PROJECTION, transform(ALTER_PARK).set('0.add', { opened: 'DATE', closed: { type: 'DATE', nullable: false } }));
      const { fields } = await (await filby.fetchAdmin(new Request('http://localhost/entities/park/v1'))).json();
      const { since } = fields.find(({ name }) => name === 'opened');
      ok(Number.isInteger(since));

      const document = await (await filby.fetchProjections(new Request('http://localhost/openapi.json'))).json();
      const schema = document.paths['/projections/Parks/v1'].get.responses[200].content['application/json'].schema.items;
      deq(schema.properties.code, { type: 'string' });
      deq(schema.properties.opened, { type: ['string', 'null'], format: 'date', 'x-filby-since': since });
      deq(schema.properties.closed, { type: 'string', format: 'date', 'x-filby-since': since });
      deq(schema.required, ['code', 'seasons']);
      ok((await new Validator().validate(document)).valid);
    });

    async function getDocuments(description, options) {
      const projection = await filby.getProjection('Parks', 1);
      const { documents } = await filby.getDocuments(projection, await getChangeSetId(description), { pageSize: 3, ...options });
      return documents;
    }

    async function getLatestDocuments(options) {
      const projection = await filby.getProjection('Parks', 1);
      const changeLog = await filby.getChangeLog(projection);
      const { documents } = await filby.getDocuments(projection, changeLog.at(-1).id, { pageSize: 3, ...options });
      return documents;
    }
  });

  describe('Add Projection', () => {

    const ADD_ARRAY_PROJECTION = `
- operation: ADD_PROJECTION
  name: VAT Rates
  version: 1
  root: VAT Rate@1
  parameters:
    rate:
      field: rate
      match: contains
    rates:
      field: rate
      match: in
    types:
      field: type
      match: in
`;

    const ARRAY_RATES = { books: '{"zero"}', empty: '{}', food: '{"reduced","zero"}', fuel: '{"standard"}', unknown: null };

    it('should add projection', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION);
      const { rows: projections } = await filby.withTransaction((tx) => tx.query('SELECT name, version FROM fby_projection'));

      eq(projections.length, 1);
      deq(projections[0], { name: 'VAT Rates', version: 1 });
    });

    it('should schedule notifications', async (t) => {
      const checkpoint = await getDatabaseTime();
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_HOOK_ADD_PROJECTION, ADD_PROJECTION);

      const notifications = await getNotifications();

      eq(notifications.length, 1);
      assertNotification(notifications[0], {
        hook_name: 'sns/add-projection',
        event: 'ADD_PROJECTION',
        projection_name: 'VAT Rates',
        projection_version: 1,
        scheduled_for: checkpoint,
        attempts: 0,
        status: 'PENDING',
        last_attempted: null,
        last_error: null,
      });
    });

    it('should reject duplicate projection', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION, ADD_PROJECTION), (err) => {
        eq(err.message, "Projection 'VAT Rates v1' already exists");
        return true;
      });
    });

    it('should name both spellings and the canonical name when projections become the same name', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION, transform(ADD_PROJECTION).set('0.name', 'vat rates')), (err) => {
        eq(err.message, "Projection 'vat rates v1' cannot be added because projection 'VAT Rates v1' already exists, and both become 'vat_rates_v1'");
        return true;
      });
    });

    it('should name both spellings and the canonical name when custom SQL projections with long names become the same name', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, `
- operation: ADD_PROJECTION
  name: Holiday Park Accommodation Grade Attribute Value Override Reason
  dependencies:
    - entity: VAT Rate
      version: 1
  query: SELECT type, rate FROM get_vat_rate_v1_aggregate(fby_change_set_id) ORDER BY type`);
      await rejects(() => filby.applyYaml(t.name, `
- operation: ADD_PROJECTION
  name: holiday park accommodation grade attribute value override reason
  dependencies:
    - entity: VAT Rate
      version: 1
  query: SELECT type, rate FROM get_vat_rate_v1_aggregate(fby_change_set_id) ORDER BY type`), (err) => {
        eq(err.message, "Projection 'holiday park accommodation grade attribute value override reason v1' cannot be added because projection 'Holiday Park Accommodation Grade Attribute Value Override Reason v1' already exists, and both become 'holiday_park_accommodation_grade_attribute_value_override_reason_v1'");
        return true;
      });
    });

    it('should reject versions of a custom SQL projection whose function names PostgreSQL would truncate to the same name', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, `
- operation: ADD_PROJECTION
  name: Holiday Park Accommodation Grade Attribute Value Override Reason
  dependencies:
    - entity: VAT Rate
      version: 1
  query: SELECT type, rate FROM get_vat_rate_v1_aggregate(fby_change_set_id) ORDER BY type
- operation: ADD_PROJECTION
  name: Holiday Park Accommodation Grade Attribute Value Override Reason
  version: 2
  dependencies:
    - entity: VAT Rate
      version: 1
  query: SELECT type, rate FROM get_vat_rate_v1_aggregate(fby_change_set_id) ORDER BY type`), (err) => {
        eq(err.message, "Projection 'Holiday Park Accommodation Grade Attribute Value Override Reason v2' cannot be added because PostgreSQL truncates its object names to 63 characters, which makes them the same as those of projection 'Holiday Park Accommodation Grade Attribute Value Override Reason v1'. Use a name that is unique when truncated to 63 characters.");
        return true;
      });
    });

    it('should name both projections when PostgreSQL truncates their function names to the same name', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, `
- operation: ADD_PROJECTION
  name: Holiday Park Accommodation Grade Attribute Value Overrides
  root: VAT Rate@1`);
      await rejects(() => filby.applyYaml(t.name, `
- operation: ADD_PROJECTION
  name: Holiday Park Accommodation Grade Attribute Value Overrides
  version: 2
  root: VAT Rate@1`), (err) => {
        eq(err.message, "Projection 'Holiday Park Accommodation Grade Attribute Value Overrides v2' cannot be added because PostgreSQL truncates its object names to 63 characters, which makes them the same as those of projection 'Holiday Park Accommodation Grade Attribute Value Overrides v1'. Use a name that is unique when truncated to 63 characters.");
        return true;
      });
    });

    it('should name the entity when PostgreSQL truncates a projection function name to the same name as its aggregate', async (t) => {
      await filby.applyYaml(t.name, `
- operation: ADD_ENTITY
  name: Holiday Park Accommodation Grade Attribute Value Override
  fields:
    Code: TEXT
  key:
    - Code`);
      await rejects(() => filby.applyYaml(t.name, `
- operation: ADD_PROJECTION
  name: Holiday Park Accommodation Grade Attribute Value Override
  root: Holiday Park Accommodation Grade Attribute Value Override@1`), (err) => {
        eq(err.message, "Projection 'Holiday Park Accommodation Grade Attribute Value Override v1' cannot be added because PostgreSQL truncates its object names to 63 characters, which makes them the same as those of entity 'Holiday Park Accommodation Grade Attribute Value Override v1'. Use a name that is unique when truncated to 63 characters.");
        return true;
      });
    });

    it('should require a name', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_PROJECTION).del('0.name')), (err) => {
        eq(err.message, "001.should-require-a-name.yaml: /0 must have required property 'name'");
        return true;
      });
    });

    it('should require name to be a string', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_PROJECTION).set('0.name', 1)), (err) => {
        eq(err.message, "001.should-require-name-to-be-a-string.yaml: /0/name must be of type 'string'");
        return true;
      });
    });

    it('should escape name', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_PROJECTION).set('0.name', "pwned', 1);RAISE EXCEPTION $💀$You have been pwned!$💀$;"));

      const { rows: projections } = await filby.withTransaction((tx) => tx.query('SELECT name, version FROM fby_projection'));
      eq(projections.length, 1);
      deq(projections[0], { name: "pwned', 1);RAISE EXCEPTION $💀$You have been pwned!$💀$;", version: 1 });
    });

    it('should default version to 1', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_PROJECTION).del('0.version'));

      const { rows: projections } = await filby.withTransaction((tx) => tx.query('SELECT name, version FROM fby_projection'));
      deq(projections, [{ name: 'VAT Rates', version: 1 }]);
    });

    it('should accept entity@version dependency references', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_PROJECTION).set('0.dependencies', [{ entity: 'VAT Rate@1' }]));

      const { rows: entities } = await filby.withTransaction((tx) => tx.query(`
        SELECT e.name, e.version FROM fby_projection p
        INNER JOIN fby_projection_entity pe ON p.id = pe.projection_id
        INNER JOIN fby_entity e ON e.id = pe.entity_id
      `));
      deq(entities, [{ name: 'VAT Rate', version: 1 }]);
    });

    it('should require entity@version dependency references to exist', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_PROJECTION).set('0.dependencies', [{ entity: 'VAT Rate@2' }])), (err) => {
        eq(err.message, "Projection 'VAT Rates v1' references a non existent entity 'VAT Rate v2'; existing entities are 'VAT Rate v1'");
        return true;
      });
    });

    it('should reject dependency references that also specify a version', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_PROJECTION).set('0.dependencies.0.entity', 'VAT Rate@1')), (err) => {
        eq(err.message, "Reference 'VAT Rate@1' must not also specify a version");
        return true;
      });
    });

    it('should require version to be an integer', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_PROJECTION).set('0.version', 1.1)), (err) => {
        eq(err.message, "001.should-require-version-to-be-an-integer.yaml: /0/version must be of type 'integer'");
        return true;
      });
    });

    it('should require at least one dependency', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_PROJECTION).del('0.dependencies')), (err) => {
        eq(err.message, "001.should-require-at-least-one-dependency.yaml: /0 must have required property 'dependencies'");
        return true;
      });

      await rejects(() => filby.applyYaml(t.name, transform(ADD_PROJECTION).set('0.dependencies', 1)), (err) => {
        eq(err.message, "001.should-require-at-least-one-dependency.yaml: /0/dependencies must be of type 'array'");
        return true;
      });

      await rejects(() => filby.applyYaml(t.name, transform(ADD_PROJECTION).set('0.dependencies', [])), (err) => {
        eq(err.message, '001.should-require-at-least-one-dependency.yaml: /0/dependencies must NOT have fewer than 1 items');
        return true;
      });
    });

    it('should require dependencies to reference an entity', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_PROJECTION).del('0.dependencies.0.entity')), (err) => {
        eq(err.message, "001.should-require-dependencies-to-reference-an-entity.yaml: /0/dependencies/0 must have required property 'entity'");
        return true;
      });
    });

    it('should require dependency entity to be a string', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_PROJECTION).set('0.dependencies.0.entity', 1)), (err) => {
        eq(err.message, "001.should-require-dependency-entity-to-be-a-string.yaml: /0/dependencies/0/entity must be of type 'string'");
        return true;
      });
    });

    it('should escape dependency entity', async (t) => {
      await filby.applyYaml(
        t.name,
        transform(ADD_ENTITY).set('0.name', "pwned', 1);RAISE EXCEPTION $💀$You have been pwned!$💀$;"),
        transform(transform(ADD_PROJECTION).set('0.dependencies.0.entity', "pwned', 1);RAISE EXCEPTION $💀$You have been pwned!$💀$;")).set('0.query', 'SELECT 1 AS one'),
      );

      const { rows: entities } = await filby.withTransaction((tx) => tx.query(`
        SELECT e.name, e.version FROM fby_projection p
        INNER JOIN fby_projection_entity pe ON p.id = pe.projection_id
        INNER JOIN fby_entity e ON e.id = pe.entity_id
      `));

      eq(entities.length, 1);
      deq(entities[0], { name: "pwned', 1);RAISE EXCEPTION $💀$You have been pwned!$💀$;", version: 1 });
    });

    it('should require dependency entity to exist', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_PROJECTION).set('0.dependencies.0.entity', 'wombat')), (err) => {
        eq(err.message, "Projection 'VAT Rates v1' references a non existent entity 'wombat v1'; existing entities are 'VAT Rate v1'");
        return true;
      });
    });

    it('should require dependency entity version to exist', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_PROJECTION).set('0.dependencies.0.version', 2)), (err) => {
        eq(err.message, "Projection 'VAT Rates v1' references a non existent entity 'VAT Rate v2'; existing entities are 'VAT Rate v1'");
        return true;
      });
    });

    it('should require every dependency entity to exist', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_PROJECTION).push('0.dependencies', { entity: 'wombat', version: 1 })), (err) => {
        eq(err.message, "Projection 'VAT Rates v1' references a non existent entity 'wombat v1'; existing entities are 'VAT Rate v1'");
        return true;
      });
    });

    it('should suggest a dependency entity that differs only by case', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_PROJECTION).set('0.dependencies.0.entity', 'vat rate')), (err) => {
        eq(err.message, "Projection 'VAT Rates v1' references a non existent entity 'vat rate v1'; did you mean 'VAT Rate v1'?");
        return true;
      });
    });

    it('should list every existing entity when the dependency entity does not exist', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_ENTITY).set('0.version', 2), transform(ADD_PROJECTION).set('0.dependencies.0.entity', 'wombat')), (err) => {
        eq(err.message, "Projection 'VAT Rates v1' references a non existent entity 'wombat v1'; existing entities are 'VAT Rate v1', 'VAT Rate v2'");
        return true;
      });
    });

    it('should report that no entities exist when the dependency entity does not exist', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_PROJECTION), (err) => {
        eq(err.message, "Projection 'VAT Rates v1' references a non existent entity 'VAT Rate v1'; no entities exist");
        return true;
      });
    });

    it('should require dependencies to have a version', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_PROJECTION).del('0.dependencies.0.version')), (err) => {
        eq(err.message, "001.should-require-dependencies-to-have-a-version.yaml: /0/dependencies/0 must have required property 'version'");
        return true;
      });
    });

    it('should require dependencies version to be an integer', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_PROJECTION).set('0.dependencies.0.version', 1.1)), (err) => {
        eq(err.message, "001.should-require-dependencies-version-to-be-an-integer.yaml: /0/dependencies/0/version must be of type 'integer'");
        return true;
      });
    });

    it('should forbid additional properties in dependencies', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_PROJECTION).merge('0.dependencies.0', { wombat: 1 })), (err) => {
        eq(err.message, "001.should-forbid-additional-properties-in-dependencies.yaml: /0/dependencies/0 must NOT have additional property 'wombat'");
        return true;
      });
    });

    it('should allow a description', async (t) => {
      await filby.applyYaml(t.name, transform(ADD_ENTITY, ADD_PROJECTION).merge('0.description', 'wombat'));
    });

    it('should require description to be a string', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_PROJECTION).merge('0.description', 1)), (err) => {
        eq(err.message, "001.should-require-description-to-be-a-string.yaml: /0/description must be of type 'string'");
        return true;
      });
    });

    it('should escape description', async (t) => {
      const injection = "pwned');RAISE EXCEPTION $💀$You have been pwned!$💀$;";
      await filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_PROJECTION).set('0.description', injection));

      const { rows: projections } = await filby.withTransaction((tx) => tx.query('SELECT description FROM fby_projection'));
      eq(projections.length, 1);
      deq(projections[0], { description: injection });
    });

    it('should escape a description that holds two dollar signs together', async (t) => {
      const injection = "pwned $$; RAISE EXCEPTION 'You have been pwned!'; END; $$; DO $$ BEGIN PERFORM '";
      await filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_PROJECTION).set('0.description', injection));

      const { rows: projections } = await filby.withTransaction((tx) => tx.query('SELECT description FROM fby_projection'));
      deq(projections, [{ description: injection }]);
    });

    it('should forbid additional properties', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_PROJECTION).merge('0', { wombat: 1 })), (err) => {
        eq(err.message, "001.should-forbid-additional-properties.yaml: /0 must NOT have additional property 'wombat'");
        return true;
      });
    });

    it('should derive the dependencies of a root projection', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);

      const projection = await filby.getProjection('VAT Rates', 1);
      const changeLog = await filby.getChangeLog(projection);
      eq(changeLog.length, 1);
      eq(changeLog[0].description, '2020 VAT Rates');
    });

    it('should require the root entity to exist', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_ROOT_PROJECTION), (err) => {
        eq(err.message, "Projection 'VAT Rates v1' references a non existent entity 'VAT Rate v1'; no entities exist");
        return true;
      });
    });

    it('should require root to name a version', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_ROOT_PROJECTION).set('0.root', 'VAT Rate')), (err) => {
        eq(err.message, '001.should-require-root-to-name-a-version.yaml: /0/root must match pattern "@[0-9]+$"');
        return true;
      });
    });

    it('should reject root together with dependencies', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_PROJECTION).set('0.root', 'VAT Rate@1')), (err) => {
        eq(err.message, "Projection 'VAT Rates' must specify either 'root' or 'dependencies', not both");
        return true;
      });
    });

    it('should require root to use fields, parameters, order, nest or lookup', async (t) => {
      const keys = {
        fields: ['type'],
        parameters: { type: { field: 'type' } },
        order: [{ field: 'type' }],
        nest: { rates: { entity: 'VAT Rate@1', on: { type: 'type' } } },
        lookup: { rate: { entity: 'VAT Rate@1', on: { type: 'type' } } },
      };
      for (const [key, value] of Object.entries(keys)) {
        await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_PROJECTION).set(`0.${key}`, value)), (err) => {
          eq(err.message, `Projection 'VAT Rates' must specify 'root' to use '${key}'`);
          return true;
        });
      }
    });

    describe('Query', () => {

      const ADD_CHANGE_SET_2 = loadYaml('ADD_CHANGE_SET_2');

      it('should require a query with dependencies', async (t) => {
        await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_PROJECTION).del('0.query')), (err) => {
          eq(err.message, "001.should-require-a-query-with-dependencies.yaml: /1 must have required property 'query'");
          return true;
        });
      });

      it('should require dependencies with a query', async (t) => {
        await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_PROJECTION).del('0.dependencies')), (err) => {
          eq(err.message, "001.should-require-dependencies-with-a-query.yaml: /1 must have required property 'dependencies'");
          return true;
        });
      });

      it('should require the query to be a string', async (t) => {
        await rejects(() => filby.applyYaml(t.name, transform(ADD_PROJECTION).set('0.query', 1)), (err) => {
          eq(err.message, "001.should-require-the-query-to-be-a-string.yaml: /0/query must be of type 'string'");
          return true;
        });

        await rejects(() => filby.applyYaml(t.name, transform(ADD_PROJECTION).set('0.query', '')), (err) => {
          eq(err.message, '001.should-require-the-query-to-be-a-string.yaml: /0/query must NOT be empty');
          return true;
        });
      });

      it('should reject a query together with a root', async (t) => {
        await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_ROOT_PROJECTION).set('0.query', 'SELECT 1 AS one')), (err) => {
          eq(err.message, "Projection 'VAT Rates' must specify either 'root' or 'query', not both");
          return true;
        });
      });

      it('should reject a query that contains a semicolon', async (t) => {
        const queries = ['SELECT 1 AS one;', 'SELECT 1 AS one; DELETE FROM fby_hook', "SELECT ';' AS separator", 'SELECT 1 AS one -- a; b'];
        for (const query of queries) {
          await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, withQuery(query)), (err) => {
            eq(err.message, "Projection 'VAT Rates v1' query must be a single SELECT, so it cannot contain a semicolon");
            return true;
          });
        }
      });

      it('should reject a query that does not begin with SELECT or WITH', async (t) => {
        const queries = ['DELETE FROM fby_hook RETURNING id', 'VALUES (1)', 'TABLE fby_hook', '(SELECT 1 AS one)', '-- rates\nSELECT 1 AS one', 'selection'];
        for (const query of queries) {
          await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, withQuery(query)), (err) => {
            eq(err.message, "Projection 'VAT Rates v1' query must be a single SELECT, so it must begin with SELECT or WITH");
            return true;
          });
        }
      });

      it('should create the projection function from the query', async (t) => {
        await filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION, ADD_CHANGE_SET_1);

        const changeSetId = await getChangeSetId('2020 VAT Rates');
        const { rows } = await filby.withTransaction((tx) => tx.query('SELECT * FROM get_vat_rates_v1($1)', [changeSetId]));
        deq(rows, [{ type: 'reduced', rate: '0.05' }, { type: 'standard', rate: '0.10' }, { type: 'zero', rate: '0' }]);
      });

      it('should accept a query that begins with WITH', async (t) => {
        await filby.applyYaml(t.name, ADD_ENTITY, withQuery('with rates AS (SELECT type FROM get_vat_rate_v1_aggregate(fby_change_set_id)) SELECT type FROM rates ORDER BY type DESC'), ADD_CHANGE_SET_1);

        deq(await getRows('2020 VAT Rates'), [{ type: 'zero' }, { type: 'standard' }, { type: 'reduced' }]);
      });

      it('should accept a query written over several lines that ends with a comment', async (t) => {
        await filby.applyYaml(t.name, ADD_ENTITY, withQuery('SELECT type\nFROM get_vat_rate_v1_aggregate(fby_change_set_id)\nORDER BY type -- by name'), ADD_CHANGE_SET_1);

        deq(await getRows('2020 VAT Rates'), [{ type: 'reduced' }, { type: 'standard' }, { type: 'zero' }]);
      });

      it('should read fby_change_set_id as the change set requested even when a column has the same name', async (t) => {
        const query = 'SELECT v.type, v.fby_change_set_id = FBY_CHANGE_SET_ID AS added FROM vat_rate_v1 v WHERE v.fby_change_set_id <= fby_change_set_id ORDER BY v.fby_change_set_id, v.type';
        await filby.applyYaml(t.name, ADD_ENTITY, withQuery(query), ADD_CHANGE_SET_1, ADD_CHANGE_SET_2);

        deq(await getRows('2020 VAT Rates'), [{ type: 'reduced', added: true }, { type: 'standard', added: true }, { type: 'zero', added: true }]);
        deq(await getRows('2021 VAT Rates'), [{ type: 'reduced', added: false }, { type: 'standard', added: false }, { type: 'zero', added: false }, { type: 'reduced', added: true }, { type: 'standard', added: true }]);
      });

      it('should leave fby_change_set_id alone in a string, a quoted name, a comment and a longer name', async (t) => {
        const query = `SELECT 'fby_change_set_id' AS a, E'it\\'s fby_change_set_id' AS b, $$fby_change_set_id$$ AS c, $q$ fby_change_set_id $q$ AS d, v."fby_change_set_id" = fby_change_set_id AS e, 1 AS xfby_change_set_id /* fby_change_set_id */\nFROM vat_rate_v1 v -- fby_change_set_id\nWHERE v.type = 'zero'`;
        await filby.applyYaml(t.name, ADD_ENTITY, withQuery(query), ADD_CHANGE_SET_1);

        deq(await getRows('2020 VAT Rates'), [{ a: 'fby_change_set_id', b: "it's fby_change_set_id", c: 'fby_change_set_id', d: ' fby_change_set_id ', e: true, xfby_change_set_id: 1 }]);
      });

      it('should accept dollar quotes, single quotes and brackets in strings in a query', async (t) => {
        await filby.applyYaml(t.name, ADD_ENTITY, withQuery("SELECT $$it's$$ AS a, 'O''Reilly' AS b, $tag$ $$ $tag$ AS c, ')' AS d, (1 + 2) AS e -- )"), ADD_CHANGE_SET_1);

        deq(await getRows('2020 VAT Rates'), [{ a: "it's", b: "O'Reilly", c: ' $$ ', d: ')', e: 3 }]);
      });

      it('should name the file and the projection when PostgreSQL refuses the query', async (t) => {
        await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, withQuery('SELECT wombat FROM get_vat_rate_v1_aggregate(fby_change_set_id)')), (err) => {
          eq(err.message, `001.should-name-the-file-and-the-projection-when-postgresql-refuses-the-query.yaml: Projection 'VAT Rates v1' query was refused by PostgreSQL: column "wombat" does not exist`);
          return true;
        });
      });

      it('should reject a query that changes data in a WITH clause', async (t) => {
        await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, withQuery('WITH gone AS (DELETE FROM fby_hook RETURNING id) SELECT id FROM gone')), (err) => {
          eq(err.message, `001.should-reject-a-query-that-changes-data-in-a-with-clause.yaml: Projection 'VAT Rates v1' query was refused by PostgreSQL: WITH clause containing a data-modifying statement must be at the top level`);
          return true;
        });
      });

      it('should reject a query that creates a table', async (t) => {
        await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, withQuery('SELECT 1 AS one INTO wombat')), (err) => {
          eq(err.message, `001.should-reject-a-query-that-creates-a-table.yaml: Projection 'VAT Rates v1' query was refused by PostgreSQL: SELECT ... INTO is not allowed here`);
          return true;
        });
      });

      it('should reject a query with unbalanced brackets', async (t) => {
        for (const query of ['SELECT 1 AS a) x, LATERAL (SELECT 2 AS b', "SELECT ')' AS a) x, LATERAL (SELECT '(' AS b"]) {
          await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, withQuery(query)), (err) => {
            eq(err.message, "Projection 'VAT Rates v1' query must be a single SELECT, so it cannot close a bracket it did not open");
            return true;
          });
        }

        await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, withQuery('SELECT (1 AS one')), (err) => {
          eq(err.message, "Projection 'VAT Rates v1' query must be a single SELECT, so it cannot leave a bracket open");
          return true;
        });
      });

      it('should reject a query that returns two columns of the same name', async (t) => {
        await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, withQuery('SELECT type, type FROM get_vat_rate_v1_aggregate(fby_change_set_id)')), (err) => {
          eq(err.message, `001.should-reject-a-query-that-returns-two-columns-of-the-same-name.yaml: Projection 'VAT Rates v1' query was refused by PostgreSQL: column "type" specified more than once`);
          return true;
        });
      });

      it('should reject a query that returns a column with a reserved name', async (t) => {
        await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, withQuery('SELECT type, 1 AS fby_total FROM get_vat_rate_v1_aggregate(fby_change_set_id)')), (err) => {
          eq(err.message, `001.should-reject-a-query-that-returns-a-column-with-a-reserved-name.yaml: Projection 'VAT Rates v1' query column 'fby_total' uses a reserved name`);
          return true;
        });

        await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, withQuery('SELECT type, fby_change_set_id FROM get_vat_rate_v1_aggregate(fby_change_set_id)')), (err) => {
          eq(err.message, `001.should-reject-a-query-that-returns-a-column-with-a-reserved-name.yaml: Projection 'VAT Rates v1' query column 'fby_change_set_id' uses a reserved name`);
          return true;
        });
      });

      it('should reject a query that returns a TIME WITH TIME ZONE column', async (t) => {
        await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, withQuery("SELECT type, '10:00+01'::TIMETZ AS opens FROM get_vat_rate_v1_aggregate(fby_change_set_id)")), (err) => {
          eq(err.message, `001.should-reject-a-query-that-returns-a-time-with-time-zone-column.yaml: Projection 'VAT Rates v1' query column 'opens' cannot be 'TIME WITH TIME ZONE'. Use TIME or TIMESTAMP WITH TIME ZONE`);
          return true;
        });

        await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, withQuery("SELECT type, ARRAY['10:00+01'::TIME(3) WITH TIME ZONE] AS opens FROM get_vat_rate_v1_aggregate(fby_change_set_id)")), (err) => {
          eq(err.message, `001.should-reject-a-query-that-returns-a-time-with-time-zone-column.yaml: Projection 'VAT Rates v1' query column 'opens' cannot be 'TIME(3) WITH TIME ZONE[]'. Use TIME or TIMESTAMP WITH TIME ZONE`);
          return true;
        });
      });

      it('should accept a query that returns a TIMESTAMP WITH TIME ZONE column', async (t) => {
        await filby.applyYaml(t.name, ADD_ENTITY, withQuery("SELECT '2020-04-05T00:00:00Z'::TIMESTAMP WITH TIME ZONE AS starts"), ADD_CHANGE_SET_1);

        deq(await getRows('2020 VAT Rates'), [{ starts: new Date('2020-04-05T00:00:00Z') }]);
      });

      it('should reject a query whose function PostgreSQL would name the same as an entity aggregate function', async (t) => {
        await rejects(() => filby.applyYaml(t.name, LONG_ENTITY, transform(ADD_PROJECTION).set('0', { operation: 'ADD_PROJECTION', name: 'Holiday Park Accommodation Grade Attribute Value Override', dependencies: [{ entity: 'Holiday Park Accommodation Grade Attribute Value Override@1' }], query: 'SELECT 1 AS one' })), (err) => {
          eq(err.message, "Projection 'Holiday Park Accommodation Grade Attribute Value Override v1' cannot be added because PostgreSQL truncates its object names to 63 characters, which makes them the same as those of entity 'Holiday Park Accommodation Grade Attribute Value Override v1'. Use a name that is unique when truncated to 63 characters.");
          return true;
        });
      });

      it('should reject an entity whose aggregate function PostgreSQL would name the same as the function of a query', async (t) => {
        await filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_PROJECTION).set('0.name', 'Holiday Park Accommodation Grade Attribute Value Override'));
        await rejects(() => filby.applyYaml(t.name, LONG_ENTITY), (err) => {
          eq(err.message, "Entity 'Holiday Park Accommodation Grade Attribute Value Override v1' cannot be added because PostgreSQL truncates its object names to 63 characters, which makes them the same as those of projection 'Holiday Park Accommodation Grade Attribute Value Override v1'. Use a name that is unique when truncated to 63 characters.");
          return true;
        });
      });

      const LONG_ENTITY = `
- operation: ADD_ENTITY
  name: Holiday Park Accommodation Grade Attribute Value Override
  fields:
    Code: TEXT
  key:
    - Code`;

      function withQuery(query) {
        return transform(ADD_PROJECTION).set('0.query', query);
      }

      async function getRows(description) {
        const { documents } = await filby.getDocuments(await filby.getProjection('VAT Rates', 1), await getChangeSetId(description));
        return documents;
      }
    });

    it('should record the paging of a projection declared with dependencies', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_PROJECTION).set('0.paging', { page_size: 10, page_max: 100 }));

      const { rows } = await filby.withTransaction((tx) => tx.query('SELECT root_entity_id, page_size, page_max FROM fby_projection'));
      deq(rows, [{ root_entity_id: null, page_size: 10, page_max: 100 }]);
    });

    it('should reject a page size greater than the page max on a projection declared with dependencies', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_PROJECTION).set('0.paging', { page_size: 50, page_max: 10 })), (err) => {
        eq(err.message, "Projection 'VAT Rates v1' page_size 50 is greater than page_max 10");
        return true;
      });
    });

    it('should return root rows in the declared order', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);

      const rows = await getProjectionRows('p_fby_page_size => 3');
      deq(rows, [
        { type: 'zero', rate: '0', fby_total: 3 },
        { type: 'reduced', rate: '0.05', fby_total: 3 },
        { type: 'standard', rate: '0.10', fby_total: 3 },
      ]);
    });

    it('should order root rows by the entity key when no order is declared', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_ROOT_PROJECTION).del('0.order'), ADD_CHANGE_SET_1);

      const rows = await getProjectionRows('p_fby_page_size => 3');
      deq(rows.map((row) => row.type), ['reduced', 'standard', 'zero']);
    });

    it('should return every root field without parameters or paging', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, transform(transform(transform(ADD_ROOT_PROJECTION).del('0.parameters')).del('0.order')).del('0.paging'), ADD_CHANGE_SET_1);

      const rows = await getProjectionRows();
      deq(rows, [
        { type: 'reduced', rate: '0.05', fby_total: 3 },
        { type: 'standard', rate: '0.10', fby_total: 3 },
        { type: 'zero', rate: '0', fby_total: 3 },
      ]);
    });

    it('should page root rows without a maximum when the projection has no paging', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_ROOT_PROJECTION).del('0.paging'), setRates({ a: 0.1, b: 0.2, c: 0.3, d: 0.4, e: 0.5 }));

      deq((await getProjectionRows('p_fby_page_offset => 1, p_fby_page_size => 2')).map(({ type, fby_total }) => [type, fby_total]), [['b', 5], ['c', 5]]);
      deq((await getProjectionRows('p_fby_page_size => 1000000')).map(({ type }) => type), ['a', 'b', 'c', 'd', 'e']);
    });

    it('should filter by equality', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);

      const rows = await getProjectionRows('p_type => $2', ['standard']);
      deq(rows.map((row) => row.type), ['standard']);
    });

    it('should filter by prefix', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);

      const rows = await getProjectionRows('p_prefix => $2', ['st']);
      deq(rows.map((row) => row.type), ['standard']);
    });

    it('should match prefix wildcards literally', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, setRates({ standard: 0.2, super_reduced: 0.05, superb: 0.1 }));

      deq((await getProjectionRows('p_prefix => $2', ['super_'])).map((row) => row.type), ['super_reduced']);
      deq((await getProjectionRows('p_prefix => $2', ['s%'])).map((row) => row.type), []);
      deq((await getProjectionRows('p_prefix => $2', ['_'])).map((row) => row.type), []);
    });

    it('should filter by membership', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);

      const rows = await getProjectionRows('p_types => $2', [['standard', 'zero']]);
      deq(rows.map((row) => row.type), ['zero', 'standard']);
    });

    it('should filter by inclusive range', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);

      deq((await getProjectionRows('p_rate_from => $2', [0.05])).map((row) => row.type), ['reduced', 'standard']);
      deq((await getProjectionRows('p_rate_to => $2', [0.05])).map((row) => row.type), ['zero', 'reduced']);
      deq((await getProjectionRows('p_rate_from => $2, p_rate_to => $3', [0.01, 0.09])).map((row) => row.type), ['reduced']);
    });

    it('should filter by comparison', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);

      deq((await getProjectionRows('p_above => $2', [0.05])).map((row) => row.type), ['standard']);
      deq((await getProjectionRows('p_at_least => $2', [0.05])).map((row) => row.type), ['reduced', 'standard']);
      deq((await getProjectionRows('p_below => $2', [0.05])).map((row) => row.type), ['zero']);
      deq((await getProjectionRows('p_at_most => $2', [0.05])).map((row) => row.type), ['zero', 'reduced']);
    });

    it('should ignore null comparison arguments', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);

      const rows = await getProjectionRows('p_above => NULL, p_at_least => NULL, p_below => NULL, p_at_most => NULL, p_fby_page_size => 3');
      deq(rows.map((row) => row.type), ['zero', 'reduced', 'standard']);
    });

    it('should combine parameters on the same field', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);

      const rows = await getProjectionRows('p_above => $2, p_at_most => $3', [0, 0.05]);
      deq(rows.map((row) => row.type), ['reduced']);
    });

    it('should page root rows with the total', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);

      deq(await getProjectionRows(), [
        { type: 'zero', rate: '0', fby_total: 3 },
        { type: 'reduced', rate: '0.05', fby_total: 3 },
      ]);
      deq(await getProjectionRows('p_fby_page_offset => 2'), [
        { type: 'standard', rate: '0.10', fby_total: 3 },
      ]);
      deq(await getProjectionRows('p_fby_page_offset => 3'), []);
    });

    it('should count only the rows that match the parameters', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);

      deq(await getProjectionRows('p_prefix => $2, p_fby_page_size => 1', ['s']), [
        { type: 'standard', rate: '0.10', fby_total: 1 },
      ]);
    });

    it('should clamp the page size to the declared maximum', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, setRates({ a: 0.1, b: 0.2, c: 0.3, d: 0.4, e: 0.5 }));

      const rows = await getProjectionRows('p_fby_page_size => 10');
      deq(rows.map((row) => row.type), ['a', 'b', 'c']);
      eq(rows[0].fby_total, 5);
    });

    it('should record the root, parameters, order and paging', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION);

      const { rows: projections } = await filby.withTransaction((tx) => tx.query(`
        SELECT e.name AS root, e.version AS root_version, p.page_size, p.page_max
        FROM fby_projection p
        INNER JOIN fby_entity e ON e.id = p.root_entity_id
      `));
      deq(projections, [{ root: 'VAT Rate', root_version: 1, page_size: 2, page_max: 3 }]);

      const { rows: parameters } = await filby.withTransaction((tx) => tx.query('SELECT position, name, field, match FROM fby_projection_parameter ORDER BY position'));
      deq(parameters, [
        { position: 1, name: 'type', field: 'type', match: 'equals' },
        { position: 2, name: 'prefix', field: 'type', match: 'prefix' },
        { position: 3, name: 'types', field: 'type', match: 'in' },
        { position: 4, name: 'rate', field: 'rate', match: 'range' },
        { position: 5, name: 'above', field: 'rate', match: 'gt' },
        { position: 6, name: 'at_least', field: 'rate', match: 'gte' },
        { position: 7, name: 'below', field: 'rate', match: 'lt' },
        { position: 8, name: 'at_most', field: 'rate', match: 'lte' },
      ]);

      const { rows: order } = await filby.withTransaction((tx) => tx.query('SELECT position, field, direction, nulls FROM fby_projection_order ORDER BY position'));
      deq(order, [{ position: 1, field: 'rate', direction: 'ASC', nulls: null }]);
    });

    it('should canonicalise parameter and order fields', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, transform(transform(ADD_ROOT_PROJECTION).set('0.parameters.type.field', 'Type')).set('0.order', [{ field: 'Rate' }]), ADD_CHANGE_SET_1);

      const rows = await getProjectionRows('p_type => $2', ['standard']);
      deq(rows.map((row) => row.type), ['standard']);
    });

    it('should reject a parameter on a field the root entity does not have', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_ROOT_PROJECTION).set('0.parameters.type.field', 'wombat')), (err) => {
        eq(err.message, "Projection 'VAT Rates v1' parameter 'type' references a non existent field 'wombat' of entity 'VAT Rate v1'; existing fields are 'type', 'rate'");
        return true;
      });
    });

    it('should reject an order on a field the root entity does not have', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_ROOT_PROJECTION).set('0.order', [{ field: 'wombat' }])), (err) => {
        eq(err.message, "Projection 'VAT Rates v1' orders by a non existent field 'wombat' of entity 'VAT Rate v1'; existing fields are 'type', 'rate'");
        return true;
      });
    });

    it('should order root rows descending', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_ROOT_PROJECTION).set('0.order', [{ field: 'rate', direction: 'DESC' }]), ADD_CHANGE_SET_1);

      const rows = await getProjectionRows('p_fby_page_size => 3');
      deq(rows.map((row) => row.type), ['standard', 'reduced', 'zero']);
    });

    it('should order root rows by a mix of ascending and descending fields', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_ROOT_PROJECTION).set('0.order', [{ field: 'rate', direction: 'DESC' }, { field: 'type', direction: 'ASC' }]), setRates({ a: 0.1, b: 0.2, c: 0.1 }));

      const rows = await getProjectionRows('p_fby_page_size => 3');
      deq(rows.map((row) => row.type), ['b', 'a', 'c']);
    });

    it('should order nulls first or last', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_ROOT_PROJECTION).set('0.order', [{ field: 'rate', nulls: 'FIRST' }]), setRates({ a: 0.1, b: null, c: 0.2 }));
      deq((await getProjectionRows('p_fby_page_size => 3')).map((row) => row.type), ['b', 'a', 'c']);

      await filby.wipe();

      await filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_ROOT_PROJECTION).set('0.order', [{ field: 'rate', direction: 'DESC', nulls: 'LAST' }]), setRates({ a: 0.1, b: null, c: 0.2 }));
      deq((await getProjectionRows('p_fby_page_size => 3')).map((row) => row.type), ['c', 'a', 'b']);
    });

    it('should record the order direction and nulls', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_ROOT_PROJECTION).set('0.order', [{ field: 'rate', direction: 'DESC', nulls: 'LAST' }, { field: 'type' }]));

      const { rows: order } = await filby.withTransaction((tx) => tx.query('SELECT position, field, direction, nulls FROM fby_projection_order ORDER BY position'));
      deq(order, [
        { position: 1, field: 'rate', direction: 'DESC', nulls: 'LAST' },
        { position: 2, field: 'type', direction: 'ASC', nulls: null },
      ]);
    });

    it('should require order items to be objects', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_ROOT_PROJECTION).set('0.order', ['rate'])), (err) => {
        eq(err.message, "001.should-require-order-items-to-be-objects.yaml: /0/order/0 must be of type 'object'");
        return true;
      });
    });

    it('should require order items to have a field', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_ROOT_PROJECTION).set('0.order', [{ direction: 'ASC' }])), (err) => {
        eq(err.message, "001.should-require-order-items-to-have-a-field.yaml: /0/order/0 must have required property 'field'");
        return true;
      });
    });

    it('should require order direction to be ASC or DESC', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_ROOT_PROJECTION).set('0.order', [{ field: 'rate', direction: 'desc' }])), (err) => {
        eq(err.message, "001.should-require-order-direction-to-be-asc-or-desc.yaml: /0/order/0/direction must be equal to one of the allowed values 'ASC' or 'DESC'");
        return true;
      });
    });

    it('should require order nulls to be FIRST or LAST', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_ROOT_PROJECTION).set('0.order', [{ field: 'rate', nulls: 'wombat' }])), (err) => {
        eq(err.message, "001.should-require-order-nulls-to-be-first-or-last.yaml: /0/order/0/nulls must be equal to one of the allowed values 'FIRST' or 'LAST'");
        return true;
      });
    });

    it('should filter by parameters named after the arguments Filby gives the function', async (t) => {
      const parameters = { change_set_id: { field: 'type' }, page_offset: { field: 'rate', match: 'gt' }, 'Page Size': { field: 'rate', match: 'lt' } };
      await filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_ROOT_PROJECTION).set('0.parameters', parameters), ADD_CHANGE_SET_1);

      deq((await getProjectionRows('p_change_set_id => $2', ['reduced'])).map((row) => row.type), ['reduced']);
      deq((await getProjectionRows('p_page_offset => $2', [0.01])).map((row) => row.type), ['reduced', 'standard']);
      deq((await getProjectionRows('p_page_size => $2', [0.1])).map((row) => row.type), ['zero', 'reduced']);
      deq((await getProjectionRows('p_page_offset => $2, p_fby_page_offset => 1, p_fby_page_size => 1', [0])).map((row) => row.type), ['standard']);
    });

    it('should reject a parameter with the same name as a bound of a range parameter', async (t) => {
      const cases = [
        [{ rate: { field: 'rate', match: 'range' }, 'Rate From': { field: 'rate' } }, 'Rate From'],
        [{ rate_to: { field: 'rate' }, Rate: { field: 'rate', match: 'range' } }, 'rate_to'],
      ];
      for (const [parameters, plain] of cases) {
        await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_ROOT_PROJECTION).set('0.parameters', parameters)), (err) => {
          eq(err.message, `Projection 'VAT Rates v1' parameter '${plain}' has the same name as a bound of range parameter '${Object.keys(parameters).find((name) => name !== plain)}'`);
          return true;
        });
      }
    });

    it('should reject reserved parameter names', async (t) => {
      for (const name of ['fby_anything', 'FBY Page']) {
        await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_ROOT_PROJECTION).set('0.parameters', { [name]: { field: 'type' } })), (err) => {
          eq(err.message, `Projection 'VAT Rates v1' parameter '${name}' uses a reserved name`);
          return true;
        });
      }
    });

    it('should reject a range parameter with a reserved name', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_ROOT_PROJECTION).set('0.parameters', { fby_rate: { field: 'rate', match: 'range' } })), (err) => {
        eq(err.message, "Projection 'VAT Rates v1' parameter 'fby_rate' uses a reserved name");
        return true;
      });
    });

    it('should reject a range parameter named fby, whose bounds would use the reserved prefix', async (t) => {
      for (const name of ['fby', 'FBY']) {
        await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_ROOT_PROJECTION).set('0.parameters', { [name]: { field: 'rate', match: 'range' } })), (err) => {
          eq(err.message, `Projection 'VAT Rates v1' parameter '${name}' uses a reserved name`);
          return true;
        });
      }
    });

    it('should accept parameters named page, pageSize, changeSetId and fby', async (t) => {
      const parameters = { page: { field: 'type' }, pageSize: { field: 'type' }, changeSetId: { field: 'type' }, fby: { field: 'type' } };
      await filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_ROOT_PROJECTION).set('0.parameters', parameters), ADD_CHANGE_SET_1);

      for (const argument of ['p_page', 'p_pagesize', 'p_changesetid', 'p_fby']) {
        const rows = await getProjectionRows(`${argument} => $2`, ['standard']);
        deq(rows.map((row) => row.type), ['standard'], argument);
      }
    });

    it('should escape parameter names', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_ROOT_PROJECTION).set('0.parameters', { 'pwned" INTEGER); RAISE EXCEPTION $💀$You have been pwned!$💀$; --': { field: 'type' } }), ADD_CHANGE_SET_1);

      ok(await hasFunction('get_vat_rates_v1'));
    });

    it('should require parameters to have a field', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_ROOT_PROJECTION).del('0.parameters.type.field')), (err) => {
        eq(err.message, "001.should-require-parameters-to-have-a-field.yaml: /0/parameters/type must have required property 'field'");
        return true;
      });
    });

    it('should require parameter match to be a known operator', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_ROOT_PROJECTION).set('0.parameters.type.match', 'wombat')), (err) => {
        eq(err.message, "001.should-require-parameter-match-to-be-a-known-operator.yaml: /0/parameters/type/match must be equal to one of the allowed values 'equals', 'prefix', 'in', 'contains', 'range', 'gt', 'gte', 'lt' or 'lte'");
        return true;
      });
    });

    it('should filter by a value a text array contains', async (t) => {
      await filby.applyYaml(t.name, transform(ADD_ENTITY).set('0.fields.1', { name: 'rate', type: 'TEXT[]' }), ADD_ARRAY_PROJECTION, setRates(ARRAY_RATES));

      deq(await getArrayDocuments({ rate: 'zero' }), [{ type: 'books', rate: ['zero'] }, { type: 'food', rate: ['reduced', 'zero'] }]);
      deq(await getArrayDocuments({ rate: 'wombat' }), []);
    });

    it('should filter by a value an enum array contains', async (t) => {
      await filby.applyYaml(t.name, ADD_ENUM, transform(ADD_ENTITY).set('0.fields.1', { name: 'rate', type: 'vat_tax_rate[]' }), ADD_ARRAY_PROJECTION, setRates(ARRAY_RATES));

      deq(await getArrayDocuments({ rate: 'zero' }), [{ type: 'books', rate: ['zero'] }, { type: 'food', rate: ['reduced', 'zero'] }]);
      deq(await getArrayDocuments({ rate: 'standard' }), [{ type: 'fuel', rate: ['standard'] }]);
    });

    it('should filter by overlap with a text array', async (t) => {
      await filby.applyYaml(t.name, transform(ADD_ENTITY).set('0.fields.1', { name: 'rate', type: 'TEXT[]' }), ADD_ARRAY_PROJECTION, setRates(ARRAY_RATES));

      deq(await getArrayDocuments({ rates: ['standard', 'reduced'] }), [{ type: 'food', rate: ['reduced', 'zero'] }, { type: 'fuel', rate: ['standard'] }]);
      deq(await getArrayDocuments({ rates: ['wombat'] }), []);
    });

    it('should filter by overlap with an enum array', async (t) => {
      await filby.applyYaml(t.name, ADD_ENUM, transform(ADD_ENTITY).set('0.fields.1', { name: 'rate', type: 'vat_tax_rate[]' }), ADD_ARRAY_PROJECTION, setRates(ARRAY_RATES));

      deq(await getArrayDocuments({ rates: ['standard', 'reduced'] }), [{ type: 'food', rate: ['reduced', 'zero'] }, { type: 'fuel', rate: ['standard'] }]);
    });

    it('should filter by membership of a scalar field alongside an array field', async (t) => {
      await filby.applyYaml(t.name, transform(ADD_ENTITY).set('0.fields.1', { name: 'rate', type: 'TEXT[]' }), ADD_ARRAY_PROJECTION, setRates(ARRAY_RATES));

      deq(await getArrayDocuments({ types: ['books', 'empty', 'unknown'] }), [{ type: 'books', rate: ['zero'] }, { type: 'empty', rate: [] }, { type: 'unknown', rate: null }]);
      deq(await getArrayDocuments({ types: ['books', 'food'], rates: ['reduced'] }), [{ type: 'food', rate: ['reduced', 'zero'] }]);
    });

    it('should never match an empty or null array', async (t) => {
      await filby.applyYaml(t.name, transform(ADD_ENTITY).set('0.fields.1', { name: 'rate', type: 'TEXT[]' }), ADD_ARRAY_PROJECTION, setRates(ARRAY_RATES));

      deq((await getArrayDocuments({ rates: ['standard', 'reduced', 'zero'] })).map(({ type }) => type), ['books', 'food', 'fuel']);
      deq(await getArrayDocuments({ rates: [] }), []);
      deq((await getArrayDocuments({})).map(({ type }) => type), ['books', 'empty', 'food', 'fuel', 'unknown']);
    });

    it('should reject a contains match on a field that is not an array', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_ROOT_PROJECTION).set('0.parameters', { kind: { field: 'Type', match: 'contains' } })), (err) => {
        eq(err.message, "Projection 'VAT Rates v1' parameter 'kind' cannot use match 'contains' on field 'Type' because it is not an array");
        return true;
      });
    });

    it('should reject scalar matches on an array field', async (t) => {
      for (const match of ['equals', 'prefix', 'range', 'gt', 'gte', 'lt', 'lte']) {
        await rejects(() => filby.applyYaml(t.name, transform(ADD_ENTITY).set('0.fields.1', { name: 'rate', type: 'TEXT[]' }), transform(ADD_ROOT_PROJECTION).set('0.parameters', { band: { field: 'Rate', match } })), (err) => {
          eq(err.message, `Projection 'VAT Rates v1' parameter 'band' cannot use match '${match}' on field 'Rate' because it is an array`);
          return true;
        });
      }
    });

    it('should reject a prefix match on a field that is not text', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_ENTITY).set('0.fields.1', { name: 'rate', type: 'INTEGER' }), transform(ADD_ROOT_PROJECTION).set('0.parameters', { code: { field: 'Rate', match: 'prefix' } })), (err) => {
        eq(err.message, "Projection 'VAT Rates v1' parameter 'code' cannot use match 'prefix' on field 'Rate' because its type integer is not text");
        return true;
      });
    });

    it('should reject a prefix match on an enum field', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_ENUM, transform(ADD_ENTITY).set('0.fields.1', { name: 'rate', type: 'vat_tax_rate' }), transform(ADD_ROOT_PROJECTION).set('0.parameters', { band: { field: 'rate', match: 'prefix' } })), (err) => {
        eq(err.message, "Projection 'VAT Rates v1' parameter 'band' cannot use match 'prefix' on field 'rate' because its type vat_tax_rate is not text");
        return true;
      });
    });

    it('should filter by prefix on a VARCHAR field', async (t) => {
      await filby.applyYaml(t.name, transform(ADD_ENTITY).set('0.fields.0.type', 'VARCHAR(20)'), ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);

      const rows = await getProjectionRows('p_prefix => $2', ['st']);
      deq(rows.map((row) => row.type), ['standard']);
    });

    it('should describe array parameters by their element type', async (t) => {
      await filby.applyYaml(t.name, ADD_ENUM, transform(ADD_ENTITY).set('0.fields.1', { name: 'rate', type: 'vat_tax_rate[]' }), ADD_ARRAY_PROJECTION);

      const document = await (await filby.fetchProjections(new Request('http://localhost/openapi.json'))).json();
      const values = { type: 'string', enum: ['standard', 'reduced', 'zero'] };
      deq(document.paths['/projections/VAT%20Rates/v1'].get.parameters, [
        { name: 'fby_change_set_id', in: 'query', schema: { type: 'integer' } },
        { name: 'fby_at', in: 'query', schema: { type: 'string', format: 'date-time' } },
        { name: 'rate', in: 'query', schema: values },
        { name: 'rates', in: 'query', schema: { type: 'array', items: values }, style: 'form', explode: true },
        { name: 'types', in: 'query', schema: { type: 'array', items: { type: 'string' } }, style: 'form', explode: true },
        { name: 'fby_page', in: 'query', schema: { type: 'integer', minimum: 1 } },
        { name: 'fby_page_size', in: 'query', schema: { type: 'integer', minimum: 1 } },
        { name: 'fby_exclude', in: 'query', schema: { type: 'array', items: { type: 'string', enum: ['rate'] } }, description: 'The fields, nests and lookups to leave out. The property of each one named is removed from the documents, and a nest or lookup takes everything beneath it. A field of a nest or lookup is named by its path. A key field cannot be left out. Cannot be combined with fby_include', style: 'form', explode: true },
        { name: 'fby_include', in: 'query', schema: { type: 'array', items: { type: 'string', enum: ['type', 'rate', 'fby_shallow'] } }, description: 'The only fields, nests and lookups to return. Every other property is removed from the documents, except for the key fields and the parents of a property that is named. A nest or lookup that is named is returned whole. fby_shallow returns every field of the root, and none of its nests or lookups. After the path of a nest or lookup, it does the same for that nest or lookup. Cannot be combined with fby_exclude', style: 'form', explode: true },
        { name: 'fby_format', in: 'query', schema: { type: 'string', enum: ['json', 'csv'], default: 'json' } },
        { name: 'If-None-Match', in: 'header', description: 'Entity tags from earlier responses, to revalidate against the ETag', schema: { type: 'string' } },
      ]);
    });

    it('should require paging to have a positive size and max', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_ROOT_PROJECTION).del('0.paging.page_max')), (err) => {
        eq(err.message, "001.should-require-paging-to-have-a-positive-size-and-max.yaml: /0/paging must have required property 'page_max'");
        return true;
      });

      await rejects(() => filby.applyYaml(t.name, transform(ADD_ROOT_PROJECTION).set('0.paging.page_size', 0)), (err) => {
        eq(err.message, '001.should-require-paging-to-have-a-positive-size-and-max.yaml: /0/paging/page_size must be >= 1');
        return true;
      });
    });

    it('should reject a page size greater than the page max', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, transform(transform(ADD_ROOT_PROJECTION).set('0.paging.page_size', 50)).set('0.paging.page_max', 10)), (err) => {
        eq(err.message, "Projection 'VAT Rates v1' page_size 50 is greater than page_max 10");
        return true;
      });
    });

    it('should accept a page size equal to the page max', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, transform(transform(ADD_ROOT_PROJECTION).set('0.paging.page_size', 10)).set('0.paging.page_max', 10));

      const { rows } = await filby.withTransaction((tx) => tx.query('SELECT page_size, page_max FROM fby_projection'));
      deq(rows, [{ page_size: 10, page_max: 10 }]);
    });

    it('should nest child entities in the declared order at every depth', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_NESTED_PROJECTION, ADD_PARK_CHANGE_SET);

      const { documents, total } = await getDocuments({ pageSize: 3 });
      eq(total, 3);
      deq(documents, [
        {
          code: 'DC',
          name: 'Devon Cliffs',
          seasons: [
            { type: 'Guests', start: new Date('2019-03-15T00:00:00Z'), end: new Date('2019-11-15T00:00:00Z'), rates: [{ band: 'A', amount: '120.00' }, { band: 'B', amount: '80.00' }] },
            { type: 'Owners', start: new Date('2019-03-01T00:00:00Z'), end: new Date('2019-11-30T00:00:00Z'), rates: [] },
            { type: 'Guests', start: new Date('2019-02-01T00:00:00Z'), end: new Date('2019-02-28T00:00:00Z'), rates: [{ band: 'A', amount: '120.00' }, { band: 'B', amount: '80.00' }] },
          ],
        },
        { code: 'GA', name: 'Greenacres', seasons: [] },
        { code: 'PV', name: 'Primrose Valley', seasons: [{ type: 'Guests', start: new Date('2019-03-15T00:00:00Z'), end: new Date('2019-11-15T00:00:00Z'), rates: [{ band: 'A', amount: '100.00' }] }] },
      ]);
    });

    it('should nest the same entity at more than one level', async (t) => {
      const nest = { seasons: { entity: 'season@1', on: { park_code: 'code' }, nest: { siblings: { entity: 'season@1', on: { park_code: 'park_code' } } } } };
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).set('0.nest', nest), ADD_PARK_CHANGE_SET);

      const { documents } = await getDocuments({ parameters: { code: 'DC' } });
      deq(Object.keys(documents[0].seasons[0]), ['type', 'start', 'end', 'siblings']);
      deq(documents[0].seasons.map((season) => season.siblings.length), [3, 3, 3]);
      deq(Object.keys(documents[0].seasons[0].siblings[0]), ['type', 'start', 'end']);
    });

    it('should order nested entities by their entity key when no nest order is declared', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).del('0.nest.seasons.order'), ADD_PARK_CHANGE_SET);

      const { documents } = await getDocuments({ parameters: { code: 'DC' } });
      deq(documents[0].seasons.map(({ type, start }) => `${type} ${start.toISOString()}`), ['Guests 2019-02-01T00:00:00.000Z', 'Guests 2019-03-15T00:00:00.000Z', 'Owners 2019-03-01T00:00:00.000Z']);
    });

    it('should nest child entities without parameters or paging', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(transform(transform(ADD_NESTED_PROJECTION).del('0.parameters')).del('0.order')).del('0.paging'), ADD_PARK_CHANGE_SET);

      const { documents, total } = await getDocuments();
      eq(total, 3);
      deq(documents.map((document) => document.code), ['DC', 'GA', 'PV']);
      deq(Object.keys(documents[0]), ['code', 'name', 'seasons']);
      eq(documents[0].seasons.length, 3);
    });

    it('should page root rows with their nested entities when the projection has no paging', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).del('0.paging'), ADD_PARK_CHANGE_SET);

      const page1 = await getDocuments({ pageSize: 2 });
      eq(page1.total, 3);
      deq(page1.documents.map((document) => [document.code, document.seasons.map((season) => season.rates.length)]), [['DC', [2, 0, 2]], ['GA', []]]);

      const page2 = await getDocuments({ pageOffset: 2, pageSize: 2 });
      eq(page2.total, 3);
      deq(page2.documents.map((document) => [document.code, document.seasons.map((season) => season.rates.length)]), [['PV', [1]]]);

      const page3 = await getDocuments({ pageOffset: 3, pageSize: 2 });
      eq(page3.total, 3);
      deq(page3.documents, []);
    });

    it('should skip root rows without limiting them when the projection has no paging and no page size is given', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).del('0.paging'), ADD_PARK_CHANGE_SET);

      const { documents, total } = await getDocuments({ pageOffset: 1 });
      eq(total, 3);
      deq(documents.map((document) => [document.code, document.seasons.length]), [['GA', 0], ['PV', 1]]);
    });

    it('should not cap the page size when the projection has no paging', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).del('0.paging'), ADD_PARK_CHANGE_SET);

      const { documents, total } = await getDocuments({ pageSize: 1000000 });
      eq(total, 3);
      deq(documents.map((document) => document.code), ['DC', 'GA', 'PV']);
    });

    it('should page root rows with all their nested entities', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_NESTED_PROJECTION, ADD_PARK_CHANGE_SET);

      const page1 = await getDocuments();
      eq(page1.total, 3);
      deq(page1.documents.map((document) => [document.code, document.seasons.map((season) => season.rates.length)]), [['DC', [2, 0, 2]], ['GA', []]]);

      const page2 = await getDocuments({ pageOffset: 2 });
      eq(page2.total, 3);
      deq(page2.documents.map((document) => [document.code, document.seasons.map((season) => season.rates.length)]), [['PV', [1]]]);

      const page3 = await getDocuments({ pageOffset: 3 });
      eq(page3.total, 3);
      deq(page3.documents, []);
    });

    it('should report a total of zero on every page when no root rows match', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_NESTED_PROJECTION, ADD_PARK_CHANGE_SET);

      const page1 = await getDocuments({ parameters: { code: 'XX' } });
      eq(page1.total, 0);
      deq(page1.documents, []);

      const page2 = await getDocuments({ parameters: { code: 'XX' }, pageOffset: 2 });
      eq(page2.total, 0);
      deq(page2.documents, []);
    });

    it('should filter root rows by parameters without filtering their nested entities', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_NESTED_PROJECTION, ADD_PARK_CHANGE_SET);

      const { documents, total } = await getDocuments({ parameters: { code: 'DC' } });
      eq(total, 1);
      deq(documents.map((document) => [document.code, document.seasons.map((season) => season.rates.length)]), [['DC', [2, 0, 2]]]);
    });

    it('should nest more than one entity', async (t) => {
      const nest = { seasons: { entity: 'season@1', on: { park_code: 'code' } }, guests: { entity: 'season@1', on: { park_code: 'code', type: 'name' } } };
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).set('0.nest', nest), ADD_PARK_CHANGE_SET);

      const { documents } = await getDocuments({ parameters: { code: 'DC' } });
      deq(Object.keys(documents[0]), ['code', 'name', 'seasons', 'guests']);
      eq(documents[0].seasons.length, 3);
      deq(documents[0].guests, []);
    });

    it('should nest child entities under every root row they join to', async (t) => {
      const nest = { seasons: { entity: 'season@1', on: { type: 'name' } } };
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).set('0.nest', nest), transform(ADD_PARK_CHANGE_SET).set('0.changes.0.data', [{ code: 'DC', name: 'Guests' }, { code: 'PV', name: 'Guests' }]));

      const { documents } = await getDocuments();
      deq(documents.map((document) => [document.code, document.seasons.map((season) => season.park_code)]), [['DC', ['DC', 'DC', 'PV']], ['PV', ['DC', 'DC', 'PV']]]);
    });

    it('should return nested and root values of the same type identically', async (t) => {
      const entities = transform(transform(ADD_PARK_ENTITIES).set('0.fields.opened', 'TIMESTAMP WITH TIME ZONE')).set('0.fields.deposit', { type: 'NUMERIC(10,2)', json: 'string' });
      const changeSet = transform(transform(ADD_PARK_CHANGE_SET).set('0.changes.0.data.0.opened', '2019-03-15T00:00:00Z')).set('0.changes.0.data.0.deposit', 120);
      await filby.applyYaml(t.name, entities, ADD_NESTED_PROJECTION, changeSet);

      const { documents: [park] } = await getDocuments({ parameters: { code: 'DC' } });
      ok(park.opened instanceof Date);
      ok(park.seasons[0].start instanceof Date);
      deq(park.opened, park.seasons[0].start);
      eq(park.deposit, '120.00');
      eq(park.seasons[0].rates[0].amount, '120.00');
    });

    it('should generate a function that returns flat rows', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_NESTED_PROJECTION, ADD_PARK_CHANGE_SET);

      const changeSetId = await getChangeSetId('2019 Parks');
      const { rows } = await filby.withTransaction((tx) => tx.query('SELECT * FROM get_parks_v1($1)', [changeSetId]));
      deq(Object.keys(rows[0]), ['code', 'name', 'fby_total']);
    });

    it('should return the rows and total of a projection declared with dependencies', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION, ADD_CHANGE_SET_1);

      const { documents, total } = await getCustomDocuments();
      eq(total, 3);
      deq(documents, [{ type: 'reduced', rate: '0.05' }, { type: 'standard', rate: '0.10' }, { type: 'zero', rate: '0' }]);
    });

    it('should page the rows of a projection declared with dependencies without a default or maximum when it has no paging', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION, setRates({ a: 0.1, b: 0.2, c: 0.3, d: 0.4, e: 0.5 }));

      const offsetOnly = await getCustomDocuments({ pageOffset: 3 });
      eq(offsetOnly.total, 5);
      deq(offsetOnly.documents.map(({ type }) => type), ['d', 'e']);

      const page = await getCustomDocuments({ pageOffset: 1, pageSize: 2 });
      eq(page.total, 5);
      deq(page.documents.map(({ type }) => type), ['b', 'c']);

      const uncapped = await getCustomDocuments({ pageSize: 1000000 });
      eq(uncapped.total, 5);
      deq(uncapped.documents.map(({ type }) => type), ['a', 'b', 'c', 'd', 'e']);

      const pastTheEnd = await getCustomDocuments({ pageOffset: 5, pageSize: 2 });
      eq(pastTheEnd.total, 5);
      deq(pastTheEnd.documents, []);
    });

    it('should page the rows of a projection declared with dependencies by its page size and maximum', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_PROJECTION).set('0.paging', { page_size: 2, page_max: 3 }), setRates({ a: 0.1, b: 0.2, c: 0.3, d: 0.4, e: 0.5 }));

      const defaulted = await getCustomDocuments();
      eq(defaulted.total, 5);
      deq(defaulted.documents.map(({ type }) => type), ['a', 'b']);

      const offset = await getCustomDocuments({ pageOffset: 2 });
      deq(offset.documents.map(({ type }) => type), ['c', 'd']);

      const capped = await getCustomDocuments({ pageOffset: 1, pageSize: 1000000 });
      eq(capped.total, 5);
      deq(capped.documents.map(({ type }) => type), ['b', 'c', 'd']);
    });

    it('should reject parameters for a projection declared with dependencies', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION, ADD_CHANGE_SET_1);

      await rejects(() => getCustomDocuments({ parameters: { type: 'standard' } }), (err) => {
        eq(err.message, "Projection 'VAT Rates v1' has no parameter 'type'; it has no parameters");
        return true;
      });
    });

    it('should reject documents for a projection declared with dependencies when its function does not exist', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION, ADD_CHANGE_SET_1);
      await filby.withTransaction((tx) => tx.query('DROP FUNCTION get_vat_rates_v1'));

      await rejects(() => getCustomDocuments(), (err) => {
        eq(err.message, "Function 'get_vat_rates_v1' does not exist");
        return true;
      });
    });

    it('should reject documents for a dropped projection', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION, ADD_CHANGE_SET_1, DROP_PROJECTION);
      const projection = { name: 'VAT Rates', version: 1, key: 'VAT Rates v1' };
      const changeSetId = await getChangeSetId('2020 VAT Rates');

      await rejects(() => filby.getDocuments(projection, changeSetId), (err) => {
        eq(err.message, "Projection 'VAT Rates v1' does not exist");
        return true;
      });
    });

    it('should reject documents for an unknown parameter', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_NESTED_PROJECTION, ADD_PARK_CHANGE_SET);

      await rejects(() => getDocuments({ parameters: { wombat: 'DC' } }), (err) => {
        eq(err.message, "Projection 'Parks v1' has no parameter 'wombat'; existing parameters are 'code'");
        return true;
      });
    });

    it('should derive the dependencies of nested entities at every depth', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_NESTED_PROJECTION, ADD_PARK_CHANGE_SET, ADD_SEASON_CHANGE_SET, ADD_RATE_CHANGE_SET);

      const projection = await filby.getProjection('Parks', 1);
      const changeLog = await filby.getChangeLog(projection);
      deq(changeLog.map((changeSet) => changeSet.description), ['2019 Parks', '2020 Seasons', '2020 Rates']);
    });

    it('should notify hooks of a change set for an entity nested at any depth', async (t) => {
      const hook = transform(transform(ADD_HOOK_CHANGE_SET_PROJECTION).set('0.name', 'sns/add-change-set/parks-v1')).set('0.projection', 'Parks');
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_NESTED_PROJECTION, hook, ADD_RATE_CHANGE_SET);

      const { rows: notifications } = await filby.withTransaction((tx) => tx.query('SELECT h.name AS hook, n.event, n.projection_name, n.projection_version FROM fby_notification n INNER JOIN fby_hook h ON h.id = n.hook_id'));
      deq(notifications, [{ hook: 'sns/add-change-set/parks-v1', event: 'ADD_CHANGE_SET', projection_name: 'Parks', projection_version: 1 }]);
    });

    it('should record the nested entities with their parents', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_NESTED_PROJECTION);

      const { rows: nests } = await filby.withTransaction((tx) => tx.query(`
        SELECT n.position, n.name, p.name AS parent, e.name AS entity, e.version
        FROM fby_projection_nest n
        INNER JOIN fby_entity e ON e.id = n.entity_id
        LEFT JOIN fby_projection_nest p ON p.id = n.parent_nest_id
        ORDER BY n.id
      `));
      deq(nests, [
        { position: 1, name: 'seasons', parent: null, entity: 'season', version: 1 },
        { position: 1, name: 'rates', parent: 'seasons', entity: 'rate', version: 1 },
      ]);

      const { rows: joins } = await filby.withTransaction((tx) => tx.query(`
        SELECT n.name, o.position, o.field, o.parent_field
        FROM fby_projection_nest_on o
        INNER JOIN fby_projection_nest n ON n.id = o.nest_id
        ORDER BY n.id, o.position
      `));
      deq(joins, [
        { name: 'seasons', position: 1, field: 'park_code', parent_field: 'code' },
        { name: 'rates', position: 1, field: 'park_code', parent_field: 'park_code' },
        { name: 'rates', position: 2, field: 'season_type', parent_field: 'type' },
      ]);

      const { rows: order } = await filby.withTransaction((tx) => tx.query(`
        SELECT n.name, o.position, o.field, o.direction, o.nulls
        FROM fby_projection_nest_order o
        INNER JOIN fby_projection_nest n ON n.id = o.nest_id
        ORDER BY n.id, o.position
      `));
      deq(order, [
        { name: 'seasons', position: 1, field: 'start', direction: 'DESC', nulls: null },
        { name: 'seasons', position: 2, field: 'type', direction: 'ASC', nulls: null },
        { name: 'rates', position: 1, field: 'band', direction: 'ASC', nulls: null },
      ]);
    });

    it('should canonicalise nest names and fields', async (t) => {
      const nest = { 'Park Seasons': { entity: 'season@1', on: { 'Park Code': 'Code' }, order: [{ field: 'Start' }] } };
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).set('0.nest', nest), ADD_PARK_CHANGE_SET);

      const { documents } = await getDocuments({ parameters: { code: 'DC' } });
      deq(documents[0].park_seasons.map((season) => season.start.toISOString()), ['2019-02-01T00:00:00.000Z', '2019-03-01T00:00:00.000Z', '2019-03-15T00:00:00.000Z']);
    });

    it('should require root to use nest', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_PROJECTION).set('0.nest', { seasons: { entity: 'season@1', on: { park_code: 'code' } } })), (err) => {
        eq(err.message, "Projection 'VAT Rates' must specify 'root' to use 'nest'");
        return true;
      });
    });

    it('should require the nested entity to exist', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).set('0.nest.seasons.entity', 'Season@2')), (err) => {
        eq(err.message, "Projection 'Parks v1' references a non existent entity 'Season v2'; existing entities are 'park v1', 'rate v1', 'season v1'");
        return true;
      });
    });

    it('should reject a nest join on a field the nested entity does not have', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).set('0.nest.seasons.on', { wombat: 'code' })), (err) => {
        eq(err.message, "Projection 'Parks v1' nest 'seasons' joins on a non existent field 'wombat' of entity 'season v1'; existing fields are 'park_code', 'type', 'start', 'end'");
        return true;
      });
    });

    it('should reject a nest join on a field the root entity does not have', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).set('0.nest.seasons.on', { park_code: 'wombat' })), (err) => {
        eq(err.message, "Projection 'Parks v1' nest 'seasons' joins on a non existent field 'wombat' of entity 'park v1'; existing fields are 'code', 'name'");
        return true;
      });
    });

    it('should reject a nest order on a field the nested entity does not have', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).set('0.nest.seasons.order', [{ field: 'wombat' }])), (err) => {
        eq(err.message, "Projection 'Parks v1' nest 'seasons' orders by a non existent field 'wombat' of entity 'season v1'; existing fields are 'park_code', 'type', 'start', 'end'");
        return true;
      });
    });

    it('should reject a nest with the same name as a root field', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).set('0.nest', { Name: { entity: 'season@1', on: { park_code: 'code' } } })), (err) => {
        eq(err.message, "Projection 'Parks v1' nest 'Name' has the same name as the field 'name' of entity 'park v1', because both become 'name'");
        return true;
      });
    });

    it('should reject a nest with a reserved name', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).set('0.nest', { fby_total: { entity: 'season@1', on: { park_code: 'code' } } })), (err) => {
        eq(err.message, "Projection 'Parks v1' nest 'fby_total' uses a reserved name");
        return true;
      });
    });

    it('should reject a nest whose canonical name begins with fby_', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).set('0.nest', { 'FBY Seasons': { entity: 'season@1', on: { park_code: 'code' } } })), (err) => {
        eq(err.message, "Projection 'Parks v1' nest 'FBY Seasons' uses a reserved name");
        return true;
      });
    });

    it('should reject a lookup whose canonical name begins with fby_', async (t) => {
      const lookup = { 'Fby Operator': { entity: 'operator@1', on: { code: 'operator_code' } } };
      await rejects(() => filby.applyYaml(t.name, ADD_OPERATED_PARK_ENTITIES, ADD_OPERATOR_ENTITY, transform(ADD_NESTED_PROJECTION).set('0.lookup', lookup)), (err) => {
        eq(err.message, "Projection 'Parks v1' lookup 'Fby Operator' uses a reserved name");
        return true;
      });
    });

    it('should reject nests with the same canonical name', async (t) => {
      const nest = { Seasons: { entity: 'season@1', on: { park_code: 'code' } }, seasons: { entity: 'season@1', on: { park_code: 'code' } } };
      await rejects(() => filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).set('0.nest', nest)), (err) => {
        eq(err.message, "Projection 'Parks v1' cannot declare both 'Seasons' and 'seasons', because both become 'seasons'");
        return true;
      });

      const { rows: projections } = await filby.withTransaction((tx) => tx.query('SELECT * FROM fby_projection'));
      eq(projections.length, 0);
    });

    it('should require a nested entity to exist at any depth', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).set('0.nest.seasons.nest.rates.entity', 'Rate@2')), (err) => {
        eq(err.message, "Projection 'Parks v1' references a non existent entity 'Rate v2'; existing entities are 'park v1', 'rate v1', 'season v1'");
        return true;
      });
    });

    it('should reject a nested nest join on a field the nested entity does not have', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).set('0.nest.seasons.nest.rates.on', { wombat: 'type' })), (err) => {
        eq(err.message, "Projection 'Parks v1' nest 'seasons.rates' joins on a non existent field 'wombat' of entity 'rate v1'; existing fields are 'park_code', 'season_type', 'band', 'amount'");
        return true;
      });
    });

    it('should reject a nested nest join on a field the parent entity does not have', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).set('0.nest.seasons.nest.rates.on', { park_code: 'code' })), (err) => {
        eq(err.message, "Projection 'Parks v1' nest 'seasons.rates' joins on a non existent field 'code' of entity 'season v1'; existing fields are 'park_code', 'type', 'start', 'end'");
        return true;
      });
    });

    it('should reject a nest join on fields of different types', async (t) => {
      const entities = transform(transform(ADD_PARK_ENTITIES).set('0.fields.code', 'INTEGER')).set('1.fields.park_code', { type: 'BIGINT', json: 'string' });
      await rejects(() => filby.applyYaml(t.name, entities, transform(ADD_NESTED_PROJECTION).set('0.nest', { seasons: { entity: 'season@1', on: { park_code: 'code' } } })), (err) => {
        eq(err.message, "Projection 'Parks v1' nest 'seasons' joins field 'code' of entity 'park v1' (integer) to field 'park_code' of entity 'season v1' (bigint), which have different types");
        return true;
      });
    });

    it('should reject a nested nest join on fields of different types', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_PARK_ENTITIES).set('2.fields.park_code', 'INTEGER'), ADD_NESTED_PROJECTION), (err) => {
        eq(err.message, "Projection 'Parks v1' nest 'seasons.rates' joins field 'park_code' of entity 'season v1' (text) to field 'park_code' of entity 'rate v1' (integer), which have different types");
        return true;
      });
    });

    it('should join on fields whose types differ only in their modifiers', async (t) => {
      const entities = transform(transform(ADD_PARK_ENTITIES).set('0.fields.code', 'VARCHAR(10)')).set('1.fields.park_code', 'VARCHAR(20)');
      await filby.applyYaml(t.name, entities, transform(ADD_NESTED_PROJECTION).set('0.nest', { seasons: { entity: 'season@1', on: { park_code: 'code' } } }), ADD_PARK_CHANGE_SET);

      const { documents: [park] } = await getDocuments({ parameters: { code: 'DC' } });
      eq(park.seasons.length, 3);
    });

    it('should join on enum fields of the same enum', async (t) => {
      const seasonType = transform(transform(ADD_ENUM).set('0.name', 'season_type')).set('0.values', ['Owners', 'Guests']);
      const entities = transform(transform(ADD_PARK_ENTITIES).set('1.fields.type', 'season_type')).set('2.fields.season_type', 'season_type');
      await filby.applyYaml(t.name, seasonType, entities, ADD_NESTED_PROJECTION, ADD_PARK_CHANGE_SET);

      const { documents: [park] } = await getDocuments({ parameters: { code: 'DC' } });
      deq(park.seasons.map((season) => season.rates.length), [2, 0, 2]);
    });

    it('should reject a nested nest order on a field the nested entity does not have', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).set('0.nest.seasons.nest.rates.order', [{ field: 'wombat' }])), (err) => {
        eq(err.message, "Projection 'Parks v1' nest 'seasons.rates' orders by a non existent field 'wombat' of entity 'rate v1'; existing fields are 'park_code', 'season_type', 'band', 'amount'");
        return true;
      });
    });

    it('should reject a nested nest with the same name as a parent field', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).set('0.nest.seasons.nest', { Type: { entity: 'rate@1', on: { park_code: 'park_code' } } })), (err) => {
        eq(err.message, "Projection 'Parks v1' nest 'seasons.Type' has the same name as the field 'type' of entity 'season v1', because both become 'type'");
        return true;
      });
    });

    it('should reject a nested nest with a reserved name', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).set('0.nest.seasons.nest', { fby_total: { entity: 'rate@1', on: { park_code: 'park_code' } } })), (err) => {
        eq(err.message, "Projection 'Parks v1' nest 'seasons.fby_total' uses a reserved name");
        return true;
      });
    });

    it('should reject a nested nest whose canonical name begins with fby_', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).set('0.nest.seasons.nest', { fby_rates: { entity: 'rate@1', on: { park_code: 'park_code' } } })), (err) => {
        eq(err.message, "Projection 'Parks v1' nest 'seasons.fby_rates' uses a reserved name");
        return true;
      });
    });

    it('should reject a nested lookup whose canonical name begins with fby_', async (t) => {
      const lookup = { 'Fby Park': { entity: 'park@1', on: { code: 'park_code' } } };
      await rejects(() => filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).set('0.nest.seasons.lookup', lookup)), (err) => {
        eq(err.message, "Projection 'Parks v1' lookup 'seasons.Fby Park' uses a reserved name");
        return true;
      });
    });

    it('should reject nested nests with the same canonical name under the same parent', async (t) => {
      const nest = { Rates: { entity: 'rate@1', on: { park_code: 'park_code' } }, rates: { entity: 'rate@1', on: { park_code: 'park_code' } } };
      await rejects(() => filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).set('0.nest.seasons.nest', nest)), (err) => {
        eq(err.message, "Projection 'Parks v1' cannot declare both 'seasons.Rates' and 'seasons.rates', because both become 'rates'");
        return true;
      });

      const { rows: projections } = await filby.withTransaction((tx) => tx.query('SELECT * FROM fby_projection'));
      eq(projections.length, 0);
    });

    it('should allow nests with the same name under different parents', async (t) => {
      const nest = { seasons: { entity: 'season@1', on: { park_code: 'code' }, nest: { rates: { entity: 'rate@1', on: { park_code: 'park_code', season_type: 'type' } } } }, rates: { entity: 'rate@1', on: { park_code: 'code' } } };
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).set('0.nest', nest), ADD_PARK_CHANGE_SET);

      const { documents: [park] } = await getDocuments({ parameters: { code: 'DC' } });
      deq(Object.keys(park), ['code', 'name', 'seasons', 'rates']);
      eq(park.rates.length, 2);
      deq(park.seasons.map((season) => season.rates.length), [2, 2, 0]);
    });

    it('should require nested nest entries to have an entity and a join', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_NESTED_PROJECTION).del('0.nest.seasons.nest.rates.entity')), (err) => {
        eq(err.message, "001.should-require-nested-nest-entries-to-have-an-entity-and-a-join.yaml: /0/nest/seasons/nest/rates must have required property 'entity'");
        return true;
      });

      await rejects(() => filby.applyYaml(t.name, transform(ADD_NESTED_PROJECTION).set('0.nest.seasons.nest.rates.on', {})), (err) => {
        eq(err.message, '001.should-require-nested-nest-entries-to-have-an-entity-and-a-join.yaml: /0/nest/seasons/nest/rates/on must NOT have fewer than 1 properties');
        return true;
      });

      await rejects(() => filby.applyYaml(t.name, transform(ADD_NESTED_PROJECTION).merge('0.nest.seasons.nest.rates', { wombat: 1 })), (err) => {
        eq(err.message, "001.should-require-nested-nest-entries-to-have-an-entity-and-a-join.yaml: /0/nest/seasons/nest/rates must NOT have additional property 'wombat'");
        return true;
      });
    });

    it('should require nest entries to have an entity', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_NESTED_PROJECTION).del('0.nest.seasons.entity')), (err) => {
        eq(err.message, "001.should-require-nest-entries-to-have-an-entity.yaml: /0/nest/seasons must have required property 'entity'");
        return true;
      });
    });

    it('should require nest entity to name a version', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_NESTED_PROJECTION).set('0.nest.seasons.entity', 'season')), (err) => {
        eq(err.message, '001.should-require-nest-entity-to-name-a-version.yaml: /0/nest/seasons/entity must match pattern "@[0-9]+$"');
        return true;
      });
    });

    it('should require nest entries to have a join', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_NESTED_PROJECTION).del('0.nest.seasons.on')), (err) => {
        eq(err.message, "001.should-require-nest-entries-to-have-a-join.yaml: /0/nest/seasons must have required property 'on'");
        return true;
      });

      await rejects(() => filby.applyYaml(t.name, transform(ADD_NESTED_PROJECTION).set('0.nest.seasons.on', {})), (err) => {
        eq(err.message, '001.should-require-nest-entries-to-have-a-join.yaml: /0/nest/seasons/on must NOT have fewer than 1 properties');
        return true;
      });
    });

    it('should require nest join fields to be strings', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_NESTED_PROJECTION).set('0.nest.seasons.on', { park_code: 1 })), (err) => {
        eq(err.message, "001.should-require-nest-join-fields-to-be-strings.yaml: /0/nest/seasons/on/park_code must be of type 'string'");
        return true;
      });
    });

    it('should require nest order items to be objects', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_NESTED_PROJECTION).set('0.nest.seasons.order', ['start'])), (err) => {
        eq(err.message, "001.should-require-nest-order-items-to-be-objects.yaml: /0/nest/seasons/order/0 must be of type 'object'");
        return true;
      });
    });

    it('should forbid additional properties in nest entries', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_NESTED_PROJECTION).merge('0.nest.seasons', { wombat: 1 })), (err) => {
        eq(err.message, "001.should-forbid-additional-properties-in-nest-entries.yaml: /0/nest/seasons must NOT have additional property 'wombat'");
        return true;
      });
    });

    const ADD_OPERATED_PARK_ENTITIES = transform(ADD_PARK_ENTITIES).set('0.fields.operator_code', 'TEXT');
    const ADD_OPERATED_PARK_CHANGE_SET = transform(ADD_PARK_CHANGE_SET).set('0.changes.0.data', [{ code: 'DC', name: 'Devon Cliffs', operator_code: 'HAV' }, { code: 'PV', name: 'Primrose Valley', operator_code: 'HAV' }, { code: 'GA', name: 'Greenacres', operator_code: 'PKD' }]);

    it('should look up a single document on the root', async (t) => {
      const lookup = { operator: { entity: 'operator@1', on: { code: 'operator_code' } } };
      await filby.applyYaml(t.name, ADD_OPERATED_PARK_ENTITIES, ADD_OPERATOR_ENTITY, transform(ADD_NESTED_PROJECTION).set('0.lookup', lookup), ADD_OPERATED_PARK_CHANGE_SET, ADD_OPERATOR_CHANGE_SET);

      const { documents } = await getDocuments({ pageSize: 3 }, '2020 Operators');
      deq(Object.keys(documents[0]), ['code', 'name', 'operator_code', 'seasons', 'operator']);
      deq(documents.map(({ code, operator }) => [code, operator]), [['DC', { name: 'Haven' }], ['GA', { name: 'Parkdean' }], ['PV', { name: 'Haven' }]]);
    });

    it('should look up a single document on each paged root row when the projection has no paging', async (t) => {
      const lookup = { operator: { entity: 'operator@1', on: { code: 'operator_code' } } };
      await filby.applyYaml(t.name, ADD_OPERATED_PARK_ENTITIES, ADD_OPERATOR_ENTITY, transform(transform(ADD_NESTED_PROJECTION).set('0.lookup', lookup)).del('0.paging'), ADD_OPERATED_PARK_CHANGE_SET, ADD_OPERATOR_CHANGE_SET);

      const { documents, total } = await getDocuments({ pageOffset: 1, pageSize: 1 }, '2020 Operators');
      eq(total, 3);
      deq(documents.map(({ code, operator }) => [code, operator]), [['GA', { name: 'Parkdean' }]]);
    });

    it('should look up a single document on a nest', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).set('0.nest.seasons.lookup', { park: { entity: 'park@1', on: { code: 'park_code' } } }), ADD_PARK_CHANGE_SET);

      const { documents: [park] } = await getDocuments({ parameters: { code: 'DC' } });
      deq(Object.keys(park.seasons[0]), ['type', 'start', 'end', 'rates', 'park']);
      deq(park.seasons.map((season) => season.park), [{ name: 'Devon Cliffs' }, { name: 'Devon Cliffs' }, { name: 'Devon Cliffs' }]);
      deq(park.seasons.map((season) => season.rates.length), [2, 0, 2]);
    });

    it('should look up a single document on a nest within a nest', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).set('0.nest.seasons.nest.rates.lookup', { park: { entity: 'park@1', on: { code: 'park_code' } } }), ADD_PARK_CHANGE_SET);

      const { documents: [park] } = await getDocuments({ parameters: { code: 'DC' } });
      deq(park.seasons[0].rates, [{ band: 'A', amount: '120.00', park: { name: 'Devon Cliffs' } }, { band: 'B', amount: '80.00', park: { name: 'Devon Cliffs' } }]);
    });

    it('should look up null when no document exists at the change set', async (t) => {
      const lookup = { operator: { entity: 'operator@1', on: { code: 'operator_code' } } };
      await filby.applyYaml(t.name, ADD_OPERATED_PARK_ENTITIES, ADD_OPERATOR_ENTITY, transform(ADD_NESTED_PROJECTION).set('0.lookup', lookup), ADD_OPERATED_PARK_CHANGE_SET, ADD_OPERATOR_CHANGE_SET);

      const before = await getDocuments({ pageSize: 3 }, '2019 Parks');
      deq(before.documents.map(({ code, operator }) => [code, operator]), [['DC', null], ['GA', null], ['PV', null]]);

      const after = await getDocuments({ pageSize: 3 }, '2020 Operators');
      deq(after.documents.map(({ code, operator }) => [code, operator]), [['DC', { name: 'Haven' }], ['GA', { name: 'Parkdean' }], ['PV', { name: 'Haven' }]]);
    });

    it('should look up a single document on a lookup', async (t) => {
      const lookup = { park: { entity: 'park@1', on: { code: 'park_code' }, lookup: { operator: { entity: 'operator@1', on: { code: 'operator_code' } } } } };
      await filby.applyYaml(t.name, ADD_OPERATED_PARK_ENTITIES, ADD_OPERATOR_ENTITY, transform(ADD_NESTED_PROJECTION).set('0.nest.seasons.lookup', lookup), ADD_OPERATED_PARK_CHANGE_SET, ADD_OPERATOR_CHANGE_SET);

      const { documents } = await getDocuments({ pageSize: 3 }, '2020 Operators');
      deq(documents.map(({ seasons }) => seasons.map((season) => season.park)), [
        [{ name: 'Devon Cliffs', operator_code: 'HAV', operator: { name: 'Haven' } }, { name: 'Devon Cliffs', operator_code: 'HAV', operator: { name: 'Haven' } }, { name: 'Devon Cliffs', operator_code: 'HAV', operator: { name: 'Haven' } }],
        [],
        [{ name: 'Primrose Valley', operator_code: 'HAV', operator: { name: 'Haven' } }],
      ]);
    });

    it('should nest documents under a lookup, for every document that looks up the same one', async (t) => {
      const lookup = { operator: { entity: 'operator@1', on: { code: 'operator_code' }, nest: { parks: { entity: 'park@1', on: { operator_code: 'code' }, order: [{ field: 'name', direction: 'DESC' }] } } } };
      await filby.applyYaml(t.name, ADD_OPERATED_PARK_ENTITIES, ADD_OPERATOR_ENTITY, transform(ADD_NESTED_PROJECTION).set('0.lookup', lookup), ADD_OPERATED_PARK_CHANGE_SET, ADD_OPERATOR_CHANGE_SET);

      const { documents } = await getDocuments({ pageSize: 3 }, '2020 Operators');
      const haven = { name: 'Haven', parks: [{ code: 'PV', name: 'Primrose Valley' }, { code: 'DC', name: 'Devon Cliffs' }] };
      deq(documents.map(({ code, operator }) => [code, operator]), [['DC', haven], ['GA', { name: 'Parkdean', parks: [{ code: 'GA', name: 'Greenacres' }] }], ['PV', haven]]);
    });

    it('should look up null on a lookup that finds a document, and nothing beneath one that does not', async (t) => {
      const operator = { entity: 'operator@1', on: { code: 'operator_code' }, nest: { parks: { entity: 'park@1', on: { operator_code: 'code' } } } };
      const projection = transform(transform(ADD_NESTED_PROJECTION).set('0.lookup', { operator })).set('0.nest.seasons.lookup', { park: { entity: 'park@1', on: { code: 'park_code' }, lookup: { operator: { entity: 'operator@1', on: { code: 'operator_code' } } } } });
      await filby.applyYaml(t.name, ADD_OPERATED_PARK_ENTITIES, ADD_OPERATOR_ENTITY, projection, ADD_OPERATED_PARK_CHANGE_SET, ADD_OPERATOR_CHANGE_SET);

      const { documents: [park] } = await getDocuments({ parameters: { code: 'PV' } }, '2019 Parks');
      eq(park.operator, null);
      deq(park.seasons.map((season) => season.park), [{ name: 'Primrose Valley', operator_code: 'HAV', operator: null }]);
    });

    it('should carry a lookup whose only content is its nests and lookups', async (t) => {
      const lookup = { park: { entity: 'park@1', on: { code: 'park_code' }, fields: [], lookup: { operator: { entity: 'operator@1', on: { code: 'operator_code' } } }, nest: { rates: { entity: 'rate@1', on: { park_code: 'code' }, fields: ['band'] } } } };
      await filby.applyYaml(t.name, ADD_OPERATED_PARK_ENTITIES, ADD_OPERATOR_ENTITY, transform(ADD_NESTED_PROJECTION).set('0.nest.seasons.lookup', lookup), ADD_OPERATED_PARK_CHANGE_SET, ADD_OPERATOR_CHANGE_SET);

      const { documents: [park] } = await getDocuments({ parameters: { code: 'PV' } }, '2020 Operators');
      deq(park.seasons.map((season) => season.park), [{ rates: [{ band: 'A' }], operator: { name: 'Haven' } }]);
    });

    it('should filter by a parameter path through a lookup to a lookup or a nest', async (t) => {
      const operator = { entity: 'operator@1', on: { code: 'operator_code' }, nest: { parks: { entity: 'park@1', on: { operator_code: 'code' } } } };
      const park = { entity: 'park@1', on: { code: 'park_code' }, lookup: { operator: { entity: 'operator@1', on: { code: 'operator_code' } } } };
      const parameters = { season_operator: { field: 'seasons.park.operator.name' }, sibling: { field: 'operator.parks.name' } };
      const projection = transform(transform(transform(ADD_NESTED_PROJECTION).set('0.lookup', { operator })).set('0.nest.seasons.lookup', { park })).set('0.parameters', parameters);
      await filby.applyYaml(t.name, ADD_OPERATED_PARK_ENTITIES, ADD_OPERATOR_ENTITY, projection, ADD_OPERATED_PARK_CHANGE_SET, ADD_OPERATOR_CHANGE_SET);

      const seasonal = await getDocuments({ pageSize: 3, parameters: { season_operator: 'Haven' } }, '2020 Operators');
      deq(seasonal.documents.map(({ code }) => code), ['DC', 'PV']);

      const unmatched = await getDocuments({ pageSize: 3, parameters: { season_operator: 'Parkdean' } }, '2020 Operators');
      deq(unmatched.documents, []);

      const siblings = await getDocuments({ pageSize: 3, parameters: { sibling: 'Devon Cliffs' } }, '2020 Operators');
      deq(siblings.documents.map(({ code }) => code), ['DC', 'PV']);
    });

    it('should derive the dependencies of entities beneath a lookup', async (t) => {
      const lookup = { park: { entity: 'park@1', on: { code: 'park_code' }, lookup: { operator: { entity: 'operator@1', on: { code: 'operator_code' } } } } };
      await filby.applyYaml(t.name, ADD_OPERATED_PARK_ENTITIES, ADD_OPERATOR_ENTITY, transform(ADD_NESTED_PROJECTION).set('0.nest.seasons.lookup', lookup), ADD_OPERATED_PARK_CHANGE_SET, ADD_OPERATOR_CHANGE_SET);

      const projection = await filby.getProjection('Parks', 1);
      const changeLog = await filby.getChangeLog(projection);
      deq(changeLog.map((changeSet) => changeSet.description), ['2019 Parks', '2020 Operators']);
    });

    it('should name a nest or lookup beneath a lookup by its path', async (t) => {
      const lookup = { park: { entity: 'park@1', on: { code: 'park_code' }, lookup: { operator: { entity: 'operator@1', on: { name: 'operator_code' } } } } };
      await rejects(() => filby.applyYaml(t.name, ADD_OPERATED_PARK_ENTITIES, ADD_OPERATOR_ENTITY, transform(ADD_NESTED_PROJECTION).set('0.nest.seasons.lookup', lookup)), (err) => {
        eq(err.message, "Projection 'Parks v1' lookup 'seasons.park.operator' does not join on the whole key of entity 'operator v1'; missing key fields are 'code'");
        return true;
      });

      const clash = { park: { entity: 'park@1', on: { code: 'park_code' }, fields: ['name'], nest: { name: { entity: 'rate@1', on: { park_code: 'code' } } } } };
      await rejects(() => filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).set('0.nest.seasons.lookup', clash)), (err) => {
        eq(err.message, "Projection 'Parks v1' lookup 'seasons.park' carries more than one property named 'name'");
        return true;
      });
    });

    it('should canonicalise lookup names and fields', async (t) => {
      const lookup = { Operator: { entity: 'operator@1', on: { Code: 'Operator Code' } } };
      await filby.applyYaml(t.name, ADD_OPERATED_PARK_ENTITIES, ADD_OPERATOR_ENTITY, transform(ADD_NESTED_PROJECTION).set('0.lookup', lookup), ADD_OPERATED_PARK_CHANGE_SET, ADD_OPERATOR_CHANGE_SET);

      const { documents: [park] } = await getDocuments({ parameters: { code: 'DC' } }, '2020 Operators');
      deq(park.operator, { name: 'Haven' });
    });

    it('should derive the dependencies of looked up entities', async (t) => {
      const lookup = { operator: { entity: 'operator@1', on: { code: 'operator_code' } } };
      await filby.applyYaml(t.name, ADD_OPERATED_PARK_ENTITIES, ADD_OPERATOR_ENTITY, transform(ADD_NESTED_PROJECTION).set('0.lookup', lookup), ADD_OPERATED_PARK_CHANGE_SET, ADD_OPERATOR_CHANGE_SET);

      const projection = await filby.getProjection('Parks', 1);
      const changeLog = await filby.getChangeLog(projection);
      deq(changeLog.map((changeSet) => changeSet.description), ['2019 Parks', '2020 Operators']);
    });

    it('should require a lookup to join on the whole key of the looked up entity', async (t) => {
      const lookup = { season: { entity: 'season@1', on: { park_code: 'park_code', type: 'season_type' } } };
      await rejects(() => filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).set('0.nest.seasons.nest.rates.lookup', lookup)), (err) => {
        eq(err.message, "Projection 'Parks v1' lookup 'seasons.rates.season' does not join on the whole key of entity 'season v1'; missing key fields are 'start'");
        return true;
      });
    });

    it('should reject a lookup join on a field the looked up entity does not have', async (t) => {
      const lookup = { operator: { entity: 'operator@1', on: { wombat: 'operator_code' } } };
      await rejects(() => filby.applyYaml(t.name, ADD_OPERATED_PARK_ENTITIES, ADD_OPERATOR_ENTITY, transform(ADD_NESTED_PROJECTION).set('0.lookup', lookup)), (err) => {
        eq(err.message, "Projection 'Parks v1' lookup 'operator' joins on a non existent field 'wombat' of entity 'operator v1'; existing fields are 'code', 'name'");
        return true;
      });
    });

    it('should reject a lookup join on comparable fields of different types', async (t) => {
      const lookup = { operator: { entity: 'operator@1', on: { code: 'operator_code' } } };
      const entities = transform(ADD_PARK_ENTITIES).set('0.fields.operator_code', 'INTEGER');
      await rejects(() => filby.applyYaml(t.name, entities, transform(ADD_OPERATOR_ENTITY).set('0.fields.code', { type: 'NUMERIC', json: 'string' }), transform(ADD_NESTED_PROJECTION).set('0.lookup', lookup)), (err) => {
        eq(err.message, "Projection 'Parks v1' lookup 'operator' joins field 'operator_code' of entity 'park v1' (integer) to field 'code' of entity 'operator v1' (numeric), which have different types");
        return true;
      });
    });

    it('should reject a lookup join on incomparable fields of different types', async (t) => {
      const lookup = { operator: { entity: 'operator@1', on: { code: 'operator_code' } } };
      await rejects(() => filby.applyYaml(t.name, ADD_OPERATED_PARK_ENTITIES, transform(ADD_OPERATOR_ENTITY).set('0.fields.code', 'INTEGER'), transform(ADD_NESTED_PROJECTION).set('0.lookup', lookup)), (err) => {
        eq(err.message, "Projection 'Parks v1' lookup 'operator' joins field 'operator_code' of entity 'park v1' (text) to field 'code' of entity 'operator v1' (integer), which have different types");
        return true;
      });
    });

    it('should reject a lookup with the same name as a nest', async (t) => {
      const lookup = { Seasons: { entity: 'park@1', on: { code: 'code' } } };
      await rejects(() => filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).set('0.lookup', lookup)), (err) => {
        eq(err.message, "Projection 'Parks v1' cannot declare both 'seasons' and 'Seasons', because both become 'seasons'");
        return true;
      });

      await rejects(() => filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).set('0.lookup', { seasons: { entity: 'park@1', on: { code: 'code' } } })), (err) => {
        eq(err.message, "Projection 'Parks v1' declares 'seasons' more than once");
        return true;
      });

      const { rows: projections } = await filby.withTransaction((tx) => tx.query('SELECT * FROM fby_projection'));
      eq(projections.length, 0);
    });

    it('should require root to use lookup', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_PROJECTION).set('0.lookup', { operator: { entity: 'operator@1', on: { code: 'operator_code' } } })), (err) => {
        eq(err.message, "Projection 'VAT Rates' must specify 'root' to use 'lookup'");
        return true;
      });
    });

    it('should forbid order in lookup entries', async (t) => {
      const lookup = { operator: { entity: 'operator@1', on: { code: 'operator_code' }, order: [{ field: 'name' }] } };

      await rejects(() => filby.applyYaml(t.name, transform(ADD_NESTED_PROJECTION).set('0.lookup', lookup)), (err) => {
        eq(err.message, "001.should-forbid-order-in-lookup-entries.yaml: /0/lookup/operator must NOT have additional property 'order'");
        return true;
      });

      await rejects(() => filby.applyYaml(t.name, transform(ADD_NESTED_PROJECTION).set('0.nest.seasons.lookup', { park: { entity: 'park@1', on: { code: 'park_code' }, lookup } })), (err) => {
        eq(err.message, "001.should-forbid-order-in-lookup-entries.yaml: /0/nest/seasons/lookup/park/lookup/operator must NOT have additional property 'order'");
        return true;
      });
    });

    it('should carry the selected root fields in the selected order', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).set('0.fields', ['name', 'code']), ADD_PARK_CHANGE_SET);

      const { documents, total } = await getDocuments({ pageSize: 3 });
      eq(total, 3);
      deq(documents.map((document) => Object.keys(document)), [['name', 'code', 'seasons'], ['name', 'code', 'seasons'], ['name', 'code', 'seasons']]);
      deq(documents.map(({ code, seasons }) => [code, seasons.map((season) => season.rates.length)]), [['DC', [2, 0, 2]], ['GA', []], ['PV', [1]]]);
    });

    it('should carry the selected nest fields in the selected order', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).set('0.nest.seasons.fields', ['end', 'type']), ADD_PARK_CHANGE_SET);

      const { documents: [park] } = await getDocuments({ parameters: { code: 'DC' } });
      deq(park.seasons, [
        { end: new Date('2019-11-15T00:00:00Z'), type: 'Guests', rates: [{ band: 'A', amount: '120.00' }, { band: 'B', amount: '80.00' }] },
        { end: new Date('2019-11-30T00:00:00Z'), type: 'Owners', rates: [] },
        { end: new Date('2019-02-28T00:00:00Z'), type: 'Guests', rates: [{ band: 'A', amount: '120.00' }, { band: 'B', amount: '80.00' }] },
      ]);
    });

    it('should carry the selected lookup fields in the selected order', async (t) => {
      const lookup = { operator: { entity: 'operator@1', on: { code: 'operator_code' }, fields: ['name', 'code'] } };
      await filby.applyYaml(t.name, ADD_OPERATED_PARK_ENTITIES, ADD_OPERATOR_ENTITY, transform(ADD_NESTED_PROJECTION).set('0.lookup', lookup), ADD_OPERATED_PARK_CHANGE_SET, ADD_OPERATOR_CHANGE_SET);

      const { documents } = await getDocuments({ pageSize: 3 }, '2020 Operators');
      deq(documents.map(({ code, operator }) => [code, operator]), [['DC', { name: 'Haven', code: 'HAV' }], ['GA', { name: 'Parkdean', code: 'PKD' }], ['PV', { name: 'Haven', code: 'HAV' }]]);
    });

    it('should carry a link row whose only content is its lookup', async (t) => {
      const seasons = { entity: 'season@1', on: { park_code: 'code' }, fields: [], lookup: { park: { entity: 'park@1', on: { code: 'park_code' }, fields: ['code', 'name'] } } };
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).set('0.nest.seasons', seasons), ADD_PARK_CHANGE_SET);

      const { documents: [park] } = await getDocuments({ parameters: { code: 'DC' } });
      deq(park.seasons, [{ park: { code: 'DC', name: 'Devon Cliffs' } }, { park: { code: 'DC', name: 'Devon Cliffs' } }, { park: { code: 'DC', name: 'Devon Cliffs' } }]);
    });

    it('should join on a nest field that is not selected without carrying it', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).set('0.nest.seasons.fields', ['type']), ADD_PARK_CHANGE_SET);

      const { documents } = await getDocuments({ pageSize: 3 });
      deq(documents.map(({ code, seasons }) => [code, seasons.map(({ type, rates }) => [type, rates.length])]), [['DC', [['Guests', 2], ['Owners', 0], ['Guests', 2]]], ['GA', []], ['PV', [['Guests', 1]]]]);
      deq(Object.keys(documents[0].seasons[0]), ['type', 'rates']);
    });

    it('should join on a root field that is not selected without carrying it', async (t) => {
      const lookup = { operator: { entity: 'operator@1', on: { code: 'operator_code' } } };
      await filby.applyYaml(t.name, ADD_OPERATED_PARK_ENTITIES, ADD_OPERATOR_ENTITY, transform(transform(ADD_NESTED_PROJECTION).set('0.fields', ['name'])).set('0.lookup', lookup), ADD_OPERATED_PARK_CHANGE_SET, ADD_OPERATOR_CHANGE_SET);

      const { documents } = await getDocuments({ pageSize: 3 }, '2020 Operators');
      deq(documents.map(({ name, seasons, operator }) => [name, seasons.length, operator]), [['Devon Cliffs', 3, { name: 'Haven' }], ['Greenacres', 0, { name: 'Parkdean' }], ['Primrose Valley', 1, { name: 'Haven' }]]);
      deq(Object.keys(documents[0]), ['name', 'seasons', 'operator']);
    });

    it('should filter and order by a root field that is not selected', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(transform(ADD_NESTED_PROJECTION).set('0.fields', ['name'])).set('0.order', [{ field: 'code', direction: 'DESC' }]), ADD_PARK_CHANGE_SET);

      const unfiltered = await getDocuments({ pageSize: 3 });
      deq(unfiltered.documents.map(({ name }) => name), ['Primrose Valley', 'Greenacres', 'Devon Cliffs']);

      const { documents, total } = await getDocuments({ parameters: { code: 'DC' } });
      eq(total, 1);
      deq(documents, [{ name: 'Devon Cliffs', seasons: documents[0].seasons }]);
      eq(documents[0].seasons.length, 3);
    });

    it('should canonicalise selected fields', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(transform(ADD_NESTED_PROJECTION).set('0.fields', ['Name'])).set('0.nest.seasons.fields', ['Type']), ADD_PARK_CHANGE_SET);

      const { documents: [park] } = await getDocuments({ parameters: { code: 'DC' } });
      deq(Object.keys(park), ['name', 'seasons']);
      deq(Object.keys(park.seasons[0]), ['type', 'rates']);
    });

    it('should reject a root field selection the root entity does not have', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).set('0.fields', ['wombat'])), (err) => {
        eq(err.message, "Projection 'Parks v1' selects a non existent field 'wombat' of entity 'park v1'; existing fields are 'code', 'name'");
        return true;
      });
    });

    it('should reject a nest field selection the nested entity does not have', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).set('0.nest.seasons.fields', ['wombat'])), (err) => {
        eq(err.message, "Projection 'Parks v1' nest 'seasons' selects a non existent field 'wombat' of entity 'season v1'; existing fields are 'park_code', 'type', 'start', 'end'");
        return true;
      });
    });

    it('should reject a lookup field selection the looked up entity does not have', async (t) => {
      const lookup = { park: { entity: 'park@1', on: { code: 'park_code' }, fields: ['wombat'] } };
      await rejects(() => filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).set('0.nest.seasons.lookup', lookup)), (err) => {
        eq(err.message, "Projection 'Parks v1' lookup 'seasons.park' selects a non existent field 'wombat' of entity 'park v1'; existing fields are 'code', 'name'");
        return true;
      });
    });

    it('should require a root field selection to name a field', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_NESTED_PROJECTION).set('0.fields', [])), (err) => {
        eq(err.message, '001.should-require-a-root-field-selection-to-name-a-field.yaml: /0/fields must NOT have fewer than 1 items');
        return true;
      });
    });

    it('should require the field selection of a lookup without nests or lookups to name a field', async (t) => {
      const lookup = { park: { entity: 'park@1', on: { code: 'park_code' }, fields: [] } };
      await rejects(() => filby.applyYaml(t.name, transform(ADD_NESTED_PROJECTION).set('0.nest.seasons.lookup', lookup)), (err) => {
        eq(err.message, '001.should-require-the-field-selection-of-a-lookup-without-nests-or-lookups-to-name-a-field.yaml: /0/nest/seasons/lookup/park/fields must NOT have fewer than 1 items');
        return true;
      });
    });

    it('should require field selections to be names or aliases', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_NESTED_PROJECTION).set('0.nest.seasons.fields', [1])), (err) => {
        eq(err.message, "001.should-require-field-selections-to-be-names-or-aliases.yaml: /0/nest/seasons/fields/0 must be of type 'string' or 'object'");
        return true;
      });
    });

    it('should require root to use fields', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_PROJECTION).set('0.fields', ['type'])), (err) => {
        eq(err.message, "Projection 'VAT Rates' must specify 'root' to use 'fields'");
        return true;
      });
    });

    it('should carry a root field under an alias', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).set('0.fields', [{ field: 'Code', as: 'Park Code' }, 'name']), ADD_PARK_CHANGE_SET);

      const { documents } = await getDocuments({ pageSize: 3 });
      deq(documents.map(({ seasons, ...document }) => document), [{ park_code: 'DC', name: 'Devon Cliffs' }, { park_code: 'GA', name: 'Greenacres' }, { park_code: 'PV', name: 'Primrose Valley' }]);
      deq(Object.keys(documents[0]), ['park_code', 'name', 'seasons']);
    });

    it('should carry a nest field under an alias', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).set('0.nest.seasons.fields', [{ field: 'type', as: 'Season Type' }, 'end']), ADD_PARK_CHANGE_SET);

      const { documents: [park] } = await getDocuments({ parameters: { code: 'DC' } });
      deq(park.seasons.map(({ rates, ...season }) => season), [
        { season_type: 'Guests', end: new Date('2019-11-15T00:00:00Z') },
        { season_type: 'Owners', end: new Date('2019-11-30T00:00:00Z') },
        { season_type: 'Guests', end: new Date('2019-02-28T00:00:00Z') },
      ]);
      deq(Object.keys(park.seasons[0]), ['season_type', 'end', 'rates']);
    });

    it('should carry a lookup field under an alias', async (t) => {
      const lookup = { operator: { entity: 'operator@1', on: { code: 'operator_code' }, fields: [{ field: 'name', as: 'Operator Name' }] } };
      await filby.applyYaml(t.name, ADD_OPERATED_PARK_ENTITIES, ADD_OPERATOR_ENTITY, transform(ADD_NESTED_PROJECTION).set('0.lookup', lookup), ADD_OPERATED_PARK_CHANGE_SET, ADD_OPERATOR_CHANGE_SET);

      const { documents } = await getDocuments({ pageSize: 3 }, '2020 Operators');
      deq(documents.map(({ code, operator }) => [code, operator]), [['DC', { operator_name: 'Haven' }], ['GA', { operator_name: 'Parkdean' }], ['PV', { operator_name: 'Haven' }]]);
    });

    it('should carry a root field listed twice under both names', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).set('0.fields', ['code', { field: 'code', as: 'Park Code' }, 'name']), ADD_PARK_CHANGE_SET);

      const { documents } = await getDocuments({ pageSize: 3 });
      deq(documents.map(({ seasons, ...document }) => document), [
        { code: 'DC', park_code: 'DC', name: 'Devon Cliffs' },
        { code: 'GA', park_code: 'GA', name: 'Greenacres' },
        { code: 'PV', park_code: 'PV', name: 'Primrose Valley' },
      ]);
    });

    it('should carry a nest field listed twice under both names', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).set('0.nest.seasons.fields', ['type', { field: 'type', as: 'Season Type' }]), ADD_PARK_CHANGE_SET);

      const { documents: [park] } = await getDocuments({ parameters: { code: 'DC' } });
      deq(park.seasons.map(({ rates, ...season }) => season), [{ type: 'Guests', season_type: 'Guests' }, { type: 'Owners', season_type: 'Owners' }, { type: 'Guests', season_type: 'Guests' }]);
    });

    it('should join on root fields carried under an alias', async (t) => {
      const lookup = { operator: { entity: 'operator@1', on: { code: 'operator_code' }, fields: ['name'] } };
      const projection = transform(transform(ADD_NESTED_PROJECTION).set('0.fields', [{ field: 'code', as: 'Park Code' }, 'name', { field: 'operator_code', as: 'Operator Ref' }])).set('0.lookup', lookup);
      await filby.applyYaml(t.name, ADD_OPERATED_PARK_ENTITIES, ADD_OPERATOR_ENTITY, projection, ADD_OPERATED_PARK_CHANGE_SET, ADD_OPERATOR_CHANGE_SET);

      const { documents } = await getDocuments({ pageSize: 3 }, '2020 Operators');
      deq(documents.map(({ park_code, operator_ref, operator, seasons }) => [park_code, operator_ref, operator, seasons.map(({ rates }) => rates.length)]), [['DC', 'HAV', { name: 'Haven' }, [2, 0, 2]], ['GA', 'PKD', { name: 'Parkdean' }, []], ['PV', 'HAV', { name: 'Haven' }, [1]]]);
      deq(Object.keys(documents[0]), ['park_code', 'name', 'operator_ref', 'seasons', 'operator']);
    });

    it('should join on a nest field carried under an alias', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).set('0.nest.seasons.fields', [{ field: 'type', as: 'Season Type' }]), ADD_PARK_CHANGE_SET);

      const { documents: [park] } = await getDocuments({ parameters: { code: 'DC' } });
      deq(park.seasons, [
        { season_type: 'Guests', rates: [{ band: 'A', amount: '120.00' }, { band: 'B', amount: '80.00' }] },
        { season_type: 'Owners', rates: [] },
        { season_type: 'Guests', rates: [{ band: 'A', amount: '120.00' }, { band: 'B', amount: '80.00' }] },
      ]);
    });

    it('should filter and order by a root field carried under an alias', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(transform(ADD_NESTED_PROJECTION).set('0.fields', [{ field: 'code', as: 'Park Code' }])).set('0.order', [{ field: 'code', direction: 'DESC' }]), ADD_PARK_CHANGE_SET);

      const unfiltered = await getDocuments({ pageSize: 3 });
      deq(unfiltered.documents.map(({ park_code }) => park_code), ['PV', 'GA', 'DC']);

      const { documents, total } = await getDocuments({ parameters: { code: 'DC' } });
      eq(total, 1);
      deq(documents.map(({ park_code, seasons }) => [park_code, seasons.length]), [['DC', 3]]);
    });

    it('should order a nest by a field carried under an alias', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(transform(ADD_NESTED_PROJECTION).set('0.nest.seasons.fields', [{ field: 'start', as: 'From' }])).set('0.nest.seasons.order', [{ field: 'start' }]), ADD_PARK_CHANGE_SET);

      const { documents: [park] } = await getDocuments({ parameters: { code: 'DC' } });
      deq(park.seasons.map(({ from }) => from), [new Date('2019-02-01T00:00:00Z'), new Date('2019-03-01T00:00:00Z'), new Date('2019-03-15T00:00:00Z')]);
    });

    it('should reject a root property carried more than once', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).set('0.fields', ['code', { field: 'name', as: 'Code' }])), (err) => {
        eq(err.message, "Projection 'Parks v1' cannot carry both 'code' and 'Code', because both become 'code'");
        return true;
      });
    });

    it('should reject a nest field listed twice under the same name', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).set('0.nest.seasons.fields', ['type', 'Type'])), (err) => {
        eq(err.message, "Projection 'Parks v1' nest 'seasons' cannot carry both 'type' and 'Type', because both become 'type'");
        return true;
      });
    });

    it('should reject a root alias with the same name as a nest', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).set('0.fields', [{ field: 'name', as: 'Seasons' }])), (err) => {
        eq(err.message, "Projection 'Parks v1' cannot carry both 'seasons' and 'Seasons', because both become 'seasons'");
        return true;
      });
    });

    it('should reject a nest alias with the same name as a nested nest', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).set('0.nest.seasons.fields', [{ field: 'type', as: 'rates' }])), (err) => {
        eq(err.message, "Projection 'Parks v1' nest 'seasons' carries more than one property named 'rates'");
        return true;
      });
    });

    it('should reject a nest alias with the same name as a lookup', async (t) => {
      const seasons = { entity: 'season@1', on: { park_code: 'code' }, fields: [{ field: 'type', as: 'park' }], lookup: { park: { entity: 'park@1', on: { code: 'park_code' } } } };
      await rejects(() => filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).set('0.nest.seasons', seasons)), (err) => {
        eq(err.message, "Projection 'Parks v1' nest 'seasons' carries more than one property named 'park'");
        return true;
      });
    });

    it('should reject a lookup property carried more than once', async (t) => {
      const lookup = { park: { entity: 'park@1', on: { code: 'park_code' }, fields: ['code', { field: 'name', as: 'code' }] } };
      await rejects(() => filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).set('0.nest.seasons.lookup', lookup)), (err) => {
        eq(err.message, "Projection 'Parks v1' lookup 'seasons.park' carries more than one property named 'code'");
        return true;
      });
    });

    it('should reject an alias with a reserved prefix', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).set('0.fields', [{ field: 'code', as: 'fby_total' }])), (err) => {
        eq(err.message, "Projection 'Parks v1' property 'fby_total' uses a reserved name");
        return true;
      });

      await rejects(() => filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).set('0.nest.seasons.fields', [{ field: 'type', as: 'FBY Type' }])), (err) => {
        eq(err.message, "Projection 'Parks v1' nest 'seasons' property 'FBY Type' uses a reserved name");
        return true;
      });
    });

    it('should reject a root alias with the same name as a root field a nest joins on', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).set('0.fields', [{ field: 'name', as: 'code' }])), (err) => {
        eq(err.message, "Projection 'Parks v1' property 'code' has the same name as the field 'code' that nest 'seasons' joins on");
        return true;
      });
    });

    it('should reject an alias of a field the entity does not have', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).set('0.fields', [{ field: 'wombat', as: 'Wombat Code' }])), (err) => {
        eq(err.message, "Projection 'Parks v1' selects a non existent field 'wombat' of entity 'park v1'; existing fields are 'code', 'name'");
        return true;
      });

      await rejects(() => filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).set('0.nest.seasons.fields', [{ field: 'wombat', as: 'Wombat Type' }])), (err) => {
        eq(err.message, "Projection 'Parks v1' nest 'seasons' selects a non existent field 'wombat' of entity 'season v1'; existing fields are 'park_code', 'type', 'start', 'end'");
        return true;
      });
    });

    it('should require an alias to name a field and a property', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_NESTED_PROJECTION).set('0.fields', [{ field: 'code' }])), (err) => {
        eq(err.message, "001.should-require-an-alias-to-name-a-field-and-a-property.yaml: /0/fields/0 must have required property 'as'");
        return true;
      });

      await rejects(() => filby.applyYaml(t.name, transform(ADD_NESTED_PROJECTION).set('0.lookup', { park: { entity: 'park@1', on: { code: 'code' }, fields: [{ as: 'code' }] } })), (err) => {
        eq(err.message, "001.should-require-an-alias-to-name-a-field-and-a-property.yaml: /0/lookup/park/fields/0 must have required property 'field'");
        return true;
      });
    });

    it('should forbid additional properties in an alias', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_NESTED_PROJECTION).set('0.nest.seasons.fields', [{ field: 'type', as: 'kind', wombat: 1 }])), (err) => {
        eq(err.message, "001.should-forbid-additional-properties-in-an-alias.yaml: /0/nest/seasons/fields/0 must NOT have additional property 'wombat'");
        return true;
      });
    });

    it('should describe aliased fields in the OpenAPI document', async (t) => {
      const projection = transform(transform(transform(ADD_NESTED_PROJECTION).set('0.fields', ['name', { field: 'code', as: 'Park Code' }])).set('0.nest.seasons.fields', [{ field: 'type', as: 'Season Type' }, 'start'])).set('0.nest.seasons.nest.rates.fields', [{ field: 'season_type', as: 'Season' }, 'band', { field: 'band', as: 'Rate Band' }]);
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, projection, ADD_PARK_CHANGE_SET);

      const { paths } = await (await filby.fetchProjections(new Request('http://localhost/openapi.json'))).json();
      deq(paths['/projections/Parks/v1'].get.responses['200'].content['application/json'].schema.items, {
        type: 'object',
        properties: {
          name: { type: ['string', 'null'] },
          park_code: { type: 'string' },
          seasons: {
            type: 'array',
            items: {
              type: 'object',
              properties: {
                season_type: { type: 'string' },
                start: { type: 'string', format: 'date-time' },
                rates: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: { season: { type: 'string' }, band: { type: 'string' }, rate_band: { type: 'string' } },
                    required: ['season', 'band', 'rate_band'],
                    additionalProperties: false,
                  },
                },
              },
              required: ['season_type', 'start', 'rates'],
              additionalProperties: false,
            },
          },
        },
        required: ['park_code', 'seasons'],
        additionalProperties: false,
      });

      const { documents: [park] } = await getDocuments({ parameters: { code: 'DC' } });
      deq(park.seasons[0], { season_type: 'Guests', start: new Date('2019-03-15T00:00:00Z'), rates: [{ season: 'Guests', band: 'A', rate_band: 'A' }, { season: 'Guests', band: 'B', rate_band: 'B' }] });
    });

    const NESTED_PARAMETERS = {
      code: { field: 'code' },
      season_type: { field: 'Seasons.Type' },
      band: { field: 'seasons.rates.band' },
      amount: { field: 'seasons.rates.amount', match: 'range' },
    };
    const ADD_NESTED_PARAMETER_PROJECTION = transform(ADD_NESTED_PROJECTION).set('0.parameters', NESTED_PARAMETERS);

    it('should filter root rows by a field of a nested entity', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_NESTED_PARAMETER_PROJECTION, ADD_PARK_CHANGE_SET);

      deq((await getDocuments({ parameters: { season_type: 'Owners' } })).documents.map(({ code }) => code), ['DC']);
      deq((await getDocuments({ parameters: { season_type: 'Guests' } })).documents.map(({ code }) => code), ['DC', 'PV']);
    });

    it('should filter root rows by a field of an entity nested two deep', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_NESTED_PARAMETER_PROJECTION, ADD_PARK_CHANGE_SET);

      deq((await getDocuments({ parameters: { band: 'B' } })).documents.map(({ code }) => code), ['DC']);
      deq((await getDocuments({ parameters: { band: 'A' } })).documents.map(({ code }) => code), ['DC', 'PV']);
    });

    it('should filter root rows by a field of a looked up entity', async (t) => {
      const lookup = { operator: { entity: 'operator@1', on: { code: 'operator_code' } } };
      const projection = transform(transform(ADD_NESTED_PROJECTION).set('0.lookup', lookup)).set('0.parameters', { operator: { field: 'Operator.Name' } });
      await filby.applyYaml(t.name, ADD_OPERATED_PARK_ENTITIES, ADD_OPERATOR_ENTITY, projection, ADD_OPERATED_PARK_CHANGE_SET, ADD_OPERATOR_CHANGE_SET);

      const { documents } = await getDocuments({ parameters: { operator: 'Parkdean' } }, '2020 Operators');
      deq(documents.map(({ code, operator }) => [code, operator]), [['GA', { name: 'Parkdean' }]]);
    });

    it('should filter root rows by a field of an entity looked up from a nest', async (t) => {
      const projection = transform(transform(ADD_NESTED_PROJECTION).set('0.nest.seasons.lookup', { park: { entity: 'park@1', on: { code: 'park_code' } } })).set('0.parameters', { park_name: { field: 'seasons.park.name', match: 'prefix' } });
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, projection, ADD_PARK_CHANGE_SET);

      deq((await getDocuments({ parameters: { park_name: 'Prim' } })).documents.map(({ code }) => code), ['PV']);
    });

    it('should exclude root rows with no nested entities only when a nested parameter is given', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_NESTED_PARAMETER_PROJECTION, ADD_PARK_CHANGE_SET);

      deq((await getDocuments({ pageSize: 3 })).documents.map(({ code }) => code), ['DC', 'GA', 'PV']);
      deq((await getDocuments({ pageSize: 3, parameters: { season_type: 'Guests' } })).documents.map(({ code }) => code), ['DC', 'PV']);
      deq((await getDocuments({ pageSize: 3, parameters: { amount_to: 1000 } })).documents.map(({ code }) => code), ['DC', 'PV']);
    });

    it('should not filter the nested entities of a root row matched by a nested parameter', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_NESTED_PARAMETER_PROJECTION, ADD_PARK_CHANGE_SET);

      const { documents } = await getDocuments({ parameters: { band: 'B' } });
      deq(documents, [
        {
          code: 'DC',
          name: 'Devon Cliffs',
          seasons: [
            { type: 'Guests', start: new Date('2019-03-15T00:00:00Z'), end: new Date('2019-11-15T00:00:00Z'), rates: [{ band: 'A', amount: '120.00' }, { band: 'B', amount: '80.00' }] },
            { type: 'Owners', start: new Date('2019-03-01T00:00:00Z'), end: new Date('2019-11-30T00:00:00Z'), rates: [] },
            { type: 'Guests', start: new Date('2019-02-01T00:00:00Z'), end: new Date('2019-02-28T00:00:00Z'), rates: [{ band: 'A', amount: '120.00' }, { band: 'B', amount: '80.00' }] },
          ],
        },
      ]);
    });

    it('should test both ends of a nested range against the same nested entity', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_NESTED_PARAMETER_PROJECTION, ADD_PARK_CHANGE_SET);

      deq((await getDocuments({ parameters: { amount_from: 90, amount_to: 110 } })).documents.map(({ code }) => code), ['PV']);
      deq((await getDocuments({ parameters: { amount_from: 110 } })).documents.map(({ code }) => code), ['DC']);
    });

    it('should test separate nested parameters independently', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_NESTED_PARAMETER_PROJECTION, ADD_PARK_CHANGE_SET);

      deq((await getDocuments({ parameters: { season_type: 'Owners', band: 'B' } })).documents.map(({ code }) => code), ['DC']);
      deq((await getDocuments({ parameters: { season_type: 'Guests', band: 'B' } })).documents.map(({ code }) => code), ['DC']);
      deq((await getDocuments({ parameters: { season_type: 'Owners', band: 'Z' } })).documents, []);
      deq((await getDocuments({ parameters: { code: 'PV', band: 'A' } })).documents.map(({ code }) => code), ['PV']);
    });

    it('should page and count only the root rows that match a nested parameter', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_NESTED_PARAMETER_PROJECTION, ADD_PARK_CHANGE_SET);

      const page1 = await getDocuments({ parameters: { band: 'A' }, pageSize: 1 });
      eq(page1.total, 2);
      deq(page1.documents.map(({ code }) => code), ['DC']);

      const page2 = await getDocuments({ parameters: { band: 'A' }, pageOffset: 1, pageSize: 1 });
      eq(page2.total, 2);
      deq(page2.documents.map(({ code, seasons }) => [code, seasons.length]), [['PV', 1]]);
    });

    it('should filter root rows by an array field of a nested entity', async (t) => {
      const entities = transform(ADD_PARK_ENTITIES).set('1.fields.tags', 'TEXT[]');
      const changeSet = transform(transform(ADD_PARK_CHANGE_SET).set('0.changes.1.data.0.tags', '{quiet,adults}')).set('0.changes.1.data.3.tags', '{busy}');
      const projection = transform(ADD_NESTED_PROJECTION).set('0.parameters', { tag: { field: 'seasons.tags', match: 'contains' }, tags: { field: 'seasons.tags', match: 'in' } });
      await filby.applyYaml(t.name, entities, projection, changeSet);

      deq((await getDocuments({ parameters: { tag: 'busy' } })).documents.map(({ code }) => code), ['PV']);
      deq((await getDocuments({ parameters: { tags: ['adults', 'busy'] } })).documents.map(({ code }) => code), ['DC', 'PV']);
      deq((await getDocuments({ parameters: { tags: ['none'] } })).documents, []);
    });

    it('should reject a contains match on a nested field that is not an array', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).set('0.parameters', { kind: { field: 'seasons.type', match: 'contains' } })), (err) => {
        eq(err.message, "Projection 'Parks v1' parameter 'kind' cannot use match 'contains' on field 'seasons.type' because it is not an array");
        return true;
      });
    });

    it('should reject a prefix match on a nested field that is not text', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).set('0.parameters', { starts: { field: 'seasons.start', match: 'prefix' } })), (err) => {
        eq(err.message, "Projection 'Parks v1' parameter 'starts' cannot use match 'prefix' on field 'seasons.start' because its type timestamp with time zone is not text");
        return true;
      });
    });

    it('should reject a parameter path through a nest or lookup the projection does not declare', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).set('0.parameters', { band: { field: 'seasons.wombat.band' } })), (err) => {
        eq(err.message, "Projection 'Parks v1' parameter 'band' path 'seasons.wombat.band' references a non existent nest or lookup 'wombat'; existing nests and lookups are 'rates'");
        return true;
      });

      await rejects(() => filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).set('0.parameters', { band: { field: 'seasons.rates.wombat.band' } })), (err) => {
        eq(err.message, "Projection 'Parks v1' parameter 'band' path 'seasons.rates.wombat.band' references a non existent nest or lookup 'wombat'; 'seasons.rates' has no nests or lookups");
        return true;
      });
    });

    it('should reject a parameter path ending in a field the nested entity does not have', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).set('0.parameters', { band: { field: 'seasons.rates.wombat' } })), (err) => {
        eq(err.message, "Projection 'Parks v1' parameter 'band' path 'seasons.rates.wombat' references a non existent field 'wombat' of entity 'rate v1'; existing fields are 'park_code', 'season_type', 'band', 'amount'");
        return true;
      });
    });

    it('should reject a dot in a nest or lookup name', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_NESTED_PROJECTION).set('0.nest', { 'park.seasons': { entity: 'season@1', on: { park_code: 'code' } } })), (err) => {
        eq(err.message, "001.should-reject-a-dot-in-a-nest-or-lookup-name.yaml: /0/nest must NOT have additional property 'park.seasons'");
        return true;
      });

      await rejects(() => filby.applyYaml(t.name, transform(ADD_NESTED_PROJECTION).set('0.nest.seasons.lookup', { 'the.park': { entity: 'park@1', on: { code: 'park_code' } } })), (err) => {
        eq(err.message, "001.should-reject-a-dot-in-a-nest-or-lookup-name.yaml: /0/nest/seasons/lookup must NOT have additional property 'the.park'");
        return true;
      });
    });

    it('should describe a nested parameter by the field at the end of its path', async (t) => {
      const entities = transform(ADD_PARK_ENTITIES).set('1.fields.tags', 'TEXT[]');
      const projection = transform(ADD_NESTED_PROJECTION).set('0.parameters', { ...NESTED_PARAMETERS, tag: { field: 'seasons.tags', match: 'contains' }, tags: { field: 'seasons.tags', match: 'in' } });
      await filby.applyYaml(t.name, entities, projection);

      const document = await (await filby.fetchProjections(new Request('http://localhost/openapi.json'))).json();
      deq(document.paths['/projections/Parks/v1'].get.parameters, [
        { name: 'fby_change_set_id', in: 'query', schema: { type: 'integer' } },
        { name: 'fby_at', in: 'query', schema: { type: 'string', format: 'date-time' } },
        { name: 'code', in: 'query', schema: { type: 'string' } },
        { name: 'season_type', in: 'query', schema: { type: 'string' } },
        { name: 'band', in: 'query', schema: { type: 'string' } },
        { name: 'amount_from', in: 'query', schema: { type: 'string' } },
        { name: 'amount_to', in: 'query', schema: { type: 'string' } },
        { name: 'tag', in: 'query', schema: { type: 'string' } },
        { name: 'tags', in: 'query', schema: { type: 'array', items: { type: 'string' } }, style: 'form', explode: true },
        { name: 'fby_page', in: 'query', schema: { type: 'integer', minimum: 1 } },
        { name: 'fby_page_size', in: 'query', schema: { type: 'integer', minimum: 1, default: 2, maximum: 3 } },
        { name: 'fby_exclude', in: 'query', schema: { type: 'array', items: { type: 'string', enum: ['name', 'seasons', 'seasons.end', 'seasons.tags', 'seasons.rates', 'seasons.rates.amount'] } }, description: 'The fields, nests and lookups to leave out. The property of each one named is removed from the documents, and a nest or lookup takes everything beneath it. A field of a nest or lookup is named by its path. A key field cannot be left out. Cannot be combined with fby_include', style: 'form', explode: true },
        { name: 'fby_include', in: 'query', schema: { type: 'array', items: { type: 'string', enum: ['code', 'name', 'seasons', 'seasons.type', 'seasons.start', 'seasons.end', 'seasons.tags', 'seasons.rates', 'seasons.rates.band', 'seasons.rates.amount', 'fby_shallow', 'seasons.fby_shallow', 'seasons.rates.fby_shallow'] } }, description: 'The only fields, nests and lookups to return. Every other property is removed from the documents, except for the key fields and the parents of a property that is named. A nest or lookup that is named is returned whole. fby_shallow returns every field of the root, and none of its nests or lookups. After the path of a nest or lookup, it does the same for that nest or lookup. Cannot be combined with fby_exclude', style: 'form', explode: true },
        { name: 'fby_format', in: 'query', schema: { type: 'string', enum: ['json', 'csv'], default: 'json' } },
        { name: 'If-None-Match', in: 'header', description: 'Entity tags from earlier responses, to revalidate against the ETag', schema: { type: 'string' } },
      ]);
    });

    it('should carry each field as a string or a number as its entity declares, at the root, in a nest, in a lookup and inside an array', async (t) => {
      await filby.applyYaml(t.name, ADD_JSON_ENTITIES, ADD_JSON_PROJECTION, ADD_JSON_CHANGE_SET);

      const { documents } = await filby.getDocuments(await filby.getProjection('Parks', 1), await getChangeSetId('2020 Parks'));
      deepStrictEqual(documents, [
        {
          code: 'DC',
          rating: 4.5,
          visitors: '9007199254740993',
          scores: [1.5, null, 20],
          ledger: ['12345678901234567890.10', '0.50'],
          counts: [1, 9007199254740991],
          ids: ['9007199254740993'],
          seasons: [{ type: 'Guests', capacity: 250, turnover: '12345678901234567890.10' }],
          rate: { percent: 20, amount: '1000.00' },
        },
        { code: 'PV', rating: null, visitors: null, scores: null, ledger: null, counts: null, ids: null, seasons: [], rate: null },
      ]);
    });

    it('should carry a field under an alias as a string or a number as its entity declares', async (t) => {
      const projection = transform(transform(ADD_JSON_PROJECTION).set('0.fields', ['code', { field: 'rating', as: 'stars' }, { field: 'visitors', as: 'rating' }])).set('0.nest.seasons.fields', [{ field: 'capacity', as: 'turnover' }]);
      await filby.applyYaml(t.name, ADD_JSON_ENTITIES, projection, ADD_JSON_CHANGE_SET);

      const { documents: [document] } = await filby.getDocuments(await filby.getProjection('Parks', 1), await getChangeSetId('2020 Parks'));
      deepStrictEqual(document, { code: 'DC', stars: 4.5, rating: '9007199254740993', seasons: [{ turnover: 250 }], rate: { percent: 20, amount: '1000.00' } });
    });

    it('should join a nest and a lookup on fields served as numbers', async (t) => {
      const entities = `
- operation: ADD_ENTITY
  name: park
  fields:
    id:
      type: BIGINT
      json: number
    name: TEXT
  key:
    - id
- operation: ADD_ENTITY
  name: season
  fields:
    park_id:
      type: BIGINT
      json: string
    type: TEXT
  key:
    - park_id
    - type
- operation: ADD_ENTITY
  name: rate
  fields:
    park_id:
      type: BIGINT
      json: number
    amount:
      type: NUMERIC(10,2)
      json: string
  key:
    - park_id
- operation: ADD_PROJECTION
  name: Parks
  root: park@1
  nest:
    seasons:
      entity: season@1
      on:
        park_id: id
      fields:
        - park_id
        - type
  lookup:
    rate:
      entity: rate@1
      on:
        park_id: id
      fields:
        - park_id
        - amount
- operation: ADD_CHANGE_SET
  description: 2020 Parks
  effective: 2020-01-01T00:00:00.000Z
  changes:
    - entity: park@1
      action: SET
      data:
        - id: 10
          name: Devon Cliffs
    - entity: season@1
      action: SET
      data:
        - park_id: 10
          type: Guests
    - entity: rate@1
      action: SET
      data:
        - park_id: 10
          amount: 80.00
`;
      await filby.applyYaml(t.name, entities);

      const { documents } = await filby.getDocuments(await filby.getProjection('Parks', 1), await getChangeSetId('2020 Parks'));
      deepStrictEqual(documents, [{ id: 10, name: 'Devon Cliffs', seasons: [{ park_id: '10', type: 'Guests' }], rate: { park_id: 10, amount: '80.00' } }]);
    });

    it('should carry each field in an exported bundle as documents do', async (t) => {
      await filby.applyYaml(t.name, ADD_JSON_ENTITIES, ADD_JSON_PROJECTION, ADD_JSON_CHANGE_SET);
      const projection = await filby.getProjection('Parks', 1);
      const changeSetId = await getChangeSetId('2020 Parks');

      const { schema, documents } = await filby.export(projection);
      deepStrictEqual(documents[changeSetId], (await filby.getDocuments(projection, changeSetId)).documents);
      deepStrictEqual(documents[changeSetId][0].ledger, ['12345678901234567890.10', '0.50']);
      deq(schema.properties.rating, { type: ['number', 'null'] });
      deq(schema.properties.visitors, { type: ['string', 'null'] });
    });

    it('should serve what the function of a custom SQL projection returns', async (t) => {
      const query = "SELECT code, rating, rating::DOUBLE PRECISION AS stars, scores FROM get_park_v1_aggregate(fby_change_set_id) WHERE code = 'DC'";
      const projection = transform(ADD_PROJECTION).set('0', { operation: 'ADD_PROJECTION', name: 'Parks', version: 1, dependencies: [{ entity: 'park', version: 1 }], query });
      await filby.applyYaml(t.name, ADD_JSON_ENTITIES, projection, ADD_JSON_CHANGE_SET);

      const { documents } = await filby.getDocuments(await filby.getProjection('Parks', 1), await getChangeSetId('2020 Parks'));
      deepStrictEqual(documents, [{ code: 'DC', rating: '4.5', stars: 4.5, scores: [1.5, null, 20] }]);
    });

    describe('Names as written', () => {
      const ADD_GIVEN_PARK_ENTITIES = `
- operation: ADD_ENTITY
  name: park
  version: 1
  fields:
    Code: TEXT
    Park Name: TEXT
  key:
    - Code
- operation: ADD_ENTITY
  name: season
  version: 1
  fields:
    Park Code: TEXT
    Season Type: TEXT
    Start: TIMESTAMP WITH TIME ZONE
  key:
    - Park Code
    - Season Type
    - Start
`;
      const ADD_GIVEN_PARKS_PROJECTION = `
- operation: ADD_PROJECTION
  name: Parks
  version: 1
  root: park@1
  nest:
    Park Seasons:
      entity: season@1
      on:
        Park Code: Code
`;

      it('should quote a field the root does not have as written, with the existing fields as written', async (t) => {
        await rejects(() => filby.applyYaml(t.name, ADD_GIVEN_PARK_ENTITIES, transform(ADD_GIVEN_PARKS_PROJECTION).set('0.order', [{ field: 'Wombat Field' }])), (err) => {
          eq(err.message, "Projection 'Parks v1' orders by a non existent field 'Wombat Field' of entity 'park v1'; existing fields are 'Code', 'Park Name'");
          return true;
        });

        await rejects(() => filby.applyYaml(t.name, ADD_GIVEN_PARK_ENTITIES, transform(ADD_GIVEN_PARKS_PROJECTION).set('0.fields', ['Code', 'Wombat Field'])), (err) => {
          eq(err.message, "Projection 'Parks v1' selects a non existent field 'Wombat Field' of entity 'park v1'; existing fields are 'Code', 'Park Name'");
          return true;
        });
      });

      it('should quote a field a nest does not have as written, with the existing fields as written', async (t) => {
        await rejects(() => filby.applyYaml(t.name, ADD_GIVEN_PARK_ENTITIES, transform(ADD_GIVEN_PARKS_PROJECTION).set(['0', 'nest', 'Park Seasons', 'on'], { 'Park Kode': 'Code' })), (err) => {
          eq(err.message, "Projection 'Parks v1' nest 'Park Seasons' joins on a non existent field 'Park Kode' of entity 'season v1'; existing fields are 'Park Code', 'Season Type', 'Start'");
          return true;
        });

        await rejects(() => filby.applyYaml(t.name, ADD_GIVEN_PARK_ENTITIES, transform(ADD_GIVEN_PARKS_PROJECTION).set(['0', 'nest', 'Park Seasons', 'on'], { 'Park Code': 'Park Kode' })), (err) => {
          eq(err.message, "Projection 'Parks v1' nest 'Park Seasons' joins on a non existent field 'Park Kode' of entity 'park v1'; existing fields are 'Code', 'Park Name'");
          return true;
        });

        await rejects(() => filby.applyYaml(t.name, ADD_GIVEN_PARK_ENTITIES, transform(ADD_GIVEN_PARKS_PROJECTION).set(['0', 'nest', 'Park Seasons', 'order'], [{ field: 'Wombat Field' }])), (err) => {
          eq(err.message, "Projection 'Parks v1' nest 'Park Seasons' orders by a non existent field 'Wombat Field' of entity 'season v1'; existing fields are 'Park Code', 'Season Type', 'Start'");
          return true;
        });

        await rejects(() => filby.applyYaml(t.name, ADD_GIVEN_PARK_ENTITIES, transform(ADD_GIVEN_PARKS_PROJECTION).set(['0', 'nest', 'Park Seasons', 'fields'], ['Wombat Field'])), (err) => {
          eq(err.message, "Projection 'Parks v1' nest 'Park Seasons' selects a non existent field 'Wombat Field' of entity 'season v1'; existing fields are 'Park Code', 'Season Type', 'Start'");
          return true;
        });
      });

      it('should quote a parameter path as written', async (t) => {
        await rejects(() => filby.applyYaml(t.name, ADD_GIVEN_PARK_ENTITIES, transform(ADD_GIVEN_PARKS_PROJECTION).set('0.parameters', { season: { field: 'Park Seasons.Wombat Field' } })), (err) => {
          eq(err.message, "Projection 'Parks v1' parameter 'season' path 'Park Seasons.Wombat Field' references a non existent field 'Wombat Field' of entity 'season v1'; existing fields are 'Park Code', 'Season Type', 'Start'");
          return true;
        });

        await rejects(() => filby.applyYaml(t.name, ADD_GIVEN_PARK_ENTITIES, transform(ADD_GIVEN_PARKS_PROJECTION).set('0.parameters', { season: { field: 'Wombat Nest.Start' } })), (err) => {
          eq(err.message, "Projection 'Parks v1' parameter 'season' path 'Wombat Nest.Start' references a non existent nest or lookup 'Wombat Nest'; existing nests and lookups are 'Park Seasons'");
          return true;
        });

        await rejects(() => filby.applyYaml(t.name, ADD_GIVEN_PARK_ENTITIES, transform(ADD_GIVEN_PARKS_PROJECTION).set('0.parameters', { season: { field: 'Park Seasons.Wombat Nest.Start' } })), (err) => {
          eq(err.message, "Projection 'Parks v1' parameter 'season' path 'Park Seasons.Wombat Nest.Start' references a non existent nest or lookup 'Wombat Nest'; 'Park Seasons' has no nests or lookups");
          return true;
        });

        await rejects(() => filby.applyYaml(t.name, ADD_GIVEN_PARK_ENTITIES, transform(ADD_GIVEN_PARKS_PROJECTION).set('0.parameters', { kind: { field: 'Park Seasons.Season Type', match: 'contains' } })), (err) => {
          eq(err.message, "Projection 'Parks v1' parameter 'kind' cannot use match 'contains' on field 'Park Seasons.Season Type' because it is not an array");
          return true;
        });
      });

      it('should quote missing lookup key fields as written', async (t) => {
        const lookup = { Season: { entity: 'season@1', on: { 'Park Code': 'Code' } } };
        await rejects(() => filby.applyYaml(t.name, ADD_GIVEN_PARK_ENTITIES, transform(ADD_GIVEN_PARKS_PROJECTION).set('0.lookup', lookup)), (err) => {
          eq(err.message, "Projection 'Parks v1' lookup 'Season' does not join on the whole key of entity 'season v1'; missing key fields are 'Season Type', 'Start'");
          return true;
        });
      });

      it('should name both spellings and the canonical name when a nest and a field become the same name', async (t) => {
        const seasons = { entity: 'season@1', on: { 'Park Code': 'Code' } };
        await rejects(() => filby.applyYaml(t.name, ADD_GIVEN_PARK_ENTITIES, transform(ADD_GIVEN_PARKS_PROJECTION).set('0.nest', { 'park name': seasons })), (err) => {
          eq(err.message, "Projection 'Parks v1' nest 'park name' has the same name as the field 'Park Name' of entity 'park v1', because both become 'park_name'");
          return true;
        });

        await rejects(() => filby.applyYaml(t.name, ADD_GIVEN_PARK_ENTITIES, transform(ADD_GIVEN_PARKS_PROJECTION).set('0.nest', { 'Park Name': seasons })), (err) => {
          eq(err.message, "Projection 'Parks v1' nest 'Park Name' has the same name as the field 'Park Name' of entity 'park v1'");
          return true;
        });
      });

      it('should name both spellings and the canonical name when nests become the same name', async (t) => {
        const seasons = { entity: 'season@1', on: { 'Park Code': 'Code' } };
        await rejects(() => filby.applyYaml(t.name, ADD_GIVEN_PARK_ENTITIES, transform(ADD_GIVEN_PARKS_PROJECTION).set('0.nest', { 'Park Seasons': seasons, 'park seasons': seasons })), (err) => {
          eq(err.message, "Projection 'Parks v1' cannot declare both 'Park Seasons' and 'park seasons', because both become 'park_seasons'");
          return true;
        });
      });

      it('should name both spellings and the canonical name when a property and a join field become the same name', async (t) => {
        await rejects(() => filby.applyYaml(t.name, ADD_GIVEN_PARK_ENTITIES, transform(ADD_GIVEN_PARKS_PROJECTION).set('0.fields', [{ field: 'Park Name', as: 'code' }])), (err) => {
          eq(err.message, "Projection 'Parks v1' property 'code' has the same name as the field 'Code' that nest 'Park Seasons' joins on, because both become 'code'");
          return true;
        });
      });

      it('should quote a reserved property as written', async (t) => {
        await rejects(() => filby.applyYaml(t.name, ADD_GIVEN_PARK_ENTITIES, transform(ADD_GIVEN_PARKS_PROJECTION).set('0.fields', [{ field: 'Code', as: 'FBY Code' }])), (err) => {
          eq(err.message, "Projection 'Parks v1' property 'FBY Code' uses a reserved name");
          return true;
        });
      });

      it('should name both spellings and the canonical name when parameters become the same name', async (t) => {
        await rejects(() => filby.applyYaml(t.name, ADD_GIVEN_PARK_ENTITIES, transform(ADD_GIVEN_PARKS_PROJECTION).set('0.parameters', { 'Park Code': { field: 'Code' }, 'park code': { field: 'Code' } })), (err) => {
          eq(err.message, "Projection 'Parks v1' cannot declare both parameters 'Park Code' and 'park code', because both become 'park_code'");
          return true;
        });
      });
    });

    function setRates(rates) {
      const data = Object.entries(rates).map(([type, rate]) => ({ type, rate }));
      return transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, action: 'SET', data }]);
    }

    it('should reject a projection whose function already exists', async (t) => {
      await filby.withTransaction((tx) => tx.query(`
        CREATE FUNCTION get_parks_v1(p_change_set_id INTEGER, p_code TEXT, p_page_offset INTEGER, p_page_size INTEGER)
        RETURNS TABLE (code TEXT)
        AS $$ SELECT 'DC'::TEXT $$ LANGUAGE sql STABLE`));

      await rejects(filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_NESTED_PROJECTION), (err) => {
        eq(err.message, 'function "get_parks_v1" already exists with same argument types');
        return true;
      });
    });

    async function getProjectionRows(args = '', values = []) {
      const changeSetId = await getChangeSetId('2020 VAT Rates');
      const { rows } = await filby.withTransaction((tx) => tx.query(`SELECT * FROM get_vat_rates_v1($1${args ? `, ${args}` : ''})`, [changeSetId, ...values]));
      return rows;
    }

    async function getDocuments(options, description = '2019 Parks') {
      const projection = await filby.getProjection('Parks', 1);
      const changeSetId = await getChangeSetId(description);
      return filby.getDocuments(projection, changeSetId, options);
    }

    async function getCustomDocuments(options) {
      const projection = await filby.getProjection('VAT Rates', 1);
      const changeSetId = await getChangeSetId('2020 VAT Rates');
      return filby.getDocuments(projection, changeSetId, options);
    }

    async function getArrayDocuments(parameters) {
      const projection = await filby.getProjection('VAT Rates', 1);
      const changeSetId = await getChangeSetId('2020 VAT Rates');
      const { documents } = await filby.getDocuments(projection, changeSetId, { parameters });
      return documents;
    }
  });

  describe('Alter Projection', () => {

    const ALTER_PARK = `
- operation: ALTER_ENTITY
  name: park
  version: 1
  add:
    opened: DATE
`;

    const ALTER_SEASON = `
- operation: ALTER_ENTITY
  name: season
  version: 1
  add:
    capacity: INTEGER
`;

    const ALTER_PARKS = `
- operation: ALTER_PROJECTION
  name: Parks
  version: 1
  add:
    fields:
      - opened
    nest:
      seasons:
        fields:
          - capacity
`;

    const ADD_2021_SEASONS = `
- operation: ADD_CHANGE_SET
  description: 2021 Seasons
  effective: 2021-01-01T00:00:00.000Z
  changes:
    - entity: season@1
      action: SET
      data:
        - park_code: GA
          type: Owners
          start: 2021-03-01T00:00:00Z
          end: 2021-11-30T00:00:00Z
`;

    const ADD_SELECTED_PROJECTION = transform(transform(ADD_NESTED_PROJECTION).set('0.fields', ['code', 'name'])).set('0.nest.seasons.fields', ['type', 'start']);
    const ADD_PARK_PROJECTION = transform(ADD_NESTED_PROJECTION).del('0.nest');
    const ADD_SEASON_PROJECTION = transform(ADD_NESTED_PROJECTION).del('0.nest.seasons.nest');

    it('should add fields to the root and to a nest from since', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_SELECTED_PROJECTION, ADD_PARK_CHANGE_SET, ALTER_PARK, ALTER_SEASON, ALTER_PARKS, ADD_SEASON_CHANGE_SET);

      const [before] = await getDocuments('2019 Parks', { parameters: { code: 'DC' } });
      deq(Object.keys(before), ['code', 'name', 'seasons']);
      deq(before.seasons.map(Object.keys), [['type', 'start', 'rates'], ['type', 'start', 'rates'], ['type', 'start', 'rates']]);

      const [after] = await getDocuments('2020 Seasons', { parameters: { code: 'DC' } });
      deq(Object.keys(after), ['code', 'name', 'opened', 'seasons']);
      deq(after.seasons.map(Object.keys), [['type', 'start', 'capacity', 'rates'], ['type', 'start', 'capacity', 'rates'], ['type', 'start', 'capacity', 'rates']]);
    });

    it('should carry an added field entry from its own since when the entity field was added earlier', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_SELECTED_PROJECTION, ADD_PARK_CHANGE_SET, ALTER_PARK, ALTER_SEASON, ADD_SEASON_CHANGE_SET, ALTER_PARKS, ADD_2021_SEASONS);

      const [before] = await getDocuments('2020 Seasons', { parameters: { code: 'DC' } });
      deq(Object.keys(before), ['code', 'name', 'seasons']);
      deq(Object.keys(before.seasons[0]), ['type', 'start', 'rates']);

      const [after] = await getDocuments('2021 Seasons', { parameters: { code: 'DC' } });
      deq(Object.keys(after), ['code', 'name', 'opened', 'seasons']);
      deq(Object.keys(after.seasons[0]), ['type', 'start', 'capacity', 'rates']);
    });

    it('should add a field under an alias', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_SELECTED_PROJECTION, ADD_PARK_CHANGE_SET, transform(ALTER_PARKS).set('0.add', { fields: [{ field: 'name', as: 'title' }] }), ADD_SEASON_CHANGE_SET);

      const [after] = await getDocuments('2020 Seasons', { parameters: { code: 'DC' } });
      deq(Object.keys(after), ['code', 'name', 'title', 'seasons']);
      eq(after.title, 'Devon Cliffs');
    });

    it('should add a nest from since', async (t) => {
      const seasons = { entity: 'season@1', on: { park_code: 'code' }, fields: ['type', 'start'], order: [{ field: 'start' }] };
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_PARK_PROJECTION, ADD_PARK_CHANGE_SET, transform(ALTER_PARKS).set('0.add', { nest: { seasons } }), ADD_SEASON_CHANGE_SET);

      const [before] = await getDocuments('2019 Parks', { parameters: { code: 'PV' } });
      deq(Object.keys(before), ['code', 'name']);

      const [after] = await getDocuments('2020 Seasons', { parameters: { code: 'PV' } });
      deq(after, {
        code: 'PV',
        name: 'Primrose Valley',
        seasons: [
          { type: 'Guests', start: new Date('2019-03-15T00:00:00Z') },
          { type: 'Owners', start: new Date('2020-03-01T00:00:00Z') },
        ],
      });
    });

    it('should add the entity of a new nest to the change log', async (t) => {
      const seasons = { entity: 'season@1', on: { park_code: 'code' } };
      const parkOnly = transform(transform(ADD_PARK_CHANGE_SET).del('0.changes.2')).del('0.changes.1');
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_PARK_PROJECTION, parkOnly, transform(ALTER_PARKS).set('0.add', { nest: { seasons } }), ADD_SEASON_CHANGE_SET);

      const changeLog = await filby.getChangeLog(await filby.getProjection('Parks', 1));
      deq(changeLog.map(({ description }) => description), ['2019 Parks', '2020 Seasons']);
    });

    it('should add a nest to an existing nest', async (t) => {
      const rates = { entity: 'rate@1', on: { park_code: 'park_code', season_type: 'type' }, order: [{ field: 'band' }] };
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_SEASON_PROJECTION, ADD_PARK_CHANGE_SET, transform(ALTER_PARKS).set('0.add', { nest: { seasons: { nest: { rates } } } }), ADD_SEASON_CHANGE_SET);

      const [before] = await getDocuments('2019 Parks', { parameters: { code: 'DC' } });
      deq(before.seasons.map(Object.keys), [['type', 'start', 'end'], ['type', 'start', 'end'], ['type', 'start', 'end']]);

      const [after] = await getDocuments('2020 Seasons', { parameters: { code: 'DC' } });
      deq(after.seasons.map(({ type, rates: r }) => ({ type, bands: r.map(({ band }) => band) })), [
        { type: 'Guests', bands: ['A', 'B'] },
        { type: 'Owners', bands: [] },
        { type: 'Guests', bands: ['A', 'B'] },
      ]);
    });

    it('should add a lookup from since', async (t) => {
      const park = { entity: 'park@1', on: { code: 'park_code' }, fields: ['name'] };
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_NESTED_PROJECTION, ADD_PARK_CHANGE_SET, transform(ALTER_PARKS).set('0.add', { nest: { seasons: { lookup: { park } } } }), ADD_SEASON_CHANGE_SET);

      const [before] = await getDocuments('2019 Parks', { parameters: { code: 'PV' } });
      deq(Object.keys(before.seasons[0]), ['type', 'start', 'end', 'rates']);

      const [after] = await getDocuments('2020 Seasons', { parameters: { code: 'PV' } });
      deq(Object.keys(after.seasons[0]), ['type', 'start', 'end', 'rates', 'park']);
      deq(after.seasons[0].park, { name: 'Primrose Valley' });
    });

    it('should add fields to an existing lookup', async (t) => {
      const park = { entity: 'park@1', on: { code: 'park_code' }, fields: ['code'] };
      const projection = transform(ADD_NESTED_PROJECTION).set('0.nest.seasons.lookup', { park });
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, projection, ADD_PARK_CHANGE_SET, transform(ALTER_PARKS).set('0.add', { nest: { seasons: { lookup: { park: { fields: ['name'] } } } } }), ADD_SEASON_CHANGE_SET);

      const [before] = await getDocuments('2019 Parks', { parameters: { code: 'PV' } });
      deq(before.seasons[0].park, { code: 'PV' });

      const [after] = await getDocuments('2020 Seasons', { parameters: { code: 'PV' } });
      deq(after.seasons[0].park, { code: 'PV', name: 'Primrose Valley' });
    });

    it('should add a nest and a lookup to an existing lookup from since', async (t) => {
      const park = { entity: 'park@1', on: { code: 'park_code' }, fields: ['name'] };
      const add = { nest: { seasons: { lookup: { park: { nest: { rates: { entity: 'rate@1', on: { park_code: 'code' }, fields: ['band'] } }, lookup: { twin: { entity: 'park@1', on: { code: 'code' } } } } } } } };
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).set('0.nest.seasons.lookup', { park }), ADD_PARK_CHANGE_SET, transform(ALTER_PARKS).set('0.add', add), ADD_SEASON_CHANGE_SET);

      const [before] = await getDocuments('2019 Parks', { parameters: { code: 'PV' } });
      deq(before.seasons[0].park, { name: 'Primrose Valley' });

      const [after] = await getDocuments('2020 Seasons', { parameters: { code: 'PV' } });
      deq(after.seasons[0].park, { name: 'Primrose Valley', rates: [{ band: 'A' }], twin: { name: 'Primrose Valley' } });
    });

    it('should reject a nest added to a lookup that already carries a property with its name', async (t) => {
      const park = { entity: 'park@1', on: { code: 'park_code' }, fields: [{ field: 'name', as: 'title' }] };
      const add = { nest: { seasons: { lookup: { park: { nest: { title: { entity: 'rate@1', on: { park_code: 'code' } } } } } } } };
      await rejects(() => filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).set('0.nest.seasons.lookup', { park }), transform(ALTER_PARKS).set('0.add', add)), (err) => {
        eq(err.message, "Projection 'Parks v1' lookup 'seasons.park' already carries a property named 'title'");
        return true;
      });
    });

    it('should add parameters that work at change set ids before since', async (t) => {
      const parameters = { name: { field: 'name', match: 'prefix' }, season: { field: 'seasons.type' } };
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_NESTED_PROJECTION, ADD_PARK_CHANGE_SET, transform(ALTER_PARKS).set('0.add', { parameters }), ADD_SEASON_CHANGE_SET);

      const projection = await filby.getProjection('Parks', 1);
      const changeSetId = await getChangeSetId('2019 Parks');
      const byName = await filby.getDocuments(projection, changeSetId, { parameters: { name: 'Pr' } });
      deq(byName.documents.map(({ code }) => code), ['PV']);

      const bySeason = await filby.getDocuments(projection, changeSetId, { parameters: { season: 'Owners' } });
      deq(bySeason.documents.map(({ code }) => code), ['DC']);

      const combined = await filby.getDocuments(projection, changeSetId, { parameters: { code: 'DC', name: 'Pr' } });
      deq(combined.documents, []);

      const paged = await filby.getDocuments(projection, changeSetId, { parameters: { season: 'Guests' }, pageOffset: 1, pageSize: 5 });
      deq(paged.documents.map(({ code }) => code), ['PV']);
      eq(paged.total, 2);
    });

    it('should add a parameter on a nest added by the same operation', async (t) => {
      const seasons = { entity: 'season@1', on: { park_code: 'code' } };
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_PARK_PROJECTION, ADD_PARK_CHANGE_SET, transform(ALTER_PARKS).set('0.add', { nest: { seasons }, parameters: { season: { field: 'seasons.type' } } }));

      const projection = await filby.getProjection('Parks', 1);
      const { documents } = await filby.getDocuments(projection, await getChangeSetId('2019 Parks'), { parameters: { season: 'Guests' } });
      deq(documents, [
        { code: 'DC', name: 'Devon Cliffs' },
        { code: 'PV', name: 'Primrose Valley' },
      ]);
    });

    it('should leave the projection version, hooks and notifications unchanged', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_SELECTED_PROJECTION, ADD_HOOK_ADD_PROJECTION, ADD_PARK_CHANGE_SET, ALTER_PARK);
      const notifications = await countNotifications();

      await fs.promises.unlink(path.join(path.resolve(filby.config.migrations[0]), `001.${t.name.replace(/ /g, '-')}.yaml`.toLowerCase()));
      await filby.applyYaml('alter', transform(ALTER_PARKS).del('0.add.nest'));

      eq(await countNotifications(), notifications);
      deq((await filby.getProjections()).map(({ name, version }) => ({ name, version })), [{ name: 'Parks', version: 1 }]);
    });

    it('should leave added fields and nests out of documents before since when the projection is altered during the request', async (t) => {
      await filby.applyYaml('setup', ADD_PARK_ENTITIES, ADD_SELECTED_PROJECTION, ADD_PARK_CHANGE_SET, ALTER_PARK);
      await fs.promises.unlink(path.join(path.resolve(filby.config.migrations[0]), '001.setup.yaml'));
      const projection = await filby.getProjection('Parks', 1);
      const changeSetId = await getChangeSetId('2019 Parks');

      const park = { entity: 'park@1', on: { code: 'park_code' } };
      const alteration = transform(ALTER_PARKS).set('0.add', { fields: ['opened'], nest: { seasons: { lookup: { park } } } });
      const withTransaction = filby.withTransaction;
      let altered = false;
      const query = (tx) => async (config, values) => {
        if (!altered && (config.text ?? config).includes('get_parks_v1')) {
          altered = true;
          await filby.applyYaml(t.name, alteration, ADD_SEASON_CHANGE_SET);
        }
        return tx.query(config, values);
      };
      filby.withTransaction = (callback) => withTransaction.call(filby, (tx) => callback({ query: query(tx), getTypeParser: (oid, format) => tx.getTypeParser(oid, format) }));
      const { documents: [before] } = await filby.getDocuments(projection, changeSetId, { parameters: { code: 'DC' } }).finally(() => { filby.withTransaction = withTransaction; });

      ok(altered);
      deq(Object.keys(before), ['code', 'name', 'seasons']);
      deq(Object.keys(before.seasons[0]), ['type', 'start', 'rates']);

      const { documents: [after] } = await filby.getDocuments(projection, await getChangeSetId('2020 Seasons'), { parameters: { code: 'DC' } });
      deq(Object.keys(after), ['code', 'name', 'opened', 'seasons']);
      deq(Object.keys(after.seasons[0]), ['type', 'start', 'rates', 'park']);
    });

    it('should page documents as requested when a parameter is added during the request', async (t) => {
      await filby.applyYaml('setup', ADD_PARK_ENTITIES, ADD_NESTED_PROJECTION, ADD_PARK_CHANGE_SET);
      await fs.promises.unlink(path.join(path.resolve(filby.config.migrations[0]), '001.setup.yaml'));
      const projection = await filby.getProjection('Parks', 1);
      const changeSetId = await getChangeSetId('2019 Parks');

      const withTransaction = filby.withTransaction;
      let altered = false;
      const query = (tx) => async (config, values) => {
        if (!altered && (config.text ?? config).includes('get_parks_v1')) {
          altered = true;
          await filby.applyYaml(t.name, transform(ALTER_PARKS).set('0.add', { parameters: { name: { field: 'name', match: 'prefix' } } }));
        }
        return tx.query(config, values);
      };
      filby.withTransaction = (callback) => withTransaction.call(filby, (tx) => callback({ query: query(tx), getTypeParser: (oid, format) => tx.getTypeParser(oid, format) }));
      const { documents, total } = await filby.getDocuments(projection, changeSetId, { pageOffset: 1, pageSize: 1 }).finally(() => { filby.withTransaction = withTransaction; });

      ok(altered);
      deq(documents.map(({ code }) => code), ['GA']);
      eq(total, 3);
    });

    it('should leave added fields out of exported documents before since', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_SELECTED_PROJECTION, ADD_PARK_CHANGE_SET, ALTER_PARK, ALTER_SEASON, ALTER_PARKS, ADD_SEASON_CHANGE_SET);

      const { documents } = await filby.export(await filby.getProjection('Parks', 1));
      deq(Object.keys(documents[await getChangeSetId('2019 Parks')][0]), ['code', 'name', 'seasons']);
      deq(Object.keys(documents[await getChangeSetId('2020 Seasons')][0]), ['code', 'name', 'opened', 'seasons']);
    });

    it('should describe additions in the projection declaration', async (t) => {
      const park = { entity: 'park@1', on: { code: 'park_code' } };
      const add = { fields: ['opened'], nest: { seasons: { fields: ['capacity'], lookup: { park } } }, parameters: { name: { field: 'name', match: 'prefix' } } };
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_SELECTED_PROJECTION, ADD_PARK_CHANGE_SET, ALTER_PARK, ALTER_SEASON, transform(ALTER_PARKS).set('0.add', add), ADD_SEASON_CHANGE_SET);
      const since = await getChangeSetId('2020 Seasons');

      const declaration = await (await filby.fetchAdmin(new Request('http://localhost/projections/Parks/v1'))).json();
      deq(declaration.fields, [
        { field: 'code', as: 'code', since: null },
        { field: 'name', as: 'name', since: null },
        { field: 'opened', as: 'opened', since },
      ]);
      deq(declaration.parameters.map(({ name, since: parameterSince }) => ({ name, since: parameterSince })), [
        { name: 'code', since: null },
        { name: 'name', since },
      ]);
      const [seasons] = declaration.nests;
      eq(seasons.since, null);
      deq(seasons.fields, [
        { field: 'type', as: 'type', since: null },
        { field: 'start', as: 'start', since: null },
        { field: 'capacity', as: 'capacity', since },
      ]);
      deq(seasons.nests.map(({ name, since: nestSince }) => ({ name, since: nestSince })), [
        { name: 'rates', since: null },
        { name: 'park', since },
      ]);
    });

    it('should describe additions in the OpenAPI document', async (t) => {
      const park = { entity: 'park@1', on: { code: 'park_code' } };
      const add = { fields: ['opened'], nest: { seasons: { fields: ['capacity'], lookup: { park } } }, parameters: { name: { field: 'name', match: 'prefix' } } };
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_SELECTED_PROJECTION, ADD_PARK_CHANGE_SET, ALTER_PARK, ALTER_SEASON, transform(ALTER_PARKS).set('0.add', add), ADD_SEASON_CHANGE_SET);
      const since = await getChangeSetId('2020 Seasons');

      const document = await (await filby.fetchProjections(new Request('http://localhost/openapi.json'))).json();
      const { get } = document.paths['/projections/Parks/v1'];
      const schema = get.responses[200].content['application/json'].schema.items;
      deq(schema.properties.opened, { type: ['string', 'null'], format: 'date', 'x-filby-since': since });
      deq(schema.required, ['code', 'seasons']);
      const seasons = schema.properties.seasons.items;
      deq(seasons.properties.capacity, { type: ['integer', 'null'], 'x-filby-since': since });
      eq(seasons.properties.park['x-filby-since'], since);
      deq(seasons.required, ['type', 'start', 'rates']);
      deq(get.parameters.find(({ name }) => name === 'name'), { name: 'name', in: 'query', schema: { type: 'string' } });
      ok((await new Validator().validate(document)).valid);
    });

    it('should reject fields for a root that does not declare them', async (t) => {
      await rejects(filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_NESTED_PROJECTION, ALTER_PARK, transform(ALTER_PARKS).del('0.add.nest')), (err) => {
        eq(err.message, "Projection 'Parks v1' does not declare fields, so it already carries every field of entity 'park v1'");
        return true;
      });
    });

    it('should reject fields for a nest that does not declare them', async (t) => {
      await rejects(filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_NESTED_PROJECTION, ALTER_SEASON, transform(ALTER_PARKS).del('0.add.fields')), (err) => {
        eq(err.message, "Projection 'Parks v1' nest 'seasons' does not declare fields, so it already carries every field of entity 'season v1'");
        return true;
      });
    });

    it('should reject a field the level already carries', async (t) => {
      await rejects(filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_SELECTED_PROJECTION, transform(ALTER_PARKS).set('0.add', { fields: ['Name'] })), (err) => {
        eq(err.message, "Projection 'Parks v1' already carries a property named 'name'");
        return true;
      });

      await rejects(filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_SELECTED_PROJECTION, transform(ALTER_PARKS).set('0.add', { fields: [{ field: 'code', as: 'seasons' }] })), (err) => {
        eq(err.message, "Projection 'Parks v1' already carries a property named 'seasons'");
        return true;
      });

      await rejects(filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_SELECTED_PROJECTION, transform(ALTER_PARKS).set('0.add', { nest: { seasons: { fields: ['type'] } } })), (err) => {
        eq(err.message, "Projection 'Parks v1' nest 'seasons' already carries a property named 'type'");
        return true;
      });
    });

    it('should reject a property with the name of a field that a nest joins on', async (t) => {
      const projection = transform(ADD_SELECTED_PROJECTION).set('0.fields', ['name']);
      await rejects(filby.applyYaml(t.name, ADD_PARK_ENTITIES, projection, transform(ALTER_PARKS).set('0.add', { fields: [{ field: 'name', as: 'code' }] })), (err) => {
        eq(err.message, "Projection 'Parks v1' property 'code' has the same name as the field 'code' that nest 'seasons' joins on");
        return true;
      });
    });

    it('should reject a field the entity does not have', async (t) => {
      await rejects(filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_SELECTED_PROJECTION, transform(ALTER_PARKS).set('0.add', { fields: ['closed'] })), (err) => {
        eq(err.message, "Projection 'Parks v1' selects a non existent field 'closed' of entity 'park v1'; existing fields are 'code', 'name'");
        return true;
      });
    });

    it('should reject a new nest with the name of an existing nest', async (t) => {
      const seasons = { entity: 'season@1', on: { park_code: 'code' } };
      await rejects(filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_NESTED_PROJECTION, transform(ALTER_PARKS).set('0.add', { nest: { seasons } })), (err) => {
        eq(err.message, "Projection 'Parks v1' already has nest 'seasons'");
        return true;
      });
    });

    it('should reject a new nest with the name of an existing property', async (t) => {
      const name = { entity: 'season@1', on: { park_code: 'code' } };
      await rejects(filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_SELECTED_PROJECTION, transform(ALTER_PARKS).set('0.add', { nest: { name } })), (err) => {
        eq(err.message, "Projection 'Parks v1' nest 'name' has the same name as the field 'name' of entity 'park v1'");
        return true;
      });
    });

    it('should reject additions to a nest that does not exist', async (t) => {
      await rejects(filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_PARK_PROJECTION, transform(ALTER_PARKS).set('0.add', { nest: { seasons: { fields: ['type'] } } })), (err) => {
        eq(err.message, "Projection 'Parks v1' has no nest 'seasons'; a new nest needs 'entity' and 'on'");
        return true;
      });
    });

    it('should reject an added nest or lookup with a reserved name, at the root and beneath a nest', async (t) => {
      const rates = { entity: 'rate@1', on: { park_code: 'park_code', season_type: 'type' } };
      const twin = { entity: 'park@1', on: { code: 'code' } };
      const park = { entity: 'park@1', on: { code: 'park_code' } };
      const additions = [
        [{ nest: { fby_shallow: { entity: 'season@1', on: { park_code: 'code' } } } }, "nest 'fby_shallow'"],
        [{ lookup: { 'FBY Twin': twin } }, "lookup 'FBY Twin'"],
        [{ nest: { seasons: { nest: { 'Fby Rates': rates } } } }, "nest 'seasons.Fby Rates'"],
        [{ nest: { seasons: { lookup: { fby_park: park } } } }, "lookup 'seasons.fby_park'"],
      ];
      for (const [add, subject] of additions) {
        await rejects(filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_NESTED_PROJECTION, transform(ALTER_PARKS).set('0.add', add)), (err) => {
          eq(err.message, `Projection 'Parks v1' ${subject} uses a reserved name`);
          return true;
        });
      }
    });

    it('should reject an added parameter with the same name as a bound of a range parameter', async (t) => {
      const projection = transform(ADD_NESTED_PROJECTION).set('0.parameters', { started: { field: 'seasons.start', match: 'range' } });
      await rejects(filby.applyYaml(t.name, ADD_PARK_ENTITIES, projection, transform(ALTER_PARKS).set('0.add', { parameters: { started_from: { field: 'name' } } })), (err) => {
        eq(err.message, "Projection 'Parks v1' parameter 'started_from' has the same name as a bound of range parameter 'started'");
        return true;
      });
    });

    it('should reject a parameter the projection already has', async (t) => {
      await rejects(filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_NESTED_PROJECTION, transform(ALTER_PARKS).set('0.add', { parameters: { Code: { field: 'name' } } })), (err) => {
        eq(err.message, "Projection 'Parks v1' already has parameter 'code'");
        return true;
      });
    });

    it('should reject a parameter with a reserved name', async (t) => {
      for (const name of ['fby_anything', 'FBY Page']) {
        await rejects(filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_NESTED_PROJECTION, transform(ALTER_PARKS).set('0.add', { parameters: { [name]: { field: 'name' } } })), (err) => {
          eq(err.message, `Projection 'Parks v1' parameter '${name}' uses a reserved name`);
          return true;
        });
      }
    });

    it('should reject a parameter on a nest that does not exist', async (t) => {
      await rejects(filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_PARK_PROJECTION, transform(ALTER_PARKS).set('0.add', { parameters: { season: { field: 'seasons.type' } } })), (err) => {
        eq(err.message, "Projection 'Parks v1' parameter 'season' path 'seasons.type' references a non existent nest or lookup 'seasons'");
        return true;
      });
    });

    it('should reject changes outside add', async (t) => {
      await rejects(filby.applyYaml(t.name, transform(ALTER_PARKS).set('0.fields', ['code'])), (err) => {
        eq(err.message, "001.should-reject-changes-outside-add.yaml: /0 must NOT have additional property 'fields'");
        return true;
      });

      await rejects(filby.applyYaml(t.name, transform(ALTER_PARKS).set('0.add.order', [{ field: 'code' }])), (err) => {
        eq(err.message, "001.should-reject-changes-outside-add.yaml: /0/add must NOT have additional property 'order'");
        return true;
      });

      await rejects(filby.applyYaml(t.name, transform(ALTER_PARKS).set('0.add.paging', { page_size: 1, page_max: 1 })), (err) => {
        eq(err.message, "001.should-reject-changes-outside-add.yaml: /0/add must NOT have additional property 'paging'");
        return true;
      });

      await rejects(filby.applyYaml(t.name, transform(ALTER_PARKS).set('0.add.nest.seasons.order', [{ field: 'type' }])), (err) => {
        eq(err.message, "001.should-reject-changes-outside-add.yaml: /0/add/nest/seasons must NOT have additional property 'order'");
        return true;
      });

      await rejects(filby.applyYaml(t.name, transform(ALTER_PARKS).set('0.add.nest.seasons.on', { park_code: 'code' })), (err) => {
        eq(err.message, "001.should-reject-changes-outside-add.yaml: /0/add/nest/seasons must NOT have additional property 'on'");
        return true;
      });
    });

    it('should require something to add', async (t) => {
      await rejects(filby.applyYaml(t.name, transform(ALTER_PARKS).set('0.add', {})), (err) => {
        eq(err.message, '001.should-require-something-to-add.yaml: /0/add must NOT have fewer than 1 properties');
        return true;
      });
    });

    it('should reject a projection that does not exist', async (t) => {
      await rejects(filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_SELECTED_PROJECTION, transform(ALTER_PARKS).set('0.version', 2)), (err) => {
        eq(err.message, "Projection 'Parks v2' does not exist; existing projections are 'Parks v1'");
        return true;
      });
    });

    it('should reject a dropped projection', async (t) => {
      const drop = transform(DROP_PROJECTION).set('0.name', 'Parks');
      await rejects(filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_SELECTED_PROJECTION, drop, ALTER_PARKS), (err) => {
        eq(err.message, "Projection 'Parks v1' was dropped and cannot be altered");
        return true;
      });
    });

    it('should reject a custom SQL projection', async (t) => {
      const customProjection = transform(ADD_PROJECTION).set('0', { operation: 'ADD_PROJECTION', name: 'Parks', version: 1, dependencies: [{ entity: 'park', version: 1 }], query: 'SELECT code FROM get_park_v1_aggregate(fby_change_set_id)' });
      await rejects(filby.applyYaml(t.name, ADD_PARK_ENTITIES, customProjection, transform(ALTER_PARKS).set('0.add', { parameters: { name: { field: 'name' } } })), (err) => {
        eq(err.message, "Projection 'Parks v1' is a custom SQL projection and cannot be altered");
        return true;
      });
    });

    it('should reject a query', async (t) => {
      await rejects(filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_NESTED_PROJECTION, transform(ALTER_PARKS).set('0.query', 'SELECT code FROM get_park_v1_aggregate(fby_change_set_id)')), (err) => {
        ok(/^001\.should-reject-a-query\.yaml: \/\d+ must NOT have additional property 'query'$/.test(err.message), err.message);
        return true;
      });
    });

    async function getDocuments(description, options) {
      const projection = await filby.getProjection('Parks', 1);
      const { documents } = await filby.getDocuments(projection, await getChangeSetId(description), { pageSize: 3, ...options });
      return documents;
    }
  });

  describe('Drop Projection', () => {

    it('should drop the generated function', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, DROP_PROJECTION);
      ok(!await hasFunction('get_vat_rates_v1'));
    });

    it('should drop a nested projection with its nested entities at every depth', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_NESTED_PROJECTION, transform(DROP_PROJECTION).set('0.name', 'Parks'));
      ok(!await hasFunction('get_parks_v1'));

      const { rows: nests } = await filby.withTransaction((tx) => tx.query('SELECT * FROM fby_projection_nest'));
      eq(nests.length, 0);
      const { rows: joins } = await filby.withTransaction((tx) => tx.query('SELECT * FROM fby_projection_nest_on'));
      eq(joins.length, 0);

      await filby.applyYaml(t.name, transform(ADD_NESTED_PROJECTION).set('0.version', 2));
      ok(await hasFunction('get_parks_v2'));
    });

    it('should drop the function of a custom SQL projection', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION);
      ok(await hasFunction('get_vat_rates_v1'));

      await filby.applyYaml(t.name, DROP_PROJECTION);
      ok(!await hasFunction('get_vat_rates_v1'));
    });

    it('should leave a hand written function with the same name in place', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION);
      await filby.withTransaction((tx) => tx.query('UPDATE fby_projection SET query = NULL'));

      await filby.applyYaml(t.name, DROP_PROJECTION);
      ok(await hasFunction('get_vat_rates_v1'));
    });

    it('should drop projection', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION, DROP_PROJECTION);
      deq(await filby.getProjections(), []);
      eq(await filby.getProjection('VAT Rates', 1), undefined);
    });

    it('should reject adding a dropped projection name and version again', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1, DROP_PROJECTION);

      await rejects(() => filby.applyYaml(t.name, transform(ADD_ROOT_PROJECTION).set('0.fields', ['rate'])), (err) => {
        eq(err.message, "Projection 'VAT Rates v1' was dropped and cannot be added again; use version 2");
        return true;
      });
    });

    it('should suggest the version after the highest version of the dropped projection', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION, transform(ADD_PROJECTION).set('0.version', 3), DROP_PROJECTION);

      await rejects(() => filby.applyYaml(t.name, ADD_PROJECTION), (err) => {
        eq(err.message, "Projection 'VAT Rates v1' was dropped and cannot be added again; use version 4");
        return true;
      });
    });

    it('should report a projection that was already dropped', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION, DROP_PROJECTION);

      await rejects(() => filby.applyYaml(t.name, DROP_PROJECTION), (err) => {
        eq(err.message, "Projection 'VAT Rates v1' was already dropped");
        return true;
      });
    });

    it('should report a projection that was already dropped when its name contains a percent sign', async (t) => {
      const ADD_PERCENT_PROJECTION = transform(ADD_PROJECTION).set('0.name', '100% VAT Rates');
      const DROP_PERCENT_PROJECTION = transform(DROP_PROJECTION).set('0.name', '100% VAT Rates');
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_PERCENT_PROJECTION, DROP_PERCENT_PROJECTION);

      await rejects(() => filby.applyYaml(t.name, DROP_PERCENT_PROJECTION), (err) => {
        eq(err.message, "Projection '100% VAT Rates v1' was already dropped");
        return true;
      });
    });

    it('should allow a projection whose identifiers matched a dropped projection', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, DROP_PROJECTION, transform(ADD_ROOT_PROJECTION).set('0.name', 'VAT_Rates'));
      ok(await hasFunction('get_vat_rates_v1'));
      deq((await filby.getProjections()).map(({ name }) => name), ['VAT_Rates']);
    });

    it('should not find a dropped projection when adding a hook', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION, DROP_PROJECTION, ADD_HOOK_CHANGE_SET_PROJECTION), (err) => {
        eq(err.message, "Hook 'sns/add-change-set/vat-rates-v1' references a non existent projection 'VAT Rates v1'; no projections exist");
        return true;
      });
    });

    it('should not suggest a dropped projection', async (t) => {
      await rejects(() => filby.applyYaml(
        t.name,
        ADD_ENTITY,
        ADD_PROJECTION,
        transform(ADD_PROJECTION).set('0.version', 2),
        DROP_PROJECTION,
        transform(ADD_HOOK_CHANGE_SET_PROJECTION).set('0.projection', 'vat rates'),
      ), (err) => {
        eq(err.message, "Hook 'sns/add-change-set/vat-rates-v1' references a non existent projection 'vat rates v1'; existing projections are 'VAT Rates v2'");
        return true;
      });
    });

    it('should delete hooks scoped to the projection', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION, ADD_HOOK_CHANGE_SET_PROJECTION, ADD_HOOK_CHANGE_SET_GENERAL, DROP_PROJECTION);

      const { rows: hooks } = await filby.withTransaction((tx) => tx.query('SELECT name FROM fby_hook'));
      deq(hooks, [{ name: 'sns/add-change-set/*' }]);
    });

    it('should allow the root entity to be dropped once the projection is dropped', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, DROP_PROJECTION, DROP_ENTITY);
      ok(!await hasTable('vat_rate_v1'));
    });

    it('should allow a dependency to be dropped once the projection is dropped', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION, DROP_PROJECTION, DROP_ENTITY);
      ok(!await hasTable('vat_rate_v1'));
    });

    it('should allow nested entities to be dropped once the projection is dropped', async (t) => {
      await filby.applyYaml(
        t.name,
        ADD_PARK_ENTITIES,
        ADD_NESTED_PROJECTION,
        transform(DROP_PROJECTION).set('0.name', 'Parks'),
        transform(DROP_ENTITY).set('0.name', 'rate'),
        transform(DROP_ENTITY).set('0.name', 'season'),
        transform(DROP_ENTITY).set('0.name', 'park'),
      );
      ok(!await hasTable('park_v1'));
      ok(!await hasTable('season_v1'));
      ok(!await hasTable('rate_v1'));
    });

    it('should leave a dropped projection out of the change log and change set notifications', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION, ADD_HOOK_CHANGE_SET_GENERAL, DROP_PROJECTION, ADD_CHANGE_SET_1);

      eq(await countNotifications(), 0);
      const { rows } = await filby.withTransaction((tx) => tx.query("SELECT * FROM fby_projection_change_log_vw WHERE projection_name = 'VAT Rates'"));
      eq(rows.length, 0);
    });

    it('should not export a dropped projection', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);
      const projection = await filby.getProjection('VAT Rates', 1);
      await applyLaterYaml(t.name, DROP_PROJECTION);

      await rejects(() => filby.export(projection), (err) => {
        eq(err.message, "Projection 'VAT Rates v1' does not exist");
        return true;
      });
    });

    it('should schedule notifications', async (t) => {
      const checkpoint = await getDatabaseTime();
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION, ADD_HOOK_DROP_PROJECTION, DROP_PROJECTION);

      const notifications = await getNotifications();

      eq(notifications.length, 1);
      assertNotification(notifications[0], {
        hook_name: 'sns/drop-projection',
        event: 'DROP_PROJECTION',
        projection_name: 'VAT Rates',
        projection_version: 1,
        scheduled_for: checkpoint,
        attempts: 0,
        status: 'PENDING',
        last_attempted: null,
        last_error: null,
      });
    });

    it('should delete notifications', async (t) => {
      await filby.applyYaml(
        t.name,
        ADD_ENTITY,
        ADD_HOOK_ADD_PROJECTION,
        ADD_PROJECTION,
        ADD_HOOK_CHANGE_SET_GENERAL,
        ADD_HOOK_CHANGE_SET_PROJECTION,
        ADD_CHANGE_SET_1,
        ADD_HOOK_DROP_PROJECTION,
      );

      const countBefore = await countNotifications();
      eq(countBefore, 3);

      await filby.applyYaml(t.name, DROP_PROJECTION);

      const countAfter = await countNotifications();
      // -1 for deletion of the CHANGE_SET_PROJECTION notification via cascade
      // -1 for deletion of the CHANGE_SET_GENERAL manual
      // -1 for deletion of the ADD_PROJECTION manual
      // +1 for the DROP_PROJECTION notification
      eq(countAfter, 1);
    });

    it('should ignore other projections', async (t) => {
      const ADD_ANOTHER_PROJETION = `
- operation: ADD_PROJECTION
  name: VAT Rates
  version: 2
  dependencies:
  - entity: VAT Rate
    version: 1
  query: SELECT type, rate FROM get_vat_rate_v1_aggregate(fby_change_set_id) ORDER BY type
`;
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION, ADD_ANOTHER_PROJETION, DROP_PROJECTION);
      deq((await filby.getProjections()).map(({ version }) => version), [2]);
    });

    it('should require a name', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(DROP_PROJECTION).del('0.name')), (err) => {
        eq(err.message, "001.should-require-a-name.yaml: /0 must have required property 'name'");
        return true;
      });
    });

    it('should require name to be a string', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(DROP_PROJECTION).set('0.name', 1)), (err) => {
        eq(err.message, "001.should-require-name-to-be-a-string.yaml: /0/name must be of type 'string'");
        return true;
      });
    });

    it('should escape name', async (t) => {
      await filby.applyYaml(
        t.name,
        ADD_ENTITY,
        transform(ADD_PROJECTION).set('0.name', "pwned', 1);RAISE EXCEPTION $💀$You have been pwned!$💀$;"),
        transform(DROP_PROJECTION).set('0.name', "pwned', 1);RAISE EXCEPTION $💀$You have been pwned!$💀$;"),
      );

      deq(await filby.getProjections(), []);
    });

    it('should require a version', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(DROP_PROJECTION).del('0.version')), (err) => {
        eq(err.message, "001.should-require-a-version.yaml: /0 must have required property 'version'");
        return true;
      });
    });

    it('should require version to be an integer', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(DROP_PROJECTION).set('0.version', 1.1)), (err) => {
        eq(err.message, "001.should-require-version-to-be-an-integer.yaml: /0/version must be of type 'integer'");
        return true;
      });
    });

    it('should report missing projections', async (t) => {
      await rejects(() => filby.applyYaml(t.name, DROP_PROJECTION), (err) => {
        eq(err.message, "Projection 'VAT Rates v1' does not exist");
        return true;
      });
    });

    it('should allow a description', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION, transform(DROP_PROJECTION).merge('0.description', 'wombat'));
    });

    it('should require description to be a string', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(DROP_PROJECTION).merge('0.description', 1)), (err) => {
        eq(err.message, "001.should-require-description-to-be-a-string.yaml: /0/description must be of type 'string'");
        return true;
      });
    });

    it('should forbid additional properties', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(DROP_PROJECTION).merge('0', { wombat: 1 })), (err) => {
        eq(err.message, "001.should-forbid-additional-properties.yaml: /0 must NOT have additional property 'wombat'");
        return true;
      });
    });

    async function applyLaterYaml(name, ...script) {
      const slug = name.replace(/ /g, '-').toLowerCase();
      await fs.promises.unlink(path.join(import.meta.dirname, 'migrations', `001.${slug}.yaml`));
      await fs.promises.writeFile(path.join(import.meta.dirname, 'migrations', `002.${slug}.yaml`), script.join('\n'), { encoding: 'utf-8' });
      return filby.init();
    }
  });

  describe('Add Change Set', () => {

    it('should add a change set', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_CHANGE_SET_1);

      const frames = await getDataFrames('2020 VAT Rates');
      eq(frames.length, 3);
      deq(frames[0], {
        description: '2020 VAT Rates',
        effective: new Date('2020-04-05T00:00:00.000Z'),
        entity: 'VAT Rate',
        version: 1,
        action: 'SET',
        type: 'standard',
        rate: 0.10,
      });
    });

    it('should schedule notifications', async (t) => {
      const checkpoint = await getDatabaseTime();
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION, ADD_HOOK_CHANGE_SET_PROJECTION, ADD_HOOK_CHANGE_SET_GENERAL, ADD_CHANGE_SET_1);

      const notifications = await getNotifications();

      eq(notifications.length, 2);
      assertNotification(notifications[0], {
        hook_name: 'sns/add-change-set/vat-rates-v1',
        event: 'ADD_CHANGE_SET',
        projection_name: 'VAT Rates',
        projection_version: 1,
        scheduled_for: checkpoint,
        attempts: 0,
        status: 'PENDING',
        last_attempted: null,
        last_error: null,
      });

      assertNotification(notifications[1], {
        hook_name: 'sns/add-change-set/*',
        event: 'ADD_CHANGE_SET',
        projection_name: 'VAT Rates',
        projection_version: 1,
        scheduled_for: checkpoint,
        attempts: 0,
        status: 'PENDING',
        last_attempted: null,
        last_error: null,
      });
    });

    it('should require a description', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_CHANGE_SET_1).del('0.description')), (err) => {
        eq(err.message, "001.should-require-a-description.yaml: /0 must have required property 'description'");
        return true;
      });
    });

    it('should require description to be a string', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_CHANGE_SET_1).set('0.description', 1)), (err) => {
        eq(err.message, "001.should-require-description-to-be-a-string.yaml: /0/description must be of type 'string'");
        return true;
      });
    });

    it('should escape description', async (t) => {
      const injection = "pwned', 1);RAISE EXCEPTION $💀$You have been pwned!$💀$;";
      await filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_CHANGE_SET_1).set('0.description', injection));

      const frames = await getDataFrames(injection);
      eq(frames.length, 3);
      deq(frames[0], {
        description: injection,
        effective: new Date('2020-04-05T00:00:00.000Z'),
        entity: 'VAT Rate',
        version: 1,
        action: 'SET',
        type: 'standard',
        rate: 0.10,
      });
    });

    it("should escape the migration file's name", async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_CHANGE_SET_1);

      const { rows } = await filby.withTransaction((tx) => tx.query('SELECT migration FROM fby_change_set'));
      deq(rows, [{ migration: "001.should-escape-the-migration-file's-name.yaml" }]);
    });

    it('should require an effective date', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_CHANGE_SET_1).del('0.effective')), (err) => {
        eq(err.message, "001.should-require-an-effective-date.yaml: /0 must have required property 'effective'");
        return true;
      });
    });

    it('should require effective to be a string', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_CHANGE_SET_1).set('0.effective', 1)), (err) => {
        eq(err.message, "001.should-require-effective-to-be-a-string.yaml: /0/effective must be of type 'string'");
        return true;
      });
    });

    it('should require effective to be an ISO Date', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_CHANGE_SET_1).set('0.effective', 'wombat')), (err) => {
        eq(err.message, "001.should-require-effective-to-be-an-iso-date.yaml: /0/effective must match format 'date-time' or 'date'");
        return true;
      });
    });

    it('should place a bare effective date in the change set timezone', async (t) => {
      await filby.applyYaml(
        t.name,
        ADD_ENTITY,
        transform(ADD_CHANGE_SET_1).merge('0', { description: 'Winter VAT Rates', effective: '2026-01-01', timezone: 'Europe/London' }),
        transform(ADD_CHANGE_SET_1).merge('0', { description: 'Summer VAT Rates', effective: '2026-07-01', timezone: 'Europe/London' }),
      );

      const [winter] = await getDataFrames('Winter VAT Rates');
      eq(winter.effective.toISOString(), '2026-01-01T00:00:00.000Z');

      const [summer] = await getDataFrames('Summer VAT Rates');
      eq(summer.effective.toISOString(), '2026-06-30T23:00:00.000Z');
    });

    it('should require a timezone for a bare effective date', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_CHANGE_SET_1).set('0.effective', '2026-01-01')), (err) => {
        eq(err.message, "001.should-require-a-timezone-for-a-bare-effective-date.yaml: /0/effective '2026-01-01' is a calendar date in the change set's timezone, but the change set has no timezone. Filby never uses the process timezone, because the same file would render differently on different machines. Add 'timezone' (an IANA name such as 'Europe/London') to the change set, or give 'effective' an explicit offset such as '2026-01-01T00:00:00Z'");
        return true;
      });
    });

    it('should ignore the timezone when effective has an explicit offset', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_CHANGE_SET_1).merge('0', { effective: '2020-04-05T00:00:00.000Z', timezone: 'Europe/London' }));

      const [frame] = await getDataFrames('2020 VAT Rates');
      eq(frame.effective.toISOString(), '2020-04-05T00:00:00.000Z');
    });

    it('should require timezone to be a string', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_CHANGE_SET_1).merge('0', { effective: '2026-01-01', timezone: 1 })), (err) => {
        eq(err.message, "001.should-require-timezone-to-be-a-string.yaml: /0/timezone must be of type 'string'");
        return true;
      });
    });

    it('should reject an unknown timezone', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_CHANGE_SET_1).merge('0', { effective: '2026-01-01', timezone: 'Mars/Olympus_Mons' })), (err) => {
        eq(err.message, `001.should-reject-an-unknown-timezone.yaml: /1/timezone 'Mars/Olympus_Mons' ${TIME_ZONE_REFUSED}`);
        return true;
      });
    });

    for (const [kind, timezone] of [['an offset', '+01:00'], ['an offset in hours', '-05'], ['an abbreviation', 'CET'], ['a daylight abbreviation', 'BST'], ['a POSIX specification', 'EST5EDT'], ['GMT', 'GMT'], ['an Etc name', 'Etc/GMT-1'], ['the Etc name for UTC', 'Etc/UTC'], ['an Etc name in lower case', 'etc/utc'], ['an empty string', '']]) {
      it(`should reject a timezone that is ${kind}`, async (t) => {
        await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_CHANGE_SET_1).merge('0', { effective: '2026-01-01', timezone })), (err) => {
          eq(err.message, `001.${t.name.replace(/ /g, '-').toLowerCase()}.yaml: /1/timezone '${timezone}' ${TIME_ZONE_REFUSED}`);
          return true;
        });
      });
    }

    it('should reject an offset timezone when effective has an explicit offset', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_CHANGE_SET_1).merge('0', { effective: '2026-01-01T00:00:00+01:00', timezone: '+01:00' })), (err) => {
        eq(err.message, `001.should-reject-an-offset-timezone-when-effective-has-an-explicit-offset.yaml: /1/timezone '+01:00' ${TIME_ZONE_REFUSED}`);
        return true;
      });
    });

    for (const [kind, timezone, expected] of [['UTC', 'UTC', '2026-07-01T00:00:00.000Z'], ['UTC in lower case', 'utc', '2026-07-01T00:00:00.000Z'], ['a region name', 'America/Argentina/Buenos_Aires', '2026-07-01T03:00:00.000Z'], ['a region name in lower case', 'europe/london', '2026-06-30T23:00:00.000Z']]) {
      it(`should accept a timezone that is ${kind}`, async (t) => {
        await filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_CHANGE_SET_1).merge('0', { effective: '2026-07-01', timezone }));

        const [frame] = await getDataFrames('2020 VAT Rates');
        eq(frame.effective.toISOString(), expected);
      });
    }

    it('should accept an effective timestamp with its own offset', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_CHANGE_SET_1).merge('0', { effective: '2027-06-01T00:00:00+01:00' }));

      const [frame] = await getDataFrames('2020 VAT Rates');
      eq(frame.effective.toISOString(), '2027-05-31T23:00:00.000Z');
    });

    it('should require at least one frame', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_CHANGE_SET_1).del('0.frames')), (err) => {
        eq(err.message, "001.should-require-at-least-one-frame.yaml: /0 must have required property 'frames'");
        return true;
      });

      await rejects(() => filby.applyYaml(t.name, transform(ADD_CHANGE_SET_1).set('0.frames', 1)), (err) => {
        eq(err.message, "001.should-require-at-least-one-frame.yaml: /0/frames must be of type 'array'");
        return true;
      });

      await rejects(() => filby.applyYaml(t.name, transform(ADD_CHANGE_SET_1).set('0.frames', [])), (err) => {
        eq(err.message, '001.should-require-at-least-one-frame.yaml: /0/frames must NOT have fewer than 1 items');
        return true;
      });
    });

    it('should accept changes as an equivalent of frames', async (t) => {
      const { 0: { frames, ...changeSet } } = YAML.parse(ADD_CHANGE_SET_1);
      await filby.applyYaml(t.name, ADD_ENTITY, YAML.stringify([{ ...changeSet, changes: frames }]));

      const dataFrames = await getDataFrames('2020 VAT Rates');
      eq(dataFrames.length, 3);
      deq(dataFrames[0], {
        description: '2020 VAT Rates',
        effective: new Date('2020-04-05T00:00:00.000Z'),
        entity: 'VAT Rate',
        version: 1,
        action: 'SET',
        type: 'standard',
        rate: 0.10,
      });
    });

    it('should require at least one change', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(transform(ADD_CHANGE_SET_1).del('0.frames')).set('0.changes', [])), (err) => {
        eq(err.message, '001.should-require-at-least-one-change.yaml: /0/changes must NOT have fewer than 1 items');
        return true;
      });
    });

    it('should reject both frames and changes', async (t) => {
      const { 0: { frames } } = YAML.parse(ADD_CHANGE_SET_1);
      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_CHANGE_SET_1).set('0.changes', frames)), (err) => {
        eq(err.message, "Change set '2020 VAT Rates' must specify either 'changes' or 'frames', not both");
        return true;
      });
    });

    it('should accept entity@version frame references', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, transform(transform(ADD_CHANGE_SET_1).del('0.frames.0.version')).set('0.frames.0.entity', 'VAT Rate@1'));

      const frames = await getDataFrames('2020 VAT Rates');
      eq(frames.length, 3);
      deq(frames[0], {
        description: '2020 VAT Rates',
        effective: new Date('2020-04-05T00:00:00.000Z'),
        entity: 'VAT Rate',
        version: 1,
        action: 'SET',
        type: 'standard',
        rate: 0.10,
      });
    });

    it('should accept entity@version frame references for csv sources', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate@1', source: '../dsl/datafiles/vat-rate-v1-2020-set.csv' }]));

      const frames = await getDataFrames('2020 VAT Rates');
      eq(frames.length, 3);
      deq(frames.map((frame) => frame.version), [1, 1, 1]);
    });

    it('should require entity@version frame references to exist', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, transform(transform(ADD_CHANGE_SET_1).del('0.frames.1.version')).set('0.frames.1.entity', 'VAT Rate@2')), (err) => {
        eq(err.message, "Change set '2020 VAT Rates' references a non existent entity 'VAT Rate v2'; existing entities are 'VAT Rate v1'");
        return true;
      });
    });

    it('should require frame references to specify a version', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(transform(ADD_CHANGE_SET_1).del('0.frames')).set('0.changes', [{ entity: 'VAT Rate', action: 'SET', data: [{ type: 'standard', rate: 0.1 }] }])), (err) => {
        eq(err.message, "001.should-require-frame-references-to-specify-a-version.yaml: /0/changes/0 must have required property 'version'");
        return true;
      });
    });

    it('should reject frame references that also specify a version', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_CHANGE_SET_1).set('0.frames.0.entity', 'VAT Rate@1')), (err) => {
        eq(err.message, "Reference 'VAT Rate@1' must not also specify a version");
        return true;
      });
    });

    it('should store SET frames as SET', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_CHANGE_SET_1).set('0.frames.0.action', 'SET'));

      const frames = await getDataFrames('2020 VAT Rates');
      deq(frames.map((frame) => frame.action), ['SET', 'SET', 'SET']);
    });

    it('should require frames to specify an entity name', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_CHANGE_SET_1).del('0.frames.0.entity')), (err) => {
        eq(err.message, "001.should-require-frames-to-specify-an-entity-name.yaml: /0/frames/0 must have required property 'entity'");
        return true;
      });
    });

    it('should require frame entity name to be a string', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_CHANGE_SET_1).set('0.frames.0.entity', 1)), (err) => {
        eq(err.message, "001.should-require-frame-entity-name-to-be-a-string.yaml: /0/frames/0/entity must be of type 'string'");
        return true;
      });
    });

    it('should escape frame entity name', async (t) => {
      const injection = "pwned', 1);RAISE EXCEPTION $💀$You have been pwned!$💀$;";
      await filby.applyYaml(
        t.name,
        ADD_ENTITY,
        transform(ADD_ENTITY).set('0.name', injection),
        transform(ADD_CHANGE_SET_1).set('0.frames.0.entity', injection),
      );

      const frames = await getDataFrames('2020 VAT Rates', table(injection, 1));
      eq(frames.length, 1);
      deq(frames[0], {
        description: '2020 VAT Rates',
        effective: new Date('2020-04-05T00:00:00.000Z'),
        entity: injection,
        version: 1,
        action: 'SET',
        type: 'standard',
        rate: 0.10,
      });
    });

    it('should require frame entity to exist', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_CHANGE_SET_1).set('0.frames.1.entity', 'wombat')), (err) => {
        eq(err.message, "Change set '2020 VAT Rates' references a non existent entity 'wombat v1'; existing entities are 'VAT Rate v1'");
        return true;
      });
    });

    it('should require frame entity version to exist', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_CHANGE_SET_1).set('0.frames.1.version', 2)), (err) => {
        eq(err.message, "Change set '2020 VAT Rates' references a non existent entity 'VAT Rate v2'; existing entities are 'VAT Rate v1'");
        return true;
      });
    });

    it('should suggest a frame entity that differs only by case', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_CHANGE_SET_1).set('0.frames.1.entity', 'vat rate')), (err) => {
        eq(err.message, "Change set '2020 VAT Rates' references a non existent entity 'vat rate v1'; did you mean 'VAT Rate v1'?");
        return true;
      });
    });

    it('should list every existing entity when the frame entity does not exist', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_ENTITY).set('0.version', 2), transform(ADD_CHANGE_SET_1).set('0.frames.1.entity', 'wombat')), (err) => {
        eq(err.message, "Change set '2020 VAT Rates' references a non existent entity 'wombat v1'; existing entities are 'VAT Rate v1', 'VAT Rate v2'");
        return true;
      });
    });

    it('should report that no entities exist when the frame entity does not exist', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_CHANGE_SET_1), (err) => {
        eq(err.message, "Change set '2020 VAT Rates' references a non existent entity 'VAT Rate v1'; no entities exist");
        return true;
      });
    });

    it('should require frames to specify an entity version', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_CHANGE_SET_1).del('0.frames.0.version')), (err) => {
        eq(err.message, "001.should-require-frames-to-specify-an-entity-version.yaml: /0/frames/0 must have required property 'version'");
        return true;
      });
    });

    it('should require frame entity version to be an integer', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_CHANGE_SET_1).set('0.frames.0.version', 'wombat')), (err) => {
        eq(err.message, "001.should-require-frame-entity-version-to-be-an-integer.yaml: /0/frames/0/version must be of type 'integer'");
        return true;
      });
    });

    it('should require frames to specify either an action or a source', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_CHANGE_SET_1).del('0.frames.0.action')), (err) => {
        eq(err.message, "001.should-require-frames-to-specify-either-an-action-or-a-source.yaml: /0/frames/0 must have required property 'source' or 'action'");
        return true;
      });
    });

    it('should reject a frame that has both a source and data', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate@1', source: '../dsl/datafiles/vat-rate-v1-2020-set.csv', data: [{ type: 'standard', rate: 0.2 }] }])), (err) => {
        eq(err.message, "001.should-reject-a-frame-that-has-both-a-source-and-data.yaml: /1/frames/0 for entity 'VAT Rate v1' cannot have both 'source' and 'data'");
        return true;
      });
    });

    it('should reject a frame that has a source an action and data', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, action: 'SET', source: '../dsl/datafiles/vat-rate-v1-2020-no-action.csv', data: [{ type: 'standard', rate: 0.2 }] }])), (err) => {
        eq(err.message, "001.should-reject-a-frame-that-has-a-source-an-action-and-data.yaml: /1/frames/0 for entity 'VAT Rate v1' cannot have both 'source' and 'data'");
        return true;
      });
    });

    it('should reject a frame that has both a source and data when the entity is incomplete', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', source: '../dsl/datafiles/vat-rate-v1-2020-set.csv', data: [{ type: 'standard', rate: 0.2 }] }])), (err) => {
        eq(err.message, "001.should-reject-a-frame-that-has-both-a-source-and-data-when-the-entity-is-incomplete.yaml: /0/frames/0 for entity 'VAT Rate' cannot have both 'source' and 'data'");
        return true;
      });

      await rejects(() => filby.applyYaml(t.name, transform(ADD_CHANGE_SET_1).set('0.frames', [{ source: '../dsl/datafiles/vat-rate-v1-2020-set.csv', data: [{ type: 'standard', rate: 0.2 }] }])), (err) => {
        eq(err.message, "001.should-reject-a-frame-that-has-both-a-source-and-data-when-the-entity-is-incomplete.yaml: /0/frames/0 cannot have both 'source' and 'data'");
        return true;
      });
    });

    it('should accept a frame that has a source and an action', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, action: 'SET', source: '../dsl/datafiles/vat-rate-v1-2020-no-action.csv' }]));

      const frames = await getDataFrames('2020 VAT Rates');
      deq(frames.map(({ action, type }) => ({ action, type })), [{ action: 'SET', type: 'standard' }, { action: 'SET', type: 'reduced' }, { action: 'SET', type: 'zero' }]);
    });

    it('should accept a frame that has an action and data', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, action: 'SET', data: [{ type: 'standard', rate: 0.2 }] }]));

      const frames = await getDataFrames('2020 VAT Rates');
      deq(frames.map(({ action, type, rate }) => ({ action, type, rate })), [{ action: 'SET', type: 'standard', rate: 0.2 }]);
    });

    it('should accept lower case frame actions', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, transform(transform(transform(ADD_CHANGE_SET_1).set('0.frames.0.action', 'set')).set('0.frames.1.action', 'delete')).set('0.frames.2.action', 'post'));

      const frames = await getDataFrames('2020 VAT Rates');
      deq(frames.map((frame) => frame.action), ['SET', 'DELETE', 'SET']);
    });

    it('should accept mixed case frame actions', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, transform(transform(transform(ADD_CHANGE_SET_1).set('0.frames.0.action', 'Set')).set('0.frames.1.action', 'Delete')).set('0.frames.2.action', 'Post'));

      const frames = await getDataFrames('2020 VAT Rates');
      deq(frames.map((frame) => frame.action), ['SET', 'DELETE', 'SET']);
    });

    it('should accept change set actions in any case', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, transform(transform(ADD_CHANGE_SET_1).del('0.frames')).set('0.changes', [{ entity: 'VAT Rate@1', action: 'delete', data: [{ type: 'standard' }] }]));

      const frames = await getDataFrames('2020 VAT Rates');
      deq(frames.map((frame) => frame.action), ['DELETE']);
    });

    it('should require frame action to be a string', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_CHANGE_SET_1).set('0.frames.0.action', 1)), (err) => {
        eq(err.message, "001.should-require-frame-action-to-be-a-string.yaml: /0/frames/0/action must be of type 'string'");
        return true;
      });
    });

    it('should require frame action to be valid', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_CHANGE_SET_1).set('0.frames.0.action', 'GET')), (err) => {
        eq(err.message, "001.should-require-frame-action-to-be-valid.yaml: /0/frames/0/action must be equal to one of the allowed values 'SET', 'POST' or 'DELETE'");
        return true;
      });
    });

    it('should require frame action to be valid in any case', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_CHANGE_SET_1).set('0.frames.0.action', 'get')), (err) => {
        eq(err.message, "001.should-require-frame-action-to-be-valid-in-any-case.yaml: /0/frames/0/action must be equal to one of the allowed values 'SET', 'POST' or 'DELETE'");
        return true;
      });
    });

    it('should require frame data to specify at least one item', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_CHANGE_SET_1).del('0.frames.0.data')), (err) => {
        eq(err.message, "001.should-require-frame-data-to-specify-at-least-one-item.yaml: /0/frames/0 must have required property 'source' or 'data'");
        return true;
      });

      await rejects(() => filby.applyYaml(t.name, transform(ADD_CHANGE_SET_1).set('0.frames.0.data', 1)), (err) => {
        eq(err.message, "001.should-require-frame-data-to-specify-at-least-one-item.yaml: /0/frames/0/data must be of type 'array'");
        return true;
      });

      await rejects(() => filby.applyYaml(t.name, transform(ADD_CHANGE_SET_1).set('0.frames.0.data', [])), (err) => {
        eq(err.message, '001.should-require-frame-data-to-specify-at-least-one-item.yaml: /0/frames/0/data must NOT have fewer than 1 items');
        return true;
      });
    });

    it('should escape data field names', async (t) => {
      const injection = "pwned', 1);RAISE EXCEPTION $💀$You have been pwned!$💀$;";
      await filby.applyYaml(
        t.name,
        transform(ADD_ENTITY).insert('0.fields', { name: injection, type: 'TEXT' }, 2),
        transform(ADD_CHANGE_SET_1).merge('0.frames.0.data.0', { [injection]: 'pwned' }),
      );

      const frames = await getDataFrames('2020 VAT Rates');
      eq(frames.length, 3);
      deq(frames[0], {
        description: '2020 VAT Rates',
        effective: new Date('2020-04-05T00:00:00.000Z'),
        entity: 'VAT Rate',
        version: 1,
        action: 'SET',
        type: 'standard',
        rate: 0.10,
        "pwned',_1);raise_exception_$💀$you_have_been_pwned!$💀$;": 'pwned',
      });
    });

    it('should escape data field values', async (t) => {
      const injection = "pwned', 1);RAISE EXCEPTION $💀$You have been pwned!$💀$;";
      await filby.applyYaml(
        t.name,
        transform(ADD_ENTITY).insert('0.fields', { name: 'pwned', type: 'TEXT' }, 2),
        transform(ADD_CHANGE_SET_1).merge('0.frames.0.data.0', { pwned: injection }),
      );

      const frames = await getDataFrames('2020 VAT Rates');
      eq(frames.length, 3);
      deq(frames[0], {
        description: '2020 VAT Rates',
        effective: new Date('2020-04-05T00:00:00.000Z'),
        entity: 'VAT Rate',
        version: 1,
        action: 'SET',
        type: 'standard',
        rate: 0.10,
        pwned: injection,
      });
    });

    it('should reject more than one frame for the same key', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_CHANGE_SET_1).set('0.frames.1.data.0.type', 'standard')), (err) => {
        eq(err.message, "001.should-reject-more-than-one-frame-for-the-same-key.yaml: /1/frames/1/data/0 (VAT Rate v1) - type 'standard' is in more than one row of this change set.");
        return true;
      });
    });

    it('should reject a delete for a key already set in the same change set', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, transform(transform(ADD_CHANGE_SET_1).set('0.frames.1.data.0.type', 'standard')).set('0.frames.1.action', 'DELETE')), (err) => {
        eq(err.message, "001.should-reject-a-delete-for-a-key-already-set-in-the-same-change-set.yaml: /1/frames/1/data/0 (VAT Rate v1) - type 'standard' is in more than one row of this change set.");
        return true;
      });
    });

    it('should reject more than one frame for the same key in the same frame group', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_CHANGE_SET_1).set('0.frames.0.data', [{ type: 'standard', rate: 0.10 }, { type: 'zero', rate: 0 }, { type: 'standard', rate: 0.15 }])), (err) => {
        eq(err.message, "001.should-reject-more-than-one-frame-for-the-same-key-in-the-same-frame-group.yaml: /1/frames/0/data/2 (VAT Rate v1) - type 'standard' is in more than one row of this change set.");
        return true;
      });
    });

    it('should reject data fields that do not exist', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_CHANGE_SET_1).merge('0.frames.0.data.0', { wombat: 1 })), (err) => {
        eq(err.message, "Change set '2020 VAT Rates' references a non existent field 'wombat' of entity 'VAT Rate v1'");
        return true;
      });
    });

    it('should name both spellings and the canonical name when data fields become the same name', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_CHANGE_SET_1).set('0.frames.0.data', [{ type: 'standard', Type: 'reduced', rate: 0.2 }])), (err) => {
        eq(err.message, "Frame for entity 'VAT Rate v1' cannot set both 'type' and 'Type', because both become 'type'");
        return true;
      });
    });

    it('should quote data fields and key fields as written', async (t) => {
      const ADD_GIVEN_ENTITY = transform(transform(ADD_ENTITY).set('0.fields', [{ name: 'Tax Type', type: 'TEXT' }, { name: 'Rate', type: 'NUMERIC', json: 'string' }])).set('0.identified_by', ['Tax Type']);
      const ADD_GIVEN_CHANGE_SET = transform(ADD_CHANGE_SET_1).del('0.frames.1');
      await rejects(() => filby.applyYaml(t.name, ADD_GIVEN_ENTITY, transform(ADD_GIVEN_CHANGE_SET).set('0.frames.0.data', [{ 'Tax Type': 'standard', Rate: 0.2 }, { 'Tax Type': 'standard', Rate: 0.1 }])), (err) => {
        eq(err.message, "001.should-quote-data-fields-and-key-fields-as-written.yaml: /1/frames/0/data/1 (VAT Rate v1) - Tax Type 'standard' is in more than one row of this change set.");
        return true;
      });

      await rejects(() => filby.applyYaml(t.name, ADD_GIVEN_ENTITY, transform(ADD_GIVEN_CHANGE_SET).set('0.frames.0.data', [{ 'Tax Type': 'standard', 'Wombat Field': 1 }])), (err) => {
        eq(err.message, "Change set '2020 VAT Rates' references a non existent field 'Wombat Field' of entity 'VAT Rate v1'");
        return true;
      });
    });

    it('should store fields omitted from some data items as NULL', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_CHANGE_SET_1).set('0.frames.0.data', [{ type: 'standard', rate: 0.10 }, { type: 'super' }]));

      const frames = await getDataFrames('2020 VAT Rates');
      eq(frames.length, 4);
      deq(frames.map((frame) => [frame.type, frame.rate]), [['standard', 0.10], ['super', null], ['reduced', 0.05], ['zero', 0]]);
    });

    it('should reject frames without a key', async (t) => {
      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_CHANGE_SET_1).del('0.frames.0.data.0.type')), (err) => {
        eq(err.code, NOT_NULL_VIOLATION);
        eq(err.message, '001.should-reject-frames-without-a-key.yaml: /1/frames/0/data/0 (VAT Rate v1) - type needs a value.');
        return true;
      });
    });

    it('should report the file and row of a value that cannot be cast to the column type', async (t) => {
      const changeSet = transform(ADD_CHANGE_SET_1).set('0.frames.1.data', [{ type: 'reduced', rate: 0.05 }, { type: 'super', rate: 0.2 }, { type: 'wombat', rate: 'abc' }]);

      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, changeSet), (err) => {
        eq(err.code, INVALID_TEXT_REPRESENTATION);
        eq(err.message, "001.should-report-the-file-and-row-of-a-value-that-cannot-be-cast-to-the-column-type.yaml: /1/frames/1/data/2 (VAT Rate v1) - rate 'abc' is not a valid number.");
        return true;
      });

      const changeSets = await getChangeSets('2020 VAT Rates');
      eq(changeSets.length, 0);
    });

    it('should report the row of an inline value beyond the first batch', async (t) => {
      const data = Array.from({ length: 1500 }, (_, i) => ({ type: `type-${i}`, rate: 0.1 })).concat({ type: 'wombat', rate: 'abc' });
      const changeSet = transform(ADD_CHANGE_SET_1).set('0.frames.1.data', data);

      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, changeSet), (err) => {
        eq(err.message, "001.should-report-the-row-of-an-inline-value-beyond-the-first-batch.yaml: /1/frames/1/data/1500 (VAT Rate v1) - rate 'abc' is not a valid number.");
        return true;
      });
    });

    it('should report the row of an inline value in the middle of a later batch', async (t) => {
      const data = Array.from({ length: 1500 }, (_, i) => ({ type: `type-${i}`, rate: 0.1 }));
      data[1200].rate = 'abc';
      const changeSet = transform(ADD_CHANGE_SET_1).set('0.frames.1.data', data);

      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, changeSet), (err) => {
        eq(err.code, INVALID_TEXT_REPRESENTATION);
        eq(err.message, "001.should-report-the-row-of-an-inline-value-in-the-middle-of-a-later-batch.yaml: /1/frames/1/data/1200 (VAT Rate v1) - rate 'abc' is not a valid number.");
        return true;
      });

      const changeSets = await getChangeSets('2020 VAT Rates');
      eq(changeSets.length, 0);
    });

    it('should reject an inline key repeated in the middle of a later batch', async (t) => {
      const data = Array.from({ length: 1500 }, (_, i) => ({ type: `type-${i}`, rate: 0.1 }));
      data[1200].type = 'type-5';
      const changeSet = transform(ADD_CHANGE_SET_1).set('0.frames.1.data', data);

      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, changeSet), (err) => {
        eq(err.message, "001.should-reject-an-inline-key-repeated-in-the-middle-of-a-later-batch.yaml: /1/frames/1/data/1200 (VAT Rate v1) - type 'type-5' is in more than one row of this change set.");
        return true;
      });
    });

    it('should store each row with its own action when a csv mixes actions across batches', async (t) => {
      const lines = Array.from({ length: 1500 }, (_, i) => `${i % 3 === 0 ? 'DELETE' : 'SET'},type-${i},${i % 3 === 0 ? '' : 0.1}`);
      const source = await writeCsvText(t.name, ['fby_action,type,rate'].concat(lines).join('\n'));
      const changeSet = transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, source }]);

      await filby.applyYaml(t.name, ADD_ENTITY, changeSet);

      const frames = await getDataFrames('2020 VAT Rates');
      eq(frames.length, 1500);
      deq(frames.map(({ action, type }) => `${action},${type}`), lines.map((line) => line.split(',').slice(0, 2).join(',')));
    });

    it('should report the row location as changes when the change set uses changes', async (t) => {
      const { 0: { frames, ...changeSet } } = YAML.parse(ADD_CHANGE_SET_1);
      frames[2].data[0].rate = 'abc';

      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, YAML.stringify([{ ...changeSet, changes: frames }])), (err) => {
        eq(err.message, "001.should-report-the-row-location-as-changes-when-the-change-set-uses-changes.yaml: /1/changes/2/data/0 (VAT Rate v1) - rate 'abc' is not a valid number.");
        return true;
      });
    });

    it('should report the file and row of an unknown enum value', async (t) => {
      const entity = transform(ADD_ENTITY).set('0.fields', [
        { name: 'type', type: 'vat_tax_rate' },
        { name: 'rate', type: 'NUMERIC', json: 'string' },
      ]);
      const changeSet = transform(ADD_CHANGE_SET_1).set('0.frames.1.data.0.type', 'wombat');

      await rejects(() => filby.applyYaml(t.name, ADD_ENUM, entity, changeSet), (err) => {
        eq(err.code, INVALID_TEXT_REPRESENTATION);
        eq(err.message, "001.should-report-the-file-and-row-of-an-unknown-enum-value.yaml: /2/frames/1/data/0 (VAT Rate v1) - type 'wombat' is not one of standard, reduced, zero.");
        return true;
      });
    });

    it('should report the file and row of a check violation', async (t) => {
      const entity = transform(ADD_ENTITY).merge('0.checks', { max_rate: '(rate <= 1)' });
      const changeSet = transform(ADD_CHANGE_SET_1).set('0.frames.2.data.0.rate', 1.1);

      await rejects(() => filby.applyYaml(t.name, entity, changeSet), (err) => {
        eq(err.code, CHECK_VIOLATION);
        eq(err.message, "001.should-report-the-file-and-row-of-a-check-violation.yaml: /1/frames/2/data/0 (VAT Rate v1) - rate '1.1' fails the check 'max_rate'.");
        return true;
      });
    });

    it('should report the file and row of a malformed timestamp', async (t) => {
      const entity = transform(ADD_ENTITY).insert('0.fields', { name: 'expires', type: 'TIMESTAMP WITH TIME ZONE' }, 2);
      const changeSet = transform(ADD_CHANGE_SET_1).merge('0.frames.0.data.0', { expires: 'wombat' });

      await rejects(() => filby.applyYaml(t.name, entity, changeSet), (err) => {
        eq(err.code, INVALID_DATETIME_FORMAT);
        eq(err.message, "001.should-report-the-file-and-row-of-a-malformed-timestamp.yaml: /1/frames/0/data/0 (VAT Rate v1) - expires 'wombat' is not a valid date and time.");
        return true;
      });
    });

    it('should reject a number with more decimal places than its field allows', async (t) => {
      const entity = transform(ADD_ENTITY).set('0.fields.1.type', 'NUMERIC(7,2)');
      const changeSet = transform(ADD_CHANGE_SET_1).set('0.frames.1.data.0.rate', 1.505);

      await rejects(() => filby.applyYaml(t.name, entity, changeSet), (err) => {
        eq(err.code, DATA_EXCEPTION);
        eq(err.message, "001.should-reject-a-number-with-more-decimal-places-than-its-field-allows.yaml: /1/frames/1/data/0 (VAT Rate v1) - rate '1.505' has more than 2 decimal places.");
        return true;
      });

      const changeSets = await getChangeSets('2020 VAT Rates');
      eq(changeSets.length, 0);
    });

    it('should reject a timestamp with more fractional seconds than its field allows', async (t) => {
      const entity = transform(ADD_ENTITY).insert('0.fields', { name: 'expires', type: 'TIMESTAMPTZ(0)' }, 2);
      const changeSet = transform(ADD_CHANGE_SET_1).merge('0.frames.0.data.0', { expires: '2027-03-01T00:00:00.6Z' });

      await rejects(() => filby.applyYaml(t.name, entity, changeSet), (err) => {
        eq(err.code, DATA_EXCEPTION);
        eq(err.message, "001.should-reject-a-timestamp-with-more-fractional-seconds-than-its-field-allows.yaml: /1/frames/0/data/0 (VAT Rate v1) - expires '2027-03-01T00:00:00.6Z' is not in whole seconds.");
        return true;
      });
    });

    it('should reject a time with more fractional seconds than its field allows', async (t) => {
      const entity = transform(ADD_ENTITY).insert('0.fields', { name: 'opens', type: 'TIME(0)' }, 2);
      const changeSet = transform(ADD_CHANGE_SET_1).merge('0.frames.0.data.0', { opens: '10:00:00.6' });

      await rejects(() => filby.applyYaml(t.name, entity, changeSet), (err) => {
        eq(err.code, DATA_EXCEPTION);
        eq(err.message, "001.should-reject-a-time-with-more-fractional-seconds-than-its-field-allows.yaml: /1/frames/0/data/0 (VAT Rate v1) - opens '10:00:00.6' is not in whole seconds.");
        return true;
      });
    });

    it('should reject an array element with more decimal places than its field allows', async (t) => {
      const entity = transform(ADD_ENTITY).insert('0.fields', { name: 'bands', type: 'NUMERIC(7,2)[]', json: 'string' }, 2);
      const changeSet = transform(ADD_CHANGE_SET_1).merge('0.frames.0.data.0', { bands: [1.5, 2.505] });

      await rejects(() => filby.applyYaml(t.name, entity, changeSet), (err) => {
        eq(err.code, DATA_EXCEPTION);
        eq(err.message, "001.should-reject-an-array-element-with-more-decimal-places-than-its-field-allows.yaml: /1/frames/0/data/0 (VAT Rate v1) - bands '[1.5,2.505]' has a value with more than 2 decimal places.");
        return true;
      });
    });

    it('should reject text with trailing spaces that its field would remove', async (t) => {
      const entity = transform(ADD_ENTITY).insert('0.fields', { name: 'code', type: 'VARCHAR(3)' }, 2);
      const changeSet = transform(ADD_CHANGE_SET_1).merge('0.frames.0.data.0', { code: 'std  ' });

      await rejects(() => filby.applyYaml(t.name, entity, changeSet), (err) => {
        eq(err.code, DATA_EXCEPTION);
        eq(err.message, "001.should-reject-text-with-trailing-spaces-that-its-field-would-remove.yaml: /1/frames/0/data/0 (VAT Rate v1) - code 'std  ' is longer than 3 characters.");
        return true;
      });
    });

    it('should name the field of a value its field would alter as the entity declared it', async (t) => {
      const entity = transform(ADD_ENTITY).set('0.fields.1', { name: 'Rate', type: 'NUMERIC(7,2)', json: 'string' });
      const changeSet = transform(ADD_CHANGE_SET_1).set('0.frames.1.data.0.rate', 1.505);

      await rejects(() => filby.applyYaml(t.name, entity, changeSet), (err) => {
        eq(err.message, "001.should-name-the-field-of-a-value-its-field-would-alter-as-the-entity-declared-it.yaml: /1/frames/1/data/0 (VAT Rate v1) - Rate '1.505' has more than 2 decimal places.");
        return true;
      });
    });

    it('should accept values that fit their fields, however they are written', async (t) => {
      const entity = transform(ADD_ENTITY).set('0.fields', [
        { name: 'type', type: 'TEXT' },
        { name: 'rate', type: 'NUMERIC(7,2)', json: 'string' },
        { name: 'expires', type: 'TIMESTAMPTZ(0)' },
        { name: 'opens', type: 'TIME(0)' },
        { name: 'code', type: 'CHAR(3)' },
        { name: 'bands', type: 'NUMERIC(7,2)[]', json: 'string' },
      ]);
      const changeSet = transform(ADD_CHANGE_SET_1).set('0.frames.0.data', [
        { type: 'standard', rate: '1.50', expires: '2027-03-01T00:00:00.000Z', opens: '10:00:00.0', code: 'ab', bands: [1.5, '2.50'] },
        { type: 'higher', rate: 1.5, expires: 'epoch' },
        { type: 'lower', rate: '1.500' },
      ]);

      await filby.applyYaml(t.name, entity, changeSet);

      const frames = await getDataFrames('2020 VAT Rates');
      deq(frames.slice(0, 3).map(({ rate }) => rate), ['1.50', '1.50', '1.50']);
      deq(frames[0].bands, ['1.50', '2.50']);
    });

    it('should reject a delete frame whose key its field would alter', async (t) => {
      const entity = transform(transform(ADD_ENTITY).set('0.fields.1.type', 'NUMERIC(7,2)')).set('0.identified_by', ['rate']);
      const changeSet = transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, action: 'DELETE', data: [{ rate: 1.505 }] }]);

      await rejects(() => filby.applyYaml(t.name, entity, changeSet), (err) => {
        eq(err.code, DATA_EXCEPTION);
        eq(err.message, "001.should-reject-a-delete-frame-whose-key-its-field-would-alter.yaml: /1/frames/0/data/0 (VAT Rate v1) - rate '1.505' has more than 2 decimal places.");
        return true;
      });
    });

    it('should report the row of a value its field would alter beyond the first batch', async (t) => {
      const entity = transform(ADD_ENTITY).set('0.fields.1.type', 'NUMERIC(7,2)');
      const data = Array.from({ length: 1500 }, (_, i) => ({ type: `type-${i}`, rate: 0.1 }));
      data[1200].rate = 1.505;
      const changeSet = transform(ADD_CHANGE_SET_1).set('0.frames.1.data', data);

      await rejects(() => filby.applyYaml(t.name, entity, changeSet), (err) => {
        eq(err.message, "001.should-report-the-row-of-a-value-its-field-would-alter-beyond-the-first-batch.yaml: /1/frames/1/data/1200 (VAT Rate v1) - rate '1.505' has more than 2 decimal places.");
        return true;
      });
    });

    it('should report a value that cannot be cast before a value its field would alter', async (t) => {
      const entity = transform(ADD_ENTITY).set('0.fields.1.type', 'NUMERIC(7,2)');
      const changeSet = transform(ADD_CHANGE_SET_1).set('0.frames.1.data', [{ type: 'reduced', rate: 1.505 }, { type: 'wombat', rate: 'abc' }]);

      await rejects(() => filby.applyYaml(t.name, entity, changeSet), (err) => {
        eq(err.code, INVALID_TEXT_REPRESENTATION);
        eq(err.message, "001.should-report-a-value-that-cannot-be-cast-before-a-value-its-field-would-alter.yaml: /1/frames/1/data/1 (VAT Rate v1) - rate 'abc' is not a valid number.");
        return true;
      });
    });

    it('should reject a timestamp with no time zone for a field with a time zone', async (t) => {
      const entity = transform(ADD_ENTITY).insert('0.fields', { name: 'expires', type: 'TIMESTAMP WITH TIME ZONE' }, 2);
      const changeSet = transform(ADD_CHANGE_SET_1).merge('0.frames.1.data.0', { expires: '2027-07-01 13:30:00' });

      await rejects(() => filby.applyYaml(t.name, entity, changeSet), (err) => {
        eq(err.code, DATA_EXCEPTION);
        eq(err.message, "001.should-reject-a-timestamp-with-no-time-zone-for-a-field-with-a-time-zone.yaml: /1/frames/1/data/0 (VAT Rate v1) - expires '2027-07-01 13:30:00' has no time zone. Add one, such as Z or +01:00.");
        return true;
      });

      const changeSets = await getChangeSets('2020 VAT Rates');
      eq(changeSets.length, 0);
    });

    it('should reject a date for a field with a time zone', async (t) => {
      const entity = transform(ADD_ENTITY).insert('0.fields', { name: 'expires', type: 'TIMESTAMPTZ' }, 2);
      const changeSet = transform(ADD_CHANGE_SET_1).merge('0.frames.0.data.0', { expires: '2027-07-01' });

      await rejects(() => filby.applyYaml(t.name, entity, changeSet), (err) => {
        eq(err.message, "001.should-reject-a-date-for-a-field-with-a-time-zone.yaml: /1/frames/0/data/0 (VAT Rate v1) - expires '2027-07-01' has no time zone. Add one, such as Z or +01:00.");
        return true;
      });
    });

    it('should reject an array element with no time zone for a field with a time zone', async (t) => {
      const entity = transform(ADD_ENTITY).insert('0.fields', { name: 'reviews', type: 'TIMESTAMPTZ[]' }, 2);
      const changeSet = transform(ADD_CHANGE_SET_1).merge('0.frames.0.data.0', { reviews: ['2027-07-01T13:30:00Z', '2027-08-01 13:30:00'] });

      await rejects(() => filby.applyYaml(t.name, entity, changeSet), (err) => {
        eq(err.code, DATA_EXCEPTION);
        eq(err.message, `001.should-reject-an-array-element-with-no-time-zone-for-a-field-with-a-time-zone.yaml: /1/frames/0/data/0 (VAT Rate v1) - reviews '["2027-07-01T13:30:00Z","2027-08-01 13:30:00"]' has no time zone. Add one, such as Z or +01:00.`);
        return true;
      });
    });

    it('should reject a range bound with no time zone for a field with a time zone', async (t) => {
      const entity = transform(ADD_ENTITY).insert('0.fields', { name: 'season', type: 'TSTZRANGE' }, 2);
      const changeSet = transform(ADD_CHANGE_SET_1).merge('0.frames.0.data.0', { season: '[2027-07-01T00:00:00Z,2027-09-01 00:00:00)' });

      await rejects(() => filby.applyYaml(t.name, entity, changeSet), (err) => {
        eq(err.message, "001.should-reject-a-range-bound-with-no-time-zone-for-a-field-with-a-time-zone.yaml: /1/frames/0/data/0 (VAT Rate v1) - season '[2027-07-01T00:00:00Z,2027-09-01 00:00:00)' has no time zone. Add one, such as Z or +01:00.");
        return true;
      });
    });

    it('should reject a multirange bound with no time zone for a field with a time zone', async (t) => {
      const entity = transform(ADD_ENTITY).insert('0.fields', { name: 'seasons', type: 'TSTZMULTIRANGE' }, 2);
      const changeSet = transform(ADD_CHANGE_SET_1).merge('0.frames.0.data.0', { seasons: '{[2027-07-01T00:00:00Z,2027-09-01 00:00:00)}' });

      await rejects(() => filby.applyYaml(t.name, entity, changeSet), (err) => {
        eq(err.message, "001.should-reject-a-multirange-bound-with-no-time-zone-for-a-field-with-a-time-zone.yaml: /1/frames/0/data/0 (VAT Rate v1) - seasons '{[2027-07-01T00:00:00Z,2027-09-01 00:00:00)}' has no time zone. Add one, such as Z or +01:00.");
        return true;
      });
    });

    it('should report a value its field would alter before its missing time zone', async (t) => {
      const entity = transform(ADD_ENTITY).insert('0.fields', { name: 'expires', type: 'TIMESTAMPTZ(0)' }, 2);
      const changeSet = transform(ADD_CHANGE_SET_1).merge('0.frames.0.data.0', { expires: '2027-07-01 13:30:00.6' });

      await rejects(() => filby.applyYaml(t.name, entity, changeSet), (err) => {
        eq(err.message, "001.should-report-a-value-its-field-would-alter-before-its-missing-time-zone.yaml: /1/frames/0/data/0 (VAT Rate v1) - expires '2027-07-01 13:30:00.6' is not in whole seconds.");
        return true;
      });
    });

    it('should report the row of a value with no time zone beyond the first batch', async (t) => {
      const entity = transform(ADD_ENTITY).insert('0.fields', { name: 'expires', type: 'TIMESTAMPTZ' }, 2);
      const data = Array.from({ length: 1500 }, (_, i) => ({ type: `type-${i}`, rate: 0.1, expires: '2027-07-01T13:30:00+01:00' }));
      data[1200].expires = '2027-07-01T13:30:00';
      const changeSet = transform(ADD_CHANGE_SET_1).set('0.frames.1.data', data);

      await rejects(() => filby.applyYaml(t.name, entity, changeSet), (err) => {
        eq(err.message, "001.should-report-the-row-of-a-value-with-no-time-zone-beyond-the-first-batch.yaml: /1/frames/1/data/1200 (VAT Rate v1) - expires '2027-07-01T13:30:00' has no time zone. Add one, such as Z or +01:00.");
        return true;
      });
    });

    for (const { type, kind, json, values } of NON_FINITE) {
      for (const value of values) {
        it(`should reject ${value} for a ${type} field`, async (t) => {
          const entity = transform(ADD_ENTITY).insert('0.fields', { name: 'level', type, ...(json && { json }) }, 2);
          const changeSet = transform(ADD_CHANGE_SET_1).merge('0.frames.1.data.0', { level: value });

          await rejects(() => filby.applyYaml(t.name, entity, changeSet), (err) => {
            eq(err.code, DATA_EXCEPTION);
            eq(err.message, `001.${t.name.replace(/ /g, '-').toLowerCase()}.yaml: /1/frames/1/data/0 (VAT Rate v1) - level '${value}' is not a valid ${kind}.`);
            return true;
          });

          const changeSets = await getChangeSets('2020 VAT Rates');
          eq(changeSets.length, 0);
        });

        it(`should reject ${value} in a ${type} array field`, async (t) => {
          const entity = transform(ADD_ENTITY).insert('0.fields', { name: 'levels', type: `${type}[]`, ...(json && { json }) }, 2);
          const changeSet = transform(ADD_CHANGE_SET_1).merge('0.frames.0.data.0', { levels: `{NULL,${value}}` });

          await rejects(() => filby.applyYaml(t.name, entity, changeSet), (err) => {
            eq(err.code, DATA_EXCEPTION);
            eq(err.message, `001.${t.name.replace(/ /g, '-').toLowerCase()}.yaml: /1/frames/0/data/0 (VAT Rate v1) - levels '{NULL,${value}}' has a value that is not a valid ${kind}.`);
            return true;
          });
        });
      }
    }

    it('should reject a value that is not finite however it is spelled', async (t) => {
      const entity = transform(ADD_ENTITY).insert('0.fields', { name: 'level', type: 'REAL' }, 2);
      const changeSet = transform(ADD_CHANGE_SET_1).merge('0.frames.2.data.0', { level: '+inf' });

      await rejects(() => filby.applyYaml(t.name, entity, changeSet), (err) => {
        eq(err.message, "001.should-reject-a-value-that-is-not-finite-however-it-is-spelled.yaml: /1/frames/2/data/0 (VAT Rate v1) - level '+inf' is not a valid number.");
        return true;
      });
    });

    for (const written of ['.nan', '.inf', '-.inf']) {
      it(`should reject the YAML number ${written} as it is written`, async (t) => {
        const entity = transform(ADD_ENTITY).insert('0.fields', { name: 'level', type: 'DOUBLE PRECISION' }, 2);
        const changeSet = transform(ADD_CHANGE_SET_1).merge('0.frames.0.data.0', { level: 'WRITTEN' }).replace('WRITTEN', written);

        await rejects(() => filby.applyYaml(t.name, entity, changeSet), (err) => {
          eq(err.code, INVALID_TEXT_REPRESENTATION);
          eq(err.message, `001.${t.name.replace(/ /g, '-').toLowerCase()}.yaml: /1/frames/0/data/0 (VAT Rate v1) - level '${written}' is not a valid number.`);
          return true;
        });
      });
    }

    it('should reject a YAML number that is not finite in a list', async (t) => {
      const entity = transform(ADD_ENTITY).insert('0.fields', { name: 'levels', type: 'REAL[]' }, 2);
      const changeSet = transform(ADD_CHANGE_SET_1).merge('0.frames.0.data.0', { levels: [1.5, 'WRITTEN'] }).replace('WRITTEN', '.nan');

      await rejects(() => filby.applyYaml(t.name, entity, changeSet), (err) => {
        eq(err.message, `001.should-reject-a-yaml-number-that-is-not-finite-in-a-list.yaml: /1/frames/0/data/0 (VAT Rate v1) - levels '[1.5,"NaN"]' has a value that is not a valid number.`);
        return true;
      });
    });

    it('should report the row of a value that is not finite beyond the first batch', async (t) => {
      const entity = transform(ADD_ENTITY).insert('0.fields', { name: 'level', type: 'REAL' }, 2);
      const data = Array.from({ length: 1500 }, (_, i) => ({ type: `type-${i}`, rate: 0.1, level: 1.5 }));
      data[1200].level = 'NaN';
      const changeSet = transform(ADD_CHANGE_SET_1).set('0.frames.1.data', data);

      await rejects(() => filby.applyYaml(t.name, entity, changeSet), (err) => {
        eq(err.message, "001.should-report-the-row-of-a-value-that-is-not-finite-beyond-the-first-batch.yaml: /1/frames/1/data/1200 (VAT Rate v1) - level 'NaN' is not a valid number.");
        return true;
      });
    });

    it('should reject a delete frame whose key is not finite', async (t) => {
      const entity = transform(ADD_ENTITY).set('0.fields.0.type', 'REAL');
      const changeSet = transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, action: 'DELETE', data: [{ type: 'NaN' }] }]);

      await rejects(() => filby.applyYaml(t.name, entity, changeSet), (err) => {
        eq(err.message, "001.should-reject-a-delete-frame-whose-key-is-not-finite.yaml: /1/frames/0/data/0 (VAT Rate v1) - type 'NaN' is not a valid number.");
        return true;
      });
    });

    it('should accept a range that has no end', async (t) => {
      const entity = transform(ADD_ENTITY).set('0.fields', [
        { name: 'type', type: 'TEXT' },
        { name: 'season', type: 'TSTZRANGE' },
        { name: 'open', type: 'DATERANGE' },
      ]);
      const data = [{ type: 'open', season: '[2027-07-01T00:00:00Z,infinity)', open: '[2027-07-01,infinity)' }];
      const changeSet = transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, action: 'SET', data }]);

      await filby.applyYaml(t.name, entity, changeSet);

      const [frame] = await getDataFrames('2020 VAT Rates');
      deq([frame.season, frame.open], ['["2027-07-01 00:00:00+00",infinity)', '[2027-07-01,infinity)']);
    });

    it('should accept values that name a time zone or do not depend on one', async (t) => {
      const entity = transform(ADD_ENTITY).set('0.fields', [
        { name: 'type', type: 'TEXT' },
        { name: 'expires', type: 'TIMESTAMPTZ' },
        { name: 'reviews', type: 'TIMESTAMPTZ[]' },
        { name: 'local', type: 'TIMESTAMP' },
      ]);
      const data = [
        { type: 'utc', expires: '2027-07-01T13:30:00Z', reviews: ['2027-07-01T13:30:00Z', 'epoch', null], local: '2027-07-01 13:30:00' },
        { type: 'offset', expires: '2027-07-01 13:30:00+01:00', reviews: '{2027-07-01 13:30:00+01,epoch}' },
        { type: 'zone', expires: '2027-07-01 13:30:00 Europe/London', reviews: [] },
        { type: 'epoch', expires: 'epoch' },
        { type: 'null', expires: null },
      ];
      const changeSet = transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, action: 'SET', data }]);

      await filby.applyYaml(t.name, entity, changeSet);

      const frames = await getDataFrames('2020 VAT Rates');
      deq(frames.slice(0, 4).map(({ expires }) => expires.toISOString()), ['2027-07-01T13:30:00.000Z', '2027-07-01T12:30:00.000Z', '2027-07-01T12:30:00.000Z', '1970-01-01T00:00:00.000Z']);
    });

    it('should leave the session time zone as it was after checking values', async (t) => {
      const entity = transform(ADD_ENTITY).insert('0.fields', { name: 'expires', type: 'TIMESTAMPTZ' }, 2);
      await filby.applyYaml(t.name, entity);

      const { rows } = await filby.withTransaction(async (tx) => {
        await tx.query("SET LOCAL TIME ZONE 'Europe/London'");
        await tx.query(`SELECT * FROM fby_check_values((SELECT id FROM fby_entity WHERE name = 'VAT Rate'), '[{"expires":"2027-07-01 13:30:00"}]')`);
        return tx.query('SHOW TIME ZONE');
      });

      eq(rows[0].TimeZone, 'Europe/London');
    });

    it('should cascade change set deletes through entity tables', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_CHANGE_SET_1);
      const changeSetId = await getChangeSetId('2020 VAT Rates');

      await filby.withTransaction((tx) => tx.query('DELETE FROM fby_change_set WHERE id = $1', [changeSetId]));

      const { rows: frames } = await filby.withTransaction((tx) => tx.query('SELECT * FROM fby_data_frame'));
      eq(frames.length, 0);
      const { rows } = await filby.withTransaction((tx) => tx.query('SELECT * FROM vat_rate_v1'));
      eq(rows.length, 0);
    });

    it('should reject deleting a superseded change set without its re-issue', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, vatRate('2025', 'standard', 0.2), vatRate('2027', 'standard', 0.25), vatRate('2026', 'reduced', 0.05));
      const [original, reissued] = await getChangeSets('2027 VAT Rates');

      await rejects(() => filby.withTransaction((tx) => tx.query('DELETE FROM fby_change_set WHERE id = $1', [original.id])), (err) => {
        eq(err.code, FOREIGN_KEY_VIOLATION);
        return true;
      });

      await rejects(() => filby.withTransaction((tx) => tx.query('DELETE FROM fby_change_set WHERE id = $1', [reissued.id])), (err) => {
        eq(err.code, FOREIGN_KEY_VIOLATION);
        return true;
      });
    });

    it('should delete a superseded change set and its re-issue together', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, vatRate('2025', 'standard', 0.2), vatRate('2027', 'standard', 0.25), vatRate('2026', 'reduced', 0.05));
      const [original, reissued] = await getChangeSets('2027 VAT Rates');

      await filby.withTransaction((tx) => tx.query('DELETE FROM fby_change_set WHERE id IN ($1, $2)', [original.id, reissued.id]));

      const { rows: changeSets } = await filby.withTransaction((tx) => tx.query('SELECT description FROM fby_change_set ORDER BY id'));
      deq(changeSets, [{ description: '2025 VAT Rates' }, { description: '2026 VAT Rates' }]);
      eq((await getDataFrames('2027 VAT Rates')).length, 0);
      const { rows } = await filby.withTransaction((tx) => tx.query('SELECT rate FROM vat_rate_v1 ORDER BY rate'));
      deq(rows, [{ rate: 0.05 }, { rate: 0.2 }]);
    });

    it('should not apply checks to the DELETE frames of re-issued change sets', async (t) => {
      const deleteStandard = vatRate('2027', 'standard', 0.25).replace('action: POST', 'action: DELETE').replace('\n          rate: 0.25', '');
      await filby.applyYaml(t.name, transform(ADD_ENTITY).merge('0.checks', { rate_required: '(rate IS NOT NULL)' }), vatRate('2025', 'standard', 0.2), deleteStandard, vatRate('2026', 'reduced', 0.05));

      const [original, reissued] = await getChangeSets('2027 VAT Rates');
      eq(original.superseded_by, reissued.id);
      deq(await filby.getAggregates(reissued.id, 'VAT Rate', 1), [{ type: 'reduced', rate: 0.05 }]);
    });

    it('should record each entity in a change set once', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_ENTITY).set('0.version', 2), transform(ADD_CHANGE_SET_1).set('0.frames.2.version', 2));

      deq(await getChangeSetEntities(), [
        { description: '2020 VAT Rates', name: 'VAT Rate', version: 1 },
        { description: '2020 VAT Rates', name: 'VAT Rate', version: 2 },
      ]);
    });

    it('should record the entities of re-issued change sets', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION, vatRate('2025', 'standard', 0.2), vatRate('2027', 'standard', 0.25), vatRate('2026', 'reduced', 0.05));

      const [, reissued] = await getChangeSets('2027 VAT Rates');
      const { rows } = await filby.withTransaction((tx) => tx.query('SELECT entity_id FROM fby_change_set_entity WHERE change_set_id = $1', [reissued.id]));
      eq(rows.length, 1);
    });

    it('should re-issue change sets with a later effective date', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION, vatRate('2025', 'standard', 0.2), vatRate('2027', 'standard', 0.25), vatRate('2026', 'reduced', 0.05));

      const [original, reissued] = await getChangeSets('2027 VAT Rates');
      eq(original.superseded_by, reissued.id);
      eq(reissued.reissued_from, original.id);

      const projection = await filby.getProjection('VAT Rates', 1);
      const changeLog = await filby.getChangeLog(projection);
      deq(changeLog.map(({ id, description, reissuedFrom }) => ({ id, description, reissuedFrom })), [
        { id: await getChangeSetId('2025 VAT Rates'), description: '2025 VAT Rates', reissuedFrom: undefined },
        { id: await getChangeSetId('2026 VAT Rates'), description: '2026 VAT Rates', reissuedFrom: undefined },
        { id: reissued.id, description: '2027 VAT Rates', reissuedFrom: original.id },
      ]);

      const changeSet = await filby.getChangeSet(original.id);
      eq(changeSet.description, '2027 VAT Rates');
      eq(changeSet.effective.toISOString(), '2027-04-05T00:00:00.000Z');
      deq(await filby.getAggregates(original.id, 'VAT Rate', 1), [{ type: 'standard', rate: 0.25 }]);
      deq(await filby.getAggregates(reissued.id, 'VAT Rate', 1), [{ type: 'reduced', rate: 0.05 }, { type: 'standard', rate: 0.25 }]);
    });

    it('should re-issue change sets when backfilling', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION, vatRate('2020', 'standard', 0.2), vatRate('2022', 'standard', 0.25), vatRate('2021', 'reduced', 0.05));

      const [original, reissued] = await getChangeSets('2022 VAT Rates');
      const projection = await filby.getProjection('VAT Rates', 1);
      const changeSet = await filby.getCurrentChangeSet(projection);
      eq(changeSet.id, reissued.id);
      eq(changeSet.reissuedFrom, original.id);
      deq(await filby.getAggregates(reissued.id, 'VAT Rate', 1), [{ type: 'reduced', rate: 0.05 }, { type: 'standard', rate: 0.25 }]);
      deq(await filby.getAggregates(original.id, 'VAT Rate', 1), [{ type: 'standard', rate: 0.25 }]);
    });

    it('should not re-issue change sets with the same effective date', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION, vatRate('2020', 'standard', 0.2), vatRate('2021', 'standard', 0.25), transform(vatRate('2021', 'standard', 0.3)).set('0.description', '2021 VAT Rates Correction'));

      const { rows } = await filby.withTransaction((tx) => tx.query('SELECT description, superseded_by, reissued_from FROM fby_change_set ORDER BY id'));
      deq(rows, [
        { description: '2020 VAT Rates', superseded_by: null, reissued_from: null },
        { description: '2021 VAT Rates', superseded_by: null, reissued_from: null },
        { description: '2021 VAT Rates Correction', superseded_by: null, reissued_from: null },
      ]);

      const projection = await filby.getProjection('VAT Rates', 1);
      const changeSet = await filby.getCurrentChangeSet(projection);
      eq(changeSet.description, '2021 VAT Rates Correction');
      deq(await filby.getAggregates(changeSet.id, 'VAT Rate', 1), [{ type: 'standard', rate: 0.3 }]);
      deq(await filby.getAggregates(await getChangeSetId('2021 VAT Rates'), 'VAT Rate', 1), [{ type: 'standard', rate: 0.25 }]);
    });

    it('should schedule notifications for re-issued change sets', async (t) => {
      await filby.applyYaml(
        t.name,
        ADD_ENTITY,
        transform(ADD_ENTITY).set('0.version', 2),
        ADD_PROJECTION,
        vatRate('2020', 'standard', 0.2),
        vatRate('2022', 'standard', 0.25),
        ADD_HOOK_CHANGE_SET_PROJECTION,
        transform(vatRate('2021', 'reduced', 0.05)).set('0.frames.0.version', 2),
      );

      const { rows: notifications } = await filby.withTransaction((tx) => tx.query(`
        SELECT h.name AS hook_name, n.projection_name, n.projection_version
        FROM fby_notification n
        INNER JOIN fby_hook h ON h.id = n.hook_id`));
      deq(notifications, [{ hook_name: 'sns/add-change-set/vat-rates-v1', projection_name: 'VAT Rates', projection_version: 1 }]);
    });

    it('should keep a same dated correction winning when a migration also backdates a change set', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION, vatRate('2025', 'standard', 0.2));
      await applyLaterYaml(t.name, vatRate('2024', 'reduced', 0.05), transform(vatRate('2025', 'standard', 0.3)).set('0.description', '2025 VAT Rates Correction'));

      deq(await getChangeSetHistory(), [
        { id: 1, description: '2025 VAT Rates', superseded_by: 4, reissued_from: null },
        { id: 2, description: '2024 VAT Rates', superseded_by: null, reissued_from: null },
        { id: 3, description: '2025 VAT Rates Correction', superseded_by: 5, reissued_from: null },
        { id: 4, description: '2025 VAT Rates', superseded_by: null, reissued_from: 1 },
        { id: 5, description: '2025 VAT Rates Correction', superseded_by: null, reissued_from: 3 },
      ]);

      const projection = await filby.getProjection('VAT Rates', 1);
      const changeSet = await filby.getCurrentChangeSet(projection);
      eq(changeSet.description, '2025 VAT Rates Correction');
      deq(await filby.getAggregates(changeSet.id, 'VAT Rate', 1), [{ type: 'reduced', rate: 0.05 }, { type: 'standard', rate: 0.3 }]);
    });

    it('should re-issue each later change set once when a migration backfills several change sets', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION, vatRate('2024', 'standard', 0.2), vatRate('2025', 'standard', 0.25), vatRate('2026', 'standard', 0.3));
      await applyLaterYaml(t.name, vatRate('2022', 'reduced', 0.05), vatRate('2023', 'reduced', 0.06));

      const history = await getChangeSetHistory();
      deq(history, [
        { id: 1, description: '2024 VAT Rates', superseded_by: 6, reissued_from: null },
        { id: 2, description: '2025 VAT Rates', superseded_by: 7, reissued_from: null },
        { id: 3, description: '2026 VAT Rates', superseded_by: 8, reissued_from: null },
        { id: 4, description: '2022 VAT Rates', superseded_by: null, reissued_from: null },
        { id: 5, description: '2023 VAT Rates', superseded_by: null, reissued_from: null },
        { id: 6, description: '2024 VAT Rates', superseded_by: null, reissued_from: 1 },
        { id: 7, description: '2025 VAT Rates', superseded_by: null, reissued_from: 2 },
        { id: 8, description: '2026 VAT Rates', superseded_by: null, reissued_from: 3 },
      ]);
      eq(history.filter(({ superseded_by }) => superseded_by !== null).length, 3);

      const projection = await filby.getProjection('VAT Rates', 1);
      const changeLog = await filby.getChangeLog(projection);
      deq(changeLog.map(({ description }) => description), ['2022 VAT Rates', '2023 VAT Rates', '2024 VAT Rates', '2025 VAT Rates', '2026 VAT Rates']);
      deq(await filby.getAggregates(changeLog.at(-1).id, 'VAT Rate', 1), [{ type: 'reduced', rate: 0.06 }, { type: 'standard', rate: 0.3 }]);
    });

    it('should re-issue each later change set once when a migration backfills several change sets in reverse order', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION, vatRate('2024', 'standard', 0.2), vatRate('2025', 'standard', 0.25), vatRate('2026', 'standard', 0.3));
      await applyLaterYaml(t.name, vatRate('2023', 'reduced', 0.06), vatRate('2022', 'reduced', 0.05));

      deq(await getChangeSetHistory(), [
        { id: 1, description: '2024 VAT Rates', superseded_by: 7, reissued_from: null },
        { id: 2, description: '2025 VAT Rates', superseded_by: 8, reissued_from: null },
        { id: 3, description: '2026 VAT Rates', superseded_by: 9, reissued_from: null },
        { id: 4, description: '2023 VAT Rates', superseded_by: 6, reissued_from: null },
        { id: 5, description: '2022 VAT Rates', superseded_by: null, reissued_from: null },
        { id: 6, description: '2023 VAT Rates', superseded_by: null, reissued_from: 4 },
        { id: 7, description: '2024 VAT Rates', superseded_by: null, reissued_from: 1 },
        { id: 8, description: '2025 VAT Rates', superseded_by: null, reissued_from: 2 },
        { id: 9, description: '2026 VAT Rates', superseded_by: null, reissued_from: 3 },
      ]);

      const projection = await filby.getProjection('VAT Rates', 1);
      const changeLog = await filby.getChangeLog(projection);
      deq(changeLog.map(({ description }) => description), ['2022 VAT Rates', '2023 VAT Rates', '2024 VAT Rates', '2025 VAT Rates', '2026 VAT Rates']);
      deq(await filby.getAggregates(changeLog[1].id, 'VAT Rate', 1), [{ type: 'reduced', rate: 0.06 }]);
      deq(await filby.getAggregates(changeLog.at(-1).id, 'VAT Rate', 1), [{ type: 'reduced', rate: 0.06 }, { type: 'standard', rate: 0.3 }]);
    });

    it('should leave live change set ids in effective date order after a migration that backdates one change set and adds a later one', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION, vatRate('2025', 'standard', 0.2));
      await applyLaterYaml(t.name, vatRate('2024', 'reduced', 0.05), vatRate('2026', 'standard', 0.25));

      deq(await getChangeSetHistory(), [
        { id: 1, description: '2025 VAT Rates', superseded_by: 4, reissued_from: null },
        { id: 2, description: '2024 VAT Rates', superseded_by: null, reissued_from: null },
        { id: 3, description: '2026 VAT Rates', superseded_by: 5, reissued_from: null },
        { id: 4, description: '2025 VAT Rates', superseded_by: null, reissued_from: 1 },
        { id: 5, description: '2026 VAT Rates', superseded_by: null, reissued_from: 3 },
      ]);

      const projection = await filby.getProjection('VAT Rates', 1);
      const changeLog = await filby.getChangeLog(projection);
      deq(changeLog.map(({ id }) => id), changeLog.toSorted((a, b) => a.effective - b.effective).map(({ id }) => id));

      const slug = t.name.replace(/ /g, '-').toLowerCase();
      await fs.promises.rm(path.join(import.meta.dirname, 'migrations', `002.${slug}.yaml`));
      await fs.promises.writeFile(path.join(import.meta.dirname, 'migrations', `003.${slug}.yaml`), vatRate('2027', 'standard', 0.3), { encoding: 'utf-8' });
      await filby.init();

      const history = await getChangeSetHistory();
      eq(history.length, 6);
      deq(history.at(-1), { id: 6, description: '2027 VAT Rates', superseded_by: null, reissued_from: null });
      eq(history.filter(({ superseded_by }) => superseded_by !== null).length, 2);
    });

    it('should re-issue only the later change sets when a migration backdates one change set', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION, vatRate('2025', 'standard', 0.2), vatRate('2027', 'standard', 0.25));
      await applyLaterYaml(t.name, vatRate('2026', 'reduced', 0.05));

      deq(await getChangeSetHistory(), [
        { id: 1, description: '2025 VAT Rates', superseded_by: null, reissued_from: null },
        { id: 2, description: '2027 VAT Rates', superseded_by: 4, reissued_from: null },
        { id: 3, description: '2026 VAT Rates', superseded_by: null, reissued_from: null },
        { id: 4, description: '2027 VAT Rates', superseded_by: null, reissued_from: 2 },
      ]);
    });

    it('should schedule one notification per hook and projection when a migration backfills several change sets', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION, ADD_HOOK_CHANGE_SET_PROJECTION, vatRate('2024', 'standard', 0.2), vatRate('2025', 'standard', 0.25), vatRate('2026', 'standard', 0.3));
      await applyLaterYaml(t.name, vatRate('2022', 'reduced', 0.05), vatRate('2023', 'reduced', 0.06));

      const notifications = await getNotifications();
      deq(notifications.map(({ hook_name, projection_name, projection_version, status }) => ({ hook_name, projection_name, projection_version, status })), [
        { hook_name: 'sns/add-change-set/vat-rates-v1', projection_name: 'VAT Rates', projection_version: 1, status: 'PENDING' },
      ]);
    });

    it('should forbid additional properties in frames', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_CHANGE_SET_1).merge('0.frames.0', { wombat: 1 })), (err) => {
        eq(err.message, "001.should-forbid-additional-properties-in-frames.yaml: /0/frames/0 must NOT have additional property 'wombat'");
        return true;
      });
    });

    it('should forbid additional properties', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_CHANGE_SET_1).merge('0', { wombat: 1 })), (err) => {
        eq(err.message, "001.should-forbid-additional-properties.yaml: /0 must NOT have additional property 'wombat'");
        return true;
      });
    });

    it('should store a field with no value as NULL', async (t) => {
      await filby.applyYaml(t.name, transform(ADD_ENTITY).insert('0.fields', { name: 'label', type: 'TEXT' }, 2), vatRateWith('label:'));

      const frames = await getDataFrames('2020 VAT Rates');
      eq(frames.length, 1);
      eq(frames[0].label, null);
    });

    it('should store a tilde as NULL', async (t) => {
      await filby.applyYaml(t.name, transform(ADD_ENTITY).insert('0.fields', { name: 'label', type: 'TEXT' }, 2), vatRateWith('label: ~'));

      const frames = await getDataFrames('2020 VAT Rates');
      eq(frames.length, 1);
      eq(frames[0].label, null);
    });

    it('should store a field with no value in a numeric column as NULL', async (t) => {
      await filby.applyYaml(t.name, transform(ADD_ENTITY).insert('0.fields', { name: 'threshold', type: 'INTEGER' }, 2), vatRateWith('threshold:'));

      const frames = await getDataFrames('2020 VAT Rates');
      eq(frames.length, 1);
      eq(frames[0].threshold, null);
    });

    it('should store a nested map as JSON', async (t) => {
      await filby.applyYaml(t.name, transform(ADD_ENTITY).insert('0.fields', { name: 'metadata', type: 'JSONB' }, 2), vatRateWith('metadata:\n            pool: true\n            region: south west'));

      const frames = await getDataFrames('2020 VAT Rates');
      eq(frames.length, 1);
      deq(frames[0].metadata, { pool: true, region: 'south west' });
    });

    it('should store a nested list as JSON', async (t) => {
      await filby.applyYaml(t.name, transform(ADD_ENTITY).insert('0.fields', { name: 'tags', type: 'JSONB' }, 2), vatRateWith('tags:\n            - food\n            - drink'));

      const frames = await getDataFrames('2020 VAT Rates');
      eq(frames.length, 1);
      deq(frames[0].tags, ['food', 'drink']);
    });

    for (const type of ['JSONB', 'JSON']) {
      it(`should store a csv cell for a ${type} field as the value it spells`, async (t) => {
        const cells = ['"{""pool"":true,""region"":""south west""}"', '"[""food"",""drink""]"', '1.5', '"""south west"""', 'false', 'null', ''];
        const source = await writeCsvText(t.name, ['fby_action,type,rate,metadata', ...cells.map((cell, index) => `SET,type ${index},0.${index},${cell}`)].join('\n'));
        await filby.applyYaml(t.name, transform(ADD_ENTITY).insert('0.fields', { name: 'metadata', type }, 2), transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, source }]));

        const frames = await getDataFrames('2020 VAT Rates');
        deq(frames.map((frame) => frame.metadata), [{ pool: true, region: 'south west' }, ['food', 'drink'], 1.5, 'south west', false, null, null]);
      });
    }

    it('should store a csv cell that looks like JSON as text for a field that is not JSON', async (t) => {
      const source = await writeCsvText(t.name, ['fby_action,type,rate,label', 'SET,standard,0.2,"{""pool"":true}"'].join('\n'));
      await filby.applyYaml(t.name, transform(ADD_ENTITY).insert('0.fields', { name: 'label', type: 'TEXT' }, 2), transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, source }]));

      const frames = await getDataFrames('2020 VAT Rates');
      eq(frames[0].label, '{"pool":true}');
    });

    it('should reject a csv cell for a JSONB field that is not JSON', async (t) => {
      const source = await writeCsvText(t.name, ['fby_action,type,rate,metadata', 'SET,standard,0.2,"{""pool"":true}"', 'SET,reduced,0.1,south west'].join('\n'));

      await rejects(() => filby.applyYaml(t.name, transform(ADD_ENTITY).insert('0.fields', { name: 'metadata', type: 'JSONB' }, 2), transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, source }])), (err) => {
        eq(err.code, INVALID_TEXT_REPRESENTATION);
        eq(err.message, "001.should-reject-a-csv-cell-for-a-jsonb-field-that-is-not-json.yaml: ./001.should-reject-a-csv-cell-for-a-jsonb-field-that-is-not-json.csv:3 (VAT Rate v1) - metadata 'south west' is not valid JSON.");
        return true;
      });
    });

    it('should store an inline empty string as NULL', async (t) => {
      await filby.applyYaml(t.name, transform(ADD_ENTITY).insert('0.fields', { name: 'label', type: 'TEXT' }, 2), vatRateWith('label: ""'));

      const frames = await getDataFrames('2020 VAT Rates');
      eq(frames[0].label, null);
    });

    it('should store an inline empty string for a JSONB field as NULL', async (t) => {
      await filby.applyYaml(t.name, transform(ADD_ENTITY).insert('0.fields', { name: 'metadata', type: 'JSONB' }, 2), vatRateWith('metadata: ""'));

      const frames = await getDataFrames('2020 VAT Rates');
      eq(frames[0].metadata, null);
    });

    it('should reject an inline empty string for a field that is not nullable', async (t) => {
      await rejects(() => filby.applyYaml(t.name, transform(ADD_ENTITY).insert('0.fields', { name: 'label', type: 'TEXT', nullable: false }, 2), vatRateWith('label: ""')), (err) => {
        eq(err.code, CHECK_VIOLATION);
        eq(err.message, '001.should-reject-an-inline-empty-string-for-a-field-that-is-not-nullable.yaml: /1/frames/0/data/0 (VAT Rate v1) - label needs a value.');
        return true;
      });
    });

    for (const { title, field, value, cell = value, fault } of [
      { title: 'text for a whole number', field: { name: 'sleeps', type: 'INTEGER' }, value: 'four', fault: "sleeps 'four' is not a valid whole number." },
      { title: 'text for a date', field: { name: 'opened', type: 'DATE' }, value: 'next week', fault: "opened 'next week' is not a valid date." },
      { title: 'a day its month does not have', field: { name: 'opened', type: 'DATE' }, value: '1968-04-31', fault: "opened '1968-04-31' is not a valid date." },
      { title: 'text for a date and time', field: { name: 'expires', type: 'TIMESTAMPTZ' }, value: 'wombat', fault: "expires 'wombat' is not a valid date and time." },
      { title: 'text for a time', field: { name: 'opens', type: 'TIME' }, value: 'noon-ish', fault: "opens 'noon-ish' is not a valid time." },
      { title: 'text for a boolean', field: { name: 'open', type: 'BOOLEAN' }, value: 'maybe', fault: "open 'maybe' is not true or false." },
      { title: 'a value another type refuses', field: { name: 'dates', type: 'DATERANGE' }, value: '[2027-07-01', fault: "dates '[2027-07-01' is not a valid DATERANGE." },
      { title: 'text longer than its field', field: { name: 'code', type: 'VARCHAR(2)' }, value: 'DCX', fault: "code 'DCX' is longer than 2 characters." },
      { title: 'text longer than a field of one character', field: { name: 'code', type: 'VARCHAR(1)' }, value: 'DC', fault: "code 'DC' is longer than 1 character." },
      { title: 'a whole number too large for its field', field: { name: 'sleeps', type: 'INTEGER' }, value: 99999999999, fault: "sleeps '99999999999' is not between -2147483648 and 2147483647." },
      { title: 'a whole number too large for a smallint field', field: { name: 'sleeps', type: 'SMALLINT' }, value: 99999, fault: "sleeps '99999' is not between -32768 and 32767." },
      { title: 'a whole number too large for a bigint field', field: { name: 'sleeps', type: 'BIGINT', json: 'string' }, value: '99999999999999999999', fault: "sleeps '99999999999999999999' is not between -9223372036854775808 and 9223372036854775807." },
      { title: 'a number with too many digits', field: { name: 'width', type: 'NUMERIC(4,1)', json: 'string' }, value: 123456.7, fault: "width '123456.7' is not between -999.9 and 999.9." },
      { title: 'a number too large for a real field', field: { name: 'width', type: 'REAL' }, value: '1e40', fault: "width '1e40' is not between -3.4028235e+38 and 3.4028235e+38." },
      { title: 'a time more precise than its field', field: { name: 'expires', type: 'TIMESTAMPTZ(3)' }, value: '2027-03-01T00:00:00.1234Z', fault: "expires '2027-03-01T00:00:00.1234Z' has more than 3 decimal places in its seconds." },
      { title: 'a time more precise than a field of one decimal place', field: { name: 'opens', type: 'TIME(1)' }, value: '10:00:00.12', fault: "opens '10:00:00.12' has more than 1 decimal place in its seconds." },
      { title: 'a decimal for a numeric field with no decimal places', field: { name: 'sleeps', type: 'NUMERIC(3)', json: 'string' }, value: 1.5, fault: "sleeps '1.5' is not a valid whole number." },
      { title: 'a value an interval field would alter', field: { name: 'stay', type: 'INTERVAL DAY' }, value: '1 day 2 hours', fault: "stay '1 day 2 hours' is not a valid INTERVAL DAY." },
      { title: 'text that is not a list', field: { name: 'sizes', type: 'INTEGER[]' }, value: 'four', fault: "sizes 'four' is not a valid INTEGER[]." },
      { title: 'a list with text for a whole number', field: { name: 'sizes', type: 'INTEGER[]' }, value: [1, 'four'], cell: '"{1,four}"', fault: { yaml: `sizes '[1,"four"]' has a value that is not a valid whole number.`, csv: "sizes '{1,four}' has a value that is not a valid whole number." } },
      { title: 'a list with text longer than its field', field: { name: 'codes', type: 'VARCHAR(2)[]' }, value: ['DC', 'DCX'], cell: '"{DC,DCX}"', fault: { yaml: `codes '["DC","DCX"]' has a value longer than 2 characters.`, csv: "codes '{DC,DCX}' has a value longer than 2 characters." } },
      { title: 'a list with a whole number too large for its field', field: { name: 'sizes', type: 'INTEGER[]' }, value: [1, 99999999999], cell: '"{1,99999999999}"', fault: { yaml: "sizes '[1,99999999999]' has a value that is not between -2147483648 and 2147483647.", csv: "sizes '{1,99999999999}' has a value that is not between -2147483648 and 2147483647." } },
      { title: 'a list with a time more precise than its field', field: { name: 'opens', type: 'TIME(0)[]' }, value: ['10:00:00', '10:00:00.6'], cell: '"{10:00:00,10:00:00.6}"', fault: { yaml: `opens '["10:00:00","10:00:00.6"]' has a value that is not in whole seconds.`, csv: "opens '{10:00:00,10:00:00.6}' has a value that is not in whole seconds." } },
      { title: 'a list with text its field would shorten', field: { name: 'codes', type: 'VARCHAR(2)[]' }, value: ['DC', 'PV  '], cell: '"{DC,""PV  ""}"', fault: { yaml: `codes '["DC","PV  "]' has a value longer than 2 characters.`, csv: `codes '{DC,"PV  "}' has a value longer than 2 characters.` } },
    ]) {
      it(`should say what is wrong with ${title} in inline data`, async (t) => {
        const frames = [{ entity: 'VAT Rate', version: 1, action: 'SET', data: [{ type: 'standard', rate: 0.2 }, { type: 'reduced', rate: 0.1, [field.name]: value }] }];

        await rejects(() => filby.applyYaml(t.name, transform(ADD_ENTITY).insert('0.fields', field, 2), transform(ADD_CHANGE_SET_1).set('0.frames', frames)), (err) => {
          eq(err.message, `001.${t.name.replace(/ /g, '-').toLowerCase()}.yaml: /1/frames/0/data/1 (VAT Rate v1) - ${fault.yaml ?? fault}`);
          return true;
        });
      });

      it(`should say what is wrong with ${title} in a csv file`, async (t) => {
        const source = await writeCsvText(t.name, [`fby_action,type,rate,${field.name}`, 'SET,standard,0.2,', `SET,reduced,0.1,${cell}`].join('\n'));

        await rejects(() => filby.applyYaml(t.name, transform(ADD_ENTITY).insert('0.fields', field, 2), transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, source }])), (err) => {
          eq(err.message, `001.${t.name.replace(/ /g, '-').toLowerCase()}.yaml: ${source}:3 (VAT Rate v1) - ${fault.csv ?? fault}`);
          return true;
        });
      });
    }

    it('should say what is wrong with a csv value the enum does not list', async (t) => {
      const entity = transform(ADD_ENTITY).set('0.fields', [{ name: 'type', type: 'vat_tax_rate' }, { name: 'rate', type: 'NUMERIC', json: 'string' }]);
      const source = await writeCsvText(t.name, ['fby_action,type,rate', 'SET,standard,0.2', 'SET,wombat,0.1'].join('\n'));

      await rejects(() => filby.applyYaml(t.name, ADD_ENUM, entity, transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, source }])), (err) => {
        eq(err.message, `001.should-say-what-is-wrong-with-a-csv-value-the-enum-does-not-list.yaml: ${source}:3 (VAT Rate v1) - type 'wombat' is not one of standard, reduced, zero.`);
        return true;
      });
    });

    it('should say what is wrong with a list holding a value the enum does not list', async (t) => {
      const entity = transform(ADD_ENTITY).insert('0.fields', { name: 'types', type: 'vat_tax_rate[]' }, 2);
      const frames = [{ entity: 'VAT Rate', version: 1, action: 'SET', data: [{ type: 'standard', rate: 0.2, types: ['zero', 'wombat'] }] }];

      await rejects(() => filby.applyYaml(t.name, ADD_ENUM, entity, transform(ADD_CHANGE_SET_1).set('0.frames', frames)), (err) => {
        eq(err.message, `001.should-say-what-is-wrong-with-a-list-holding-a-value-the-enum-does-not-list.yaml: /2/frames/0/data/0 (VAT Rate v1) - types '["zero","wombat"]' has a value that is not one of standard, reduced, zero.`);
        return true;
      });
    });

    it('should report a key of several fields that more than one row has', async (t) => {
      const entity = transform(transform(ADD_ENTITY).insert('0.fields', { name: 'Band', type: 'INTEGER' }, 1)).set('0.identified_by', ['type', 'Band']);
      const frames = [{ entity: 'VAT Rate', version: 1, action: 'SET', data: [{ type: 'standard', band: 1, rate: 0.2 }, { type: 'standard', band: 2, rate: 0.1 }, { type: 'standard', band: 1, rate: 0.3 }] }];

      await rejects(() => filby.applyYaml(t.name, entity, transform(ADD_CHANGE_SET_1).set('0.frames', frames)), (err) => {
        eq(err.message, "001.should-report-a-key-of-several-fields-that-more-than-one-row-has.yaml: /1/frames/0/data/2 (VAT Rate v1) - type 'standard' with Band '1' is in more than one row of this change set.");
        return true;
      });
    });

    it('should pass on what PostgreSQL says of a row it refuses for a reason Filby does not know', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY);
      await filby.withTransaction((tx) => tx.query('CREATE UNIQUE INDEX one_rate ON vat_rate_v1 (rate)'));
      const frames = [{ entity: 'VAT Rate', version: 1, action: 'SET', data: [{ type: 'standard', rate: 0.2 }, { type: 'reduced', rate: 0.2 }] }];

      const later = path.join(import.meta.dirname, 'migrations', '002.should-pass-on-what-postgresql-says-of-a-row-it-refuses-for-a-reason-filby-does-not-know.yaml');
      await fs.promises.unlink(later.replace('002.', '001.'));
      await fs.promises.writeFile(later, transform(ADD_CHANGE_SET_1).set('0.frames', frames).toString(), { encoding: 'utf-8' });

      await rejects(() => filby.init(), (err) => {
        eq(err.message, '002.should-pass-on-what-postgresql-says-of-a-row-it-refuses-for-a-reason-filby-does-not-know.yaml: /0/frames/0/data/1 (VAT Rate v1) - PostgreSQL refused this row: duplicate key value violates unique constraint "one_rate"');
        return true;
      });
    });

    it('should report a check that reads one field by the value of the field', async (t) => {
      const entity = transform(ADD_ENTITY).set('0.checks', { max_rate: 'rate <= 1' });
      const source = await writeCsvText(t.name, ['fby_action,type,rate', 'SET,standard,0.2', 'SET,reduced,1.1'].join('\n'));

      await rejects(() => filby.applyYaml(t.name, entity, transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, source }])), (err) => {
        eq(err.message, `001.should-report-a-check-that-reads-one-field-by-the-value-of-the-field.yaml: ${source}:3 (VAT Rate v1) - rate '1.1' fails the check 'max_rate'.`);
        return true;
      });
    });

    for (const action of ['SET', 'DELETE']) {
      it(`should reject an inline empty string in the key of a ${action} frame`, async (t) => {
        await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, action, data: [{ type: 'standard', rate: 0.2 }, { type: '', rate: 0.1 }] }])), (err) => {
          eq(err.code, NOT_NULL_VIOLATION);
          eq(err.message, `001.should-reject-an-inline-empty-string-in-the-key-of-a-${action.toLowerCase()}-frame.yaml: /1/frames/0/data/1 (VAT Rate v1) - type needs a value.`);
          return true;
        });
      });
    }

    it('should leave an inline empty string inside a list or a JSON value as it is', async (t) => {
      const entity = transform(transform(ADD_ENTITY).insert('0.fields', { name: 'tags', type: 'TEXT[]' }, 2)).insert('0.fields', { name: 'metadata', type: 'JSONB' }, 3);
      await filby.applyYaml(t.name, entity, vatRateWith('tags: ["food", ""]\n          metadata:\n            note: ""\n            notes: [""]'));

      const frames = await getDataFrames('2020 VAT Rates');
      deq(frames[0].tags, ['food', '']);
      deq(frames[0].metadata, { note: '', notes: [''] });
    });

    it('should store a string for a JSONB field written inline as a string', async (t) => {
      await filby.applyYaml(t.name, transform(ADD_ENTITY).insert('0.fields', { name: 'metadata', type: 'JSONB' }, 2), vatRateWith('metadata: "{ pool: true }"'));

      const frames = await getDataFrames('2020 VAT Rates');
      eq(frames[0].metadata, '{ pool: true }');
    });

    it('should store a quoted string that looks like a map as text', async (t) => {
      await filby.applyYaml(t.name, transform(ADD_ENTITY).insert('0.fields', { name: 'label', type: 'TEXT' }, 2), vatRateWith('label: "{ pool: true }"'));

      const frames = await getDataFrames('2020 VAT Rates');
      eq(frames.length, 1);
      eq(frames[0].label, '{ pool: true }');
    });

    it('should not lose a change set id when a migration fails', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, vatRate('2020', 'standard', 0.2));

      await rejects(() => applyLaterYaml(t.name, vatRate('2021', 'standard', 'twenty')), (err) => {
        eq(err.code, INVALID_TEXT_REPRESENTATION);
        return true;
      });
      await applyLaterYaml(t.name, vatRate('2021', 'standard', 20));

      eq(await getChangeSetId('2021 VAT Rates'), (await getChangeSetId('2020 VAT Rates')) + 1);
    });

    it('should not lose a re-issued change set id when a migration fails', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, vatRate('2027', 'standard', 0.25));

      await rejects(() => applyLaterYaml(t.name, vatRate('2026', 'reduced', 0.05), vatRate('2028', 'standard', 'twenty')), (err) => {
        eq(err.code, INVALID_TEXT_REPRESENTATION);
        return true;
      });
      await applyLaterYaml(t.name, vatRate('2026', 'reduced', 0.05), vatRate('2028', 'standard', 0.3));

      deq(await getChangeSetHistory(), [
        { id: 1, description: '2027 VAT Rates', superseded_by: 4, reissued_from: null },
        { id: 2, description: '2026 VAT Rates', superseded_by: null, reissued_from: null },
        { id: 3, description: '2028 VAT Rates', superseded_by: 5, reissued_from: null },
        { id: 4, description: '2027 VAT Rates', superseded_by: null, reissued_from: 1 },
        { id: 5, description: '2028 VAT Rates', superseded_by: null, reissued_from: 3 },
      ]);
    });

    it('should not reuse the id of a deleted change set', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, vatRate('2020', 'standard', 0.2), vatRate('2021', 'standard', 0.25));
      const deletedId = await getChangeSetId('2021 VAT Rates');
      await filby.withTransaction((tx) => tx.query('DELETE FROM fby_change_set WHERE id = $1', [deletedId]));

      await applyLaterYaml(t.name, vatRate('2022', 'standard', 0.3));

      eq(await getChangeSetId('2022 VAT Rates'), deletedId + 1);
    });

    it('should give a change set inserted with fby_next_change_set_id the next id', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, vatRate('2020', 'standard', 0.2));
      const firstId = await getChangeSetId('2020 VAT Rates');

      const { rows } = await filby.withTransaction((tx) => tx.query("INSERT INTO fby_change_set (id, effective, description) VALUES (fby_next_change_set_id(), '2021-04-05T00:00:00.000Z', '2021 VAT Rates') RETURNING id"));
      eq(rows[0].id, firstId + 1);

      await applyLaterYaml(t.name, vatRate('2022', 'standard', 0.3));
      eq(await getChangeSetId('2022 VAT Rates'), firstId + 2);
    });

    it('should reject a change set inserted without an id', async () => {
      await rejects(() => filby.withTransaction((tx) => tx.query("INSERT INTO fby_change_set (effective, description) VALUES (now(), '2020 VAT Rates')")), (err) => {
        eq(err.code, NOT_NULL_VIOLATION);
        return true;
      });
    });

    async function applyLaterYaml(name, ...script) {
      const slug = name.replace(/ /g, '-').toLowerCase();
      await fs.promises.rm(path.join(import.meta.dirname, 'migrations', `001.${slug}.yaml`), { force: true });
      await fs.promises.writeFile(path.join(import.meta.dirname, 'migrations', `002.${slug}.yaml`), script.join('\n'), { encoding: 'utf-8' });
      return filby.init();
    }

    it('should keep inline yaml data values as written', async (t) => {
      await filby.applyYaml(t.name, `
- operation: ADD_ENTITY
  name: Thing
  fields:
    Code: TEXT
    Big:
      type: BIGINT
      json: string
    Amount:
      type: NUMERIC
      json: string
    Label: TEXT
  key:
    - Code
- operation: ADD_CHANGE_SET
  description: inline
  effective: 2020-01-01T00:00:00Z
  changes:
    - entity: Thing@1
      action: SET
      data:
        - Code: 007
          Big: 9007199254740993
          Amount: 1.50
          Label: 1e3
        - Code: 0x1F
          Big: 1
          Amount: 2
          Label: yes`);

      const frames = await getDataFrames('inline', 'thing_v1');
      deq(frames.map(({ code, big, amount, label }) => ({ code, big, amount, label })), [
        { code: '007', big: '9007199254740993', amount: '1.50', label: '1e3' },
        { code: '0x1F', big: '1', amount: '2', label: 'yes' },
      ]);
    });

    it('should keep inline json data values as written', async (t) => {
      await filby.applyJson(t.name, `
        [
          {
            "operation": "ADD_ENTITY",
            "name": "Thing",
            "fields": { "Code": "TEXT", "Big": { "type": "BIGINT", "json": "string" }, "Amount": { "type": "NUMERIC", "json": "string" }, "Label": "TEXT" },
            "key": ["Code"]
          },
          {
            "operation": "ADD_CHANGE_SET",
            "description": "inline",
            "effective": "2020-01-01T00:00:00Z",
            "changes": [
              {
                "entity": "Thing@1",
                "action": "SET",
                "data": [
                  { "Code": "007", "Big": 9007199254740993, "Amount": 1.50, "Label": 1e3 }
                ]
              }
            ]
          }
        ]`);

      const frames = await getDataFrames('inline', 'thing_v1');
      deq(frames.map(({ code, big, amount, label }) => ({ code, big, amount, label })), [
        { code: '007', big: '9007199254740993', amount: '1.50', label: '1e3' },
      ]);
    });

    it('should parse json versions outside data as numbers', async (t) => {
      await filby.applyJson(t.name, `
        [
          {
            "operation": "ADD_ENTITY",
            "name": "VAT Rate",
            "version": 2,
            "fields": { "type": "TEXT", "rate": { "type": "NUMERIC", "json": "string" } },
            "key": ["type"]
          },
          {
            "operation": "ADD_PROJECTION",
            "name": "VAT Rates",
            "version": 2,
            "dependencies": [{ "entity": "VAT Rate", "version": 2 }],
            "query": "SELECT type, rate FROM get_vat_rate_v2_aggregate(fby_change_set_id) ORDER BY type"
          },
          {
            "operation": "ADD_CHANGE_SET",
            "description": "2020 VAT Rates",
            "effective": "2020-04-05T00:00:00Z",
            "frames": [{ "entity": "VAT Rate", "version": 2, "action": "SET", "data": [{ "type": "standard", "rate": 0.20 }] }]
          }
        ]`);

      const { rows: projections } = await filby.withTransaction((tx) => tx.query('SELECT name, version FROM fby_projection'));
      deq(projections, [{ name: 'VAT Rates', version: 2 }]);
      const frames = await getDataFrames('2020 VAT Rates', 'vat_rate_v2');
      eq(frames.length, 1);
      eq(frames[0].version, 2);
      eq(frames[0].rate, '0.20');
    });

    it('should keep inline yaml booleans as written in text columns', async (t) => {
      await filby.applyYaml(t.name, transform(ADD_ENTITY).insert('0.fields', { name: 'label', type: 'TEXT' }, 2), vatRateWith('label: True'));

      const frames = await getDataFrames('2020 VAT Rates');
      eq(frames.length, 1);
      eq(frames[0].label, 'True');
    });

    it('should cast inline yaml booleans to boolean columns', async (t) => {
      await filby.applyYaml(t.name, transform(ADD_ENTITY).insert('0.fields', { name: 'flag', type: 'BOOLEAN' }, 2), vatRateWith('flag: True'));

      const frames = await getDataFrames('2020 VAT Rates');
      eq(frames.length, 1);
      eq(frames[0].flag, true);
    });

    it('should cast inline json booleans to boolean columns', async (t) => {
      await filby.applyJson(t.name, `
        [
          {
            "operation": "ADD_ENTITY",
            "name": "VAT Rate",
            "fields": { "type": "TEXT", "flag": "BOOLEAN" },
            "key": ["type"]
          },
          {
            "operation": "ADD_CHANGE_SET",
            "description": "2020 VAT Rates",
            "effective": "2020-04-05T00:00:00Z",
            "changes": [{ "entity": "VAT Rate@1", "action": "SET", "data": [{ "type": "standard", "flag": false }] }]
          }
        ]`);

      const frames = await getDataFrames('2020 VAT Rates');
      eq(frames.length, 1);
      eq(frames[0].flag, false);
    });

    it('should store bare inline yaml numbers and booleans in json columns as json values', async (t) => {
      await filby.applyYaml(t.name, transform(ADD_ENTITY).set('0.fields', [{ name: 'type', type: 'TEXT' }, { name: 'rate', type: 'NUMERIC', json: 'string' }, { name: 'count', type: 'JSONB' }, { name: 'open', type: 'JSONB' }, { name: 'closed', type: 'JSONB' }]), vatRateWith('count: 1.50\n          open: true\n          closed: false'));

      const frames = await getDataFrames('2020 VAT Rates');
      eq(frames.length, 1);
      eq(frames[0].count, 1.5);
      eq(frames[0].open, true);
      eq(frames[0].closed, false);
      const { rows } = await filby.withTransaction((tx) => tx.query('SELECT count::TEXT AS count FROM vat_rate_v1'));
      eq(rows[0].count, '1.50');
    });

    it('should store bare inline json numbers and booleans in json columns as json values', async (t) => {
      await filby.applyJson(t.name, `
        [
          {
            "operation": "ADD_ENTITY",
            "name": "VAT Rate",
            "fields": { "type": "TEXT", "count": "JSONB", "open": "JSONB", "closed": "JSONB" },
            "key": ["type"]
          },
          {
            "operation": "ADD_CHANGE_SET",
            "description": "2020 VAT Rates",
            "effective": "2020-04-05T00:00:00Z",
            "changes": [{ "entity": "VAT Rate@1", "action": "SET", "data": [{ "type": "standard", "count": 1.50, "open": true, "closed": false }] }]
          }
        ]`);

      const frames = await getDataFrames('2020 VAT Rates');
      eq(frames.length, 1);
      eq(frames[0].count, 1.5);
      eq(frames[0].open, true);
      eq(frames[0].closed, false);
      const { rows } = await filby.withTransaction((tx) => tx.query('SELECT count::TEXT AS count FROM vat_rate_v1'));
      eq(rows[0].count, '1.50');
    });

    it('should store inline yaml values that are not json as text in json columns', async (t) => {
      await filby.applyYaml(t.name, transform(ADD_ENTITY).insert('0.fields', { name: 'metadata', type: 'JSONB' }, 2), vatRateWith('metadata: 007'));

      const frames = await getDataFrames('2020 VAT Rates');
      eq(frames.length, 1);
      eq(frames[0].metadata, '007');
    });

    it('should keep numbers in nested inline data as json numbers', async (t) => {
      await filby.applyYaml(t.name, transform(ADD_ENTITY).insert('0.fields', { name: 'metadata', type: 'JSONB' }, 2), vatRateWith('metadata:\n            pitches: 012\n            open: true'));

      const frames = await getDataFrames('2020 VAT Rates');
      eq(frames.length, 1);
      deq(frames[0].metadata, { pitches: 12, open: true });
    });
  });

  describe('Add Hook', () => {

    describe('Projection Specific', () => {

      it('should add hooks', async (t) => {
        await filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION, ADD_HOOK_CHANGE_SET_PROJECTION);

        const { rows: hooks } = await filby.withTransaction((tx) => tx.query(`
          SELECT h.name, h.event, p.name AS projection, version
          FROM fby_hook h
          LEFT JOIN fby_projection p ON h.projection_id = p.id
        `));

        eq(hooks.length, 1);
        deq(hooks[0], { name: 'sns/add-change-set/vat-rates-v1', event: 'ADD_CHANGE_SET', projection: 'VAT Rates', version: 1 });
      });

      it('should reject duplicate hook', async (t) => {
        await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION, ADD_HOOK_CHANGE_SET_PROJECTION, ADD_HOOK_CHANGE_SET_PROJECTION), (err) => {
          eq(err.message, "Hook 'sns/add-change-set/vat-rates-v1' already exists");
          return true;
        });
      });

      it('should require a name', async (t) => {
        await rejects(() => filby.applyYaml(t.name, transform(ADD_HOOK_CHANGE_SET_PROJECTION).del('0.name')), (err) => {
          eq(err.message, "001.should-require-a-name.yaml: /0 must have required property 'name'");
          return true;
        });
      });

      it('should require name to be a string', async (t) => {
        await rejects(() => filby.applyYaml(t.name, transform(ADD_HOOK_CHANGE_SET_PROJECTION).set('0.name', 1)), (err) => {
          eq(err.message, "001.should-require-name-to-be-a-string.yaml: /0/name must be of type 'string'");
          return true;
        });
      });

      it('should escape name', async (t) => {
        const injection = "pwned', null, 'ADD_CHANGE_SET', 1);RAISE EXCEPTION $💀$You have been pwned!$💀$;--";
        await filby.applyYaml(
          t.name,
          ADD_ENTITY,
          ADD_PROJECTION,
          transform(ADD_HOOK_CHANGE_SET_PROJECTION).set('0.name', injection),
        );

        const { rows: hooks } = await filby.withTransaction((tx) => tx.query(`
          SELECT h.name, h.event, p.name AS projection, version
          FROM fby_hook h
          LEFT JOIN fby_projection p ON h.projection_id = p.id
        `));

        eq(hooks.length, 1);
        deq(hooks[0], { name: injection, event: 'ADD_CHANGE_SET', projection: 'VAT Rates', version: 1 });
      });

      it('should require an event', async (t) => {
        await rejects(() => filby.applyYaml(t.name, transform(ADD_HOOK_CHANGE_SET_PROJECTION).del('0.event')), (err) => {
          eq(err.message, "001.should-require-an-event.yaml: /0 must have required property 'event'");
          return true;
        });
      });

      it('should require event to be a string', async (t) => {
        await rejects(() => filby.applyYaml(t.name, transform(ADD_HOOK_CHANGE_SET_PROJECTION).set('0.event', 1)), (err) => {
          eq(err.message, "001.should-require-event-to-be-a-string.yaml: /0/event must be of type 'string'");
          return true;
        });
      });

      it('should require event to be valid', async (t) => {
        await rejects(() => filby.applyYaml(t.name, transform(ADD_HOOK_CHANGE_SET_PROJECTION).set('0.event', 'wombat')), (err) => {
          eq(err.message, "001.should-require-event-to-be-valid.yaml: /0/event must be equal to one of the allowed values 'ADD_CHANGE_SET' or 'COMMENCE_CHANGE_SET'");
          return true;
        });
      });

      it('should require event to be a change set event', async (t) => {
        await rejects(() => filby.applyYaml(t.name, transform(ADD_HOOK_CHANGE_SET_PROJECTION).set('0.event', 'ADD_PROJECTION')), (err) => {
          eq(err.message, "001.should-require-event-to-be-a-change-set-event.yaml: /0/event must be equal to one of the allowed values 'ADD_CHANGE_SET' or 'COMMENCE_CHANGE_SET'");
          return true;
        });
      });

      it('should accept the COMMENCE_CHANGE_SET event', async (t) => {
        doesNotThrow(() => validateMigration(t.name, YAML.parse(transform(ADD_HOOK_CHANGE_SET_PROJECTION).set('0.event', 'COMMENCE_CHANGE_SET'))));
      });

      it('should add a projection specific COMMENCE_CHANGE_SET hook', async (t) => {
        await filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION, transform(ADD_HOOK_CHANGE_SET_PROJECTION).set('0.event', 'COMMENCE_CHANGE_SET'));

        const { rows: hooks } = await filby.withTransaction((tx) => tx.query(`
          SELECT h.name, h.event, p.name AS projection, version
          FROM fby_hook h
          LEFT JOIN fby_projection p ON h.projection_id = p.id
        `));

        deq(hooks, [{ name: 'sns/add-change-set/vat-rates-v1', event: 'COMMENCE_CHANGE_SET', projection: 'VAT Rates', version: 1 }]);
      });

      it('should require a projection', async (t) => {
        await rejects(() => filby.applyYaml(t.name, transform(ADD_HOOK_CHANGE_SET_PROJECTION).del('0.projection')), (err) => {
          eq(err.message, "001.should-require-a-projection.yaml: /0 must have required property 'projection'");
          return true;
        });
      });

      it('should require projection to be a string', async (t) => {
        await rejects(() => filby.applyYaml(t.name, transform(ADD_HOOK_CHANGE_SET_PROJECTION).set('0.projection', 1)), (err) => {
          eq(err.message, "001.should-require-projection-to-be-a-string.yaml: /0/projection must be of type 'string'");
          return true;
        });
      });

      it('should require projection to exist', async (t) => {
        await rejects(() => filby.applyYaml(
          t.name,
          ADD_ENTITY,
          ADD_PROJECTION,
          transform(ADD_HOOK_CHANGE_SET_PROJECTION).set('0.projection', 'wombat'),
        ), (err) => {
          eq(err.message, "Hook 'sns/add-change-set/vat-rates-v1' references a non existent projection 'wombat v1'; existing projections are 'VAT Rates v1'");
          return true;
        });
      });

      it('should suggest a projection that differs only by case', async (t) => {
        await rejects(() => filby.applyYaml(
          t.name,
          ADD_ENTITY,
          ADD_PROJECTION,
          transform(ADD_HOOK_CHANGE_SET_PROJECTION).set('0.projection', 'vat rates'),
        ), (err) => {
          eq(err.message, "Hook 'sns/add-change-set/vat-rates-v1' references a non existent projection 'vat rates v1'; did you mean 'VAT Rates v1'?");
          return true;
        });
      });

      it('should list every existing projection when the projection does not exist', async (t) => {
        await rejects(() => filby.applyYaml(
          t.name,
          ADD_ENTITY,
          ADD_PROJECTION,
          transform(ADD_PROJECTION).set('0.version', 2),
          transform(ADD_HOOK_CHANGE_SET_PROJECTION).set('0.projection', 'wombat'),
        ), (err) => {
          eq(err.message, "Hook 'sns/add-change-set/vat-rates-v1' references a non existent projection 'wombat v1'; existing projections are 'VAT Rates v1', 'VAT Rates v2'");
          return true;
        });
      });

      it('should report that no projections exist when the projection does not exist', async (t) => {
        await rejects(() => filby.applyYaml(t.name, ADD_HOOK_CHANGE_SET_PROJECTION), (err) => {
          eq(err.message, "Hook 'sns/add-change-set/vat-rates-v1' references a non existent projection 'VAT Rates v1'; no projections exist");
          return true;
        });
      });

      it('should escape projection', async (t) => {
        const injection = "pwned', 1);RAISE EXCEPTION $💀$You have been pwned!$💀$;";
        await filby.applyYaml(
          t.name,
          ADD_ENTITY,
          transform(ADD_PROJECTION).set('0.name', injection),
          transform(ADD_HOOK_CHANGE_SET_PROJECTION).set('0.projection', injection),
        );

        const { rows: hooks } = await filby.withTransaction((tx) => tx.query(`
          SELECT h.name, h.event, p.name AS projection, version
          FROM fby_hook h
          LEFT JOIN fby_projection p ON h.projection_id = p.id
        `));

        eq(hooks.length, 1);
        deq(hooks[0], { name: 'sns/add-change-set/vat-rates-v1', event: 'ADD_CHANGE_SET', projection: injection, version: 1 });
      });

      it('should require a version', async (t) => {
        await rejects(() => filby.applyYaml(t.name, transform(ADD_HOOK_CHANGE_SET_PROJECTION).del('0.version')), (err) => {
          eq(err.message, "001.should-require-a-version.yaml: /0 must have required property 'version'");
          return true;
        });
      });

      it('should require version to be an integer', async (t) => {
        await rejects(() => filby.applyYaml(t.name, transform(ADD_HOOK_CHANGE_SET_PROJECTION).set('0.version', 'wombat')), (err) => {
          eq(err.message, "001.should-require-version-to-be-an-integer.yaml: /0/version must be of type 'integer'");
          return true;
        });
      });

      it('should accept projection@version references', async (t) => {
        await filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION, transform(transform(ADD_HOOK_CHANGE_SET_PROJECTION).del('0.version')).set('0.projection', 'VAT Rates@1'));

        const { rows: hooks } = await filby.withTransaction((tx) => tx.query(`
          SELECT h.name, h.event, p.name AS projection, version
          FROM fby_hook h
          LEFT JOIN fby_projection p ON h.projection_id = p.id
        `));

        deq(hooks, [{ name: 'sns/add-change-set/vat-rates-v1', event: 'ADD_CHANGE_SET', projection: 'VAT Rates', version: 1 }]);
      });

      it('should require projection@version references to exist', async (t) => {
        await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION, transform(transform(ADD_HOOK_CHANGE_SET_PROJECTION).del('0.version')).set('0.projection', 'VAT Rates@2')), (err) => {
          eq(err.message, "Hook 'sns/add-change-set/vat-rates-v1' references a non existent projection 'VAT Rates v2'; existing projections are 'VAT Rates v1'");
          return true;
        });
      });

      it('should require projection@version references to use a change set event', async (t) => {
        await rejects(() => filby.applyYaml(t.name, transform(transform(transform(ADD_HOOK_CHANGE_SET_PROJECTION).del('0.version')).set('0.projection', 'VAT Rates@1')).set('0.event', 'ADD_PROJECTION')), (err) => {
          eq(err.message, "001.should-require-projection@version-references-to-use-a-change-set-event.yaml: /0/event must be equal to one of the allowed values 'ADD_CHANGE_SET' or 'COMMENCE_CHANGE_SET'");
          return true;
        });
      });

      it('should reject projection references that also specify a version', async (t) => {
        await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION, transform(ADD_HOOK_CHANGE_SET_PROJECTION).set('0.projection', 'VAT Rates@1')), (err) => {
          eq(err.message, "Reference 'VAT Rates@1' must not also specify a version");
          return true;
        });
      });

      it('should allow a description', async (t) => {
        await filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION, transform(ADD_HOOK_CHANGE_SET_PROJECTION).merge('0.description', 'wombat'));
      });

      it('should require description to be a string', async (t) => {
        await rejects(() => filby.applyYaml(t.name, transform(ADD_HOOK_CHANGE_SET_PROJECTION).merge('0.description', 1)), (err) => {
          eq(err.message, "001.should-require-description-to-be-a-string.yaml: /0/description must be of type 'string'");
          return true;
        });
      });

      it('should escape description', async (t) => {
        const injection = "pwned', 'ADD_CHANGE_SET', 1);RAISE EXCEPTION $💀$You have been pwned!$💀$;--";
        await filby.applyYaml(
          t.name,
          ADD_ENTITY,
          ADD_PROJECTION,
          transform(ADD_HOOK_CHANGE_SET_PROJECTION).set('0.description', injection),
        );

        const { rows: projections } = await filby.withTransaction((tx) => tx.query('SELECT description FROM fby_hook'));
        eq(projections.length, 1);
        deq(projections[0], { description: injection });
      });

      it('should forbid additional properties', async (t) => {
        await rejects(() => filby.applyYaml(t.name, transform(ADD_HOOK_CHANGE_SET_PROJECTION).merge('0', { wombat: 1 })), (err) => {
          eq(err.message, "001.should-forbid-additional-properties.yaml: /0 must NOT have additional property 'wombat'");
          return true;
        });
      });
    });

    describe('General', () => {

      it('should add hooks', async (t) => {
        await filby.applyYaml(t.name, ADD_HOOK_CHANGE_SET_GENERAL);

        const { rows: hooks } = await filby.withTransaction((tx) => tx.query(`
          SELECT h.name, h.event, p.name AS projection, version
          FROM fby_hook h
          LEFT JOIN fby_projection p ON h.projection_id = p.id
        `));

        eq(hooks.length, 1);
        deq(hooks[0], { name: 'sns/add-change-set/*', event: 'ADD_CHANGE_SET', projection: null, version: null });
      });

      it('should reject duplicate hook', async (t) => {
        await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION, ADD_HOOK_CHANGE_SET_GENERAL, ADD_HOOK_CHANGE_SET_GENERAL), (err) => {
          eq(err.message, "Hook 'sns/add-change-set/*' already exists");
          return true;
        });
      });

      it('should reject a duplicate hook whose name contains a percent sign', async (t) => {
        const ADD_PERCENT_HOOK = transform(ADD_HOOK_CHANGE_SET_GENERAL).set('0.name', '100% coverage');
        await rejects(() => filby.applyYaml(t.name, ADD_PERCENT_HOOK, ADD_PERCENT_HOOK), (err) => {
          eq(err.message, "Hook '100% coverage' already exists");
          return true;
        });
      });

      it('should reject a duplicate hook whose name contains a backslash', async (t) => {
        const ADD_BACKSLASH_HOOK = transform(ADD_HOOK_CHANGE_SET_GENERAL).set('0.name', 'sns\\add-change-set');
        await rejects(() => filby.applyYaml(t.name, ADD_BACKSLASH_HOOK, ADD_BACKSLASH_HOOK), (err) => {
          eq(err.message, "Hook 'sns\\add-change-set' already exists");
          return true;
        });
      });

      it('should require a name', async (t) => {
        await rejects(() => filby.applyYaml(t.name, transform(ADD_HOOK_CHANGE_SET_PROJECTION).del('0.name')), (err) => {
          eq(err.message, "001.should-require-a-name.yaml: /0 must have required property 'name'");
          return true;
        });
      });

      it('should require name to be a string', async (t) => {
        await rejects(() => filby.applyYaml(t.name, transform(ADD_HOOK_CHANGE_SET_PROJECTION).set('0.name', 1)), (err) => {
          eq(err.message, "001.should-require-name-to-be-a-string.yaml: /0/name must be of type 'string'");
          return true;
        });
      });

      it('should escape name', async (t) => {
        await filby.applyYaml(
          t.name,
          ADD_ENTITY,
          ADD_PROJECTION,
          transform(ADD_HOOK_CHANGE_SET_GENERAL).set('0.name', "pwned', 1);RAISE EXCEPTION $💀$You have been pwned!$💀$;"),
        );

        const { rows: hooks } = await filby.withTransaction((tx) => tx.query(`
          SELECT h.name, h.event, p.name AS projection, version
          FROM fby_hook h
          LEFT JOIN fby_projection p ON h.projection_id = p.id
        `));

        eq(hooks.length, 1);
        deq(hooks[0], { name: "pwned', 1);RAISE EXCEPTION $💀$You have been pwned!$💀$;", event: 'ADD_CHANGE_SET', projection: null, version: null });
      });

      it('should require an event', async (t) => {
        await rejects(() => filby.applyYaml(t.name, transform(ADD_HOOK_CHANGE_SET_GENERAL).del('0.event')), (err) => {
          eq(err.message, "001.should-require-an-event.yaml: /0 must have required property 'event'");
          return true;
        });
      });

      it('should require event to be a string', async (t) => {
        await rejects(() => filby.applyYaml(t.name, transform(ADD_HOOK_CHANGE_SET_GENERAL).set('0.event', 1)), (err) => {
          eq(err.message, "001.should-require-event-to-be-a-string.yaml: /0/event must be of type 'string'");
          return true;
        });
      });

      it('should require event to be valid', async (t) => {
        await rejects(() => filby.applyYaml(t.name, transform(ADD_HOOK_CHANGE_SET_GENERAL).set('0.event', 'wombat')), (err) => {
          eq(err.message, "001.should-require-event-to-be-valid.yaml: /0/event must be equal to one of the allowed values 'ADD_PROJECTION', 'DROP_PROJECTION', 'ADD_CHANGE_SET' or 'COMMENCE_CHANGE_SET'");
          return true;
        });
      });

      it('should allow a description', async (t) => {
        await filby.applyYaml(t.name, transform(ADD_HOOK_CHANGE_SET_GENERAL).merge('0.description', 'wombat'));
      });

      it('should require description to be a string', async (t) => {
        await rejects(() => filby.applyYaml(t.name, transform(ADD_HOOK_CHANGE_SET_GENERAL).merge('0.description', 1)), (err) => {
          eq(err.message, "001.should-require-description-to-be-a-string.yaml: /0/description must be of type 'string'");
          return true;
        });
      });

      it('should escape description', async (t) => {
        const injection = "pwned', 'ADD_CHANGE_SET', null);RAISE EXCEPTION $💀$You have been pwned!$💀$;--";
        await filby.applyYaml(
          t.name,
          ADD_ENTITY,
          ADD_PROJECTION,
          transform(ADD_HOOK_CHANGE_SET_GENERAL).set('0.description', injection),
        );

        const { rows: projections } = await filby.withTransaction((tx) => tx.query('SELECT description FROM fby_hook'));
        eq(projections.length, 1);
        deq(projections[0], { description: injection });
      });

      it('should forbid additional properties', async (t) => {
        await rejects(() => filby.applyYaml(t.name, transform(ADD_HOOK_CHANGE_SET_GENERAL).merge('0', { wombat: 1 })), (err) => {
          eq(err.message, "001.should-forbid-additional-properties.yaml: /0 must NOT have additional property 'wombat'");
          return true;
        });
      });
    });
  });

  describe('Drop Hook', () => {

    describe('Projection Specific', () => {

      it('should drop hooks', async (t) => {
        await filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION, ADD_HOOK_CHANGE_SET_PROJECTION, DROP_HOOK_ADD_CHANGE_SET_PROJECTION);
        const { rows: hooks } = await filby.withTransaction((tx) => tx.query('SELECT * FROM fby_hook'));
        eq(hooks.length, 0);
      });

      it('should ignore other hooks', async (t) => {
        const ADD_ANOTHER_PROJECTION_HOOK = `
- operation: ADD_HOOK
  name: httpbin/add-change-set/vat-rates-v1
  event: ADD_CHANGE_SET
  projection: VAT Rates
  version: 1
`;
        await filby.applyYaml(
          t.name,
          ADD_ENTITY,
          ADD_PROJECTION,
          ADD_HOOK_CHANGE_SET_PROJECTION,
          ADD_ANOTHER_PROJECTION_HOOK,
          DROP_HOOK_ADD_CHANGE_SET_PROJECTION,
        );

        const { rows: hooks } = await filby.withTransaction((tx) => tx.query('SELECT * FROM fby_hook'));
        eq(hooks.length, 1);
      });

      it('should require a name', async (t) => {
        await rejects(() => filby.applyYaml(t.name, transform(DROP_HOOK_ADD_CHANGE_SET_PROJECTION).del('0.name')), (err) => {
          eq(err.message, "001.should-require-a-name.yaml: /0 must have required property 'name'");
          return true;
        });
      });

      it('should require name to be a string', async (t) => {
        await rejects(() => filby.applyYaml(t.name, transform(DROP_HOOK_ADD_CHANGE_SET_PROJECTION).set('0.name', 1)), (err) => {
          eq(err.message, "001.should-require-name-to-be-a-string.yaml: /0/name must be of type 'string'");
          return true;
        });
      });

      it('should escape name', async (t) => {
        const injection = "pwned', 1);RAISE EXCEPTION $💀$You have been pwned!$💀$;";
        await filby.applyYaml(
          t.name,
          ADD_ENTITY,
          ADD_PROJECTION,
          transform(ADD_HOOK_CHANGE_SET_PROJECTION).set('0.name', injection),
          transform(DROP_HOOK_ADD_CHANGE_SET_PROJECTION).set('0.name', injection),
        );

        const { rows: hooks } = await filby.withTransaction((tx) => tx.query(`
          SELECT h.name, h.event, p.name AS projection, version
          FROM fby_hook h
          LEFT JOIN fby_projection p ON h.projection_id = p.id
        `));

        eq(hooks.length, 0);
      });

      it('should allow a description', async (t) => {
        await filby.applyYaml(
          t.name,
          ADD_ENTITY,
          ADD_PROJECTION,
          ADD_HOOK_CHANGE_SET_PROJECTION,
          transform(DROP_HOOK_ADD_CHANGE_SET_PROJECTION).merge('0.description', 'wombat'),
        );
      });

      it('should require description to be a string', async (t) => {
        await rejects(() => filby.applyYaml(t.name, transform(DROP_HOOK_ADD_CHANGE_SET_PROJECTION).merge('0.description', 1)), (err) => {
          eq(err.message, "001.should-require-description-to-be-a-string.yaml: /0/description must be of type 'string'");
          return true;
        });
      });

      it('should forbid additional properties', async (t) => {
        await rejects(() => filby.applyYaml(t.name, transform(DROP_HOOK_ADD_CHANGE_SET_PROJECTION).merge('0', { wombat: 1 })), (err) => {
          eq(err.message, "001.should-forbid-additional-properties.yaml: /0 must NOT have additional property 'wombat'");
          return true;
        });
      });

      it('should report missing hooks', async (t) => {
        await rejects(() => filby.applyYaml(t.name, DROP_HOOK_ADD_CHANGE_SET_PROJECTION), (err) => {
          eq(err.message, "Hook 'sns/add-change-set/vat-rates-v1' does not exist");
          return true;
        });
      });
    });

    describe('General', () => {

      it('should drop hooks', async (t) => {
        await filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION, ADD_HOOK_CHANGE_SET_GENERAL, DROP_HOOK_ADD_CHANGE_SET_GENERAL);
        const { rows: hooks } = await filby.withTransaction((tx) => tx.query('SELECT * FROM fby_hook'));
        eq(hooks.length, 0);
      });

      it('should ignore other hooks', async (t) => {
        const ADD_ANOTHER_GENERAL_HOOK = `
- operation: ADD_HOOK
  name: httpbin/add-change-set/vat-rates-v1
  event: ADD_CHANGE_SET
`;
        await filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION, ADD_HOOK_CHANGE_SET_GENERAL, ADD_ANOTHER_GENERAL_HOOK, DROP_HOOK_ADD_CHANGE_SET_GENERAL);

        const { rows: hooks } = await filby.withTransaction((tx) => tx.query('SELECT * FROM fby_hook'));
        eq(hooks.length, 1);
      });

      it('should require a name', async (t) => {
        await rejects(() => filby.applyYaml(t.name, transform(DROP_HOOK_ADD_CHANGE_SET_GENERAL).del('0.name')), (err) => {
          eq(err.message, "001.should-require-a-name.yaml: /0 must have required property 'name'");
          return true;
        });
      });

      it('should require name to be a string', async (t) => {
        await rejects(() => filby.applyYaml(t.name, transform(DROP_HOOK_ADD_CHANGE_SET_GENERAL).set('0.name', 1)), (err) => {
          eq(err.message, "001.should-require-name-to-be-a-string.yaml: /0/name must be of type 'string'");
          return true;
        });
      });

      it('should escape name', async (t) => {
        const injection = "pwned', 1);RAISE EXCEPTION $💀$You have been pwned!$💀$;";
        await filby.applyYaml(
          t.name,
          ADD_ENTITY,
          ADD_PROJECTION,
          transform(ADD_HOOK_CHANGE_SET_GENERAL).set('0.name', injection),
          transform(DROP_HOOK_ADD_CHANGE_SET_GENERAL).set('0.name', injection),
        );

        const { rows: hooks } = await filby.withTransaction((tx) => tx.query(`
          SELECT h.name, h.event, p.name AS projection, version
          FROM fby_hook h
          LEFT JOIN fby_projection p ON h.projection_id = p.id
        `));

        eq(hooks.length, 0);
      });

      it('should allow a description', async (t) => {
        await filby.applyYaml(t.name, ADD_HOOK_CHANGE_SET_GENERAL, transform(DROP_HOOK_ADD_CHANGE_SET_GENERAL).merge('0.description', 'wombat'));
      });

      it('should require description to be a string', async (t) => {
        await rejects(() => filby.applyYaml(t.name, transform(DROP_HOOK_ADD_CHANGE_SET_GENERAL).merge('0.description', 1)), (err) => {
          eq(err.message, "001.should-require-description-to-be-a-string.yaml: /0/description must be of type 'string'");
          return true;
        });
      });

      it('should forbid additional properties', async (t) => {
        await rejects(() => filby.applyYaml(t.name, transform(DROP_HOOK_ADD_CHANGE_SET_GENERAL).merge('0', { wombat: 1 })), (err) => {
          eq(err.message, "001.should-forbid-additional-properties.yaml: /0 must NOT have additional property 'wombat'");
          return true;
        });
      });

      it('should report missing hooks', async (t) => {
        await rejects(() => filby.applyYaml(t.name, DROP_HOOK_ADD_CHANGE_SET_GENERAL), (err) => {
          eq(err.message, "Hook 'sns/add-change-set/*' does not exist");
          return true;
        });
      });

      it('should report missing hooks whose name contains a percent sign', async (t) => {
        await rejects(() => filby.applyYaml(t.name, transform(DROP_HOOK_ADD_CHANGE_SET_GENERAL).set('0.name', '100% coverage')), (err) => {
          eq(err.message, "Hook '100% coverage' does not exist");
          return true;
        });
      });
    });
  });

  describe('Aggregates', () => {

    const ADD_CHANGE_SET_2 = loadYaml('ADD_CHANGE_SET_2');
    const ADD_CHANGE_SET_3 = loadYaml('ADD_CHANGE_SET_3');
    const ADD_CHANGE_SET_4 = loadYaml('ADD_CHANGE_SET_4');
    const ADD_CHANGE_SET_5 = loadYaml('ADD_CHANGE_SET_5');
    const ADD_ACTION_ENTITY = transform(ADD_ENTITY).set('0.fields', [{ name: 'type', type: 'TEXT' }, { name: 'action', type: 'TEXT' }]);

    it('should aggregate data frames up to the specified change set', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION, ADD_CHANGE_SET_1, ADD_CHANGE_SET_2, ADD_CHANGE_SET_3);

      const projection = await filby.getProjection('VAT Rates', 1);
      const changeLog = await filby.getChangeLog(projection);

      await filby.withTransaction(async (tx) => {
        const { rows: aggregate1 } = await tx.query('SELECT * FROM get_vat_rate_v1_aggregate($1) ORDER BY rate DESC', [changeLog[0].id]);
        eq(aggregate1.length, 3);
        deq(aggregate1[0], { type: 'standard', rate: 0.10 });
        deq(aggregate1[1], { type: 'reduced', rate: 0.05 });
        deq(aggregate1[2], { type: 'zero', rate: 0 });

        const { rows: aggregate3 } = await tx.query('SELECT * FROM get_vat_rate_v1_aggregate($1) ORDER BY rate DESC NULLS LAST', [changeLog[2].id]);
        eq(aggregate3.length, 3);
        deq(aggregate3[0], { type: 'standard', rate: 0.15 });
        deq(aggregate3[1], { type: 'reduced', rate: 0.10 });
        deq(aggregate1[2], { type: 'zero', rate: 0 });
      });
    });

    it('should return each field as a string or a number as its entity declares', async (t) => {
      await filby.applyYaml(t.name, ADD_JSON_ENTITIES, ADD_JSON_CHANGE_SET);
      const changeSetId = await getChangeSetId('2020 Parks');

      deepStrictEqual(await filby.getAggregates(changeSetId, 'park', 1), [
        { code: 'DC', rating: 4.5, visitors: '9007199254740993', scores: [1.5, null, 20], ledger: ['12345678901234567890.10', '0.50'], counts: [1, 9007199254740991], ids: ['9007199254740993'] },
        { code: 'PV', rating: null, visitors: null, scores: null, ledger: null, counts: null, ids: null },
      ]);
      deepStrictEqual(await filby.getAggregates(changeSetId, 'season', 1), [{ park_code: 'DC', type: 'Guests', capacity: 250, turnover: '12345678901234567890.10' }]);
    });

    it('should ignore lower change sets with a later effective date', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION, ADD_CHANGE_SET_1, ADD_CHANGE_SET_2, ADD_CHANGE_SET_3, ADD_CHANGE_SET_4, ADD_CHANGE_SET_5);

      const changeSetId = await getChangeSetId('2022 VAT Rates Fix');

      await filby.withTransaction(async (tx) => {
        const { rows: aggregate1 } = await tx.query('SELECT * FROM get_vat_rate_v1_aggregate($1) ORDER BY rate DESC', [changeSetId]);
        eq(aggregate1.length, 3);
        deq(aggregate1[0], { type: 'standard', rate: 0.16 });
        deq(aggregate1[1], { type: 'reduced', rate: 0.11 });
        deq(aggregate1[2], { type: 'zero', rate: 0 });
      });
    });

    it('should generate stable sql aggregate functions', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY);

      const { rows } = await filby.withTransaction((tx) => tx.query(`
        SELECT l.lanname AS language, p.provolatile AS volatility
        FROM pg_proc p
        INNER JOIN pg_language l ON l.oid = p.prolang
        WHERE p.proname = 'get_vat_rate_v1_aggregate'`));
      deq(rows, [{ language: 'sql', volatility: 's' }]);
    });

    it('should inline aggregate functions so that filters are applied before materialisation', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION, ADD_CHANGE_SET_1);

      const changeSetId = await getChangeSetId('2020 VAT Rates');
      const { rows } = await filby.withTransaction((tx) => tx.query(`EXPLAIN SELECT * FROM get_vat_rate_v1_aggregate(${changeSetId}) WHERE type = 'standard'`));
      const plan = rows.map((row) => row['QUERY PLAN']).join('\n');
      ok(!plan.includes('Function Scan'), plan);
    });

    it('should prefer the frame with the latest effective date over the most recently added frame', async (t) => {
      await filby.applyYaml(
        t.name,
        ADD_ENTITY,
        ADD_PROJECTION,
        vatRate('2020', 'standard', 0.175),
        vatRate('2022', 'standard', 0.20),
        vatRate('2021', 'standard', 0.18),
        vatRate('2023', 'reduced', 0.05),
      );

      await filby.withTransaction(async (tx) => {
        const { rows: aggregate2021 } = await tx.query('SELECT * FROM get_vat_rate_v1_aggregate($1)', [await getChangeSetId('2021 VAT Rates')]);
        deq(aggregate2021, [{ type: 'standard', rate: 0.18 }]);

        const { rows: aggregate2023 } = await tx.query('SELECT * FROM get_vat_rate_v1_aggregate($1) ORDER BY rate DESC', [await getChangeSetId('2023 VAT Rates')]);
        deq(aggregate2023, [{ type: 'standard', rate: 0.20 }, { type: 'reduced', rate: 0.05 }]);
      });
    });

    it('should exclude aggregates where the most recent frame was a delete', async (t) => {
      await filby.applyYaml(
        t.name,
        ADD_ENTITY,
        ADD_PROJECTION,
        ADD_CHANGE_SET_1,
        ADD_CHANGE_SET_2,
        transform(ADD_CHANGE_SET_3).set('0.frames.1.action', 'DELETE'),
      );

      const projection = await filby.getProjection('VAT Rates', 1);
      const changeLog = await filby.getChangeLog(projection);

      await filby.withTransaction(async (tx) => {
        const { rows: aggregate1 } = await tx.query('SELECT * FROM get_vat_rate_v1_aggregate($1) ORDER BY rate DESC', [changeLog[0].id]);
        eq(aggregate1.length, 3);
        deq(aggregate1[0], { type: 'standard', rate: 0.10 });
        deq(aggregate1[1], { type: 'reduced', rate: 0.05 });
        deq(aggregate1[2], { type: 'zero', rate: 0 });

        const { rows: aggregate3 } = await tx.query('SELECT * FROM get_vat_rate_v1_aggregate($1) ORDER BY rate DESC NULLS LAST', [changeLog[2].id]);
        eq(aggregate3.length, 2);
        deq(aggregate3[0], { type: 'standard', rate: 0.15 });
        deq(aggregate3[1], { type: 'zero', rate: 0 });
      });
    });

    it('should load data frames from csv files', async (t) => {

      const transforms = [
        (yaml) => transform(yaml).set('2.frames.0.source', '../dsl/datafiles/vat-rate-v1-2020.csv'),
        (yaml) => transform(yaml).del('2.frames.0.action'),
        (yaml) => transform(yaml).del('2.frames.0.data'),
        (yaml) => transform(yaml).del('2.frames.1'),
        (yaml) => transform(yaml).del('2.frames.1'),
        (yaml) => transform(yaml).set('3.frames.0.source', '../dsl/datafiles/vat-rate-v1-2021.csv'),
        (yaml) => transform(yaml).del('3.frames.0.action'),
        (yaml) => transform(yaml).del('3.frames.0.data'),
        (yaml) => transform(yaml).del('3.frames.1'),
        (yaml) => transform(yaml).set('4.frames.0.source', '../dsl/datafiles/vat-rate-v1-2022.csv'),
        (yaml) => transform(yaml).del('4.frames.0.action'),
        (yaml) => transform(yaml).del('4.frames.0.data'),
        (yaml) => transform(yaml).del('4.frames.1'),
      ];

      const yaml = transforms.reduce((document, tx) => {
        return tx(document);
      }, [ADD_ENTITY, ADD_PROJECTION, ADD_CHANGE_SET_1, ADD_CHANGE_SET_2, ADD_CHANGE_SET_3].join('\n'));

      await filby.applyYaml(t.name, yaml);

      const projection = await filby.getProjection('VAT Rates', 1);
      const changeLog = await filby.getChangeLog(projection);

      await filby.withTransaction(async (tx) => {
        const { rows: aggregate1 } = await tx.query('SELECT * FROM get_vat_rate_v1_aggregate($1) ORDER BY rate DESC', [changeLog[0].id]);
        eq(aggregate1.length, 3);
        deq(aggregate1[0], { type: 'standard', rate: 0.10 });
        deq(aggregate1[1], { type: 'reduced', rate: 0.05 });
        deq(aggregate1[2], { type: 'zero', rate: 0 });

        const { rows: aggregate3 } = await tx.query('SELECT * FROM get_vat_rate_v1_aggregate($1) ORDER BY rate DESC NULLS LAST', [changeLog[2].id]);
        eq(aggregate3.length, 2);
        deq(aggregate3[0], { type: 'standard', rate: 0.15 });
        deq(aggregate3[1], { type: 'zero', rate: 0 });
      });
    });

    it('should store csv SET frames as SET', async (t) => {
      const yaml = transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, source: '../dsl/datafiles/vat-rate-v1-2020-set.csv' }]);
      await filby.applyYaml(t.name, ADD_ENTITY, yaml);

      const frames = await getDataFrames('2020 VAT Rates');
      deq(frames.map((frame) => frame.action), ['SET', 'SET', 'SET']);
    });

    it('should store csv POST frames as SET', async (t) => {
      const yaml = transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, source: '../dsl/datafiles/vat-rate-v1-2020.csv' }]);
      await filby.applyYaml(t.name, ADD_ENTITY, yaml);

      const frames = await getDataFrames('2020 VAT Rates');
      deq(frames.map((frame) => frame.action), ['SET', 'SET', 'SET']);
    });

    it('should apply the frame action to every csv row', async (t) => {
      const yaml = transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, action: 'DELETE', source: '../dsl/datafiles/vat-rate-v1-2020-no-action.csv' }]);
      await filby.applyYaml(t.name, ADD_ENTITY, yaml);

      const frames = await getDataFrames('2020 VAT Rates');
      deq(frames.map((frame) => frame.action), ['DELETE', 'DELETE', 'DELETE']);
      deq(frames.map((frame) => frame.type), ['standard', 'reduced', 'zero']);
    });

    it('should load a csv with a single column', async (t) => {
      const yaml = transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, action: 'DELETE', source: '../dsl/datafiles/vat-rate-v1-2020-single-column.csv' }]);
      await filby.applyYaml(t.name, ADD_ENTITY, yaml);

      const frames = await getDataFrames('2020 VAT Rates');
      deq(frames.map((frame) => frame.action), ['DELETE']);
      deq(frames.map((frame) => frame.type), ['standard']);
    });

    it('should accept the frame action for csv rows in any case', async (t) => {
      const yaml = transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, action: 'delete', source: '../dsl/datafiles/vat-rate-v1-2020-no-action.csv' }]);
      await filby.applyYaml(t.name, ADD_ENTITY, yaml);

      const frames = await getDataFrames('2020 VAT Rates');
      deq(frames.map((frame) => frame.action), ['DELETE', 'DELETE', 'DELETE']);
    });

    it('should accept csv frame actions in any case', async (t) => {
      const yaml = transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, source: '../dsl/datafiles/vat-rate-v1-2020-mixed-case.csv' }]);
      await filby.applyYaml(t.name, ADD_ENTITY, yaml);

      const frames = await getDataFrames('2020 VAT Rates');
      deq(frames.map((frame) => frame.action), ['SET', 'DELETE', 'SET']);
    });

    it('should take frame actions from an fby_action column with a title case header', async (t) => {
      const source = await writeCsvText(t.name, 'Fby_Action,type,rate\nSET,standard,0.10\nDELETE,reduced,0.05\n');
      const yaml = transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, source }]);
      await filby.applyYaml(t.name, ADD_ENTITY, yaml);

      const frames = await getDataFrames('2020 VAT Rates');
      deq(frames.map((frame) => frame.action), ['SET', 'DELETE']);
      deq(frames.map((frame) => frame.type), ['standard', 'reduced']);
    });

    it('should take frame actions from an fby_action column with an upper case header', async (t) => {
      const source = await writeCsvText(t.name, 'FBY_ACTION,type,rate\nSET,standard,0.10\nDELETE,reduced,0.05\n');
      const yaml = transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, source }]);
      await filby.applyYaml(t.name, ADD_ENTITY, yaml);

      const frames = await getDataFrames('2020 VAT Rates');
      deq(frames.map((frame) => frame.action), ['SET', 'DELETE']);
      deq(frames.map((frame) => frame.type), ['standard', 'reduced']);
    });

    it('should take frame actions from an fby_action column in any position', async (t) => {
      const source = await writeCsvText(t.name, 'type,fby_action,rate\nstandard,SET,0.10\nreduced,DELETE,0.05\n');
      const yaml = transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, source }]);
      await filby.applyYaml(t.name, ADD_ENTITY, yaml);

      const frames = await getDataFrames('2020 VAT Rates');
      deq(frames.map((frame) => frame.action), ['SET', 'DELETE']);
      deq(frames.map((frame) => frame.type), ['standard', 'reduced']);
      deq(frames.map((frame) => frame.rate), [0.1, 0.05]);
    });

    it('should take frame actions from a first csv column headed action when there is no fby_action column', async (t) => {
      const yaml = transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, source: '../dsl/datafiles/vat-rate-v1-2020.csv' }]);
      await filby.applyYaml(t.name, ADD_ENTITY, yaml);

      const frames = await getDataFrames('2020 VAT Rates');
      deq(frames.map((frame) => frame.action), ['SET', 'SET', 'SET']);
      deq(frames.map((frame) => frame.type), ['standard', 'reduced', 'zero']);
      deq(frames.map((frame) => frame.rate), [0.1, 0.05, 0]);
    });

    it('should take frame actions from a first csv column headed action in title case', async (t) => {
      const yaml = transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, source: '../dsl/datafiles/vat-rate-v1-2020-title-case-action.csv' }]);
      await filby.applyYaml(t.name, ADD_ENTITY, yaml);

      const frames = await getDataFrames('2020 VAT Rates');
      deq(frames.map((frame) => frame.action), ['SET', 'DELETE']);
      deq(frames.map((frame) => frame.type), ['standard', 'reduced']);
    });

    it('should take frame actions from a first csv column headed action in upper case', async (t) => {
      const yaml = transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, source: '../dsl/datafiles/vat-rate-v1-2020-upper-case-action.csv' }]);
      await filby.applyYaml(t.name, ADD_ENTITY, yaml);

      const frames = await getDataFrames('2020 VAT Rates');
      deq(frames.map((frame) => frame.action), ['SET', 'DELETE']);
      deq(frames.map((frame) => frame.type), ['standard', 'reduced']);
    });

    it('should reject a csv with a later column headed action when nothing else gives the action', async (t) => {
      const source = await writeCsvText(t.name, 'type,action\nstandard,SET\n');
      const yaml = transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, source }]);
      await rejects(() => filby.applyYaml(t.name, ADD_ACTION_ENTITY, yaml), (err) => {
        eq(err.message, `Frame for entity 'VAT Rate v1' does not specify an action and ${path.join(import.meta.dirname, 'migrations', source)} has no fby_action column`);
        return true;
      });
    });

    it('should reject a frame action when the csv has an fby_action column in another case', async (t) => {
      const source = await writeCsvText(t.name, 'FBY_ACTION,type,rate\nSET,standard,0.10\n');
      const yaml = transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, action: 'SET', source }]);
      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, yaml), (err) => {
        eq(err.message, `Frame for entity 'VAT Rate v1' specifies action 'SET' but ${path.join(import.meta.dirname, 'migrations', source)} also has an fby_action column`);
        return true;
      });
    });

    it('should reject a frame action when the csv has an fby_action column', async (t) => {
      const yaml = transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, action: 'SET', source: '../dsl/datafiles/vat-rate-v1-2020-set.csv' }]);
      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, yaml), (err) => {
        eq(err.message, `Frame for entity 'VAT Rate v1' specifies action 'SET' but ${path.join(import.meta.dirname, 'dsl', 'datafiles', 'vat-rate-v1-2020-set.csv')} also has an fby_action column`);
        return true;
      });
    });

    it('should require a frame action when the csv has no fby_action column', async (t) => {
      const yaml = transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, source: '../dsl/datafiles/vat-rate-v1-2020-no-action.csv' }]);
      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, yaml), (err) => {
        eq(err.message, `Frame for entity 'VAT Rate v1' does not specify an action and ${path.join(import.meta.dirname, 'dsl', 'datafiles', 'vat-rate-v1-2020-no-action.csv')} has no fby_action column`);
        return true;
      });
    });

    it('should reject empty csv action cells', async (t) => {
      const yaml = transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, source: '../dsl/datafiles/vat-rate-v1-2020-empty-action.csv' }]);
      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, yaml), (err) => {
        eq(err.message, `001.${t.name.replace(/ /g, '-').toLowerCase()}.yaml: ../dsl/datafiles/vat-rate-v1-2020-empty-action.csv:3 (VAT Rate v1) - fby_action is empty. It must be SET or DELETE.`);
        return true;
      });
    });

    it('should load a csv with an fby_action column into an entity that has a field named action', async (t) => {
      const source = await writeCsvText(t.name, 'action,type,fby_action\nreview,standard,SET\n,reduced,DELETE\n');
      const yaml = transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, source }]);
      await filby.applyYaml(t.name, ADD_ACTION_ENTITY, yaml);

      deq(await getActionFrames(), [{ fby_action: 'DELETE', type: 'reduced', action: null }, { fby_action: 'SET', type: 'standard', action: 'review' }]);
    });

    it('should load a csv column headed action as a field when the frame gives the action', async (t) => {
      const source = await writeCsvText(t.name, 'action,type\nreview,standard\nSET,reduced\n');
      const yaml = transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, action: 'SET', source }]);
      await filby.applyYaml(t.name, ADD_ACTION_ENTITY, yaml);

      deq(await getActionFrames(), [{ fby_action: 'SET', type: 'reduced', action: 'SET' }, { fby_action: 'SET', type: 'standard', action: 'review' }]);
    });

    it('should escape data frames in csv files', async (t) => {

      const transforms = [
        (yaml) => transform(yaml).set('2.frames.0.source', '../dsl/datafiles/injection.csv'),
        (yaml) => transform(yaml).del('2.frames.0.action'),
        (yaml) => transform(yaml).del('2.frames.0.data'),
        (yaml) => transform(yaml).del('2.frames.1'),
        (yaml) => transform(yaml).del('2.frames.1'),
      ];

      const yaml = transforms.reduce((document, tx) => {
        return tx(document);
      }, [ADD_ENTITY, ADD_PROJECTION, ADD_CHANGE_SET_1].join('\n'));

      await filby.applyYaml(t.name, yaml);

      const projection = await filby.getProjection('VAT Rates', 1);
      const changeLog = await filby.getChangeLog(projection);

      await filby.withTransaction(async (tx) => {
        const { rows: aggregate1 } = await tx.query('SELECT * FROM get_vat_rate_v1_aggregate($1) ORDER BY rate DESC', [changeLog[0].id]);
        eq(aggregate1.length, 3);
        deq(aggregate1[0], { type: 'standard', rate: 0.10 });
        deq(aggregate1[1], { type: "pwned', 1);RAISE EXCEPTION $💀$You have been pwned!$💀$;", rate: 0.05 });
        deq(aggregate1[2], { type: 'zero', rate: 0 });
      });
    });

    it('should report bad csv files', async (t) => {

      const transforms = [
        (yaml) => transform(yaml).set('2.frames.0.source', '../dsl/datafiles/bad.csv'),
        (yaml) => transform(yaml).del('2.frames.0.action'),
        (yaml) => transform(yaml).del('2.frames.0.data'),
        (yaml) => transform(yaml).del('2.frames.1'),
        (yaml) => transform(yaml).del('2.frames.1'),
      ];

      const yaml = transforms.reduce((document, tx) => {
        return tx(document);
      }, [ADD_ENTITY, ADD_PROJECTION, ADD_CHANGE_SET_1].join('\n'));

      await rejects(() => filby.applyYaml(t.name, yaml), (err) => {
        eq(err.message, `001.${t.name.replace(/ /g, '-').toLowerCase()}.yaml: ../dsl/datafiles/bad.csv:3 (VAT Rate v1) - This row has 2 values, but the header has 3 columns.`);
        return true;
      });
    });

    it('should report missing csv files by their resolved path', async (t) => {

      const transforms = [
        (yaml) => transform(yaml).set('2.frames.0.source', '../dsl/datafiles/missing.csv'),
        (yaml) => transform(yaml).del('2.frames.0.action'),
        (yaml) => transform(yaml).del('2.frames.0.data'),
        (yaml) => transform(yaml).del('2.frames.1'),
        (yaml) => transform(yaml).del('2.frames.1'),
      ];

      const yaml = transforms.reduce((document, tx) => {
        return tx(document);
      }, [ADD_ENTITY, ADD_PROJECTION, ADD_CHANGE_SET_1].join('\n'));

      await rejects(() => filby.applyYaml(t.name, yaml), (err) => {
        eq(err.code, 'ENOENT');
        ok(err.message.includes(path.join(import.meta.dirname, 'dsl', 'datafiles', 'missing.csv')), err.message);
        return true;
      });
    });

    it('should store csv values in text columns as the original strings', async (t) => {
      const entity = transform(ADD_ENTITY).set('0.fields', [
        { name: 'type', type: 'TEXT' },
        { name: 'padded', type: 'TEXT' },
        { name: 'exponent', type: 'TEXT' },
        { name: 'decimal', type: 'TEXT' },
        { name: 'flag', type: 'TEXT' },
      ]);
      const changeSet = transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, source: '../dsl/datafiles/typed-values.csv' }]);
      await filby.applyYaml(t.name, entity, changeSet);

      const frames = await getDataFrames('2020 VAT Rates');
      eq(frames.length, 1);
      eq(frames[0].padded, '007');
      eq(frames[0].exponent, '1e3');
      eq(frames[0].decimal, '1.50');
      eq(frames[0].flag, 'TRUE');
    });

    it('should cast csv values to the column type', async (t) => {
      const entity = transform(ADD_ENTITY).set('0.fields', [
        { name: 'type', type: 'TEXT' },
        { name: 'padded', type: 'INTEGER' },
        { name: 'exponent', type: 'NUMERIC', json: 'string' },
        { name: 'decimal', type: 'NUMERIC', json: 'string' },
        { name: 'flag', type: 'BOOLEAN' },
      ]);
      const changeSet = transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, source: '../dsl/datafiles/typed-values.csv' }]);
      await filby.applyYaml(t.name, entity, changeSet);

      const frames = await getDataFrames('2020 VAT Rates');
      eq(frames.length, 1);
      eq(frames[0].padded, 7);
      eq(frames[0].exponent, '1000');
      eq(frames[0].decimal, '1.50');
      eq(frames[0].flag, true);
    });

    it('should store empty csv cells as NULL', async (t) => {
      const entity = transform(ADD_ENTITY).set('0.fields', [
        { name: 'type', type: 'TEXT' },
        { name: 'label', type: 'TEXT' },
        { name: 'quantity', type: 'INTEGER' },
        { name: 'expires', type: 'TIMESTAMPTZ' },
      ]);
      const changeSet = transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, source: '../dsl/datafiles/empty-cells.csv' }]);
      await filby.applyYaml(t.name, entity, changeSet);

      const frames = await getDataFrames('2020 VAT Rates');
      eq(frames.length, 1);
      eq(frames[0].label, null);
      eq(frames[0].quantity, null);
      eq(frames[0].expires, null);
    });

    it('should report csv values that cannot be cast to the column type', async (t) => {
      const entity = transform(ADD_ENTITY).set('0.fields', [
        { name: 'type', type: 'TEXT' },
        { name: 'quantity', type: 'INTEGER' },
      ]);
      const changeSet = transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, source: '../dsl/datafiles/invalid-cast.csv' }]);

      await rejects(() => filby.applyYaml(t.name, entity, changeSet), (err) => {
        eq(err.code, INVALID_TEXT_REPRESENTATION);
        eq(err.message, "001.should-report-csv-values-that-cannot-be-cast-to-the-column-type.yaml: ../dsl/datafiles/invalid-cast.csv:4 (VAT Rate v1) - quantity 'abc' is not a valid whole number.");
        return true;
      });
    });
    it('should reject a csv value with more decimal places than its field allows', async (t) => {
      const entity = transform(ADD_ENTITY).set('0.fields.1.type', 'NUMERIC(7,2)');
      const changeSet = transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, source: '../dsl/datafiles/altered-value.csv' }]);

      await rejects(() => filby.applyYaml(t.name, entity, changeSet), (err) => {
        eq(err.code, DATA_EXCEPTION);
        eq(err.message, "001.should-reject-a-csv-value-with-more-decimal-places-than-its-field-allows.yaml: ../dsl/datafiles/altered-value.csv:4 (VAT Rate v1) - rate '1.505' has more than 2 decimal places.");
        return true;
      });
    });
    it('should reject a csv value that is not finite', async (t) => {
      const entity = transform(ADD_ENTITY).set('0.fields.1', { name: 'level', type: 'DOUBLE PRECISION' });
      const changeSet = transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, source: '../dsl/datafiles/value-that-is-not-finite.csv' }]);

      await rejects(() => filby.applyYaml(t.name, entity, changeSet), (err) => {
        eq(err.code, DATA_EXCEPTION);
        eq(err.message, "001.should-reject-a-csv-value-that-is-not-finite.yaml: ../dsl/datafiles/value-that-is-not-finite.csv:3 (VAT Rate v1) - level '-Infinity' is not a valid number.");
        return true;
      });
    });
    it('should reject a csv value that is not finite in a list', async (t) => {
      const entity = transform(ADD_ENTITY).set('0.fields.1', { name: 'levels', type: 'TIMESTAMPTZ[]' });
      const changeSet = transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, source: '../dsl/datafiles/list-that-is-not-finite.csv' }]);

      await rejects(() => filby.applyYaml(t.name, entity, changeSet), (err) => {
        eq(err.message, "001.should-reject-a-csv-value-that-is-not-finite-in-a-list.yaml: ../dsl/datafiles/list-that-is-not-finite.csv:4 (VAT Rate v1) - levels '{2027-07-01T13:30:00Z,infinity}' has a value that is not a valid date and time.");
        return true;
      });
    });
    it('should reject a csv value with no time zone for a field with a time zone', async (t) => {
      const entity = transform(ADD_ENTITY).set('0.fields.1', { name: 'expires', type: 'TIMESTAMPTZ' });
      const changeSet = transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, source: '../dsl/datafiles/value-without-a-zone.csv' }]);

      await rejects(() => filby.applyYaml(t.name, entity, changeSet), (err) => {
        eq(err.code, DATA_EXCEPTION);
        eq(err.message, "001.should-reject-a-csv-value-with-no-time-zone-for-a-field-with-a-time-zone.yaml: ../dsl/datafiles/value-without-a-zone.csv:4 (VAT Rate v1) - expires '2027-07-01 13:30:00' has no time zone. Add one, such as Z or +01:00.");
        return true;
      });
    });



    it('should report the csv line of a row beyond the first batch', async (t) => {
      const source = await writeCsv(t.name, 1500);
      await fs.promises.appendFile(path.join(import.meta.dirname, 'migrations', source), '\nSET,type-01501,abc');
      const changeSet = transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, source }]);

      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, changeSet), (err) => {
        eq(err.message, `001.should-report-the-csv-line-of-a-row-beyond-the-first-batch.yaml: ${source}:1502 (VAT Rate v1) - rate 'abc' is not a valid number.`);
        return true;
      });
    });

    it('should report the csv row after a blank line', async (t) => {
      const source = await writeCsvText(t.name, 'fby_action,type,rate\nSET,standard,0.2\n\nSET,reduced,five\n');
      const changeSet = transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, source }]);

      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, changeSet), (err) => {
        eq(err.message, `001.should-report-the-csv-row-after-a-blank-line.yaml: ${source}:4 (VAT Rate v1) - rate 'five' is not a valid number.`);
        return true;
      });
    });

    it('should report a csv row with a multi-line cell as one row', async (t) => {
      const source = await writeCsvText(t.name, 'fby_action,type,rate\nSET,"stan\ndard",0.2\nSET,reduced,five\n');
      const changeSet = transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, source }]);

      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, changeSet), (err) => {
        eq(err.message, `001.should-report-a-csv-row-with-a-multi-line-cell-as-one-row.yaml: ${source}:3 (VAT Rate v1) - rate 'five' is not a valid number.`);
        return true;
      });
    });

    it('should count blank lines before the csv header as rows', async (t) => {
      const source = await writeCsvText(t.name, '\n\nfby_action,type,rate\nSET,reduced,five\n');
      const changeSet = transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, source }]);

      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, changeSet), (err) => {
        eq(err.message, `001.should-count-blank-lines-before-the-csv-header-as-rows.yaml: ${source}:4 (VAT Rate v1) - rate 'five' is not a valid number.`);
        return true;
      });
    });

    it('should count a csv record holding only an empty quoted cell as a blank row', async (t) => {
      const source = await writeCsvText(t.name, 'fby_action,type,rate\n""\nSET,standard,0.2\n\n""\n\nSET,reduced,five\n');
      const changeSet = transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, source }]);

      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, changeSet), (err) => {
        eq(err.message, `001.should-count-a-csv-record-holding-only-an-empty-quoted-cell-as-a-blank-row.yaml: ${source}:7 (VAT Rate v1) - rate 'five' is not a valid number.`);
        return true;
      });
    });

    it('should report the csv row of a final row with no trailing newline', async (t) => {
      const source = await writeCsvText(t.name, 'fby_action,type,rate\n\nSET,standard,0.2\n\nSET,reduced,five');
      const changeSet = transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, source }]);

      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, changeSet), (err) => {
        eq(err.message, `001.should-report-the-csv-row-of-a-final-row-with-no-trailing-newline.yaml: ${source}:5 (VAT Rate v1) - rate 'five' is not a valid number.`);
        return true;
      });
    });

    it('should report the csv row in a file with crlf line endings', async (t) => {
      const source = await writeCsvText(t.name, 'fby_action,type,rate\r\nSET,"stan\r\ndard",0.2\r\n\r\nSET,reduced,five\r\n');
      const changeSet = transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, source }]);

      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, changeSet), (err) => {
        eq(err.message, `001.should-report-the-csv-row-in-a-file-with-crlf-line-endings.yaml: ${source}:4 (VAT Rate v1) - rate 'five' is not a valid number.`);
        return true;
      });
    });

    it('should report the csv row beyond the first batch after a blank line', async (t) => {
      const source = await writeCsv(t.name, 1500);
      await fs.promises.appendFile(path.join(import.meta.dirname, 'migrations', source), '\n\nSET,type-01501,abc');
      const changeSet = transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, source }]);

      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, changeSet), (err) => {
        eq(err.message, `001.should-report-the-csv-row-beyond-the-first-batch-after-a-blank-line.yaml: ${source}:1503 (VAT Rate v1) - rate 'abc' is not a valid number.`);
        return true;
      });
    });

    it('should report the csv row of a missing action after a blank line', async (t) => {
      const source = await writeCsvText(t.name, 'fby_action,type,rate\nSET,standard,0.2\n\n,reduced,0.05\n');
      const changeSet = transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, source }]);

      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, changeSet), (err) => {
        eq(err.message, `001.${t.name.replace(/ /g, '-').toLowerCase()}.yaml: ${source}:4 (VAT Rate v1) - fby_action is empty. It must be SET or DELETE.`);
        return true;
      });
    });

    it('should report the csv row of a parse error after a blank line', async (t) => {
      const source = await writeCsvText(t.name, 'fby_action,type,rate\nSET,standard,0.2\n\nSET,reduced\n');
      const changeSet = transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, source }]);

      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, changeSet), (err) => {
        eq(err.message, `001.${t.name.replace(/ /g, '-').toLowerCase()}.yaml: ${source}:4 (VAT Rate v1) - This row has 2 values, but the header has 3 columns.`);
        return true;
      });
    });

    it('should report the csv row of a parse error after a multi-line cell', async (t) => {
      const source = await writeCsvText(t.name, 'fby_action,type,rate\nSET,"stan\ndard",0.2\nSET,reduced\n');
      const changeSet = transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, source }]);

      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, changeSet), (err) => {
        eq(err.message, `001.${t.name.replace(/ /g, '-').toLowerCase()}.yaml: ${source}:3 (VAT Rate v1) - This row has 2 values, but the header has 3 columns.`);
        return true;
      });
    });

    it('should report the csv row of too many fields', async (t) => {
      const source = await writeCsvText(t.name, 'fby_action,type,rate\nSET,standard,0.2,1\n');
      const changeSet = transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, source }]);

      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, changeSet), (err) => {
        eq(err.message, `001.${t.name.replace(/ /g, '-').toLowerCase()}.yaml: ${source}:2 (VAT Rate v1) - This row has 4 values, but the header has 3 columns.`);
        return true;
      });
    });

    it('should report the csv row of an unterminated quote after a blank line and a multi-line cell', async (t) => {
      const source = await writeCsvText(t.name, 'fby_action,type,rate\nSET,"stan\ndard",0.2\n\nSET,"reduced,0.05\n');
      const changeSet = transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, source }]);

      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, changeSet), (err) => {
        eq(err.message, `001.${t.name.replace(/ /g, '-').toLowerCase()}.yaml: ${source}:4 (VAT Rate v1) - A quoted value is never closed.`);
        return true;
      });
    });

    it('should reject a csv header that repeats a column', async (t) => {
      const source = await writeCsvText(t.name, '\nfby_action,type,type\nSET,standard,0.2\n');
      const changeSet = transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, source }]);

      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, changeSet), (err) => {
        eq(err.message, `001.${t.name.replace(/ /g, '-').toLowerCase()}.yaml: ${source}:2 (VAT Rate v1) - The column 'type' appears more than once.`);
        return true;
      });
    });

    for (const { title, text, frame = {}, row, fault } of [
      { title: 'an action that is not SET or DELETE', text: 'fby_action,type,rate\nSET,standard,0.2\nPUT,reduced,0.1\n', row: 3, fault: "fby_action 'PUT' is not SET or DELETE." },
      { title: 'an action that is not SET or DELETE under the header as it is written', text: 'Action,type,rate\nset,standard,0.2\nPUT,reduced,0.1\n', row: 3, fault: "Action 'PUT' is not SET or DELETE." },
      { title: 'an empty action under the header as it is written', text: 'Action,type,rate\nSET,standard,0.2\n,reduced,0.1\n', row: 3, fault: 'Action is empty. It must be SET or DELETE.' },
      { title: 'a row of one value', text: 'type,rate\nstandard,0.2\nreduced\n', frame: { action: 'SET' }, row: 3, fault: 'This row has 1 value, but the header has 2 columns.' },
      { title: 'a quoted value with text after its closing quote', text: 'fby_action,type,rate\nSET,"standard"x,0.2\n', row: 2, fault: 'A quoted value has text after its closing quote.' },
    ]) {
      it(`should reject a csv file with ${title}`, async (t) => {
        const source = await writeCsvText(t.name, text);
        const changeSet = transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, ...frame, source }]);

        await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, changeSet), (err) => {
          eq(err.message, `001.${t.name.replace(/ /g, '-').toLowerCase()}.yaml: ${source}:${row} (VAT Rate v1) - ${fault}`);
          return true;
        });
      });
    }

    it('should report csv columns that do not exist', async (t) => {
      const changeSet = transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, source: '../dsl/datafiles/unknown-column.csv' }]);

      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, changeSet), (err) => {
        eq(err.message, "Change set '2020 VAT Rates' references a non existent field 'wombat' of entity 'VAT Rate v1'");
        return true;
      });
    });

    it('should quote a csv column that does not exist as written in the header', async (t) => {
      const changeSet = transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, source: '../dsl/datafiles/title-case-unknown-column.csv' }]);

      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, changeSet), (err) => {
        eq(err.message, "Change set '2020 VAT Rates' references a non existent field 'Wombat Field' of entity 'VAT Rate v1'");
        return true;
      });
    });

    it('should load large csv files in a few seconds', async (t) => {
      const source = await writeCsv(t.name, 20000);
      const changeSet = transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, source }]);

      const started = Date.now();
      await filby.applyYaml(t.name, ADD_ENTITY, changeSet);
      const elapsed = Date.now() - started;
      ok(elapsed < 60000, `Loading 20000 rows took ${elapsed}ms`);

      const { rows } = await filby.withTransaction((tx) => tx.query('SELECT type FROM vat_rate_v1 ORDER BY fby_frame_id'));
      eq(rows.length, 20000);
      eq(rows[0].type, 'type-00001');
      eq(rows[19999].type, 'type-20000');
    });

    it('should reject csv rows that repeat a key from an earlier batch', async (t) => {
      const source = await writeCsv(t.name, 1000, 'type-00001');
      const changeSet = transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, source }]);

      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, changeSet), (err) => {
        eq(err.message, "001.should-reject-csv-rows-that-repeat-a-key-from-an-earlier-batch.yaml: ./001.should-reject-csv-rows-that-repeat-a-key-from-an-earlier-batch.csv:1002 (VAT Rate v1) - type 'type-00001' is in more than one row of this change set.");
        return true;
      });
    });

    it('should load tsv values that contain commas', async (t) => {
      const entity = transform(ADD_ENTITY).set('0.fields', [
        { name: 'type', type: 'TEXT' },
        { name: 'description', type: 'TEXT' },
      ]);
      const changeSet = transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, source: '../dsl/datafiles/vat-rate-v1-2020-commas.tsv' }]);
      await filby.applyYaml(t.name, entity, changeSet);

      const frames = await getDataFrames('2020 VAT Rates');
      deq(frames.map((frame) => frame.type), ['standard', 'reduced']);
      deq(frames.map((frame) => frame.description), ['Most goods, services and imports', 'Fuel, power and 1,200 other items']);
    });

    it('should load postgres array literals from tsv files', async (t) => {
      const entity = transform(ADD_ENTITY).set('0.fields', [
        { name: 'type', type: 'TEXT' },
        { name: 'surfaces', type: 'TEXT[]' },
      ]);
      const changeSet = transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, action: 'SET', source: '../dsl/datafiles/vat-rate-v1-2020-array.tsv' }]);
      await filby.applyYaml(t.name, entity, changeSet);

      const frames = await getDataFrames('2020 VAT Rates');
      eq(frames.length, 1);
      eq(frames[0].type, 'standard');
      deq(frames[0].surfaces, ['Sandy', 'Rocky']);
    });

    it('should take frame actions from a tsv fby_action column', async (t) => {
      const yaml = transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, source: '../dsl/datafiles/vat-rate-v1-2020-action.tsv' }]);
      await filby.applyYaml(t.name, ADD_ENTITY, yaml);

      const frames = await getDataFrames('2020 VAT Rates');
      deq(frames.map((frame) => frame.action), ['SET', 'DELETE', 'SET']);
      deq(frames.map((frame) => frame.type), ['standard', 'reduced', 'zero']);
    });

    it('should read the tsv extension in any case', async (t) => {
      const yaml = transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, source: '../dsl/datafiles/vat-rate-v1-2020-upper.TSV' }]);
      await filby.applyYaml(t.name, ADD_ENTITY, yaml);

      const frames = await getDataFrames('2020 VAT Rates');
      deq(frames.map((frame) => frame.type), ['standard', 'reduced']);
      deq(frames.map((frame) => frame.rate), [0.1, 0.05]);
    });

    it('should report bad tsv files', async (t) => {
      const yaml = transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, action: 'SET', source: '../dsl/datafiles/bad.tsv' }]);
      await rejects(() => filby.applyYaml(t.name, ADD_ENTITY, yaml), (err) => {
        eq(err.message, `001.${t.name.replace(/ /g, '-').toLowerCase()}.yaml: ../dsl/datafiles/bad.tsv:3 (VAT Rate v1) - This row has 2 values, but the header has 3 columns.`);
        return true;
      });
    });

    it('should make aggregates available from the API', async (t) => {
      await filby.applyYaml(
        t.name,
        ADD_ENTITY,
        ADD_PROJECTION,
        ADD_CHANGE_SET_1,
        ADD_CHANGE_SET_2,
        transform(ADD_CHANGE_SET_3).set('0.frames.1.action', 'DELETE'),
      );

      const projection = await filby.getProjection('VAT Rates', 1);
      const changeLog = await filby.getChangeLog(projection);

      const aggregate1 = await filby.getAggregates(changeLog[0].id, 'VAT Rate', 1);
      eq(aggregate1.length, 3);
      deq(aggregate1[0], { type: 'reduced', rate: 0.05 });
      deq(aggregate1[1], { type: 'standard', rate: 0.10 });
      deq(aggregate1[2], { type: 'zero', rate: 0 });

      const aggregate3 = await filby.getAggregates(changeLog[2].id, 'VAT Rate', 1);
      eq(aggregate3.length, 2);
      deq(aggregate3[0], { type: 'standard', rate: 0.15 });
      deq(aggregate3[1], { type: 'zero', rate: 0 });
    });

    it('should report aggregates that dont exist', async () => {
      await rejects(filby.getAggregates(99, 'VAT Rate', 2), (err) => {
        eq(err.message, "Function 'get_vat_rate_v2_aggregate' does not exist");
        return true;
      });

      await rejects(filby.getAggregates(99, 'Dummy', 1), (err) => {
        eq(err.message, "Function 'get_dummy_v1_aggregate' does not exist");
        return true;
      });
    });

    it('should report sql injection attempts', async () => {
      await rejects(filby.getAggregates(99, 'VAT Rate;DROP DATABASE fby_test;', 2), (err) => {
        eq(err.message, "Function 'get_vat_rate;drop_database_fby_test;_v2_aggregate' does not exist");
        return true;
      });
    });

    it('should resolve aggregates by entity name regardless of case', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION, ADD_CHANGE_SET_1);
      const changeSetId = await getChangeSetId('2020 VAT Rates');

      deq(await filby.getAggregates(changeSetId, 'vat RATE', 1), await filby.getAggregates(changeSetId, 'VAT Rate', 1));
    });

    it('should resolve aggregates for entity names that need quoting', async (t) => {
      const injection = "pwned', 1);RAISE EXCEPTION $💀$You have been pwned!$💀$;";

      await filby.applyYaml(
        t.name,
        transform(ADD_ENTITY).set('0.name', injection),
        transform(transform(ADD_PROJECTION).set('0.dependencies.0.entity', injection)).set('0.query', 'SELECT 1 AS one'),
        transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: injection, version: 1, action: 'SET', data: [{ type: 'standard', rate: 0.10 }] }]),
      );
      const changeSetId = await getChangeSetId('2020 VAT Rates');

      deq(await filby.getAggregates(changeSetId, injection, 1), [{ type: 'standard', rate: 0.10 }]);
    });
  });

  describe('Migrations', () => {
    it('supports YAML', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY);

      const { rows: entities } = await filby.withTransaction((tx) => tx.query('SELECT name, version FROM fby_entity'));
      eq(entities.length, 1);
      deq(entities[0], { name: 'VAT Rate', version: 1 });
    });

    it('support JSON', async (t) => {
      await filby.applyJson(t.name, `
          [
            {
              "operation": "ADD_ENTITY",
              "name": "VAT Rate",
              "version": 1,
              "fields": [
                {
                  "name": "type",
                  "type": "TEXT"
                },
                {
                  "name": "rate",
                  "type": "NUMERIC",
                  "json": "string"
                }
              ],
              "identified_by": [
                "type"
              ]
            }
          ]`);

      const { rows: entities } = await filby.withTransaction((tx) => tx.query('SELECT name, version FROM fby_entity'));
      eq(entities.length, 1);
      deq(entities[0], { name: 'VAT Rate', version: 1 });
    });

    it('should refuse a SQL migration', async (t) => {
      await rejects(() => filby.apply(t.name, "INSERT INTO fby_entity (name, version, table_name, aggregate_function) VALUES ('VAT Rate', 1, 'vat_rate_v1', 'get_vat_rate_v1_aggregate');", 'sql'), (err) => {
        eq(err.message, '001.should-refuse-a-sql-migration.sql: Filby does not apply SQL migrations from your migrations directories. Rewrite it as a YAML or JSON migration, or run it with another tool');
        return true;
      });

      const { rows: entities } = await filby.withTransaction((tx) => tx.query('SELECT name, version FROM fby_entity'));
      eq(entities.length, 0);
    });

    it('should report unsupported file types', async () => {
      const { runMigration } = driver({ database: {} });
      await rejects(() => promisify(runMigration)({ filename: '001.unsupported.avro' }), (err) => {
        eq(err.message, 'Unsupported file type: avro');
        return true;
      });
    });
  });

  async function hasTable(name) {
    const { rows: tables } = await filby.withTransaction((tx) => tx.query('SELECT * FROM information_schema.tables WHERE table_name = $1', [name]));
    return tables.length === 1;
  }

  function vatRate(year, type, rate) {
    return `
- operation: ADD_CHANGE_SET
  description: ${year} VAT Rates
  effective: ${year}-04-05T00:00:00.000Z
  frames:
    - entity: VAT Rate
      version: 1
      action: POST
      data:
        - type: ${type}
          rate: ${rate}`;
  }

  function vatRateWith(field) {
    return `
- operation: ADD_CHANGE_SET
  description: 2020 VAT Rates
  effective: 2020-04-05T00:00:00.000Z
  frames:
    - entity: VAT Rate
      version: 1
      action: SET
      data:
        - type: standard
          rate: 0.2
          ${field}`;
  }

  async function getChangeSets(description) {
    const { rows } = await filby.withTransaction((tx) => tx.query('SELECT id, superseded_by, reissued_from FROM fby_change_set WHERE description = $1 ORDER BY id', [description]));
    return rows;
  }

  async function getChangeSetHistory() {
    const { rows } = await filby.withTransaction((tx) => tx.query('SELECT id, description, superseded_by, reissued_from FROM fby_change_set ORDER BY id'));
    const offset = rows[0].id - 1;
    const relative = (id) => (id === null ? null : id - offset);
    return rows.map(({ id, description, superseded_by, reissued_from }) => ({ id: relative(id), description, superseded_by: relative(superseded_by), reissued_from: relative(reissued_from) }));
  }

  async function getChangeSetEntities() {
    const { rows } = await filby.withTransaction((tx) => tx.query(`
      SELECT c.description, e.name, e.version
      FROM fby_change_set_entity ce
      INNER JOIN fby_change_set c ON c.id = ce.change_set_id
      INNER JOIN fby_entity e ON e.id = ce.entity_id
      ORDER BY c.id, e.version`));
    return rows;
  }

  async function getChangeSetId(description) {
    const { rows } = await filby.withTransaction((tx) => tx.query('SELECT id FROM fby_change_set WHERE description = $1', [description]));
    return rows[0].id;
  }

  function setRate(rate) {
    return transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, action: 'SET', data: [{ type: 'standard', rate }] }]);
  }

  async function getRate() {
    const { rows: [row] } = await filby.withTransaction((tx) => tx.query('SELECT rate FROM vat_rate_v1'));
    return row.rate;
  }

  async function getEntityFields() {
    const { rows } = await filby.withTransaction((tx) => tx.query('SELECT position, name, type, identity FROM fby_entity_field ORDER BY position'));
    return rows;
  }

  async function getEntityNullability() {
    const { rows } = await filby.withTransaction((tx) => tx.query('SELECT name, nullable FROM fby_entity_field ORDER BY position'));
    return rows;
  }

  async function hasFunction(name) {
    const { rows: functions } = await filby.withTransaction((tx) => tx.query('SELECT * FROM pg_proc WHERE proname = $1', [name]));
    return functions.length === 1;
  }

  async function getDataFrames(description, tableName = 'vat_rate_v1') {
    const { rows: changeSets } = await filby.withTransaction((tx) => tx.query(`
      SELECT c.description, c.effective, e.name AS entity, e.version, f.action, x.*
      FROM fby_change_set c
      INNER JOIN fby_data_frame f ON f.change_set_id = c.id
      INNER JOIN fby_entity e ON f.entity_id = e.id
      INNER JOIN "${tableName}" x ON x.fby_frame_id = f.id
      WHERE c.description = $1
      ORDER BY x.fby_frame_id ASC`, [description]));
    return changeSets.map((changeSet) => {
      const { fby_frame_id: _frameId, fby_change_set_id: _changeSetId, fby_action: _action, ...cs } = changeSet;
      return cs;
    });
  }

  async function getActionFrames() {
    const { rows } = await filby.withTransaction((tx) => tx.query('SELECT fby_action, type, action FROM vat_rate_v1 ORDER BY type'));
    return rows;
  }

  async function writeCsv(name, size, ...extraTypes) {
    const filename = `001.${name.replace(/ /g, '-')}.csv`.toLowerCase();
    const types = Array.from({ length: size }, (_, i) => `type-${String(i + 1).padStart(5, '0')}`).concat(extraTypes);
    const lines = ['fby_action,type,rate'].concat(types.map((type, i) => `SET,${type},${(i % 100) / 100}`));
    await fs.promises.writeFile(path.join(import.meta.dirname, 'migrations', filename), lines.join('\n'), { encoding: 'utf-8' });
    return `./${filename}`;
  }

  async function writeCsvText(name, text) {
    const filename = `001.${name.replace(/ /g, '-')}.csv`.toLowerCase();
    await fs.promises.writeFile(path.join(import.meta.dirname, 'migrations', filename), text, { encoding: 'utf-8' });
    return `./${filename}`;
  }

  async function getDatabaseTime() {
    const { rows } = await filby.withTransaction((tx) => tx.query('SELECT now()'));
    return rows[0].now;
  }

  async function getNotifications() {
    const { rows } = await filby.withTransaction((tx) => tx.query(`
      SELECT n.*, h.name AS hook_name
      FROM fby_notification n
      INNER JOIN fby_hook h ON h.id = n.hook_id
      ORDER BY n.id`));
    return rows;
  }

  async function countNotifications() {
    const { rows } = await filby.withTransaction((tx) => {
      return tx.query('SELECT count(*) AS count FROM fby_notification');
    });
    return Number(rows[0].count);
  }

  function transform(source) {
    const json = YAML.parse(source);
    return Object.keys(op).reduce((api, key) => ({
      ...api,
      [key]: (...args) => {
        const output = YAML.stringify(op[key](json, ...args));
        return output;
      },
    }), {});
  }
});

function loadYaml(filename) {
  return fs.readFileSync(path.join(import.meta.dirname, 'dsl', 'snippets', `${filename}.yaml`), { encoding: 'utf-8' });
}

function assertNotification(actual, expected) {
  eq(actual.hook_name, expected.hook_name);
  eq(actual.event, expected.event);
  eq(actual.projection_name, expected.projection_name);
  eq(actual.projection_version, expected.projection_version);
  ok(actual.scheduled_for >= expected.scheduled_for);
  eq(actual.attempts, expected.attempts);
  eq(actual.status, expected.status);
  eq(actual.last_attempted, expected.last_attempted);
  eq(actual.last_error, expected.last_error);
}
