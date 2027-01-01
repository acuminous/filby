import fs from 'node:fs';
import path from 'node:path';
import { ok, strictEqual as eq, deepEqual as deq, deepStrictEqual, match, rejects } from 'node:assert';
import { describe, it, before, beforeEach, after } from 'node:test';
import YAML from 'yaml';
import op from 'object-path-immutable';
import { Validator } from '@seriousme/openapi-schema-validator';
import Ajv from 'ajv/dist/2020.js';
import ajvFormats from 'ajv-formats';

import TestFilby from './TestFilby.js';
import { until } from './until.js';

const config = {
  nukeCustomObjects: async (tx) => {
    await tx.query('DROP FUNCTION IF EXISTS get_vat_rates_v1');
    await tx.query('DROP FUNCTION IF EXISTS get_vat_rates_v2');
    await tx.query('DROP FUNCTION IF EXISTS get_parks_v1');
    await tx.query('DROP FUNCTION IF EXISTS get_seasons_v1');
    await tx.query('DROP TABLE IF EXISTS park_v1');
    await tx.query('DROP FUNCTION IF EXISTS get_park_v1_aggregate');
    await tx.query('DROP TABLE IF EXISTS season_v1');
    await tx.query('DROP FUNCTION IF EXISTS get_season_v1_aggregate');
    await tx.query('DROP TABLE IF EXISTS rate_v1');
    await tx.query('DROP FUNCTION IF EXISTS get_rate_v1_aggregate');
    await tx.query('DROP TABLE IF EXISTS vat_rate_v1');
    await tx.query('DROP FUNCTION IF EXISTS get_vat_rate_v1_aggregate');
    await tx.query('DROP FUNCTION IF EXISTS get_samples_v1');
    await tx.query('DROP TABLE IF EXISTS sample_v1');
    await tx.query('DROP FUNCTION IF EXISTS get_sample_v1_aggregate');
    await tx.query('DROP TYPE IF EXISTS vat_tax_rate');
  },
};

const ADD_ENTITY = loadYaml('ADD_ENTITY');
const ADD_PROJECTION = loadYaml('ADD_PROJECTION');
const ADD_ROOT_PROJECTION = loadYaml('ADD_ROOT_PROJECTION');
const ADD_CHANGE_SET_1 = loadYaml('ADD_CHANGE_SET_1');
const ADD_CHANGE_SET_2 = loadYaml('ADD_CHANGE_SET_2');
const ADD_PARK_ENTITIES = loadYaml('ADD_PARK_ENTITIES');
const ADD_NESTED_PROJECTION = loadYaml('ADD_NESTED_PROJECTION');
const ADD_PARK_CHANGE_SET = loadYaml('ADD_PARK_CHANGE_SET');
const ADD_ENUM = loadYaml('ADD_ENUM');
const ADD_SAMPLE_ENTITY = loadYaml('ADD_SAMPLE_ENTITY');
const ADD_SAMPLE_PROJECTION = loadYaml('ADD_SAMPLE_PROJECTION');
const ADD_SAMPLE_CHANGE_SET = loadYaml('ADD_SAMPLE_CHANGE_SET');
const DROP_PROJECTION = loadYaml('DROP_PROJECTION');
const ADD_JSON_ENTITIES = loadYaml('ADD_JSON_ENTITIES');
const ADD_JSON_PROJECTION = loadYaml('ADD_JSON_PROJECTION');
const ADD_JSON_CHANGE_SET = loadYaml('ADD_JSON_CHANGE_SET');

const RFC_1123 = /^(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{4} \d{2}:\d{2}:\d{2} GMT$/;

describe('HTTP', () => {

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

    it('should respond with 405 for a method other than GET on a known path', async () => {
      const response = await filby.fetchProjections(new Request('http://localhost/changelog?projection=VAT%20Rates&version=1', { method: 'POST' }));
      eq(response.status, 405);
      eq(response.headers.get('Allow'), 'GET, HEAD');
      eq(response.headers.get('Cache-Control'), 'no-cache');
      deq(await response.json(), { error: 'Method POST is not allowed' });
    });

    it('should serve routes relative to the base path', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);
      const changeSetId = await getChangeSetId('2020 VAT Rates');

      const redirect = await get('/api/projections/VAT%20Rates/v1', { basePath: '/api' });
      eq(redirect.status, 307);
      eq(redirect.headers.get('Location'), `/api/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}`);

      const changelog = await get('/api/changelog?projection=VAT%20Rates&version=1', { basePath: '/api' });
      eq(changelog.status, 200);

      const projections = await get('/api/projections', { basePath: '/api' });
      eq(projections.status, 200);
    });

    it('should serve routes relative to a base path with a trailing slash', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);
      const changeSetId = await getChangeSetId('2020 VAT Rates');

      const projections = await get('/api/projections', { basePath: '/api/' });
      eq(projections.status, 200);

      const redirect = await get('/api/projections/VAT%20Rates/v1', { basePath: '/api/' });
      eq(redirect.status, 307);
      eq(redirect.headers.get('Location'), `/api/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}`);

      const changelog = await get('/api/changelog?projection=VAT%20Rates&version=1', { basePath: '/api/' });
      eq(changelog.status, 200);
    });

    it('should respond with 404 for a path outside the base path', async () => {
      const response = await get('/changelog?projection=VAT%20Rates&version=1', { basePath: '/api' });
      eq(response.status, 404);
    });

    it('should respond with JSON', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);

      const response = await get('/changelog?projection=VAT%20Rates&version=1');
      eq(response.headers.get('Content-Type'), 'application/json');
    });

    it('should respond with errors that caches must revalidate', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, DROP_PROJECTION);

      const errors = [
        [400, '/changelog?version=1'],
        [404, '/wombats'],
        [404, '/changelog?projection=VAT%20Rates&version=2'],
        [410, '/changelog?projection=VAT%20Rates&version=1'],
      ];
      for (const [status, route] of errors) {
        const response = await get(route);
        eq(response.status, status, route);
        eq(response.headers.get('Cache-Control'), 'no-cache', route);
      }
    });

    it('should respond with an error the database raised that caches must revalidate', async () => {
      const response = await get('/changelog?projection=VAT%20Rates&version=99999999999');
      eq(response.status, 400);
      deq(await response.json(), { error: 'value "99999999999" is out of range for type integer' });
      eq(response.headers.get('Cache-Control'), 'no-cache');
    });
  });

  describe('Projection List', () => {

    it('should respond with an empty list when there are no projections', async () => {
      const response = await get('/projections');
      eq(response.status, 200);
      eq(response.headers.get('Content-Type'), 'application/json');
      deq(await response.json(), []);
    });

    it('should list the projections in name and version order', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_ROOT_PROJECTION).set('0.description', 'Rates of VAT'), transform(ADD_PROJECTION).set('0.version', 2), ADD_PARK_ENTITIES, ADD_NESTED_PROJECTION);

      const response = await get('/projections');
      eq(response.status, 200);
      deq(await response.json(), [
        { name: 'Parks', version: 1, description: null },
        { name: 'VAT Rates', version: 1, description: 'Rates of VAT' },
        { name: 'VAT Rates', version: 2, description: null },
      ]);
    });

    it('should leave out dropped projections', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, transform(ADD_PROJECTION).set('0.version', 2), DROP_PROJECTION);

      const response = await get('/projections');
      deq(await response.json(), [{ name: 'VAT Rates', version: 2, description: null }]);
    });

    it('should respond with a list that caches must revalidate', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION);

      const response = await get('/projections');
      eq(response.headers.get('Cache-Control'), 'no-cache');
      eq(response.headers.get('ETag'), null);
      eq(response.headers.get('Last-Modified'), null);
    });

    it('should respond with 405 for a method other than GET', async () => {
      const response = await filby.fetchProjections(new Request('http://localhost/projections', { method: 'POST' }));
      eq(response.status, 405);
      eq(response.headers.get('Allow'), 'GET, HEAD');
      deq(await response.json(), { error: 'Method POST is not allowed' });
    });
  });

  describe('Changelog', () => {

    it('should respond with the change log for the projection', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1, ADD_CHANGE_SET_2);
      const projection = await filby.getProjection('VAT Rates', 1);
      const [first, second] = await filby.getChangeLog(projection);

      const response = await get('/changelog?projection=VAT%20Rates&version=1');
      eq(response.status, 200);
      const changelog = await response.json();
      eq(changelog.length, 2);
      deq(changelog[0], { id: first.id, effective: '2020-04-05T00:00:00.000Z', description: '2020 VAT Rates', lastModified: first.lastModified.toISOString(), entityTag: first.entityTag });
      deq(changelog[1], { id: second.id, effective: '2021-04-05T00:00:00.000Z', description: '2021 VAT Rates', lastModified: second.lastModified.toISOString(), entityTag: second.entityTag });
    });

    it('should set caching headers from the latest change set', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1, ADD_CHANGE_SET_2);
      const projection = await filby.getProjection('VAT Rates', 1);
      const [, second] = await filby.getChangeLog(projection);

      const response = await get('/changelog?projection=VAT%20Rates&version=1');
      eq(response.headers.get('ETag'), `"${second.entityTag}"`);
      eq(response.headers.get('Last-Modified'), second.lastModified.toUTCString());
      match(response.headers.get('Last-Modified'), RFC_1123);
      eq(response.headers.get('Cache-Control'), 'no-cache');
    });

    it('should list change sets since a change set id', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1, ADD_CHANGE_SET_2);
      const projection = await filby.getProjection('VAT Rates', 1);
      const [first, second] = await filby.getChangeLog(projection);

      const response = await get(`/changelog?projection=VAT%20Rates&version=1&since=${first.id}`);
      eq(response.status, 200);
      deq((await response.json()).map(({ id }) => id), [second.id]);
      eq(response.headers.get('ETag'), `"${second.entityTag}"`);
    });

    it('should respond with an empty change log when there is nothing since the change set id', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);
      const changeSetId = await getChangeSetId('2020 VAT Rates');

      const response = await get(`/changelog?projection=VAT%20Rates&version=1&since=${changeSetId}`);
      eq(response.status, 200);
      deq(await response.json(), []);
      eq(response.headers.get('ETag'), null);
      eq(response.headers.get('Last-Modified'), null);
    });

    it('should respond with an empty change log when the projection has no change sets', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION);

      const response = await get('/changelog?projection=VAT%20Rates&version=1');
      eq(response.status, 200);
      deq(await response.json(), []);
      eq(response.headers.get('ETag'), null);
      eq(response.headers.get('Last-Modified'), null);
      eq(response.headers.get('Cache-Control'), 'no-cache');
    });

    it('should respond with 400 when the projection is missing', async () => {
      const response = await get('/changelog?version=1');
      eq(response.status, 400);
      deq(await response.json(), { error: "Missing query parameter 'projection'" });
    });

    it('should respond with 400 when the version is missing', async () => {
      const response = await get('/changelog?projection=VAT%20Rates');
      eq(response.status, 400);
      deq(await response.json(), { error: "Missing query parameter 'version'" });
    });

    it('should respond with 400 when the version is not an integer', async () => {
      const response = await get('/changelog?projection=VAT%20Rates&version=1.1');
      eq(response.status, 400);
      deq(await response.json(), { error: "Query parameter 'version' must be an integer" });
    });

    it('should respond with 400 when a parameter is repeated', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);
      const changeSetId = await getChangeSetId('2020 VAT Rates');

      for (const [name, query] of [['projection', 'projection=VAT%20Rates&version=1&projection=VAT%20Rates'], ['version', 'projection=VAT%20Rates&version=1&version=2'], ['since', `projection=VAT%20Rates&version=1&since=${changeSetId}&since=${changeSetId}`]]) {
        const response = await get(`/changelog?${query}`);
        eq(response.status, 400, query);
        deq(await response.json(), { error: `Query parameter '${name}' must not be repeated` }, query);
      }
    });

    it('should respond with 400 when since is not an integer', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);

      const response = await get('/changelog?projection=VAT%20Rates&version=1&since=abc');
      eq(response.status, 400);
      deq(await response.json(), { error: "Query parameter 'since' must be an integer" });
    });

    it('should respond with 404 when the projection does not exist', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);

      const response = await get('/changelog?projection=VAT%20Rates&version=2');
      eq(response.status, 404);
      deq(await response.json(), { error: "Projection 'VAT Rates v2' does not exist" });
    });

    it('should respond with 410 when the projection was dropped', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1, DROP_PROJECTION);

      const response = await get('/changelog?projection=VAT%20Rates&version=1');
      eq(response.status, 410);
      deq(await response.json(), { error: "Projection 'VAT Rates v1' was dropped" });
    });
  });

  describe('Change set in force', () => {

    const nextYear = new Date().getFullYear() + 1;

    it('should respond with the current change set of the projection', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1, ADD_CHANGE_SET_2, vatRates(`${nextYear}`, 0.3));
      const projection = await filby.getProjection('VAT Rates', 1);
      const [, second] = await filby.getChangeLog(projection);

      const response = await get('/changeset?projection=VAT%20Rates&version=1');
      eq(response.status, 200);
      deq(await response.json(), { id: second.id, effective: '2021-04-05T00:00:00.000Z', description: '2021 VAT Rates', lastModified: second.lastModified.toISOString(), entityTag: second.entityTag });
    });

    it('should respond with the change set of the projection in force at a time', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1, ADD_CHANGE_SET_2);
      const first = await getChangeSetId('2020 VAT Rates');
      const second = await getChangeSetId('2021 VAT Rates');

      const times = [
        ['2020-04-05T00:00:00Z', first],
        ['2021-04-04T23:59:59.999Z', first],
        ['2021-04-05T00:00:00.000Z', second],
        ['2021-04-05T00:00Z', second],
        ['2021-04-05T00:30:00%2B01:00', first],
        ['2021-04-04T23:30:00-01:00', second],
      ];
      for (const [at, id] of times) {
        const response = await get(`/changeset?projection=VAT%20Rates&version=1&at=${at}`);
        eq(response.status, 200, at);
        eq((await response.json()).id, id, at);
      }
    });

    it('should respond with the change set that is scheduled to be in force at a time in the future', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1, vatRates(`${nextYear}`, 0.3));
      const scheduled = await getChangeSetId(`${nextYear} VAT Rates`);

      const response = await get(`/changeset?projection=VAT%20Rates&version=1&at=${nextYear}-06-01T00:00:00Z`);
      eq(response.status, 200);
      eq((await response.json()).id, scheduled);
    });

    it('should leave out the change sets of other projections when a projection is given', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_PARK_ENTITIES, ADD_NESTED_PROJECTION, ADD_CHANGE_SET_1, parkName('2021', 'Devon Cliffs'));
      const vatRatesId = await getChangeSetId('2020 VAT Rates');

      const response = await get('/changeset?projection=VAT%20Rates&version=1');
      eq(response.status, 200);
      eq((await response.json()).id, vatRatesId);
    });

    it('should respond with the newest change set in force across all projections when no projection is given', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_PARK_ENTITIES, ADD_NESTED_PROJECTION, ADD_CHANGE_SET_1, parkName('2021', 'Devon Cliffs'), vatRates(`${nextYear}`, 0.3));
      const vatRatesId = await getChangeSetId('2020 VAT Rates');
      const parksId = await getChangeSetId('2021 Parks');
      const scheduledId = await getChangeSetId(`${nextYear} VAT Rates`);

      const current = await get('/changeset');
      eq(current.status, 200);
      const parks = await filby.getChangeSet(parksId);
      deq(await current.json(), { id: parksId, effective: '2021-10-01T00:00:00.000Z', description: '2021 Parks', lastModified: parks.lastModified.toISOString(), entityTag: parks.entityTag });

      const earlier = await get('/changeset?at=2021-09-30T23:59:59Z');
      eq(earlier.status, 200);
      eq((await earlier.json()).id, vatRatesId);

      const future = await get(`/changeset?at=${nextYear}-06-01T00:00:00Z`);
      eq(future.status, 200);
      eq((await future.json()).id, scheduledId);
    });

    it('should serve two projections that are consistent with each other at one change set id after a backfill', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_PARK_ENTITIES, ADD_NESTED_PROJECTION, vatRates('2020', 0.1), parkName('2019', 'Devon Cliffs'), vatRates('2022', 0.2), parkName('2021', 'Devon Cliffs Holiday Park'), vatRates('2021', 0.15));
      const { rows } = await filby.withTransaction((tx) => tx.query('SELECT id FROM fby_change_set WHERE superseded_by IS NOT NULL'));
      const supersededIds = rows.map(({ id }) => id);
      ok(supersededIds.length > 0);

      const expected = [
        ['2019-12-01T00:00:00Z', '2019 Parks', undefined, '2019 Parks'],
        ['2020-06-01T00:00:00Z', '2020 VAT Rates', '2020 VAT Rates', '2019 Parks'],
        ['2021-06-01T00:00:00Z', '2021 VAT Rates', '2021 VAT Rates', '2019 Parks'],
        ['2021-12-01T00:00:00Z', '2021 Parks', '2021 VAT Rates', '2021 Parks'],
        ['2022-06-01T00:00:00Z', '2022 VAT Rates', '2022 VAT Rates', '2021 Parks'],
      ];
      for (const [at, description, vatRatesDescription, parksDescription] of expected) {
        const shared = await getChangeSetAt(`at=${at}`);
        eq(shared.description, description, at);
        eq(supersededIds.includes(shared.id), false, at);

        const parks = await getChangeSetAt(`projection=Parks&version=1&at=${at}`);
        eq(parks.description, parksDescription, at);
        deq(await getDocuments('Parks', shared.id), await getDocuments('Parks', parks.id), at);

        if (!vatRatesDescription) {
          eq((await get(`/changeset?projection=VAT%20Rates&version=1&at=${at}`)).status, 404, at);
          deq(await getDocuments('VAT%20Rates', shared.id), [], at);
          continue;
        }
        const vatRates = await getChangeSetAt(`projection=VAT%20Rates&version=1&at=${at}`);
        eq(vatRates.description, vatRatesDescription, at);
        deq(await getDocuments('VAT%20Rates', shared.id), await getDocuments('VAT%20Rates', vatRates.id), at);
      }

      const last = await getChangeSetAt('at=2022-06-01T00:00:00Z');
      deq(await getDocuments('VAT%20Rates', last.id), [{ type: 'standard', rate: '0.2' }]);
      deq((await getDocuments('Parks', last.id)).map(({ name }) => name), ['Devon Cliffs Holiday Park']);

      async function getChangeSetAt(query) {
        const response = await get(`/changeset?${query}`);
        eq(response.status, 200, query);
        return response.json();
      }

      async function getDocuments(name, changeSetId) {
        const response = await get(`/projections/${name}/v1?fby_change_set_id=${changeSetId}`);
        eq(response.status, 200, `${name} at ${changeSetId}`);
        return response.json();
      }
    });

    it('should set caching headers from the change set', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);
      const changeSet = await filby.getChangeSet(await getChangeSetId('2020 VAT Rates'));

      for (const query of ['', '?at=2020-06-01T00:00:00Z', '?projection=VAT%20Rates&version=1', '?projection=VAT%20Rates&version=1&at=2020-06-01T00:00:00Z']) {
        const response = await get(`/changeset${query}`);
        eq(response.headers.get('ETag'), `"${changeSet.entityTag}"`, query);
        eq(response.headers.get('Last-Modified'), changeSet.lastModified.toUTCString(), query);
        eq(response.headers.get('Cache-Control'), 'no-cache', query);
      }
    });

    it('should respond with 304 when the entity tag matches', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1, ADD_CHANGE_SET_2);
      const first = await filby.getChangeSet(await getChangeSetId('2020 VAT Rates'));
      const second = await filby.getChangeSet(await getChangeSetId('2021 VAT Rates'));
      const request = (tag) => filby.fetchProjections(new Request('http://localhost/changeset?projection=VAT%20Rates&version=1', { headers: { 'If-None-Match': `"${tag}"` } }));

      const unchanged = await request(second.entityTag);
      eq(unchanged.status, 304);
      eq(await unchanged.text(), '');
      eq(unchanged.headers.get('Cache-Control'), 'no-cache');

      const changed = await request(first.entityTag);
      eq(changed.status, 200);
      eq((await changed.json()).id, second.id);
    });

    it('should respond with 404 when no change set of the projection is in force', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_PARK_ENTITIES, ADD_NESTED_PROJECTION, parkName('2019', 'Devon Cliffs'), vatRates(`${nextYear}`, 0.3));

      const current = await get('/changeset?projection=VAT%20Rates&version=1');
      eq(current.status, 404);
      deq(await current.json(), { error: "Projection 'VAT Rates v1' has no current change set" });
      eq(current.headers.get('Cache-Control'), 'no-cache');

      const earlier = await get('/changeset?projection=VAT%20Rates&version=1&at=2020-01-01T00:00:00Z');
      eq(earlier.status, 404);
      deq(await earlier.json(), { error: "Projection 'VAT Rates v1' has no change set in force at 2020-01-01T00:00:00Z" });
    });

    it('should respond with 404 when no change set is in force across all projections', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, vatRates(`${nextYear}`, 0.3));

      const current = await get('/changeset');
      eq(current.status, 404);
      deq(await current.json(), { error: 'No change set is in force' });

      const earlier = await get('/changeset?at=2020-01-01T00:00:00Z');
      eq(earlier.status, 404);
      deq(await earlier.json(), { error: 'No change set is in force at 2020-01-01T00:00:00Z' });
    });

    it('should respond with 404 when the projection does not exist', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);

      const response = await get('/changeset?projection=VAT%20Rates&version=2');
      eq(response.status, 404);
      deq(await response.json(), { error: "Projection 'VAT Rates v2' does not exist" });
    });

    it('should respond with 410 when the projection was dropped', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1, DROP_PROJECTION);

      const response = await get('/changeset?projection=VAT%20Rates&version=1');
      eq(response.status, 410);
      deq(await response.json(), { error: "Projection 'VAT Rates v1' was dropped" });
    });

    it('should respond with 400 when the projection is given without the version', async () => {
      const response = await get('/changeset?projection=VAT%20Rates');
      eq(response.status, 400);
      deq(await response.json(), { error: "Missing query parameter 'version'" });
    });

    it('should respond with 400 when the version is given without the projection', async () => {
      const response = await get('/changeset?version=1');
      eq(response.status, 400);
      deq(await response.json(), { error: "Missing query parameter 'projection'" });
    });

    it('should respond with 400 when the version is not an integer', async () => {
      const response = await get('/changeset?projection=VAT%20Rates&version=1.1');
      eq(response.status, 400);
      deq(await response.json(), { error: "Query parameter 'version' must be an integer" });
    });

    it('should respond with 400 when a parameter is repeated', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);

      for (const [name, query] of [['projection', 'projection=VAT%20Rates&version=1&projection=VAT%20Rates'], ['version', 'projection=VAT%20Rates&version=1&version=2'], ['at', 'at=2020-06-01T00:00:00Z&at=2020-06-01T00:00:00Z']]) {
        const response = await get(`/changeset?${query}`);
        eq(response.status, 400, query);
        deq(await response.json(), { error: `Query parameter '${name}' must not be repeated` }, query);
      }
    });

    it('should respond with 400 when at is not an ISO 8601 timestamp with a time zone offset', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);

      for (const at of ['', 'yesterday', '2021-04-05', '2021-04-05T00:00:00', '2021-04-05 00:00:00Z', '2021-04-05T00:00:00+01:00', '2021-04-05T00:00:00%2B0100', '1617580800000']) {
        for (const query of [`at=${at}`, `projection=VAT%20Rates&version=1&at=${at}`]) {
          const response = await get(`/changeset?${query}`);
          eq(response.status, 400, query);
          deq(await response.json(), { error: "Query parameter 'at' must be an ISO 8601 timestamp with a time zone offset" }, query);
        }
      }
    });

    it('should respond with 400 when at is not a real time', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);

      for (const at of ['2021-02-30T00:00:00Z', '2021-13-01T00:00:00Z', '2021-04-05T25:00:00Z']) {
        const response = await get(`/changeset?projection=VAT%20Rates&version=1&at=${at}`);
        eq(response.status, 400, at);
        eq(response.headers.get('Cache-Control'), 'no-cache', at);
      }
    });
  });

  describe('Projections', () => {

    it('should redirect to the current change set', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1, ADD_CHANGE_SET_2);
      const changeSetId = await getChangeSetId('2021 VAT Rates');

      const response = await get('/projections/VAT%20Rates/v1');
      eq(response.status, 307);
      eq(response.headers.get('Location'), `/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}`);
    });

    it('should preserve the query when redirecting', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);
      const changeSetId = await getChangeSetId('2020 VAT Rates');

      const response = await get('/projections/VAT%20Rates/v1?type=standard&fby_page=2');
      eq(response.status, 307);
      eq(response.headers.get('Location'), `/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}&fby_page=2&type=standard`);
    });

    it('should redirect requests that differ in the order of their parameters to one address', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);
      const changeSetId = await getChangeSetId('2020 VAT Rates');
      const expected = `/projections/VAT%20Rates/v1?above=0.1&fby_change_set_id=${changeSetId}&fby_format=json&fby_page=2&type=standard`;

      for (const query of ['type=standard&fby_page=2&above=0.1&fby_format=json', 'fby_format=json&above=0.1&type=standard&fby_page=2', 'fby_page=2&fby_at=2020-06-01T00:00:00Z&type=standard&fby_format=json&above=0.1']) {
        const response = await get(`/projections/VAT%20Rates/v1?${query}`);
        eq(response.status, 307, query);
        eq(response.headers.get('Location'), expected, query);
      }
    });

    it('should redirect requests that differ in the order of a repeated parameter to one address', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);
      const changeSetId = await getChangeSetId('2020 VAT Rates');
      const expected = `/projections/VAT%20Rates/v1?above=0.05&fby_change_set_id=${changeSetId}&types=reduced&types=standard&types=zero`;

      for (const query of ['types=zero&above=0.05&types=standard&types=reduced', 'types=reduced&types=standard&types=zero&above=0.05', 'types=standard&types=zero&types=standard&above=0.05&types=reduced&types=zero']) {
        const response = await get(`/projections/VAT%20Rates/v1?${query}`);
        eq(response.status, 307, query);
        eq(response.headers.get('Location'), expected, query);
        eq((await get(response.headers.get('Location'))).status, 200, query);
      }
    });

    it('should respond with 400 when a Filby parameter that takes one value is repeated', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);
      const changeSetId = await getChangeSetId('2020 VAT Rates');
      const pinned = `fby_change_set_id=${changeSetId}`;

      const queries = [
        ['fby_page', 'fby_page=3&fby_page=2'],
        ['fby_page', 'fby_page=2&type=standard&fby_page=2'],
        ['fby_page_size', 'fby_page_size=1&fby_page_size=2'],
        ['fby_format', 'fby_format=json&fby_format=csv'],
        ['fby_at', 'fby_at=2020-06-01T00:00:00Z&fby_at=2020-06-01T00:00:00Z'],
        ['fby_page', `${pinned}&fby_page=3&fby_page=2`],
        ['fby_page', `${pinned}&fby_page=2&fby_page=2`],
        ['fby_page_size', `fby_page_size=1&${pinned}&fby_page_size=1`],
        ['fby_format', `${pinned}&fby_format=json&fby_format=json`],
        ['fby_at', `${pinned}&fby_at=2020-06-01T00:00:00Z&fby_at=2021-06-01T00:00:00Z`],
        ['fby_change_set_id', `${pinned}&${pinned}`],
        ['fby_change_set_id', `${pinned}&fby_change_set_id=999999`],
      ];
      for (const [name, query] of queries) {
        const response = await get(`/projections/VAT%20Rates/v1?${query}`);
        eq(response.status, 400, query);
        deq(await response.json(), { error: `Query parameter '${name}' must not be repeated` }, query);
        eq(response.headers.get('Cache-Control'), 'no-cache', query);
      }
    });

    it('should redirect a request that repeats fby_include or fby_exclude', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);
      const changeSetId = await getChangeSetId('2020 VAT Rates');

      for (const name of ['fby_include', 'fby_exclude']) {
        const response = await get(`/projections/VAT%20Rates/v1?${name}=b&${name}=a&${name}=b`);
        eq(response.status, 307, name);
        eq(response.headers.get('Location'), `/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}&${name}=a&${name}=b`, name);
      }
    });

    it('should redirect requests that differ in their encoding to one address', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);
      const changeSetId = await getChangeSetId('2020 VAT Rates');

      for (const query of ['type=zero%20rated', 'type=zero+rated', '%74ype=zero%20r%61ted']) {
        const response = await get(`/projections/VAT%20Rates/v1?${query}`);
        eq(response.status, 307, query);
        eq(response.headers.get('Location'), `/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}&type=zero+rated`, query);
      }
    });

    it('should serve a pinned request without redirecting it, whatever the order of its query', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);
      const changeSetId = await getChangeSetId('2020 VAT Rates');

      const response = await get(`/projections/VAT%20Rates/v1?type=standard&fby_format=json&fby_change_set_id=${changeSetId}`);
      eq(response.status, 200);
      deq(await response.json(), [{ type: 'standard', rate: '0.10' }]);
    });

    it('should respond with a redirect that caches must revalidate', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);

      const response = await get('/projections/VAT%20Rates/v1');
      eq(response.status, 307);
      eq(response.headers.get('Cache-Control'), 'no-cache');
    });

    it('should respond with 404 when there is no current change set', async (t) => {
      const nextYear = new Date(Date.now() + 365 * 24 * 60 * 60 * 1000).toISOString();
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, transform(ADD_CHANGE_SET_1).set('0.effective', nextYear));

      const response = await get('/projections/VAT%20Rates/v1');
      eq(response.status, 404);
      deq(await response.json(), { error: "Projection 'VAT Rates v1' has no current change set" });
    });

    it('should redirect to the change set in force at fby_at', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1, ADD_CHANGE_SET_2);
      const first = await getChangeSetId('2020 VAT Rates');
      const second = await getChangeSetId('2021 VAT Rates');

      const times = [
        ['2021-04-04T23:59:59Z', first],
        ['2021-04-05T00:00:00Z', second],
        ['2021-04-05T00:30:00%2B01:00', first],
      ];
      for (const [at, id] of times) {
        const response = await get(`/projections/VAT%20Rates/v1?fby_at=${at}`);
        eq(response.status, 307, at);
        eq(response.headers.get('Location'), `/projections/VAT%20Rates/v1?fby_change_set_id=${id}`, at);
        eq(response.headers.get('Cache-Control'), 'no-cache', at);
      }
    });

    it('should redirect to a destination that serves the documents in force at fby_at', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1, ADD_CHANGE_SET_2);

      const redirect = await get('/projections/VAT%20Rates/v1?type=standard&fby_at=2020-06-01T00:00:00Z&fby_format=json');
      eq(redirect.status, 307);
      eq(redirect.headers.get('Location'), `/projections/VAT%20Rates/v1?fby_change_set_id=${await getChangeSetId('2020 VAT Rates')}&fby_format=json&type=standard`);

      const response = await get(redirect.headers.get('Location'));
      eq(response.status, 200);
      deq(await response.json(), [{ type: 'standard', rate: '0.10' }]);
    });

    it('should respond with 404 when no change set is in force at fby_at', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);

      const response = await get('/projections/VAT%20Rates/v1?fby_at=2020-04-04T23:59:59Z');
      eq(response.status, 404);
      deq(await response.json(), { error: "Projection 'VAT Rates v1' has no change set in force at 2020-04-04T23:59:59Z" });
    });

    it('should respond with 400 when fby_at is given with fby_change_set_id', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);
      const changeSetId = await getChangeSetId('2020 VAT Rates');

      const response = await get(`/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}&fby_at=2020-06-01T00:00:00Z`);
      eq(response.status, 400);
      deq(await response.json(), { error: "Query parameter 'fby_at' cannot be combined with 'fby_change_set_id'" });
    });

    it('should respond with 400 when fby_at is not an ISO 8601 timestamp with a time zone offset', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);

      for (const at of ['', '2021-04-05', '2021-04-05T00:00:00', '2021-04-05T00:00:00+01:00']) {
        const response = await get(`/projections/VAT%20Rates/v1?fby_at=${at}`);
        eq(response.status, 400, at);
        deq(await response.json(), { error: "Query parameter 'fby_at' must be an ISO 8601 timestamp with a time zone offset" }, at);
      }
    });

    it('should respond with 404 when the projection does not exist', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);

      const unknownName = await get('/projections/CGT%20Rates/v1');
      eq(unknownName.status, 404);
      deq(await unknownName.json(), { error: "Projection 'CGT Rates v1' does not exist" });

      const unknownVersion = await get('/projections/VAT%20Rates/v2?fby_change_set_id=1');
      eq(unknownVersion.status, 404);
      deq(await unknownVersion.json(), { error: "Projection 'VAT Rates v2' does not exist" });

      const badVersion = await get('/projections/VAT%20Rates/1');
      eq(badVersion.status, 404);
    });

    it('should respond with 410 when the projection was dropped', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);
      const changeSetId = await getChangeSetId('2020 VAT Rates');
      await filby.applyYaml(t.name, DROP_PROJECTION);

      const current = await get('/projections/VAT%20Rates/v1');
      eq(current.status, 410);
      deq(await current.json(), { error: "Projection 'VAT Rates v1' was dropped" });

      const atChangeSet = await get(`/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}`);
      eq(atChangeSet.status, 410);
      deq(await atChangeSet.json(), { error: "Projection 'VAT Rates v1' was dropped" });
    });

    it('should respond with 400 when the projection name is malformed', async () => {
      const response = await get('/projections/VAT%E0%A4%A/v1');
      eq(response.status, 400);
      deq(await response.json(), { error: "Malformed projection name 'VAT%E0%A4%A'" });
    });

    it('should respond with 400 when the change set id is not an integer', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);

      const response = await get('/projections/VAT%20Rates/v1?fby_change_set_id=abc');
      eq(response.status, 400);
      deq(await response.json(), { error: "Query parameter 'fby_change_set_id' must be an integer" });
    });

    it('should respond with 400 when the change set does not exist', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);

      const response = await get('/projections/VAT%20Rates/v1?fby_change_set_id=999');
      eq(response.status, 400);
      deq(await response.json(), { error: 'Change set 999 does not exist' });
    });

    it('should respond with the documents for the change set', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1, ADD_CHANGE_SET_2);
      const changeSetId = await getChangeSetId('2020 VAT Rates');

      const response = await get(`/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}&fby_page_size=3`);
      eq(response.status, 200);
      deq(await response.json(), [
        { type: 'zero', rate: '0' },
        { type: 'reduced', rate: '0.05' },
        { type: 'standard', rate: '0.10' },
      ]);
    });

    it('should set caching headers from the change set', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);
      const changeSetId = await getChangeSetId('2020 VAT Rates');
      const changeSet = await filby.getChangeSet(changeSetId);

      const response = await get(`/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}`);
      eq(response.headers.get('ETag'), `"${changeSet.entityTag}"`);
      eq(response.headers.get('Last-Modified'), changeSet.lastModified.toUTCString());
      match(response.headers.get('Last-Modified'), RFC_1123);
      eq(response.headers.get('Cache-Control'), 'max-age=31536000, immutable');
      eq(response.headers.get('X-Total-Count'), '3');
    });

    it('should serve the same entity tag for every page and parameter combination at a change set', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);
      const changeSetId = await getChangeSetId('2020 VAT Rates');

      const page1 = await get(`/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}`);
      const page2 = await get(`/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}&fby_page=2`);
      const filtered = await get(`/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}&type=standard`);
      eq(page1.headers.get('ETag'), page2.headers.get('ETag'));
      eq(page1.headers.get('ETag'), filtered.headers.get('ETag'));
    });

    it('should page documents with link headers', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, setRates({ a: 0.1, b: 0.2, c: 0.3, d: 0.4, e: 0.5 }));
      const changeSetId = await getChangeSetId('2020 VAT Rates');

      const page1 = await get(`/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}`);
      eq(page1.status, 200);
      deq((await page1.json()).map(({ type }) => type), ['a', 'b']);
      eq(page1.headers.get('X-Total-Count'), '5');
      eq(page1.headers.get('Link'), `</projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}&fby_page=2>; rel="next"`);

      const page2 = await get(`/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}&fby_page=2`);
      deq((await page2.json()).map(({ type }) => type), ['c', 'd']);
      eq(page2.headers.get('X-Total-Count'), '5');
      eq(page2.headers.get('Link'), `</projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}&fby_page=1>; rel="prev", </projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}&fby_page=3>; rel="next"`);

      const page3 = await get(`/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}&fby_page=3`);
      deq((await page3.json()).map(({ type }) => type), ['e']);
      eq(page3.headers.get('X-Total-Count'), '5');
      eq(page3.headers.get('Link'), `</projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}&fby_page=2>; rel="prev"`);

      const page4 = await get(`/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}&fby_page=4`);
      eq(page4.status, 200);
      deq(await page4.json(), []);
      eq(page4.headers.get('X-Total-Count'), '5');
      eq(page4.headers.get('Link'), `</projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}&fby_page=3>; rel="prev"`);
    });

    it('should clamp the page size to the declared maximum', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, setRates({ a: 0.1, b: 0.2, c: 0.3, d: 0.4, e: 0.5 }));
      const changeSetId = await getChangeSetId('2020 VAT Rates');

      const page1 = await get(`/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}&fby_page_size=10`);
      deq((await page1.json()).map(({ type }) => type), ['a', 'b', 'c']);
      eq(page1.headers.get('Link'), `</projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}&fby_page=2&fby_page_size=10>; rel="next"`);

      const page2 = await get(`/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}&fby_page_size=10&fby_page=2`);
      deq((await page2.json()).map(({ type }) => type), ['d', 'e']);
      eq(page2.headers.get('Link'), `</projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}&fby_page=1&fby_page_size=10>; rel="prev"`);
    });

    it('should preserve other query parameters in link headers', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, setRates({ a: 0.1, b: 0.2, c: 0.3, d: 0.4, e: 0.5 }));
      const changeSetId = await getChangeSetId('2020 VAT Rates');

      const response = await get(`/projections/VAT%20Rates/v1?above=0.1&fby_change_set_id=${changeSetId}&fby_page_size=1&fby_page=2`);
      deq((await response.json()).map(({ type }) => type), ['c']);
      eq(response.headers.get('X-Total-Count'), '4');
      eq(response.headers.get('Link'), `</projections/VAT%20Rates/v1?above=0.1&fby_change_set_id=${changeSetId}&fby_page=1&fby_page_size=1>; rel="prev", </projections/VAT%20Rates/v1?above=0.1&fby_change_set_id=${changeSetId}&fby_page=3&fby_page_size=1>; rel="next"`);
    });

    it('should write the query of each link header address in alphabetical order', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, setRates({ a: 0.1, b: 0.2, c: 0.3, d: 0.4, e: 0.5 }));
      const changeSetId = await getChangeSetId('2020 VAT Rates');
      const link = (page) => `/projections/VAT%20Rates/v1?above=0.1&fby_change_set_id=${changeSetId}&fby_page=${page}&fby_page_size=1&types=b&types=c&types=d`;

      for (const query of [`types=d&fby_page_size=1&types=b&fby_page=2&fby_change_set_id=${changeSetId}&above=0.1&types=c`, `types=c&types=d&types=c&above=0.1&fby_change_set_id=${changeSetId}&types=b&fby_page=2&fby_page_size=1`]) {
        const response = await get(`/projections/VAT%20Rates/v1?${query}`);
        deq((await response.json()).map(({ type }) => type), ['c'], query);
        eq(response.headers.get('Link'), `<${link(1)}>; rel="prev", <${link(3)}>; rel="next"`, query);
      }
    });

    it('should respond with 400 when fby_page or fby_page_size is not a positive integer', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);
      const changeSetId = await getChangeSetId('2020 VAT Rates');

      for (const query of ['fby_page=0', 'fby_page=abc', 'fby_page=1.5', 'fby_page_size=0', 'fby_page_size=abc']) {
        const response = await get(`/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}&${query}`);
        eq(response.status, 400, query);
        deq(await response.json(), { error: `Query parameter '${query.split('=')[0]}' must be a positive integer` });
      }
    });

    it('should page a projection without paging by the parameters sent, with no default and no maximum', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_ROOT_PROJECTION).del('0.paging'), setRates({ a: 0.1, b: 0.2, c: 0.3, d: 0.4, e: 0.5 }));
      const changeSetId = await getChangeSetId('2020 VAT Rates');

      await assertPages(changeSetId, [
        ['', ['a', 'b', 'c', 'd', 'e'], []],
        ['fby_page=1', ['a', 'b', 'c', 'd', 'e'], []],
        ['fby_page=2', [], [['fby_page=1', 'prev']]],
        ['fby_page_size=2', ['a', 'b'], [['fby_page=2&fby_page_size=2', 'next']]],
        ['fby_page=2&fby_page_size=2', ['c', 'd'], [['fby_page=1&fby_page_size=2', 'prev'], ['fby_page=3&fby_page_size=2', 'next']]],
        ['fby_page_size=1000000', ['a', 'b', 'c', 'd', 'e'], []],
      ]);
    });

    it('should page a projection with paging by its page size and maximum', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, setRates({ a: 0.1, b: 0.2, c: 0.3, d: 0.4, e: 0.5 }));
      const changeSetId = await getChangeSetId('2020 VAT Rates');

      await assertPages(changeSetId, [
        ['', ['a', 'b'], [['fby_page=2', 'next']]],
        ['fby_page=2', ['c', 'd'], [['fby_page=1', 'prev'], ['fby_page=3', 'next']]],
        ['fby_page_size=10', ['a', 'b', 'c'], [['fby_page=2&fby_page_size=10', 'next']]],
        ['fby_page=2&fby_page_size=10', ['d', 'e'], [['fby_page=1&fby_page_size=10', 'prev']]],
        ['fby_page_size=1000000', ['a', 'b', 'c'], [['fby_page=2&fby_page_size=1000000', 'next']]],
      ]);
    });

    it('should page a projection without paging in its declared order and then by key', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_ROOT_PROJECTION).del('0.paging'), setRates({ c: 0.1, b: 0.2, a: 0.2, e: 0.3, d: 0.4 }));
      const changeSetId = await getChangeSetId('2020 VAT Rates');

      await assertPages(changeSetId, [
        ['fby_page_size=2', ['c', 'a'], [['fby_page=2&fby_page_size=2', 'next']]],
        ['fby_page_size=2&fby_page=2', ['b', 'e'], [['fby_page=1&fby_page_size=2', 'prev'], ['fby_page=3&fby_page_size=2', 'next']]],
        ['fby_page_size=2&fby_page=3', ['d'], [['fby_page=2&fby_page_size=2', 'prev']]],
      ]);
    });

    it('should filter documents by declared parameters', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);
      const changeSetId = await getChangeSetId('2020 VAT Rates');

      const equals = await get(`/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}&type=standard`);
      deq((await equals.json()).map(({ type }) => type), ['standard']);
      eq(equals.headers.get('X-Total-Count'), '1');

      const prefix = await get(`/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}&prefix=s`);
      deq((await prefix.json()).map(({ type }) => type), ['standard']);

      const range = await get(`/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}&rate_from=0.01&rate_to=0.05`);
      deq((await range.json()).map(({ type }) => type), ['reduced']);

      const above = await get(`/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}&above=0.05`);
      deq((await above.json()).map(({ type }) => type), ['standard']);
    });

    it('should filter documents by an in parameter with repeated keys', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);
      const changeSetId = await getChangeSetId('2020 VAT Rates');

      const response = await get(`/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}&types=standard&types=zero`);
      deq((await response.json()).map(({ type }) => type), ['zero', 'standard']);
    });

    it('should filter documents at an earlier change set by parameters that ALTER_PROJECTION added', async (t) => {
      const alter = YAML.stringify([{ operation: 'ALTER_PROJECTION', name: 'VAT Rates', version: 1, add: { parameters: { kinds: { field: 'type', match: 'in' }, vat: { field: 'rate', match: 'range' } } } }]);
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1, alter);
      const changeSetId = await getChangeSetId('2020 VAT Rates');

      const kinds = await get(`/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}&kinds=standard&kinds=zero`);
      deq((await kinds.json()).map(({ type }) => type), ['zero', 'standard']);

      const combined = await get(`/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}&kinds=standard&kinds=reduced&vat_to=0.07&fby_page_size=1`);
      deq((await combined.json()).map(({ type }) => type), ['reduced']);
      eq(combined.headers.get('X-Total-Count'), '1');
    });

    it('should respond with 400 for an undeclared query parameter', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);
      const changeSetId = await getChangeSetId('2020 VAT Rates');

      const response = await get(`/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}&wombat=1`);
      eq(response.status, 400);
      deq(await response.json(), { error: "Projection 'VAT Rates v1' has no parameter 'wombat'; existing parameters are 'type', 'prefix', 'types', 'rate_from', 'rate_to', 'above', 'at_least', 'below', 'at_most'" });
    });

    it('should respond with 400 for an unknown query parameter with the fby_ prefix', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);
      const changeSetId = await getChangeSetId('2020 VAT Rates');

      const response = await get(`/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}&fby_nonsense=1`);
      eq(response.status, 400);
      deq(await response.json(), { error: "Projection 'VAT Rates v1' has no parameter 'fby_nonsense'; existing parameters are 'type', 'prefix', 'types', 'rate_from', 'rate_to', 'above', 'at_least', 'below', 'at_most'" });
    });

    it('should respond with 400 for changeSetId, page and pageSize, which are not parameters unless the projection declares them', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);
      const changeSetId = await getChangeSetId('2020 VAT Rates');

      for (const name of ['changeSetId', 'page', 'pageSize']) {
        const response = await get(`/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}&${name}=${changeSetId}`);
        eq(response.status, 400, name);
        deq(await response.json(), { error: `Projection 'VAT Rates v1' has no parameter '${name}'; existing parameters are 'type', 'prefix', 'types', 'rate_from', 'rate_to', 'above', 'at_least', 'below', 'at_most'` });
      }
    });

    it('should filter by a declared parameter named page while fby_page selects the page', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_ROOT_PROJECTION).set('0.parameters', { page: { field: 'rate' } }), setRates({ a: 1, b: 2, c: 3, d: 3, e: 3 }));
      const changeSetId = await getChangeSetId('2020 VAT Rates');
      const base = `/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}&page=3&fby_page_size=1`;

      const link = (page) => `/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}&fby_page=${page}&fby_page_size=1&page=3`;

      const response = await get(`${base}&fby_page=2`);
      eq(response.status, 200);
      deq((await response.json()).map(({ type }) => type), ['d']);
      eq(response.headers.get('X-Total-Count'), '3');
      eq(response.headers.get('Link'), `<${link(1)}>; rel="prev", <${link(3)}>; rel="next"`);
    });

    it('should respond with 400 when a parameter that is not an in match is repeated', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);
      const changeSetId = await getChangeSetId('2020 VAT Rates');

      const response = await get(`/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}&type=standard&type=zero`);
      eq(response.status, 400);
      deq(await response.json(), { error: "Query parameter 'type' must not be repeated" });
    });

    it('should respond with 400 when a parameter that is not an in match is repeated in a request without a change set id', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);

      for (const query of ['type=standard&type=zero', 'type=standard&type=standard', 'above=0.1&types=zero&above=0.1']) {
        const response = await get(`/projections/VAT%20Rates/v1?${query}`);
        eq(response.status, 400, query);
        deq(await response.json(), { error: `Query parameter '${query.split('=')[0]}' must not be repeated` }, query);
      }
    });

    it('should respond with 400 when a parameter value cannot be converted', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);
      const changeSetId = await getChangeSetId('2020 VAT Rates');

      const response = await get(`/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}&above=abc`);
      eq(response.status, 400);
      deq(await response.json(), { error: 'invalid input syntax for type numeric: "abc"' });
    });

    it('should serve nested documents', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_NESTED_PROJECTION, ADD_PARK_CHANGE_SET);
      const changeSetId = await getChangeSetId('2019 Parks');

      const response = await get(`/projections/Parks/v1?fby_change_set_id=${changeSetId}&code=DC`);
      eq(response.status, 200);
      eq(response.headers.get('X-Total-Count'), '1');
      deq(await response.json(), [
        {
          code: 'DC',
          name: 'Devon Cliffs',
          seasons: [
            { type: 'Guests', start: '2019-03-15T00:00:00.000Z', end: '2019-11-15T00:00:00.000Z', rates: [{ band: 'A', amount: '120.00' }, { band: 'B', amount: '80.00' }] },
            { type: 'Owners', start: '2019-03-01T00:00:00.000Z', end: '2019-11-30T00:00:00.000Z', rates: [] },
            { type: 'Guests', start: '2019-02-01T00:00:00.000Z', end: '2019-02-28T00:00:00.000Z', rates: [{ band: 'A', amount: '120.00' }, { band: 'B', amount: '80.00' }] },
          ],
        },
      ]);
    });

    it('should serve each field as a string or a number as its entity declares, at the root, in a nest, in a lookup and inside an array', async (t) => {
      await filby.applyYaml(t.name, ADD_JSON_ENTITIES, ADD_JSON_PROJECTION, ADD_JSON_CHANGE_SET);
      const changeSetId = await getChangeSetId('2020 Parks');

      const response = await get(`/projections/Parks/v1?fby_change_set_id=${changeSetId}`);
      eq(response.status, 200);
      deepStrictEqual(await response.json(), [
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

    it('should rethrow errors the handler does not expect', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);
      const changeSetId = await getChangeSetId('2020 VAT Rates');
      await filby.withTransaction((tx) => tx.query('DROP FUNCTION get_vat_rates_v1'));

      await rejects(() => get(`/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}`), { code: '42883' });
    });

    it('should respond with 410 when the projection is dropped while the request waits for it', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);
      const changeSetId = await getChangeSetId('2020 VAT Rates');
      const dropping = Promise.withResolvers();
      const released = Promise.withResolvers();
      const drop = filby.withTransaction(async (tx) => {
        await tx.query("UPDATE fby_projection SET root_entity_id = NULL, fields = NULL, aliases = NULL, page_size = NULL, page_max = NULL, dropped_at = now() WHERE name = 'VAT Rates' AND version = 1");
        dropping.resolve();
        await released.promise;
      });
      await Promise.race([dropping.promise, drop]);

      let settled = false;
      let pending;
      try {
        pending = get(`/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}`).finally(() => { settled = true; });
        await until(async () => settled || await isWaitingForLock('%FOR SHARE%'));
      } finally {
        released.resolve();
        await Promise.allSettled([drop, pending]);
      }
      await drop;

      const response = await pending;
      eq(response.status, 410);
      deq(await response.json(), { error: "Projection 'VAT Rates v1' was dropped" });
    });

    it('should make a projection drop wait for a request that is reading the projection', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);
      const changeSetId = await getChangeSetId('2020 VAT Rates');
      const locked = Promise.withResolvers();
      const released = Promise.withResolvers();
      const lock = filby.withTransaction(async (tx) => {
        await tx.query('LOCK TABLE vat_rate_v1 IN ACCESS EXCLUSIVE MODE');
        locked.resolve();
        await released.promise;
      });
      await Promise.race([locked.promise, lock]);

      const settled = [];
      let pending;
      let dropping;
      try {
        pending = get(`/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}&type=standard`).finally(() => settled.push('request'));
        await until(() => isWaitingForLock('%get_vat_rates_v1%'));
        dropping = filby.applyYaml(t.name, DROP_PROJECTION).finally(() => settled.push('drop'));
        await until(async () => settled.includes('drop') || await isWaitingForLock('%drop projection%'));
      } finally {
        released.resolve();
        await Promise.allSettled([lock, pending, dropping]);
      }
      await lock;

      const response = await pending;
      await dropping;
      deq(settled, ['request', 'drop']);
      eq(response.status, 200);
      deq(await response.json(), [{ type: 'standard', rate: 0.1 }]);

      const after = await get(`/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}`);
      eq(after.status, 410);
    });

    async function isWaitingForLock(query) {
      const { rowCount } = await filby.withTransaction((tx) => tx.query("SELECT 1 FROM pg_stat_activity WHERE datname = current_database() AND pid <> pg_backend_pid() AND wait_event_type = 'Lock' AND query LIKE $1", [query]));
      return rowCount > 0;
    }
  });

  describe('Raw Projections', () => {

    it('should serve the rows of the projection function', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION, ADD_CHANGE_SET_1);
      const changeSetId = await getChangeSetId('2020 VAT Rates');
      const changeSet = await filby.getChangeSet(changeSetId);

      const response = await get(`/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}`);
      eq(response.status, 200);
      deq(await response.json(), [
        { type: 'reduced', rate: '0.05' },
        { type: 'standard', rate: '0.10' },
        { type: 'zero', rate: '0' },
      ]);
      eq(response.headers.get('X-Total-Count'), '3');
      eq(response.headers.get('Link'), null);
      eq(response.headers.get('ETag'), `"${changeSet.entityTag}"`);
      eq(response.headers.get('Last-Modified'), changeSet.lastModified.toUTCString());
      eq(response.headers.get('Cache-Control'), 'max-age=31536000, immutable');
    });

    it('should redirect to the current change set', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION, ADD_CHANGE_SET_1);
      const changeSetId = await getChangeSetId('2020 VAT Rates');

      const response = await get('/projections/VAT%20Rates/v1');
      eq(response.status, 307);
      eq(response.headers.get('Location'), `/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}`);
    });

    it('should page rows with link headers', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION, ADD_CHANGE_SET_1);
      const changeSetId = await getChangeSetId('2020 VAT Rates');

      const page1 = await get(`/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}&fby_page_size=2`);
      deq((await page1.json()).map(({ type }) => type), ['reduced', 'standard']);
      eq(page1.headers.get('X-Total-Count'), '3');
      eq(page1.headers.get('Link'), `</projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}&fby_page=2&fby_page_size=2>; rel="next"`);

      const page2 = await get(`/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}&fby_page_size=2&fby_page=2`);
      deq((await page2.json()).map(({ type }) => type), ['zero']);
      eq(page2.headers.get('X-Total-Count'), '3');
      eq(page2.headers.get('Link'), `</projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}&fby_page=1&fby_page_size=2>; rel="prev"`);
    });

    it('should report the total when rows are paged past the end', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION, ADD_CHANGE_SET_1);
      const changeSetId = await getChangeSetId('2020 VAT Rates');

      const response = await get(`/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}&fby_page=5&fby_page_size=1`);
      eq(response.status, 200);
      deq(await response.json(), []);
      eq(response.headers.get('X-Total-Count'), '3');
      eq(response.headers.get('Link'), `</projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}&fby_page=4&fby_page_size=1>; rel="prev"`);
    });

    it('should page rows without paging by the parameters sent, with no default and no maximum', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION, setRates({ a: 0.1, b: 0.2, c: 0.3, d: 0.4, e: 0.5 }));
      const changeSetId = await getChangeSetId('2020 VAT Rates');

      await assertPages(changeSetId, [
        ['', ['a', 'b', 'c', 'd', 'e'], []],
        ['fby_page=1', ['a', 'b', 'c', 'd', 'e'], []],
        ['fby_page=2', [], [['fby_page=1', 'prev']]],
        ['fby_page_size=2', ['a', 'b'], [['fby_page=2&fby_page_size=2', 'next']]],
        ['fby_page=2&fby_page_size=2', ['c', 'd'], [['fby_page=1&fby_page_size=2', 'prev'], ['fby_page=3&fby_page_size=2', 'next']]],
        ['fby_page_size=1000000', ['a', 'b', 'c', 'd', 'e'], []],
      ]);
    });

    it('should page rows with paging by its page size and maximum', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_PROJECTION).set('0.paging', { page_size: 2, page_max: 3 }), setRates({ a: 0.1, b: 0.2, c: 0.3, d: 0.4, e: 0.5 }));
      const changeSetId = await getChangeSetId('2020 VAT Rates');

      await assertPages(changeSetId, [
        ['', ['a', 'b'], [['fby_page=2', 'next']]],
        ['fby_page=2', ['c', 'd'], [['fby_page=1', 'prev'], ['fby_page=3', 'next']]],
        ['fby_page_size=10', ['a', 'b', 'c'], [['fby_page=2&fby_page_size=10', 'next']]],
        ['fby_page=2&fby_page_size=10', ['d', 'e'], [['fby_page=1&fby_page_size=10', 'prev']]],
        ['fby_page_size=1000000', ['a', 'b', 'c'], [['fby_page=2&fby_page_size=1000000', 'next']]],
        ['fby_page=4', [], [['fby_page=3', 'prev']]],
      ]);
    });

    it('should respond with 400 for any other query parameter', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION, ADD_CHANGE_SET_1);
      const changeSetId = await getChangeSetId('2020 VAT Rates');

      const response = await get(`/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}&type=standard`);
      eq(response.status, 400);
      deq(await response.json(), { error: "Projection 'VAT Rates v1' has no parameter 'type'; it has no parameters" });
    });

    it('should respond with 500 when the projection function does not exist', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION, ADD_CHANGE_SET_1);
      await filby.withTransaction((tx) => tx.query('DROP FUNCTION get_vat_rates_v1'));
      const changeSetId = await getChangeSetId('2020 VAT Rates');

      const response = await get(`/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}`);
      eq(response.status, 500);
      deq(await response.json(), { error: "Function 'get_vat_rates_v1' does not exist" });
    });
  });

  describe('CSV', () => {

    const ADD_FEED_PROJECTION = transform(ADD_ROOT_PROJECTION).del('0.paging');
    const ADD_SEASONS_PROJECTION = YAML.stringify([{ operation: 'ADD_PROJECTION', name: 'Seasons', version: 1, root: 'season@1', lookup: { park: { entity: 'park@1', on: { code: 'park_code' } } } }]);

    it('should serve a projection without nests as a header row and a row for each document, in the order of the projection', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_FEED_PROJECTION, ADD_CHANGE_SET_1);
      const changeSetId = await getChangeSetId('2020 VAT Rates');

      const response = await get(`/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}&fby_format=csv`);
      eq(response.status, 200);
      eq(response.headers.get('Content-Type'), 'text/csv; charset=utf-8');
      eq(await response.text(), 'type,rate\r\nzero,0\r\nreduced,0.05\r\nstandard,0.10\r\n');
    });

    it('should send the headers of the JSON response', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_FEED_PROJECTION, ADD_CHANGE_SET_1);
      const changeSetId = await getChangeSetId('2020 VAT Rates');
      const changeSet = await filby.getChangeSet(changeSetId);

      const response = await get(`/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}&fby_format=csv`);
      eq(response.headers.get('ETag'), `"${changeSet.entityTag}"`);
      eq(response.headers.get('Last-Modified'), changeSet.lastModified.toUTCString());
      eq(response.headers.get('Cache-Control'), 'max-age=31536000, immutable');
      eq(response.headers.get('X-Total-Count'), '3');
      eq(response.headers.get('Link'), null);
    });

    it('should filter and page as it does for JSON', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, setRates({ a: 0.1, b: 0.2, c: 0.3, d: 0.4, e: 0.5 }));
      const changeSetId = await getChangeSetId('2020 VAT Rates');
      const base = `/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}&fby_format=csv`;

      const firstPage = await get(base);
      eq(await firstPage.text(), 'type,rate\r\na,0.1\r\nb,0.2\r\n');
      eq(firstPage.headers.get('X-Total-Count'), '5');
      eq(firstPage.headers.get('Link'), `<${base}&fby_page=2>; rel="next"`);

      const filteredLink = (page) => `/projections/VAT%20Rates/v1?above=0.1&fby_change_set_id=${changeSetId}&fby_format=csv&fby_page=${page}&fby_page_size=1`;
      const filtered = await get(`${base}&above=0.1&fby_page_size=1&fby_page=2`);
      eq(await filtered.text(), 'type,rate\r\nc,0.3\r\n');
      eq(filtered.headers.get('X-Total-Count'), '4');
      eq(filtered.headers.get('Link'), `<${filteredLink(1)}>; rel="prev", <${filteredLink(3)}>; rel="next"`);
    });

    it('should write the header when the page has no rows', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_FEED_PROJECTION, ADD_CHANGE_SET_1);
      const changeSetId = await getChangeSetId('2020 VAT Rates');

      const unmatched = await get(`/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}&fby_format=csv&type=exempt`);
      eq(unmatched.status, 200);
      eq(await unmatched.text(), 'type,rate\r\n');
      eq(unmatched.headers.get('X-Total-Count'), '0');

      const pastTheEnd = await get(`/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}&fby_format=csv&fby_page=2`);
      eq(pastTheEnd.status, 200);
      eq(await pastTheEnd.text(), 'type,rate\r\n');
      eq(pastTheEnd.headers.get('X-Total-Count'), '3');
    });

    it('should keep fby_format when redirecting to the current change set', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_FEED_PROJECTION, ADD_CHANGE_SET_1);
      const changeSetId = await getChangeSetId('2020 VAT Rates');

      const response = await get('/projections/VAT%20Rates/v1?fby_format=csv');
      eq(response.status, 307);
      eq(response.headers.get('Location'), `/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}&fby_format=csv`);
    });

    it('should write the fields of a lookup as columns named after it, and leave them empty where there is no record', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_SEASONS_PROJECTION, transform(ADD_PARK_CHANGE_SET).del('0.changes.0.data.1'));
      const changeSetId = await getChangeSetId('2019 Parks');

      const response = await get(`/projections/Seasons/v1?fby_change_set_id=${changeSetId}&fby_format=csv`);
      eq(response.status, 200);
      eq(await response.text(), [
        'park_code,type,start,end,park.name',
        'DC,Guests,2019-02-01T00:00:00.000Z,2019-02-28T00:00:00.000Z,Devon Cliffs',
        'DC,Guests,2019-03-15T00:00:00.000Z,2019-11-15T00:00:00.000Z,Devon Cliffs',
        'DC,Owners,2019-03-01T00:00:00.000Z,2019-11-30T00:00:00.000Z,Devon Cliffs',
        'PV,Guests,2019-03-15T00:00:00.000Z,2019-11-15T00:00:00.000Z,',
        '',
      ].join('\r\n'));
    });

    it('should name the columns of a lookup beneath a lookup by the whole path, and leave them empty beneath a lookup with no record', async (t) => {
      const twin = { entity: 'park@1', on: { code: 'code' }, lookup: { again: { entity: 'park@1', on: { code: 'code' } } } };
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_SEASONS_PROJECTION).set('0.lookup.park.lookup', { twin }), transform(ADD_PARK_CHANGE_SET).del('0.changes.0.data.1'));
      const changeSetId = await getChangeSetId('2019 Parks');

      const response = await get(`/projections/Seasons/v1?fby_change_set_id=${changeSetId}&fby_format=csv`);
      eq(response.status, 200);
      eq(await response.text(), [
        'park_code,type,start,end,park.name,park.twin.name,park.twin.again.name',
        'DC,Guests,2019-02-01T00:00:00.000Z,2019-02-28T00:00:00.000Z,Devon Cliffs,Devon Cliffs,Devon Cliffs',
        'DC,Guests,2019-03-15T00:00:00.000Z,2019-11-15T00:00:00.000Z,Devon Cliffs,Devon Cliffs,Devon Cliffs',
        'DC,Owners,2019-03-01T00:00:00.000Z,2019-11-30T00:00:00.000Z,Devon Cliffs,Devon Cliffs,Devon Cliffs',
        'PV,Guests,2019-03-15T00:00:00.000Z,2019-11-15T00:00:00.000Z,,,',
        '',
      ].join('\r\n'));
    });

    it('should leave out the columns of a lookup that ALTER_PROJECTION added beneath a lookup from earlier change sets', async (t) => {
      const alterations = YAML.stringify([
        { operation: 'ALTER_PROJECTION', name: 'Seasons', version: 1, add: { lookup: { park: { lookup: { twin: { entity: 'park@1', on: { code: 'code' } } } } } } },
        { operation: 'ADD_CHANGE_SET', description: '2020 Parks', effective: '2020-01-01T00:00:00.000Z', changes: [{ entity: 'park@1', action: 'SET', data: [{ code: 'DC', name: 'Devon Cliffs Holiday Park' }] }] },
      ]);
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_SEASONS_PROJECTION, ADD_PARK_CHANGE_SET, alterations);

      eq(await getHeader(`/projections/Seasons/v1?fby_change_set_id=${await getChangeSetId('2019 Parks')}`), 'park_code,type,start,end,park.name');
      eq(await getHeader(`/projections/Seasons/v1?fby_change_set_id=${await getChangeSetId('2020 Parks')}`), 'park_code,type,start,end,park.name,park.twin.name');
    });

    it('should name columns after selected and renamed fields', async (t) => {
      const projection = transform(transform(ADD_SEASONS_PROJECTION).set('0.fields', ['type', { field: 'start', as: 'from' }])).set('0.lookup.park.fields', ['code', { field: 'name', as: 'title' }]);
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, projection, ADD_PARK_CHANGE_SET);
      const changeSetId = await getChangeSetId('2019 Parks');

      const response = await get(`/projections/Seasons/v1?fby_change_set_id=${changeSetId}&fby_format=csv&fby_page_size=1`);
      eq(await response.text(), 'type,from,park.code,park.title\r\nGuests,2019-02-01T00:00:00.000Z,DC,Devon Cliffs\r\n');
    });

    it('should leave out the columns that ALTER_ENTITY and ALTER_PROJECTION added from earlier change sets, as documents do', async (t) => {
      const alterations = YAML.stringify([
        { operation: 'ALTER_ENTITY', name: 'season', version: 1, add: { notes: 'TEXT' } },
        { operation: 'ALTER_PROJECTION', name: 'Seasons', version: 1, add: { lookup: { park: { fields: ['code'] }, resort: { entity: 'park@1', on: { code: 'park_code' } } } } },
        { operation: 'ADD_CHANGE_SET', description: '2020 Parks', effective: '2020-01-01T00:00:00.000Z', changes: [{ entity: 'park@1', action: 'SET', data: [{ code: 'DC', name: 'Devon Cliffs Holiday Park' }] }] },
      ]);
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_SEASONS_PROJECTION).set('0.lookup.park.fields', ['name']), ADD_PARK_CHANGE_SET, alterations);
      const before = `/projections/Seasons/v1?fby_change_set_id=${await getChangeSetId('2019 Parks')}`;
      const after = `/projections/Seasons/v1?fby_change_set_id=${await getChangeSetId('2020 Parks')}`;

      eq(await getHeader(before), 'park_code,type,start,end,park.name');
      eq(await getHeader(before), columnNames(await getFirstDocument(before)));
      eq(await getHeader(after), 'park_code,type,start,end,notes,park.name,park.code,resort.name');
      eq(await getHeader(after), columnNames(await getFirstDocument(after)));
    });

    it('should quote a value that contains a comma, a double quote or a line break', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_FEED_PROJECTION, setRates({ 'a,b': 1, 'say "hi"': 2, 'two\nlines': 3, 'carriage\r\nreturn': 4, plain: 5 }));
      const changeSetId = await getChangeSetId('2020 VAT Rates');

      const response = await get(`/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}&fby_format=csv`);
      eq(await response.text(), 'type,rate\r\n"a,b",1\r\n"say ""hi""",2\r\n"two\nlines",3\r\n"carriage\r\nreturn",4\r\nplain,5\r\n');
    });

    it('should write null as an empty cell, arrays and JSON values as JSON text, and other values as they appear in a document', async (t) => {
      const entity = transform(ADD_SAMPLE_ENTITY).set('0.fields.13', { name: 'categories', type: 'vat_tax_rate[]' });
      const changeSet = transform(ADD_SAMPLE_CHANGE_SET).set('0.changes.0.data.0.categories', '{"standard","zero"}');
      await filby.applyYaml(t.name, ADD_ENUM, entity, ADD_SAMPLE_PROJECTION, changeSet);
      const changeSetId = await getChangeSetId('2020 Samples');

      const response = await get(`/projections/Samples/v1?fby_change_set_id=${changeSetId}&fby_format=csv`);
      eq(await response.text(), [
        'id,big,amount,ratio,flag,day,occurred,code,ref,extra,tags,category,span,categories',
        '1,9007199254740993,12.34,0.5,true,2020-01-01,2020-01-01T12:34:56.789Z,ABC,0b3a0f0e-7c1d-4b2a-9f1e-8d7c6b5a4f3e,"{""nested"":true}","[""x"",""y""]",standard,"{""days"":1}","[""standard"",""zero""]"',
        '2,2,0.00,,false,2020-01-02,2020-01-02T00:00:00.000Z,DEF,1b3a0f0e-7c1d-4b2a-9f1e-8d7c6b5a4f3e,,,,"{""hours"":2}",',
        '',
      ].join('\r\n'));
    });

    it('should write a field served as a number as the number, and a field served as a string as stored', async (t) => {
      await filby.applyYaml(t.name, ADD_JSON_ENTITIES, transform(ADD_JSON_PROJECTION).del('0.nest'), ADD_JSON_CHANGE_SET);
      const changeSetId = await getChangeSetId('2020 Parks');

      const response = await get(`/projections/Parks/v1?fby_change_set_id=${changeSetId}&fby_format=csv`);
      eq(await response.text(), [
        'code,rating,visitors,scores,ledger,counts,ids,rate.percent,rate.amount',
        'DC,4.5,9007199254740993,"[1.5,null,20]","[""12345678901234567890.10"",""0.50""]","[1,9007199254740991]","[""9007199254740993""]",20,1000.00',
        'PV,,,,,,,,',
        '',
      ].join('\r\n'));
    });

    it('should respond with 400 when the projection has nests', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_NESTED_PROJECTION, ADD_PARK_CHANGE_SET);
      const changeSetId = await getChangeSetId('2019 Parks');

      const response = await get(`/projections/Parks/v1?fby_change_set_id=${changeSetId}&fby_format=csv`);
      eq(response.status, 400);
      eq(response.headers.get('Content-Type'), 'application/json');
      eq(response.headers.get('Cache-Control'), 'no-cache');
      deq(await response.json(), { error: "Projection 'Parks v1' cannot be served as CSV because it has nests" });
    });

    it('should respond with 400 at every change set when ALTER_PROJECTION added a nest', async (t) => {
      const alteration = YAML.stringify([{ operation: 'ALTER_PROJECTION', name: 'Seasons', version: 1, add: { nest: { rates: { entity: 'rate@1', on: { park_code: 'park_code', season_type: 'type' } } } } }]);
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_SEASONS_PROJECTION, ADD_PARK_CHANGE_SET, alteration);
      const changeSetId = await getChangeSetId('2019 Parks');

      const response = await get(`/projections/Seasons/v1?fby_change_set_id=${changeSetId}&fby_format=csv`);
      eq(response.status, 400);
      deq(await response.json(), { error: "Projection 'Seasons v1' cannot be served as CSV because it has nests" });
    });

    it('should respond with 400 when a lookup has a nest', async (t) => {
      const rates = { entity: 'rate@1', on: { park_code: 'code' } };
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_SEASONS_PROJECTION).set('0.lookup.park.lookup', { twin: { entity: 'park@1', on: { code: 'code' }, nest: { rates } } }), ADD_PARK_CHANGE_SET);
      const changeSetId = await getChangeSetId('2019 Parks');

      const response = await get(`/projections/Seasons/v1?fby_change_set_id=${changeSetId}&fby_format=csv`);
      eq(response.status, 400);
      deq(await response.json(), { error: "Projection 'Seasons v1' cannot be served as CSV because it has nests" });
    });

    it('should respond with 400 for any format other than json and csv', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_FEED_PROJECTION, ADD_CHANGE_SET_1);
      const changeSetId = await getChangeSetId('2020 VAT Rates');

      for (const format of ['xml', 'CSV', '']) {
        const response = await get(`/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}&fby_format=${format}`);
        eq(response.status, 400, format);
        eq(response.headers.get('Content-Type'), 'application/json', format);
        deq(await response.json(), { error: "Query parameter 'fby_format' must be 'json' or 'csv'" }, format);
      }
    });

    it('should serve JSON when fby_format is json', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_FEED_PROJECTION, ADD_CHANGE_SET_1);
      const changeSetId = await getChangeSetId('2020 VAT Rates');
      const expected = await get(`/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}`);

      const response = await get(`/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}&fby_format=json`);
      eq(response.status, 200);
      eq(response.headers.get('Content-Type'), 'application/json');
      deq(await response.json(), await expected.json());
    });

    it('should serve the rows of a custom SQL projection, with the columns of the first row', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION, ADD_CHANGE_SET_1);
      const changeSetId = await getChangeSetId('2020 VAT Rates');

      const response = await get(`/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}&fby_format=csv`);
      eq(response.status, 200);
      eq(response.headers.get('Content-Type'), 'text/csv; charset=utf-8');
      eq(await response.text(), 'type,rate\r\nreduced,0.05\r\nstandard,0.10\r\nzero,0\r\n');
      eq(response.headers.get('X-Total-Count'), '3');
    });

    it('should serve an empty body when a custom SQL projection has no rows', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION, ADD_CHANGE_SET_1);
      const changeSetId = await getChangeSetId('2020 VAT Rates');

      const response = await get(`/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}&fby_format=csv&fby_page=2`);
      eq(response.status, 200);
      eq(response.headers.get('Content-Type'), 'text/csv; charset=utf-8');
      eq(await response.text(), '');
      eq(response.headers.get('X-Total-Count'), '3');
    });

    it('should respond with 304 when the entity tag matches', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_FEED_PROJECTION, ADD_CHANGE_SET_1);
      const path = `/projections/VAT%20Rates/v1?fby_change_set_id=${await getChangeSetId('2020 VAT Rates')}&fby_format=csv`;
      const expected = await get(path);

      const response = await filby.fetchProjections(new Request(`http://localhost${path}`, { headers: { 'If-None-Match': expected.headers.get('ETag') } }));
      eq(response.status, 304);
      eq(await response.text(), '');
      eq(response.headers.get('ETag'), expected.headers.get('ETag'));
      eq(response.headers.get('Content-Type'), null);
    });

    it('should respond to HEAD with the status and headers of GET and no body', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_FEED_PROJECTION, ADD_CHANGE_SET_1);
      const path = `/projections/VAT%20Rates/v1?fby_change_set_id=${await getChangeSetId('2020 VAT Rates')}&fby_format=csv`;
      const expected = await get(path);

      const response = await filby.fetchProjections(new Request(`http://localhost${path}`, { method: 'HEAD' }));
      eq(response.status, 200);
      eq(response.headers.get('Content-Type'), 'text/csv; charset=utf-8');
      deq([...response.headers], [...expected.headers]);
      eq(await response.text(), '');
    });

    async function getHeader(path) {
      const response = await get(`${path}&fby_format=csv`);
      const [header] = (await response.text()).split('\r\n');
      return header;
    }

    async function getFirstDocument(path) {
      const [document] = await (await get(path)).json();
      return document;
    }

    function columnNames(document) {
      return Object.entries(document).flatMap(([name, value]) => (value !== null && typeof value === 'object' ? Object.keys(value).map((field) => `${name}.${field}`) : [name])).join(',');
    }
  });

  describe('Conditional requests', () => {

    it('should respond with 304 when the change log entity tag matches', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1, ADD_CHANGE_SET_2);
      const changeLog = await get('/changelog?projection=VAT%20Rates&version=1');

      const response = await getIfNoneMatch('/changelog?projection=VAT%20Rates&version=1', changeLog.headers.get('ETag'));
      eq(response.status, 304);
      eq(await response.text(), '');
      eq(response.headers.get('ETag'), changeLog.headers.get('ETag'));
      eq(response.headers.get('Last-Modified'), changeLog.headers.get('Last-Modified'));
      eq(response.headers.get('Cache-Control'), 'no-cache');
      eq(response.headers.get('Content-Type'), null);
    });

    it('should respond with 304 when the projection entity tag matches', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);
      const changeSetId = await getChangeSetId('2020 VAT Rates');
      const projection = await get(`/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}`);
      ok(projection.headers.get('Link'));

      const response = await getIfNoneMatch(`/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}`, projection.headers.get('ETag'));
      eq(response.status, 304);
      eq(await response.text(), '');
      eq(response.headers.get('ETag'), projection.headers.get('ETag'));
      eq(response.headers.get('Last-Modified'), projection.headers.get('Last-Modified'));
      eq(response.headers.get('Cache-Control'), 'max-age=31536000, immutable');
      eq(response.headers.get('Content-Type'), null);
      eq(response.headers.get('X-Total-Count'), null);
      eq(response.headers.get('Link'), null);
    });

    it('should respond with 200 when the entity tag does not match', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1, ADD_CHANGE_SET_2);
      const projection = await filby.getProjection('VAT Rates', 1);
      const [first, second] = await filby.getChangeLog(projection);

      const response = await getIfNoneMatch('/changelog?projection=VAT%20Rates&version=1', `"${first.entityTag}"`);
      eq(response.status, 200);
      eq(response.headers.get('ETag'), `"${second.entityTag}"`);
      eq((await response.json()).length, 2);
    });

    it('should respond with 304 when any entity tag in a list matches', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1, ADD_CHANGE_SET_2);
      const projection = await filby.getProjection('VAT Rates', 1);
      const [first, second] = await filby.getChangeLog(projection);

      const response = await getIfNoneMatch('/changelog?projection=VAT%20Rates&version=1', `"${first.entityTag}" , "${second.entityTag}","other"`);
      eq(response.status, 304);
    });

    it('should respond with 304 for * when the response has an entity tag', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);
      const changeSetId = await getChangeSetId('2020 VAT Rates');

      const changeLog = await getIfNoneMatch('/changelog?projection=VAT%20Rates&version=1', '*');
      eq(changeLog.status, 304);

      const projection = await getIfNoneMatch(`/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}`, '*');
      eq(projection.status, 304);
    });

    it('should compare entity tags weakly', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);
      const changeSetId = await getChangeSetId('2020 VAT Rates');
      const changeSet = await filby.getChangeSet(changeSetId);

      const response = await getIfNoneMatch(`/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}`, `W/"${changeSet.entityTag}"`);
      eq(response.status, 304);
      eq(response.headers.get('ETag'), `"${changeSet.entityTag}"`);
    });

    it('should not respond with 304 to a redirect', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);

      const response = await getIfNoneMatch('/projections/VAT%20Rates/v1', '*');
      eq(response.status, 307);
    });

    it('should not respond with 304 to an empty change log', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION);

      const response = await getIfNoneMatch('/changelog?projection=VAT%20Rates&version=1', '*');
      eq(response.status, 200);
      deq(await response.json(), []);
    });

    it('should not respond with 304 to the projection list', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION);

      const response = await getIfNoneMatch('/projections', '*');
      eq(response.status, 200);
    });

    it('should not respond with 304 to an error', async () => {
      const response = await getIfNoneMatch('/changelog?projection=VAT%20Rates&version=1', '*');
      eq(response.status, 404);
    });

    async function getIfNoneMatch(path, tags) {
      return filby.fetchProjections(new Request(`http://localhost${path}`, { headers: { 'If-None-Match': tags } }));
    }
  });

  describe('HEAD requests', () => {

    it('should respond to a projection with the status and headers of GET and no body', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);
      const changeSetId = await getChangeSetId('2020 VAT Rates');
      const path = `/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}`;
      const expected = await get(path);
      ok(expected.headers.get('Link'));

      const response = await head(path);
      eq(response.status, 200);
      deq([...response.headers], [...expected.headers]);
      eq(await response.text(), '');
    });

    it('should respond to the change log with the status and headers of GET and no body', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1, ADD_CHANGE_SET_2);
      const expected = await get('/changelog?projection=VAT%20Rates&version=1');

      const response = await head('/changelog?projection=VAT%20Rates&version=1');
      eq(response.status, 200);
      deq([...response.headers], [...expected.headers]);
      eq(await response.text(), '');
    });

    it('should respond to the projection list with no body', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION);

      const response = await head('/projections');
      eq(response.status, 200);
      eq(response.headers.get('Content-Type'), 'application/json');
      eq(await response.text(), '');
    });

    it('should redirect to the current change set', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);
      const changeSetId = await getChangeSetId('2020 VAT Rates');

      const response = await head('/projections/VAT%20Rates/v1');
      eq(response.status, 307);
      eq(response.headers.get('Location'), `/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}`);
    });

    it('should respond with 304 when the entity tag matches', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);
      const changeSetId = await getChangeSetId('2020 VAT Rates');
      const path = `/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}`;
      const expected = await get(path);

      const response = await head(path, { 'If-None-Match': expected.headers.get('ETag') });
      eq(response.status, 304);
      eq(response.headers.get('ETag'), expected.headers.get('ETag'));
      eq(response.headers.get('Cache-Control'), expected.headers.get('Cache-Control'));
      eq(await response.text(), '');
    });

    it('should respond with 404 and no body for an unknown path', async () => {
      const response = await head('/wombats');
      eq(response.status, 404);
      eq(response.headers.get('Content-Type'), 'application/json');
      eq(await response.text(), '');
    });

    it('should respond with 404 and no body when the projection does not exist', async () => {
      const response = await head('/projections/VAT%20Rates/v1?fby_change_set_id=1');
      eq(response.status, 404);
      eq(await response.text(), '');
    });

    it('should respond with 400 and no body when the database rejects a parameter', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);
      const changeSetId = await getChangeSetId('2020 VAT Rates');

      const response = await head(`/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}&above=abc`);
      eq(response.status, 400);
      eq(await response.text(), '');
    });

    it('should respond with the Cache-Control of GET', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1);

      for (const route of ['/projections', '/projections/VAT%20Rates/v1', '/openapi.json', '/wombats']) {
        const expected = await get(route);

        const response = await head(route);
        eq(response.status, expected.status, route);
        eq(response.headers.get('Cache-Control'), 'no-cache', route);
        deq([...response.headers], [...expected.headers], route);
      }
    });

    async function head(path, headers) {
      return filby.fetchProjections(new Request(`http://localhost${path}`, { method: 'HEAD', headers }));
    }
  });

  describe('OpenAPI', () => {

    const ajv = new Ajv();
    ajvFormats(ajv);

    it('should serve a document that validates against the OpenAPI 3.1 schema', async (t) => {
      await filby.applyYaml(t.name, ADD_ENUM, ADD_ENTITY, ADD_ROOT_PROJECTION, transform(ADD_PROJECTION).set('0.version', 2), ADD_PARK_ENTITIES, ADD_NESTED_PROJECTION, ADD_SAMPLE_ENTITY, ADD_SAMPLE_PROJECTION);

      const response = await get('/openapi.json');
      eq(response.status, 200);
      eq(response.headers.get('Content-Type'), 'application/json');
      eq(response.headers.get('Cache-Control'), 'no-cache');
      eq(response.headers.get('ETag'), null);
      const document = await response.json();
      eq(document.openapi, '3.1.0');
      deq(Object.keys(document.paths), ['/projections', '/changelog', '/changeset', '/projections/Parks/v1', '/projections/Samples/v1', '/projections/VAT%20Rates/v1', '/projections/VAT%20Rates/v2']);
      const { valid, errors } = await new Validator().validate(document);
      deq(errors, undefined);
      eq(valid, true);
    });

    it('should leave out dropped projections', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, transform(ADD_PROJECTION).set('0.version', 2), DROP_PROJECTION);

      const { paths } = await getDocument();
      deq(Object.keys(paths), ['/projections', '/changelog', '/changeset', '/projections/VAT%20Rates/v2']);
    });

    it('should describe the projection list', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_ROOT_PROJECTION).set('0.description', 'Rates of VAT'), transform(ADD_PROJECTION).set('0.version', 2));

      const { paths, components } = await getDocument();
      const { get: operation } = paths['/projections'];
      eq(operation.operationId, 'getProjections');
      eq(operation.parameters, undefined);
      deq(Object.keys(operation.responses), ['200']);
      deq(Object.keys(operation.responses['200'].headers), ['Cache-Control']);
      deq(operation.responses['200'].content['application/json'].schema, { type: 'array', items: { $ref: '#/components/schemas/Projection' } });
      deq(components.schemas.Projection, {
        type: 'object',
        properties: {
          name: { type: 'string' },
          version: { type: 'integer' },
          description: { type: ['string', 'null'] },
        },
        required: ['name', 'version', 'description'],
        additionalProperties: false,
      });

      const validate = ajv.compile({ type: 'array', items: components.schemas.Projection, minItems: 2 });
      const projections = await (await get('/projections')).json();
      eq(validate(projections), true, JSON.stringify(validate.errors));
    });

    it('should describe the change log', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1, ADD_CHANGE_SET_2);

      const { paths, components } = await getDocument();
      const { get: operation } = paths['/changelog'];
      eq(operation.operationId, 'getChangeLog');
      deq(operation.parameters, [
        { name: 'projection', in: 'query', required: true, schema: { type: 'string' } },
        { name: 'version', in: 'query', required: true, schema: { type: 'integer' } },
        { name: 'since', in: 'query', schema: { type: 'integer' } },
        { name: 'If-None-Match', in: 'header', description: 'Entity tags from earlier responses, to revalidate against the ETag', schema: { type: 'string' } },
      ]);
      deq(Object.keys(operation.responses), ['200', '304', '400', '404', '410']);
      deq(Object.keys(operation.responses['200'].headers), ['ETag', 'Last-Modified', 'Cache-Control']);
      deq(Object.keys(operation.responses['304'].headers), ['ETag', 'Last-Modified', 'Cache-Control']);
      eq(operation.responses['304'].content, undefined);
      deq(operation.responses['200'].content['application/json'].schema, { type: 'array', items: { $ref: '#/components/schemas/ChangeSet' } });
      deq(operation.responses['400'].content['application/json'].schema, { $ref: '#/components/schemas/Error' });
      deq(operation.responses['404'].content['application/json'].schema, { $ref: '#/components/schemas/Error' });
      deq(operation.responses['410'].content['application/json'].schema, { $ref: '#/components/schemas/Error' });
      deq(Object.keys(operation.responses['400'].headers), ['Cache-Control']);
      deq(Object.keys(operation.responses['404'].headers), ['Cache-Control']);
      deq(Object.keys(operation.responses['410'].headers), ['Cache-Control']);
      deq(components.schemas.ChangeSet, {
        type: 'object',
        properties: {
          id: { type: 'integer' },
          effective: { type: 'string', format: 'date-time' },
          description: { type: 'string' },
          lastModified: { type: 'string', format: 'date-time' },
          entityTag: { type: 'string' },
          reissuedFrom: { type: 'integer' },
        },
        required: ['id', 'effective', 'description', 'lastModified', 'entityTag'],
        additionalProperties: false,
      });
      deq(components.schemas.Error, { type: 'object', properties: { error: { type: 'string' } }, required: ['error'], additionalProperties: false });

      const validate = ajv.compile({ type: 'array', items: components.schemas.ChangeSet, minItems: 2 });
      const changeLog = await (await get('/changelog?projection=VAT%20Rates&version=1')).json();
      eq(validate(changeLog), true, JSON.stringify(validate.errors));
    });

    it('should describe the change set in force', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_CHANGE_SET_1, ADD_CHANGE_SET_2);

      const { paths, components } = await getDocument();
      const { get: operation } = paths['/changeset'];
      eq(operation.operationId, 'getChangeSetInForce');
      deq(operation.parameters, [
        { name: 'projection', in: 'query', schema: { type: 'string' } },
        { name: 'version', in: 'query', schema: { type: 'integer' } },
        { name: 'at', in: 'query', schema: { type: 'string', format: 'date-time' } },
        { name: 'If-None-Match', in: 'header', description: 'Entity tags from earlier responses, to revalidate against the ETag', schema: { type: 'string' } },
      ]);
      deq(Object.keys(operation.responses), ['200', '304', '400', '404', '410']);
      deq(Object.keys(operation.responses['200'].headers), ['ETag', 'Last-Modified', 'Cache-Control']);
      deq(Object.keys(operation.responses['304'].headers), ['ETag', 'Last-Modified', 'Cache-Control']);
      deq(operation.responses['200'].content['application/json'].schema, { $ref: '#/components/schemas/ChangeSet' });
      for (const status of ['400', '404', '410']) {
        deq(operation.responses[status].content['application/json'].schema, { $ref: '#/components/schemas/Error' });
        deq(Object.keys(operation.responses[status].headers), ['Cache-Control']);
      }

      const validate = ajv.compile(components.schemas.ChangeSet);
      for (const query of ['', '?projection=VAT%20Rates&version=1&at=2020-06-01T00:00:00Z']) {
        const changeSet = await (await get(`/changeset${query}`)).json();
        eq(validate(changeSet), true, JSON.stringify(validate.errors));
      }
    });

    it('should describe a root projection', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_ROOT_PROJECTION).set('0.description', 'Rates of VAT'));

      const { paths } = await getDocument();
      const { get: operation } = paths['/projections/VAT%20Rates/v1'];
      eq(operation.operationId, 'get_vat_rates_v1');
      eq(operation.summary, 'VAT Rates v1');
      eq(operation.description, 'Rates of VAT');
      deq(operation.parameters, [
        { name: 'fby_change_set_id', in: 'query', schema: { type: 'integer' } },
        { name: 'fby_at', in: 'query', schema: { type: 'string', format: 'date-time' } },
        { name: 'type', in: 'query', schema: { type: 'string' } },
        { name: 'prefix', in: 'query', schema: { type: 'string' } },
        { name: 'types', in: 'query', schema: { type: 'array', items: { type: 'string' } }, style: 'form', explode: true },
        { name: 'rate_from', in: 'query', schema: { type: 'string' } },
        { name: 'rate_to', in: 'query', schema: { type: 'string' } },
        { name: 'above', in: 'query', schema: { type: 'string' } },
        { name: 'at_least', in: 'query', schema: { type: 'string' } },
        { name: 'below', in: 'query', schema: { type: 'string' } },
        { name: 'at_most', in: 'query', schema: { type: 'string' } },
        { name: 'fby_page', in: 'query', schema: { type: 'integer', minimum: 1 } },
        { name: 'fby_page_size', in: 'query', schema: { type: 'integer', minimum: 1, default: 2, maximum: 3 } },
        { name: 'fby_exclude', in: 'query', schema: { type: 'array', items: { type: 'string', enum: ['rate'] } }, description: 'The fields, nests and lookups to leave out. The property of each one named is removed from the documents, and a nest or lookup takes everything beneath it. A field of a nest or lookup is named by its path. A key field cannot be left out. Cannot be combined with fby_include', style: 'form', explode: true },
        { name: 'fby_include', in: 'query', schema: { type: 'array', items: { type: 'string', enum: ['type', 'rate', 'fby_shallow'] } }, description: 'The only fields, nests and lookups to return. Every other property is removed from the documents, except for the key fields and the parents of a property that is named. A nest or lookup that is named is returned whole. fby_shallow returns every field of the root, and none of its nests or lookups. After the path of a nest or lookup, it does the same for that nest or lookup. Cannot be combined with fby_exclude', style: 'form', explode: true },
        { name: 'fby_format', in: 'query', schema: { type: 'string', enum: ['json', 'csv'], default: 'json' } },
        { name: 'If-None-Match', in: 'header', description: 'Entity tags from earlier responses, to revalidate against the ETag', schema: { type: 'string' } },
      ]);
      deq(Object.keys(operation.responses), ['200', '304', '307', '400', '404', '410', '500']);
      deq(Object.keys(operation.responses['200'].headers), ['ETag', 'Last-Modified', 'Cache-Control', 'X-Total-Count', 'Link']);
      deq(Object.keys(operation.responses['304'].headers), ['ETag', 'Last-Modified', 'Cache-Control']);
      eq(operation.responses['304'].content, undefined);
      deq(Object.keys(operation.responses['307'].headers), ['Location', 'Cache-Control']);
      deq(operation.responses['400'].content['application/json'].schema, { $ref: '#/components/schemas/Error' });
      deq(operation.responses['404'].content['application/json'].schema, { $ref: '#/components/schemas/Error' });
      deq(operation.responses['410'].content['application/json'].schema, { $ref: '#/components/schemas/Error' });
      deq(Object.keys(operation.responses['400'].headers), ['Cache-Control']);
      deq(Object.keys(operation.responses['404'].headers), ['Cache-Control']);
      deq(Object.keys(operation.responses['410'].headers), ['Cache-Control']);
    });

    it('should omit the projection description when there is none', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION);

      const { paths } = await getDocument();
      eq(paths['/projections/VAT%20Rates/v1'].get.description, undefined);
    });

    it('should publish the paging parameters without a default or maximum when the projection has no paging', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_ROOT_PROJECTION).del('0.paging'));

      const { paths } = await getDocument();
      const { parameters } = paths['/projections/VAT%20Rates/v1'].get;
      deq(parameters.map(({ name }) => name), ['fby_change_set_id', 'fby_at', 'type', 'prefix', 'types', 'rate_from', 'rate_to', 'above', 'at_least', 'below', 'at_most', 'fby_page', 'fby_page_size', 'fby_exclude', 'fby_include', 'fby_format', 'If-None-Match']);
      deq(parameters.filter(({ name }) => ['fby_page', 'fby_page_size'].includes(name)), [
        { name: 'fby_page', in: 'query', schema: { type: 'integer', minimum: 1 } },
        { name: 'fby_page_size', in: 'query', schema: { type: 'integer', minimum: 1 } },
      ]);
    });

    it('should describe the documents of a nested projection', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_PARK_ENTITIES, ADD_NESTED_PROJECTION, ADD_PARK_CHANGE_SET);
      const changeSetId = await getChangeSetId('2019 Parks');

      const { paths } = await getDocument();
      deq(paths['/projections/VAT%20Rates/v1'].get.responses['200'].content['application/json'].schema, {
        type: 'array',
        items: {
          type: 'object',
          properties: { type: { type: 'string' }, rate: { type: ['string', 'null'] } },
          required: ['type'],
          additionalProperties: false,
        },
      });
      const { schema } = paths['/projections/Parks/v1'].get.responses['200'].content['application/json'];
      deq(schema, {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            code: { type: 'string' },
            name: { type: ['string', 'null'] },
            seasons: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  type: { type: 'string' },
                  start: { type: 'string', format: 'date-time' },
                  end: { type: ['string', 'null'], format: 'date-time' },
                  rates: {
                    type: 'array',
                    items: {
                      type: 'object',
                      properties: { band: { type: 'string' }, amount: { type: ['string', 'null'] } },
                      required: ['band'],
                      additionalProperties: false,
                    },
                  },
                },
                required: ['type', 'start', 'rates'],
                additionalProperties: false,
              },
            },
          },
          required: ['code', 'seasons'],
          additionalProperties: false,
        },
      });

      const documents = await (await get(`/projections/Parks/v1?fby_change_set_id=${changeSetId}`)).json();
      eq(documents.length, 2);
      const validate = ajv.compile(schema);
      eq(validate(documents), true, JSON.stringify(validate.errors));
      eq(validate([{ code: 'DC', name: 'Devon Cliffs', seasons: [{ type: 'Guests', start: '2019-03-15T00:00:00.000Z', end: '2019-11-15T00:00:00.000Z', rates: [], park_code: 'DC' }] }]), false);
      eq(validate([{ code: 'DC', name: 'Devon Cliffs', seasons: [{ type: 'Guests', start: '2019-03-15T00:00:00.000Z', end: '2019-11-15T00:00:00.000Z', rates: [{ band: 'A', amount: '120.00', park_code: 'DC' }] }] }]), false);
    });

    it('should describe the documents of a projection with lookups', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).set('0.nest.seasons.lookup', { park: { entity: 'park@1', on: { code: 'park_code' } } }), ADD_PARK_CHANGE_SET);
      const changeSetId = await getChangeSetId('2019 Parks');

      const { paths } = await getDocument();
      const { schema } = paths['/projections/Parks/v1'].get.responses['200'].content['application/json'];
      deq(schema.items.properties.seasons.items.properties.park, {
        anyOf: [
          { type: 'object', properties: { name: { type: ['string', 'null'] } }, required: [], additionalProperties: false },
          { type: 'null' },
        ],
      });
      deq(schema.items.properties.seasons.items.required, ['type', 'start', 'rates', 'park']);

      const documents = await (await get(`/projections/Parks/v1?fby_change_set_id=${changeSetId}&code=DC`)).json();
      deq(documents[0].seasons.map((season) => season.park), [{ name: 'Devon Cliffs' }, { name: 'Devon Cliffs' }, { name: 'Devon Cliffs' }]);
      const validate = ajv.compile(schema);
      eq(validate(documents), true, JSON.stringify(validate.errors));
      eq(validate([{ code: 'DC', name: 'Devon Cliffs', seasons: [{ type: 'Guests', start: '2019-03-15T00:00:00.000Z', rates: [], park: null }] }]), true, JSON.stringify(validate.errors));
      eq(validate([{ code: 'DC', name: 'Devon Cliffs', seasons: [{ type: 'Guests', start: '2019-03-15T00:00:00.000Z', rates: [], park: { code: 'DC', name: 'Devon Cliffs' } }] }]), false);
      eq(validate([{ code: 'DC', name: 'Devon Cliffs', seasons: [{ type: 'Guests', start: '2019-03-15T00:00:00.000Z', rates: [] }] }]), false);
    });

    it('should describe the documents of a projection with nests and lookups beneath a lookup', async (t) => {
      const park = { entity: 'park@1', on: { code: 'park_code' }, fields: [], lookup: { twin: { entity: 'park@1', on: { code: 'code' } } }, nest: { rates: { entity: 'rate@1', on: { park_code: 'code' }, fields: ['band'] } } };
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, transform(ADD_NESTED_PROJECTION).set('0.nest.seasons.lookup', { park }), ADD_PARK_CHANGE_SET);
      const changeSetId = await getChangeSetId('2019 Parks');

      const { paths } = await getDocument();
      const { schema } = paths['/projections/Parks/v1'].get.responses['200'].content['application/json'];
      const twin = { anyOf: [{ type: 'object', properties: { name: { type: ['string', 'null'] } }, required: [], additionalProperties: false }, { type: 'null' }] };
      const rates = { type: 'array', items: { type: 'object', properties: { band: { type: 'string' } }, required: ['band'], additionalProperties: false } };
      deq(schema.items.properties.seasons.items.properties.park, {
        anyOf: [
          { type: 'object', properties: { rates, twin }, required: ['rates', 'twin'], additionalProperties: false },
          { type: 'null' },
        ],
      });

      const documents = await (await get(`/projections/Parks/v1?fby_change_set_id=${changeSetId}&code=PV`)).json();
      deq(documents[0].seasons.map((season) => season.park), [{ rates: [{ band: 'A' }], twin: { name: 'Primrose Valley' } }]);
      const validate = ajv.compile(schema);
      eq(validate(documents), true, JSON.stringify(validate.errors));
    });

    it('should describe the documents of a projection with selected fields', async (t) => {
      const lookup = { park: { entity: 'park@1', on: { code: 'park_code' }, fields: ['code', 'name'] } };
      const projection = transform(transform(transform(ADD_NESTED_PROJECTION).set('0.fields', ['name'])).set('0.nest.seasons.fields', ['end', 'type'])).set('0.nest.seasons.lookup', lookup);
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, projection, ADD_PARK_CHANGE_SET);
      const changeSetId = await getChangeSetId('2019 Parks');

      const { paths } = await getDocument();
      const { get: operation } = paths['/projections/Parks/v1'];
      deq(operation.parameters.map(({ name, schema }) => [name, schema.type]), [['fby_change_set_id', 'integer'], ['fby_at', 'string'], ['code', 'string'], ['fby_page', 'integer'], ['fby_page_size', 'integer'], ['fby_exclude', 'array'], ['fby_include', 'array'], ['fby_format', 'string'], ['If-None-Match', 'string']]);
      const { schema } = operation.responses['200'].content['application/json'];
      deq(schema, {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            name: { type: ['string', 'null'] },
            seasons: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  end: { type: ['string', 'null'], format: 'date-time' },
                  type: { type: 'string' },
                  rates: {
                    type: 'array',
                    items: {
                      type: 'object',
                      properties: { band: { type: 'string' }, amount: { type: ['string', 'null'] } },
                      required: ['band'],
                      additionalProperties: false,
                    },
                  },
                  park: {
                    anyOf: [
                      { type: 'object', properties: { code: { type: 'string' }, name: { type: ['string', 'null'] } }, required: ['code'], additionalProperties: false },
                      { type: 'null' },
                    ],
                  },
                },
                required: ['type', 'rates', 'park'],
                additionalProperties: false,
              },
            },
          },
          required: ['seasons'],
          additionalProperties: false,
        },
      });

      const documents = await (await get(`/projections/Parks/v1?fby_change_set_id=${changeSetId}&code=DC`)).json();
      deq(documents.map((document) => Object.keys(document)), [['name', 'seasons']]);
      deq(documents[0].seasons.map((season) => Object.keys(season)), [['end', 'type', 'rates', 'park'], ['end', 'type', 'rates', 'park'], ['end', 'type', 'rates', 'park']]);
      const validate = ajv.compile(schema);
      eq(validate(documents), true, JSON.stringify(validate.errors));
      eq(validate([{ code: 'DC', name: 'Devon Cliffs', seasons: [] }]), false);
    });

    it('should map field types to what node-pg emits', async (t) => {
      await filby.applyYaml(t.name, ADD_ENUM, ADD_SAMPLE_ENTITY, ADD_SAMPLE_PROJECTION, ADD_SAMPLE_CHANGE_SET);
      const changeSetId = await getChangeSetId('2020 Samples');

      const { paths } = await getDocument();
      const { schema } = paths['/projections/Samples/v1'].get.responses['200'].content['application/json'];
      deq(schema.items.properties, {
        id: { type: 'integer' },
        big: { type: 'string' },
        amount: { type: 'string' },
        ratio: { type: ['number', 'null'] },
        flag: { type: 'boolean' },
        day: { type: 'string', format: 'date' },
        occurred: { type: 'string', format: 'date-time' },
        code: { type: 'string' },
        ref: { type: 'string', format: 'uuid' },
        extra: {},
        tags: { type: ['array', 'null'], items: { type: 'string' } },
        category: { anyOf: [{ type: 'string', enum: ['standard', 'reduced', 'zero'] }, { type: 'null' }] },
        span: {},
      });
      deq(schema.items.required, ['id', 'big', 'amount', 'flag', 'day', 'occurred', 'code', 'ref', 'span']);

      const documents = await (await get(`/projections/Samples/v1?fby_change_set_id=${changeSetId}`)).json();
      eq(documents.length, 2);
      eq(documents[0].big, '9007199254740993');
      eq(documents[0].amount, '12.34');
      deq(documents[0].tags, ['x', 'y']);
      eq(documents[1].category, null);
      const validate = ajv.compile(schema);
      eq(validate(documents), true, JSON.stringify(validate.errors));
    });

    it('should describe each field as the string or number its entity declares', async (t) => {
      const parameters = { rated: { field: 'rating', match: 'gte' }, visitors: { field: 'visitors' }, capacity: { field: 'seasons.capacity', match: 'range' }, counts: { field: 'counts', match: 'in' }, percent: { field: 'rate.percent' } };
      await filby.applyYaml(t.name, ADD_JSON_ENTITIES, transform(ADD_JSON_PROJECTION).set('0.parameters', parameters), transform(ADD_JSON_CHANGE_SET).set('0.changes.0.data.0.scores', '{1.50,20.00}'));
      const changeSetId = await getChangeSetId('2020 Parks');

      const { paths } = await getDocument();
      const { parameters: published, responses } = paths['/projections/Parks/v1'].get;
      const { schema } = responses['200'].content['application/json'];
      deq(schema.items.properties, {
        code: { type: 'string' },
        rating: { type: ['number', 'null'] },
        visitors: { type: ['string', 'null'] },
        scores: { type: ['array', 'null'], items: { type: 'number' } },
        ledger: { type: ['array', 'null'], items: { type: 'string' } },
        counts: { type: ['array', 'null'], items: { type: 'integer' } },
        ids: { type: ['array', 'null'], items: { type: 'string' } },
        seasons: {
          type: 'array',
          items: { type: 'object', properties: { type: { type: 'string' }, capacity: { type: ['integer', 'null'] }, turnover: { type: ['string', 'null'] } }, required: ['type'], additionalProperties: false },
        },
        rate: {
          anyOf: [
            { type: 'object', properties: { percent: { type: ['number', 'null'] }, amount: { type: ['string', 'null'] } }, required: [], additionalProperties: false },
            { type: 'null' },
          ],
        },
      });
      deq(published.slice(2, 8), [
        { name: 'rated', in: 'query', schema: { type: 'number' } },
        { name: 'visitors', in: 'query', schema: { type: 'string' } },
        { name: 'capacity_from', in: 'query', schema: { type: 'integer' } },
        { name: 'capacity_to', in: 'query', schema: { type: 'integer' } },
        { name: 'counts', in: 'query', schema: { type: 'array', items: { type: 'integer' } }, style: 'form', explode: true },
        { name: 'percent', in: 'query', schema: { type: 'number' } },
      ]);

      const documents = await (await get(`/projections/Parks/v1?fby_change_set_id=${changeSetId}`)).json();
      const validate = ajv.compile(schema);
      eq(validate(documents), true, JSON.stringify(validate.errors));
      eq(validate([{ ...documents[0], rating: '4.5' }]), false);
      eq(validate([{ ...documents[0], visitors: 1 }]), false);
      eq(validate([{ ...documents[0], counts: [1.5] }]), false);
    });

    it('should describe a projection declared with dependencies', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION);

      const { paths } = await getDocument();
      const { get: operation } = paths['/projections/VAT%20Rates/v1'];
      eq(operation.operationId, 'get_vat_rates_v1');
      deq(operation.parameters, [
        { name: 'fby_change_set_id', in: 'query', schema: { type: 'integer' } },
        { name: 'fby_at', in: 'query', schema: { type: 'string', format: 'date-time' } },
        { name: 'fby_page', in: 'query', schema: { type: 'integer', minimum: 1 } },
        { name: 'fby_page_size', in: 'query', schema: { type: 'integer', minimum: 1 } },
        { name: 'fby_format', in: 'query', schema: { type: 'string', enum: ['json', 'csv'], default: 'json' } },
        { name: 'If-None-Match', in: 'header', description: 'Entity tags from earlier responses, to revalidate against the ETag', schema: { type: 'string' } },
      ]);
      deq(operation.responses['200'].content['application/json'].schema, {
        type: 'array',
        items: {
          type: 'object',
          properties: { type: { type: ['string', 'null'] }, rate: { type: ['string', 'null'] } },
          required: ['type', 'rate'],
          additionalProperties: false,
        },
      });
    });

    it('should describe the rows a custom SQL projection serves', async (t) => {
      const query = `
        SELECT p.code, p.rating, p.rating::DOUBLE PRECISION AS stars, p.visitors, p.ledger, p.counts, s.type, s.capacity, s.turnover, 'standard'::vat_tax_rate AS vat, ARRAY['zero']::vat_tax_rate[] AS vats, DATE '2020-01-01' AS opens
        FROM get_park_v1_aggregate(fby_change_set_id) p
        INNER JOIN get_season_v1_aggregate(fby_change_set_id) s ON s.park_code = p.code
        ORDER BY p.code`;
      const projection = YAML.stringify([{ operation: 'ADD_PROJECTION', name: 'Parks', dependencies: [{ entity: 'park@1' }, { entity: 'season@1' }], query }]);
      await filby.applyYaml(t.name, ADD_ENUM, ADD_JSON_ENTITIES, projection, ADD_JSON_CHANGE_SET);
      const changeSetId = await getChangeSetId('2020 Parks');

      const { paths } = await getDocument();
      const schema = paths['/projections/Parks/v1'].get.responses['200'].content['application/json'].schema;
      deq(schema.items.properties, {
        code: { type: ['string', 'null'] },
        rating: { type: ['string', 'null'] },
        stars: { type: ['number', 'null'] },
        visitors: { type: ['string', 'null'] },
        ledger: { type: ['array', 'null'], items: { type: 'number' } },
        counts: { type: ['array', 'null'], items: { type: 'string' } },
        type: { type: ['string', 'null'] },
        capacity: { type: ['string', 'null'] },
        turnover: { type: ['string', 'null'] },
        vat: { anyOf: [{ type: 'string', enum: ['standard', 'reduced', 'zero'] }, { type: 'null' }] },
        vats: { type: ['array', 'null'], items: { type: 'string', enum: ['standard', 'reduced', 'zero'] } },
        opens: { type: ['string', 'null'], format: 'date' },
      });

      const documents = await (await get(`/projections/Parks/v1?fby_change_set_id=${changeSetId}`)).json();
      deq(documents, [{ code: 'DC', rating: '4.5', stars: 4.5, visitors: '9007199254740993', ledger: [12345678901234567000, 0.5], counts: ['1', '9007199254740991'], type: 'Guests', capacity: '250', turnover: '12345678901234567890.10', vat: 'standard', vats: ['zero'], opens: '2020-01-01' }]);
      const validate = ajv.compile(schema);
      eq(validate(documents), true, JSON.stringify(validate.errors));
      eq(validate([{ ...documents[0], rating: 4.5 }]), false);
      eq(validate([{ ...documents[0], wombat: 1 }]), false);
    });

    it('should describe a custom SQL projection added before its query was declared as an object', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION);
      await filby.withTransaction(async (tx) => {
        await tx.query('UPDATE fby_projection SET query = NULL');
        await tx.query('DELETE FROM fby_projection_column');
      });

      const { paths } = await getDocument();
      deq(paths['/projections/VAT%20Rates/v1'].get.responses['200'].content['application/json'].schema, { type: 'array', items: { type: 'object' } });
    });

    it('should describe the CSV response of a projection without nests', async (t) => {
      const seasons = YAML.stringify([{ operation: 'ADD_PROJECTION', name: 'Seasons', version: 1, root: 'season@1', lookup: { park: { entity: 'park@1', on: { code: 'park_code' } } } }]);
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, transform(ADD_PROJECTION).set('0.version', 2), ADD_PARK_ENTITIES, seasons);

      const { paths } = await getDocument();
      for (const path of ['/projections/VAT%20Rates/v1', '/projections/VAT%20Rates/v2', '/projections/Seasons/v1']) {
        const { parameters, responses } = paths[path].get;
        deq(parameters.find(({ name }) => name === 'fby_format'), { name: 'fby_format', in: 'query', schema: { type: 'string', enum: ['json', 'csv'], default: 'json' } }, path);
        deq(Object.keys(responses['200'].content), ['application/json', 'text/csv'], path);
        deq(responses['200'].content['text/csv'], { schema: { type: 'string' } }, path);
      }
    });

    it('should describe the CSV response of a projection with nests, which a request can leave out', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_NESTED_PROJECTION);

      const { paths } = await getDocument();
      const { parameters, responses } = paths['/projections/Parks/v1'].get;
      deq(parameters.find(({ name }) => name === 'fby_format'), { name: 'fby_format', in: 'query', schema: { type: 'string', enum: ['json', 'csv'], default: 'json' } });
      deq(Object.keys(responses['200'].content), ['application/json', 'text/csv']);
    });

    it('should describe the CSV response of a projection with a nest beneath a lookup', async (t) => {
      const seasons = YAML.stringify([{ operation: 'ADD_PROJECTION', name: 'Seasons', version: 1, root: 'season@1', lookup: { park: { entity: 'park@1', on: { code: 'park_code' }, nest: { rates: { entity: 'rate@1', on: { park_code: 'code' } } } } } }]);
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, seasons);

      const { paths } = await getDocument();
      deq(Object.keys(paths['/projections/Seasons/v1'].get.responses['200'].content), ['application/json', 'text/csv']);
    });

    it('should publish the paging defaults and maximum of a projection declared with dependencies and paging', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, transform(ADD_PROJECTION).set('0.paging', { page_size: 2, page_max: 3 }));

      const { paths } = await getDocument();
      deq(paths['/projections/VAT%20Rates/v1'].get.parameters.filter(({ name }) => ['fby_page', 'fby_page_size'].includes(name)), [
        { name: 'fby_page', in: 'query', schema: { type: 'integer', minimum: 1 } },
        { name: 'fby_page_size', in: 'query', schema: { type: 'integer', minimum: 1, default: 2, maximum: 3 } },
      ]);
    });

    it('should serve the document under the base path', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION);

      const response = await get('/api/openapi.json', { basePath: '/api' });
      eq(response.status, 200);
      const document = await response.json();
      deq(document.servers, [{ url: '/api' }]);
      deq(Object.keys(document.paths), ['/projections', '/changelog', '/changeset', '/projections/VAT%20Rates/v1']);

      const outside = await get('/openapi.json', { basePath: '/api' });
      eq(outside.status, 404);
    });

    it('should remove a trailing slash from the base path in the server url', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION);

      const response = await get('/api/openapi.json', { basePath: '/api/' });
      eq(response.status, 200);
      const document = await response.json();
      deq(document.servers, [{ url: '/api' }]);
    });

    it('should omit servers when there is no base path', async () => {
      const document = await getDocument();
      eq(document.servers, undefined);
    });

    it('should take info from the options', async () => {
      const document = await getDocument({ info: { title: 'Holiday Parks', version: '2.0.0', description: 'Parks and their seasons' } });
      deq(document.info, { title: 'Holiday Parks', version: '2.0.0', description: 'Parks and their seasons' });
    });

    it('should default info', async () => {
      const document = await getDocument();
      deq(document.info, { title: 'Filby', version: '1.0.0' });
    });

    async function getDocument(options) {
      const response = await get('/openapi.json', options);
      eq(response.status, 200);
      return response.json();
    }
  });

  async function get(path, options) {
    return filby.fetchProjections(new Request(`http://localhost${path}`), options);
  }

  async function assertPages(changeSetId, pages) {
    const base = `/projections/VAT%20Rates/v1?fby_change_set_id=${changeSetId}`;
    for (const [query, types, links] of pages) {
      const response = await get(query ? `${base}&${query}` : base);
      eq(response.status, 200, query);
      deq((await response.json()).map(({ type }) => type), types, query);
      eq(response.headers.get('X-Total-Count'), '5', query);
      eq(response.headers.get('Link'), links.length ? links.map(([target, rel]) => `<${base}&${target}>; rel="${rel}"`).join(', ') : null, query);
    }
  }

  async function getChangeSetId(description) {
    const { rows } = await filby.withTransaction((tx) => tx.query('SELECT id FROM fby_change_set WHERE description = $1', [description]));
    return rows[0].id;
  }

  function setRates(rates) {
    const data = Object.entries(rates).map(([type, rate]) => ({ type, rate }));
    return transform(ADD_CHANGE_SET_1).set('0.frames', [{ entity: 'VAT Rate', version: 1, action: 'SET', data }]);
  }

  function vatRates(year, rate) {
    return `
- operation: ADD_CHANGE_SET
  description: ${year} VAT Rates
  effective: ${year}-04-05T00:00:00.000Z
  changes:
    - entity: VAT Rate@1
      action: SET
      data:
        - type: standard
          rate: ${rate}`;
  }

  function parkName(year, name) {
    return `
- operation: ADD_CHANGE_SET
  description: ${year} Parks
  effective: ${year}-10-01T00:00:00.000Z
  changes:
    - entity: park@1
      action: SET
      data:
        - code: DC
          name: ${name}`;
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
