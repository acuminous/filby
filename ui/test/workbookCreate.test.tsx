import { fireEvent, screen, waitFor, within } from '@testing-library/preact';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { storeIn } from '../src/screens/workbook/store';
import { entity, field, touching } from './fixtures';
import { memoryStore } from './workbook/memoryStore';
import { FIRST, type Park, type Preprocess, type Setup, add, answer, describeWorkbook, loaded, open, park, sheetOf, tab } from './workbookScreen';

const AUTHOR = ['READ_CHANGES', 'READ_DRAFTS', 'CREATE_DRAFT', 'PROPOSE_DRAFT'];
const DRAFTER = ['READ_CHANGES', 'READ_DRAFTS', 'CREATE_DRAFT'];
const MIGRATION = ['- operation: ADD_CHANGE_SET', '  description: "2027 prices"', '  effective: 2027-01-01', '  timezone: UTC', '  changes:', '    - entity: "Park@1"', '      source: "./0001.2027-prices.park.csv"', '    - entity: "Beach@1"', '      source: "./0001.2027-prices.beach.csv"', ''].join('\n');

type Opened = Awaited<ReturnType<typeof open>>;

const creator = () => screen.getByRole('button', { name: 'Create change set' }) as HTMLButtonElement;
const dialogue = () => document.querySelector('dialog.workbook-create') as HTMLDialogElement | null;
const shown = async () =>
  waitFor(() => {
    const found = dialogue();
    if (!found?.open) throw new Error('The dialogue is not shown');
    return within(found);
  });
const refusal = () => screen.queryByRole('alert')?.textContent;
const buttons = (inside: { getAllByRole: (role: string) => HTMLElement[] }) => inside.getAllByRole('button').map((button) => [button.textContent, button.classList.contains('btn-primary')]);
const reissued = (inside: ReturnType<typeof within>, line: string) => inside.getByRole('table', { name: line });
const rows = (table: Element | null) => [...(table?.querySelectorAll('tbody tr') ?? [])].map((row) => [...row.children].map((cell) => cell.textContent));
const drafts = ({ controller }: Opened) => controller.state().servers[0]?.drafts ?? [];
const changeSet = (name: string, effective: string) => JSON.stringify([{ operation: 'ADD_CHANGE_SET', description: `${name} changes`, effective, changes: [{ entity: `${name}@1`, action: 'SET', data: [{ code: 'A' }] }] }]);

function arrive({ controller }: Opened, level: number, name: string, content: string) {
  controller.changeArrives(FIRST, { author: 'ada', title: name, comment: '', migrations: [{ namespace: 'default', level, name, content }], changeTypes: ['MIGRATIONS'], packageVersion: '1.0.0' });
}

async function worked(setup: Setup = {}) {
  const opened = await open({ access: AUTHOR, ...setup });
  await describeWorkbook();
  for (const name of ['Park', 'Beach']) {
    add(name);
    await loaded(name);
  }
  const parks = sheetOf(opened.workbook(), 'Park');
  parks.edit([{ row: 0, column: 1, value: 'Devon Cliffs' }]);
  parks.deleteRows([2]);
  const [row = 0] = parks.addRows(0).added;
  parks.edit([
    { row, column: 0, value: 'P900' },
    { row, column: 1, value: 'Saltwick, "Bay"' },
  ]);
  sheetOf(opened.workbook(), 'Beach').edit([{ row: 1, column: 1, value: null }]);
  await waitFor(() => expect(creator().disabled).toBe(false));
  return opened;
}

async function asked(setup: Setup = {}) {
  const opened = await worked(setup);
  fireEvent.click(creator());
  return { ...opened, inside: await shown() };
}

function confirm(inside: ReturnType<typeof within>) {
  fireEvent.click(inside.getByRole('button', { name: 'Create' }));
}

function propose(inside: ReturnType<typeof within>) {
  fireEvent.click(inside.getByRole('button', { name: 'Create and propose' }));
}

describe('creating a change set from the workbook', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('the button', () => {
    it('sits beside Discard', async () => {
      await open({ access: AUTHOR });
      await describeWorkbook();
      expect(creator().parentElement).toBe(screen.getByRole('button', { name: 'Discard' }).parentElement);
    });

    it('cannot be used while the workbook has no changes', async () => {
      const { workbook } = await open({ access: AUTHOR });
      await describeWorkbook();
      expect(creator().disabled).toBe(true);
      add('Park');
      await loaded('Park');
      expect(creator().disabled).toBe(true);
      const parks = sheetOf(workbook(), 'Park');
      parks.edit([{ row: 0, column: 1, value: 'Devon Cliffs' }]);
      await waitFor(() => expect(creator().disabled).toBe(false));
      parks.undo();
      await waitFor(() => expect(creator().disabled).toBe(true));
    });

    it('cannot be used while the workbook has no description', async () => {
      await worked();
      fireEvent.input(screen.getByLabelText('Description'), { target: { value: '  ' } });
      expect(creator().disabled).toBe(true);
    });

    it('cannot be used while a tab is loading', async () => {
      const { page, workbook } = await open({ access: AUTHOR, hold: true });
      await describeWorkbook();
      add('Park');
      (await page('Park', 1)).release();
      await loaded('Park');
      sheetOf(workbook(), 'Park').edit([{ row: 0, column: 1, value: 'Devon Cliffs' }]);
      await waitFor(() => expect(creator().disabled).toBe(false));
      add('Beach');
      const beaches = await page('Beach', 1);
      await waitFor(() => expect(creator().disabled).toBe(true));
      beaches.release();
      await waitFor(() => expect(creator().disabled).toBe(false));
    });

    it('stays in reach when the workbook is maximised', async () => {
      await worked();
      fireEvent.click(screen.getByRole('button', { name: 'Maximise' }));
      expect(screen.getAllByRole('button', { name: 'Create change set' }).map((button) => button.parentElement?.className)).toEqual(['acts', 'workbook-tabs']);
      fireEvent.click(screen.getByRole('button', { name: 'Restore' }));
      expect(screen.getAllByRole('button', { name: 'Create change set' })).toHaveLength(1);
    });
  });

  describe('before the dialogue', () => {
    it('checks every tab', async () => {
      const preprocess = vi.fn<Preprocess>(() => answer({ failures: [] }));
      await asked({ preprocess });
      expect(preprocess.mock.calls.map(([name, body]) => [name, body.rows])).toEqual([
        ['Park', [['P001', 'Devon Cliffs'], ['P900', 'Saltwick, "Bay"']]],
        ['Beach', [['B002', null]]],
      ]);
    });

    it('opens the first tab that fails, and shows no dialogue', async () => {
      const preprocess = vi.fn<Preprocess>((name) => answer({ failures: name === 'Beach' ? [{ row: 0, field: 'name', message: 'name needs a value.' }] : [] }));
      await worked({ preprocess });
      expect(tab('Park').getAttribute('aria-selected')).toBe('false');
      fireEvent.click(tab('Park'));
      fireEvent.click(creator());
      await waitFor(() => expect(tab('Beach').getAttribute('aria-selected')).toBe('true'));
      await waitFor(() => expect(within(screen.getByRole('group', { name: 'Failures' })).getByRole('status', { name: 'Failure' }).textContent).toBe('name needs a value.'));
      expect(dialogue()).toBeNull();
      expect(refusal()).toBeUndefined();
    });

    it('opens the tab whose rows kept the server from checking an earlier one, and shows no dialogue', async () => {
      const preprocess = vi.fn<Preprocess>((name) => answer(name === 'Park' ? { failures: [], unchecked: [{ name: 'Beach', version: 1 }] } : { failures: [{ row: 0, field: 'name', message: 'name needs a value.' }] }));
      await worked({ preprocess });
      fireEvent.click(tab('Park'));
      fireEvent.click(creator());
      await waitFor(() => expect(tab('Beach').getAttribute('aria-selected')).toBe('true'));
      await waitFor(() => expect(within(screen.getByRole('group', { name: 'Failures' })).getByRole('status', { name: 'Failure' }).textContent).toBe('name needs a value.'));
      expect(preprocess.mock.calls.map(([name]) => name)).toEqual(['Park', 'Beach']);
      expect(dialogue()).toBeNull();
    });

    it('opens a tab whose check the browser fails, without asking the server', async () => {
      const preprocess = vi.fn<Preprocess>(() => answer({ failures: [] }));
      const { workbook } = await worked({ preprocess });
      fireEvent.click(tab('Park'));
      sheetOf(workbook(), 'Beach').addRows(0);
      fireEvent.click(creator());
      await waitFor(() => expect(tab('Beach').getAttribute('aria-selected')).toBe('true'));
      expect(preprocess.mock.calls.map(([name]) => name)).toEqual(['Park']);
      expect(dialogue()).toBeNull();
    });

    it('opens a tab that could not be checked, and shows no dialogue', async () => {
      const preprocess = vi.fn<Preprocess>((name) => (name === 'Park' ? answer({ error: 'The database is down' }, {}, 500) : answer({ failures: [] })));
      await worked({ preprocess });
      fireEvent.click(creator());
      await waitFor(() => expect(tab('Park').getAttribute('aria-selected')).toBe('true'));
      await screen.findByText('The database is down');
      expect(preprocess.mock.calls.map(([name]) => name)).toEqual(['Park']);
      expect(dialogue()).toBeNull();
    });

    it('names each tab whose rows in force have moved since it loaded them', async () => {
      const parks = park();
      const amenities = park('Amenity', 2);
      const opened = await worked({ entities: [parks, park('Beach', 2), amenities] });
      add('Amenity');
      await loaded('Amenity');
      parks.changeSets.push(touching({ id: 9, effective: '2026-06-01T00:00:00.000Z' }));
      amenities.changeSets.splice(1, 1, touching({ id: 12, effective: '2026-03-01T00:00:00.000Z' }));
      fireEvent.click(creator());
      await waitFor(() => expect(refusal()).toBe('Park and Amenity have different rows in force since the workbook loaded them'));
      expect(dialogue()).toBeNull();
      expect(drafts(opened)).toEqual([]);
    });

    it('is not refused by a change set that arrives after the workbook takes effect', async () => {
      const parks = park();
      await worked({ entities: [parks, park('Beach', 2)] });
      parks.changeSets.push(touching({ id: 9, effective: '2027-06-01T00:00:00.000Z', description: 'Summer' }));
      fireEvent.click(creator());
      expect(rows(reissued(await shown(), '1 later change set for the same entities will be re-issued'))).toEqual([['Summer', 'Jun 1, 2027, 12:00 AM']]);
    });

    it('names an undeployed migration with a change set for one of its entities on or before its date', async () => {
      const opened = await worked({ applied: [{ namespace: 'default', level: 1 }] });
      arrive(opened, 1, '0001.deployed.yaml', changeSet('Park', '2026-01-01T00:00:00Z'));
      arrive(opened, 2, '0002.park-names.yaml', changeSet('Park', '2027-01-01T00:00:00Z'));
      arrive(opened, 3, '0003.beach-flags.yaml', JSON.stringify([{ operation: 'ALTER_ENTITY', name: 'Beach', version: 1, add: { flag: 'TEXT' } }]));
      fireEvent.click(creator());
      await waitFor(() => expect(refusal()).toBe('0003.beach-flags.yaml is awaiting deployment and changes Beach. 0002.park-names.yaml is awaiting deployment and changes Park.'));
      expect(dialogue()).toBeNull();
    });

    it('names an undeployed SQL migration, whatever the workbook holds', async () => {
      const opened = await worked();
      arrive(opened, 1, '0001.indexes.sql', 'CREATE INDEX park_name ON park_v1 (name);');
      fireEvent.click(creator());
      await waitFor(() => expect(refusal()).toBe('0001.indexes.sql is awaiting deployment, and Filby cannot tell what it changes.'));
      expect(dialogue()).toBeNull();
    });

    it('is not refused by an undeployed migration for another entity, for a later date, or for a tab with no changes', async () => {
      const opened = await worked({ entities: [park(), park('Beach', 2), park('Amenity', 2)] });
      add('Amenity');
      await loaded('Amenity');
      arrive(opened, 1, '0001.prices.yaml', changeSet('Price', '2026-01-01T00:00:00Z'));
      arrive(opened, 2, '0002.later.yaml', changeSet('Park', '2027-01-01T00:00:00.001Z'));
      arrive(opened, 3, '0003.amenities.yaml', changeSet('Amenity', '2026-01-01T00:00:00Z'));
      fireEvent.click(creator());
      await shown();
      expect(refusal()).toBeUndefined();
    });

    it('passes the driver the highest level deployed in each namespace', async () => {
      const { sent } = await asked({ applied: [{ namespace: 'default', level: 2 }, { namespace: 'filby', level: 31 }, { namespace: 'default', level: 13 }] });
      expect(sent.find(({ path }) => path.startsWith(`/servers/${FIRST}/undeployed`))?.path).toBe(`/servers/${FIRST}/undeployed?deployed=default%4013&deployed=filby%4031`);
    });

    it('writes a row that holds JSON', async () => {
      const pitch: Park = { declaration: entity({ name: 'Pitch', fields: [field('code', 'TEXT', { key: true }), field('name'), field('details', 'JSONB')] }), changeSets: [touching({ id: 3, effective: '2024-10-01T00:00:00.000Z' })], rows: () => [{ code: 'A', name: 'Sea view', details: { hookup: true } }, { code: 'B', name: 'Hill', details: null }] };
      const opened = await worked({ entities: [park(), park('Beach', 2), pitch] });
      add('Pitch');
      await loaded('Pitch');
      sheetOf(opened.workbook(), 'Pitch').edit([{ row: 0, column: 1, value: 'Sea View' }]);
      fireEvent.click(creator());
      confirm(await shown());
      await waitFor(() => expect(location.pathname).toBe(`/${FIRST}/releases`));
      expect(refusal()).toBeUndefined();
      expect(drafts(opened)[0]?.files?.['migrations/0001.2027-prices.pitch.csv']).toBe('fby_action,code,name,details\nSET,A,Sea View,"{""hookup"":true}"\n');
    });

    it('writes an empty string in force in a changed row as NULL', async () => {
      const pitch: Park = { declaration: entity({ name: 'Pitch', fields: [field('code', 'TEXT', { key: true }), field('name'), field('notes'), field('tags', 'TEXT[]')] }), changeSets: [touching({ id: 3, effective: '2024-10-01T00:00:00.000Z' })], rows: () => [{ code: 'A', name: 'Sea view', notes: '', tags: [] }, { code: 'B', name: 'Hill', notes: null, tags: ['quiet'] }] };
      const opened = await worked({ entities: [park(), park('Beach', 2), pitch] });
      add('Pitch');
      await loaded('Pitch');
      const pitches = sheetOf(opened.workbook(), 'Pitch');
      pitches.edit([{ row: 0, column: 1, value: 'Sea View' }]);
      pitches.edit([{ row: 1, column: 1, value: 'Hillside' }]);
      fireEvent.click(creator());
      confirm(await shown());
      await waitFor(() => expect(location.pathname).toBe(`/${FIRST}/releases`));
      expect(refusal()).toBeUndefined();
      expect(drafts(opened)[0]?.files?.['migrations/0001.2027-prices.pitch.csv']).toBe('fby_action,code,name,notes,tags\nSET,A,Sea View,,{}\nSET,B,Hillside,,{quiet}\n');
    });

    it('shows why when the undeployed migrations cannot be read', async () => {
      const opened = await worked();
      opened.controller.fail('listUndeployed');
      vi.spyOn(console, 'error').mockImplementation(() => {});
      fireEvent.click(creator());
      await waitFor(() => expect(refusal()).toBe("The driver '@filby/in-memory-driver' failed"));
      expect(dialogue()).toBeNull();
    });
  });

  describe('the dialogue', () => {
    it('shows the rows added, changed and deleted for each entity with changes', async () => {
      const { inside, workbook } = await asked({ entities: [park(), park('Beach', 2), park('Amenity', 2)] });
      expect(workbook().state.value.tabs).toHaveLength(2);
      expect([...(inside.getAllByRole('table')[0]?.querySelectorAll('thead th') ?? [])].map((heading) => heading.textContent)).toEqual(['Entity', 'Added', 'Changed', 'Deleted']);
      expect(rows(inside.getAllByRole('table')[0] ?? null)).toEqual([
        ['Park', '1', '1', '1'],
        ['Beach', '0', '1', '0'],
      ]);
    });

    it('leaves out a tab with no changes', async () => {
      await worked({ entities: [park(), park('Beach', 2), park('Amenity', 2)] });
      add('Amenity');
      await loaded('Amenity');
      fireEvent.click(creator());
      expect(rows((await shown()).getAllByRole('table')[0] ?? null).map(([name]) => name)).toEqual(['Park', 'Beach']);
    });

    it('lists each later change set of its entities once, by description and date, earliest first', async () => {
      const later = [touching({ id: 3, effective: '2024-10-01T00:00:00.000Z' }), touching({ id: 21, effective: '2027-09-01T12:30:00.000Z', description: 'Autumn prices' }), touching({ id: 20, effective: '2027-03-01T00:00:00.000Z', description: 'Spring prices' })];
      const { inside } = await asked({ entities: [park('Park', 3, later), park('Beach', 2, later.slice(0, 2))] });
      expect(rows(reissued(inside, '2 later change sets for the same entities will be re-issued'))).toEqual([
        ['Spring prices', 'Mar 1, 2027, 12:00 AM'],
        ['Autumn prices', 'Sep 1, 2027, 12:30 PM'],
      ]);
    });

    it('lists the later change sets inside the change set that re-issues them, with no warning', async () => {
      const later = [touching({ id: 3, effective: '2024-10-01T00:00:00.000Z' }), touching({ id: 20, effective: '2027-03-01T00:00:00.000Z', description: 'Spring prices' })];
      const { inside } = await asked({ entities: [park('Park', 3, later), park('Beach', 2)] });
      const table = reissued(inside, '1 later change set for the same entities will be re-issued');
      expect(table.closest('section')).toBe(inside.getByRole('region', { name: '2027 prices' }));
      expect(table.closest('section')?.querySelector('svg')).toBeNull();
    });

    it('lists no later change sets when there are none', async () => {
      const { inside } = await asked();
      expect(inside.queryByText(/re-issued/)).toBeNull();
      expect(inside.getAllByRole('table')).toHaveLength(1);
    });

    it('does not number a change set that is the only one', async () => {
      const { inside } = await asked();
      expect(dialogue()?.querySelector('.position')).toBeNull();
      expect(inside.getAllByRole('region')).toHaveLength(1);
    });

    it('offers Cancel, Create and Create and propose, with Create and propose as the main button', async () => {
      const { inside } = await asked();
      expect(buttons(inside)).toEqual([['Cancel', false], ['Create', false], ['Create and propose', true]]);
      expect(inside.queryByRole('checkbox')).toBeNull();
      expect(inside.queryByRole('status')).toBeNull();
    });

    it('does not offer Create and propose to a user who may not propose, and makes Create the main button', async () => {
      const { inside } = await asked({ access: DRAFTER });
      expect(buttons(inside)).toEqual([['Cancel', false], ['Create', true]]);
    });

    it('creates nothing when it is cancelled, and keeps the workbook', async () => {
      const opened = await asked();
      fireEvent.click(opened.inside.getByRole('button', { name: 'Cancel' }));
      await waitFor(() => expect(dialogue()).toBeNull());
      expect(drafts(opened)).toEqual([]);
      expect(opened.workbook().changes).toBe(4);
    });
  });

  describe('creating', () => {
    it('hands the driver one migration and one CSV file for each entity, as a proposal, and takes her to the releases', async () => {
      const opened = await asked();
      propose(opened.inside);
      await waitFor(() => expect(location.pathname).toBe(`/${FIRST}/releases`));
      const [draft] = drafts(opened);
      expect(draft).toMatchObject({ title: '2027 prices', comment: 'Effective 2027-01-01 00:00 UTC. Park: 1 added, 1 changed, 1 deleted. Beach: 1 changed.', state: 'PROPOSED', author: { id: 'ada' }, proposer: { id: 'ada' }, migrations: [{ namespace: 'default', level: 1, name: '0001.2027-prices.yaml' }] });
      expect(draft?.files).toEqual({
        'migrations/0001.2027-prices.yaml': MIGRATION,
        'migrations/0001.2027-prices.park.csv': 'fby_action,code,name\nSET,P001,Devon Cliffs\nSET,P900,"Saltwick, ""Bay"""\nDELETE,P003,\n',
        'migrations/0001.2027-prices.beach.csv': 'fby_action,code,name\nSET,B002,\n',
      });
      expect(await screen.findByText('2027 prices')).toBeTruthy();
    });

    it('creates a draft that is not proposed with Create', async () => {
      const opened = await asked();
      confirm(opened.inside);
      await waitFor(() => expect(location.pathname).toBe(`/${FIRST}/releases`));
      expect(drafts(opened).map(({ state, proposer }) => [state, proposer])).toEqual([['DRAFT', undefined]]);
    });

    it('clears the workbook and its stored work', async () => {
      const store = memoryStore();
      storeIn(store);
      const opened = await worked();
      await opened.workbook().flush();
      expect(await store.entries()).toHaveLength(1);
      fireEvent.click(creator());
      confirm(await shown());
      await waitFor(() => expect(location.pathname).toBe(`/${FIRST}/releases`));
      expect(await store.entries()).toEqual([]);
      expect(opened.workbook().state.value).toMatchObject({ date: '', description: '', tabs: [] });
    });

    it('shows the refusal of the driver and keeps the workbook as it was', async () => {
      const store = memoryStore();
      storeIn(store);
      const opened = await worked({ access: ['READ_CHANGES', 'READ_DRAFTS'] });
      await opened.workbook().flush();
      fireEvent.click(creator());
      const inside = await shown();
      confirm(inside);
      expect((await inside.findByRole('alert')).textContent).toBe('Ada Okafor is not permitted to create a draft for parks-development');
      expect(location.pathname).toBe(`/${FIRST}/workbook`);
      expect(drafts(opened)).toEqual([]);
      expect(opened.workbook().changes).toBe(4);
      expect(opened.workbook().state.value.description).toBe('2027 prices');
      expect(await store.entries()).toHaveLength(1);
      expect((inside.getByRole('button', { name: 'Create' }) as HTMLButtonElement).disabled).toBe(false);
    });

    it('shows a failure of the driver and keeps the workbook as it was', async () => {
      const opened = await asked();
      opened.controller.fail('createDraft');
      vi.spyOn(console, 'error').mockImplementation(() => {});
      confirm(opened.inside);
      expect((await opened.inside.findByRole('alert')).textContent).toBe("The driver '@filby/in-memory-driver' failed");
      expect(buttons(opened.inside).map(([name]) => name)).toEqual(['Cancel', 'Create', 'Create and propose']);
      expect(opened.inside.getAllByRole('button').map((button) => (button as HTMLButtonElement).disabled)).toEqual([false, false, false]);
      expect(opened.workbook().changes).toBe(4);
      opened.controller.restore('createDraft');
      confirm(opened.inside);
      await waitFor(() => expect(location.pathname).toBe(`/${FIRST}/releases`));
      expect(drafts(opened)).toHaveLength(1);
    });

    it('creates nothing when the rows in force move while the dialogue is open, and names the tab', async () => {
      const parks = park();
      const opened = await asked({ entities: [parks, park('Beach', 2)] });
      parks.changeSets.push(touching({ id: 9, effective: '2026-06-01T00:00:00.000Z' }));
      confirm(opened.inside);
      await waitFor(() => expect(refusal()).toBe('Park has different rows in force since the workbook loaded them'));
      expect(dialogue()).toBeNull();
      expect(drafts(opened)).toEqual([]);
      expect(opened.workbook().changes).toBe(4);
    });

    it('creates nothing when a migration that counts against it is merged while the dialogue is open', async () => {
      const opened = await asked();
      arrive(opened, 1, '0001.park-names.yaml', changeSet('Park', '2026-06-01T00:00:00Z'));
      confirm(opened.inside);
      await waitFor(() => expect(refusal()).toBe('0001.park-names.yaml is awaiting deployment and changes Park.'));
      expect(dialogue()).toBeNull();
      expect(drafts(opened)).toEqual([]);
    });

    it('does not check a tab again that passed and has not changed since', async () => {
      const preprocess = vi.fn<Preprocess>(() => answer({ failures: [] }));
      const opened = await asked({ preprocess });
      confirm(opened.inside);
      await waitFor(() => expect(location.pathname).toBe(`/${FIRST}/releases`));
      expect(preprocess.mock.calls.map(([name]) => name)).toEqual(['Park', 'Beach']);
    });
  });
});
