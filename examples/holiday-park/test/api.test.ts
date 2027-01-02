import { ok, strictEqual as eq, deepStrictEqual as deq, match, rejects } from 'node:assert';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, it, before, after } from 'node:test';

import { Filby } from '@filby/framework';
import config from '../config';
import ui from '../filby-ui.json';
import pkg from '../package.json';
import Application from '../lib/Application';
import { startWebhookReceiver } from './webhooks';

const earlierThan = (date: string) => Date.now() < Date.parse(date);
const CURRENT_CATALOGUE_CHANGE_SET = earlierThan('2027-01-01T00:00:00Z') ? 7 : 12;
const CURRENT_PARKS_CHANGE_SET = earlierThan('2027-01-01T00:00:00Z') ? 11 : earlierThan('2027-02-01T00:00:00Z') ? 12 : 13;

describe('API', () => {

  const send = globalThis.fetch;
  const outside: string[] = [];
  let receiver: Awaited<ReturnType<typeof startWebhookReceiver>>;
  let application: Application;

  before(async () => {
    globalThis.fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input);
      if (url.hostname === '127.0.0.1') return send(input, init);
      outside.push(url.href);
      throw new Error(`The tests must not make a request to ${url.href}`);
    };
    receiver = await startWebhookReceiver();
    const webhooks = Object.fromEntries(Object.keys(config.webhooks).map((event) => [event, receiver.url]));
    application = new Application({ config: { ...config, webhooks } });
    await application.start();
  });

  after(async () => {
    await application.stop();
    await receiver.stop();
    globalThis.fetch = send;
  });

  describe('GET /health', () => {
    it('should report the notification status', async () => {
      const response = await get('/health');
      eq(response.status, 200);
      const status = await response.json();
      eq(status.started, true);
      ok(['idle', 'running'].includes(status.poller));
      eq(status.failuresSinceLastSuccess, 0);
      eq(typeof status.pending, 'number');
      eq(typeof status.overdue, 'number');
      eq(typeof status.exhausted, 'number');
    });

    it('should report the service unavailable when the database is unreachable', async () => {
      const unreachable = new Application({ config: { ...config, filby: { ...config.filby, database: { ...config.filby.database, database: 'fby_does_not_exist' } } } });
      try {
        const response = await unreachable.app.request('/health');
        eq(response.status, 503);
        deq(await response.json(), { error: 'Notification status unavailable' });
      } finally {
        await unreachable.stop();
      }
    });
  });

  describe('GET /admin/projections/:name/v:version', () => {
    it('should describe how the migrations declared the projection', async () => {
      const response = await get('/admin/projections/Tides/v1');
      eq(response.status, 200);
      deq(await response.json(), {
        name: 'Tides',
        version: 1,
        description: 'High and low tides at each beach, with the height of each in metres',
        root: { name: 'Beach Tide', version: 1 },
        dependencies: [{ name: 'Beach Tide', version: 1 }],
        query: null,
        columns: null,
        fields: null,
        order: [{ field: 'beach_code', direction: 'ASC', nulls: null }, { field: 'at', direction: 'ASC', nulls: null }],
        parameters: [
          { name: 'beach', field: 'beach_code', match: 'equals', property: ['beach_code'], since: null },
          { name: 'at', field: 'at', match: 'range', property: ['at'], since: null },
        ],
        paging: { pageSize: 50, pageMax: 500 },
        nests: [],
      });
    });

    it('should describe a parameter on a field the documents leave out by the lookup field it joins', async () => {
      const response = await get('/admin/projections/Parks/v1');
      eq(response.status, 200);
      const { parameters } = await response.json();
      deq(parameters.find((parameter: any) => parameter.name === 'amenity'), { name: 'amenity', field: 'amenities.amenity_code', match: 'in', property: ['amenities', 'amenity', 'code'], since: null });
    });

    it('should allow requests from other origins', async () => {
      const response = await application.app.request('/admin/projections', { headers: { Origin: 'https://example.com' } });
      eq(response.status, 200);
      eq(response.headers.get('Access-Control-Allow-Origin'), '*');
    });

    it('should let other origins read the total and the page links', async () => {
      const response = await application.app.request('/admin/projections', { headers: { Origin: 'https://example.com' } });
      eq(response.headers.get('Access-Control-Expose-Headers'), 'X-Total-Count,Link');
    });
  });

  describe('GET /admin/projections/:name/v:version/change-sets', () => {
    it('should link each change set to its migration file on GitHub', async () => {
      const response = await get('/admin/projections/Parks/v1/change-sets');
      eq(response.status, 200);
      const [{ migration }] = await response.json();
      deq(migration, { name: '0002.parks.yaml', url: 'https://github.com/acuminous/filby/blob/main/examples/migrations/0002.parks.yaml' });
    });
  });

  describe('POST /admin/entities/:name/v:version/preprocess', () => {
    it('should check rows sent from another origin', async () => {
      const preflight = await application.app.request('/admin/entities/Park/v1/preprocess', { method: 'OPTIONS', headers: { Origin: 'https://example.com', 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' } });
      eq(preflight.status, 204);
      eq(preflight.headers.get('Access-Control-Allow-Origin'), '*');
      eq(preflight.headers.get('Access-Control-Allow-Methods'), 'GET,POST');
      eq(preflight.headers.get('Access-Control-Allow-Headers'), 'content-type');

      const response = await application.app.request('/admin/entities/Park/v1/preprocess', {
        method: 'POST',
        headers: { Origin: 'https://example.com', 'Content-Type': 'application/json' },
        body: JSON.stringify({ effective: '2030-01-01T00:00:00Z', fields: ['code', 'name'], rows: [['ZZZ', 'Zennor']] }),
      });
      eq(response.status, 200);
      eq(response.headers.get('Access-Control-Allow-Origin'), '*');
      deq((await response.json()).failures, [{ row: 0, field: 'code', message: "Code 'ZZZ' fails the check 'park_code_len'.", check: 'park_code_len' }]);
    });
  });

  describe('GET /admin/instances', () => {
    it('should list the running instance with the version in package.json', async () => {
      const response = await get('/admin/instances');
      eq(response.status, 200);
      const instances = await response.json();
      eq(instances.at(-1).version, pkg.version);
    });
  });

  describe('GET /admin/status', () => {
    it('should report the delivery status of each hook to other origins', async () => {
      const response = await application.app.request('/admin/status', { headers: { Origin: 'https://example.com' } });
      eq(response.status, 200);
      eq(response.headers.get('Access-Control-Allow-Origin'), '*');
      eq(response.headers.get('Cache-Control'), 'no-store');
      const { hooks } = await response.json();
      deq(hooks.map(({ name, event, projection, subscribers }: any) => ({ name, event, projection, subscribers })), [
        { name: 'httpbin/add-change-set/*', event: 'ADD_CHANGE_SET', projection: null, subscribers: 1 },
        { name: 'httpbin/add-change-set/parks-v1', event: 'ADD_CHANGE_SET', projection: { name: 'Parks', version: 1 }, subscribers: 1 },
        { name: 'httpbin/add-projection', event: 'ADD_PROJECTION', projection: null, subscribers: 1 },
      ]);
      ok(hooks.every(({ deliveries }: any) => Array.isArray(deliveries)));
    });
  });

  describe('GET /api/projections', () => {
    it('should list the projections with their descriptions', async () => {
      const response = await get('/api/projections');
      eq(response.status, 200);
      const projections = await response.json();
      deq(projections.map(({ name, version }: any) => `${name} v${version}`), ['Amenities v1', 'Beaches v1', 'Catalogue v1', 'Grades v1', 'Models v1', 'Parks v1', 'Parks v2', 'Tides v1', 'VAT Rates v1']);
      ok(projections.every(({ description }: any) => typeof description === 'string' && description.length > 0));
    });
  });

  describe('What Devon Cliffs sells', () => {
    const devonCliffs = {
      code: 'DC',
      name: 'Devon Cliffs',
      address: 'Sandy Bay',
      town: 'Exmouth',
      county: 'Devon',
      postcode: 'EX8 5BT',
      region: 'South West',
      also_known_as: ['Sandy Bay'],
    };

    it('should redirect to the current change set', async () => {
      const response = await get('/api/projections/Parks/v1?code=DC');
      eq(response.status, 307);
      eq(response.headers.get('Location'), `/api/projections/Parks/v1?code=DC&fby_change_set_id=${CURRENT_PARKS_CHANGE_SET}`);
    });

    it('should respond with the park, its amenities and beach routes in full, seasons, and models with their offers', async () => {
      const response = await get('/api/projections/Parks/v1?fby_change_set_id=10&code=DC');
      eq(response.status, 200);
      eq(response.headers.get('X-Total-Count'), '1');
      const [park] = await response.json();
      deq(park, {
        ...devonCliffs,
        amenities: [
          { amenity: { code: 'AMUSEMENT_ARCADE', name: 'Amusement Arcade', category: 'Entertainment', age_group: 'All Ages', charge: 'Paid', vat_code: 'Family Attraction' } },
          { amenity: { code: 'CRAZY_GOLF', name: 'Crazy Golf', category: 'Sport', age_group: 'All Ages', charge: 'Paid', vat_code: 'Family Attraction' } },
          { amenity: { code: 'INDOOR_POOL', name: 'Indoor Pool', category: 'Pool', age_group: 'All Ages', charge: 'Free', vat_code: 'Family Attraction' } },
          { amenity: { code: 'KIDS_CLUB', name: 'Kids Club', category: 'Entertainment', age_group: 'Children', charge: 'Free', vat_code: 'Family Attraction' } },
          { amenity: { code: 'OUTDOOR_POOL', name: 'Outdoor Pool', category: 'Pool', age_group: 'All Ages', charge: 'Free', vat_code: 'Family Attraction' } },
          { amenity: { code: 'RESTAURANT', name: 'Restaurant', category: 'Food', age_group: 'All Ages', charge: 'Paid', vat_code: 'Standard' } },
          { amenity: { code: 'SHOWBAR', name: 'Showbar', category: 'Entertainment', age_group: 'All Ages', charge: 'Free', vat_code: 'Family Attraction' } },
          { amenity: { code: 'SPLASH_ZONE', name: 'Splash Zone', category: 'Pool', age_group: 'Children', charge: 'Free', vat_code: 'Family Attraction' } },
        ],
        beach_routes: [
          { name: 'Along the beach road', distance_metres: 1200, accessibility: 'Step Free', beach: { code: 'SANDY_BAY', name: 'Sandy Bay', surfaces: ['Sandy', 'Rocky'] } },
          { name: 'Via the cliff path', distance_metres: 400, accessibility: 'Steep Steps', beach: { code: 'SANDY_BAY', name: 'Sandy Bay', surfaces: ['Sandy', 'Rocky'] } },
        ],
        seasons: [
          { customer_type: 'Guest', current_season_start: '2026-03-16', current_season_end: '2026-11-03', next_season_start: '2027-03-16', next_season_end: '2027-11-03' },
          { customer_type: 'Owner', current_season_start: '2026-03-01', current_season_end: '2027-01-06', next_season_start: '2027-03-01', next_season_end: '2028-01-06' },
        ],
        models: [
          { model: { code: 'AMB', name: 'ABI Ambleside' }, offers: [{ year: 2026, offer_type: 'Offer Price', offer_price: '21495.00', discount_percent: null, discount_amount: null }] },
          { model: { code: 'AVO', name: 'Willerby Avonmore' }, offers: [] },
          { model: { code: 'BEV', name: 'ABI Beverley' }, offers: [] },
          { model: { code: 'CAS', name: 'Carnaby Cascade' }, offers: [] },
          { model: { code: 'CLW', name: 'Willerby Clearwater Lodge' }, offers: [{ year: 2025, offer_type: 'Offer Price', offer_price: '64995.00', discount_percent: null, discount_amount: null }] },
          { model: { code: 'HEL', name: 'Carnaby Helmsley' }, offers: [] },
          { model: { code: 'LOI', name: 'Swift Loire' }, offers: [] },
          {
            model: { code: 'RIO', name: 'Willerby Rio' },
            offers: [
              { year: 2025, offer_type: 'Percent Off', offer_price: null, discount_percent: 15, discount_amount: null },
              { year: 2026, offer_type: 'Amount Off', offer_price: null, discount_percent: null, discount_amount: '1000.00' },
            ],
          },
        ],
        map_pin: { marker: { icon: 'beach', zoom: 14 } },
      });
    });
  });

  describe('The parts of a park a client asks for', () => {
    it('should respond with the park alone for fby_shallow', async () => {
      const [park] = await (await get('/api/projections/Parks/v1?fby_change_set_id=10&code=DC&fby_include=fby_shallow')).json();
      deq(park, { code: 'DC', name: 'Devon Cliffs', address: 'Sandy Bay', town: 'Exmouth', county: 'Devon', postcode: 'EX8 5BT', region: 'South West', also_known_as: ['Sandy Bay'] });
    });

    it('should leave the map pin out when it is excluded', async () => {
      const [park] = await (await get('/api/projections/Parks/v1?fby_change_set_id=10&code=HC&fby_include=Map%20Pin')).json();
      deq(park, { code: 'HC', map_pin: { marker: { icon: 'castle', zoom: 12 } } });
      const [without] = await (await get('/api/projections/Parks/v1?fby_change_set_id=10&code=HC&fby_exclude=Map%20Pin')).json();
      eq('map_pin' in without, false);
      deq(Object.keys(without), ['code', 'name', 'address', 'town', 'county', 'postcode', 'region', 'also_known_as', 'amenities', 'beach_routes', 'seasons', 'models']);
    });

    it('should respond with the park codes and the beaches of their routes when the beaches are named by their path', async () => {
      const [park] = await (await get('/api/projections/Parks/v1?fby_change_set_id=10&code=DC&fby_include=Beach%20Routes.Beach')).json();
      deq(Object.keys(park), ['code', 'beach_routes']);
      deq(Object.keys(park.beach_routes[0]), ['name', 'beach']);
      deq(Object.keys(park.beach_routes[0].beach), ['code', 'name', 'surfaces']);
    });

    it('should respond with the fields a client names and the park code', async () => {
      const [park] = await (await get('/api/projections/Parks/v1?fby_change_set_id=10&code=DC&fby_include=Name&fby_include=Town')).json();
      deq(park, { code: 'DC', name: 'Devon Cliffs', town: 'Exmouth' });
      const [route] = (await (await get('/api/projections/Parks/v1?fby_change_set_id=10&code=DC&fby_include=Beach%20Routes.Distance%20Metres')).json())[0].beach_routes;
      deq(Object.keys(route), ['name', 'distance_metres']);
    });

    it('should leave out the fields a client excludes, and still filter by them', async () => {
      const parks = await (await get('/api/projections/Parks/v1?fby_change_set_id=10&region=South%20West&fby_exclude=region&fby_exclude=also_known_as&fby_exclude=seasons&fby_exclude=models&fby_exclude=amenities&fby_exclude=beach_routes&fby_exclude=map_pin')).json();
      ok(parks.length > 0);
      deq(parks.find((park: any) => park.code === 'DC'), { code: 'DC', name: 'Devon Cliffs', address: 'Sandy Bay', town: 'Exmouth', county: 'Devon', postcode: 'EX8 5BT' });
      ok(parks.every((park: any) => !('region' in park)));
    });

    it('should refuse to leave out the park code', async () => {
      const response = await get('/api/projections/Parks/v1?fby_change_set_id=10&fby_exclude=code');
      eq(response.status, 400);
      deq(await response.json(), { error: "Projection 'Parks v1' always returns the key field 'code', so it cannot be excluded" });
    });

    it('should respond with the amenities whole when they are included', async () => {
      const [park] = await (await get('/api/projections/Parks/v1?fby_change_set_id=10&code=DC&fby_include=Amenities')).json();
      deq(Object.keys(park), ['code', 'amenities']);
      deq(Object.keys(park.amenities[0].amenity), ['code', 'name', 'category', 'age_group', 'charge', 'vat_code']);
    });

    it('should refuse a request that leaves the amenities with nothing in them', async () => {
      const response = await get('/api/projections/Parks/v1?fby_change_set_id=10&code=DC&fby_exclude=Amenities.Amenity');
      eq(response.status, 400);
      deq(await response.json(), { error: "Relation 'amenities' would be left with nothing in it, so it must keep at least one of 'amenities.amenity'" });
    });
  });

  describe('What a park offers on each model year', () => {
    it('should deepen the offer on a 2025 Rio and add one on the 2026 Rio for the 2026 season', async () => {
      const [summer2025] = await (await get('/api/projections/Parks/v1?fby_change_set_id=6&code=DC')).json();
      const [season2026] = await (await get('/api/projections/Parks/v1?fby_change_set_id=8&code=DC')).json();
      deq(summer2025.models.find((model: any) => model.model.code === 'RIO').offers, [
        { year: 2025, offer_type: 'Percent Off', offer_price: null, discount_percent: 10, discount_amount: null },
      ]);
      deq(season2026.models.find((model: any) => model.model.code === 'RIO').offers, [
        { year: 2025, offer_type: 'Percent Off', offer_price: null, discount_percent: 15, discount_amount: null },
        { year: 2026, offer_type: 'Amount Off', offer_price: null, discount_percent: null, discount_amount: '1000.00' },
      ]);
    });

    it('should refuse an offer whose value does not match its type', async () => {
      const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'holiday-park-'));
      const filby = new Filby({ ...config.filby, migrations: [...(config.filby.migrations ?? []), directory] });
      try {
        await fs.writeFile(path.join(directory, '0014.percent-off-with-an-amount.yaml'), [
          '- operation: ADD_CHANGE_SET',
          '  description: Percent off with an amount',
          '  effective: 2027-02-01T00:00:00Z',
          '  changes:',
          '    - entity: Park Offer@1',
          '      action: SET',
          '      data:',
          '        - Park Code: DC',
          '          Model Code: AVO',
          '          Year: 2026',
          '          Offer Type: Percent Off',
          '          Discount Amount: 500.00',
        ].join('\n'));
        await rejects(() => filby.init(), (err: Error) => {
          eq(err.message, "0014.percent-off-with-an-amount.yaml: /0/changes/0/data/0 (Park Offer v1) - This row fails the check 'park_offer_value'.");
          return true;
        });
      } finally {
        await filby.stop();
        await fs.rm(directory, { recursive: true, force: true });
      }
    });
  });

  describe('Which beach a park reaches', () => {
    it('should redirect to the change set that loaded the beaches', async () => {
      const response = await get('/api/projections/Beaches/v1');
      eq(response.status, 307);
      eq(response.headers.get('Location'), '/api/projections/Beaches/v1?fby_change_set_id=3');
    });

    it('should respond with the beaches in name order, each with its surfaces', async () => {
      const response = await get('/api/projections/Beaches/v1?fby_change_set_id=3');
      eq(response.status, 200);
      const beaches = await response.json();
      deq(beaches.map((beach: any) => beach.name), ['Black Rock Sands', 'Great Yarmouth North Beach', 'Heads of Ayr', 'Hunmanby Gap', 'Mablethorpe Beach', 'Rockley Point', 'Sandy Bay', 'Tenby Castle Beach', 'Tenby South Beach']);
      deq(beaches.find((beach: any) => beach.code === 'SANDY_BAY'), { code: 'SANDY_BAY', name: 'Sandy Bay', surfaces: ['Sandy', 'Rocky'] });
    });

    it('should list two beaches for Kiln Park, one route to each', async () => {
      const [kilnPark] = await (await get('/api/projections/Parks/v1?fby_change_set_id=10&code=KP')).json();
      deq(kilnPark.beach_routes, [
        { name: 'Into town past the harbour', distance_metres: 1800, accessibility: 'Steps', beach: { code: 'TENBY_CASTLE', name: 'Tenby Castle Beach', surfaces: ['Sandy', 'Rocky'] } },
        { name: 'Through the dunes', distance_metres: 300, accessibility: 'Step Free', beach: { code: 'TENBY_SOUTH', name: 'Tenby South Beach', surfaces: ['Sandy'] } },
      ]);
    });

    it('should list two routes to Sandy Bay for Devon Cliffs, each with the same beach', async () => {
      const [devonCliffs] = await (await get('/api/projections/Parks/v1?fby_change_set_id=10&code=DC')).json();
      deq(devonCliffs.beach_routes.map(({ name, accessibility }: any) => `${name} (${accessibility})`), ['Along the beach road (Step Free)', 'Via the cliff path (Steep Steps)']);
      deq(devonCliffs.beach_routes.map((route: any) => route.beach), [{ code: 'SANDY_BAY', name: 'Sandy Bay', surfaces: ['Sandy', 'Rocky'] }, { code: 'SANDY_BAY', name: 'Sandy Bay', surfaces: ['Sandy', 'Rocky'] }]);
    });

    it('should keep the beach when the park that reached it is sold', async () => {
      const [greenacres] = await (await get('/api/projections/Parks/v1?fby_change_set_id=9&code=GA')).json();
      deq(greenacres.beach_routes, [{ name: 'Across the dunes', distance_metres: 300, accessibility: 'Step Free', beach: { code: 'BLACK_ROCK_SANDS', name: 'Black Rock Sands', surfaces: ['Sandy'] } }]);
      deq(await (await get('/api/projections/Beaches/v1?fby_change_set_id=10&code=BLACK_ROCK_SANDS')).json(), [{ code: 'BLACK_ROCK_SANDS', name: 'Black Rock Sands', surfaces: ['Sandy'] }]);
    });
  });

  describe('Which parks reach a beach of a given surface', () => {
    it('should filter the beaches by a surface they contain', async () => {
      const response = await get('/api/projections/Beaches/v1?fby_change_set_id=3&surface=Rocky');
      eq(response.status, 200);
      deq(await response.json(), [{ code: 'SANDY_BAY', name: 'Sandy Bay', surfaces: ['Sandy', 'Rocky'] }, { code: 'TENBY_CASTLE', name: 'Tenby Castle Beach', surfaces: ['Sandy', 'Rocky'] }]);
    });

    it('should list the parks with a route to a sandy beach', async () => {
      const response = await get('/api/projections/Parks/v1?fby_change_set_id=3&beach_surface=Sandy');
      eq(response.status, 200);
      eq(response.headers.get('X-Total-Count'), '7');
      deq((await response.json()).map((park: any) => park.name), ['Craig Tara', 'Devon Cliffs', 'Golden Sands', 'Greenacres', 'Kiln Park', 'Primrose Valley', 'Seashore']);
    });

    it('should return each matching park with all its beach routes', async () => {
      const response = await get('/api/projections/Parks/v1?fby_change_set_id=3&beach_surface=Rocky');
      eq(response.status, 200);
      const parks = await response.json();
      deq(parks.map((park: any) => park.name), ['Devon Cliffs', 'Kiln Park']);
      deq(parks[1].beach_routes.map((route: any) => route.beach.name), ['Tenby Castle Beach', 'Tenby South Beach']);
    });

    it('should page the parks that offer any of a list of amenities', async () => {
      const response = await get('/api/projections/Parks/v1?fby_change_set_id=3&amenity=NATURE_TRAIL&amenity=SPORTS_COURTS&fby_page=2&fby_page_size=2');
      eq(response.status, 200);
      eq(response.headers.get('X-Total-Count'), '4');
      const parks = await response.json();
      deq(parks.map((park: any) => park.name), ['Richmond', 'Rockley Park']);
      eq(parks[1].amenities.length, 8);
    });
  });

  describe('What a Gold van is', () => {
    it('should respond with the grades in rank order, each with its attributes and the models that hold it, by code, year and name', async () => {
      const response = await get('/api/projections/Grades/v1?fby_change_set_id=7');
      eq(response.status, 200);
      const grades = await response.json();
      deq(grades.map((grade: any) => grade.code), ['Platinum', 'Gold', 'Silver', 'Bronze', 'Saver']);

      const [platinum, gold, , , saver] = grades;
      deq(platinum.attributes.map((attribute: any) => attribute.attribute), ['Double Glazing', 'Central Heating', 'Decking', 'Dishwasher', 'En Suite', 'Patio Doors', 'Integrated Appliances']);
      deq(platinum.models, [
        { year: 2025, model: { code: 'CLW', name: 'Willerby Clearwater Lodge' } },
        { year: 2026, model: { code: 'CLW', name: 'Willerby Clearwater Lodge' } },
        { year: 2025, model: { code: 'HEL', name: 'Carnaby Helmsley' } },
        { year: 2026, model: { code: 'HEL', name: 'Carnaby Helmsley' } },
      ]);
      deq(gold.attributes.map((attribute: any) => attribute.attribute), ['Double Glazing', 'Central Heating', 'Decking', 'En Suite', 'Patio Doors']);
      deq(gold.models.map(({ year, model }: any) => `${model.code} ${year} ${model.name}`), ['AVO 2025 Willerby Avonmore', 'AVO 2026 Willerby Avonmore', 'CAS 2025 Carnaby Cascade', 'CAS 2026 Carnaby Cascade', 'RIO 2025 Willerby Rio', 'RIO 2026 Willerby Rio']);
      deq(saver, {
        code: 'Saver',
        models: [
          { year: 2025, model: { code: 'CHA', name: 'Swift Challenger 580' } },
          { year: 2026, model: { code: 'CHA', name: 'Swift Challenger 580' } },
          { year: 2025, model: { code: 'VER', name: 'Victory Vermont' } },
          { year: 2026, model: { code: 'VER', name: 'Victory Vermont' } },
        ],
        attributes: [],
      });
    });

    it('should filter the grades by code', async () => {
      const response = await get('/api/projections/Grades/v1?fby_change_set_id=12&code=Silver');
      eq(response.status, 200);
      eq(response.headers.get('X-Total-Count'), '1');
      const [silver] = await response.json();
      deq(silver.models.map(({ year, model }: any) => `${model.code} ${year}`), ['AMB 2026', 'BEV 2025', 'BEV 2026', 'BEV 2027', 'LOI 2025', 'LOI 2026', 'LOI 2027']);
    });
  });

  describe('What an amenity is', () => {
    it('should redirect to the change set that last changed the amenities', async () => {
      const response = await get('/api/projections/Amenities/v1');
      eq(response.status, 307);
      eq(response.headers.get('Location'), '/api/projections/Amenities/v1?fby_change_set_id=11');
    });

    it('should respond with the amenity', async () => {
      const response = await get('/api/projections/Amenities/v1?fby_change_set_id=3&code=KIDS_CLUB');
      eq(response.status, 200);
      deq(await response.json(), [{ code: 'KIDS_CLUB', name: 'Kids Club', category: 'Entertainment', age_group: 'Children', charge: 'Free', vat_code: 'Standard' }]);
    });

    it('should charge the family attraction rate on an attraction only while the rate is in force', async () => {
      const codes = await Promise.all([8, 9, 10, 11].map(async (id) => {
        const [amenity] = await (await get(`/api/projections/Amenities/v1?fby_change_set_id=${id}&code=CRAZY_GOLF`)).json();
        return amenity.vat_code;
      }));
      deq(codes, ['Standard', 'Family Attraction', 'Family Attraction', 'Standard']);
    });

    it('should leave an amenity that is not an attraction at the standard rate while the family attraction rate is in force', async () => {
      const [restaurant] = await (await get('/api/projections/Amenities/v1?fby_change_set_id=9&code=RESTAURANT')).json();
      eq(restaurant.vat_code, 'Standard');
    });

    it('should list the change sets that change what an amenity is', async () => {
      const changeLog = await (await get('/api/changelog?projection=Amenities&version=1')).json();
      deq(changeLog.map(({ id, description }: any) => ({ id, description })), [
        { id: 3, description: 'Parks' },
        { id: 9, description: 'Add family attraction rate' },
        { id: 11, description: 'Temporary attraction rate ends' },
      ]);
    });

    it('should filter the amenities by a list of categories in name order', async () => {
      const response = await get('/api/projections/Amenities/v1?fby_change_set_id=3&category=Pool&category=Nature');
      eq(response.status, 200);
      deq((await response.json()).map((amenity: any) => amenity.name), ['Indoor Pool', 'Nature Trail', 'Outdoor Pool', 'Splash Zone']);
    });
  });

  describe('What an entity refers to', () => {
    it('should report the park and the amenity that a park amenity refers to', async () => {
      const entity = await (await get('/admin/entities/Park%20Amenity/v1')).json();
      deq(entity.references, [
        { entity: { name: 'Park', version: 1 }, on: [{ field: 'park_code', key: 'code' }] },
        { entity: { name: 'Amenity', version: 1 }, on: [{ field: 'amenity_code', key: 'code' }] },
      ]);
    });

    it('should report the park model that a park offer refers to by park and model', async () => {
      const entity = await (await get('/admin/entities/Park%20Offer/v1')).json();
      deq(entity.references, [{ entity: { name: 'Park Model', version: 1 }, on: [{ field: 'park_code', key: 'park_code' }, { field: 'model_code', key: 'model_code' }] }]);
    });

    it('should report the VAT rate that an amenity and a model refer to', async () => {
      const amenity = await (await get('/admin/entities/Amenity/v1')).json();
      const model = await (await get('/admin/entities/Model/v1')).json();
      deq(amenity.references, [{ entity: { name: 'VAT Rate', version: 1 }, on: [{ field: 'vat_code', key: 'code' }] }]);
      deq(model.references, [
        { entity: { name: 'Manufacturer', version: 1 }, on: [{ field: 'manufacturer_code', key: 'code' }] },
        { entity: { name: 'VAT Rate', version: 1 }, on: [{ field: 'vat_code', key: 'code' }] },
      ]);
    });

    it('should report every entity that refers to a VAT rate', async () => {
      const entity = await (await get('/admin/entities/VAT%20Rate/v1')).json();
      deq(entity.referencedBy.map((reference: any) => `${reference.entity.name} v${reference.entity.version}`), ['Amenity v1', 'Model v1']);
    });

    it('should report every entity that refers to a park', async () => {
      const entity = await (await get('/admin/entities/Park/v1')).json();
      deq(entity.referencedBy.map((reference: any) => `${reference.entity.name} v${reference.entity.version}`), ['Beach Route v1', 'Park Amenity v1', 'Park Map Pin v1', 'Park Model v1', 'Park Season v1', 'Park Season v2']);
    });
  });

  describe('The catalogue as it stood on a date', () => {
    it('should list the change sets that affect the catalogue', async () => {
      const response = await get('/api/changelog?projection=Catalogue&version=1');
      eq(response.status, 200);
      const changeLog = await response.json();
      deq(changeLog.map(({ id, effective, description }: any) => ({ id, effective, description })), [
        { id: 4, effective: '2025-01-01T00:00:00.000Z', description: '2025 catalogue and price list' },
        { id: 7, effective: '2026-01-01T00:00:00.000Z', description: '2026 catalogue and price list' },
        { id: 12, effective: '2027-01-01T00:00:00.000Z', description: '2027 catalogue and price list' },
      ]);
    });

    it('should respond with the manufacturers, their models, and each model\'s prices and accessories', async () => {
      const response = await get('/api/projections/Catalogue/v1?fby_change_set_id=7');
      eq(response.status, 200);
      const manufacturers = await response.json();
      deq(manufacturers.map((manufacturer: any) => manufacturer.name), ['ABI', 'Atlas', 'Carnaby', 'Swift', 'Victory', 'Willerby']);

      const [ambleside, arizona, beverley] = manufacturers[0].models;
      eq(ambleside.name, 'ABI Ambleside');
      deq(ambleside.prices, [{ year: 2026, list_price: '22995.00' }]);
      deq(ambleside.accessories, [{ code: 'AMB-DEC', name: 'Decking', price: '3995.00' }, { code: 'AMB-VER', name: 'Veranda', price: '2495.00' }]);

      eq(arizona.name, 'ABI Arizona');
      deq(arizona.prices, [{ year: 2025, list_price: '19995.00' }]);
      deq(arizona.accessories, []);

      eq(beverley.name, 'ABI Beverley');
      deq(beverley.prices, [{ year: 2025, list_price: '27495.00' }, { year: 2026, list_price: '28300.00' }]);
    });
  });

  describe('The VAT rate history', () => {
    it('should expose the same four effective dates as the VAT tutorial', async () => {
      const response = await get('/api/changelog?projection=VAT%20Rates&version=1');
      eq(response.status, 200);
      const changeLog = await response.json();
      deq(changeLog.map(({ id, effective, description }: any) => ({ id, effective, description })), [
        { id: 1, effective: '2010-01-01T00:00:00.000Z', description: 'VAT rates at the start of 2010' },
        { id: 2, effective: '2011-01-04T00:00:00.000Z', description: 'Standard rate rises to 20%' },
        { id: 9, effective: '2026-06-24T23:00:00.000Z', description: 'Add family attraction rate' },
        { id: 11, effective: '2026-09-01T23:00:00.000Z', description: 'Temporary attraction rate ends' },
      ]);
    });

    it('should update the standard rate and add and remove the temporary rate', async () => {
      const initial = await (await get('/api/projections/VAT%20Rates/v1?fby_change_set_id=1')).json();
      const standardIncrease = await (await get('/api/projections/VAT%20Rates/v1?fby_change_set_id=2')).json();
      const during = await (await get('/api/projections/VAT%20Rates/v1?fby_change_set_id=9')).json();
      const after = await (await get('/api/projections/VAT%20Rates/v1?fby_change_set_id=11')).json();
      const reduced = { code: 'Reduced', name: 'Reduced rate', rate: 5 };
      const standard = { code: 'Standard', name: 'Standard rate', rate: 20 };
      const zero = { code: 'Zero', name: 'Zero rate', rate: 0 };
      deq(initial, [reduced, { ...standard, rate: 17.5 }, zero]);
      deq(standardIncrease, [reduced, standard, zero]);
      deq(during, [
        { code: 'Family Attraction', name: 'Admission to qualifying attractions', rate: 5 },
        reduced,
        standard,
        zero,
      ]);
      deq(after, [reduced, standard, zero]);
    });

    it('should serve the rates as CSV', async () => {
      const response = await get('/api/projections/VAT%20Rates/v1?fby_change_set_id=9&fby_format=csv');
      eq(response.status, 200);
      eq(response.headers.get('Content-Type'), 'text/csv; charset=utf-8');
      eq(await response.text(), [
        'code,name,rate',
        'Family Attraction,Admission to qualifying attractions,5',
        'Reduced,Reduced rate,5',
        'Standard,Standard rate,20',
        'Zero,Zero rate,0',
        '',
      ].join('\r\n'));
    });
  });

  describe('The 2027 price list', () => {
    it('should serve a change set that is not yet live without redirecting to it', async () => {
      const redirect = await get('/api/projections/Catalogue/v1');
      eq(redirect.status, 307);
      eq(redirect.headers.get('Location'), `/api/projections/Catalogue/v1?fby_change_set_id=${CURRENT_CATALOGUE_CHANGE_SET}`);

      const response = await get('/api/projections/Catalogue/v1?fby_change_set_id=12&code=VIC');
      eq(response.status, 200);
      const [victory] = await response.json();
      eq(victory.models.length, 1);
      eq(victory.models[0].name, 'Victory Vermont Classic');
      deq(victory.models[0].prices, [{ year: 2025, list_price: '15995.00' }, { year: 2026, list_price: '16450.00' }, { year: 2027, list_price: '16950.00' }]);
      deq(victory.models[0].accessories, [{ code: 'VER-DEC', name: 'Decking', price: '4195.00' }, { code: 'VER-VER', name: 'Veranda', price: '2595.00' }]);
    });
  });

  describe('The rename and the sale', () => {
    it('should rename Richmond and delete Greenacres', async () => {
      const [richmond] = await (await get('/api/projections/Parks/v1?fby_change_set_id=7&code=RI&fby_include=fby_shallow')).json();
      eq(richmond.name, 'Richmond');
      const [skegness] = await (await get('/api/projections/Parks/v1?fby_change_set_id=8&code=RI&fby_include=fby_shallow')).json();
      deq(skegness, { ...richmond, name: 'Skegness' });

      const before = await get('/api/projections/Parks/v1?fby_change_set_id=9');
      eq(before.headers.get('X-Total-Count'), '10');
      const after = await get('/api/projections/Parks/v1?fby_change_set_id=10');
      eq(after.headers.get('X-Total-Count'), '9');
      deq((await after.json()).map((park: any) => park.name), ['Craig Tara', 'Devon Cliffs', 'Golden Sands', 'Haggerston Castle', 'Kiln Park', 'Primrose Valley', 'Rockley Park', 'Seashore', 'Skegness']);
    });
  });

  describe('The opening dates', () => {
    it('should leave the opening date out of documents before the change set that follows ALTER_ENTITY', async () => {
      const [park] = await (await get('/api/projections/Parks/v1?fby_change_set_id=12&code=DC')).json();
      eq('opened' in park, false);
    });

    it('should carry the opening date from that change set, as null where none was given', async () => {
      const response = await get('/api/projections/Parks/v1?fby_change_set_id=13&fby_include=fby_shallow');
      eq(response.status, 200);
      const parks = await response.json();
      deq(parks.find((park: any) => park.code === 'DC'), { code: 'DC', name: 'Devon Cliffs', address: 'Sandy Bay', town: 'Exmouth', county: 'Devon', postcode: 'EX8 5BT', region: 'South West', also_known_as: ['Sandy Bay'], opened: '1955-05-28' });
      eq(parks.find((park: any) => park.code === 'HC').opened, null);
    });

    it('should report since for the field that ALTER_ENTITY added', async () => {
      const entity = await (await get('/admin/entities/Park/v1')).json();
      deq(entity.fields.at(-1), { name: 'opened', declaredName: 'Opened', type: 'DATE', json: null, key: false, nullable: true, since: 13 });
    });

    it('should carry the fields that ALTER_PROJECTION added to a lookup from the same change set', async () => {
      const [earlier] = await (await get('/api/projections/Parks/v1?fby_change_set_id=12&code=DC')).json();
      deq(earlier.models[0].model, { code: 'AMB', name: 'ABI Ambleside' });
      const [later] = await (await get('/api/projections/Parks/v1?fby_change_set_id=13&code=DC')).json();
      deq(Object.keys(later.models[0].model), ['code', 'name', 'berths', 'bedrooms']);
    });

    it('should filter by the parameter that ALTER_PROJECTION added, at any change set', async () => {
      const response = await get('/api/projections/Parks/v1?fby_change_set_id=13&opened_since=1960-01-01');
      eq(response.status, 200);
      deq((await response.json()).map((park: any) => park.name), ['Golden Sands', 'Kiln Park', 'Seashore']);
      eq((await get('/api/projections/Parks/v1?fby_change_set_id=10&opened_since=1960-01-01')).status, 200);
    });
  });

  describe('The seasons by year', () => {
    it('should serve a season for each year from version 2 of the projection', async () => {
      const response = await get('/api/projections/Parks/v2?fby_change_set_id=14&code=DC');
      eq(response.status, 200);
      const [park] = await response.json();
      deq(park.seasons, [
        { customer_type: 'Guest', year: 2026, opens: '2026-03-16', closes: '2026-11-03' },
        { customer_type: 'Guest', year: 2027, opens: '2027-03-16', closes: '2027-11-03' },
        { customer_type: 'Owner', year: 2026, opens: '2026-03-01', closes: '2027-01-06' },
        { customer_type: 'Owner', year: 2027, opens: '2027-03-01', closes: '2028-01-06' },
      ]);
      eq(park.opened, '1955-05-28');
    });

    it('should keep serving the current and next season from version 1', async () => {
      const [park] = await (await get('/api/projections/Parks/v1?fby_change_set_id=13&code=DC')).json();
      deq(Object.keys(park.seasons[0]), ['customer_type', 'current_season_start', 'current_season_end', 'next_season_start', 'next_season_end']);
    });

    it('should list both versions of the entity', async () => {
      const entities = await (await get('/admin/entities')).json();
      deq(entities.filter(({ name }: any) => name === 'Park Season').map(({ version }: any) => version), [1, 2]);
    });
  });

  describe('The tides at a beach', () => {
    it('should load the tides of the 2027 season in one change set', async () => {
      const changeLog = await (await get('/api/changelog?projection=Tides&version=1')).json();
      deq(changeLog.map(({ id, effective, description }: any) => ({ id, effective, description })), [{ id: 15, effective: '2027-03-01T00:00:00.000Z', description: '2027 tide times' }]);
      eq((await get('/api/projections/Tides/v1?fby_change_set_id=15')).headers.get('X-Total-Count'), '9565');
    });

    it('should serve the tides at a beach between two moments, each given with its offset', async () => {
      const response = await get('/api/projections/Tides/v1?fby_change_set_id=15&beach=MABLETHORPE&at_from=2027-03-28T00:00:00Z&at_to=2027-03-28T23:59:59%2B01:00');
      eq(response.status, 200);
      deq(await response.json(), [
        { beach_code: 'MABLETHORPE', at: '2027-03-28T01:48:00.000Z', tide: 'High', height: 6 },
        { beach_code: 'MABLETHORPE', at: '2027-03-28T08:10:00.000Z', tide: 'Low', height: 1.3 },
        { beach_code: 'MABLETHORPE', at: '2027-03-28T14:14:00.000Z', tide: 'High', height: 6.1 },
        { beach_code: 'MABLETHORPE', at: '2027-03-28T20:35:00.000Z', tide: 'Low', height: 1.2 },
      ]);
    });

    it('should tell apart the two hours that share a time on the day the clocks go back', async () => {
      const first = await (await get('/api/projections/Tides/v1?fby_change_set_id=15&at_from=2027-10-31T01:00:00%2B01:00&at_to=2027-10-31T01:59:00%2B01:00')).json();
      deq(first.map(({ beach_code, at }: any) => `${beach_code} ${at}`), ['HEADS_OF_AYR 2027-10-31T00:52:00.000Z', 'TENBY_CASTLE 2027-10-31T00:55:00.000Z', 'TENBY_SOUTH 2027-10-31T00:48:00.000Z']);
      const second = await (await get('/api/projections/Tides/v1?fby_change_set_id=15&at_from=2027-10-31T01:00:00Z&at_to=2027-10-31T01:59:00Z')).json();
      deq(second.map(({ beach_code, at }: any) => `${beach_code} ${at}`), ['SANDY_BAY 2027-10-31T01:52:00.000Z']);
    });

    it('should page the tides', async () => {
      const response = await get('/api/projections/Tides/v1?fby_change_set_id=15&beach=SANDY_BAY&fby_page=2');
      eq(response.status, 200);
      eq((await response.json()).length, 50);
      eq(response.headers.get('Link'), '</api/projections/Tides/v1?beach=SANDY_BAY&fby_change_set_id=15&fby_page=1>; rel="prev", </api/projections/Tides/v1?beach=SANDY_BAY&fby_change_set_id=15&fby_page=3>; rel="next"');
    });
  });

  describe('The description of a model', () => {
    it('should serve each line of the description', async () => {
      const [victory] = await (await get('/api/projections/Catalogue/v1?fby_change_set_id=7&code=VIC')).json();
      eq(victory.models[0].description, 'Entry level caravan with no fitted heating.\nTwo bedrooms and a shower room.');
    });
  });

  describe('GET /api/projections/Models/v1', () => {
    it('should let other origins read the total and the page links', async () => {
      const response = await application.app.request('/api/projections/Models/v1?fby_change_set_id=7&fby_page_size=5', { headers: { Origin: 'https://example.com' } });
      eq(response.status, 200);
      eq(response.headers.get('Access-Control-Expose-Headers'), 'X-Total-Count,Link');
    });

    it('should page the models that match the parameters', async () => {
      const response = await get('/api/projections/Models/v1?fby_change_set_id=7&heating=Gas&heating=Electric&berths_from=6&fby_page=1&fby_page_size=5');
      eq(response.status, 200);
      eq(response.headers.get('X-Total-Count'), '11');
      eq(response.headers.get('Link'), '</api/projections/Models/v1?berths_from=6&fby_change_set_id=7&fby_page=2&fby_page_size=5&heating=Electric&heating=Gas>; rel="next"');
      const models = await response.json();
      deq(models.map((model: any) => model.code), ['AMB', 'ARZ', 'BEV', 'FES', 'MOO']);

      const lastPage = await get('/api/projections/Models/v1?fby_change_set_id=7&heating=Gas&heating=Electric&berths_from=6&fby_page=3&fby_page_size=5');
      eq(lastPage.headers.get('Link'), '</api/projections/Models/v1?berths_from=6&fby_change_set_id=7&fby_page=2&fby_page_size=5&heating=Electric&heating=Gas>; rel="prev"');
      deq((await lastPage.json()).map((model: any) => model.code), ['RIO']);
    });

    it('should filter the models by manufacturer and name it', async () => {
      const response = await get('/api/projections/Models/v1?fby_change_set_id=7&manufacturer=SWI');
      eq(response.status, 200);
      const models = await response.json();
      deq(models.map((model: any) => model.name), ['Swift Challenger 580', 'Swift Loire']);
      deq(models.map((model: any) => model.manufacturer), [{ code: 'SWI', name: 'Swift' }, { code: 'SWI', name: 'Swift' }]);
      eq(models[0].berths, 4);
      eq(models[0].length, 24.5);
      eq(models[0].double_glazed, true);
      eq(models[0].vat_code, 'Standard');
    });

    it('should give a holiday caravan the reduced rate and a residential lodge the zero rate', async () => {
      const models = await (await get('/api/projections/Models/v1?fby_change_set_id=12&manufacturer=WIL')).json();
      deq(models.map((model: any) => `${model.name}: ${model.vat_code}`), ['Willerby Avonmore: Reduced', 'Willerby Clearwater Lodge: Zero', 'Willerby Rio: Reduced']);
    });
  });

  describe('GET /api/projections/Parks/v1', () => {
    it('should filter the parks by the start of their name', async () => {
      const response = await get('/api/projections/Parks/v1?fby_change_set_id=3&name=G');
      eq(response.status, 200);
      deq((await response.json()).map((park: any) => park.name), ['Golden Sands', 'Greenacres']);
    });

    it('should filter the parks by a list of regions', async () => {
      const response = await get('/api/projections/Parks/v1?fby_change_set_id=3&region=Scotland&region=Wales');
      eq(response.status, 200);
      deq((await response.json()).map((park: any) => park.name), ['Craig Tara', 'Greenacres', 'Kiln Park']);
    });

    it('should page the parks', async () => {
      const response = await get('/api/projections/Parks/v1?fby_change_set_id=10&fby_page=2&fby_page_size=4');
      eq(response.status, 200);
      eq(response.headers.get('X-Total-Count'), '9');
      eq(response.headers.get('Link'), '</api/projections/Parks/v1?fby_change_set_id=10&fby_page=1&fby_page_size=4>; rel="prev", </api/projections/Parks/v1?fby_change_set_id=10&fby_page=3&fby_page_size=4>; rel="next"');
      deq((await response.json()).map((park: any) => park.name), ['Kiln Park', 'Primrose Valley', 'Rockley Park', 'Seashore']);
    });
  });

  describe('GET /api/openapi.json', () => {
    it('should describe the projections', async () => {
      const response = await get('/api/openapi.json');
      eq(response.status, 200);
      const document = await response.json();
      eq(document.info.title, 'Holiday Park Data Service');
      deq(Object.keys(document.paths), ['/projections', '/changelog', '/changeset', '/projections/Amenities/v1', '/projections/Beaches/v1', '/projections/Catalogue/v1', '/projections/Grades/v1', '/projections/Models/v1', '/projections/Parks/v1', '/projections/Parks/v2', '/projections/Tides/v1', '/projections/VAT%20Rates/v1']);

      const detailed = schema(document, 'Parks');
      deq(Object.keys(detailed.properties), ['code', 'name', 'address', 'town', 'county', 'postcode', 'region', 'also_known_as', 'opened', 'amenities', 'beach_routes', 'seasons', 'models', 'map_pin']);
      deq(detailed.properties.opened, { type: ['string', 'null'], format: 'date', 'x-filby-since': 13 });
      deq(detailed.required, ['code', 'name', 'address', 'town', 'county', 'postcode', 'region', 'also_known_as', 'amenities', 'beach_routes', 'seasons', 'models', 'map_pin']);
      deq(detailed.properties.region, { type: 'string', enum: ['Scotland', 'North East', 'Yorkshire', 'North West', 'Wales', 'Midlands', 'East', 'South East', 'South West'] });
      deq(detailed.properties.also_known_as, { type: 'array', items: { type: 'string' } });
      deq(document.paths['/projections/Parks/v1'].get.parameters.map((parameter: any) => parameter.name), ['fby_change_set_id', 'fby_at', 'code', 'name', 'region', 'beach_surface', 'amenity', 'opened_since', 'fby_page', 'fby_page_size', 'fby_exclude', 'fby_include', 'fby_format', 'If-None-Match']);
      const detailedParameters = document.paths['/projections/Parks/v1'].get.parameters;
      deq(detailedParameters.find((parameter: any) => parameter.name === 'beach_surface').schema, { type: 'string', enum: ['Sandy', 'Shingle', 'Pebbles', 'Rocky'] });
      deq(detailedParameters.find((parameter: any) => parameter.name === 'amenity').schema, { type: 'array', items: { type: 'string' } });
      deq(detailed.properties.seasons.items.properties.current_season_start, { type: 'string', format: 'date' });
      deq(detailed.properties.seasons.items.properties.next_season_start, { type: ['string', 'null'], format: 'date' });
      deq(Object.keys(detailed.properties.amenities.items.properties), ['amenity']);
      deq(detailed.properties.amenities.items.required, ['amenity']);
      const [amenity, amenityNull] = detailed.properties.amenities.items.properties.amenity.anyOf;
      deq(amenityNull, { type: 'null' });
      deq(Object.keys(amenity.properties), ['code', 'name', 'category', 'age_group', 'charge', 'vat_code']);
      deq(amenity.required, ['code', 'name', 'category', 'age_group', 'charge', 'vat_code']);
      deq(amenity.properties.age_group, { type: 'string', enum: ['All Ages', 'Children', 'Adults'] });
      deq(amenity.properties.vat_code, { type: 'string' });
      deq(Object.keys(detailed.properties.beach_routes.items.properties), ['name', 'distance_metres', 'accessibility', 'beach']);
      deq(detailed.properties.beach_routes.items.properties.accessibility, { type: 'string', enum: ['Step Free', 'Steps', 'Steep Steps'] });
      const [beach, beachNull] = detailed.properties.beach_routes.items.properties.beach.anyOf;
      deq(beachNull, { type: 'null' });
      deq(Object.keys(beach.properties), ['code', 'name', 'surfaces']);
      deq(beach.properties.surfaces, { type: 'array', items: { type: 'string', enum: ['Sandy', 'Shingle', 'Pebbles', 'Rocky'] } });
      deq(Object.keys(detailed.properties.models.items.properties), ['offers', 'model']);
      deq(Object.keys(detailed.properties.models.items.properties.model.anyOf[0].properties), ['code', 'name', 'berths', 'bedrooms']);
      deq(detailed.properties.models.items.properties.model.anyOf[0].properties.berths, { type: 'integer', 'x-filby-since': 13 });
      const offers = detailed.properties.models.items.properties.offers;
      deq(Object.keys(offers.items.properties), ['year', 'offer_type', 'offer_price', 'discount_percent', 'discount_amount']);
      deq(offers.items.required, ['year', 'offer_type']);
      deq(offers.items.properties.offer_type, { type: 'string', enum: ['Offer Price', 'Percent Off', 'Amount Off'] });
      deq(offers.items.properties.offer_price, { type: ['string', 'null'] });
      deq(offers.items.properties.discount_percent, { type: ['number', 'null'] });

      const seasons = schema(document, 'Parks', 2).properties.seasons.items;
      deq(Object.keys(seasons.properties), ['customer_type', 'year', 'opens', 'closes']);
      deq(seasons.required, ['customer_type', 'year', 'opens', 'closes']);
      deq(Object.keys(schema(document, 'Parks', 2).properties.models.items.properties.model.anyOf[0].properties.berths), ['type']);

      const beaches = schema(document, 'Beaches');
      deq(document.paths['/projections/Beaches/v1'].get.parameters.map((parameter: any) => parameter.name), ['fby_change_set_id', 'fby_at', 'code', 'surface', 'fby_page', 'fby_page_size', 'fby_exclude', 'fby_include', 'fby_format', 'If-None-Match']);
      deq(document.paths['/projections/Beaches/v1'].get.parameters.find((parameter: any) => parameter.name === 'fby_exclude').schema.items.enum, ['name', 'surfaces']);
      deq(beaches.required, ['code', 'name', 'surfaces']);

      const grades = schema(document, 'Grades');
      deq(grades.properties.code, { type: 'string', enum: ['Platinum', 'Gold', 'Silver', 'Bronze', 'Saver'] });
      deq(grades.required, ['code', 'models', 'attributes']);
      deq(grades.properties.models.items.required, ['year', 'model']);
      deq(Object.keys(grades.properties.models.items.properties.model.anyOf[0].properties), ['code', 'name']);
      deq(grades.properties.attributes.items.properties.attribute, { type: 'string', enum: ['Double Glazing', 'Central Heating', 'Decking', 'Dishwasher', 'En Suite', 'Patio Doors', 'Integrated Appliances'] });

      const amenities = schema(document, 'Amenities');
      deq(amenities.required, ['code', 'name', 'category', 'age_group', 'charge', 'vat_code']);
      deq(amenities.properties.charge, { type: 'string', enum: ['Free', 'Paid'] });

      const models = schema(document, 'Models');
      deq(models.properties.berths, { type: 'integer' });
      deq(models.properties.length, { type: 'number' });
      deq(models.properties.double_glazed, { type: 'boolean' });
      deq(models.properties.vat_code, { type: 'string' });
      deq(models.required, ['code', 'name', 'berths', 'bedrooms', 'length', 'width', 'heating', 'double_glazed', 'vat_code', 'description', 'prices', 'accessories', 'manufacturer']);
      deq(Object.keys(models.properties.manufacturer.anyOf[0].properties), ['code', 'name']);

      const catalogue = schema(document, 'Catalogue');
      deq(Object.keys(catalogue.properties.models.items.properties), ['code', 'name', 'berths', 'bedrooms', 'length', 'width', 'heating', 'double_glazed', 'vat_code', 'description', 'prices', 'accessories']);
      deq(Object.keys(catalogue.properties.models.items.properties.prices.items.properties), ['year', 'list_price']);
    });
  });

  describe('The fields and relations a projection offers to include or exclude', () => {
    it('should not offer to exclude the only thing a relation holds', async () => {
      const document = await (await get('/api/openapi.json')).json();
      for (const version of [1, 2]) {
        const { parameters } = document.paths[`/projections/Parks/v${version}`].get;
        const excludable = parameters.find((parameter: any) => parameter.name === 'fby_exclude').schema.items.enum;
        const includable = parameters.find((parameter: any) => parameter.name === 'fby_include').schema.items.enum;
        for (const name of ['map_pin.marker', 'amenities.amenity']) {
          ok(includable.includes(name), `Parks v${version} ${name}`);
          ok(!excludable.includes(name), `Parks v${version} ${name}`);
        }
        for (const name of ['map_pin', 'amenities']) ok(excludable.includes(name), `Parks v${version} ${name}`);
      }
    });

    it('should serve a request for each value that a projection offers, sent alone', async () => {
      const document = await (await get('/api/openapi.json')).json();
      const offers = Object.entries<any>(document.paths).flatMap(([path, { get: { parameters } }]) =>
        (parameters ?? []).filter(({ name }: any) => ['fby_include', 'fby_exclude'].includes(name)).flatMap(({ name, schema }: any) => schema.items.enum.map((value: string) => ({ path, name, value }))));
      deq([...new Set(offers.map(({ path, name }) => `${name} ${path}`))].length, 18);

      for (const { path, name, value } of offers) {
        const response = await get(`/api${path}?fby_change_set_id=13&${name}=${encodeURIComponent(value)}`);
        eq(response.status, 200, `${path} ${name}=${value}`);
      }
    });
  });

  describe('GET /documentation', () => {
    it('should render the generated OpenAPI document', async () => {
      const response = await get('/documentation');
      eq(response.status, 200);
      match(response.headers.get('Content-Type') ?? '', /text\/html/);
      match(await response.text(), /\/api\/openapi\.json/);
    });
  });

  describe('The Filby UI tour', () => {
    const [space] = ui.spaces;
    const [{ tour }] = space.environments;
    if (!tour) throw new Error('The first environment of the example has no tour');

    it('asks for a user and an environment the example has, on its Releases steps', () => {
      const releases = tour.steps.filter((step: { path: string }) => step.path === '/releases');
      const users = ui.drivers['@filby/in-memory-driver'].users.map(({ userName }: { userName: string }) => userName);
      const environments = space.environments.map(({ name }: { name: string }) => name);
      ok(releases.length > 0);
      for (const { signIn, environment } of releases) {
        ok(signIn === undefined || users.includes(signIn), `${signIn} is not a user`);
        ok(environment === undefined || environments.includes(environment), `${environment} is not an environment`);
      }
    });

    for (const [index, step] of tour.steps.entries()) {
      if (step.path === '/releases') continue;
      it(`step ${index + 1}, ${step.title}, opens something the service holds`, async () => {
        const [resource, changeSetId] = new URL(step.path, 'http://localhost').pathname.split('/change-sets/');
        const declaration = resource.replace(/\/(design|hooks)$/, '');
        eq((await get(`/admin${declaration}`)).status, 200, declaration);
        if (changeSetId === undefined) return;
        const changeSets = await (await get(`/admin${declaration}/change-sets`)).json();
        ok(changeSets.some(({ id }: { id: number }) => id === Number(changeSetId)), `${declaration} has no change set ${changeSetId}`);
      });
    }
  });

  describe('Webhooks', () => {
    it('should deliver every notification without a request outside this machine', async () => {
      const deadline = Date.now() + 30000;
      let waiting = Infinity;
      while (waiting > 0 && outside.length === 0 && Date.now() < deadline) {
        const { pending, claimed } = await (await get('/health')).json();
        waiting = pending + claimed;
        if (waiting > 0) await new Promise((resolve) => setTimeout(resolve, 250));
      }
      deq(outside, []);
      eq(waiting, 0);
    });
  });

  function schema(document: any, projection: string, version = 1) {
    return document.paths[`/projections/${encodeURIComponent(projection)}/v${version}`].get.responses['200'].content['application/json'].schema.items;
  }

  function get(path: string) {
    return application.app.request(path);
  }
});
