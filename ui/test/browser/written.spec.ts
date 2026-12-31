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
import { type Frame, type Properties, effectiveOf, frameOf, unwritable, writeChangeSet } from '../../src/workbook/write.js';

const REPOSITORY = path.resolve(import.meta.dirname, '..', '..', '..');
const DATABASE_SERVER = { host: '127.0.0.1', port: 5433, user: 'fby_example', password: 'fby_example' };
const DRIVER = '@filby/in-memory-driver';
const SERVER = 'parks-staging';
const ORIGIN = 'http://ui.test';
const FOLDER = 'data/migrations';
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
`;

const TAGS = ['a,b', 'say "hi"', ' padded ', 'back\\slash', '', null, 'NULL', 'null', '{curly}', 'two\nlines', 'tab\there', "it's", 'plain', 'plain'];
const FEATURES = ['Sea view, west', 'Says "quiet"', ' padded ', 'back\\slash', '{curly}', 'NULL', null, 'Hook-up', 'Hook-up'];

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
  const made = quietly(() => createControlledDriver({ users: [{ userName: 'ada', name: 'Ada Okafor', password: 'ada' }], servers: [{ name: SERVER, branch: 'main' }], migrations: [{ folder: FOLDER }], access: { users: { ada: { [SERVER]: ['READ_CHANGES', 'READ_DRAFTS', 'CREATE_DRAFT', 'PROPOSE_DRAFT'] } } } } as never));
  controller = made.controller;
  const present = (await readdir(migrations)).filter((name) => /^\d+\./.test(name)).sort();
  controller.changeArrives(SERVER, { author: 'ada', title: 'The holiday park', comment: '', migrations: present.map((name) => ({ namespace: 'default', level: Number(name.split('.')[0]), name })), changeTypes: ['MIGRATIONS'], packageVersion: '1.0.0' } as never);
  const space = { name: 'Parks', source: { driver: DRIVER }, drafts: { migrations: `${FOLDER}/` }, environments: [{ name: 'Staging', filby: { fetchAdmin: (request: Request, options: object) => filby.fetchAdmin(request, options), fetchProjections: (request: Request, options: object) => filby.fetchProjections(request, options) }, branch: 'main' }] };
  ui = createUi({ dist: path.resolve(import.meta.dirname, '..', 'fixtures', 'dist'), spaces: [space], drivers: { [DRIVER]: made.driver }, drafting: { timezone: 'Europe/London' } } as never);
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
  const properties = { description: 'Summer 2027: parks, beaches & pitches', date: '2027-06-01', time: '00:00', zone: 'Europe/London' };
  const [parks, beaches, models, seasons, pitches] = await opened(properties, ['Park', 'Beach', 'Model', 'Park Season', 'Pitch']);
  const before = await inForce(['Park', 'Beach', 'Model', 'Park Season', 'Pitch'], new Date(effectiveOf(properties).instant.getTime() - 1));

  set(parks, ['DC'], { name: 'Devon Cliffs, the "Sands"\nResort', opened: null });
  set(parks, ['CT'], { opened: '2027-05-31' });
  remove(parks, ['SS']);
  add(parks, { code: 'ZZ', name: '  Saltwick Bay', address: 'Cliff Road', town: 'Whitby', county: 'North Yorkshire', postcode: 'YO22 4JX', region: 'North East', opened: '2027-06-01' });
  const [beach] = keysOf(beaches);
  set(beaches, beach, { surfaces: '{Shingle,Rocky}' });
  const [model] = keysOf(models);
  set(models, model, { berths: '12', length: '39.5', double_glazed: 'false' });
  const [season, ending] = keysOf(seasons);
  set(seasons, season, { next_season_start: null, next_season_end: null });
  remove(seasons, ending);
  expect(await notesOf('B2', effectiveOf(properties).instant), 'The notes of the pitch before the workbook, which the sheet shows as blank').toBe('');
  set(pitches, ['B2'], { name: 'Hillside', opens: '2027-07-01 09:00' });
  expect(framed(pitches).emptied, 'The fields whose empty value the changed row would turn into NULL').toEqual(['notes']);
  set(pitches, ['B2'], { notes: 'Faces east' });
  remove(pitches, ['A1']);

  const tabs = [parks, beaches, models, seasons, pitches];
  expect(await failing(tabs, properties), 'The failures of each tab when it is checked').toEqual([0, 0, 0, 0, 0]);
  const frames = tabs.map(framed);
  expect(frames.map(unwritable), 'The JSON fields that stop each tab being written').toEqual([[], [], [], [], []]);
  expect(frames.map(({ emptied }) => emptied), 'The empty values that stop each tab being written').toEqual([[], [], [], [], []]);
  const written = writeChangeSet(properties, frames);
  const draft = await create(written);
  expect(draft, 'What the route that creates a draft answered').toMatchObject({ ok: true, value: { state: 'PROPOSED' } });
  expect(await deploy(properties.description), 'The files the driver committed').toEqual(['0015.summer-2027-parks-beaches-pitches.beach.csv', '0015.summer-2027-parks-beaches-pitches.model.csv', '0015.summer-2027-parks-beaches-pitches.park-season.csv', '0015.summer-2027-parks-beaches-pitches.park.csv', '0015.summer-2027-parks-beaches-pitches.pitch.csv', '0015.summer-2027-parks-beaches-pitches.yaml']);

  const changeSets = await read<EntityChangeSet[]>('/entities/Park/v1/change-sets');
  expect(changeSets.filter(({ description }) => description === properties.description).map(({ effective }) => effective), 'When the change set takes effect').toEqual(['2027-05-31T23:00:00.000Z']);
  expect(await inForce(['Park', 'Beach', 'Model', 'Park Season', 'Pitch'], new Date('2027-05-31T22:59:59.999Z')), 'The rows in force just before the workbook takes effect').toEqual(before);

  const after = await inForce(['Park', 'Beach', 'Model', 'Park Season', 'Pitch'], new Date('2027-05-31T23:00:00.000Z'));
  const [parksBefore, beachesBefore, modelsBefore, seasonsBefore] = before as [Cell[][], Cell[][], Cell[][], Cell[][]];
  expect(after[0], 'The parks in force').toEqual(
    sorted([
      ...parksBefore.filter(([code]) => !['DC', 'CT', 'SS'].includes(code as string)),
      [...(rowOf(parksBefore, ['DC']).slice(0, 1) as Cell[]), 'Devon Cliffs, the "Sands"\nResort', ...rowOf(parksBefore, ['DC']).slice(2, 7), null],
      [...rowOf(parksBefore, ['CT']).slice(0, 7), '2027-05-31'],
      ['ZZ', '  Saltwick Bay', 'Cliff Road', 'Whitby', 'North Yorkshire', 'YO22 4JX', 'North East', '2027-06-01'],
    ]),
  );
  expect(after[1], 'The beaches in force').toEqual(beachesBefore.map((row) => (row[0] === beach[0] ? [row[0], row[1], '{Shingle,Rocky}'] : row)));
  expect(after[2], 'The models in force').toEqual(modelsBefore.map((row) => (row[0] === model[0] ? [...row.slice(0, 3), '12', row[4], '39.5', row[6], row[7], 'false', row[9]] : row)));
  expect(after[3], 'The park seasons in force').toEqual(seasonsBefore.filter((row) => !matches(row, ending)).map((row) => (matches(row, season) ? [...row.slice(0, 4), null, null] : row)));
  expect(after[4], 'The pitches in force').toEqual([
    ['B2', 'Hillside', '2027-07-01T08:00:00.000Z', 'Faces east', null],
    ['C3', 'Orchard', null, null, '{"hookup":false}'],
  ]);
});

test('a time of day in the workbook is the moment the change set takes effect, even in the hour the clocks repeat', async () => {
  const properties = { description: 'Autumn', date: '2027-10-31', time: '01:30', zone: 'Europe/London' };
  const { instant } = effectiveOf(properties);
  const [pitches] = await opened(properties, ['Pitch']);
  set(pitches, ['B2'], { notes: 'Line one\nLine two, with a comma' });
  expect(await failing([pitches], properties)).toEqual([0]);
  expect(await create(writeChangeSet(properties, [framed(pitches)])), 'What the route that creates a draft answered').toMatchObject({ ok: true });
  expect(await deploy(properties.description), 'The files the driver committed').toEqual(['0016.autumn.pitch.csv', '0016.autumn.yaml']);
  const changeSets = await read<EntityChangeSet[]>('/entities/Pitch/v1/change-sets');
  expect(changeSets.filter(({ description }) => description === 'Autumn').map(({ effective }) => effective), 'When the change set takes effect, which is the moment the workbook loaded its rows for').toEqual([instant.toISOString()]);
  expect(['2027-10-31T00:30:00.000Z', '2027-10-31T01:30:00.000Z'], 'The two moments at which a clock in London reads 01:30 that day').toContain(instant.toISOString());
  expect((await inForce(['Pitch'], instant))[0]?.[0], 'The pitch in force').toEqual(['B2', 'Hillside', '2027-07-01T08:00:00.000Z', 'Line one\nLine two, with a comma', null]);
});

test('a list in a workbook is in force as the same values in the same order, and an empty list apart from NULL', async () => {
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
  expect([unwritable(frame), frame.emptied], 'What stops the tab being written').toEqual([[], []]);
  expect(await create(writeChangeSet(properties, [frame])), 'What the route that creates a draft answered').toMatchObject({ ok: true });
  expect(await deploy(properties.description), 'The files the driver committed').toEqual(['0017.plots-2027.plot.csv', '0017.plots-2027.yaml']);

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

test('a JSON value in a CSV file is stored as text, which is why a row that holds one is not written', async () => {
  const properties = { description: 'Orchard', date: '2027-12-01', time: '00:00', zone: 'Europe/London' };
  const [pitches] = await opened(properties, ['Pitch']);
  set(pitches, ['C3'], { name: 'Old orchard' });
  expect(unwritable(framed(pitches)), 'The JSON fields that stop the tab being written').toEqual(['details']);
  expect(await create(writeChangeSet(properties, [framed(pitches)])), 'What the route that creates a draft answered').toMatchObject({ ok: true });
  expect(await deploy(properties.description), 'The files the driver committed').toEqual(['0018.orchard.pitch.csv', '0018.orchard.yaml']);
  const [{ records }] = await pages('Pitch', new Date('2027-12-01T00:00:00.000Z'));
  expect(records.find(({ code }) => code === 'C3')?.details, 'The details of the pitch, which were { hookup: false }').toBe('{"hookup":false}');
});

test('a blank in a field that must hold a value fails the check, so it is never written', async () => {
  const properties = { description: 'Blanks', date: '2028-01-01', time: '00:00', zone: 'Europe/London' };
  const [parks] = await opened(properties, ['Park']);
  set(parks, ['DC'], { town: null });
  expect(await failing([parks], properties), 'The failures of the tab when it is checked').toEqual([1]);
});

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

function entityRoute(name: string) {
  return `/entities/${encodeURIComponent(name)}/v1`;
}

async function pages(name: string, effective: Date) {
  const changeSets = await read<EntityChangeSet[]>(`${entityRoute(name)}/change-sets`);
  const base = changeSets.filter((changeSet) => Date.parse(changeSet.effective) <= effective.getTime()).sort((a, b) => Date.parse(b.effective) - Date.parse(a.effective) || b.id - a.id)[0]?.id ?? null;
  const page = async (changeSetId: number, number: number, size: number) => {
    const response = await ask(`/admin${entityRoute(name)}/aggregate?fby_change_set_id=${changeSetId}&fby_page=${number}&fby_page_size=${size}`);
    return { records: (await response.json()) as Document[], total: Number(response.headers.get('X-Total-Count')) };
  };
  return [{ base, page, records: base === null ? [] : (await page(base, 1, 1000)).records }] as const;
}

async function plotsAt(effective: Date) {
  const [{ records }] = await pages('Plot', effective);
  return Object.fromEntries(records.map(({ code, ...rest }) => [code, rest]));
}

async function notesOf(code: string, effective: Date) {
  const [{ records }] = await pages('Pitch', effective);
  return records.find((record) => record.code === code)?.notes;
}

async function load(name: string, effective: Date): Promise<Tab> {
  const [entity, enums, [{ base, page }]] = await Promise.all([read<EntityDeclaration>(entityRoute(name)), read<EnumDeclaration[]>('/enums'), pages(name, effective)]);
  const loaded = await loadSheet({ source: { base: async () => base, page }, limit: 100000, pageSize: 1000, open: () => new Sheet({ entity, enums }), run: createQueue(), onProgress: () => {}, signal: new AbortController().signal });
  if (loaded.status !== 'loaded') throw new Error(`${name} has too many rows`);
  return { name, sheet: loaded.sheet };
}

function opened(properties: Properties, names: string[]) {
  return Promise.all(names.map((name) => load(name, effectiveOf(properties).instant))) as Promise<[Tab, Tab, Tab, Tab, Tab]>;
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
  return Promise.all(
    tabs.map(({ name, sheet }) =>
      checkSheet(sheet, {
        zone: properties.zone,
        effective: instant,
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
  expect(await readFile(path.join(migrations, path.basename(files.find(([name]) => name.endsWith('.yaml'))?.[0] ?? '')), 'utf8')).toContain('ADD_CHANGE_SET');
  await applied();
  return files.map(([name]) => path.basename(name)).sort();
}
