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
import type { Cell } from '../../src/workbook/values.js';
import { type Frame, type Properties, effectiveOf, endOf, frameOf, reversed, unwritable, writeChangeSet } from '../../src/workbook/write.js';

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
  set(beaches, beach, { surfaces: 'Shingle, Rocky' });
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
  expect(after[1], 'The beaches in force').toEqual(beachesBefore.map((row) => (row[0] === beach[0] ? [row[0], row[1], 'Shingle, Rocky'] : row)));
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

test('a JSON value in a CSV file is stored as text, which is why a row that holds one is not written', async () => {
  const properties = { description: 'Orchard', date: '2027-12-01', time: '00:00', zone: 'Europe/London' };
  const [pitches] = await opened(properties, ['Pitch']);
  set(pitches, ['C3'], { name: 'Old orchard' });
  expect(unwritable(framed(pitches)), 'The JSON fields that stop the tab being written').toEqual(['details']);
  expect(await create(writeChangeSet(properties, [framed(pitches)])), 'What the route that creates a draft answered').toMatchObject({ ok: true });
  expect(await deploy(properties.description), 'The files the driver committed').toEqual(['0017.orchard.pitch.csv', '0017.orchard.yaml']);
  const [{ records }] = await pages('Pitch', new Date('2027-12-01T00:00:00.000Z'));
  expect(records.find(({ code }) => code === 'C3')?.details, 'The details of the pitch, which were { hookup: false }').toBe('{"hookup":false}');
});

test('a blank in a field that must hold a value fails the check, so it is never written', async () => {
  const properties = { description: 'Blanks', date: '2028-01-01', time: '00:00', zone: 'Europe/London' };
  const [parks] = await opened(properties, ['Park']);
  set(parks, ['DC'], { town: null });
  expect(await failing([parks], properties), 'The failures of the tab when it is checked').toEqual([1]);
});

test('a workbook that ends puts back the rows that were in force before it, from the moment it ends', async () => {
  const properties = { description: 'Spring offer', date: '2028-03-01', time: '00:00', zone: 'Europe/London', endDate: '2028-04-01', endTime: '09:30' };
  const names = ['Park', 'Beach', 'Park Season', 'Pitch'];
  const starts = effectiveOf(properties).instant;
  const end = endOf(properties);
  if (!end) throw new Error('The workbook has no end');
  const ends = effectiveOf(end).instant;
  expect([starts.toISOString(), ends.toISOString()], 'The moments at which the workbook takes effect and ends').toEqual(['2028-03-01T00:00:00.000Z', '2028-04-01T08:30:00.000Z']);
  const [parks, beaches, seasons, pitches] = (await opened(properties, names)) as unknown as [Tab, Tab, Tab, Tab];
  const before = await inForce(names, new Date(starts.getTime() - 1));

  const [renamed, closed] = keysOf(parks);
  set(parks, renamed, { name: 'Spring, the "offer"\nPark', opened: null });
  remove(parks, closed);
  add(parks, { code: 'YY', name: 'Filey Brigg', address: 'Brigg Road', town: 'Filey', county: 'North Yorkshire', postcode: 'YO14 9ET', region: 'North East', opened: '2028-03-01' });
  const [beach, lost] = keysOf(beaches);
  set(beaches, beach, { surfaces: 'Sandy' });
  remove(beaches, lost);
  const [season, ending] = keysOf(seasons);
  set(seasons, season, { next_season_start: null, next_season_end: null });
  remove(seasons, ending);
  set(pitches, ['B2'], { name: 'Spring hill', opens: null, notes: null });
  add(pitches, { code: 'D4', name: 'Meadow', opens: '2028-03-05 09:00', notes: 'New for spring' });

  remove(pitches, ['C3']);
  expect([unwritable(framed(pitches)), unwritable(reversed(framed(pitches)))], 'The JSON fields that stop the pitches being written, and being put back, once the pitch that holds JSON is deleted').toEqual([[], ['details']]);
  pitches.sheet.undo();

  const tabs = [parks, beaches, seasons, pitches];
  expect(await failing(tabs, properties), 'The failures of each tab when it is checked').toEqual([0, 0, 0, 0]);
  const frames = tabs.map(framed);
  expect(frames.flatMap((frame) => [unwritable(frame), unwritable(reversed(frame)), frame.emptied, reversed(frame).emptied]), 'The JSON fields and empty values that stop either change set being written').toEqual(frames.flatMap(() => [[], [], [], []]));
  const written = writeChangeSet(properties, frames);
  expect(await create(written), 'What the route that creates a draft answered').toMatchObject({ ok: true, value: { state: 'PROPOSED' } });
  const committed = await deploy(properties.description);
  expect(committed, 'The files the driver committed').toEqual([
    '0018.spring-offer.beach.csv',
    '0018.spring-offer.beach.ends.csv',
    '0018.spring-offer.park-season.csv',
    '0018.spring-offer.park-season.ends.csv',
    '0018.spring-offer.park.csv',
    '0018.spring-offer.park.ends.csv',
    '0018.spring-offer.pitch.csv',
    '0018.spring-offer.pitch.ends.csv',
    '0018.spring-offer.yaml',
  ]);
  const migration = await readFile(path.join(migrations, '0018.spring-offer.yaml'), 'utf8');
  expect([...migration.matchAll(/source: "\.\/(.+)"/g)].map(([, name]) => name).sort(), 'The files the migration the driver committed reads, which are the files it committed').toEqual(committed.filter((name) => name.endsWith('.csv')));

  const changeSets = await read<EntityChangeSet[]>('/entities/Park/v1/change-sets');
  expect(changeSets.filter(({ description }) => description.startsWith(properties.description)).map(({ description, effective }) => [description, effective]), 'The two change sets and when each takes effect').toEqual([
    ['Spring offer', '2028-03-01T00:00:00.000Z'],
    ['Spring offer ends', '2028-04-01T08:30:00.000Z'],
  ]);

  expect(await inForce(names, new Date(starts.getTime() - 1)), 'The rows in force just before the workbook takes effect').toEqual(before);

  const [parksBefore, beachesBefore, seasonsBefore, pitchesBefore] = before as [Cell[][], Cell[][], Cell[][], Cell[][]];
  const between = [
    sorted([...parksBefore.filter((row) => !matches(row, renamed) && !matches(row, closed)), [...(rowOf(parksBefore, renamed).slice(0, 1) as Cell[]), 'Spring, the "offer"\nPark', ...rowOf(parksBefore, renamed).slice(2, 7), null], ['YY', 'Filey Brigg', 'Brigg Road', 'Filey', 'North Yorkshire', 'YO14 9ET', 'North East', '2028-03-01']]),
    beachesBefore.filter((row) => !matches(row, lost)).map((row) => (matches(row, beach) ? [row[0], row[1], 'Sandy'] : row)),
    seasonsBefore.filter((row) => !matches(row, ending)).map((row) => (matches(row, season) ? [...row.slice(0, 4), null, null] : row)),
    sorted([...pitchesBefore.filter((row) => !matches(row, ['B2'])), ['B2', 'Spring hill', null, null, null], ['D4', 'Meadow', '2028-03-05T09:00:00.000Z', 'New for spring', null]]),
  ];
  expect(rowOf(pitchesBefore, ['B2']), 'The pitch before the workbook, which holds a moment and notes that run over two lines').toEqual(['B2', 'Hillside', '2027-07-01T08:00:00.000Z', 'Line one\nLine two, with a comma', null]);
  expect(await inForce(names, starts), 'The rows in force from the moment the workbook takes effect').toEqual(between);
  expect(await inForce(names, new Date(ends.getTime() - 1)), 'The rows in force just before the workbook ends').toEqual(between);
  expect(between, 'The rows in force between the two moments, which differ from those before').not.toEqual(before);

  expect(await inForce(names, ends), 'The rows in force from the moment the workbook ends').toEqual(before);
  expect(await inForce(names, new Date('2030-01-01T00:00:00.000Z')), 'The rows in force long after the workbook ends').toEqual(before);
});

test('a workbook that starts and ends before later change sets leaves the rows they put in force as they were', async () => {
  const properties = { description: 'Winter pop-up', date: '2026-01-10', time: '00:00', zone: 'Europe/London', endDate: '2026-02-01', endTime: '00:00' };
  const later = ['2026-03-01T00:00:00.000Z', '2026-07-01T00:00:00.000Z', '2027-02-01T00:00:00.000Z', '2027-06-01T00:00:00.000Z', '2028-03-01T00:00:00.000Z', '2030-01-01T00:00:00.000Z'].map((moment) => new Date(moment));
  const starts = effectiveOf(properties).instant;
  const [parks] = (await opened(properties, ['Park'])) as unknown as [Tab];
  const before = await Promise.all([new Date(starts.getTime() - 1), ...later].map((moment) => inForce(['Park'], moment)));
  const reissued = (await read<EntityChangeSet[]>('/entities/Park/v1/change-sets')).filter(({ effective }) => Date.parse(effective) > starts.getTime());
  expect(reissued.length, 'The change sets for parks that take effect after the workbook, which Filby re-issues').toBeGreaterThan(2);

  const [renamed, closed] = keysOf(parks);
  set(parks, renamed, { town: 'Pop-up town' });
  remove(parks, closed);
  add(parks, { code: 'XX', name: 'Winter pop-up', address: 'Ice Road', town: 'Whitby', county: 'North Yorkshire', postcode: 'YO21 1AA', region: 'North East', opened: '2026-01-10' });
  expect(await failing([parks], properties), 'The failures of the tab when it is checked').toEqual([0]);
  expect(await create(writeChangeSet(properties, [framed(parks)])), 'What the route that creates a draft answered').toMatchObject({ ok: true });
  expect(await deploy(properties.description), 'The files the driver committed').toEqual(['0019.winter-pop-up.park.csv', '0019.winter-pop-up.park.ends.csv', '0019.winter-pop-up.yaml']);

  const between = (await inForce(['Park'], starts))[0] as Cell[][];
  expect([between.some((row) => matches(row, ['XX'])), between.some((row) => matches(row, closed)), rowOf(between, renamed)[3]], 'Whether the added park and the deleted park are in force between the two moments, and the town of the changed park').toEqual([true, false, 'Pop-up town']);
  const after = await Promise.all([new Date(starts.getTime() - 1), ...later].map((moment) => inForce(['Park'], moment)));
  expect(after, 'The parks in force just before the workbook, and at each later moment once it has ended').toEqual(before);
  const still = (await read<EntityChangeSet[]>('/entities/Park/v1/change-sets')).filter(({ effective, description }) => Date.parse(effective) > starts.getTime() && !description.startsWith(properties.description));
  expect(still.map(({ description, effective }) => [description, effective]), 'The later change sets, which still take effect when they did').toEqual(reissued.map(({ description, effective }) => [description, effective]));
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
