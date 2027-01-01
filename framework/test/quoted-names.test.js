import { deepStrictEqual as deq } from 'node:assert';
import { describe, it, before, beforeEach, after } from 'node:test';
import YAML from 'yaml';

import TestFilby from './TestFilby.js';

const EFFECTIVE = '2020-04-05T00:00:00.000Z';
const ENTITY = 'qn rate';
const PROJECTION = 'qn list';

const STRINGS = {
  'the body tag': '$body$',
  'the function tag': '$function$',
  'the query tag': '$query$',
  'an empty dollar tag': '$$',
  'the fby tag': '$fby$',
  'a single quote': "'",
  'a double quote': '"',
  'a backslash': '\\',
  'a percent sign': '%',
};

const config = {
  nukeCustomObjects: async (tx) => {
    const { rows } = await tx.query(`
      SELECT format('DROP FUNCTION %I', proname) AS statement, 1 AS position FROM pg_proc WHERE proname LIKE 'get\\_qn\\_%' AND pronamespace = current_schema()::regnamespace
      UNION ALL
      SELECT format('DROP TABLE %I', tablename), 2 FROM pg_tables WHERE tablename LIKE 'qn\\_%' AND schemaname = current_schema()
      UNION ALL
      SELECT format('DROP TYPE %I', typname), 3 FROM pg_type WHERE typname LIKE 'qn\\_%' AND typtype = 'e' AND typnamespace = current_schema()::regnamespace
      ORDER BY position`);
    for (const { statement } of rows) await tx.query(statement);
  },
};

describe('Quoted names', () => {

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

  for (const [label, text] of Object.entries(STRINGS)) {
    const entity = `qn ${text} rate`;
    const field = `f ${text} x`;
    const column = `f_${text}_x`;
    const enumName = `qn ${text} enum`;
    const projection = `qn ${text} list`;
    const hook = `qn ${text} hook`;

    describe(`Holding ${label}`, () => {
      it('should add an entity by that name', async () => {
        await apply(addEntity({ name: entity }), addChangeSet({ entity: `${entity}@1` }));
        deq(await getAggregates(entity), [{ type: 'standard', rate: '0.10' }]);
        deq(await getAdminAggregates(entity), [{ type: 'standard', rate: '0.10' }]);
      });

      it('should add an entity with a key field by that name', async () => {
        await apply(addEntity({ fields: [{ name: field, type: 'TEXT' }, { name: 'rate', type: 'NUMERIC', json: 'string' }], key: [field] }), addChangeSet({ data: [{ [field]: text, rate: '0.10' }] }));
        deq(await getAggregates(), [{ [column]: text, rate: '0.10' }]);
        deq(await getAdminAggregates(), [{ [column]: text, rate: '0.10' }]);
      });

      it('should add an entity with a required field and an integer field by that name', async () => {
        const fields = [{ name: 'type', type: 'TEXT' }, { name: field, type: 'BIGINT', json: 'number', nullable: false }];
        await apply(addEntity({ fields }), addChangeSet({ data: [{ type: text, [field]: 7 }] }));
        deq(await getAggregates(), [{ type: text, [column]: 7 }]);
      });

      it('should alter an entity by that name', async () => {
        await apply(
          addEntity({ name: entity }),
          { operation: 'ALTER_ENTITY', name: entity, version: 1, add: [{ name: 'band', type: 'TEXT' }] },
          addChangeSet({ entity: `${entity}@1`, data: [{ type: 'standard', rate: '0.10', band: 'a' }] }),
        );
        deq(await getAggregates(entity), [{ type: 'standard', rate: '0.10', band: 'a' }]);
      });

      it('should alter an entity to add a required integer field by that name', async () => {
        await apply(
          addEntity(),
          { operation: 'ALTER_ENTITY', name: ENTITY, version: 1, add: [{ name: field, type: 'BIGINT', json: 'number', nullable: false }] },
          addChangeSet({ data: [{ type: 'standard', rate: '0.10', [field]: 7 }] }),
        );
        deq(await getAggregates(), [{ type: 'standard', rate: '0.10', [column]: 7 }]);
      });

      it('should reissue a change set of an entity by that name with a field by that name', async () => {
        const fields = [{ name: 'type', type: 'TEXT' }, { name: field, type: 'TEXT' }];
        await apply(
          addEntity({ name: entity, fields }),
          addChangeSet({ entity: `${entity}@1`, data: [{ type: 'standard', [field]: text }] }),
          { ...addChangeSet({ entity: `${entity}@1`, data: [{ type: 'reduced', [field]: text }] }), effective: '2019-04-05T00:00:00.000Z' },
        );
        deq(await getAggregates(entity), [{ type: 'reduced', [column]: text }, { type: 'standard', [column]: text }]);
      });

      it('should refer on a field by that name to an entity by that name', async () => {
        const referred = addEntity({ name: entity, fields: [{ name: field, type: 'TEXT' }], key: [field] });
        const referring = addEntity({ fields: [{ name: 'code', type: 'TEXT' }, { name: field, type: 'TEXT', references: `${entity}@1` }], key: ['code'] });
        const changes = [{ entity: `${entity}@1`, action: 'SET', data: [{ [field]: text }] }, { entity: `${ENTITY}@1`, action: 'SET', data: [{ code: 'a', [field]: text }] }];
        await apply(referred, referring, { operation: 'ADD_CHANGE_SET', description: text, effective: EFFECTIVE, changes });
        deq(await getAggregates(), [{ code: 'a', [column]: text }]);
      });

      it('should add an enum by that name with a value by that name', async () => {
        await apply({ operation: 'ADD_ENUM', name: enumName, values: [text, `a ${text} b`] });
        deq(await getEnumValues(enumName), [text, `a ${text} b`]);
      });

      it('should alter an enum by that name to add a value by that name', async () => {
        await apply({ operation: 'ADD_ENUM', name: enumName, values: ['standard'] }, { operation: 'ALTER_ENUM', name: enumName, add: [text] });
        deq(await getEnumValues(enumName), ['standard', text]);
      });

      it('should add a projection by that name of an entity by that name with a field by that name', async () => {
        const fields = [{ name: 'type', type: 'TEXT' }, { name: field, type: 'TEXT' }];
        await apply(
          addEntity({ name: entity, fields }),
          { operation: 'ADD_PROJECTION', name: projection, root: `${entity}@1` },
          addChangeSet({ entity: `${entity}@1`, data: [{ type: 'standard', [field]: text }] }),
        );
        deq(await getDocuments(projection), [{ type: 'standard', [column]: text }]);
      });

      it('should add a projection with a property, a nest, a parameter and an order by that name', async () => {
        await apply(
          addEntity({ fields: [{ name: 'type', type: 'TEXT' }, { name: field, type: 'TEXT' }] }),
          addEntity({ name: entity, fields: [{ name: field, type: 'TEXT' }, { name: 'label', type: 'TEXT' }], key: [field] }),
          {
            operation: 'ADD_PROJECTION',
            name: PROJECTION,
            root: `${ENTITY}@1`,
            fields: ['type', { field, as: `p ${text} x` }],
            lookup: { [`n ${text} x`]: { entity: `${entity}@1`, on: { [field]: field }, fields: [{ field: 'label', as: `q ${text} x` }] } },
            parameters: { [`a ${text} x`]: { field } },
            order: [{ field }],
          },
          {
            operation: 'ADD_CHANGE_SET',
            description: text,
            effective: EFFECTIVE,
            changes: [
              { entity: `${entity}@1`, action: 'SET', data: [{ [field]: text, label: 'a' }] },
              { entity: `${ENTITY}@1`, action: 'SET', data: [{ type: 'standard', [field]: text }, { type: 'reduced', [field]: 'other' }] },
            ],
          },
        );
        deq(await getDocuments(PROJECTION, { parameters: { [`a_${text}_x`]: text } }), [{ type: 'standard', [`p_${text}_x`]: text, [`n_${text}_x`]: { [`q_${text}_x`]: 'a' } }]);
      });

      it('should alter a projection by that name to add a property by that name', async () => {
        await apply(
          addEntity(),
          { operation: 'ADD_PROJECTION', name: projection, root: `${ENTITY}@1`, fields: ['type'] },
          { operation: 'ALTER_PROJECTION', name: projection, version: 1, add: { fields: [{ field: 'rate', as: `p ${text} x` }] } },
          addChangeSet(),
        );
        deq(await getDocuments(projection), [{ type: 'standard', [`p_${text}_x`]: '0.10' }]);
      });

      it('should add a query projection by that name that selects a column by that name', async () => {
        const fields = [{ name: 'type', type: 'TEXT' }, { name: field, type: 'TEXT' }];
        const quoted = `"${column.replaceAll('"', '""')}"`;
        await apply(
          addEntity({ name: entity, fields }),
          { operation: 'ADD_PROJECTION', name: projection, dependencies: [{ entity, version: 1 }], query: `SELECT a.type, a.${quoted} FROM "${`get_${entity.replaceAll(' ', '_')}_v1_aggregate`.replaceAll('"', '""')}"(p_fby_change_set_id) a` },
          addChangeSet({ entity: `${entity}@1`, data: [{ type: 'standard', [field]: text }] }),
        );
        deq(await getDocuments(projection), [{ type: 'standard', [column]: text }]);
      });

      it('should add a hook by that name for a projection by that name', async () => {
        await apply(
          addEntity(),
          { operation: 'ADD_PROJECTION', name: projection, root: `${ENTITY}@1` },
          { operation: 'ADD_HOOK', name: hook, description: text, event: 'ADD_CHANGE_SET', projection, version: 1 },
          addChangeSet({ description: text }),
        );
        deq(await fetchAdmin(`/hooks/${encodeURIComponent(hook)}`), { name: hook, description: text, event: 'ADD_CHANGE_SET', projection: { name: projection, version: 1 } });
        deq(await query('SELECT h.name FROM fby_notification n INNER JOIN fby_hook h ON h.id = n.hook_id'), [{ name: hook }]);
      });

      it('should drop a hook, a projection, an entity and an enum by that name', async () => {
        await apply(
          { operation: 'ADD_ENUM', name: enumName, values: [text] },
          addEntity({ name: entity }),
          { operation: 'ADD_PROJECTION', name: projection, root: `${entity}@1` },
          { operation: 'ADD_HOOK', name: hook, event: 'ADD_CHANGE_SET', projection, version: 1 },
          { operation: 'DROP_HOOK', name: hook },
          { operation: 'DROP_PROJECTION', name: projection, version: 1 },
          { operation: 'DROP_ENTITY', name: entity, version: 1 },
          { operation: 'DROP_ENUM', name: enumName },
        );
        deq(await fetchAdmin('/hooks'), []);
        deq(await filby.getProjections(), []);
        deq(await fetchAdmin('/entities'), []);
        deq(await fetchAdmin('/enums'), []);
      });
    });
  }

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

  async function apply(...operations) {
    return filby.applyYaml('quoted names', YAML.stringify(operations));
  }

  async function getAggregates(entity = ENTITY) {
    return filby.getAggregates(await getChangeSetId(), entity, 1);
  }

  async function getAdminAggregates(entity = ENTITY) {
    return fetchAdmin(`/entities/${encodeURIComponent(entity)}/v1/aggregate?fby_change_set_id=${await getChangeSetId()}`);
  }

  async function getDocuments(name, options = undefined) {
    const projection = await filby.getProjection(name, 1);
    return (await filby.getDocuments(projection, await getChangeSetId(), options)).documents;
  }

  async function getEnumValues(name) {
    const { values } = await fetchAdmin(`/enums/${encodeURIComponent(name.replaceAll(' ', '_'))}`);
    return values.map(({ value }) => value);
  }

  async function fetchAdmin(pathname) {
    const response = await filby.fetchAdmin(new Request(`http://localhost${pathname}`));
    return response.json();
  }

  async function getChangeSetId() {
    const [{ id }] = await query('SELECT max(id) AS id FROM fby_change_set');
    return id;
  }

  async function query(text, values) {
    const { rows } = await filby.withTransaction((tx) => tx.query(text, values));
    return rows;
  }
});
