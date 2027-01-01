import fs from 'node:fs';
import path from 'node:path';
import { strictEqual as eq, deepStrictEqual as deq, rejects } from 'node:assert';
import { describe, it, before, beforeEach, after } from 'node:test';
import YAML from 'yaml';
import { PostgresError } from 'pg-error-enum';

import TestFilby from './TestFilby.js';
import { dollarQuote } from '../lib/migrations/dollar-quote.js';
import { renderMigration } from '../lib/migrations/render-migration.js';

const { CHECK_VIOLATION } = PostgresError;

const DOLLARS = '$$ $table$ $fby$';
const DOLLAR_ENUM = `dq enum ${DOLLARS}`;
const DOLLAR_ENUM_TYPE = `dq_enum_${DOLLARS.replaceAll(' ', '_')}`;
const ENTITY = 'dq rate';
const DOLLAR_ENTITY = `dq ${DOLLARS}`;
const DOLLAR_TABLE = `dq_${DOLLARS.replaceAll(' ', '_')}_v1`;
const FIELD = `f ${DOLLARS}`;
const COLUMN = `f_${DOLLARS.replaceAll(' ', '_')}`;
const PROJECTION = 'dq list';
const DOLLAR_PROJECTION = `dq list ${DOLLARS}`;
const PROPERTY = `p ${DOLLARS}`;
const PROPERTY_KEY = `p_${DOLLARS.replaceAll(' ', '_')}`;
const EFFECTIVE = '2020-04-05T00:00:00.000Z';

const config = {
  nukeCustomObjects: async (tx) => {
    const { rows } = await tx.query(`
      SELECT format('DROP FUNCTION %I', proname) AS statement, 1 AS position FROM pg_proc WHERE proname LIKE 'get\\_dq\\_%' AND pronamespace = current_schema()::regnamespace
      UNION ALL
      SELECT format('DROP TABLE %I', tablename), 2 FROM pg_tables WHERE tablename LIKE 'dq\\_%' AND schemaname = current_schema()
      UNION ALL
      SELECT format('DROP TYPE %I', typname), 3 FROM pg_type WHERE typname LIKE 'dq\\_%' AND typtype = 'e' AND typnamespace = current_schema()::regnamespace
      ORDER BY position`);
    for (const { statement } of rows) await tx.query(statement);
  },
};

describe('Dollar quoting', () => {

  let filby;

  before(async () => {
    filby = new TestFilby(config);
    await filby.reset();
  });

  beforeEach(async () => {
    await filby.wipe();
  });

  after(async () => {
    await filby.wipe();
    await filby.stop();
  });

  describe('Tag', () => {
    it('should quote a body that holds no delimiter with the preferred tag', () => {
      eq(dollarQuote('BEGIN END;'), '$$BEGIN END;$$');
      eq(dollarQuote('CREATE TABLE a ()', 'table'), '$table$CREATE TABLE a ()$table$');
    });

    it('should choose a tag the body does not hold', () => {
      eq(dollarQuote("PERFORM 'a$$b';"), "$fby$PERFORM 'a$$b';$fby$");
      eq(dollarQuote("PERFORM 'a$$b$fby$c';"), "$fby1$PERFORM 'a$$b$fby$c';$fby1$");
      eq(dollarQuote("PERFORM 'a$$b$fby$c$fby1$d';"), "$fby2$PERFORM 'a$$b$fby$c$fby1$d';$fby2$");
      eq(dollarQuote('CHECK (a <> $table$b$table$)', 'table'), '$table1$CHECK (a <> $table$b$table$)$table1$');
    });

    it('should choose a tag that the end of the body cannot complete early', () => {
      eq(dollarQuote('PERFORM 1 -- $'), '$fby$PERFORM 1 -- $$fby$');
      eq(dollarQuote('PERFORM 1 -- $table', 'table'), '$table1$PERFORM 1 -- $table$table1$');
    });
  });

  describe('Rendering', () => {
    it('should keep the usual tags for a migration that holds no dollar sign', () => {
      const sql = render({ operation: 'ADD_ENTITY', name: ENTITY, description: 'Rates', fields: [{ name: 'type', type: 'TEXT' }], key: ['type'] });
      deq(sql.match(/\$\w*\$/g), ['$$', '$$', '$$', '$table$', '$table$', '$table$', '$table$', '$$']);
    });

    it('should change only the tag of a block that holds its delimiter', () => {
      const sql = render({ operation: 'ADD_ENTITY', name: ENTITY, description: 'Rates $$', fields: [{ name: 'type', type: 'TEXT' }], key: ['type'] });
      deq(sql.match(/\$\w*\$/g), ['$fby$', '$$', '$fby$', '$$', '$table$', '$table$', '$table$', '$table$', '$$']);
      eq(sql.includes("'Rates $$'"), true);
    });
  });

  describe('Enum', () => {
    it('should add an enum whose name holds dollar signs', async (t) => {
      await apply(t, { operation: 'ADD_ENUM', name: DOLLAR_ENUM, values: ['standard', 'reduced'] });
      deq(await getLabels(), ['standard', 'reduced']);
    });

    it('should add an enum whose value holds dollar signs', async (t) => {
      await apply(t, { operation: 'ADD_ENUM', name: 'dq enum', values: [`standard ${DOLLARS}`, 'reduced'] });
      deq(await getLabels('dq_enum'), [`standard ${DOLLARS}`, 'reduced']);
    });

    it('should alter an enum whose name holds dollar signs', async (t) => {
      await apply(t, { operation: 'ADD_ENUM', name: DOLLAR_ENUM, values: ['standard'] }, { operation: 'ALTER_ENUM', name: DOLLAR_ENUM, add: ['zero'] });
      deq(await getLabels(), ['standard', 'zero']);
    });

    it('should alter an enum whose new value holds dollar signs', async (t) => {
      await apply(t, { operation: 'ADD_ENUM', name: 'dq enum', values: ['standard'] }, { operation: 'ALTER_ENUM', name: 'dq enum', add: [`zero ${DOLLARS}`] });
      deq(await getLabels('dq_enum'), ['standard', `zero ${DOLLARS}`]);
    });

    it('should drop an enum whose name holds dollar signs', async (t) => {
      await apply(t, { operation: 'ADD_ENUM', name: DOLLAR_ENUM, values: ['standard'] }, { operation: 'DROP_ENUM', name: DOLLAR_ENUM });
      deq(await getLabels(), []);
    });
  });

  describe('Entity', () => {
    it('should add an entity whose name holds dollar signs', async (t) => {
      await apply(t, addEntity({ name: DOLLAR_ENTITY }), addChangeSet({ entity: `${DOLLAR_ENTITY}@1` }));
      deq(await getAggregates(DOLLAR_ENTITY, 1), [{ type: 'standard', rate: '0.10' }]);
    });

    it('should add an entity whose description holds dollar signs', async (t) => {
      await apply(t, addEntity({ description: DOLLARS }));
      deq(await query('SELECT description FROM fby_entity'), [{ description: DOLLARS }]);
    });

    it('should add an entity whose key field name holds dollar signs', async (t) => {
      await apply(t, addEntity({ fields: [{ name: FIELD, type: 'TEXT' }], key: [FIELD] }), addChangeSet({ data: [{ [FIELD]: 'standard' }] }));
      deq(await getAggregates(ENTITY, 1), [{ [COLUMN]: 'standard' }]);
    });

    it('should add an entity whose required field name holds dollar signs', async (t) => {
      await apply(t, addEntity({ fields: [{ name: 'type', type: 'TEXT' }, { name: FIELD, type: 'TEXT', nullable: false }] }), addChangeSet({ data: [{ type: 'standard', [FIELD]: 'a' }] }));
      deq(await getAggregates(ENTITY, 1), [{ type: 'standard', [COLUMN]: 'a' }]);
    });

    it('should add an entity whose integer field name holds dollar signs', async (t) => {
      await apply(t, addEntity({ fields: [{ name: 'type', type: 'TEXT' }, { name: FIELD, type: 'BIGINT', json: 'number' }] }), addChangeSet({ data: [{ type: 'standard', [FIELD]: 7 }] }));
      deq(await getAggregates(ENTITY, 1), [{ type: 'standard', [COLUMN]: 7 }]);
    });

    it('should enforce an entity check whose name holds dollar signs', async (t) => {
      await rejects(() => apply(t, addEntity({ checks: { [DOLLARS]: "(type <> 'none')" } }), addChangeSet({ data: [{ type: 'none' }] })), { code: CHECK_VIOLATION });
    });

    it('should enforce an entity check whose expression holds dollar signs', async (t) => {
      const checks = { no_none: '(type <> $$none$$ AND type <> $table$nil$table$ AND type <> $fby$null$fby$)' };
      await rejects(() => apply(t, addEntity({ checks }), addChangeSet({ data: [{ type: 'nil' }] })), { code: CHECK_VIOLATION });
    });

    it('should alter an entity whose name holds dollar signs', async (t) => {
      await apply(
        t,
        addEntity({ name: DOLLAR_ENTITY }),
        { operation: 'ALTER_ENTITY', name: DOLLAR_ENTITY, version: 1, add: [{ name: 'band', type: 'TEXT' }] },
        addChangeSet({ entity: `${DOLLAR_ENTITY}@1`, data: [{ type: 'standard', rate: '0.10', band: 'a' }] }),
      );
      deq(await getAggregates(DOLLAR_ENTITY, 1), [{ type: 'standard', rate: '0.10', band: 'a' }]);
    });

    it('should alter an entity whose new field name holds dollar signs', async (t) => {
      await apply(
        t,
        addEntity(),
        { operation: 'ALTER_ENTITY', name: ENTITY, version: 1, add: [{ name: FIELD, type: 'BIGINT', json: 'number' }] },
        addChangeSet(),
      );
      deq(await getAggregates(ENTITY, 1), [{ type: 'standard', rate: '0.10', [COLUMN]: null }]);
    });

    it('should drop an entity whose name holds dollar signs', async (t) => {
      await apply(t, addEntity({ name: DOLLAR_ENTITY }), { operation: 'DROP_ENTITY', name: DOLLAR_ENTITY, version: 1 });
      deq(await query('SELECT name FROM fby_entity'), []);
      deq(await query('SELECT tablename FROM pg_tables WHERE tablename = $1', [DOLLAR_TABLE]), []);
    });
  });

  describe('Reference', () => {
    const REFERRING = 'dq pitch';
    const REFERENCE = { entity: `${DOLLAR_ENTITY}@1`, on: { [`park ${DOLLARS}`]: FIELD } };
    const referred = () => addEntity({ name: DOLLAR_ENTITY, fields: [{ name: FIELD, type: 'TEXT' }], key: [FIELD] });
    const referring = (overrides) => addEntity({ name: REFERRING, fields: [{ name: 'code', type: 'TEXT' }, { name: `park ${DOLLARS}`, type: 'TEXT' }], key: ['code'], ...overrides });
    const stored = [{ field: `park_${DOLLARS.replaceAll(' ', '_')}`, referenced_field: COLUMN }];

    it('should add an entity that refers on a field to an entity, where the names of both and of the fields hold dollar signs', async (t) => {
      const fields = [{ name: 'code', type: 'TEXT' }, { name: `park ${DOLLARS}`, type: 'TEXT', references: `${DOLLAR_ENTITY}@1` }];
      await apply(t, referred(), referring({ name: `dq pitch ${DOLLARS}`, fields }));
      deq(await getReferenceFields(), stored);
    });

    it('should add an entity that refers on the entity by fields whose names hold dollar signs', async (t) => {
      await apply(t, referred(), referring({ references: [REFERENCE] }));
      deq(await getReferenceFields(), stored);
    });

    it('should alter an entity to add a reference on fields whose names hold dollar signs', async (t) => {
      await apply(t, referred(), referring(), { operation: 'ALTER_ENTITY', name: REFERRING, version: 1, references: { add: [REFERENCE] } });
      deq(await getReferenceFields(), stored);
    });

    it('should alter an entity to drop a reference on fields whose names hold dollar signs', async (t) => {
      await apply(t, referred(), referring({ references: [REFERENCE] }));
      await applyLater(t, { operation: 'ALTER_ENTITY', name: REFERRING, version: 1, references: { drop: [REFERENCE] } });
      deq(await getReferenceFields(), []);
    });

    it('should refuse to drop a reference that is not there, naming the fields that hold dollar signs', async (t) => {
      await apply(t, referred(), referring());
      await rejects(() => applyLater(t, { operation: 'ALTER_ENTITY', name: REFERRING, version: 1, references: { drop: [REFERENCE] } }), (err) => {
        eq(err.message, `${filename(t)}: Entity '${REFERRING} v1' has no reference to entity '${DOLLAR_ENTITY} v1' on 'park ${DOLLARS}'`);
        return true;
      });
    });

    it('should refuse a row that names a row not in force, where the names and the value hold dollar signs', async (t) => {
      const pitch = `dq pitch ${DOLLARS}`;
      await apply(t, referred(), referring({ name: pitch, references: [REFERENCE] }));
      const changes = [{ entity: `${DOLLAR_ENTITY}@1`, action: 'SET', data: [{ [FIELD]: DOLLARS }] }, { entity: `${pitch}@1`, action: 'SET', data: [{ code: 'P1', [`park ${DOLLARS}`]: DOLLARS }, { code: 'P2', [`park ${DOLLARS}`]: `not ${DOLLARS}` }] }];
      await rejects(() => applyLater(t, { operation: 'ADD_CHANGE_SET', description: DOLLARS, effective: EFFECTIVE, changes }), (err) => {
        eq(err.message, `${filename(t)}: /0/changes/1/data/1 - Value 'not ${DOLLARS}' for field 'park ${DOLLARS}' of entity '${pitch} v1' refers to no row of entity '${DOLLAR_ENTITY} v1' in force`);
        return true;
      });
    });

    it('should refuse to delete a row that another names, where the names and the value hold dollar signs', async (t) => {
      const pitch = `dq pitch ${DOLLARS}`;
      const changes = [{ entity: `${DOLLAR_ENTITY}@1`, action: 'SET', data: [{ [FIELD]: DOLLARS }] }, { entity: `${pitch}@1`, action: 'SET', data: [{ code: 'P1', [`park ${DOLLARS}`]: DOLLARS }] }];
      await apply(t, referred(), referring({ name: pitch, references: [REFERENCE] }), { operation: 'ADD_CHANGE_SET', description: DOLLARS, effective: EFFECTIVE, changes });
      await rejects(() => applyLater(t, { operation: 'ADD_CHANGE_SET', description: `later ${DOLLARS}`, effective: '2021-04-05T00:00:00.000Z', changes: [{ entity: `${DOLLAR_ENTITY}@1`, action: 'DELETE', data: [{ [FIELD]: DOLLARS }] }] }), (err) => {
        eq(err.message, `${filename(t)}: /0/changes/0/data/0 - Value '${DOLLARS}' for field '${FIELD}' of entity '${DOLLAR_ENTITY} v1' is still referred to by 1 row of entity '${pitch} v1'`);
        return true;
      });
    });

    it('should refuse a change set that breaks a later one whose description holds dollar signs', async (t) => {
      const pitch = `dq pitch ${DOLLARS}`;
      const park = { entity: `${DOLLAR_ENTITY}@1`, action: 'SET', data: [{ [FIELD]: DOLLARS }] };
      const later = { operation: 'ADD_CHANGE_SET', description: `later ${DOLLARS}`, effective: '2021-04-05T00:00:00.000Z', changes: [{ ...park, action: 'DELETE' }] };
      await apply(t, referred(), referring({ name: pitch, references: [REFERENCE] }), { operation: 'ADD_CHANGE_SET', description: DOLLARS, effective: EFFECTIVE, changes: [park] }, later);
      const changes = [{ entity: `${pitch}@1`, action: 'SET', data: [{ code: 'P1', [`park ${DOLLARS}`]: DOLLARS }] }];
      await rejects(() => applyLater(t, { operation: 'ADD_CHANGE_SET', description: `between ${DOLLARS}`, effective: '2020-10-05T00:00:00.000Z', changes }), (err) => {
        eq(err.message, `${filename(t)}: /0/changes/0/data/0 - Value '${DOLLARS}' for field 'park ${DOLLARS}' of entity '${pitch} v1' refers to no row of entity '${DOLLAR_ENTITY} v1' in force at the later change set 'later ${DOLLARS}'`);
        return true;
      });
    });

    it('should refuse to drop an entity whose name holds dollar signs while another refers to it', async (t) => {
      await apply(t, referred(), referring({ name: `dq pitch ${DOLLARS}`, references: [REFERENCE] }));
      await rejects(() => applyLater(t, { operation: 'DROP_ENTITY', name: DOLLAR_ENTITY, version: 1 }), (err) => {
        eq(err.message, `Entity '${DOLLAR_ENTITY} v1' cannot be dropped because entity 'dq pitch ${DOLLARS} v1' refers to it`);
        return true;
      });
    });
  });

  describe('Projection', () => {
    it('should add a projection whose name holds dollar signs', async (t) => {
      await apply(t, addEntity(), { operation: 'ADD_PROJECTION', name: DOLLAR_PROJECTION, root: `${ENTITY}@1` }, addChangeSet());
      deq(await getDocuments(DOLLAR_PROJECTION), [{ type: 'standard', rate: '0.10' }]);
    });

    it('should add a projection whose description holds dollar signs', async (t) => {
      await apply(t, addEntity(), { operation: 'ADD_PROJECTION', name: PROJECTION, description: DOLLARS, root: `${ENTITY}@1` });
      deq(await query('SELECT description FROM fby_projection'), [{ description: DOLLARS }]);
    });

    it('should add a projection that depends on an entity whose name holds dollar signs', async (t) => {
      await apply(t, addEntity({ name: DOLLAR_ENTITY }), { operation: 'ADD_PROJECTION', name: PROJECTION, root: `${DOLLAR_ENTITY}@1` }, addChangeSet({ entity: `${DOLLAR_ENTITY}@1` }));
      deq(await getDocuments(), [{ type: 'standard', rate: '0.10' }]);
    });

    it('should add a projection whose property name holds dollar signs', async (t) => {
      await apply(t, addEntity(), { operation: 'ADD_PROJECTION', name: PROJECTION, root: `${ENTITY}@1`, fields: ['type', { field: 'rate', as: PROPERTY }] }, addChangeSet());
      deq(await getDocuments(), [{ type: 'standard', [PROPERTY_KEY]: '0.10' }]);
    });

    it('should add a projection whose nest name holds dollar signs', async (t) => {
      await apply(t, addEntity(), { operation: 'ADD_PROJECTION', name: PROJECTION, root: `${ENTITY}@1`, fields: ['type'], lookup: { [PROPERTY]: { entity: `${ENTITY}@1`, on: { type: 'type' } } } }, addChangeSet());
      deq(await getDocuments(), [{ type: 'standard', [PROPERTY_KEY]: { rate: '0.10' } }]);
    });

    it('should add a projection whose nested property name holds dollar signs', async (t) => {
      await apply(t, addEntity(), { operation: 'ADD_PROJECTION', name: PROJECTION, root: `${ENTITY}@1`, fields: ['type'], lookup: { same: { entity: `${ENTITY}@1`, on: { type: 'type' }, fields: [{ field: 'rate', as: PROPERTY }] } } }, addChangeSet());
      deq(await getDocuments(), [{ type: 'standard', same: { [PROPERTY_KEY]: '0.10' } }]);
    });

    it('should add a projection whose parameter name holds dollar signs', async (t) => {
      await apply(t, addEntity(), { operation: 'ADD_PROJECTION', name: PROJECTION, root: `${ENTITY}@1`, parameters: { [PROPERTY]: { field: 'type' } } }, addChangeSet());
      deq(await getDocuments(PROJECTION, { parameters: { [PROPERTY_KEY]: 'reduced' } }), []);
    });

    it('should add a projection whose query holds dollar signs', async (t) => {
      await apply(
        t,
        addEntity(),
        { operation: 'ADD_PROJECTION', name: PROJECTION, dependencies: [{ entity: ENTITY, version: 1 }], query: 'SELECT $$a$$ AS a, $table$b$table$ AS b, $fby$c$fby$ AS c' },
        addChangeSet(),
      );
      deq(await getDocuments(), [{ a: 'a', b: 'b', c: 'c' }]);
    });

    it('should alter a projection whose name holds dollar signs', async (t) => {
      await apply(
        t,
        addEntity(),
        { operation: 'ADD_PROJECTION', name: DOLLAR_PROJECTION, root: `${ENTITY}@1`, fields: ['type'] },
        { operation: 'ALTER_PROJECTION', name: DOLLAR_PROJECTION, version: 1, add: { fields: ['rate'] } },
        addChangeSet(),
      );
      deq(await getDocuments(DOLLAR_PROJECTION), [{ type: 'standard', rate: '0.10' }]);
    });

    it('should alter a projection whose new property name holds dollar signs', async (t) => {
      await apply(
        t,
        addEntity(),
        { operation: 'ADD_PROJECTION', name: PROJECTION, root: `${ENTITY}@1`, fields: ['type'] },
        { operation: 'ALTER_PROJECTION', name: PROJECTION, version: 1, add: { fields: [{ field: 'rate', as: PROPERTY }] } },
        addChangeSet(),
      );
      deq(await getDocuments(), [{ type: 'standard', [PROPERTY_KEY]: '0.10' }]);
    });

    it('should drop a projection whose name holds dollar signs', async (t) => {
      await apply(t, addEntity(), { operation: 'ADD_PROJECTION', name: DOLLAR_PROJECTION, root: `${ENTITY}@1` }, { operation: 'DROP_PROJECTION', name: DOLLAR_PROJECTION, version: 1 });
      eq(await filby.getProjection(DOLLAR_PROJECTION, 1), undefined);
    });
  });

  describe('Hook', () => {
    it('should add a hook whose name holds dollar signs', async (t) => {
      await apply(t, { operation: 'ADD_HOOK', name: DOLLARS, event: 'ADD_CHANGE_SET' });
      deq(await query('SELECT name FROM fby_hook'), [{ name: DOLLARS }]);
    });

    it('should add a hook whose description holds dollar signs', async (t) => {
      await apply(t, { operation: 'ADD_HOOK', name: 'dq hook', description: DOLLARS, event: 'ADD_CHANGE_SET' });
      deq(await query('SELECT description FROM fby_hook'), [{ description: DOLLARS }]);
    });

    it('should drop a hook whose name holds dollar signs', async (t) => {
      await apply(t, { operation: 'ADD_HOOK', name: DOLLARS, event: 'ADD_CHANGE_SET' }, { operation: 'DROP_HOOK', name: DOLLARS });
      deq(await query('SELECT name FROM fby_hook'), []);
    });
  });

  describe('Change set', () => {
    it('should add a change set whose description holds dollar signs', async (t) => {
      await apply(t, addEntity(), addChangeSet({ description: DOLLARS }));
      deq(await query('SELECT description FROM fby_change_set'), [{ description: DOLLARS }]);
    });

    it('should add a change set whose value holds dollar signs', async (t) => {
      await apply(t, addEntity(), addChangeSet({ data: [{ type: DOLLARS, rate: '0.10' }] }));
      deq(await getAggregates(ENTITY, 1), [{ type: DOLLARS, rate: '0.10' }]);
    });

    it('should add a change set whose field name holds dollar signs', async (t) => {
      await apply(t, addEntity({ fields: [{ name: 'type', type: 'TEXT' }, { name: FIELD, type: 'TEXT' }] }), addChangeSet({ data: [{ type: 'standard', [FIELD]: 'a' }] }));
      deq(await getAggregates(ENTITY, 1), [{ type: 'standard', [COLUMN]: 'a' }]);
    });

    it('should add a change set from a csv file whose cell holds dollar signs', async (t) => {
      await apply(t, addEntity(), addChangeSet({ action: undefined, data: undefined, source: writeCsv('dq rates', `fby_action,type,rate\nSET,${DOLLARS},0.10\n`) }));
      deq(await getAggregates(ENTITY, 1), [{ type: DOLLARS, rate: '0.10' }]);
    });

    it('should add a change set from a csv file whose header holds dollar signs', async (t) => {
      await apply(t, addEntity({ fields: [{ name: 'type', type: 'TEXT' }, { name: FIELD, type: 'TEXT' }] }), addChangeSet({ action: undefined, data: undefined, source: writeCsv('dq rates', `fby_action,type,${FIELD}\nSET,standard,a\n`) }));
      deq(await getAggregates(ENTITY, 1), [{ type: 'standard', [COLUMN]: 'a' }]);
    });

    it('should add a change set from a csv file whose name holds dollar signs', async (t) => {
      await apply(t, addEntity(), addChangeSet({ action: undefined, data: undefined, source: writeCsv(`dq ${DOLLARS}`, 'fby_action,type,rate\nSET,standard,0.10\n') }));
      deq(await getAggregates(ENTITY, 1), [{ type: 'standard', rate: '0.10' }]);
    });

    it('should apply a migration file whose name holds dollar signs', async () => {
      await filby.applyYaml(`dq ${DOLLARS}`, YAML.stringify([addEntity(), addChangeSet()]));
      deq(await query('SELECT migration FROM fby_change_set'), [{ migration: `001.dq-${DOLLARS.replaceAll(' ', '-')}.yaml` }]);
    });
  });

  function addEntity(overrides) {
    return {
      operation: 'ADD_ENTITY',
      name: ENTITY,
      fields: [{ name: 'type', type: 'TEXT' }, { name: 'rate', type: 'NUMERIC', json: 'string' }],
      key: ['type'],
      ...overrides,
    };
  }

  function addChangeSet({ description = '2020 VAT Rates', ...frame } = {}) {
    return {
      operation: 'ADD_CHANGE_SET',
      description,
      effective: EFFECTIVE,
      changes: [{ entity: `${ENTITY}@1`, action: 'SET', data: [{ type: 'standard', rate: '0.10' }], ...frame }],
    };
  }

  function render(...operations) {
    return renderMigration({ directory: import.meta.dirname, filename: '001.rates.yaml', script: YAML.stringify(operations) });
  }

  async function apply(t, ...operations) {
    return filby.applyYaml(t.name, YAML.stringify(operations));
  }

  async function applyLater(t, ...operations) {
    fs.rmSync(path.join(import.meta.dirname, 'migrations', filename(t, 1)), { force: true });
    fs.writeFileSync(path.join(import.meta.dirname, 'migrations', filename(t)), YAML.stringify(operations));
    return filby.init();
  }

  function filename(t, level = 2) {
    return `00${level}.${t.name.replace(/ /g, '-').toLowerCase()}.yaml`;
  }

  async function getReferenceFields() {
    return query('SELECT field, referenced_field FROM fby_entity_reference_field ORDER BY reference_id, position');
  }

  function writeCsv(name, text) {
    fs.writeFileSync(path.join(import.meta.dirname, 'migrations', `001.${name}.csv`), text);
    return `./001.${name}.csv`;
  }

  async function getAggregates(entity, version) {
    return filby.getAggregates(await getChangeSetId(), entity, version);
  }

  async function getDocuments(name = PROJECTION, options = undefined) {
    const projection = await filby.getProjection(name, 1);
    return (await filby.getDocuments(projection, await getChangeSetId(), options)).documents;
  }

  async function getChangeSetId() {
    const [{ id }] = await query('SELECT max(id) AS id FROM fby_change_set');
    return id;
  }

  async function query(text, values) {
    const { rows } = await filby.withTransaction((tx) => tx.query(text, values));
    return rows;
  }

  async function getLabels(type = DOLLAR_ENUM_TYPE) {
    const rows = await query('SELECT e.enumlabel FROM pg_enum e INNER JOIN pg_type t ON t.oid = e.enumtypid WHERE t.typname = $1 ORDER BY e.enumsortorder', [type]);
    return rows.map(({ enumlabel }) => enumlabel);
  }
});
