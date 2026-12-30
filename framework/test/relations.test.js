import fs from 'node:fs';
import path from 'node:path';
import { ok, strictEqual as eq, deepEqual as deq, rejects } from 'node:assert';
import { describe, it, before, beforeEach, after } from 'node:test';
import YAML from 'yaml';

import TestFilby from './TestFilby.js';

const config = {
  nukeCustomObjects: async (tx) => {
    await tx.query('DROP FUNCTION IF EXISTS get_vat_rates_v1');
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
  },
};

const ADD_ENTITY = loadYaml('ADD_ENTITY');
const ADD_PROJECTION = loadYaml('ADD_PROJECTION');
const ADD_ROOT_PROJECTION = loadYaml('ADD_ROOT_PROJECTION');
const ADD_PARK_ENTITIES = loadYaml('ADD_PARK_ENTITIES');
const ADD_PARK_CHANGE_SET = loadYaml('ADD_PARK_CHANGE_SET');

const RATES = { entity: 'rate@1', on: { park_code: 'park_code', season_type: 'type' }, order: [{ field: 'band' }] };
const PARK = { entity: 'park@1', on: { code: 'park_code' } };

const ADD_PARKS_PROJECTION = parks({ entity: 'season@1', on: { park_code: 'code' }, order: [{ field: 'start' }, { field: 'type' }], nest: { rates: RATES } });
const ADD_SEASONS_PROJECTION = YAML.stringify([{ operation: 'ADD_PROJECTION', name: 'Seasons', version: 1, root: 'season@1', lookup: { park: PARK }, nest: { 'Day Rates': RATES } }]);
const ADD_EMPTY_SEASONS_PROJECTION = parks({ entity: 'season@1', on: { park_code: 'code' }, fields: [], nest: { rates: RATES }, lookup: { park: PARK } });
const ADD_RESORT_LOOKUP = YAML.stringify([
  { operation: 'ALTER_PROJECTION', name: 'Seasons', version: 1, add: { lookup: { resort: PARK } } },
  { operation: 'ADD_CHANGE_SET', description: '2020 Parks', effective: '2020-01-01T00:00:00.000Z', changes: [{ entity: 'park@1', action: 'SET', data: [{ code: 'DC', name: 'Devon Cliffs Holiday Park' }] }] },
]);

const PARKS = '/projections/Parks/v1';
const SEASONS = '/projections/Seasons/v1';
const VAT_RATES = '/projections/VAT%20Rates/v1';

describe('Relations', () => {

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

  describe('HTTP', () => {

    it('should serve every relation to a request with neither parameter', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_PARKS_PROJECTION, ADD_PARK_CHANGE_SET);

      const [park] = await getDocuments(PARKS, 'code=DC');
      deq(Object.keys(park), ['code', 'name', 'seasons']);
      deq(park.seasons.map((season) => Object.keys(season)), [['type', 'start', 'end', 'rates'], ['type', 'start', 'end', 'rates'], ['type', 'start', 'end', 'rates']]);
      deq(park.seasons[0].rates, [{ band: 'A', amount: '120.00' }, { band: 'B', amount: '80.00' }]);
    });

    it('should leave out an excluded relation and serve the others', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_SEASONS_PROJECTION, ADD_PARK_CHANGE_SET);

      const all = await getDocuments(SEASONS);
      eq(all.length, 4);
      deq(await getDocuments(SEASONS, 'fby_exclude=park'), all.map(({ park, ...season }) => season));
      deq(await getDocuments(SEASONS, 'fby_exclude=day_rates'), all.map(({ day_rates, ...season }) => season));
    });

    it('should leave out every relation beneath an excluded relation', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_PARKS_PROJECTION, ADD_PARK_CHANGE_SET);

      const all = await getDocuments(PARKS);
      deq(await getDocuments(PARKS, 'fby_exclude=seasons'), all.map(({ seasons, ...park }) => park));
    });

    it('should leave out a relation excluded beneath another and keep its parent', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_PARKS_PROJECTION, ADD_PARK_CHANGE_SET);

      const all = await getDocuments(PARKS);
      deq(await getDocuments(PARKS, 'fby_exclude=seasons.rates'), all.map(withoutRates));
    });

    it('should serve an excluding request a relation that ALTER_PROJECTION adds later', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_SEASONS_PROJECTION, ADD_PARK_CHANGE_SET, ADD_RESORT_LOOKUP);

      const [season] = await getDocuments(SEASONS, 'fby_exclude=park', '2020 Parks');
      deq(Object.keys(season), ['park_code', 'type', 'start', 'end', 'day_rates', 'resort']);
    });

    it('should accept the exclusion of a relation at a change set from before it was added', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_SEASONS_PROJECTION, ADD_PARK_CHANGE_SET, ADD_RESORT_LOOKUP);

      const [season] = await getDocuments(SEASONS, 'fby_exclude=resort');
      deq(Object.keys(season), ['park_code', 'type', 'start', 'end', 'day_rates', 'park']);
    });

    it('should serve exactly the included relations', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_SEASONS_PROJECTION, ADD_PARK_CHANGE_SET);

      const all = await getDocuments(SEASONS);
      deq(await getDocuments(SEASONS, 'fby_include=park'), all.map(({ day_rates, ...season }) => season));
      deq(await getDocuments(SEASONS, 'fby_include=day_rates'), all.map(({ park, ...season }) => season));
    });

    it('should not serve an including request a relation that ALTER_PROJECTION adds later', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_SEASONS_PROJECTION, ADD_PARK_CHANGE_SET, ADD_RESORT_LOOKUP);

      const [season] = await getDocuments(SEASONS, 'fby_include=park', '2020 Parks');
      deq(Object.keys(season), ['park_code', 'type', 'start', 'end', 'park']);
    });

    it('should not bring the relations beneath an included relation', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_PARKS_PROJECTION, ADD_PARK_CHANGE_SET);

      const all = await getDocuments(PARKS);
      deq(await getDocuments(PARKS, 'fby_include=seasons'), all.map(withoutRates));
    });

    it('should bring the parents of a relation included beneath them', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_PARKS_PROJECTION, ADD_PARK_CHANGE_SET);

      deq(await getDocuments(PARKS, 'fby_include=seasons.rates'), await getDocuments(PARKS));
    });

    it('should serve the root records alone for fby_root_only', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_PARKS_PROJECTION, ADD_PARK_CHANGE_SET);

      deq(await getDocuments(PARKS, 'fby_include=fby_root_only'), [
        { code: 'DC', name: 'Devon Cliffs' },
        { code: 'GA', name: 'Greenacres' },
        { code: 'PV', name: 'Primrose Valley' },
      ]);
    });

    it('should accept fby_root_only for a projection that declares no relations', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, parks(undefined), ADD_PARK_CHANGE_SET);

      deq(await getDocuments(PARKS, 'fby_include=fby_root_only'), await getDocuments(PARKS));
    });

    it('should take several relations from a repeated parameter, in any order', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_SEASONS_PROJECTION, ADD_PARK_CHANGE_SET);

      const all = await getDocuments(SEASONS);
      const rootOnly = await getDocuments(SEASONS, 'fby_include=fby_root_only');
      deq(await getDocuments(SEASONS, 'fby_include=park&fby_include=day_rates'), all);
      deq(await getDocuments(SEASONS, 'fby_include=day_rates&fby_include=park'), all);
      deq(await getDocuments(SEASONS, 'fby_exclude=park&fby_exclude=day_rates'), rootOnly);
      deq(await getDocuments(SEASONS, 'fby_exclude=day_rates&fby_exclude=park'), rootOnly);
    });

    it('should match the names of a path in canonical form', async (t) => {
      const projection = parks({ entity: 'season@1', on: { park_code: 'code' }, nest: { 'Day Rates': RATES } }, 'Park Seasons');
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, projection, ADD_PARK_CHANGE_SET);

      const all = await getDocuments(PARKS);
      ok(all.some((park) => park.park_seasons.some((season) => season.day_rates.length > 0)));
      deq(await getDocuments(PARKS, 'fby_include=Park%20Seasons.Day%20Rates'), all);
      deq(await getDocuments(PARKS, 'fby_include=park_seasons.day_rates'), all);
      deq(await getDocuments(PARKS, 'fby_exclude=PARK%20SEASONS.day_rates'), all.map((park) => ({ ...park, park_seasons: park.park_seasons.map(({ day_rates, ...season }) => season) })));
    });

    it('should filter by a field of a relation that is left out', async (t) => {
      const [projection] = YAML.parse(ADD_PARKS_PROJECTION);
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, YAML.stringify([{ ...projection, parameters: { season_type: { field: 'seasons.type' } } }]), ADD_PARK_CHANGE_SET);

      deq(await getDocuments(PARKS, 'season_type=Owners&fby_include=fby_root_only'), [{ code: 'DC', name: 'Devon Cliffs' }]);
      deq(await getDocuments(PARKS, 'season_type=Owners&fby_exclude=seasons'), [{ code: 'DC', name: 'Devon Cliffs' }]);
    });

    it('should keep both parameters on the redirect to the current change set', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_SEASONS_PROJECTION, ADD_PARK_CHANGE_SET);
      const changeSetId = await getChangeSetId('2019 Parks');

      for (const [query, kept] of [['fby_include=park&fby_include=day_rates', 'fby_include=day_rates&fby_include=park'], ['fby_exclude=park&fby_exclude=day_rates', 'fby_exclude=day_rates&fby_exclude=park'], ['fby_include=fby_root_only', 'fby_include=fby_root_only']]) {
        const response = await get(`${SEASONS}?${query}`);
        eq(response.status, 307, query);
        eq(response.headers.get('Location'), `${SEASONS}?fby_change_set_id=${changeSetId}&${kept}`, query);
      }
    });

    it('should keep both parameters on the links to other pages', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_PARKS_PROJECTION, ADD_PARK_CHANGE_SET);
      const changeSetId = await getChangeSetId('2019 Parks');

      const response = await get(`${PARKS}?fby_change_set_id=${changeSetId}&fby_exclude=seasons.rates&fby_page_size=2`);
      eq(response.status, 200);
      eq(response.headers.get('Link'), `<${PARKS}?fby_change_set_id=${changeSetId}&fby_exclude=seasons.rates&fby_page=2&fby_page_size=2>; rel="next"`);
    });

    it('should respond with 400 when fby_include is combined with fby_exclude', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_SEASONS_PROJECTION, ADD_PARK_CHANGE_SET);

      await assertRefused(SEASONS, 'fby_include=park&fby_exclude=day_rates', "Query parameter 'fby_include' cannot be combined with 'fby_exclude'");
      await assertRefused(SEASONS, 'fby_exclude=day_rates&fby_include=park', "Query parameter 'fby_include' cannot be combined with 'fby_exclude'");
    });

    it('should respond with 400 for an empty value', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_SEASONS_PROJECTION, ADD_PARK_CHANGE_SET);

      await assertRefused(SEASONS, 'fby_include=', "Query parameter 'fby_include' must not be empty");
      await assertRefused(SEASONS, 'fby_include', "Query parameter 'fby_include' must not be empty");
      await assertRefused(SEASONS, 'fby_include=park&fby_include=', "Query parameter 'fby_include' must not be empty");
      await assertRefused(SEASONS, 'fby_exclude=', "Query parameter 'fby_exclude' must not be empty");
      await assertRefused(SEASONS, 'fby_exclude=park&fby_exclude=', "Query parameter 'fby_exclude' must not be empty");
    });

    it('should respond with 400 for a name that matches no relation', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_PARKS_PROJECTION, ADD_PARK_CHANGE_SET);

      await assertRefused(PARKS, 'fby_include=rates', "Projection 'Parks v1' has no relation 'rates'; existing relations are 'seasons', 'seasons.rates'");
      await assertRefused(PARKS, 'fby_exclude=seasons.park', "Projection 'Parks v1' has no relation 'seasons.park'; existing relations are 'seasons', 'seasons.rates'");
      await assertRefused(PARKS, 'fby_include=seasons&fby_include=name', "Projection 'Parks v1' has no relation 'name'; existing relations are 'seasons', 'seasons.rates'");
    });

    it('should respond with 400 for a name that matches no relation of a projection without relations', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, parks(undefined), ADD_PARK_CHANGE_SET);

      await assertRefused(PARKS, 'fby_exclude=seasons', "Projection 'Parks v1' has no relation 'seasons'; it has no relations");
    });

    it('should respond with 400 for a comma-separated list', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_SEASONS_PROJECTION, ADD_PARK_CHANGE_SET);

      await assertRefused(SEASONS, 'fby_include=park,day_rates', "Projection 'Seasons v1' has no relation 'park,day_rates'; existing relations are 'day_rates', 'park'");
    });

    it('should respond with 400 for fby_root_only in a list with other names', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_SEASONS_PROJECTION, ADD_PARK_CHANGE_SET);

      await assertRefused(SEASONS, 'fby_include=fby_root_only&fby_include=park', "'fby_root_only' cannot be combined with other relations");
      await assertRefused(SEASONS, 'fby_include=park&fby_include=fby_root_only', "'fby_root_only' cannot be combined with other relations");
    });

    it('should respond with 400 for fby_exclude=fby_root_only', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_SEASONS_PROJECTION, ADD_PARK_CHANGE_SET);

      await assertRefused(SEASONS, 'fby_exclude=fby_root_only', "'fby_root_only' can only be included");
      await assertRefused(SEASONS, 'fby_exclude=park&fby_exclude=fby_root_only', "'fby_root_only' can only be included");
    });

    it('should respond with 400 for either parameter when the projection is declared with dependencies', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION, vatRates());

      for (const query of ['fby_include=fby_root_only', 'fby_include=rates', 'fby_exclude=rates', 'fby_include=fby_root_only&fby_format=csv']) {
        await assertRefused(VAT_RATES, query, "Projection 'VAT Rates v1' is declared with dependencies, so it has no relations to include or exclude", '2020 VAT Rates');
      }
    });

    it('should respond with 400 for a request that leaves a relation without fields with nothing in it', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_EMPTY_SEASONS_PROJECTION, ADD_PARK_CHANGE_SET);
      const message = "Relation 'seasons' has no fields, so it must keep at least one of 'seasons.rates', 'seasons.park'";

      await assertRefused(PARKS, 'fby_include=seasons', message);
      await assertRefused(PARKS, 'fby_exclude=seasons.rates&fby_exclude=seasons.park', message);
    });

    it('should serve a relation without fields that keeps a relation beneath it', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_EMPTY_SEASONS_PROJECTION, ADD_PARK_CHANGE_SET);

      const [included] = await getDocuments(PARKS, 'fby_include=seasons.park&code=DC');
      deq(included.seasons, [{ park: { name: 'Devon Cliffs' } }, { park: { name: 'Devon Cliffs' } }, { park: { name: 'Devon Cliffs' } }]);
      const [excluded] = await getDocuments(PARKS, 'fby_exclude=seasons.rates&code=DC');
      deq(excluded.seasons, included.seasons);
      deq(await getDocuments(PARKS, 'fby_exclude=seasons&code=DC'), [{ code: 'DC', name: 'Devon Cliffs' }]);
    });

    describe('CSV', () => {

      it('should leave out the columns of a lookup that is left out', async (t) => {
        const projection = YAML.stringify([{ operation: 'ADD_PROJECTION', name: 'Seasons', version: 1, root: 'season@1', lookup: { park: PARK, resort: PARK } }]);
        await filby.applyYaml(t.name, ADD_PARK_ENTITIES, projection, ADD_PARK_CHANGE_SET);

        eq(await getHeader(SEASONS, ''), 'park_code,type,start,end,park.name,resort.name');
        eq(await getHeader(SEASONS, 'fby_exclude=park'), 'park_code,type,start,end,resort.name');
        eq(await getHeader(SEASONS, 'fby_include=park'), 'park_code,type,start,end,park.name');
        eq(await getHeader(SEASONS, 'fby_include=fby_root_only'), 'park_code,type,start,end');
      });

      it('should serve a projection that declares nests to a request that leaves them all out', async (t) => {
        await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_SEASONS_PROJECTION, ADD_PARK_CHANGE_SET);
        const changeSetId = await getChangeSetId('2019 Parks');

        const response = await get(`${SEASONS}?fby_change_set_id=${changeSetId}&fby_format=csv&fby_exclude=day_rates`);
        eq(response.status, 200);
        eq(response.headers.get('Content-Type'), 'text/csv; charset=utf-8');
        eq(await response.text(), [
          'park_code,type,start,end,park.name',
          'DC,Guests,2019-02-01T00:00:00.000Z,2019-02-28T00:00:00.000Z,Devon Cliffs',
          'DC,Guests,2019-03-15T00:00:00.000Z,2019-11-15T00:00:00.000Z,Devon Cliffs',
          'DC,Owners,2019-03-01T00:00:00.000Z,2019-11-30T00:00:00.000Z,Devon Cliffs',
          'PV,Guests,2019-03-15T00:00:00.000Z,2019-11-15T00:00:00.000Z,Primrose Valley',
          '',
        ].join('\r\n'));
        eq(await getHeader(SEASONS, 'fby_include=park'), 'park_code,type,start,end,park.name');
        eq(await getHeader(SEASONS, 'fby_include=fby_root_only'), 'park_code,type,start,end');
      });

      it('should serve a projection with a nest beneath a nest to a request that leaves out the outer nest', async (t) => {
        await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_PARKS_PROJECTION, ADD_PARK_CHANGE_SET);

        eq(await getHeader(PARKS, 'fby_exclude=seasons'), 'code,name');
        eq(await getHeader(PARKS, 'fby_include=fby_root_only'), 'code,name');
      });

      it('should respond with 400 for a request that leaves a nest in the response', async (t) => {
        await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_SEASONS_PROJECTION, ADD_PARKS_PROJECTION, ADD_PARK_CHANGE_SET);

        for (const query of ['fby_exclude=park', 'fby_include=day_rates', 'fby_include=park&fby_include=day_rates']) {
          await assertRefused(SEASONS, `${query}&fby_format=csv`, "Projection 'Seasons v1' cannot be served as CSV because it has nests");
        }
        for (const query of ['fby_exclude=seasons.rates', 'fby_include=seasons']) {
          await assertRefused(PARKS, `${query}&fby_format=csv`, "Projection 'Parks v1' cannot be served as CSV because it has nests");
        }
      });

      it('should respond with 400 for a relation that cannot be chosen, as for JSON', async (t) => {
        await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_SEASONS_PROJECTION, ADD_PARK_CHANGE_SET);

        await assertRefused(SEASONS, 'fby_exclude=rates&fby_format=csv', "Projection 'Seasons v1' has no relation 'rates'; existing relations are 'day_rates', 'park'");
        await assertRefused(SEASONS, 'fby_exclude=fby_root_only&fby_format=csv', "'fby_root_only' can only be included");
      });

      async function getHeader(projection, query) {
        const changeSetId = await getChangeSetId('2019 Parks');
        const response = await get(`${projection}?fby_change_set_id=${changeSetId}&fby_format=csv&${query}`);
        eq(response.status, 200, query);
        const [header] = (await response.text()).split('\r\n');
        return header;
      }
    });

    describe('OpenAPI', () => {

      it('should list both parameters for a projection that has relations', async (t) => {
        await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_PARKS_PROJECTION);

        const { parameters, responses } = await getOperation('/projections/Parks/v1');
        deq(parameters.map(({ name }) => name), ['fby_change_set_id', 'fby_at', 'code', 'fby_page', 'fby_page_size', 'fby_exclude', 'fby_include', 'fby_format', 'If-None-Match']);
        deq(parameters.find(({ name }) => name === 'fby_exclude'), {
          name: 'fby_exclude',
          in: 'query',
          schema: { type: 'array', items: { type: 'string', enum: ['seasons', 'seasons.rates'] } },
          description: 'The nests and lookups to leave out. The property of each one named is removed from the documents, with every nest and lookup beneath it. Cannot be combined with fby_include',
          style: 'form',
          explode: true,
        });
        deq(parameters.find(({ name }) => name === 'fby_include'), {
          name: 'fby_include',
          in: 'query',
          schema: { type: 'array', items: { type: 'string', enum: ['seasons', 'seasons.rates', 'fby_root_only'] } },
          description: 'The only nests and lookups to return. The property of every other nest and lookup is removed from the documents, except for the parents of one that is named. fby_root_only removes them all. Cannot be combined with fby_exclude',
          style: 'form',
          explode: true,
        });
        eq(responses['400'].description, 'A missing or malformed query parameter, a change set that does not exist, or fby_at with fby_change_set_id, or fby_include with fby_exclude, or fby_format=csv for a request that leaves a nest in the documents');
      });

      it('should keep describing the default response, with every relation that was required still required', async (t) => {
        await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_PARKS_PROJECTION);

        const { responses } = await getOperation('/projections/Parks/v1');
        const { items: park } = responses['200'].content['application/json'].schema;
        deq(Object.keys(park.properties), ['code', 'name', 'seasons']);
        ok(park.required.includes('seasons'));
        ok(park.properties.seasons.items.required.includes('rates'));
        deq(Object.keys(park.properties.seasons.items.properties.rates.items.properties), ['band', 'amount']);
      });

      it('should list neither parameter for a projection without relations', async (t) => {
        await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_PARK_ENTITIES, parks(undefined));

        for (const path of ['/projections/VAT%20Rates/v1', '/projections/Parks/v1']) {
          const { parameters, responses } = await getOperation(path);
          deq(parameters.filter(({ name }) => ['fby_include', 'fby_exclude'].includes(name)), [], path);
          eq(responses['400'].description, 'A missing or malformed query parameter, a change set that does not exist, or fby_at with fby_change_set_id', path);
        }
      });

      it('should list neither parameter for a projection declared with dependencies', async (t) => {
        await filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION);

        const { parameters } = await getOperation('/projections/VAT%20Rates/v1');
        deq(parameters.filter(({ name }) => ['fby_include', 'fby_exclude'].includes(name)), []);
      });

      async function getOperation(path) {
        const response = await get('/openapi.json');
        eq(response.status, 200);
        const { paths } = await response.json();
        return paths[path].get;
      }
    });

    async function getDocuments(projection, query = '', description = '2019 Parks') {
      const changeSetId = await getChangeSetId(description);
      const response = await get(`${projection}?fby_change_set_id=${changeSetId}&${query}`);
      eq(response.status, 200, query);
      return response.json();
    }

    async function assertRefused(projection, query, message, description = '2019 Parks') {
      const changeSetId = await getChangeSetId(description);
      const response = await get(`${projection}?fby_change_set_id=${changeSetId}&${query}`);
      eq(response.status, 400, query);
      eq(response.headers.get('Content-Type'), 'application/json', query);
      eq(response.headers.get('Cache-Control'), 'no-cache', query);
      deq(await response.json(), { error: message }, query);
    }

    async function get(url) {
      return filby.fetchProjections(new Request(`http://localhost${url}`));
    }
  });

  describe('getDocuments', () => {

    it('should serve every relation when neither option is given', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_PARKS_PROJECTION, ADD_PARK_CHANGE_SET);

      const [park] = await getDocuments('Parks', { parameters: { code: 'DC' } });
      deq(Object.keys(park), ['code', 'name', 'seasons']);
      deq(park.seasons.map((season) => Object.keys(season)), [['type', 'start', 'end', 'rates'], ['type', 'start', 'end', 'rates'], ['type', 'start', 'end', 'rates']]);
    });

    it('should leave out the excluded relations and every relation beneath them', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_PARKS_PROJECTION, ADD_PARK_CHANGE_SET);

      const all = await getDocuments('Parks');
      deq(await getDocuments('Parks', { exclude: ['seasons.rates'] }), all.map(withoutRates));
      deq(await getDocuments('Parks', { exclude: ['seasons'] }), all.map(({ seasons, ...park }) => park));
    });

    it('should serve exactly the included relations and their parents', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_PARKS_PROJECTION, ADD_PARK_CHANGE_SET);

      const all = await getDocuments('Parks');
      deq(await getDocuments('Parks', { include: ['seasons'] }), all.map(withoutRates));
      deq(await getDocuments('Parks', { include: ['seasons.rates'] }), all);
    });

    it('should take several relations in any order and match their names in canonical form', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_SEASONS_PROJECTION, ADD_PARK_CHANGE_SET);

      const all = await getDocuments('Seasons');
      deq(await getDocuments('Seasons', { include: ['Day Rates', 'park'] }), all);
      deq(await getDocuments('Seasons', { include: ['Park'] }), all.map(({ day_rates, ...season }) => season));
      deq(await getDocuments('Seasons', { exclude: ['park', 'DAY RATES'] }), all.map(({ park, day_rates, ...season }) => season));
    });

    it('should serve the root records alone for fby_root_only', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_PARKS_PROJECTION, ADD_PARK_CHANGE_SET);

      deq(await getDocuments('Parks', { include: ['fby_root_only'], parameters: { code: 'DC' } }), [{ code: 'DC', name: 'Devon Cliffs' }]);
    });

    it('should count the documents whatever relations are left out', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_PARKS_PROJECTION, ADD_PARK_CHANGE_SET);
      const projection = await filby.getProjection('Parks', 1);

      const { documents, total } = await filby.getDocuments(projection, await getChangeSetId('2019 Parks'), { include: ['fby_root_only'], pageSize: 1 });
      eq(documents.length, 1);
      eq(total, 3);
    });

    it('should reject include combined with exclude', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_SEASONS_PROJECTION, ADD_PARK_CHANGE_SET);

      await assertRejected('Seasons', { include: ['park'], exclude: ['day_rates'] }, "Option 'include' cannot be combined with 'exclude'");
    });

    it('should reject an option that names no relation', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_SEASONS_PROJECTION, ADD_PARK_CHANGE_SET);

      await assertRejected('Seasons', { include: [] }, "Option 'include' must be a list of one or more relations");
      await assertRejected('Seasons', { include: ['park', ''] }, "Option 'include' must be a list of one or more relations");
      await assertRejected('Seasons', { include: 'park' }, "Option 'include' must be a list of one or more relations");
      await assertRejected('Seasons', { exclude: [] }, "Option 'exclude' must be a list of one or more relations");
      await assertRejected('Seasons', { exclude: [''] }, "Option 'exclude' must be a list of one or more relations");
    });

    it('should reject a name that matches no relation', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_PARKS_PROJECTION, ADD_PARK_CHANGE_SET);

      await assertRejected('Parks', { include: ['rates'] }, "Projection 'Parks v1' has no relation 'rates'; existing relations are 'seasons', 'seasons.rates'");
      await assertRejected('Parks', { exclude: ['seasons', 'seasons.park'] }, "Projection 'Parks v1' has no relation 'seasons.park'; existing relations are 'seasons', 'seasons.rates'");
    });

    it('should reject fby_root_only in a list with other names', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_SEASONS_PROJECTION, ADD_PARK_CHANGE_SET);

      await assertRejected('Seasons', { include: ['fby_root_only', 'park'] }, "'fby_root_only' cannot be combined with other relations");
    });

    it('should reject the exclusion of fby_root_only', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_SEASONS_PROJECTION, ADD_PARK_CHANGE_SET);

      await assertRejected('Seasons', { exclude: ['fby_root_only'] }, "'fby_root_only' can only be included");
    });

    it('should reject either option when the projection is declared with dependencies', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION, vatRates());
      const message = "Projection 'VAT Rates v1' is declared with dependencies, so it has no relations to include or exclude";

      await assertRejected('VAT Rates', { include: ['fby_root_only'] }, message, '2020 VAT Rates');
      await assertRejected('VAT Rates', { exclude: ['rates'] }, message, '2020 VAT Rates');
    });

    it('should reject a request that leaves a relation without fields with nothing in it', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_EMPTY_SEASONS_PROJECTION, ADD_PARK_CHANGE_SET);
      const message = "Relation 'seasons' has no fields, so it must keep at least one of 'seasons.rates', 'seasons.park'";

      await assertRejected('Parks', { include: ['seasons'] }, message);
      await assertRejected('Parks', { exclude: ['seasons.park', 'seasons.rates'] }, message);
    });

    async function getDocuments(name, options, description = '2019 Parks') {
      const projection = await filby.getProjection(name, 1);
      const { documents } = await filby.getDocuments(projection, await getChangeSetId(description), options);
      return documents;
    }

    async function assertRejected(name, options, message, description) {
      await rejects(() => getDocuments(name, options, description), (err) => {
        eq(err.message, message);
        return true;
      });
    }
  });

  async function getChangeSetId(description) {
    const { rows } = await filby.withTransaction((tx) => tx.query('SELECT id FROM fby_change_set WHERE description = $1', [description]));
    return rows[0].id;
  }
});

function parks(seasons, name = 'seasons') {
  return YAML.stringify([{ operation: 'ADD_PROJECTION', name: 'Parks', version: 1, root: 'park@1', parameters: { code: { field: 'code' } }, order: [{ field: 'name' }], ...(seasons && { nest: { [name]: seasons } }) }]);
}

function vatRates() {
  return YAML.stringify([{ operation: 'ADD_CHANGE_SET', description: '2020 VAT Rates', effective: '2020-04-05T00:00:00.000Z', changes: [{ entity: 'VAT Rate@1', action: 'SET', data: [{ type: 'standard', rate: 0.1 }] }] }]);
}

function withoutRates(park) {
  return { ...park, seasons: park.seasons.map(({ rates, ...season }) => season) };
}

function loadYaml(filename) {
  return fs.readFileSync(path.join(import.meta.dirname, 'dsl', 'snippets', `${filename}.yaml`), { encoding: 'utf-8' });
}
