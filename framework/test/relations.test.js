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
const ADD_DEEP_PARKS_PROJECTION = parks({ entity: 'season@1', on: { park_code: 'code' }, order: [{ field: 'start' }, { field: 'type' }], nest: { rates: RATES }, lookup: { park: PARK } });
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

    it('should serve only the included relations and the key fields', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_SEASONS_PROJECTION, ADD_PARK_CHANGE_SET);

      const all = await getDocuments(SEASONS);
      deq(await getDocuments(SEASONS, 'fby_include=park'), all.map(({ end, day_rates, ...season }) => season));
      deq(await getDocuments(SEASONS, 'fby_include=day_rates'), all.map(({ end, park, ...season }) => season));
    });

    it('should not serve an including request a relation that ALTER_PROJECTION adds later', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_SEASONS_PROJECTION, ADD_PARK_CHANGE_SET, ADD_RESORT_LOOKUP);

      const [season] = await getDocuments(SEASONS, 'fby_include=park', '2020 Parks');
      deq(Object.keys(season), ['park_code', 'type', 'start', 'park']);
    });

    it('should serve an included relation whole, with the relations beneath it', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_PARKS_PROJECTION, ADD_PARK_CHANGE_SET);

      const all = await getDocuments(PARKS);
      ok(all.some((park) => park.seasons.some((season) => season.rates.length > 0)));
      deq(await getDocuments(PARKS, 'fby_include=seasons'), all.map(({ name, ...park }) => park));
    });

    it('should bring the parents of a relation included beneath them, with their key fields alone', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_PARKS_PROJECTION, ADD_PARK_CHANGE_SET);

      const all = await getDocuments(PARKS);
      deq(await getDocuments(PARKS, 'fby_include=seasons.rates'), all.map(({ name, ...park }) => ({ ...park, seasons: park.seasons.map(({ end, ...season }) => season) })));
    });

    it('should serve only the included fields and the key fields', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_PARKS_PROJECTION, ADD_SEASONS_PROJECTION, ADD_PARK_CHANGE_SET);

      deq(await getDocuments(PARKS, 'fby_include=name'), [
        { code: 'DC', name: 'Devon Cliffs' },
        { code: 'GA', name: 'Greenacres' },
        { code: 'PV', name: 'Primrose Valley' },
      ]);
      deq(await getDocuments(PARKS, 'fby_include=code'), [{ code: 'DC' }, { code: 'GA' }, { code: 'PV' }]);
      const seasons = await getDocuments(SEASONS);
      deq(await getDocuments(SEASONS, 'fby_include=end'), seasons.map(({ day_rates, park, ...season }) => season));
    });

    it('should serve an included field beside an included relation', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_PARKS_PROJECTION, ADD_PARK_CHANGE_SET);

      deq(await getDocuments(PARKS, 'fby_include=name&fby_include=seasons'), await getDocuments(PARKS));
    });

    it('should serve a field included inside a relation with the key fields of each level', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_PARKS_PROJECTION, ADD_PARK_CHANGE_SET);

      const [park] = await getDocuments(PARKS, 'fby_include=seasons.end&code=DC');
      deq(park, {
        code: 'DC',
        seasons: [
          { type: 'Guests', start: '2019-02-01T00:00:00.000Z', end: '2019-02-28T00:00:00.000Z' },
          { type: 'Owners', start: '2019-03-01T00:00:00.000Z', end: '2019-11-30T00:00:00.000Z' },
          { type: 'Guests', start: '2019-03-15T00:00:00.000Z', end: '2019-11-15T00:00:00.000Z' },
        ],
      });
      const [deep] = await getDocuments(PARKS, 'fby_include=seasons.rates.amount&code=DC');
      deq(deep.seasons[0], { type: 'Guests', start: '2019-02-01T00:00:00.000Z', rates: [{ band: 'A', amount: '120.00' }, { band: 'B', amount: '80.00' }] });
    });

    it('should serve a relation whole when it is included with a path inside it', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_PARKS_PROJECTION, ADD_PARK_CHANGE_SET);

      const whole = await getDocuments(PARKS, 'fby_include=seasons');
      deq(await getDocuments(PARKS, 'fby_include=seasons&fby_include=seasons.end'), whole);
      deq(await getDocuments(PARKS, 'fby_include=seasons.rates.amount&fby_include=seasons'), whole);
    });

    it('should leave out an excluded field and serve everything else', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_PARKS_PROJECTION, ADD_PARK_CHANGE_SET);

      const all = await getDocuments(PARKS);
      deq(await getDocuments(PARKS, 'fby_exclude=name'), all.map(({ name, ...park }) => park));
      deq(await getDocuments(PARKS, 'fby_exclude=seasons.end'), all.map((park) => ({ ...park, seasons: park.seasons.map(({ end, ...season }) => season) })));
      deq(await getDocuments(PARKS, 'fby_exclude=seasons.rates.amount&fby_exclude=name'), all.map(({ name, ...park }) => ({ ...park, seasons: park.seasons.map((season) => ({ ...season, rates: season.rates.map(({ band }) => ({ band })) })) })));
    });

    it('should respond with 400 for the exclusion of a key field at any level', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_PARKS_PROJECTION, ADD_PARK_CHANGE_SET);

      await assertRefused(PARKS, 'fby_exclude=code', "Projection 'Parks v1' always returns the key field 'code', so it cannot be excluded");
      await assertRefused(PARKS, 'fby_exclude=name&fby_exclude=seasons.start', "Projection 'Parks v1' always returns the key field 'seasons.start', so it cannot be excluded");
      await assertRefused(PARKS, 'fby_exclude=seasons.rates.band', "Projection 'Parks v1' always returns the key field 'seasons.rates.band', so it cannot be excluded");
    });

    it('should protect only the key fields that the projection serves', async (t) => {
      const projection = YAML.stringify([{ operation: 'ADD_PROJECTION', name: 'Parks', version: 1, root: 'park@1', fields: ['name'], parameters: { code: { field: 'code' } }, nest: { seasons: { entity: 'season@1', on: { park_code: 'code' }, fields: ['end'] } } }]);
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, projection, ADD_PARK_CHANGE_SET);

      deq(await getDocuments(PARKS, 'fby_include=seasons.end&code=PV'), [{ seasons: [{ end: '2019-11-15T00:00:00.000Z' }] }]);
      deq(await getDocuments(PARKS, 'fby_exclude=name&code=PV'), [{ seasons: [{ end: '2019-11-15T00:00:00.000Z' }] }]);
      deq(await getDocuments(PARKS, 'fby_include=name&code=PV'), [{ name: 'Primrose Valley' }]);
      await assertRefused(PARKS, 'fby_exclude=code', "Projection 'Parks v1' has no field or relation 'code'; existing fields and relations are 'name', 'seasons', 'seasons.end'");
    });

    it('should name a field by the alias the projection serves', async (t) => {
      const fields = [{ field: 'code', as: 'Park Code' }, { field: 'name', as: 'title' }];
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, YAML.stringify([{ operation: 'ADD_PROJECTION', name: 'Parks', version: 1, root: 'park@1', fields, parameters: { code: { field: 'code' } } }]), ADD_PARK_CHANGE_SET);

      deq(await getDocuments(PARKS, 'fby_include=title&code=DC'), [{ park_code: 'DC', title: 'Devon Cliffs' }]);
      deq(await getDocuments(PARKS, 'fby_exclude=Title&code=DC'), [{ park_code: 'DC' }]);
      await assertRefused(PARKS, 'fby_exclude=Park%20Code', "Projection 'Parks v1' always returns the key field 'park_code', so it cannot be excluded");
      await assertRefused(PARKS, 'fby_include=name', "Projection 'Parks v1' has no field or relation 'name'; existing fields and relations are 'park_code', 'title'");
    });

    it('should attach a relation joined on a field that is left out', async (t) => {
      const namesakes = { entity: 'park@1', on: { name: 'name' } };
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, parks(namesakes, 'namesakes'), ADD_PARK_CHANGE_SET);

      deq(await getDocuments(PARKS, 'fby_exclude=name&code=DC'), [{ code: 'DC', namesakes: [{ code: 'DC' }] }]);
      deq(await getDocuments(PARKS, 'fby_include=namesakes&code=GA'), [{ code: 'GA', namesakes: [{ code: 'GA' }] }]);
    });

    it('should filter by a field that is left out', async (t) => {
      const [projection] = YAML.parse(ADD_PARKS_PROJECTION);
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, YAML.stringify([{ ...projection, parameters: { name: { field: 'name' }, season_end: { field: 'seasons.end', match: 'gte' } } }]), ADD_PARK_CHANGE_SET);

      const [park] = await getDocuments(PARKS, 'name=Devon%20Cliffs&fby_exclude=name&fby_exclude=seasons');
      deq(park, { code: 'DC' });
      deq(await getDocuments(PARKS, 'name=Primrose%20Valley&fby_include=code'), [{ code: 'PV' }]);
      deq(await getDocuments(PARKS, 'season_end=2019-11-20T00:00:00Z&fby_exclude=seasons.end&fby_exclude=seasons.rates'), [{ code: 'DC', name: 'Devon Cliffs', seasons: [{ type: 'Guests', start: '2019-02-01T00:00:00.000Z' }, { type: 'Owners', start: '2019-03-01T00:00:00.000Z' }, { type: 'Guests', start: '2019-03-15T00:00:00.000Z' }] }]);
    });

    it('should accept a field at a change set from before it was added', async (t) => {
      const addRegion = YAML.stringify([
        { operation: 'ALTER_ENTITY', name: 'park', version: 1, add: { region: 'TEXT' } },
        { operation: 'ADD_CHANGE_SET', description: '2020 Parks', effective: '2020-01-01T00:00:00.000Z', changes: [{ entity: 'park@1', action: 'SET', data: [{ code: 'DC', name: 'Devon Cliffs', region: 'Devon' }] }] },
      ]);
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, parks(undefined), ADD_PARK_CHANGE_SET, addRegion);

      deq(await getDocuments(PARKS, 'fby_include=region&code=DC', '2020 Parks'), [{ code: 'DC', region: 'Devon' }]);
      deq(await getDocuments(PARKS, 'fby_include=region&code=DC'), [{ code: 'DC' }]);
      deq(await getDocuments(PARKS, 'fby_exclude=region&code=DC', '2020 Parks'), [{ code: 'DC', name: 'Devon Cliffs' }]);
      deq(await getDocuments(PARKS, 'fby_exclude=region&code=DC'), [{ code: 'DC', name: 'Devon Cliffs' }]);
    });

    it('should serve the root records alone for fby_shallow', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_PARKS_PROJECTION, ADD_PARK_CHANGE_SET);

      deq(await getDocuments(PARKS, 'fby_include=fby_shallow'), [
        { code: 'DC', name: 'Devon Cliffs' },
        { code: 'GA', name: 'Greenacres' },
        { code: 'PV', name: 'Primrose Valley' },
      ]);
    });

    it('should accept fby_shallow for a projection that declares no relations', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, parks(undefined), ADD_PARK_CHANGE_SET);

      deq(await getDocuments(PARKS, 'fby_include=fby_shallow'), await getDocuments(PARKS));
    });

    it('should take several relations from a repeated parameter, in any order', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_SEASONS_PROJECTION, ADD_PARK_CHANGE_SET);

      const all = await getDocuments(SEASONS);
      const shallow = await getDocuments(SEASONS, 'fby_include=fby_shallow');
      deq(await getDocuments(SEASONS, 'fby_include=park&fby_include=day_rates'), all.map(({ end, ...season }) => season));
      deq(await getDocuments(SEASONS, 'fby_include=day_rates&fby_include=park&fby_include=end'), all);
      deq(await getDocuments(SEASONS, 'fby_exclude=park&fby_exclude=day_rates'), shallow);
      deq(await getDocuments(SEASONS, 'fby_exclude=day_rates&fby_exclude=park'), shallow);
    });

    it('should match the names of a path in canonical form', async (t) => {
      const projection = parks({ entity: 'season@1', on: { park_code: 'code' }, nest: { 'Day Rates': RATES } }, 'Park Seasons');
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, projection, ADD_PARK_CHANGE_SET);

      const all = await getDocuments(PARKS);
      ok(all.some((park) => park.park_seasons.some((season) => season.day_rates.length > 0)));
      const included = all.map(({ name, ...park }) => ({ ...park, park_seasons: park.park_seasons.map(({ end, ...season }) => season) }));
      deq(await getDocuments(PARKS, 'fby_include=Park%20Seasons.Day%20Rates'), included);
      deq(await getDocuments(PARKS, 'fby_include=park_seasons.day_rates'), included);
      deq(await getDocuments(PARKS, 'fby_include=NAME&fby_include=Park%20Seasons'), all);
      deq(await getDocuments(PARKS, 'fby_exclude=PARK%20SEASONS.day_rates'), all.map((park) => ({ ...park, park_seasons: park.park_seasons.map(({ day_rates, ...season }) => season) })));
    });

    it('should filter by a field of a relation that is left out', async (t) => {
      const [projection] = YAML.parse(ADD_PARKS_PROJECTION);
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, YAML.stringify([{ ...projection, parameters: { season_type: { field: 'seasons.type' } } }]), ADD_PARK_CHANGE_SET);

      deq(await getDocuments(PARKS, 'season_type=Owners&fby_include=fby_shallow'), [{ code: 'DC', name: 'Devon Cliffs' }]);
      deq(await getDocuments(PARKS, 'season_type=Owners&fby_exclude=seasons'), [{ code: 'DC', name: 'Devon Cliffs' }]);
    });

    it('should keep both parameters on the redirect to the current change set', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_SEASONS_PROJECTION, ADD_PARK_CHANGE_SET);
      const changeSetId = await getChangeSetId('2019 Parks');

      for (const [query, kept] of [['fby_include=park&fby_include=day_rates', 'fby_include=day_rates&fby_include=park'], ['fby_exclude=park&fby_exclude=day_rates', 'fby_exclude=day_rates&fby_exclude=park'], ['fby_include=fby_shallow', 'fby_include=fby_shallow'], ['fby_include=type&fby_include=park.name&fby_include=end', 'fby_include=end&fby_include=park.name&fby_include=type']]) {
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
      const narrowed = await get(`${PARKS}?fby_include=seasons.end&fby_page=2&fby_change_set_id=${changeSetId}&fby_include=name&fby_page_size=1`);
      eq(narrowed.status, 200);
      deq(await narrowed.json(), [{ code: 'GA', name: 'Greenacres', seasons: [] }]);
      eq(narrowed.headers.get('X-Total-Count'), '3');
      eq(narrowed.headers.get('Link'), `<${PARKS}?fby_change_set_id=${changeSetId}&fby_include=name&fby_include=seasons.end&fby_page=1&fby_page_size=1>; rel="prev", <${PARKS}?fby_change_set_id=${changeSetId}&fby_include=name&fby_include=seasons.end&fby_page=3&fby_page_size=1>; rel="next"`);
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

    it('should respond with 400 for a name that matches no field or relation', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_PARKS_PROJECTION, ADD_PARK_CHANGE_SET);
      const existing = "existing fields and relations are 'code', 'name', 'seasons', 'seasons.type', 'seasons.start', 'seasons.end', 'seasons.rates', 'seasons.rates.band', 'seasons.rates.amount'";

      await assertRefused(PARKS, 'fby_include=rates', `Projection 'Parks v1' has no field or relation 'rates'; ${existing}`);
      await assertRefused(PARKS, 'fby_exclude=seasons.park', `Projection 'Parks v1' has no field or relation 'seasons.park'; ${existing}`);
      await assertRefused(PARKS, 'fby_include=seasons&fby_include=end', `Projection 'Parks v1' has no field or relation 'end'; ${existing}`);
    });

    it('should respond with 400 for a field that a nest is joined on, which it does not serve', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_PARKS_PROJECTION, ADD_PARK_CHANGE_SET);

      await assertRefused(PARKS, 'fby_exclude=seasons.park_code', "Projection 'Parks v1' has no field or relation 'seasons.park_code'; existing fields and relations are 'code', 'name', 'seasons', 'seasons.type', 'seasons.start', 'seasons.end', 'seasons.rates', 'seasons.rates.band', 'seasons.rates.amount'");
    });

    it('should respond with 400 for a name that matches nothing in a projection without relations', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, parks(undefined), ADD_PARK_CHANGE_SET);

      await assertRefused(PARKS, 'fby_exclude=seasons', "Projection 'Parks v1' has no field or relation 'seasons'; existing fields and relations are 'code', 'name'");
    });

    it('should respond with 400 for a comma-separated list', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_SEASONS_PROJECTION, ADD_PARK_CHANGE_SET);

      await assertRefused(SEASONS, 'fby_include=park,day_rates', "Projection 'Seasons v1' has no field or relation 'park,day_rates'; existing fields and relations are 'park_code', 'type', 'start', 'end', 'day_rates', 'day_rates.band', 'day_rates.amount', 'park', 'park.name'");
    });

    it('should serve every field of the root beside the other names in a list with fby_shallow', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_SEASONS_PROJECTION, ADD_PARK_CHANGE_SET);

      const all = await getDocuments(SEASONS);
      deq(await getDocuments(SEASONS, 'fby_include=fby_shallow&fby_include=park'), all.map(({ day_rates, ...season }) => season));
      deq(await getDocuments(SEASONS, 'fby_include=park&fby_include=fby_shallow'), all.map(({ day_rates, ...season }) => season));
    });

    it('should serve every field of a relation and none of its relations for fby_shallow after its path', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_DEEP_PARKS_PROJECTION, ADD_PARK_CHANGE_SET);

      deq(await getDocuments(PARKS, 'fby_include=seasons.fby_shallow&code=PV'), [{ code: 'PV', seasons: [{ type: 'Guests', start: '2019-03-15T00:00:00.000Z', end: '2019-11-15T00:00:00.000Z' }] }]);
    });

    it('should serve the fields of each level named with fby_shallow, and no deeper', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_DEEP_PARKS_PROJECTION, ADD_PARK_CHANGE_SET);

      const expected = [{ code: 'PV', name: 'Primrose Valley', seasons: [{ type: 'Guests', start: '2019-03-15T00:00:00.000Z', end: '2019-11-15T00:00:00.000Z' }] }];
      deq(await getDocuments(PARKS, 'fby_include=fby_shallow&fby_include=seasons.fby_shallow&code=PV'), expected);
      deq(await getDocuments(PARKS, 'fby_include=seasons.fby_shallow&fby_include=fby_shallow&code=PV'), expected);
    });

    it('should serve a relation named beneath a level that is named with fby_shallow, and not its siblings', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_DEEP_PARKS_PROJECTION, ADD_PARK_CHANGE_SET);

      deq(await getDocuments(PARKS, 'fby_include=seasons.fby_shallow&fby_include=seasons.rates&code=PV'), [{ code: 'PV', seasons: [{ type: 'Guests', start: '2019-03-15T00:00:00.000Z', end: '2019-11-15T00:00:00.000Z', rates: [{ band: 'A', amount: '100.00' }] }] }]);
      deq(await getDocuments(PARKS, 'fby_include=seasons.fby_shallow&fby_include=name&code=PV'), [{ code: 'PV', name: 'Primrose Valley', seasons: [{ type: 'Guests', start: '2019-03-15T00:00:00.000Z', end: '2019-11-15T00:00:00.000Z' }] }]);
    });

    it('should serve fby_shallow for a nest beneath a nest and for a lookup, with the key fields of their parents', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_DEEP_PARKS_PROJECTION, ADD_PARK_CHANGE_SET);

      deq(await getDocuments(PARKS, 'fby_include=seasons.rates.fby_shallow&code=PV'), [{ code: 'PV', seasons: [{ type: 'Guests', start: '2019-03-15T00:00:00.000Z', rates: [{ band: 'A', amount: '100.00' }] }] }]);
      deq(await getDocuments(PARKS, 'fby_include=seasons.park.fby_shallow&code=PV'), [{ code: 'PV', seasons: [{ type: 'Guests', start: '2019-03-15T00:00:00.000Z', park: { name: 'Primrose Valley' } }] }]);
    });

    it('should serve a relation whole when it is included with its own fby_shallow', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_DEEP_PARKS_PROJECTION, ADD_PARK_CHANGE_SET);

      const whole = await getDocuments(PARKS, 'fby_include=seasons');
      ok(whole.some((park) => park.seasons.some((season) => season.rates.length > 0 && season.park)));
      deq(await getDocuments(PARKS, 'fby_include=seasons&fby_include=seasons.fby_shallow'), whole);
      deq(await getDocuments(PARKS, 'fby_include=seasons.fby_shallow&fby_include=seasons'), whole);
    });

    it('should match fby_shallow in canonical form', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_DEEP_PARKS_PROJECTION, ADD_PARK_CHANGE_SET);

      deq(await getDocuments(PARKS, 'fby_include=FBY_Shallow&code=PV'), [{ code: 'PV', name: 'Primrose Valley' }]);
      deq(await getDocuments(PARKS, 'fby_include=Seasons.FBY%20Shallow&code=PV'), await getDocuments(PARKS, 'fby_include=seasons.fby_shallow&code=PV'));
    });

    it('should not serve a request for fby_shallow a relation that ALTER_PROJECTION adds later', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_SEASONS_PROJECTION, ADD_PARK_CHANGE_SET, ADD_RESORT_LOOKUP);

      const [season] = await getDocuments(SEASONS, 'fby_include=fby_shallow', '2020 Parks');
      deq(Object.keys(season), ['park_code', 'type', 'start', 'end']);
    });

    it('should respond with 400 for fby_shallow after a path that is not a relation', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_PARKS_PROJECTION, ADD_PARK_CHANGE_SET);
      const existing = "existing fields and relations are 'code', 'name', 'seasons', 'seasons.type', 'seasons.start', 'seasons.end', 'seasons.rates', 'seasons.rates.band', 'seasons.rates.amount'";

      await assertRefused(PARKS, 'fby_include=name.fby_shallow', `Projection 'Parks v1' has no field or relation 'name.fby_shallow'; ${existing}`);
      await assertRefused(PARKS, 'fby_include=seasons.park.fby_shallow', `Projection 'Parks v1' has no field or relation 'seasons.park.fby_shallow'; ${existing}`);
      await assertRefused(PARKS, 'fby_exclude=rates.fby_shallow', `Projection 'Parks v1' has no field or relation 'rates.fby_shallow'; ${existing}`);
    });

    it('should respond with 400 for fby_shallow in fby_exclude, at any level', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_SEASONS_PROJECTION, ADD_PARK_CHANGE_SET);

      await assertRefused(SEASONS, 'fby_exclude=fby_shallow', "'fby_shallow' can only be included");
      await assertRefused(SEASONS, 'fby_exclude=park&fby_exclude=fby_shallow', "'fby_shallow' can only be included");
      await assertRefused(SEASONS, 'fby_exclude=Day%20Rates.fby_shallow', "'day_rates.fby_shallow' can only be included");
    });

    it('should respond with 400 for fby_shallow at a relation without fields, which would be left with nothing in it', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_EMPTY_SEASONS_PROJECTION, ADD_PARK_CHANGE_SET);

      await assertRefused(PARKS, 'fby_include=seasons.fby_shallow', "Relation 'seasons' would be left with nothing in it, so it must keep at least one of 'seasons.rates', 'seasons.park'");
      const [park] = await getDocuments(PARKS, 'fby_include=seasons.fby_shallow&fby_include=seasons.park&code=PV');
      deq(park, { code: 'PV', seasons: [{ park: { name: 'Primrose Valley' } }] });
    });

    it('should respond with 400 for fby_shallow at a lookup without fields, which would be left with nothing in it', async (t) => {
      const projection = YAML.stringify([{ operation: 'ADD_PROJECTION', name: 'Seasons', version: 1, root: 'season@1', lookup: { park: { ...PARK, fields: [], nest: { seasons: { entity: 'season@1', on: { park_code: 'code' } } } } } }]);
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, projection, ADD_PARK_CHANGE_SET);

      await assertRefused(SEASONS, 'fby_include=park.fby_shallow', "Relation 'park' would be left with nothing in it, so it must keep at least one of 'park.seasons'");
    });

    it('should serve the key fields alone for fby_shallow at a level that serves no other field', async (t) => {
      const projection = YAML.stringify([{ operation: 'ADD_PROJECTION', name: 'Parks', version: 1, root: 'park@1', fields: ['code'], parameters: { code: { field: 'code' } }, nest: { seasons: { entity: 'season@1', on: { park_code: 'code' }, fields: ['type', 'start'], nest: { rates: RATES } } } }]);
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, projection, ADD_PARK_CHANGE_SET);

      deq(await getDocuments(PARKS, 'fby_include=fby_shallow&code=PV'), [{ code: 'PV' }]);
      deq(await getDocuments(PARKS, 'fby_include=seasons.fby_shallow&code=PV'), [{ code: 'PV', seasons: [{ type: 'Guests', start: '2019-03-15T00:00:00.000Z' }] }]);
    });

    it('should give requests for the same levels one canonical query, on the redirect and on the links', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_DEEP_PARKS_PROJECTION, ADD_PARK_CHANGE_SET);
      const changeSetId = await getChangeSetId('2019 Parks');
      const canonical = 'fby_include=fby_shallow&fby_include=seasons.fby_shallow';

      for (const query of ['fby_include=seasons.fby_shallow&fby_include=fby_shallow', 'fby_include=fby_shallow&fby_include=seasons.fby_shallow&fby_include=fby_shallow', canonical]) {
        const redirect = await get(`${PARKS}?${query}`);
        eq(redirect.status, 307, query);
        eq(redirect.headers.get('Location'), `${PARKS}?fby_change_set_id=${changeSetId}&${canonical}`, query);
        const response = await get(`${PARKS}?${query}&fby_page_size=2&fby_change_set_id=${changeSetId}`);
        eq(response.status, 200, query);
        eq(response.headers.get('Link'), `<${PARKS}?fby_change_set_id=${changeSetId}&${canonical}&fby_page=2&fby_page_size=2>; rel="next"`, query);
      }
    });

    it('should respond with 400 for either parameter when the projection is declared with dependencies', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION, vatRates());

      for (const query of ['fby_include=fby_shallow', 'fby_include=rates', 'fby_exclude=rates', 'fby_include=fby_shallow&fby_format=csv']) {
        await assertRefused(VAT_RATES, query, "Projection 'VAT Rates v1' is declared with dependencies, so it has no relations to include or exclude", '2020 VAT Rates');
      }
    });

    it('should respond with 400 for a request that leaves a relation with nothing in it', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_EMPTY_SEASONS_PROJECTION, ADD_SEASONS_PROJECTION, ADD_PARK_CHANGE_SET);

      await assertRefused(PARKS, 'fby_exclude=seasons.rates&fby_exclude=seasons.park', "Relation 'seasons' would be left with nothing in it, so it must keep at least one of 'seasons.rates', 'seasons.park'");
      await assertRefused(SEASONS, 'fby_exclude=park.name', "Relation 'park' would be left with nothing in it, so it must keep at least one of 'park.name'");
    });

    it('should choose a field at the level it is named, and not the same field of the same entity at another level', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_DEEP_PARKS_PROJECTION, ADD_PARK_CHANGE_SET);

      deq(await getDocuments(PARKS, 'fby_include=seasons.park.name&code=PV'), [{ code: 'PV', seasons: [{ type: 'Guests', start: '2019-03-15T00:00:00.000Z', park: { name: 'Primrose Valley' } }] }]);
      deq(await getDocuments(PARKS, 'fby_exclude=name&code=PV'), [{ code: 'PV', seasons: [{ type: 'Guests', start: '2019-03-15T00:00:00.000Z', end: '2019-11-15T00:00:00.000Z', rates: [{ band: 'A', amount: '100.00' }], park: { name: 'Primrose Valley' } }] }]);
    });

    it('should leave out the only field of a relation when the request excludes the relation too', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_EMPTY_SEASONS_PROJECTION, ADD_SEASONS_PROJECTION, ADD_PARK_CHANGE_SET);

      deq(await getDocuments(SEASONS, 'fby_exclude=park.name&fby_exclude=park'), await getDocuments(SEASONS, 'fby_exclude=park'));
      deq(await getDocuments(PARKS, 'fby_exclude=seasons.park.name&fby_exclude=seasons.park'), await getDocuments(PARKS, 'fby_exclude=seasons.park'));
    });

    it('should respond with 400 for a request that leaves the documents with nothing in them', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, YAML.stringify([{ operation: 'ADD_PROJECTION', name: 'Parks', version: 1, root: 'park@1', fields: ['name'] }]), ADD_PARK_CHANGE_SET);

      await assertRefused(PARKS, 'fby_exclude=name', "Projection 'Parks v1' would be left with nothing in it, so it must keep at least one of 'name'");
    });

    it('should serve a relation without fields that is included whole', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_EMPTY_SEASONS_PROJECTION, ADD_PARK_CHANGE_SET);

      const [park] = await getDocuments(PARKS, 'fby_include=seasons&code=PV');
      deq(park, { code: 'PV', seasons: [{ rates: [{ band: 'A', amount: '100.00' }], park: { name: 'Primrose Valley' } }] });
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
        eq(await getHeader(SEASONS, 'fby_include=park'), 'park_code,type,start,park.name');
        eq(await getHeader(SEASONS, 'fby_include=fby_shallow'), 'park_code,type,start,end');
      });

      it('should leave out the columns of a field that is left out', async (t) => {
        const projection = YAML.stringify([{ operation: 'ADD_PROJECTION', name: 'Seasons', version: 1, root: 'season@1', lookup: { park: { ...PARK, fields: ['code', 'name'] } } }]);
        await filby.applyYaml(t.name, ADD_PARK_ENTITIES, projection, ADD_PARK_CHANGE_SET);
        const changeSetId = await getChangeSetId('2019 Parks');

        eq(await getHeader(SEASONS, 'fby_exclude=end'), 'park_code,type,start,park.code,park.name');
        eq(await getHeader(SEASONS, 'fby_exclude=end&fby_exclude=park.name'), 'park_code,type,start,park.code');
        eq(await getHeader(SEASONS, 'fby_include=end'), 'park_code,type,start,end');
        const response = await get(`${SEASONS}?fby_change_set_id=${changeSetId}&fby_format=csv&fby_include=park.name`);
        eq(await response.text(), [
          'park_code,type,start,park.code,park.name',
          'DC,Guests,2019-02-01T00:00:00.000Z,DC,Devon Cliffs',
          'DC,Guests,2019-03-15T00:00:00.000Z,DC,Devon Cliffs',
          'DC,Owners,2019-03-01T00:00:00.000Z,DC,Devon Cliffs',
          'PV,Guests,2019-03-15T00:00:00.000Z,PV,Primrose Valley',
          '',
        ].join('\r\n'));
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
        eq(await getHeader(SEASONS, 'fby_include=park'), 'park_code,type,start,park.name');
        eq(await getHeader(SEASONS, 'fby_include=fby_shallow'), 'park_code,type,start,end');
      });

      it('should serve a projection with a nest beneath a nest to a request that leaves out the outer nest', async (t) => {
        await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_PARKS_PROJECTION, ADD_PARK_CHANGE_SET);

        eq(await getHeader(PARKS, 'fby_exclude=seasons'), 'code,name');
        eq(await getHeader(PARKS, 'fby_include=fby_shallow'), 'code,name');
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

      it('should respond with 400 for a name that cannot be chosen, as for JSON', async (t) => {
        await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_SEASONS_PROJECTION, ADD_PARK_CHANGE_SET);

        await assertRefused(SEASONS, 'fby_exclude=rates&fby_format=csv', "Projection 'Seasons v1' has no field or relation 'rates'; existing fields and relations are 'park_code', 'type', 'start', 'end', 'day_rates', 'day_rates.band', 'day_rates.amount', 'park', 'park.name'");
        await assertRefused(SEASONS, 'fby_exclude=day_rates&fby_exclude=type&fby_format=csv', "Projection 'Seasons v1' always returns the key field 'type', so it cannot be excluded");
        await assertRefused(SEASONS, 'fby_exclude=fby_shallow&fby_format=csv', "'fby_shallow' can only be included");
      });

      it('should serve the columns of each level named with fby_shallow', async (t) => {
        const projection = YAML.stringify([{ operation: 'ADD_PROJECTION', name: 'Seasons', version: 1, root: 'season@1', lookup: { park: { ...PARK, fields: ['code', 'name'] }, resort: PARK } }]);
        await filby.applyYaml(t.name, ADD_PARK_ENTITIES, projection, ADD_PARKS_PROJECTION, ADD_PARK_CHANGE_SET);

        eq(await getHeader(SEASONS, 'fby_include=park.fby_shallow'), 'park_code,type,start,park.code,park.name');
        eq(await getHeader(SEASONS, 'fby_include=fby_shallow&fby_include=park.fby_shallow'), 'park_code,type,start,end,park.code,park.name');
        await assertRefused(PARKS, 'fby_include=seasons.fby_shallow&fby_format=csv', "Projection 'Parks v1' cannot be served as CSV because it has nests");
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

      it('should list both parameters with the fields and relations of the projection', async (t) => {
        await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_PARKS_PROJECTION);

        const { parameters, responses } = await getOperation('/projections/Parks/v1');
        deq(parameters.map(({ name }) => name), ['fby_change_set_id', 'fby_at', 'code', 'fby_page', 'fby_page_size', 'fby_exclude', 'fby_include', 'fby_format', 'If-None-Match']);
        deq(parameters.find(({ name }) => name === 'fby_exclude'), {
          name: 'fby_exclude',
          in: 'query',
          schema: { type: 'array', items: { type: 'string', enum: ['name', 'seasons', 'seasons.end', 'seasons.rates', 'seasons.rates.amount'] } },
          description: 'The fields, nests and lookups to leave out. The property of each one named is removed from the documents, and a nest or lookup takes everything beneath it. A field of a nest or lookup is named by its path. A key field cannot be left out. Cannot be combined with fby_include',
          style: 'form',
          explode: true,
        });
        deq(parameters.find(({ name }) => name === 'fby_include'), {
          name: 'fby_include',
          in: 'query',
          schema: { type: 'array', items: { type: 'string', enum: ['code', 'name', 'seasons', 'seasons.type', 'seasons.start', 'seasons.end', 'seasons.rates', 'seasons.rates.band', 'seasons.rates.amount', 'fby_shallow', 'seasons.fby_shallow', 'seasons.rates.fby_shallow'] } },
          description: 'The only fields, nests and lookups to return. Every other property is removed from the documents, except for the key fields and the parents of a property that is named. A nest or lookup that is named is returned whole. fby_shallow returns every field of the root, and none of its nests or lookups. After the path of a nest or lookup, it does the same for that nest or lookup. Cannot be combined with fby_exclude',
          style: 'form',
          explode: true,
        });
        eq(responses['400'].description, 'A missing or malformed query parameter, a change set that does not exist, or fby_at with fby_change_set_id, or fby_include with fby_exclude, or a key field in fby_exclude, or fby_format=csv for a request that leaves a nest in the documents');
      });

      it('should list the served names of the fields, and leave out a field that a relation is joined on', async (t) => {
        const projection = YAML.stringify([{ operation: 'ADD_PROJECTION', name: 'Seasons', version: 1, root: 'season@1', fields: [{ field: 'park_code', as: 'Park' }, 'type', { field: 'end', as: 'Closes' }], lookup: { resort: PARK } }]);
        await filby.applyYaml(t.name, ADD_PARK_ENTITIES, projection);

        const { parameters } = await getOperation('/projections/Seasons/v1');
        deq(parameters.find(({ name }) => name === 'fby_exclude').schema.items.enum, ['closes', 'resort']);
        deq(parameters.find(({ name }) => name === 'fby_include').schema.items.enum, ['park', 'type', 'closes', 'resort', 'resort.name', 'fby_shallow', 'resort.fby_shallow']);
      });

      it('should list fby_include alone for a projection that serves only key fields', async (t) => {
        await filby.applyYaml(t.name, ADD_PARK_ENTITIES, YAML.stringify([{ operation: 'ADD_PROJECTION', name: 'Parks', version: 1, root: 'park@1', fields: ['code'] }]));

        const { parameters } = await getOperation('/projections/Parks/v1');
        deq(parameters.filter(({ name }) => ['fby_include', 'fby_exclude'].includes(name)).map(({ name, schema }) => [name, schema.items.enum]), [['fby_include', ['code', 'fby_shallow']]]);
      });

      it('should not list fby_shallow for a relation without fields', async (t) => {
        await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_EMPTY_SEASONS_PROJECTION);

        const { parameters } = await getOperation('/projections/Parks/v1');
        deq(parameters.find(({ name }) => name === 'fby_include').schema.items.enum, ['code', 'name', 'seasons', 'seasons.rates', 'seasons.rates.band', 'seasons.rates.amount', 'seasons.park', 'seasons.park.name', 'fby_shallow', 'seasons.rates.fby_shallow', 'seasons.park.fby_shallow']);
      });

      it('should list fby_shallow for a relation that serves its key fields alone', async (t) => {
        const projection = YAML.stringify([{ operation: 'ADD_PROJECTION', name: 'Parks', version: 1, root: 'park@1', fields: ['code'], nest: { seasons: { entity: 'season@1', on: { park_code: 'code' }, fields: ['type', 'start'], nest: { rates: RATES } } } }]);
        await filby.applyYaml(t.name, ADD_PARK_ENTITIES, projection);

        const { parameters } = await getOperation('/projections/Parks/v1');
        deq(parameters.find(({ name }) => name === 'fby_include').schema.items.enum, ['code', 'seasons', 'seasons.type', 'seasons.start', 'seasons.rates', 'seasons.rates.band', 'seasons.rates.amount', 'fby_shallow', 'seasons.fby_shallow', 'seasons.rates.fby_shallow']);
      });

      it('should not list in fby_exclude the only field of a relation', async (t) => {
        await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_EMPTY_SEASONS_PROJECTION, ADD_PARK_CHANGE_SET);

        deq(await getExcludable(PARKS), ['name', 'seasons', 'seasons.rates', 'seasons.rates.amount', 'seasons.park']);
        await assertListedExactlyWhenServedAlone(PARKS);
      });

      it('should not list in fby_exclude the only relation of a relation without fields', async (t) => {
        await filby.applyYaml(t.name, ADD_PARK_ENTITIES, parks({ entity: 'season@1', on: { park_code: 'code' }, fields: [], nest: { rates: RATES } }), ADD_PARK_CHANGE_SET);

        deq(await getExcludable(PARKS), ['name', 'seasons', 'seasons.rates.amount']);
        await assertListedExactlyWhenServedAlone(PARKS);
      });

      it('should not list in fby_exclude the only relation of a relation without fields, nor the only relation beneath that', async (t) => {
        const park = { ...PARK, fields: [], nest: { seasons: { entity: 'season@1', on: { park_code: 'code' } } } };
        await filby.applyYaml(t.name, ADD_PARK_ENTITIES, parks({ entity: 'season@1', on: { park_code: 'code' }, fields: [], lookup: { park } }), ADD_PARK_CHANGE_SET);

        deq(await getExcludable(PARKS), ['name', 'seasons', 'seasons.park.seasons.end']);
        await assertListedExactlyWhenServedAlone(PARKS);
      });

      it('should list a relation in fby_exclude when its parent holds another, whatever is beneath it', async (t) => {
        await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_DEEP_PARKS_PROJECTION, ADD_PARK_CHANGE_SET);

        deq(await getExcludable(PARKS), ['name', 'seasons', 'seasons.end', 'seasons.rates', 'seasons.rates.amount', 'seasons.park']);
        await assertListedExactlyWhenServedAlone(PARKS);
      });

      it('should not list fby_exclude for a projection whose only field is not a key field', async (t) => {
        await filby.applyYaml(t.name, ADD_PARK_ENTITIES, YAML.stringify([{ operation: 'ADD_PROJECTION', name: 'Parks', version: 1, root: 'park@1', fields: ['name'] }]), ADD_PARK_CHANGE_SET);

        const { parameters } = await getOperation(PARKS);
        deq(parameters.filter(({ name }) => ['fby_include', 'fby_exclude'].includes(name)).map(({ name, schema }) => [name, schema.items.enum]), [['fby_include', ['name', 'fby_shallow']]]);
        await assertListedExactlyWhenServedAlone(PARKS);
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

      it('should list both parameters for a projection without relations', async (t) => {
        await filby.applyYaml(t.name, ADD_ENTITY, ADD_ROOT_PROJECTION, ADD_PARK_ENTITIES, parks(undefined));

        for (const [path, excludable, includable] of [['/projections/VAT%20Rates/v1', ['rate'], ['type', 'rate', 'fby_shallow']], ['/projections/Parks/v1', ['name'], ['code', 'name', 'fby_shallow']]]) {
          const { parameters, responses } = await getOperation(path);
          deq(parameters.find(({ name }) => name === 'fby_exclude').schema.items.enum, excludable, path);
          deq(parameters.find(({ name }) => name === 'fby_include').schema.items.enum, includable, path);
          eq(responses['400'].description, 'A missing or malformed query parameter, a change set that does not exist, or fby_at with fby_change_set_id, or fby_include with fby_exclude, or a key field in fby_exclude', path);
        }
      });

      it('should list neither parameter for a projection declared with dependencies', async (t) => {
        await filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION);

        const { parameters, responses } = await getOperation('/projections/VAT%20Rates/v1');
        deq(parameters.filter(({ name }) => ['fby_include', 'fby_exclude'].includes(name)), []);
        eq(responses['400'].description, 'A missing or malformed query parameter, a change set that does not exist, or fby_at with fby_change_set_id');
      });

      async function getOperation(path) {
        const response = await get('/openapi.json');
        eq(response.status, 200);
        const { paths } = await response.json();
        return paths[path].get;
      }

      async function getExcludable(path) {
        const { parameters } = await getOperation(path);
        return parameters.find(({ name }) => name === 'fby_exclude')?.schema.items.enum ?? [];
      }

      async function assertListedExactlyWhenServedAlone(path) {
        const changeSetId = await getChangeSetId('2019 Parks');
        const { parameters } = await getOperation(path);
        const includable = parameters.find(({ name }) => name === 'fby_include').schema.items.enum;
        const excludable = await getExcludable(path);
        for (const value of includable) {
          const response = await get(`${path}?fby_change_set_id=${changeSetId}&fby_include=${value}`);
          eq(response.status, 200, `fby_include=${value}`);
        }
        for (const value of includable.filter((name) => !name.endsWith('fby_shallow'))) {
          const response = await get(`${path}?fby_change_set_id=${changeSetId}&fby_exclude=${value}`);
          eq(response.status, excludable.includes(value) ? 200 : 400, `fby_exclude=${value}`);
        }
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

    it('should serve only the included relations, their parents and the key fields', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_PARKS_PROJECTION, ADD_PARK_CHANGE_SET);

      const all = await getDocuments('Parks');
      deq(await getDocuments('Parks', { include: ['seasons'] }), all.map(({ name, ...park }) => park));
      deq(await getDocuments('Parks', { include: ['seasons.rates'] }), all.map(({ name, ...park }) => ({ ...park, seasons: park.seasons.map(({ end, ...season }) => season) })));
    });

    it('should serve only the included fields and the key fields', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_PARKS_PROJECTION, ADD_PARK_CHANGE_SET);

      deq(await getDocuments('Parks', { include: ['name'], parameters: { code: 'DC' } }), [{ code: 'DC', name: 'Devon Cliffs' }]);
      deq(await getDocuments('Parks', { include: ['Seasons.End'], parameters: { code: 'PV' } }), [{ code: 'PV', seasons: [{ type: 'Guests', start: new Date('2019-03-15T00:00:00Z'), end: new Date('2019-11-15T00:00:00Z') }] }]);
    });

    it('should leave out the excluded fields', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_PARKS_PROJECTION, ADD_PARK_CHANGE_SET);

      deq(await getDocuments('Parks', { exclude: ['name', 'seasons.end', 'seasons.rates'], parameters: { code: 'PV' } }), [{ code: 'PV', seasons: [{ type: 'Guests', start: new Date('2019-03-15T00:00:00Z') }] }]);
    });

    it('should reject the exclusion of a key field', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_PARKS_PROJECTION, ADD_PARK_CHANGE_SET);

      await assertRejected('Parks', { exclude: ['code'] }, "Projection 'Parks v1' always returns the key field 'code', so it cannot be excluded");
      await assertRejected('Parks', { exclude: ['seasons.type'] }, "Projection 'Parks v1' always returns the key field 'seasons.type', so it cannot be excluded");
    });

    it('should take several relations in any order and match their names in canonical form', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_SEASONS_PROJECTION, ADD_PARK_CHANGE_SET);

      const all = await getDocuments('Seasons');
      deq(await getDocuments('Seasons', { include: ['Day Rates', 'END', 'park'] }), all);
      deq(await getDocuments('Seasons', { include: ['Park'] }), all.map(({ end, day_rates, ...season }) => season));
      deq(await getDocuments('Seasons', { exclude: ['park', 'DAY RATES'] }), all.map(({ park, day_rates, ...season }) => season));
    });

    it('should serve the root records alone for fby_shallow', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_PARKS_PROJECTION, ADD_PARK_CHANGE_SET);

      deq(await getDocuments('Parks', { include: ['fby_shallow'], parameters: { code: 'DC' } }), [{ code: 'DC', name: 'Devon Cliffs' }]);
    });

    it('should count the documents whatever relations are left out', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_PARKS_PROJECTION, ADD_PARK_CHANGE_SET);
      const projection = await filby.getProjection('Parks', 1);

      const { documents, total } = await filby.getDocuments(projection, await getChangeSetId('2019 Parks'), { include: ['fby_shallow'], pageSize: 1 });
      eq(documents.length, 1);
      eq(total, 3);
    });

    it('should reject include combined with exclude', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_SEASONS_PROJECTION, ADD_PARK_CHANGE_SET);

      await assertRejected('Seasons', { include: ['park'], exclude: ['day_rates'] }, "Option 'include' cannot be combined with 'exclude'");
    });

    it('should reject an option that names no relation', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_SEASONS_PROJECTION, ADD_PARK_CHANGE_SET);

      await assertRejected('Seasons', { include: [] }, "Option 'include' must be a list of one or more fields or relations");
      await assertRejected('Seasons', { include: ['park', ''] }, "Option 'include' must be a list of one or more fields or relations");
      await assertRejected('Seasons', { include: 'park' }, "Option 'include' must be a list of one or more fields or relations");
      await assertRejected('Seasons', { exclude: [] }, "Option 'exclude' must be a list of one or more fields or relations");
      await assertRejected('Seasons', { exclude: [''] }, "Option 'exclude' must be a list of one or more fields or relations");
    });

    it('should reject a name that matches no field or relation', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_PARKS_PROJECTION, ADD_PARK_CHANGE_SET);

      await assertRejected('Parks', { include: ['rates'] }, "Projection 'Parks v1' has no field or relation 'rates'; existing fields and relations are 'code', 'name', 'seasons', 'seasons.type', 'seasons.start', 'seasons.end', 'seasons.rates', 'seasons.rates.band', 'seasons.rates.amount'");
      await assertRejected('Parks', { exclude: ['seasons', 'seasons.park'] }, "Projection 'Parks v1' has no field or relation 'seasons.park'; existing fields and relations are 'code', 'name', 'seasons', 'seasons.type', 'seasons.start', 'seasons.end', 'seasons.rates', 'seasons.rates.band', 'seasons.rates.amount'");
    });

    it('should serve every field of each level named with fby_shallow beside the other names', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_DEEP_PARKS_PROJECTION, ADD_PARK_CHANGE_SET);

      deq(await getDocuments('Parks', { include: ['Seasons.FBY Shallow'], parameters: { code: 'PV' } }), [{ code: 'PV', seasons: [{ type: 'Guests', start: new Date('2019-03-15T00:00:00Z'), end: new Date('2019-11-15T00:00:00Z') }] }]);
      deq(await getDocuments('Parks', { include: ['fby_shallow', 'seasons.park'], parameters: { code: 'PV' } }), [{ code: 'PV', name: 'Primrose Valley', seasons: [{ type: 'Guests', start: new Date('2019-03-15T00:00:00Z'), park: { name: 'Primrose Valley' } }] }]);
    });

    it('should reject the exclusion of fby_shallow', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_SEASONS_PROJECTION, ADD_PARK_CHANGE_SET);

      await assertRejected('Seasons', { exclude: ['fby_shallow'] }, "'fby_shallow' can only be included");
      await assertRejected('Seasons', { exclude: ['park.fby_shallow'] }, "'park.fby_shallow' can only be included");
    });

    it('should reject either option when the projection is declared with dependencies', async (t) => {
      await filby.applyYaml(t.name, ADD_ENTITY, ADD_PROJECTION, vatRates());
      const message = "Projection 'VAT Rates v1' is declared with dependencies, so it has no relations to include or exclude";

      await assertRejected('VAT Rates', { include: ['fby_shallow'] }, message, '2020 VAT Rates');
      await assertRejected('VAT Rates', { exclude: ['rates'] }, message, '2020 VAT Rates');
    });

    it('should reject a request that leaves a relation with nothing in it', async (t) => {
      await filby.applyYaml(t.name, ADD_PARK_ENTITIES, ADD_EMPTY_SEASONS_PROJECTION, ADD_PARK_CHANGE_SET);

      await assertRejected('Parks', { exclude: ['seasons.park', 'seasons.rates'] }, "Relation 'seasons' would be left with nothing in it, so it must keep at least one of 'seasons.rates', 'seasons.park'");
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
