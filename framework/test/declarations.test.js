import fs from 'node:fs';
import path from 'node:path';
import { strictEqual as eq, deepEqual as deq } from 'node:assert';
import { describe, it, before, beforeEach, after } from 'node:test';
import YAML from 'yaml';
import op from 'object-path-immutable';
import { Validator } from '@seriousme/openapi-schema-validator';
import Ajv from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';

import TestFilby from './TestFilby.js';

const config = {
  nukeCustomObjects: async (tx) => {
    await tx.query('DROP FUNCTION IF EXISTS get_vat_rates_v1');
    await tx.query('DROP FUNCTION IF EXISTS get_vat_rates_v2');
    await tx.query('DROP FUNCTION IF EXISTS get_parks_v1');
    await tx.query('DROP TABLE IF EXISTS park_v1');
    await tx.query('DROP FUNCTION IF EXISTS get_park_v1_aggregate');
    await tx.query('DROP TABLE IF EXISTS season_v1');
    await tx.query('DROP FUNCTION IF EXISTS get_season_v1_aggregate');
    await tx.query('DROP TABLE IF EXISTS rate_v1');
    await tx.query('DROP FUNCTION IF EXISTS get_rate_v1_aggregate');
    await tx.query('DROP TABLE IF EXISTS vat_rate_v1');
    await tx.query('DROP FUNCTION IF EXISTS get_vat_rate_v1_aggregate');
    await tx.query('DROP FUNCTION IF EXISTS get_parks_v2');
    await tx.query('DROP FUNCTION IF EXISTS get_seasons_v1');
    await tx.query('DROP TABLE IF EXISTS park_v2');
    await tx.query('DROP FUNCTION IF EXISTS get_park_v2_aggregate');
    await tx.query('DROP TABLE IF EXISTS park_season_v1');
    await tx.query('DROP FUNCTION IF EXISTS get_park_season_v1_aggregate');
    await tx.query('DROP TYPE IF EXISTS customer_type');
    await tx.query('DROP TYPE IF EXISTS amenity_category');
  },
};

const ADD_ENTITY = loadYaml('ADD_ENTITY');
const ADD_PROJECTION = loadYaml('ADD_PROJECTION');
const ADD_ROOT_PROJECTION = loadYaml('ADD_ROOT_PROJECTION');
const ADD_PARK_ENTITIES = loadYaml('ADD_PARK_ENTITIES');
const ADD_NESTED_PROJECTION = loadYaml('ADD_NESTED_PROJECTION');
const ADD_PARK_CHANGE_SET = loadYaml('ADD_PARK_CHANGE_SET');
const ADD_CHANGE_SET_1 = loadYaml('ADD_CHANGE_SET_1');
const ADD_CHANGE_SET_2 = loadYaml('ADD_CHANGE_SET_2');
const DROP_PROJECTION = loadYaml('DROP_PROJECTION');
const DROP_ENTITY = loadYaml('DROP_ENTITY');

describe('Declarations', () => {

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

  describe('Routing', () => {

    it('should respond with 404 for an unknown path', async () => {
      const response = await get('/wombats');
      eq(response.status, 404);
      deq(await response.json(), { error: 'No route for /wombats' });
    });

    it('should respond with 405 for a method other than GET or HEAD on a known path', async () => {
      const response = await filby.fetchAdmin(new Request('http://localhost/projections', { method: 'POST' }));
      eq(response.status, 405);
      eq(response.headers.get('Allow'), 'GET, HEAD');
      deq(await response.json(), { error: 'Method POST is not allowed' });
    });

    it('should respond to HEAD requests with the status and headers of GET and no body', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION);
      const expected = await get('/projections/VAT%20Rates/v1');

      const response = await filby.fetchAdmin(new Request('http://localhost/projections/VAT%20Rates/v1', { method: 'HEAD' }));
      eq(response.status, 200);
      deq([...response.headers], [...expected.headers]);
      eq(await response.text(), '');
    });

    it('should serve routes relative to the base path', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION);

      eq((await get('/admin/projections', { basePath: '/admin' })).status, 200);
      eq((await get('/admin/projections/VAT%20Rates/v1', { basePath: '/admin/' })).status, 200);
      eq((await get('/admin/openapi.json', { basePath: '/admin' })).status, 200);
      eq((await get('/projections', { basePath: '/admin' })).status, 404);
    });

    it('should respond with JSON that caches must revalidate', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION);

      for (const route of ['/projections', '/projections/VAT%20Rates/v1', '/openapi.json']) {
        const response = await get(route);
        eq(response.headers.get('Content-Type'), 'application/json', route);
        eq(response.headers.get('Cache-Control'), 'no-cache', route);
      }
    });

    it('should respond with errors that caches must revalidate', async () => {
      const response = await get('/projections/VAT%20Rates/v1');
      eq(response.status, 404);
      eq(response.headers.get('Cache-Control'), 'no-cache');
    });
  });

  describe('Projections', () => {

    it('should list the live projections by name then version', async (t) => {
      const described = transform(ADD_NESTED_PROJECTION).set('0.description', 'Parks with their seasons');
      await filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_PROJECTION).set('0.version', 2), ADD_ROOT_PROJECTION, ADD_PARK_ENTITIES, described);

      const response = await get('/projections');
      eq(response.status, 200);
      deq(await response.json(), [
        { name: 'Parks', version: 1, description: 'Parks with their seasons', root: { name: 'park', version: 1 } },
        { name: 'VAT Rates', version: 1, description: null, root: { name: 'VAT Rate', version: 1 } },
        { name: 'VAT Rates', version: 2, description: null, root: null },
      ]);
    });

    it('should not list dropped projections', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, transform(ADD_PROJECTION).set('0.version', 2), DROP_PROJECTION);

      deq((await (await get('/projections')).json()).map(({ version }) => version), [2]);
    });

    it('should describe a projection with nests', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).set('0.description', 'Parks with their seasons'));

      const response = await get('/projections/Parks/v1');
      eq(response.status, 200);
      deq(await response.json(), {
        name: 'Parks',
        version: 1,
        description: 'Parks with their seasons',
        root: { name: 'park', version: 1 },
        dependencies: [{ name: 'park', version: 1 }, { name: 'rate', version: 1 }, { name: 'season', version: 1 }],
        query: null,
        columns: null,
        fields: null,
        order: [{ field: 'name', direction: 'ASC', nulls: null }],
        parameters: [{ name: 'code', field: 'code', match: 'equals', property: ['code'], since: null }],
        paging: { pageSize: 2, pageMax: 3 },
        nests: [
          {
            name: 'seasons',
            lookup: false,
            entity: { name: 'season', version: 1 },
            on: [{ field: 'park_code', parentField: 'code' }],
            fields: null,
            order: [{ field: 'start', direction: 'DESC', nulls: null }, { field: 'type', direction: 'ASC', nulls: null }],
            nests: [
              {
                name: 'rates',
                lookup: false,
                entity: { name: 'rate', version: 1 },
                on: [{ field: 'park_code', parentField: 'park_code' }, { field: 'season_type', parentField: 'type' }],
                fields: null,
                order: [{ field: 'band', direction: 'ASC', nulls: null }],
                nests: [],
                since: null,
              },
            ],
            since: null,
          },
        ],
      });
    });

    it('should describe a lookup after the nests at the same level', async (t) => {
      const lookup = { 'The Park': { entity: 'park@1', on: { Code: 'Park Code' }, fields: ['Name'] } };
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).set('0.nest.seasons.lookup', lookup));

      const { nests: [seasons] } = await (await get('/projections/Parks/v1')).json();
      deq(seasons.nests.map(({ name }) => name), ['rates', 'the_park']);
      deq(seasons.nests[1], {
        name: 'the_park',
        lookup: true,
        entity: { name: 'park', version: 1 },
        on: [{ field: 'code', parentField: 'park_code' }],
        fields: [{ field: 'name', as: 'name', since: null }],
        order: [],
        nests: [],
        since: null,
      });
    });

    it('should describe the nests and lookups beneath a lookup', async (t) => {
      const park = { entity: 'park@1', on: { code: 'park_code' }, fields: [], lookup: { twin: { entity: 'park@1', on: { code: 'code' }, fields: ['name'] } }, nest: { rates: { entity: 'rate@1', on: { park_code: 'code' } } } };
      const parameters = { twin: { field: 'seasons.park.twin.name' } };
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(transform(ADD_NESTED_PROJECTION).set('0.nest.seasons.lookup', { park })).set('0.parameters', parameters));

      const declaration = await (await get('/projections/Parks/v1')).json();
      deq(declaration.parameters, [{ name: 'twin', field: 'seasons.park.twin.name', match: 'equals', property: ['seasons', 'park', 'twin', 'name'], since: null }]);
      deq(declaration.nests[0].nests[1], {
        name: 'park',
        lookup: true,
        entity: { name: 'park', version: 1 },
        on: [{ field: 'code', parentField: 'park_code' }],
        fields: [],
        order: [],
        nests: [
          { name: 'rates', lookup: false, entity: { name: 'rate', version: 1 }, on: [{ field: 'park_code', parentField: 'code' }], fields: null, order: [], nests: [], since: null },
          { name: 'twin', lookup: true, entity: { name: 'park', version: 1 }, on: [{ field: 'code', parentField: 'code' }], fields: [{ field: 'name', as: 'name', since: null }], order: [], nests: [], since: null },
        ],
        since: null,
      });
    });

    it('should describe selected fields with their aliases in declared order', async (t) => {
      const fields = [{ field: 'Code', as: 'Park' }, { field: 'code', as: 'reference' }, 'Name', 'code'];
      const projection = transform(transform(ADD_NESTED_PROJECTION).set('0.fields', fields)).set('0.nest.seasons.fields', []);
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, projection);

      const declaration = await (await get('/projections/Parks/v1')).json();
      deq(declaration.fields, [
        { field: 'code', as: 'park', since: null },
        { field: 'code', as: 'reference', since: null },
        { field: 'name', as: 'name', since: null },
        { field: 'code', as: 'code', since: null },
      ]);
      deq(declaration.nests[0].fields, []);
      eq(declaration.nests[0].nests[0].fields, null);
    });

    it('should describe the order with its direction and nulls', async (t) => {
      const order = [{ field: 'Name', direction: 'DESC', nulls: 'LAST' }, { field: 'code', nulls: 'FIRST' }];
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(transform(ADD_NESTED_PROJECTION).set('0.order', order)).set('0.nest.seasons.order', [{ field: 'Type', nulls: 'LAST' }]));

      const declaration = await (await get('/projections/Parks/v1')).json();
      deq(declaration.order, [
        { field: 'name', direction: 'DESC', nulls: 'LAST' },
        { field: 'code', direction: 'ASC', nulls: 'FIRST' },
      ]);
      deq(declaration.nests[0].order, [{ field: 'type', direction: 'ASC', nulls: 'LAST' }]);
    });

    it('should describe the paging as null when the projection does not declare it', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).del('0.paging'));

      eq((await (await get('/projections/Parks/v1')).json()).paging, null);
    });

    it('should describe parameters on nested fields by their canonical field and document property', async (t) => {
      const parameters = {
        code: { field: 'code' },
        'Season Kind': { field: 'seasons.type' },
        start: { field: 'Seasons.Start', match: 'range' },
        bands: { field: 'seasons.rates.band', match: 'in' },
        park: { field: 'seasons.park.name', match: 'prefix' },
      };
      const projection = transform(transform(transform(ADD_NESTED_PROJECTION).set('0.parameters', parameters)).set('0.nest.seasons.fields', [{ field: 'type', as: 'kind' }, 'start'])).set('0.nest.seasons.lookup', { park: { entity: 'park@1', on: { code: 'park_code' } } });
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, projection);

      deq((await (await get('/projections/Parks/v1')).json()).parameters, [
        { name: 'code', field: 'code', match: 'equals', property: ['code'], since: null },
        { name: 'season_kind', field: 'seasons.type', match: 'equals', property: ['seasons', 'kind'], since: null },
        { name: 'start', field: 'seasons.start', match: 'range', property: ['seasons', 'start'], since: null },
        { name: 'bands', field: 'seasons.rates.band', match: 'in', property: ['seasons', 'rates', 'band'], since: null },
        { name: 'park', field: 'seasons.park.name', match: 'prefix', property: ['seasons', 'park', 'name'], since: null },
      ]);
    });

    it('should describe a parameter on a field the documents do not carry by the lookup field it joins', async (t) => {
      const parameters = { park: { field: 'seasons.park_code', match: 'in' } };
      const lookup = { park: { entity: 'park@1', on: { code: 'park_code' }, fields: [{ field: 'code', as: 'reference' }, 'name'] } };
      const projection = transform(transform(transform(ADD_NESTED_PROJECTION).set('0.parameters', parameters)).set('0.nest.seasons.fields', ['start'])).set('0.nest.seasons.lookup', lookup);
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, projection);

      deq((await (await get('/projections/Parks/v1')).json()).parameters, [
        { name: 'park', field: 'seasons.park_code', match: 'in', property: ['seasons', 'park', 'reference'], since: null },
      ]);
    });

    it('should describe the property of a parameter on a field the documents do not carry as null', async (t) => {
      const parameters = {
        code: { field: 'code' },
        season_park: { field: 'seasons.park_code' },
        rate_park: { field: 'seasons.rates.park_code' },
        end: { field: 'seasons.end', match: 'range' },
      };
      const projection = transform(transform(transform(ADD_NESTED_PROJECTION).set('0.fields', ['name'])).set('0.parameters', parameters)).set('0.nest.seasons.fields', ['type', 'start']);
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, projection);

      deq((await (await get('/projections/Parks/v1')).json()).parameters, [
        { name: 'code', field: 'code', match: 'equals', property: null, since: null },
        { name: 'season_park', field: 'seasons.park_code', match: 'equals', property: null, since: null },
        { name: 'rate_park', field: 'seasons.rates.park_code', match: 'equals', property: null, since: null },
        { name: 'end', field: 'seasons.end', match: 'range', property: null, since: null },
      ]);
    });

    it('should describe a parameter by the first lookup that carries the field it joins', async (t) => {
      const parameters = { park: { field: 'seasons.park_code' } };
      const lookup = {
        park: { entity: 'park@1', on: { code: 'park_code' }, fields: ['name'] },
        owner: { entity: 'park@1', on: { code: 'park_code' }, fields: ['code'] },
        site: { entity: 'park@1', on: { code: 'park_code' }, fields: ['code', 'name'] },
      };
      const projection = transform(transform(transform(ADD_NESTED_PROJECTION).set('0.parameters', parameters)).set('0.nest.seasons.fields', ['type', 'start'])).set('0.nest.seasons.lookup', lookup);
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, projection);

      deq((await (await get('/projections/Parks/v1')).json()).parameters, [
        { name: 'park', field: 'seasons.park_code', match: 'equals', property: ['seasons', 'owner', 'code'], since: null },
      ]);
    });

    it('should describe the property of a parameter as null when the lookup it joins does not carry its join field', async (t) => {
      const parameters = { park: { field: 'seasons.park_code' }, rate_park: { field: 'seasons.rates.park_code' } };
      const lookup = { park: { entity: 'park@1', on: { code: 'park_code' }, fields: ['name'] } };
      const rateLookup = { park: { entity: 'park@1', on: { code: 'park_code' } } };
      const projection = transform(transform(transform(transform(ADD_NESTED_PROJECTION).set('0.parameters', parameters)).set('0.nest.seasons.fields', ['type', 'start'])).set('0.nest.seasons.lookup', lookup)).set('0.nest.seasons.nest.rates.lookup', rateLookup);
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, projection);

      deq((await (await get('/projections/Parks/v1')).json()).parameters, [
        { name: 'park', field: 'seasons.park_code', match: 'equals', property: null, since: null },
        { name: 'rate_park', field: 'seasons.rates.park_code', match: 'equals', property: null, since: null },
      ]);
    });

    it('should describe the property of a parameter on a field carried under several names by the first', async (t) => {
      const fields = [{ field: 'code', as: 'park' }, { field: 'code', as: 'reference' }, 'name'];
      const projection = transform(transform(ADD_NESTED_PROJECTION).set('0.fields', fields)).del('0.nest');
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, projection);

      const declaration = await (await get('/projections/Parks/v1')).json();
      deq(declaration.fields, [{ field: 'code', as: 'park', since: null }, { field: 'code', as: 'reference', since: null }, { field: 'name', as: 'name', since: null }]);
      deq(declaration.parameters.find(({ name }) => name === 'code'), { name: 'code', field: 'code', match: 'equals', property: ['park'], since: null });
    });

    it('should describe a custom SQL projection by its dependencies, query, columns and paging', async (t) => {
      const dependencies = [{ entity: 'season', version: 1 }, { entity: 'park', version: 1 }];
      const projection = transform(transform(transform(ADD_PROJECTION).set('0.dependencies', dependencies)).set('0.paging', { page_size: 10, page_max: 50 })).set('0.description', 'Rates of VAT');
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_PARK_ENTITIES, projection);

      const response = await get('/projections/VAT%20Rates/v1');
      eq(response.status, 200);
      deq(await response.json(), {
        name: 'VAT Rates',
        version: 1,
        description: 'Rates of VAT',
        root: null,
        dependencies: [{ name: 'park', version: 1 }, { name: 'season', version: 1 }],
        query: 'SELECT type, rate FROM get_vat_rate_v1_aggregate(fby_change_set_id) ORDER BY type',
        columns: [{ name: 'type', type: 'text' }, { name: 'rate', type: 'numeric' }],
        fields: null,
        order: [],
        parameters: [],
        paging: { pageSize: 10, pageMax: 50 },
        nests: [],
      });
    });

    it('should describe a custom SQL projection added before its query was declared without a query or columns', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION);
      await filby.withTransaction(async (tx) => {
        await tx.query('UPDATE fby_projection SET query = NULL');
        await tx.query('DELETE FROM fby_projection_column');
      });

      const { query, columns } = await (await get('/projections/VAT%20Rates/v1')).json();
      deq({ query, columns }, { query: null, columns: null });
    });

    it('should respond with 404 for a projection that does not exist', async () => {
      const response = await get('/projections/VAT%20Rates/v1');
      eq(response.status, 404);
      deq(await response.json(), { error: "Projection 'VAT Rates v1' does not exist" });
    });

    it('should respond with 410 for a dropped projection', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, DROP_PROJECTION);

      const response = await get('/projections/VAT%20Rates/v1');
      eq(response.status, 410);
      deq(await response.json(), { error: "Projection 'VAT Rates v1' was dropped" });
    });

    it('should respond with 400 for a projection name that cannot be decoded', async () => {
      const response = await get('/projections/VAT%E0%A4%A/v1');
      eq(response.status, 400);
      deq(await response.json(), { error: "Malformed projection name 'VAT%E0%A4%A'" });
    });

    it('should respond with 400 for a version PostgreSQL rejects', async () => {
      const response = await get('/projections/VAT%20Rates/v99999999999');
      eq(response.status, 400);
      deq(await response.json(), { error: 'value "99999999999" is out of range for type integer' });
    });

    it('should list the change sets of a projection with their migration files', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1, ADD_CHANGE_SET_2);
      const [first, second] = await filby.getChangeLog(await filby.getProjection('VAT Rates', 1));

      const response = await get('/projections/VAT%20Rates/v1/change-sets');
      eq(response.status, 200);
      eq(response.headers.get('Cache-Control'), 'no-cache');
      deq(await response.json(), [
        { id: first.id, effective: '2020-04-05T00:00:00.000Z', description: '2020 VAT Rates', lastModified: first.lastModified.toISOString(), entityTag: first.entityTag, migration: { name: '001.should-list-the-change-sets-of-a-projection-with-their-migration-files.yaml', url: null } },
        { id: second.id, effective: '2021-04-05T00:00:00.000Z', description: '2021 VAT Rates', lastModified: second.lastModified.toISOString(), entityTag: second.entityTag, migration: { name: '001.should-list-the-change-sets-of-a-projection-with-their-migration-files.yaml', url: null } },
      ]);
    });

    it('should report the migration file of a change set added by a JSON migration', async (t) => {
      await filby.applyJson(t.name, JSON.stringify(YAML.parse([ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1].join('\n'))));

      const changeSets = await (await get('/projections/VAT%20Rates/v1/change-sets')).json();
      deq(changeSets.map(({ description, migration }) => ({ description, migration })), [
        { description: '2020 VAT Rates', migration: { name: '001.should-report-the-migration-file-of-a-change-set-added-by-a-json-migration.json', url: null } },
      ]);
    });

    it('should report the original migration file of a re-issued change set under its new id', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_2);
      const [original] = await (await get('/projections/VAT%20Rates/v1/change-sets')).json();
      await applyLater(t.name, ADD_CHANGE_SET_1);

      const changeSets = await (await get('/projections/VAT%20Rates/v1/change-sets')).json();
      deq(changeSets.map(({ id, description, reissuedFrom, migration }) => ({ id, description, reissuedFrom, migration })), [
        { id: original.id + 1, description: '2020 VAT Rates', reissuedFrom: undefined, migration: { name: '002.should-report-the-original-migration-file-of-a-re-issued-change-set-under-its-new-id.yaml', url: null } },
        { id: original.id + 2, description: '2021 VAT Rates', reissuedFrom: original.id, migration: { name: '001.should-report-the-original-migration-file-of-a-re-issued-change-set-under-its-new-id.yaml', url: null } },
      ]);
    });

    it('should report a null migration file for a change set inserted with SQL', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION);
      await filby.withTransaction(async (tx) => {
        await tx.query("INSERT INTO fby_change_set (id, effective, description) VALUES (fby_next_change_set_id(), '2020-04-05T00:00:00.000Z', '2020 VAT Rates')");
        await tx.query("INSERT INTO fby_data_frame (change_set_id, entity_id, action) SELECT c.id, e.id, 'SET' FROM fby_change_set c, fby_entity e WHERE c.description = '2020 VAT Rates' AND e.name = 'VAT Rate'");
      });

      const changeSets = await (await get('/projections/VAT%20Rates/v1/change-sets')).json();
      deq(changeSets.map(({ description, migration }) => ({ description, migration })), [
        { description: '2020 VAT Rates', migration: null },
      ]);
    });

    it('should list the same change sets in the same order as the change log', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_PARK_ENTITIES, ADD_PARK_CHANGE_SET, ADD_CHANGE_SET_2);
      await applyLater(t.name, ADD_CHANGE_SET_1);

      const changeLog = await (await filby.fetchProjections(new Request('http://localhost/changelog?projection=VAT%20Rates&version=1'))).json();
      const changeSets = await (await get('/projections/VAT%20Rates/v1/change-sets')).json();
      deq(changeLog.map(({ description }) => description), ['2020 VAT Rates', '2021 VAT Rates']);
      deq(changeSets.map(({ migration: _migration, ...changeSet }) => changeSet), changeLog);
    });

    it('should leave the migration file out of the change log', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);

      const [served] = await (await filby.fetchProjections(new Request('http://localhost/changelog?projection=VAT%20Rates&version=1'))).json();
      eq('migration' in served, false);
      const [changeSet] = await filby.getChangeLog(await filby.getProjection('VAT Rates', 1));
      eq('migration' in changeSet, false);
    });

    it('should respond with 404 for the change sets of a projection that does not exist', async () => {
      const response = await get('/projections/VAT%20Rates/v1/change-sets');
      eq(response.status, 404);
      deq(await response.json(), { error: "Projection 'VAT Rates v1' does not exist" });
    });

    it('should respond with 410 for the change sets of a dropped projection', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1, DROP_PROJECTION);

      const response = await get('/projections/VAT%20Rates/v1/change-sets');
      eq(response.status, 410);
      deq(await response.json(), { error: "Projection 'VAT Rates v1' was dropped" });
    });
  });

  describe('OpenAPI', () => {

    it('should serve a document that validates against the OpenAPI 3.1 schema', async () => {
      const response = await get('/admin/openapi.json', { basePath: '/admin', info: { title: 'Model', version: '2.0.0' } });
      eq(response.status, 200);
      const document = await response.json();
      deq(document.info, { title: 'Model', version: '2.0.0' });
      deq(document.servers, [{ url: '/admin' }]);
      deq(Object.keys(document.paths), ['/projections', '/projections/{name}/v{version}', '/projections/{name}/v{version}/change-sets', '/entities', '/entities/{name}/v{version}', '/entities/{name}/v{version}/change-sets', '/entities/{name}/v{version}/aggregate', '/entities/{name}/v{version}/delta', '/entities/{name}/v{version}/preprocess/questions', '/entities/{name}/v{version}/preprocess', '/enums', '/enums/{name}', '/hooks', '/hooks/{name}', '/hooks/{name}/status', '/status', '/migrations', '/instances']);
      const { valid, errors } = await new Validator().validate(document);
      deq(errors, undefined);
      eq(valid, true);
    });

    it('should give each operation its own id and define every schema it refers to', async () => {
      const document = await (await get('/openapi.json')).json();

      const operationIds = Object.values(document.paths).flatMap((route) => Object.values(route)).map((operation) => operation.operationId);
      deq(operationIds, [...new Set(operationIds)]);

      const references = new Set(JSON.stringify(document).match(/(?<=#\/components\/schemas\/)\w+/g));
      deq([...references].filter((name) => !document.components.schemas[name]), []);
    });

    it('should describe the responses of the projection routes', async (t) => {
      const lookup = { park: { entity: 'park@1', on: { code: 'park_code' }, fields: [{ field: 'code', as: 'reference' }] } };
      const parameters = { code: { field: 'code' }, park: { field: 'seasons.park_code' }, end: { field: 'seasons.end', match: 'range' } };
      const projection = transform(transform(ADD_NESTED_PROJECTION).set('0.parameters', parameters)).set('0.nest.seasons.lookup', lookup);
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION, ADD_PARK_ENTITIES, transform(projection).set('0.fields', [{ field: 'name', as: 'title' }]));

      const document = await (await get('/openapi.json')).json();
      const ajv = new Ajv({ strict: false });
      ajv.addSchema({ $id: 'declarations', ...document });
      const list = ajv.compile({ type: 'array', items: { $ref: 'declarations#/components/schemas/ProjectionSummary' } });
      const declaration = ajv.compile({ $ref: 'declarations#/components/schemas/ProjectionDeclaration' });

      const projections = await (await get('/projections')).json();
      eq(list(projections), true, JSON.stringify(list.errors));
      for (const route of ['/projections/Parks/v1', '/projections/VAT%20Rates/v1']) {
        const body = await (await get(route)).json();
        eq(declaration(body), true, JSON.stringify(declaration.errors));
      }
      eq(declaration({ ...(await (await get('/projections/Parks/v1')).json()), extra: true }), false);
    });

    it('should describe the responses of the projection change sets route', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_2);
      await applyLater(t.name, ADD_CHANGE_SET_1);

      const document = await (await get('/openapi.json')).json();
      deq(Object.keys(document.paths['/projections/{name}/v{version}/change-sets'].get.responses), ['200', '400', '404', '410']);
      const ajv = new Ajv({ strict: false });
      addFormats(ajv);
      ajv.addSchema({ $id: 'declarations', ...document });
      const list = ajv.compile({ type: 'array', items: { $ref: 'declarations#/components/schemas/ProjectionChangeSet' } });

      const changeSets = await (await get('/projections/VAT%20Rates/v1/change-sets')).json();
      deq(changeSets.map(({ reissuedFrom }) => reissuedFrom !== undefined), [false, true]);
      eq(list(changeSets), true, JSON.stringify(list.errors));
      eq(list([{ ...changeSets[0], migration: null }]), true, JSON.stringify(list.errors));
      eq(list([{ ...changeSets[0], migration: { name: '0002.parks.yaml', url: 'https://github.com/acme/refdata/blob/main/migrations/0002.parks.yaml' } }]), true, JSON.stringify(list.errors));
      eq(list([{ ...changeSets[0], migration: '0002.parks.yaml' }]), false);
      eq(list([{ ...changeSets[0], migration: { name: '0002.parks.yaml' } }]), false);
      eq(list([{ ...changeSets[0], migration: { name: '0002.parks.yaml', url: null, directory: 'migrations' } }]), false);
      eq(list([{ ...changeSets[0], extra: true }]), false);
    });
  });

  describe('Entities', () => {

    const ADD_PARK_SEASON = `
- operation: ADD_ENUM
  name: Customer Type
  values:
    - Guest
    - Owner

- operation: ADD_ENTITY
  name: Park Season
  fields:
    Park Code: TEXT
    Customer Type: Customer Type
    Current Season Start:
      type: DATE
      nullable: false
    Current Season End:
      type: DATE
      nullable: false
    Next Season Start: DATE
    Next Season End: DATE
    Customer Types: Customer Type[]
  key:
    - Park Code
    - Customer Type
  checks:
    season_order: (current_season_start < current_season_end)
    next_season_order: (next_season_start < next_season_end)
`;

    const ADD_PARK_V2 = transform(transform(ADD_PARK_ENTITIES.split('\n\n')[0]).set('0.version', 2)).set('0.description', 'Parks with regions');

    it('should list the entities by name then version', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_PARK_V2);

      const response = await get('/entities');
      eq(response.status, 200);
      deq(await response.json(), [
        { name: 'park', version: 1, description: null },
        { name: 'park', version: 2, description: 'Parks with regions' },
        { name: 'rate', version: 1, description: null },
        { name: 'season', version: 1, description: null },
      ]);
    });

    it('should describe an entity with its keys, nullable fields, enum fields and checks', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_SEASON);

      const response = await get('/entities/Park%20Season/v1');
      eq(response.status, 200);
      deq(await response.json(), {
        name: 'Park Season',
        version: 1,
        description: null,
        fields: [
          { name: 'park_code', declaredName: 'Park Code', type: 'TEXT', json: null, key: true, nullable: false, since: null },
          { name: 'customer_type', declaredName: 'Customer Type', type: 'customer_type', json: null, key: true, nullable: false, since: null },
          { name: 'current_season_start', declaredName: 'Current Season Start', type: 'DATE', json: null, key: false, nullable: false, since: null },
          { name: 'current_season_end', declaredName: 'Current Season End', type: 'DATE', json: null, key: false, nullable: false, since: null },
          { name: 'next_season_start', declaredName: 'Next Season Start', type: 'DATE', json: null, key: false, nullable: true, since: null },
          { name: 'next_season_end', declaredName: 'Next Season End', type: 'DATE', json: null, key: false, nullable: true, since: null },
          { name: 'customer_types', declaredName: 'Customer Types', type: 'customer_type[]', json: null, key: false, nullable: true, since: null },
        ],
        checks: [
          { name: 'next_season_order', expression: '(next_season_start < next_season_end)' },
          { name: 'season_order', expression: '(current_season_start < current_season_end)' },
        ],
        references: [],
        referencedBy: [],
        projections: [],
      });
    });

    it('should describe an enum field by the name of the enum it uses', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_SEASON);
      const { rows: [{ name }] } = await filby.withTransaction((tx) => tx.query("SELECT DISTINCT name FROM fby_enum WHERE given_name = 'Customer Type'"));

      const { fields } = await (await get('/entities/Park%20Season/v1')).json();
      eq(fields.find((field) => field.name === 'customer_type').type, name);
      eq(fields.find((field) => field.name === 'customer_types').type, `${name}[]`);
    });

    it('should describe an entity with no dependent projections or checks', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY);

      const response = await get('/entities/VAT%20Rate/v1');
      eq(response.status, 200);
      deq(await response.json(), {
        name: 'VAT Rate',
        version: 1,
        description: null,
        fields: [
          { name: 'type', declaredName: 'type', type: 'TEXT', json: null, key: true, nullable: false, since: null },
          { name: 'rate', declaredName: 'rate', type: 'NUMERIC', json: 'string', key: false, nullable: true, since: null },
        ],
        checks: [],
        references: [],
        referencedBy: [],
        projections: [],
      });
    });

    it('should list the live projections that read the entity by name then version', async (t) => {
      const seasons = transform(ADD_ROOT_PROJECTION).set('0', { operation: 'ADD_PROJECTION', name: 'Seasons', version: 1, root: 'season@1' });
      const dropParks = transform(DROP_PROJECTION).set('0.name', 'Parks');
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, seasons, ADD_NESTED_PROJECTION, transform(ADD_NESTED_PROJECTION).set('0.version', 2), dropParks);

      deq((await (await get('/entities/season/v1')).json()).projections, [
        { name: 'Parks', version: 2 },
        { name: 'Seasons', version: 1 },
      ]);
      deq((await (await get('/entities/park/v1')).json()).projections, [
        { name: 'Parks', version: 2 },
      ]);
    });

    it('should list the custom SQL projections that depend on the entity', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION);

      deq((await (await get('/entities/VAT%20Rate/v1')).json()).projections, [{ name: 'VAT Rates', version: 1 }]);
    });

    it('should respond with JSON that caches must revalidate', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY);

      for (const route of ['/entities', '/entities/VAT%20Rate/v1']) {
        const response = await get(route);
        eq(response.headers.get('Content-Type'), 'application/json', route);
        eq(response.headers.get('Cache-Control'), 'no-cache', route);
      }
    });

    it('should respond with 404 for an entity that does not exist', async () => {
      const response = await get('/entities/VAT%20Rate/v1');
      eq(response.status, 404);
      deq(await response.json(), { error: "Entity 'VAT Rate v1' does not exist" });
    });

    it('should respond with 404 for a dropped entity', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, DROP_ENTITY);

      const response = await get('/entities/VAT%20Rate/v1');
      eq(response.status, 404);
      deq(await response.json(), { error: "Entity 'VAT Rate v1' does not exist" });
    });

    it('should respond with 400 for an entity name that cannot be decoded', async () => {
      const response = await get('/entities/VAT%E0%A4%A/v1');
      eq(response.status, 400);
      deq(await response.json(), { error: "Malformed entity name 'VAT%E0%A4%A'" });
    });

    it('should respond with 400 for a version PostgreSQL rejects', async () => {
      const response = await get('/entities/VAT%20Rate/v99999999999');
      eq(response.status, 400);
      deq(await response.json(), { error: 'value "99999999999" is out of range for type integer' });
    });

    it('should describe the responses of the entity routes', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_SEASON, ADD_PARK_ENTITIES, ADD_NESTED_PROJECTION, ADD_PARK_V2);

      const document = await (await get('/openapi.json')).json();
      const ajv = new Ajv({ strict: false });
      ajv.addSchema({ $id: 'declarations', ...document });
      const list = ajv.compile({ type: 'array', items: { $ref: 'declarations#/components/schemas/EntitySummary' } });
      const declaration = ajv.compile({ $ref: 'declarations#/components/schemas/EntityDeclaration' });

      const entities = await (await get('/entities')).json();
      eq(list(entities), true, JSON.stringify(list.errors));
      for (const route of ['/entities/Park%20Season/v1', '/entities/park/v1', '/entities/park/v2', '/entities/rate/v1']) {
        const body = await (await get(route)).json();
        eq(declaration(body), true, JSON.stringify(declaration.errors));
      }
      eq(declaration({ ...(await (await get('/entities/park/v1')).json()), extra: true }), false);
    });
  });

  describe('Enums', () => {

    const ADD_CHANGE_SET_1 = loadYaml('ADD_CHANGE_SET_1');
    const ADD_CHANGE_SET_2 = loadYaml('ADD_CHANGE_SET_2');

    const ADD_ENUMS = `
- operation: ADD_ENUM
  name: Customer Type
  values:
    - Guest
    - Owner
- operation: ADD_ENUM
  name: amenity_category
  values:
    - Outdoor
    - Indoor`;

    const ALTER_CUSTOMER_TYPE = `
- operation: ALTER_ENUM
  name: Customer Type
  add:
    - Staff
    - Contractor`;

    const CREATE_CUSTOMER_TYPE = "CREATE TYPE customer_type AS ENUM ('Guest', 'Owner'); ALTER TYPE customer_type ADD VALUE 'Visitor' BEFORE 'Owner';";

    const CUSTOMER_TYPE = { name: 'customer_type', declaredName: 'Customer Type', values: [{ value: 'Guest', since: null }, { value: 'Owner', since: null }] };
    const AMENITY_CATEGORY = { name: 'amenity_category', declaredName: 'amenity_category', values: [{ value: 'Outdoor', since: null }, { value: 'Indoor', since: null }] };

    it('should list every enum by name with its values in declared order', async (t) => {
      await filby.applyYaml(t.name, ADD_ENUMS);

      const response = await get('/enums');
      eq(response.status, 200);
      eq(response.headers.get('Cache-Control'), 'no-cache');
      deq(await response.json(), [AMENITY_CATEGORY, CUSTOMER_TYPE]);
    });

    it('should list no enums when none are declared', async () => {
      deq(await (await get('/enums')).json(), []);
    });

    it('should describe an enum by its canonical name', async (t) => {
      await filby.applyYaml(t.name, ADD_ENUMS);

      const response = await get('/enums/customer_type');
      eq(response.status, 200);
      eq(response.headers.get('Cache-Control'), 'no-cache');
      deq(await response.json(), CUSTOMER_TYPE);
    });

    it('should give the name an enum was declared with beside its canonical name', async (t) => {
      await filby.applyYaml(t.name, ADD_ENUMS);

      const { name, declaredName } = await (await get('/enums/customer_type')).json();
      deq({ name, declaredName }, { name: 'customer_type', declaredName: 'Customer Type' });
      deq((await (await get('/enums')).json()).map((declaration) => declaration.declaredName), ['amenity_category', 'Customer Type']);
    });

    it('should give the canonical name as the declared name of an enum that has none recorded', async (t) => {
      await filby.applyYaml(t.name, ADD_ENUMS);
      await filby.withTransaction((tx) => tx.query("UPDATE fby_enum SET given_name = NULL WHERE name = 'customer_type'"));

      const expected = { ...CUSTOMER_TYPE, declaredName: 'customer_type' };
      deq(await (await get('/enums/customer_type')).json(), expected);
      deq((await (await get('/enums')).json())[1], expected);
    });

    it('should use the canonical name that an entity field of the enum type has', async (t) => {
      await filby.applyYaml(t.name, ADD_ENUMS, `
- operation: ADD_ENTITY
  name: Season
  fields:
    Park Code: TEXT
    Customer Type: Customer Type
  key:
    - Park Code
    - Customer Type`);

      const { rows: [{ type }] } = await filby.withTransaction((tx) => tx.query("SELECT type FROM fby_entity_field WHERE name = 'customer_type'"));
      eq((await (await get(`/enums/${type}`)).json()).name, type);
    });

    it('should list the values in declared order after ALTER_ENUM', async (t) => {
      await filby.applyYaml(t.name, ADD_ENUMS, ALTER_CUSTOMER_TYPE);

      const expected = ['Guest', 'Owner', 'Staff', 'Contractor'];
      deq((await (await get('/enums/customer_type')).json()).values.map(({ value }) => value), expected);
      deq((await (await get('/enums')).json())[1].values.map(({ value }) => value), expected);
    });

    it('should give each value that ALTER_ENUM added the first change set id allocated after it', async (t) => {
      await filby.applyYaml(t.name, ADD_ENUMS, ADD_ENTITY, ADD_CHANGE_SET_1, ALTER_CUSTOMER_TYPE, ADD_CHANGE_SET_2);
      const { rows: [{ id: since }] } = await filby.withTransaction((tx) => tx.query("SELECT id FROM fby_change_set WHERE description = '2021 VAT Rates'"));

      const expected = { ...CUSTOMER_TYPE, values: [...CUSTOMER_TYPE.values, { value: 'Staff', since }, { value: 'Contractor', since }] };
      deq(await (await get('/enums/customer_type')).json(), expected);
      deq((await (await get('/enums')).json())[1], expected);
    });

    it('should serve every value of an enum that Filby did not declare, in the order PostgreSQL gives them, after ALTER_ENUM', async (t) => {
      await filby.withTransaction((tx) => tx.query(CREATE_CUSTOMER_TYPE));
      await filby.applyYaml(t.name, ALTER_CUSTOMER_TYPE, ADD_ENTITY, ADD_CHANGE_SET_1);
      const { rows: [{ id: since }] } = await filby.withTransaction((tx) => tx.query("SELECT id FROM fby_change_set WHERE description = '2020 VAT Rates'"));

      const expected = { name: 'customer_type', declaredName: 'customer_type', values: [{ value: 'Guest', since: null }, { value: 'Visitor', since: null }, { value: 'Owner', since: null }, { value: 'Staff', since }, { value: 'Contractor', since }] };
      deq(await (await get('/enums/customer_type')).json(), expected);
      deq(await (await get('/enums')).json(), [expected]);
    });

    it('should serve the values of an enum that Filby did not declare once, after ALTER_ENUM alters it twice', async (t) => {
      await filby.withTransaction((tx) => tx.query(CREATE_CUSTOMER_TYPE));
      await filby.applyYaml(t.name, transform(ALTER_CUSTOMER_TYPE).set('0.add', ['Staff']), transform(ALTER_CUSTOMER_TYPE).set('0.add', ['Contractor']));

      deq((await (await get('/enums/customer_type')).json()).values.map(({ value }) => value), ['Guest', 'Visitor', 'Owner', 'Staff', 'Contractor']);
    });

    it('should respond with 404 for an enum named as declared rather than canonically', async (t) => {
      await filby.applyYaml(t.name, ADD_ENUMS);

      const response = await get('/enums/Customer%20Type');
      eq(response.status, 404);
      deq(await response.json(), { error: "Enum 'Customer Type' does not exist" });
    });

    it('should respond with 404 for an enum that does not exist', async () => {
      const response = await get('/enums/wombat');
      eq(response.status, 404);
      deq(await response.json(), { error: "Enum 'wombat' does not exist" });
    });

    it('should respond with 404 for a dropped enum', async (t) => {
      await filby.applyYaml(t.name, ADD_ENUMS, `
- operation: DROP_ENUM
  name: Customer Type`);

      eq((await get('/enums/customer_type')).status, 404);
      deq(await (await get('/enums')).json(), [AMENITY_CATEGORY]);
    });

    it('should respond with 400 for an enum name that cannot be decoded', async () => {
      const response = await get('/enums/%E0%A4%A');
      eq(response.status, 400);
      deq(await response.json(), { error: "Malformed enum name '%E0%A4%A'" });
    });

    it('should describe the responses of the enum routes', async (t) => {
      await filby.applyYaml(t.name, ADD_ENUMS, ALTER_CUSTOMER_TYPE);

      const document = await (await get('/openapi.json')).json();
      deq(document.paths['/enums'].get.operationId, 'listEnumDeclarations');
      deq(document.paths['/enums/{name}'].get.operationId, 'getEnumDeclaration');
      const ajv = new Ajv({ strict: false });
      ajv.addSchema({ $id: 'declarations', ...document });
      const list = ajv.compile({ type: 'array', items: { $ref: 'declarations#/components/schemas/EnumDeclaration' } });
      const declaration = ajv.compile({ $ref: 'declarations#/components/schemas/EnumDeclaration' });

      const enums = await (await get('/enums')).json();
      eq(list(enums), true, JSON.stringify(list.errors));
      eq(declaration(await (await get('/enums/customer_type')).json()), true, JSON.stringify(declaration.errors));
      eq(declaration({ ...CUSTOMER_TYPE, extra: true }), false);
      eq(declaration({ ...CUSTOMER_TYPE, values: [{ value: 'Guest', since: null, extra: true }] }), false);
    });
  });

  describe('Hooks', () => {

    const ADD_HOOK_ADD_PROJECTION = loadYaml('ADD_HOOK_ADD_PROJECTION');
    const ADD_HOOK_DROP_PROJECTION = loadYaml('ADD_HOOK_DROP_PROJECTION');
    const ADD_HOOK_CHANGE_SET_GENERAL = loadYaml('ADD_HOOK_CHANGE_SET_GENERAL');
    const ADD_HOOK_CHANGE_SET_PROJECTION = loadYaml('ADD_HOOK_CHANGE_SET_PROJECTION');
    const ADD_HOOK_COMMENCE_CHANGE_SET = YAML.stringify([{
      operation: 'ADD_HOOK',
      name: 'sns/commence-change-set/vat-rates-v1',
      description: 'Publishes the current VAT rates',
      event: 'COMMENCE_CHANGE_SET',
      projection: 'VAT Rates@1',
    }]);

    it('should list the hooks by name', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_HOOK_DROP_PROJECTION, ADD_HOOK_COMMENCE_CHANGE_SET, ADD_HOOK_CHANGE_SET_PROJECTION, ADD_HOOK_ADD_PROJECTION, ADD_HOOK_CHANGE_SET_GENERAL);

      const response = await get('/hooks');
      eq(response.status, 200);
      deq(await response.json(), [
        { name: 'sns/add-change-set/*', description: null, event: 'ADD_CHANGE_SET', projection: null },
        { name: 'sns/add-change-set/vat-rates-v1', description: null, event: 'ADD_CHANGE_SET', projection: { name: 'VAT Rates', version: 1 } },
        { name: 'sns/add-projection', description: null, event: 'ADD_PROJECTION', projection: null },
        { name: 'sns/commence-change-set/vat-rates-v1', description: 'Publishes the current VAT rates', event: 'COMMENCE_CHANGE_SET', projection: { name: 'VAT Rates', version: 1 } },
        { name: 'sns/drop-projection', description: null, event: 'DROP_PROJECTION', projection: null },
      ]);
    });

    it('should list no hooks when none are declared', async () => {
      deq(await (await get('/hooks')).json(), []);
    });

    it('should describe a hook on one projection by its URL-encoded name', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_HOOK_COMMENCE_CHANGE_SET);

      const response = await get('/hooks/sns%2Fcommence-change-set%2Fvat-rates-v1');
      eq(response.status, 200);
      deq(await response.json(), {
        name: 'sns/commence-change-set/vat-rates-v1',
        description: 'Publishes the current VAT rates',
        event: 'COMMENCE_CHANGE_SET',
        projection: { name: 'VAT Rates', version: 1 },
      });
    });

    it('should describe a hook on every projection', async (t) => {
      await filby.applyYaml(t.name, ADD_HOOK_CHANGE_SET_GENERAL);

      const response = await get('/hooks/sns%2Fadd-change-set%2F*');
      eq(response.status, 200);
      deq(await response.json(), { name: 'sns/add-change-set/*', description: null, event: 'ADD_CHANGE_SET', projection: null });
    });

    it('should respond with JSON that caches must revalidate', async (t) => {
      await filby.applyYaml(t.name, ADD_HOOK_CHANGE_SET_GENERAL);

      for (const route of ['/hooks', '/hooks/sns%2Fadd-change-set%2F*']) {
        const response = await get(route);
        eq(response.headers.get('Content-Type'), 'application/json', route);
        eq(response.headers.get('Cache-Control'), 'no-cache', route);
      }
    });

    it('should respond with 404 for a hook that does not exist', async () => {
      const response = await get('/hooks/sns%2Fadd-change-set%2F*');
      eq(response.status, 404);
      deq(await response.json(), { error: "Hook 'sns/add-change-set/*' does not exist" });
    });

    it('should respond with 404 for a hook that was dropped', async (t) => {
      await filby.applyYaml(t.name, ADD_HOOK_CHANGE_SET_GENERAL, loadYaml('DROP_HOOK_ADD_CHANGE_SET_GENERAL'));

      eq((await get('/hooks/sns%2Fadd-change-set%2F*')).status, 404);
      deq(await (await get('/hooks')).json(), []);
    });

    it('should leave out the hooks of a dropped projection', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_HOOK_CHANGE_SET_PROJECTION, ADD_HOOK_COMMENCE_CHANGE_SET, ADD_HOOK_CHANGE_SET_GENERAL, DROP_PROJECTION);

      deq((await (await get('/hooks')).json()).map(({ name }) => name), ['sns/add-change-set/*']);
      const response = await get('/hooks/sns%2Fadd-change-set%2Fvat-rates-v1');
      eq(response.status, 404);
      deq(await response.json(), { error: "Hook 'sns/add-change-set/vat-rates-v1' does not exist" });
    });

    it('should respond with 400 for a hook name that cannot be decoded', async () => {
      const response = await get('/hooks/sns%E0%A4%A');
      eq(response.status, 400);
      deq(await response.json(), { error: "Malformed hook name 'sns%E0%A4%A'" });
    });

    it('should respond with 404 for a hook name whose slashes are not encoded', async (t) => {
      await filby.applyYaml(t.name, ADD_HOOK_CHANGE_SET_GENERAL);

      eq((await get('/hooks/sns/add-change-set/*')).status, 404);
    });

    it('should describe the responses of the hook routes', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_HOOK_COMMENCE_CHANGE_SET, ADD_HOOK_CHANGE_SET_GENERAL);

      const document = await (await get('/openapi.json')).json();
      deq(Object.keys(document.paths['/hooks/{name}'].get.responses), ['200', '400', '404']);
      const ajv = new Ajv({ strict: false });
      ajv.addSchema({ $id: 'declarations', ...document });
      const list = ajv.compile({ type: 'array', items: { $ref: 'declarations#/components/schemas/HookDeclaration' } });
      const declaration = ajv.compile({ $ref: 'declarations#/components/schemas/HookDeclaration' });

      const hooks = await (await get('/hooks')).json();
      eq(hooks.length, 2);
      eq(list(hooks), true, JSON.stringify(list.errors));
      for (const route of ['/hooks/sns%2Fcommence-change-set%2Fvat-rates-v1', '/hooks/sns%2Fadd-change-set%2F*']) {
        const body = await (await get(route)).json();
        eq(declaration(body), true, JSON.stringify(declaration.errors));
      }
      eq(declaration({ ...hooks[0], extra: true }), false);
    });
  });

  async function get(route, options) {
    return filby.fetchAdmin(new Request(`http://localhost${route}`), options);
  }

  async function applyLater(name, script) {
    const slug = name.replace(/ /g, '-').toLowerCase();
    await fs.promises.rm(path.join(import.meta.dirname, 'migrations', `001.${slug}.yaml`), { force: true });
    await fs.promises.writeFile(path.join(import.meta.dirname, 'migrations', `002.${slug}.yaml`), script, { encoding: 'utf-8' });
    return filby.init();
  }

  function transform(source) {
    const json = YAML.parse(source);
    return {
      set: (...args) => YAML.stringify(op.set(json, ...args)),
      del: (...args) => YAML.stringify(op.del(json, ...args)),
    };
  }
});

function loadYaml(filename) {
  return fs.readFileSync(path.join(import.meta.dirname, 'dsl', 'snippets', `${filename}.yaml`), { encoding: 'utf-8' });
}
