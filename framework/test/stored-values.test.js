import fs from 'node:fs';
import path from 'node:path';
import { strictEqual as eq, deepStrictEqual as deq, rejects } from 'node:assert';
import { describe, it, before, beforeEach, after } from 'node:test';
import YAML from 'yaml';
import Ajv from 'ajv/dist/2020.js';

import TestFilby from './TestFilby.js';

const config = {
  nukeCustomObjects: async (tx) => {
    await tx.query('DROP FUNCTION IF EXISTS get_gauges_v1');
    await tx.query('DROP FUNCTION IF EXISTS get_gauge_rows_v1');
    await tx.query('DROP TABLE IF EXISTS gauge_v1');
    await tx.query('DROP FUNCTION IF EXISTS get_gauge_v1_aggregate');
  },
};

const ADD_GAUGES = YAML.stringify([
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
  { operation: 'ADD_PROJECTION', name: 'Gauges', version: 1, root: 'Gauge@1' },
  { operation: 'ADD_PROJECTION', name: 'Gauge Rows', version: 1, dependencies: [{ entity: 'Gauge', version: 1 }], query: 'SELECT code, level FROM get_gauge_v1_aggregate(fby_change_set_id) ORDER BY code' },
  {
    operation: 'ADD_CHANGE_SET',
    description: '2026 Gauges',
    effective: '2026-01-01T00:00:00.000Z',
    frames: [{ entity: 'Gauge', version: 1, action: 'SET', data: [{ code: 'A', level: 1.5, flow: 2.5, depth: '3.5', capacity: 4.5, read: '2026-03-01T09:00:00Z', levels: [1.5], reads: ['2026-03-01T09:00:00Z'], installed: '2026-03-01' }, { code: 'B' }] }],
  },
]);

const ADD_EARLIER_GAUGES = YAML.stringify([
  {
    operation: 'ADD_CHANGE_SET',
    description: '2025 Gauges',
    effective: '2025-01-01T00:00:00.000Z',
    frames: [{ entity: 'Gauge', version: 1, action: 'SET', data: [{ code: 'C', level: 9.5 }] }],
  },
]);

const ADD_LATER_GAUGES = YAML.stringify([
  {
    operation: 'ADD_CHANGE_SET',
    description: '2027 Gauges',
    effective: '2027-01-01T00:00:00.000Z',
    frames: [{ entity: 'Gauge', version: 1, action: 'SET', data: [{ code: 'A', level: 2.5 }] }],
  },
]);

const ADD_OWNER = YAML.stringify([{ operation: 'ALTER_ENTITY', name: 'Gauge', version: 1, add: [{ name: 'Owner', type: 'TEXT' }] }]);

const LOST = [
  { field: 'level', stored: 'NaN', value: 'NaN', served: 'NaN' },
  { field: 'level', stored: 'Infinity', value: 'Infinity', served: 'Infinity' },
  { field: 'level', stored: '-Infinity', value: '-Infinity', served: '-Infinity' },
  { field: 'flow', stored: 'NaN', value: 'NaN', served: 'NaN' },
  { field: 'flow', stored: 'Infinity', value: 'Infinity', served: 'Infinity' },
  { field: 'flow', stored: '-Infinity', value: '-Infinity', served: '-Infinity' },
  { field: 'capacity', stored: 'NaN', value: 'NaN', served: 'NaN' },
  { field: 'read', stored: 'infinity', value: 'Infinity', served: 'infinity' },
  { field: 'read', stored: '-infinity', value: '-Infinity', served: '-infinity' },
  { field: 'levels', stored: '{1.5,NaN}', value: 'NaN', index: 1, served: [1.5, 'NaN'] },
  { field: 'reads', stored: '{-infinity}', value: '-Infinity', index: 0, served: ['-infinity'] },
];

const NOT_FINITE = 'A number that is not finite, and a date or timestamp that is infinite, is given as the string PostgreSQL writes: NaN, Infinity or -Infinity for a number, infinity or -infinity for a date or timestamp';

const BEYOND_A_DATE = '280000-01-01T00:00:00Z';

describe('Stored values', () => {

  let filby;
  let pg;

  before(async () => {
    filby = new TestFilby(config);
    pg = new TestFilby({ ...config, localDateTypes: 'pg' });
    await filby.reset();
    await pg.init();
  });

  beforeEach(async () => {
    await filby.wipe();
  });

  after(async () => {
    await Promise.all([filby.stop(), pg.stop()]);
  });

  describe('that JSON cannot hold', () => {

    for (const { field, stored, value, index, served } of LOST) {
      const position = index === undefined ? [] : [index];

      it(`should serve ${stored} in ${field} from the aggregate route as PostgreSQL writes it`, async (t) => {
        const changeSetId = await store(t, field, stored);

        const response = await filby.fetchAdmin(new Request(`http://localhost/entities/Gauge/v1/aggregate?fby_change_set_id=${changeSetId}`));

        eq(response.status, 200);
        deq((await response.json())[0][field], served);
      });

      it(`should serve ${stored} in ${field} from the delta route as PostgreSQL writes it`, async (t) => {
        const changeSetId = await store(t, field, stored);

        const response = await filby.fetchAdmin(new Request(`http://localhost/entities/Gauge/v1/delta?fby_change_set_id=${changeSetId}`));

        eq(response.status, 200);
        deq((await response.json())[0].record[field], served);
      });

      it(`should not serve ${stored} in ${field} from a projection`, async (t) => {
        const changeSetId = await store(t, field, stored);

        const response = await filby.fetchProjections(new Request(`http://localhost/projections/Gauges/v1?fby_change_set_id=${changeSetId}`));

        eq(response.status, 500);
        eq(response.headers.get('Cache-Control'), 'no-cache');
        eq(response.headers.get('ETag'), null);
        deq(await response.json(), { error: `JSON cannot hold the value ${value} at /0/${[field, ...position].join('/')}`, path: [0, field, ...position], value });
      });
    }

    it('should not serve the value from a projection declared with a query', async (t) => {
      const changeSetId = await store(t, 'level', 'NaN');

      const response = await filby.fetchProjections(new Request(`http://localhost/projections/Gauge%20Rows/v1?fby_change_set_id=${changeSetId}`));

      eq(response.status, 500);
      deq(await response.json(), { error: 'JSON cannot hold the value NaN at /0/level', path: [0, 'level'], value: 'NaN' });
    });

    it('should name the first such value of a later document', async (t) => {
      const changeSetId = await store(t, 'flow', 'Infinity', 'B');

      const response = await filby.fetchProjections(new Request(`http://localhost/projections/Gauges/v1?fby_change_set_id=${changeSetId}`));

      deq(await response.json(), { error: 'JSON cannot hold the value Infinity at /1/flow', path: [1, 'flow'], value: 'Infinity' });
    });

    it('should serve the value a delta replaced as PostgreSQL writes it', async (t) => {
      await store(t, 'level', 'NaN');
      await applyLater(t, ADD_LATER_GAUGES);
      const { rows: [{ id }] } = await filby.withTransaction((tx) => tx.query("SELECT id FROM fby_change_set WHERE description = '2027 Gauges'"));

      const response = await filby.fetchAdmin(new Request(`http://localhost/entities/Gauge/v1/delta?fby_change_set_id=${id}`));

      deq((await response.json()).map(({ record, previous }) => [record.level, previous.level]), [[2.5, 'NaN']]);
    });

    it('should serve an infinite date from the aggregate route as PostgreSQL writes it when dates are read as node-pg reads them', async (t) => {
      const changeSetId = await store(t, 'installed', '-infinity');

      const response = await pg.fetchAdmin(new Request(`http://localhost/entities/Gauge/v1/aggregate?fby_change_set_id=${changeSetId}&code=A`));

      eq((await response.json())[0].installed, '-infinity');
    });

    for (const route of ['aggregate', 'delta']) {
      it(`should not serve a timestamp beyond the range of a JSON date from the ${route} route`, async (t) => {
        const changeSetId = await store(t, 'read', BEYOND_A_DATE);

        const response = await filby.fetchAdmin(new Request(`http://localhost/entities/Gauge/v1/${route}?fby_change_set_id=${changeSetId}`));

        eq(response.status, 500);
        eq(response.headers.get('Cache-Control'), 'no-cache');
        eq((await response.json()).value, 'Invalid Date');
      });
    }

    it('should not serve a timestamp beyond the range of a JSON date from a projection', async (t) => {
      const changeSetId = await store(t, 'read', BEYOND_A_DATE);

      const response = await filby.fetchProjections(new Request(`http://localhost/projections/Gauges/v1?fby_change_set_id=${changeSetId}`));

      deq(await response.json(), { error: 'JSON cannot hold the value Invalid Date at /0/read', path: [0, 'read'], value: 'Invalid Date' });
    });

    it('should answer a HEAD request for the value with the same status', async (t) => {
      const changeSetId = await store(t, 'level', 'NaN');

      const response = await filby.fetchProjections(new Request(`http://localhost/projections/Gauges/v1?fby_change_set_id=${changeSetId}`, { method: 'HEAD' }));

      eq(response.status, 500);
    });

    it('should serve the value as text in CSV', async (t) => {
      const changeSetId = await store(t, 'level', 'NaN');

      const aggregate = await filby.fetchAdmin(new Request(`http://localhost/entities/Gauge/v1/aggregate?fby_change_set_id=${changeSetId}&fby_format=csv&code=A`));
      const projection = await filby.fetchProjections(new Request(`http://localhost/projections/Gauges/v1?fby_change_set_id=${changeSetId}&fby_format=csv`));

      eq(aggregate.status, 200);
      eq((await aggregate.text()).split('\r\n')[1].split(',')[1], 'NaN');
      eq(projection.status, 200);
      eq((await projection.text()).split('\r\n')[1].split(',')[1], 'NaN');
    });

    it('should serve an infinite timestamp in the CSV of the aggregate route as PostgreSQL writes it', async (t) => {
      const changeSetId = await store(t, 'read', 'infinity');

      const aggregate = await filby.fetchAdmin(new Request(`http://localhost/entities/Gauge/v1/aggregate?fby_change_set_id=${changeSetId}&fby_format=csv&code=A`));

      eq((await aggregate.text()).split('\r\n')[1].split(',')[5], 'infinity');
    });

    it('should serve the value in a list in the CSV of the aggregate route', async (t) => {
      const changeSetId = await store(t, 'levels', '{1.5,NaN}');

      const aggregate = await filby.fetchAdmin(new Request(`http://localhost/entities/Gauge/v1/aggregate?fby_change_set_id=${changeSetId}&fby_format=csv&code=A`));

      eq(aggregate.status, 200);
      eq((await aggregate.text()).split('\r\n')[1].includes('"[1.5,""NaN""]"'), true);
    });

    it('should not serve the value in a list in the CSV of a projection', async (t) => {
      const changeSetId = await store(t, 'levels', '{1.5,NaN}');

      const projection = await filby.fetchProjections(new Request(`http://localhost/projections/Gauges/v1?fby_change_set_id=${changeSetId}&fby_format=csv`));

      eq(projection.status, 500);
      deq(await projection.json(), { error: 'JSON cannot hold the value NaN at /0/levels/1', path: [0, 'levels', 1], value: 'NaN' });
    });

    it('should not export the value', async (t) => {
      await store(t, 'level', 'NaN');
      const projection = await filby.getProjection('Gauges', 1);

      await rejects(() => filby.export(projection), (err) => {
        eq(err.message.replace(/\d+/, 'ID'), 'JSON cannot hold the value NaN at /documents/ID/0/level');
        return true;
      });
    });

    it('should describe the response of a projection', async (t) => {
      const changeSetId = await store(t, 'level', 'NaN');
      const projections = await (await filby.fetchProjections(new Request('http://localhost/openapi.json'))).json();
      const body = await (await filby.fetchProjections(new Request(`http://localhost/projections/Gauges/v1?fby_change_set_id=${changeSetId}`))).json();

      deq(projections.paths['/projections/Gauges/v1'].get.responses['500'].content['application/json'].schema, { $ref: '#/components/schemas/UnservableValue' });
      eq(new Ajv().validate(projections.components.schemas.UnservableValue, body), true);
    });

    it('should describe the response of the entity data routes for a timestamp beyond the range of a JSON date', async (t) => {
      const changeSetId = await store(t, 'read', BEYOND_A_DATE);
      const admin = await (await filby.fetchAdmin(new Request('http://localhost/openapi.json'))).json();
      const body = await (await filby.fetchAdmin(new Request(`http://localhost/entities/Gauge/v1/aggregate?fby_change_set_id=${changeSetId}`))).json();

      for (const route of ['aggregate', 'delta']) {
        const { responses } = admin.paths[`/entities/{name}/v{version}/${route}`].get;
        eq(responses['500'].description, 'A stored timestamp beyond the range of a JSON date');
        deq(responses['500'].content['application/json'].schema, { $ref: '#/components/schemas/UnservableValue' });
      }
      eq(new Ajv().validate(admin.components.schemas.UnservableValue, body), true);
    });

    it('should say in the OpenAPI document how the entity data routes give a value that is not finite', async () => {
      const admin = await (await filby.fetchAdmin(new Request('http://localhost/openapi.json'))).json();

      for (const route of ['aggregate', 'delta']) {
        eq(admin.paths[`/entities/{name}/v{version}/${route}`].get.description.endsWith(NOT_FINITE), true);
      }
    });
  });

  describe('that JSON can hold', () => {

    for (const { field, stored } of [{ field: 'depth', stored: 'NaN' }, { field: 'depth', stored: 'Infinity' }, { field: 'installed', stored: 'infinity' }, { field: 'installed', stored: '-infinity' }]) {
      it(`should serve ${stored} in ${field} as it is written`, async (t) => {
        const changeSetId = await store(t, field, stored);

        const aggregate = await (await filby.fetchAdmin(new Request(`http://localhost/entities/Gauge/v1/aggregate?fby_change_set_id=${changeSetId}`))).json();
        const documents = await (await filby.fetchProjections(new Request(`http://localhost/projections/Gauges/v1?fby_change_set_id=${changeSetId}`))).json();

        eq(aggregate[0][field], stored);
        eq(documents[0][field], stored);
      });
    }

    it('should serve null only for a value that is NULL', async (t) => {
      const changeSetId = await store(t, 'level', '2.5');

      const response = await filby.fetchAdmin(new Request(`http://localhost/entities/Gauge/v1/aggregate?fby_change_set_id=${changeSetId}`));

      deq(await response.json(), [
        { code: 'A', level: 2.5, flow: 2.5, depth: '3.5', capacity: 4.5, read: '2026-03-01T09:00:00.000Z', levels: [1.5], reads: ['2026-03-01T09:00:00.000Z'], installed: '2026-03-01' },
        { code: 'B', level: null, flow: null, depth: null, capacity: null, read: null, levels: null, reads: null, installed: null },
      ]);
    });
  });

  describe('that a change set could no longer set', () => {

    it('should be kept when an earlier change set re-issues the change set that holds them', async (t) => {
      await store(t, 'level', 'NaN');

      await applyLater(t, ADD_EARLIER_GAUGES);

      deq(await levels(), [{ description: '2025 Gauges', code: 'C', level: '9.5' }, { description: '2026 Gauges', code: 'A', level: 'NaN' }, { description: '2026 Gauges', code: 'B', level: null }]);
    });

    it('should be kept when the entity is altered', async (t) => {
      await store(t, 'read', 'infinity');

      await applyLater(t, ADD_OWNER);

      const { rows } = await filby.withTransaction((tx) => tx.query("SELECT read::text, owner FROM gauge_v1 WHERE code = 'A'"));
      deq(rows, [{ read: 'infinity', owner: null }]);
    });
  });

  async function store(t, field, value, code = 'A') {
    await filby.applyYaml(t.name, ADD_GAUGES);
    const { rows } = await filby.withTransaction(async (tx) => {
      await tx.query(`UPDATE gauge_v1 SET ${field} = $1 WHERE code = $2`, [value, code]);
      return tx.query('SELECT id FROM fby_change_set');
    });
    return rows[0].id;
  }

  async function applyLater(t, script) {
    const slug = t.name.replace(/ /g, '-').toLowerCase();
    await fs.promises.rm(path.join(import.meta.dirname, 'migrations', `001.${slug}.yaml`));
    await fs.promises.writeFile(path.join(import.meta.dirname, 'migrations', `002.${slug}.yaml`), script, { encoding: 'utf-8' });
    return filby.init();
  }

  async function levels() {
    const { rows } = await filby.withTransaction((tx) => tx.query('SELECT cs.description, g.code, g.level::text FROM gauge_v1 g INNER JOIN fby_change_set cs ON cs.id = g.fby_change_set_id WHERE cs.superseded_by IS NULL ORDER BY cs.effective, g.code'));
    return rows;
  }
});
