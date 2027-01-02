import { cp, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { Filby } from '@filby/framework';
import { createControlledDriver } from '@filby/in-memory-driver';
import { expect, test } from '@playwright/test';
import { Client } from 'pg';

import { createUi } from '../../lib/index.js';
import type { Document, EntityChangeSet, EntityDeclaration, EnumDeclaration } from '../../src/types.js';
import { checkSheet } from '../../src/workbook/check.js';
import { createQueue, loadSheet } from '../../src/workbook/load.js';
import { Sheet } from '../../src/workbook/sheet.js';
import { type Cell, formatList } from '../../src/workbook/values.js';
import { type Frame, type Properties, effectiveOf, endOf, frameOf, writeChangeSet } from '../../src/workbook/write.js';

const REPOSITORY = path.resolve(import.meta.dirname, '..', '..', '..');
const DATABASE_SERVER = { host: '127.0.0.1', port: 5433, user: 'fby_example', password: 'fby_example' };
const DRIVER = '@filby/in-memory-driver';
const SERVER = 'parks-staging';
const ZONE = 'Europe/London';
const ORIGIN = 'http://ui.test';
const FOLDER = 'data/migrations';
const TAGS = ['a,b', 'say "hi"', ' padded ', 'back\\slash', '', null, 'NULL', 'null', '{curly}', 'two\nlines', 'tab\there', "it's", 'plain', 'plain'];
const FEATURES = ['Sea view, west', 'Says "quiet"', ' padded ', 'back\\slash', '{curly}', 'NULL', null, 'Hook-up', 'Hook-up'];
const PITCHES = `- operation: ADD_ENTITY
  name: Pitch
  fields:
    Code: TEXT
    Name:
      type: TEXT
      nullable: false
    Opens: TIMESTAMP WITH TIME ZONE
    Notes: TEXT
    Details: JSONB
  key:
    - Code

- operation: ADD_CHANGE_SET
  description: Pitches
  effective: 2026-01-01T00:00:00Z
  changes:
    - entity: Pitch@1
      action: SET
      data:
        - Code: A1
          Name: Sea view
          Opens: 2026-03-01T09:00:00Z
          Notes: Faces west
          Details:
            hookup: true
            amps: [10, 16]
        - Code: B2
          Name: Hill
          Notes: ""
        - Code: C3
          Name: Orchard
          Details:
            hookup: false

- operation: ADD_CHANGE_SET
  description: Parks and a beach that no row refers to
  effective: 2026-01-01T00:00:00Z
  changes:
    - entity: Park@1
      action: SET
      data:
        - Code: QA
          Name: Quay Head
          Address: Harbour Road
          Town: Whitby
          County: North Yorkshire
          Postcode: YO21 1AB
          Region: North East
          Also Known As: []
        - Code: QB
          Name: Quarry Bank
          Address: Mill Lane
          Town: Whitby
          County: North Yorkshire
          Postcode: YO21 1AC
          Region: North East
          Also Known As: []
    - entity: Beach@1
      action: SET
      data:
        - Code: QUAY_SANDS
          Name: Quay Sands
          Surfaces: [Sandy]

- operation: ADD_ENUM
  name: Plot Feature
  values:
    - Hook-up
    - "Sea view, west"
    - 'Says "quiet"'
    - " padded "
    - 'back\\slash'
    - "{curly}"
    - "NULL"

- operation: ADD_ENUM
  name: Plot Grade
  values:
    - A
    - B

- operation: ADD_ENTITY
  name: Plot
  fields:
    Code: TEXT
    Name: TEXT
    Tags: TEXT[]
    Features: Plot Feature[]
    Sizes:
      type: NUMERIC(6,2)[]
      json: number
    Opens: TIMESTAMP WITH TIME ZONE[]
  key:
    - Code

- operation: ADD_CHANGE_SET
  description: Plots
  effective: 2026-01-01T00:00:00Z
  changes:
    - entity: Plot@1
      action: SET
      data:
        - Code: P1
          Name: One
          Tags: [sea]
          Features: [Hook-up]
          Sizes: [1.50]
        - Code: P2
          Name: Two
          Tags: [sea]
          Features: [Hook-up]
        - Code: P3
          Name: Three
          Tags: [sea]
          Features: [Hook-up]
        - Code: P4
          Name: Four
          Tags: ["a,b", 'say "hi"', " padded ", "", null, "NULL", "{curly}"]
          Features: ["Sea view, west", 'Says "quiet"', null, " padded "]
          Sizes: [10.00, null, 2.5]
        - Code: P5
          Name: Five
          Tags: []
          Features: []
          Sizes: []

- operation: ADD_CHANGE_SET
  description: Pitches and plots 2028
  effective: 2028-02-01T00:00:00Z
  changes:
    - entity: Pitch@1
      action: SET
      data:
        - Code: B2
          Name: Hillside
          Opens: 2027-07-01T08:00:00Z
          Notes: "Line one\\nLine two, with a comma"
    - entity: Plot@1
      action: SET
      data:
        - Code: P1
          Name: One
          Tags: ${JSON.stringify(TAGS)}
          Features: ${JSON.stringify(FEATURES)}
          Sizes: [1.50, null, -0.25]
          Opens: ["2027-07-01T08:00:00Z", "2027-07-01T09:00:00Z", null]
        - Code: P2
          Name: Two
          Tags: []
          Features: []
          Sizes: []
          Opens: []
        - Code: P3
          Name: Three
        - Code: P6
          Name: Six
          Tags: ["one, two", three]
          Features: ["Sea view, west"]

- operation: ADD_ENTITY
  name: Sign
  fields:
    Code: TEXT
    Wording: TEXT
    Details: JSONB
    Marker: JSON
    Extras: JSONB[]
  key:
    - Code

- operation: ADD_CHANGE_SET
  description: Signs
  effective: 2026-01-01T00:00:00Z
  changes:
    - entity: Sign@1
      action: SET
      data:
        - Code: S1
          Wording: Welcome
          Details:
            text: 'say "hi", twice'
            sizes: [1, 2.5, null]
            nested:
              lit: true
              note: ""
          Marker: [1, "two", null]
          Extras: [{ fixing: 'post, "steel"' }, 2, "three", null]
        - Code: S2
          Wording: Exit
          Details: a string
          Marker: 12
        - Code: S3
          Wording: North gate
          Marker: false
        - Code: S4
          Wording: Way in
`;

type Tab = { name: string; sheet: Sheet };

let database: string;
let migrations: string;
let filby: Filby;
let ui: ReturnType<typeof createUi>;
let controller: ReturnType<typeof createControlledDriver>['controller'];
let cookie: string;

test.describe.configure({ mode: 'serial' });

test.beforeAll(async () => {
  database = `${process.env.PGDATABASE || 'fby_example'}_written`;
  await administer(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`, `CREATE DATABASE ${database}`);
  migrations = await mkdtemp(path.join(tmpdir(), 'filby-written-'));
  await cp(path.join(REPOSITORY, 'examples', 'migrations'), migrations, { recursive: true });
  await writeFile(path.join(migrations, '0014.pitches.yaml'), PITCHES);
  filby = await applied();
  await stored("UPDATE pitch_v1 SET notes = '' WHERE code = 'B2' AND notes IS NULL");
  const made = quietly(() => createControlledDriver({ users: [{ userName: 'ada', name: 'Ada Okafor', password: 'ada' }], servers: [{ name: SERVER, branch: 'main' }], migrations: [{ folder: FOLDER }], access: { users: { ada: { [SERVER]: ['READ_CHANGES', 'READ_DRAFTS', 'CREATE_DRAFT', 'PROPOSE_DRAFT'] } } } } as never));
  controller = made.controller;
  const present = (await readdir(migrations)).filter((name) => /^\d+\./.test(name)).sort();
  controller.changeArrives(SERVER, { author: 'ada', title: 'The holiday park', comment: '', migrations: present.map((name) => ({ namespace: 'default', level: Number(name.split('.')[0]), name })), changeTypes: ['MIGRATIONS'], packageVersion: '1.0.0' } as never);
  const space = { name: 'Parks', source: { driver: DRIVER }, drafts: { migrations: `${FOLDER}/` }, environments: [{ name: 'Staging', filby: { fetchAdmin: (request: Request, options: object) => filby.fetchAdmin(request, options), fetchProjections: (request: Request, options: object) => filby.fetchProjections(request, options) }, branch: 'main' }] };
  ui = createUi({ dist: path.resolve(import.meta.dirname, '..', 'fixtures', 'dist'), spaces: [space], drivers: { [DRIVER]: made.driver }, workbook: { timezone: 'Europe/London' } } as never);
  await ui.ready();
  const signedIn = await ui.fetch(new Request(`${ORIGIN}/drivers/filby-in-memory-driver/sign-in`, { method: 'POST', headers: { 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json' }, body: JSON.stringify({ userName: 'ada', password: 'ada' }) }));
  cookie = (signedIn.headers.get('Set-Cookie') ?? '').split('; ')[0] ?? '';
});

test.afterAll(async () => {
  await ui?.close();
  await filby?.stop();
  if (migrations) await rm(migrations, { recursive: true, force: true });
  if (database) await administer(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
});

test('the rows of a workbook are in force from its date, as the workbook showed them', async () => {
  const level = await nextLevel();
  const properties = { description: 'Summer 2027: parks, beaches & pitches', date: '2027-06-01', time: '00:00', zone: 'Europe/London' };
  const [parks, beaches, models, seasons, pitches] = await opened(properties, ['Park', 'Beach', 'Model', 'Park Season', 'Pitch']);
  const before = await inForce(['Park', 'Beach', 'Model', 'Park Season', 'Pitch'], new Date(effectiveOf(properties).instant.getTime() - 1));

  set(parks, ['DC'], { name: 'Devon Cliffs, the "Sands"\nResort', opened: null });
  set(parks, ['CT'], { opened: '2027-05-31' });
  remove(parks, ['QA']);
  add(parks, { code: 'ZZ', name: '  Saltwick Bay', address: 'Cliff Road', town: 'Whitby', county: 'North Yorkshire', postcode: 'YO22 4JX', region: 'North East', also_known_as: '{}', opened: '2027-06-01' });
  const [beach] = keysOf(beaches);
  set(beaches, beach, { surfaces: '{Shingle,Rocky}' });
  const [model] = keysOf(models);
  set(models, model, { berths: '12', length: '39.5', double_glazed: 'false' });
  const [season, ending] = keysOf(seasons);
  set(seasons, season, { next_season_start: null, next_season_end: null });
  remove(seasons, ending);
  expect(await notesOf('B2', new Date(effectiveOf(properties).instant.getTime() - 1)), 'The notes of the pitch before the workbook, an empty string that the sheet shows as blank').toBe('');
  set(pitches, ['B2'], { name: 'Hillside', opens: '2027-07-01 09:00' });
  remove(pitches, ['A1']);

  const tabs = [parks, beaches, models, seasons, pitches];
  expect(await failing(tabs, properties), 'The failures of each tab when it is checked').toEqual([0, 0, 0, 0, 0]);
  const frames = tabs.map(framed);
  const written = writeChangeSet(properties, frames);
  const draft = await create(written);
  expect(draft, 'What the route that creates a draft answered').toMatchObject({ ok: true, value: { state: 'PROPOSED' } });
  expect(await deploy(properties.description), 'The files the driver committed').toEqual([`${level}.summer-2027-parks-beaches-pitches.beach.csv`, `${level}.summer-2027-parks-beaches-pitches.model.csv`, `${level}.summer-2027-parks-beaches-pitches.park-season.csv`, `${level}.summer-2027-parks-beaches-pitches.park.csv`, `${level}.summer-2027-parks-beaches-pitches.pitch.csv`, `${level}.summer-2027-parks-beaches-pitches.yaml`]);

  const changeSets = await read<EntityChangeSet[]>('/entities/Park/v1/change-sets');
  expect(changeSets.filter(({ description }) => description === properties.description).map(({ effective }) => effective), 'When the change set takes effect').toEqual(['2027-05-31T23:00:00.000Z']);
  expect(await inForce(['Park', 'Beach', 'Model', 'Park Season', 'Pitch'], new Date('2027-05-31T22:59:59.999Z')), 'The rows in force just before the workbook takes effect').toEqual(before);

  const after = await inForce(['Park', 'Beach', 'Model', 'Park Season', 'Pitch'], new Date('2027-05-31T23:00:00.000Z'));
  const [parksBefore, beachesBefore, modelsBefore, seasonsBefore] = before as [Cell[][], Cell[][], Cell[][], Cell[][]];
  expect(after[0], 'The parks in force').toEqual(
    sorted([
      ...parksBefore.filter(([code]) => !['DC', 'CT', 'QA'].includes(code as string)),
      [...(rowOf(parksBefore, ['DC']).slice(0, 1) as Cell[]), 'Devon Cliffs, the "Sands"\nResort', ...rowOf(parksBefore, ['DC']).slice(2, 8), null],
      [...rowOf(parksBefore, ['CT']).slice(0, 8), '2027-05-31'],
      ['ZZ', '  Saltwick Bay', 'Cliff Road', 'Whitby', 'North Yorkshire', 'YO22 4JX', 'North East', '{}', '2027-06-01'],
    ]),
  );
  expect(after[1], 'The beaches in force').toEqual(beachesBefore.map((row) => (row[0] === beach[0] ? [row[0], row[1], '{Shingle,Rocky}'] : row)));
  expect(after[2], 'The models in force').toEqual(modelsBefore.map((row) => (row[0] === model[0] ? [...row.slice(0, 3), '12', row[4], '39.5', row[6], row[7], 'false', row[9], row[10]] : row)));
  expect(after[3], 'The park seasons in force').toEqual(seasonsBefore.filter((row) => !matches(row, ending)).map((row) => (matches(row, season) ? [...row.slice(0, 4), null, null] : row)));
  expect(after[4], 'The pitches in force').toEqual([
    ['B2', 'Hillside', '2027-07-01 09:00:00+01:00', null, null],
    ['C3', 'Orchard', null, null, '{"hookup":false}'],
  ]);
  expect(await notesOf('B2', new Date('2027-05-31T23:00:00.000Z')), 'The notes of the changed pitch, which were an empty string and which she did not touch').toBeNull();
});

test('a time of day in the workbook is the moment the change set takes effect, even in the hour the clocks repeat', async () => {
  const level = await nextLevel();
  const properties = { description: 'Autumn', date: '2027-10-31', time: '01:30', zone: 'Europe/London' };
  const { instant } = effectiveOf(properties);
  const [pitches] = await opened(properties, ['Pitch']);
  const [before] = (await inForce(['Pitch'], new Date(instant.getTime() - 1))) as [Cell[][]];
  set(pitches, ['B2'], { notes: 'Line one\nLine two, with a comma' });
  expect(await failing([pitches], properties)).toEqual([0]);
  expect(await create(writeChangeSet(properties, [framed(pitches)])), 'What the route that creates a draft answered').toMatchObject({ ok: true });
  expect(await deploy(properties.description), 'The files the driver committed').toEqual([`${level}.autumn.pitch.csv`, `${level}.autumn.yaml`]);
  const changeSets = await read<EntityChangeSet[]>('/entities/Pitch/v1/change-sets');
  expect(changeSets.filter(({ description }) => description === 'Autumn').map(({ effective }) => effective), 'When the change set takes effect, which is the moment the workbook loaded its rows for').toEqual([instant.toISOString()]);
  expect(instant.toISOString(), 'The earlier of the two moments at which a clock in London reads 01:30 that day').toBe('2027-10-31T00:30:00.000Z');
  const [after] = (await inForce(['Pitch'], instant)) as [Cell[][]];
  expect(rowOf(after, ['B2']), 'The pitch in force, with its new notes and its other values as they were').toEqual([...rowOf(before, ['B2']).slice(0, 3), 'Line one\nLine two, with a comma', ...rowOf(before, ['B2']).slice(4)]);
});

test('a list in a workbook is in force as the same values in the same order, and an empty list apart from NULL', async () => {
  const level = await nextLevel();
  const properties = { description: 'Plots 2027', date: '2027-11-15', time: '09:30', zone: 'Europe/London' };
  const { instant } = effectiveOf(properties);
  const [plots] = await opened(properties, ['Plot']);
  expect(await plotsAt(instant), 'The lists in force before the workbook, as Filby serves them').toMatchObject({
    P4: { tags: ['a,b', 'say "hi"', ' padded ', '', null, 'NULL', '{curly}'], features: ['Sea view, west', 'Says "quiet"', null, ' padded '], sizes: [10, null, 2.5] },
    P5: { tags: [], features: [], sizes: [] },
  });

  set(plots, ['P1'], { tags: formatList(TAGS), features: formatList(FEATURES), sizes: '{1.50, NULL ,"-0.25"}', opens: '{"2027-07-01 09:00",2027-07-01T09:00:00Z,NULL}' });
  set(plots, ['P2'], { tags: '{}', features: '{}', sizes: '{}', opens: '{}' });
  set(plots, ['P3'], { tags: null, features: null });
  set(plots, ['P4'], { name: 'Fourth' });
  set(plots, ['P5'], { name: 'Fifth' });
  add(plots, { code: 'P6', name: 'Six', tags: '{"one, two",three}', features: '{"Sea view, west"}' });
  expect(plots.sheet.counts, 'The rows the workbook changes').toEqual({ added: 1, changed: 5, deleted: 0 });

  expect(await failing([plots], properties), 'The failures of the tab when it is checked').toEqual([0]);
  const frame = framed(plots);
  expect(await create(writeChangeSet(properties, [frame])), 'What the route that creates a draft answered').toMatchObject({ ok: true });
  expect(await deploy(properties.description), 'The files the driver committed').toEqual([`${level}.plots-2027.plot.csv`, `${level}.plots-2027.yaml`]);

  expect(await plotsAt(instant), 'The plots in force, as Filby serves them').toEqual({
    P1: { name: 'One', tags: TAGS, features: FEATURES, sizes: [1.5, null, -0.25], opens: ['2027-07-01T08:00:00.000Z', '2027-07-01T09:00:00.000Z', null] },
    P2: { name: 'Two', tags: [], features: [], sizes: [], opens: [] },
    P3: { name: 'Three', tags: null, features: null, sizes: null, opens: null },
    P4: { name: 'Fourth', tags: ['a,b', 'say "hi"', ' padded ', '', null, 'NULL', '{curly}'], features: ['Sea view, west', 'Says "quiet"', null, ' padded '], sizes: [10, null, 2.5], opens: null },
    P5: { name: 'Fifth', tags: [], features: [], sizes: [], opens: null },
    P6: { name: 'Six', tags: ['one, two', 'three'], features: ['Sea view, west'], sizes: null, opens: null },
  });

  const [again] = await opened({ ...properties, date: '2027-11-16' }, ['Plot']);
  set(again, ['P1'], { tags: formatList(TAGS.toReversed()) });
  expect(again.sheet.counts.changed, 'A list in another order is a changed row').toBe(1);
  set(again, ['P1'], { tags: `{ ${TAGS.map((tag) => (tag === null ? 'null' : `"${tag.replace(/(["\\])/g, '\\$1')}"`)).join(' , ')} }` });
  set(again, ['P2'], { tags: '{ }' });
  expect(again.sheet.counts.changed, 'The same values in the same order, however they are written, are no change').toBe(0);
});

test('a JSON value in a changed row of a workbook is in force as the same value', async () => {
  const level = await nextLevel();
  const properties = { description: 'Orchard', date: '2027-12-01', time: '00:00', zone: 'Europe/London' };
  const [pitches] = await opened(properties, ['Pitch']);
  set(pitches, ['C3'], { name: 'Old orchard' });
  expect(await failing([pitches], properties), 'The failures of the tab when it is checked').toEqual([0]);
  expect(await create(writeChangeSet(properties, [framed(pitches)])), 'What the route that creates a draft answered').toMatchObject({ ok: true });
  expect(await deploy(properties.description), 'The files the driver committed').toEqual([`${level}.orchard.pitch.csv`, `${level}.orchard.yaml`]);
  const [{ records }] = await pages('Pitch', new Date('2027-12-01T00:00:00.000Z'));
  expect(records.find(({ code }) => code === 'C3'), 'The pitch in force, whose details were { hookup: false }').toMatchObject({ name: 'Old orchard', details: { hookup: false } });
});

test('a blank in a field that must hold a value fails the check, so it is never written', async () => {
  const properties = { description: 'Blanks', date: '2028-01-01', time: '00:00', zone: 'Europe/London' };
  const [parks] = await opened(properties, ['Park']);
  set(parks, ['DC'], { town: null });
  expect(await failing([parks], properties), 'The failures of the tab when it is checked').toEqual([1]);
});

test('a workbook that ends puts back the rows that were in force before it, from the moment it ends', async () => {
  const level = await nextLevel();
  const expiry = following(level);
  const properties = { description: 'Spring offer', date: '2028-03-01', time: '00:00', zone: 'Europe/London', endDate: '2028-04-01', endTime: '09:30' };
  const names = ['Park', 'Beach', 'Park Season', 'Pitch'];
  const starts = effectiveOf(properties).instant;
  const end = endOf(properties);
  if (!end) throw new Error('The workbook has no end');
  const ends = effectiveOf(end).instant;
  expect([starts.toISOString(), ends.toISOString()], 'The moments at which the workbook takes effect and ends').toEqual(['2028-03-01T00:00:00.000Z', '2028-04-01T08:30:00.000Z']);
  const [parks, beaches, seasons, pitches] = (await opened(properties, names)) as unknown as [Tab, Tab, Tab, Tab];
  const before = await inForce(names, new Date(starts.getTime() - 1));

  const [renamed] = keysOf(parks);
  const closed = ['QB'];
  set(parks, renamed, { name: 'Spring, the "offer"\nPark', opened: null });
  remove(parks, closed);
  add(parks, { code: 'YY', name: 'Filey Brigg', address: 'Brigg Road', town: 'Filey', county: 'North Yorkshire', postcode: 'YO14 9ET', region: 'North East', also_known_as: '{}', opened: '2028-03-01' });
  const [beach] = keysOf(beaches);
  const lost = ['QUAY_SANDS'];
  set(beaches, beach, { surfaces: '{Sandy}' });
  remove(beaches, lost);
  const [season, ending] = keysOf(seasons);
  set(seasons, season, { next_season_start: null, next_season_end: null });
  remove(seasons, ending);
  set(pitches, ['B2'], { name: 'Spring hill', opens: null, notes: null });
  add(pitches, { code: 'D4', name: 'Meadow', opens: '2028-03-05 09:00', notes: 'New for spring' });

  const tabs = [parks, beaches, seasons, pitches];
  expect(await failing(tabs, properties), 'The failures of each tab when it is checked').toEqual([0, 0, 0, 0]);
  const frames = tabs.map(framed);
  const written = writeChangeSet(properties, frames);
  expect(await create(written), 'What the route that creates a draft answered').toMatchObject({ ok: true, value: { state: 'PROPOSED' } });
  const committed = await deploy(properties.description);
  expect(committed, 'The files the driver committed').toEqual([
    `${level}.spring-offer.beach.csv`,
    `${level}.spring-offer.park-season.csv`,
    `${level}.spring-offer.park.csv`,
    `${level}.spring-offer.pitch.csv`,
    `${level}.spring-offer.yaml`,
    `${expiry}.spring-offer-expiry.beach.csv`,
    `${expiry}.spring-offer-expiry.park-season.csv`,
    `${expiry}.spring-offer-expiry.park.csv`,
    `${expiry}.spring-offer-expiry.pitch.csv`,
    `${expiry}.spring-offer-expiry.yaml`,
  ]);
  for (const [number, name] of [[level, 'spring-offer'], [expiry, 'spring-offer-expiry']]) {
    const migration = await readFile(path.join(migrations, `${number}.${name}.yaml`), 'utf8');
    expect(migration.match(/operation: ADD_CHANGE_SET/g), `The change sets of ${name}.yaml`).toHaveLength(1);
    expect([...migration.matchAll(/source: "\.\/(.+)"/g)].map(([, source]) => source).sort(), `The files that ${name}.yaml reads, which are the files the driver committed with its number`).toEqual(committed.filter((file) => file.startsWith(`${number}.`) && file.endsWith('.csv')));
  }

  const changeSets = await read<EntityChangeSet[]>('/entities/Park/v1/change-sets');
  expect(changeSets.filter(({ description }) => description.startsWith(properties.description)).map(({ description, effective }) => [description, effective]), 'The two change sets and when each takes effect').toEqual([
    ['Spring offer', '2028-03-01T00:00:00.000Z'],
    ['Spring offer expiry', '2028-04-01T08:30:00.000Z'],
  ]);

  expect(await inForce(names, new Date(starts.getTime() - 1)), 'The rows in force just before the workbook takes effect').toEqual(before);

  const [parksBefore, beachesBefore, seasonsBefore, pitchesBefore] = before as [Cell[][], Cell[][], Cell[][], Cell[][]];
  const between = [
    sorted([...parksBefore.filter((row) => !matches(row, renamed) && !matches(row, closed)), [...(rowOf(parksBefore, renamed).slice(0, 1) as Cell[]), 'Spring, the "offer"\nPark', ...rowOf(parksBefore, renamed).slice(2, 8), null], ['YY', 'Filey Brigg', 'Brigg Road', 'Filey', 'North Yorkshire', 'YO14 9ET', 'North East', '{}', '2028-03-01']]),
    beachesBefore.filter((row) => !matches(row, lost)).map((row) => (matches(row, beach) ? [row[0], row[1], '{Sandy}'] : row)),
    seasonsBefore.filter((row) => !matches(row, ending)).map((row) => (matches(row, season) ? [...row.slice(0, 4), null, null] : row)),
    sorted([...pitchesBefore.filter((row) => !matches(row, ['B2'])), ['B2', 'Spring hill', null, null, null], ['D4', 'Meadow', '2028-03-05 09:00:00+00:00', 'New for spring', null]]),
  ];
  expect(rowOf(pitchesBefore, ['B2']), 'The pitch before the workbook, which holds a moment and notes that run over two lines').toEqual(['B2', 'Hillside', '2027-07-01 09:00:00+01:00', 'Line one\nLine two, with a comma', null]);
  expect(await inForce(names, starts), 'The rows in force from the moment the workbook takes effect').toEqual(between);
  expect(await inForce(names, new Date(ends.getTime() - 1)), 'The rows in force just before the workbook ends').toEqual(between);
  expect(between, 'The rows in force between the two moments, which differ from those before').not.toEqual(before);

  expect(await inForce(names, ends), 'The rows in force from the moment the workbook ends').toEqual(before);
  expect(await inForce(names, new Date('2030-01-01T00:00:00.000Z')), 'The rows in force long after the workbook ends').toEqual(before);
});

test('a workbook that starts and ends before later change sets leaves the rows they put in force as they were', async () => {
  const level = await nextLevel();
  const properties = { description: 'Winter pop-up', date: '2026-01-10', time: '00:00', zone: 'Europe/London', endDate: '2026-02-01', endTime: '00:00' };
  const later = ['2026-03-01T00:00:00.000Z', '2026-07-01T00:00:00.000Z', '2027-02-01T00:00:00.000Z', '2027-06-01T00:00:00.000Z', '2028-03-01T00:00:00.000Z', '2030-01-01T00:00:00.000Z'].map((moment) => new Date(moment));
  const starts = effectiveOf(properties).instant;
  const [parks] = (await opened(properties, ['Park'])) as unknown as [Tab];
  const before = await Promise.all([new Date(starts.getTime() - 1), ...later].map((moment) => inForce(['Park'], moment)));
  const reissued = (await read<EntityChangeSet[]>('/entities/Park/v1/change-sets')).filter(({ effective }) => Date.parse(effective) > starts.getTime());
  expect(reissued.length, 'The change sets for parks that take effect after the workbook, which Filby re-issues').toBeGreaterThan(2);

  const [renamed] = keysOf(parks);
  const closed = ['QB'];
  set(parks, renamed, { town: 'Pop-up town' });
  remove(parks, closed);
  add(parks, { code: 'XX', name: 'Winter pop-up', address: 'Ice Road', town: 'Whitby', county: 'North Yorkshire', postcode: 'YO21 1AA', region: 'North East', also_known_as: '{}', opened: '2026-01-10' });
  expect(await failing([parks], properties), 'The failures of the tab when it is checked').toEqual([0]);
  expect(await create(writeChangeSet(properties, [framed(parks)])), 'What the route that creates a draft answered').toMatchObject({ ok: true });
  expect(await deploy(properties.description), 'The files the driver committed').toEqual([`${level}.winter-pop-up.park.csv`, `${level}.winter-pop-up.yaml`, `${following(level)}.winter-pop-up-expiry.park.csv`, `${following(level)}.winter-pop-up-expiry.yaml`]);

  const between = (await inForce(['Park'], starts))[0] as Cell[][];
  expect([between.some((row) => matches(row, ['XX'])), between.some((row) => matches(row, closed)), rowOf(between, renamed)[3]], 'Whether the added park and the deleted park are in force between the two moments, and the town of the changed park').toEqual([true, false, 'Pop-up town']);
  const after = await Promise.all([new Date(starts.getTime() - 1), ...later].map((moment) => inForce(['Park'], moment)));
  expect(after, 'The parks in force just before the workbook, and at each later moment once it has ended').toEqual(before);
  const still = (await read<EntityChangeSet[]>('/entities/Park/v1/change-sets')).filter(({ effective, description }) => Date.parse(effective) > starts.getTime() && !description.startsWith(properties.description));
  expect(still.map(({ description, effective }) => [description, effective]), 'The later change sets, which still take effect when they did').toEqual(reissued.map(({ description, effective }) => [description, effective]));
});

test('a workbook that ends puts back every list as it was, with an empty list apart from NULL', async () => {
  const level = await nextLevel();
  const properties = { description: 'Plot trial', date: '2028-06-01', time: '00:00', zone: 'Europe/London', endDate: '2028-07-01', endTime: '00:00' };
  const starts = effectiveOf(properties).instant;
  const end = endOf(properties);
  if (!end) throw new Error('The workbook has no end');
  const ends = effectiveOf(end).instant;
  const [plots] = await opened(properties, ['Plot']);
  const [before] = await inForce(['Plot'], new Date(starts.getTime() - 1));
  const served = await plotsAt(new Date(starts.getTime() - 1));
  expect(served, 'The lists in force before the workbook, as Filby serves them').toMatchObject({
    P1: { tags: TAGS, features: FEATURES, sizes: [1.5, null, -0.25], opens: ['2027-07-01T08:00:00.000Z', '2027-07-01T09:00:00.000Z', null] },
    P2: { tags: [], features: [], sizes: [], opens: [] },
    P3: { tags: null, features: null, sizes: null, opens: null },
    P4: { tags: ['a,b', 'say "hi"', ' padded ', '', null, 'NULL', '{curly}'], features: ['Sea view, west', 'Says "quiet"', null, ' padded '] },
    P5: { tags: [], features: [], sizes: [] },
  });

  set(plots, ['P1'], { tags: '{plain}', features: '{Hook-up}', sizes: '{}', opens: null });
  set(plots, ['P2'], { tags: '{"now, with values"}', features: null, sizes: '{3}', opens: '{"2028-06-02 10:00"}' });
  set(plots, ['P3'], { tags: '{}', features: '{"Sea view, west"}', sizes: '{}', opens: '{}' });
  remove(plots, ['P4']);
  remove(plots, ['P5']);
  expect(plots.sheet.counts, 'The rows the workbook changes').toEqual({ added: 0, changed: 3, deleted: 2 });

  expect(await failing([plots], properties), 'The failures of the tab when it is checked').toEqual([0]);
  const frame = framed(plots);
  expect(await create(writeChangeSet(properties, [frame])), 'What the route that creates a draft answered').toMatchObject({ ok: true });
  expect(await deploy(properties.description), 'The files the driver committed').toEqual([`${level}.plot-trial.plot.csv`, `${level}.plot-trial.yaml`, `${following(level)}.plot-trial-expiry.plot.csv`, `${following(level)}.plot-trial-expiry.yaml`]);

  expect(await plotsAt(starts), 'The plots in force between the two moments, as Filby serves them').toMatchObject({
    P1: { tags: ['plain'], features: ['Hook-up'], sizes: [], opens: null },
    P2: { tags: ['now, with values'], features: null, sizes: [3], opens: ['2028-06-02T09:00:00.000Z'] },
    P3: { tags: [], features: ['Sea view, west'], sizes: [], opens: [] },
  });
  expect(Object.keys(await plotsAt(starts)).sort(), 'The plots in force between the two moments').toEqual(['P1', 'P2', 'P3', 'P6']);

  expect(await inForce(['Plot'], ends), 'The plots in force from the moment the workbook ends, as a workbook shows them').toEqual([before]);
  expect(await plotsAt(ends), 'The plots in force from the moment the workbook ends, as Filby serves them').toEqual(served);
});

test('a tide is changed and deleted by the moment its key shows, and a time typed with no offset is in force as that moment in the time zone of the workbook', async () => {
  const level = await nextLevel();
  const properties = { description: 'Tides 2027', date: '2027-12-01', time: '00:00', zone: 'Europe/London' };
  const { instant } = effectiveOf(properties);
  const before = await tidesAt(instant);
  expect(['SANDY_BAY 2027-03-28T05:38:00.000Z', 'SANDY_BAY 2027-10-31T01:52:00.000Z', 'HEADS_OF_AYR 2027-10-31T00:52:00.000Z'].map((tide) => before[tide]), 'The heights of three tides before the workbook, as Filby serves them').toEqual([0.9, 1.5, 1.1]);

  const [tides] = (await opened(properties, ['Beach Tide'])) as unknown as [Tab];
  set(tides, ['SANDY_BAY', '2027-03-28 06:38:00+01:00'], { height: '1.2' });
  set(tides, ['SANDY_BAY', '2027-10-31 01:52:00+00:00'], { height: '1.7' });
  remove(tides, ['HEADS_OF_AYR', '2027-10-31 01:52:00+01:00']);
  add(tides, { beach_code: 'SANDY_BAY', at: '2027-06-01 09:00', tide: 'High', height: '4.1' });
  add(tides, { beach_code: 'SANDY_BAY', at: '2027-01-15 09:00', tide: 'High', height: '4.2' });
  add(tides, { beach_code: 'SANDY_BAY', at: '2027-10-31 01:30', tide: 'Low', height: '1.3' });
  add(tides, { beach_code: 'SANDY_BAY', at: '2027-10-31 01:30+00', tide: 'Low', height: '1.4' });
  const [skipped] = tides.sheet.addRows(null).added as [number];
  expect(tides.sheet.edit([{ row: skipped, column: columnOf(tides, 'at'), value: '2027-03-28 01:30' }]).refused.map(({ message }) => message), 'Why a time the clocks skip in London is refused').toEqual(['2027-03-28 01:30 is not a time in Europe/London']);
  tides.sheet.undo();
  expect(tides.sheet.counts, 'The rows the workbook changes').toEqual({ added: 4, changed: 2, deleted: 1 });

  const [inNewYork] = (await opened({ ...properties, zone: 'America/New_York' }, ['Beach Tide'])) as unknown as [Tab];
  expect(find(inNewYork, ['SANDY_BAY', '2027-03-28 01:38:00-04:00']), 'The row of the same tide in a workbook in New York').toBe(find(tides, ['SANDY_BAY', '2027-03-28 06:38:00+01:00']));

  expect(await failing([tides], properties), 'The failures of the tab when it is checked').toEqual([0]);
  expect(await create(writeChangeSet(properties, [framed(tides)])), 'What the route that creates a draft answered').toMatchObject({ ok: true });
  expect(await deploy(properties.description), 'The files the driver committed').toEqual([`${level}.tides-2027.beach-tide.csv`, `${level}.tides-2027.yaml`]);

  const after = await tidesAt(instant);
  const { 'HEADS_OF_AYR 2027-10-31T00:52:00.000Z': deleted, ...kept } = before;
  expect(deleted, 'The height of the tide the workbook deleted').toBe(1.1);
  expect(after, 'The tides in force, by beach and moment as Filby serves them, with the height of each').toEqual({
    ...kept,
    'SANDY_BAY 2027-03-28T05:38:00.000Z': 1.2,
    'SANDY_BAY 2027-10-31T01:52:00.000Z': 1.7,
    'SANDY_BAY 2027-06-01T08:00:00.000Z': 4.1,
    'SANDY_BAY 2027-01-15T09:00:00.000Z': 4.2,
    'SANDY_BAY 2027-10-31T00:30:00.000Z': 1.3,
    'SANDY_BAY 2027-10-31T01:30:00.000Z': 1.4,
  });
  expect(await tidesAt(new Date(instant.getTime() - 1)), 'The tides in force just before the workbook takes effect').toEqual(before);
});

test('a workbook row that holds JSON is in force as the same values, and a workbook that ends puts them back', async () => {
  const level = await nextLevel();
  const properties = { description: 'Signs 2028', date: '2028-09-01', time: '00:00', zone: 'Europe/London', endDate: '2028-10-01', endTime: '00:00' };
  const starts = effectiveOf(properties).instant;
  const end = endOf(properties);
  if (!end) throw new Error('The workbook has no end');
  const ends = effectiveOf(end).instant;
  const [signs] = await opened(properties, ['Sign']);
  const served = await signsAt(new Date(starts.getTime() - 1));
  expect(served, 'The signs in force before the workbook, as Filby serves them').toEqual({
    S1: { wording: 'Welcome', details: { text: 'say "hi", twice', sizes: [1, 2.5, null], nested: { lit: true, note: '' } }, marker: [1, 'two', null], extras: [{ fixing: 'post, "steel"' }, 2, 'three', null] },
    S2: { wording: 'Exit', details: 'a string', marker: 12, extras: null },
    S3: { wording: 'North gate', details: null, marker: false, extras: null },
    S4: { wording: 'Way in', details: null, marker: null, extras: null },
  });

  set(signs, ['S1'], { wording: 'Welcome back' });
  set(signs, ['S2'], { wording: 'Way out', details: '{"lit": true, "text": "a \\"lit\\" sign, north"}', marker: '"a string"' });
  set(signs, ['S3'], { marker: '[false, {"deep": [1, "two"]}]', extras: '{"{\\"post\\": true}","\\"\\""}' });
  remove(signs, ['S4']);
  add(signs, { code: 'S5', details: '12.5' });
  expect(signs.sheet.counts, 'The rows the workbook changes').toEqual({ added: 1, changed: 3, deleted: 1 });

  expect(await failing([signs], properties), 'The failures of the tab when it is checked').toEqual([0]);
  expect(await create(writeChangeSet(properties, [framed(signs)])), 'What the route that creates a draft answered').toMatchObject({ ok: true });
  expect(await deploy(properties.description), 'The files the driver committed').toEqual([`${level}.signs-2028.sign.csv`, `${level}.signs-2028.yaml`, `${following(level)}.signs-2028-expiry.sign.csv`, `${following(level)}.signs-2028-expiry.yaml`]);

  const between = {
    S1: { wording: 'Welcome back', details: { text: 'say "hi", twice', sizes: [1, 2.5, null], nested: { lit: true, note: '' } }, marker: [1, 'two', null], extras: [{ fixing: 'post, "steel"' }, 2, 'three', null] },
    S2: { wording: 'Way out', details: { lit: true, text: 'a "lit" sign, north' }, marker: 'a string', extras: null },
    S3: { wording: 'North gate', details: null, marker: [false, { deep: [1, 'two'] }], extras: [{ post: true }, ''] },
    S5: { wording: null, details: 12.5, marker: null, extras: null },
  };
  expect(await signsAt(starts), 'The signs in force from the moment the workbook takes effect, as Filby serves them').toEqual(between);
  expect(await signsAt(new Date(ends.getTime() - 1)), 'The signs in force just before the workbook ends, as Filby serves them').toEqual(between);
  expect(await signsAt(ends), 'The signs in force from the moment the workbook ends, as Filby serves them').toEqual(served);
});

async function nextLevel() {
  const levels = (await readdir(migrations)).map((name) => Number.parseInt(name, 10)).filter(Number.isInteger);
  return String(Math.max(...levels) + 1).padStart(4, '0');
}

function following(level: string) {
  return String(Number(level) + 1).padStart(4, '0');
}

async function applied() {
  await filby?.stop();
  const instance = new Filby({ database: { ...DATABASE_SERVER, database }, migrations: [migrations], notifications: { listen: false } } as never);
  await instance.init();
  filby = instance;
  return instance;
}

async function administer(...statements: string[]) {
  const client = new Client({ ...DATABASE_SERVER, database: DATABASE_SERVER.user });
  await client.connect();
  try {
    for (const statement of statements) await client.query(statement);
  } finally {
    await client.end();
  }
}

function quietly<T>(fn: () => T) {
  const warn = console.warn;
  console.warn = () => {};
  try {
    return fn();
  } finally {
    console.warn = warn;
  }
}

async function ask(route: string, init: RequestInit = {}) {
  return ui.fetch(new Request(`${ORIGIN}/servers/${SERVER}${route}`, { ...init, headers: { Cookie: cookie, 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json' } }));
}

async function read<T>(route: string): Promise<T> {
  const response = await ask(`/admin${route}`);
  if (!response.ok) throw new Error(`${route} answered ${response.status}: ${await response.text()}`);
  return response.json() as Promise<T>;
}

test('a height that was stored as NaN is left alone by a workbook that does not touch its row, and is replaced by one that types over it', async () => {
  const level = await nextLevel();
  const [lost, other] = [['SANDY_BAY', '2027-03-28 06:38:00+01:00'], ['SANDY_BAY', '2027-10-31 01:52:00+00:00']];
  const served = 'SANDY_BAY 2027-03-28T05:38:00.000Z';
  await stored("UPDATE beach_tide_v1 SET height = 'NaN' WHERE beach_code = 'SANDY_BAY' AND at = '2027-03-28T05:38:00Z'");

  const around = { description: 'Autumn tide', date: '2029-01-01', time: '00:00', zone: 'Europe/London' };
  const [untouched] = (await opened(around, ['Beach Tide'])) as unknown as [Tab];
  const height = columnOf(untouched, 'height');
  expect(untouched.sheet.failures(), 'The failures of the sheet before anything is typed').toEqual([{ row: find(untouched, lost), column: height, failure: { kind: 'stored', message: "Value 'NaN' is not a finite value, which a NUMERIC(3,1) field needs" } }]);
  set(untouched, other, { height: '1.8' });
  expect(await failing([untouched], around), 'The failures that stop a change set of another row').toEqual([0]);
  expect(await create(writeChangeSet(around, [framed(untouched)])), 'What the route that creates a draft answered').toMatchObject({ ok: true });
  expect(await deploy(around.description), 'The files the driver committed').toEqual([`${level}.autumn-tide.beach-tide.csv`, `${level}.autumn-tide.yaml`]);
  expect(await readFile(path.join(migrations, `${level}.autumn-tide.beach-tide.csv`), 'utf8'), 'The rows the change set wrote').not.toContain('NaN');
  expect((await tidesAt(effectiveOf(around).instant))[served], 'The height of the tide the workbook did not touch, as Filby serves it').toBe('NaN');

  const beside = { description: 'Spring tide', date: '2029-02-01', time: '00:00', zone: 'Europe/London' };
  const [touched] = (await opened(beside, ['Beach Tide'])) as unknown as [Tab];
  set(touched, lost, { tide: 'High' });
  expect(await failing([touched], beside), 'The failures that stop a change set of another field of the row').toEqual([1]);
  set(touched, lost, { height: '1.1' });
  expect(await failing([touched], beside), 'The failures once a height is typed over NaN').toEqual([0]);
  const ending = { ...beside, endDate: '2029-03-01', endTime: '00:00' };
  expect(await failing([touched], ending), 'The failures when the change ends, and its end would put NaN back').toEqual([1]);
  expect(touched.sheet.rowFailure(find(touched, lost))?.message, 'Why the row fails').toBe("Value 'NaN' is not a finite value, which a NUMERIC(3,1) field needs");
  expect(await failing([touched], beside), 'The failures once the change no longer ends').toEqual([0]);
  expect(await create(writeChangeSet(beside, [framed(touched)])), 'What the route that creates a draft answered').toMatchObject({ ok: true });
  await deploy(beside.description);
  const { instant } = effectiveOf(beside);
  expect((await tidesAt(instant))[served], 'The height of the tide from the moment the workbook takes effect').toBe(1.1);
  expect((await tidesAt(new Date(instant.getTime() - 1)))[served], 'The height of the tide just before the workbook takes effect').toBe('NaN');
});

function entityRoute(name: string) {
  return `/entities/${encodeURIComponent(name)}/v1`;
}

async function pages(name: string, effective: Date) {
  const changeSets = await read<EntityChangeSet[]>(`${entityRoute(name)}/change-sets`);
  const base = changeSets.filter((changeSet) => Date.parse(changeSet.effective) <= effective.getTime()).sort((a, b) => Date.parse(b.effective) - Date.parse(a.effective) || b.id - a.id)[0]?.id ?? null;
  const page = async (changeSetId: number, after: string | undefined, size: number) => {
    const query = new URLSearchParams({ fby_change_set_id: String(changeSetId), ...(after !== undefined && { fby_after: after }), fby_page_size: String(size) });
    const response = await ask(`/admin${entityRoute(name)}/aggregate?${query}`);
    const count = response.headers.get('X-Total-Count');
    const next = response.headers.get('Link')?.match(/<([^>]*)>; rel="next"/)?.[1];
    return { records: (await response.json()) as Document[], total: count === null ? undefined : Number(count), next: next === undefined ? undefined : (new URL(next, 'http://localhost').searchParams.get('fby_after') ?? undefined) };
  };
  return [{ base, page, records: base === null ? [] : (await page(base, undefined, 1000)).records }] as const;
}

async function plotsAt(effective: Date) {
  const [{ records }] = await pages('Plot', effective);
  return Object.fromEntries(records.map(({ code, ...rest }) => [code, rest]));
}

async function tidesAt(effective: Date) {
  const [{ base, page, records }] = await pages('Beach Tide', effective);
  if (base === null) return {};
  const first = await page(base, undefined, 1000);
  const { total } = first;
  const tides = [...records];
  for (let { next } = first; next !== undefined; ) {
    const later = await page(base, next, 1000);
    tides.push(...later.records);
    next = later.next;
  }
  expect(tides.length, 'The number of tides Filby served').toBe(total);
  return Object.fromEntries(tides.map(({ beach_code, at, height }) => [`${beach_code} ${at}`, height]));
}

async function signsAt(effective: Date) {
  const [{ records }] = await pages('Sign', effective);
  return Object.fromEntries(records.map(({ code, ...rest }) => [code, rest]));
}

async function stored(statement: string) {
  const client = new Client({ ...DATABASE_SERVER, database });
  await client.connect();
  try {
    await client.query(statement);
  } finally {
    await client.end();
  }
}

async function notesOf(code: string, effective: Date) {
  const [{ records }] = await pages('Pitch', effective);
  return records.find((record) => record.code === code)?.notes;
}

async function load(name: string, effective: Date, zone = ZONE): Promise<Tab> {
  const [entity, enums, [{ base, page }]] = await Promise.all([read<EntityDeclaration>(entityRoute(name)), read<EnumDeclaration[]>('/enums'), pages(name, effective)]);
  const loaded = await loadSheet({ source: { base: async () => base, page }, limit: 100000, pageSize: 1000, open: () => new Sheet({ entity, enums, zone }), run: createQueue(), onProgress: () => {}, signal: new AbortController().signal });
  if (loaded.status !== 'loaded') throw new Error(`${name} has too many rows`);
  return { name, sheet: loaded.sheet };
}

function opened(properties: Properties, names: string[]) {
  return Promise.all(names.map((name) => load(name, effectiveOf(properties).instant, properties.zone))) as Promise<[Tab, Tab, Tab, Tab, Tab]>;
}

async function inForce(names: string[], effective: Date) {
  const tabs = await Promise.all(names.map((name) => load(name, effective)));
  return tabs.map(({ sheet }) => sorted(sheet.rows.map((row) => [...sheet.cells(row)])));
}

function sorted(rows: Cell[][]) {
  return [...rows].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
}

function keysOf({ sheet }: Tab) {
  return sheet.rows.map((row) => sheet.cells(row).slice(0, sheet.keyCount)) as [Cell[], Cell[]];
}

function matches(row: readonly Cell[], key: readonly Cell[]) {
  return key.every((cell, index) => row[index] === cell);
}

function rowOf(rows: Cell[][], key: Cell[]) {
  const found = rows.find((row) => matches(row, key));
  if (!found) throw new Error(`No row has the key ${key.join(', ')}`);
  return found;
}

function find({ name, sheet }: Tab, key: readonly Cell[]) {
  const found = sheet.rows.find((row) => matches(sheet.cells(row), key));
  if (found === undefined) throw new Error(`${name} has no row with the key ${key.join(', ')}`);
  return found;
}

function columnOf({ name, sheet }: Tab, field: string) {
  const column = sheet.columns.findIndex((each) => each.name === field);
  if (column === -1) throw new Error(`${name} has no field ${field}`);
  return column;
}

function write(tab: Tab, row: number, values: Record<string, Cell>) {
  const { refused } = tab.sheet.edit(Object.entries(values).map(([field, value]) => ({ row, column: columnOf(tab, field), value })));
  if (refused.length > 0) throw new Error(`${tab.name} refused ${JSON.stringify(refused)}`);
}

function set(tab: Tab, key: readonly Cell[], values: Record<string, Cell>) {
  write(tab, find(tab, key), values);
}

function add(tab: Tab, values: Record<string, Cell>) {
  const [row] = tab.sheet.addRows(null).added;
  write(tab, row as number, values);
}

function remove(tab: Tab, key: readonly Cell[]) {
  tab.sheet.deleteRows([find(tab, key)]);
}

function framed({ name, sheet }: Tab): Frame {
  const frame = frameOf(sheet);
  if (!frame) throw new Error(`${name} has no changes`);
  return frame;
}

function failing(tabs: Tab[], properties: Properties) {
  const { instant } = effectiveOf(properties);
  const end = endOf(properties);
  return Promise.all(
    tabs.map(({ name, sheet }) =>
      checkSheet(sheet, {
        effective: instant,
        ...(end && { until: { effective: effectiveOf(end).instant, description: `${properties.description} expiry` } }),
        send: async (rows) => {
          const response = await ask(`/admin${entityRoute(name)}/preprocess`, { method: 'POST', body: JSON.stringify(rows) });
          const answer = await response.json();
          if (!response.ok) throw new Error(`The check of ${name} answered ${response.status}: ${JSON.stringify(answer)}`);
          return answer;
        },
      }),
    ),
  );
}

async function create(written: ReturnType<typeof writeChangeSet>) {
  const response = await ask('/create-draft', { method: 'POST', body: JSON.stringify({ ...written, proposed: true }) });
  return response.json();
}

async function deploy(title: string) {
  const draft = controller.state().servers[0]?.drafts.find((each) => each.title === title);
  if (!draft) throw new Error(`The driver holds no draft called ${title}`);
  const files = Object.entries(draft.files ?? {});
  controller.changeArrives(SERVER, { author: 'ada', title: draft.title, comment: draft.comment, migrations: draft.migrations, changeTypes: ['MIGRATIONS'], packageVersion: '1.0.0' } as never);
  for (const [name, content] of files) await writeFile(path.join(migrations, path.basename(name)), content);
  for (const [name] of files) expect(path.dirname(name), 'The folder of each file').toBe(FOLDER);
  for (const { name } of draft.migrations) expect(await readFile(path.join(migrations, name), 'utf8'), `The migration ${name}`).toContain('ADD_CHANGE_SET');
  await applied();
  return files.map(([name]) => path.basename(name)).sort();
}
