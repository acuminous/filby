import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/preact';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { reset, storeIn } from '../src/screens/workbook/store';
import { reset as resetSession } from '../src/session';
import { reset as resetShared } from '../src/store';
import { entity, field, touching } from './fixtures';
import { memoryStore } from './workbook/memoryStore';
import { FIRST, type Park, type Setup, add, box, describeWorkbook, loaded, open, park, sheetOf, tabs } from './workbookScreen';

const AUTHOR = ['READ_CHANGES', 'READ_DRAFTS', 'CREATE_DRAFT', 'PROPOSE_DRAFT'];
const REFUSED = 'Effective until is not later than Effective from';
const MIGRATION = [
  '- operation: ADD_CHANGE_SET',
  '  description: "2027 prices"',
  '  effective: 2027-01-01',
  '  timezone: UTC',
  '  changes:',
  '    - entity: "Park@1"',
  '      source: "./0001.2027-prices.park.csv"',
  '    - entity: "Beach@1"',
  '      source: "./0001.2027-prices.beach.csv"',
  '',
].join('\n');
const EXPIRY = ['- operation: ADD_CHANGE_SET', '  description: "2027 prices expiry"', '  effective: 2027-03-01T09:30:00+00:00', '  timezone: UTC', '  changes:', '    - entity: "Park@1"', '      source: "./0002.2027-prices-expiry.park.csv"', '    - entity: "Beach@1"', '      source: "./0002.2027-prices-expiry.beach.csv"', ''].join('\n');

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
const drafts = ({ controller }: Opened) => controller.state().servers[0]?.drafts ?? [];
const until = () => box('Effective until');
const untilTime = () => box('Effective until time');
const invalid = () => [until(), untilTime()].map((input) => input.getAttribute('aria-invalid'));
const changeSet = (name: string, effective: string) => JSON.stringify([{ operation: 'ADD_CHANGE_SET', description: `${name} changes`, effective, changes: [{ entity: `${name}@1`, action: 'SET', data: [{ code: 'A' }] }] }]);

type Inside = { getAllByRole: (role: string) => HTMLElement[] };

function changeSets(inside: Inside) {
  return inside.getAllByRole('region').map((region) => ({
    description: region.querySelector('.name')?.textContent,
    moment: region.querySelector('.branches span:last-child')?.textContent,
    counts: [...region.querySelectorAll('tbody tr')].map((row) => [...row.children].map((cell) => cell.textContent)),
  }));
}

function end(date: string, time?: string) {
  fireEvent.change(until(), { target: { value: date } });
  if (time !== undefined) fireEvent.change(untilTime(), { target: { value: time } });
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
    { row, column: 1, value: 'Saltwick Bay' },
  ]);
  const beaches = sheetOf(opened.workbook(), 'Beach');
  beaches.deleteRows([0]);
  await waitFor(() => expect(creator().disabled).toBe(false));
  return opened;
}

async function asked() {
  fireEvent.click(creator());
  return shown();
}

describe('a change that ends', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('the properties', () => {
    it('offer an end beside the effective date, blank until she gives one, with a time of its own at midnight', async () => {
      const { workbook } = await open({ access: AUTHOR });
      await describeWorkbook();
      expect([until().value, untilTime().value, until().required, invalid()]).toEqual(['', '00:00', false, ['false', 'false']]);
      expect(workbook().ending).toBeUndefined();
      end('2027-03-01', '09:30');
      expect([until().value, untilTime().value, box('Time').value]).toEqual(['2027-03-01', '09:30', '00:00']);
      expect(workbook().ending).toEqual(new Date('2027-03-01T09:30:00Z'));
    });

    it('read the end in the time zone of the workbook', async () => {
      const { workbook } = await open({ access: AUTHOR, timezone: 'Asia/Tokyo' });
      await describeWorkbook();
      end('2027-03-01');
      expect(workbook().ending).toEqual(new Date('2027-02-28T15:00:00Z'));
    });

    it('take the end back to midnight when its time is cleared', async () => {
      const { workbook } = await open({ access: AUTHOR });
      await describeWorkbook();
      end('2027-03-01', '09:30');
      fireEvent.change(untilTime(), { target: { value: '' } });
      expect(workbook().state.value.endTime).toBe('00:00');
    });

    it('do not load the rows again when the end is given or changed', async () => {
      const { asked: requests, workbook } = await worked();
      const before = requests.length;
      end('2027-03-01');
      end('2027-04-01', '12:00');
      await workbook().flush();
      expect(requests.length).toBe(before);
      expect(workbook().changes).toBe(4);
    });

    it('let her discard a workbook that holds nothing but an end', async () => {
      await open({ access: AUTHOR });
      const discard = (await screen.findByRole('button', { name: 'Discard' })) as HTMLButtonElement;
      expect(discard.disabled).toBe(true);
      end('2027-03-01');
      expect(discard.disabled).toBe(false);
    });
  });

  describe('the dialogue', () => {
    it('shows one change set when she gives no end', async () => {
      await worked();
      expect(changeSets(await asked())).toEqual([{ description: '2027 prices', moment: '2027-01-01 00:00 UTC', counts: [['Park', '1', '1', '1'], ['Beach', '0', '0', '1']] }]);
    });

    it('shows a second change set at the end, which counts each added row as deleted and each deleted row as added', async () => {
      await worked();
      end('2027-03-01', '09:30');
      expect(changeSets(await asked())).toEqual([
        { description: '2027 prices', moment: '2027-01-01 00:00 UTC', counts: [['Park', '1', '1', '1'], ['Beach', '0', '0', '1']] },
        { description: '2027 prices expiry', moment: '2027-03-01 09:30 UTC', counts: [['Park', '1', '1', '1'], ['Beach', '1', '0', '0']] },
      ]);
    });

    it('numbers the two change sets, and lists what is re-issued inside the first', async () => {
      const later = [touching({ id: 3, effective: '2024-10-01T00:00:00.000Z' }), touching({ id: 21, effective: '2027-09-01T00:00:00.000Z', description: 'Autumn prices' })];
      await worked({ entities: [park('Park', 3, later), park('Beach', 2)] });
      end('2027-03-01');
      const regions = (await asked()).getAllByRole('region');
      expect(regions.map((region) => region.querySelector('.position')?.textContent)).toEqual(['1 of 2', '2 of 2']);
      expect(regions.map((region) => region.querySelectorAll('table.later').length)).toEqual([1, 0]);
    });

    it('names each change set by its description, trimmed', async () => {
      await worked();
      fireEvent.input(box('Description'), { target: { value: '  Spring offer ' } });
      end('2027-03-01');
      const inside = await asked();
      expect(inside.getAllByRole('region').map((region) => region.getAttribute('aria-labelledby')).map((id) => document.getElementById(id ?? '')?.textContent)).toEqual(['Spring offer', 'Spring offer expiry']);
    });

    it('goes back to one change set when she clears the end', async () => {
      await worked();
      end('2027-03-01');
      fireEvent.click((await asked()).getByRole('button', { name: 'Cancel' }));
      end('');
      expect(changeSets(await asked()).map(({ description }) => description)).toEqual(['2027 prices']);
    });

    it('lists the change sets later than the first as re-issued, whether they take effect before or after the end', async () => {
      const later = [touching({ id: 3, effective: '2024-10-01T00:00:00.000Z' }), touching({ id: 20, effective: '2027-02-01T00:00:00.000Z', description: 'February prices' }), touching({ id: 21, effective: '2027-09-01T00:00:00.000Z', description: 'Autumn prices' })];
      await worked({ entities: [park('Park', 3, later), park('Beach', 2)] });
      end('2027-03-01');
      const table = (await asked()).getByRole('table', { name: '2 later change sets for the same entities will be re-issued' });
      expect([...table.querySelectorAll('tbody th')].map((heading) => heading.textContent)).toEqual(['February prices', 'Autumn prices']);
    });
  });

  describe('an end that is not later than the effective date', () => {
    it('is refused at the same moment, and marked on its fields', async () => {
      const opened = await worked();
      end('2027-01-01');
      expect(invalid()).toEqual(['true', 'true']);
      fireEvent.click(creator());
      await waitFor(() => expect(refusal()).toBe(REFUSED));
      expect(dialogue()).toBeNull();
      expect(drafts(opened)).toEqual([]);
      expect(opened.workbook().changes).toBe(4);
    });

    it('is refused when it is earlier', async () => {
      const { workbook } = await worked();
      await workbook().schedule({ time: '09:30' });
      end('2027-01-01', '09:29');
      fireEvent.click(creator());
      await waitFor(() => expect(refusal()).toBe(REFUSED));
      expect(dialogue()).toBeNull();
    });

    it('is no longer refused or marked once it is a minute later', async () => {
      await worked();
      end('2027-01-01');
      fireEvent.click(creator());
      await waitFor(() => expect(refusal()).toBe(REFUSED));
      end('2027-01-01', '00:01');
      expect([refusal(), invalid()]).toEqual([undefined, ['false', 'false']]);
      expect(changeSets(await asked()).map(({ moment }) => moment)).toEqual(['2027-01-01 00:00 UTC', '2027-01-01 00:01 UTC']);
    });

    it('is no longer refused once it is cleared', async () => {
      await worked();
      end('2026-12-31');
      fireEvent.click(creator());
      await waitFor(() => expect(refusal()).toBe(REFUSED));
      end('');
      expect([refusal(), invalid()]).toEqual([undefined, ['false', 'false']]);
      expect(changeSets(await asked())).toHaveLength(1);
    });

    it('is refused before any tab is checked', async () => {
      const preprocess = vi.fn(() => new Response(JSON.stringify({ failures: [] }), { headers: { 'Content-Type': 'application/json' } }));
      await worked({ preprocess });
      end('2026-12-31');
      fireEvent.click(creator());
      await waitFor(() => expect(refusal()).toBe(REFUSED));
      expect(preprocess).not.toHaveBeenCalled();
    });

    it('is refused when the effective date is moved past it while the dialogue is open', async () => {
      const opened = await worked();
      end('2027-03-01');
      const inside = await asked();
      await opened.workbook().schedule({ date: '2027-03-01' });
      fireEvent.click(inside.getByRole('button', { name: 'Create' }));
      await waitFor(() => expect(refusal()).toBe(REFUSED));
      expect(drafts(opened)).toEqual([]);
    });
  });

  describe('an end at a time that the clocks skip', () => {
    it('is marked on its fields, and no change set can be created until it is changed', async () => {
      const { workbook } = await worked({ timezone: 'Europe/London' });
      end('2027-03-28', '01:30');
      expect([invalid(), creator().disabled, refusal()]).toEqual([['true', 'true'], true, undefined]);
      expect(workbook().ending).toBeUndefined();
      end('2027-03-28', '02:00');
      expect([invalid(), creator().disabled]).toEqual([['false', 'false'], false]);
      expect(workbook().ending).toEqual(new Date('2027-03-28T01:00:00Z'));
    });

    it('is the earlier moment when the clocks repeat it', async () => {
      const { workbook } = await worked({ timezone: 'Europe/London' });
      end('2027-10-31', '01:30');
      expect(workbook().ending).toEqual(new Date('2027-10-31T00:30:00Z'));
      expect(changeSets(await asked()).map(({ moment }) => moment)).toEqual(['2027-01-01 00:00 Europe/London', '2027-10-31 01:30 Europe/London']);
    });
  });

  describe('creating', () => {
    it('hands the driver two migrations in one draft, the change and then its expiry, with a CSV file of each for each entity', async () => {
      const opened = await worked();
      end('2027-03-01', '09:30');
      fireEvent.click((await asked()).getByRole('button', { name: 'Create and propose' }));
      await waitFor(() => expect(location.pathname).toBe(`/${FIRST}/releases`));
      const [draft] = drafts(opened);
      expect(draft).toMatchObject({ title: '2027 prices', comment: 'Effective 2027-01-01 00:00 until 2027-03-01 09:30 UTC. Park: 1 added, 1 changed, 1 deleted. Beach: 1 deleted.', state: 'PROPOSED' });
      expect(drafts(opened)).toHaveLength(1);
      expect(draft?.migrations).toEqual([
        { namespace: 'default', level: 1, name: '0001.2027-prices.yaml' },
        { namespace: 'default', level: 2, name: '0002.2027-prices-expiry.yaml' },
      ]);
      expect(draft?.files).toEqual({
        'migrations/0001.2027-prices.yaml': MIGRATION,
        'migrations/0002.2027-prices-expiry.yaml': EXPIRY,
        'migrations/0001.2027-prices.park.csv': 'fby_action,code,name\nSET,P001,Devon Cliffs\nSET,P900,Saltwick Bay\nDELETE,P003,\n',
        'migrations/0001.2027-prices.beach.csv': 'fby_action,code,name\nDELETE,B001,\n',
        'migrations/0002.2027-prices-expiry.park.csv': 'fby_action,code,name\nSET,P001,Park 1\nSET,P003,Park 3\nDELETE,P900,\n',
        'migrations/0002.2027-prices-expiry.beach.csv': 'fby_action,code,name\nSET,B001,Park 1\n',
      });
      expect(opened.workbook().state.value).toMatchObject({ date: '', endDate: '', endTime: '00:00', tabs: [] });
    });

    it('hands the driver one migration when the end has only a time', async () => {
      const opened = await worked();
      fireEvent.change(untilTime(), { target: { value: '09:30' } });
      fireEvent.click((await asked()).getByRole('button', { name: 'Create' }));
      await waitFor(() => expect(location.pathname).toBe(`/${FIRST}/releases`));
      expect(Object.keys(drafts(opened)[0]?.files ?? {})).toEqual(['migrations/0001.2027-prices.yaml', 'migrations/0001.2027-prices.park.csv', 'migrations/0001.2027-prices.beach.csv']);
    });
  });

  describe('a row that holds JSON or an empty string in force', () => {
    it('is put back by the second change set, with the JSON as it was and NULL for the empty string', async () => {
      const pitch: Park = { declaration: entity({ name: 'Pitch', fields: [field('code', 'TEXT', { key: true }), field('name'), field('notes'), field('details', 'JSONB')] }), changeSets: [touching({ id: 3, effective: '2024-10-01T00:00:00.000Z' })], rows: () => [{ code: 'A', name: 'Sea view', notes: '', details: { hookup: true } }, { code: 'B', name: 'Hill', notes: '', details: null }, { code: 'C', name: 'Orchard', notes: null, details: [1, 2] }] };
      const opened = await worked({ entities: [park(), park('Beach', 2), pitch] });
      add('Pitch');
      await loaded('Pitch');
      const pitches = sheetOf(opened.workbook(), 'Pitch');
      pitches.edit([{ row: 0, column: 2, value: 'Faces west' }]);
      pitches.deleteRows([1]);
      pitches.edit([{ row: 2, column: 1, value: 'Old orchard' }]);
      end('2027-03-01');
      fireEvent.click((await asked()).getByRole('button', { name: 'Create' }));
      await waitFor(() => expect(location.pathname).toBe(`/${FIRST}/releases`));
      expect(refusal()).toBeUndefined();
      const files = drafts(opened)[0]?.files ?? {};
      expect(files['migrations/0001.2027-prices.pitch.csv']).toBe('fby_action,code,name,notes,details\nSET,A,Sea view,Faces west,"{""hookup"":true}"\nSET,C,Old orchard,,"[1,2]"\nDELETE,B,,,\n');
      expect(files['migrations/0002.2027-prices-expiry.pitch.csv']).toBe('fby_action,code,name,notes,details\nSET,A,Sea view,,"{""hookup"":true}"\nSET,B,Hill,,\nSET,C,Orchard,,"[1,2]"\n');
    });
  });

  describe('an undeployed migration', () => {
    function arrive({ controller }: Opened, level: number, name: string, content: string) {
      controller.changeArrives(FIRST, { author: 'ada', title: name, comment: '', migrations: [{ namespace: 'default', level, name, content }], changeTypes: ['MIGRATIONS'], packageVersion: '1.0.0' });
    }

    it('counts against the workbook when its change set takes effect on or before the end', async () => {
      const opened = await worked();
      arrive(opened, 1, '0001.park-names.yaml', changeSet('Park', '2027-02-01T00:00:00Z'));
      arrive(opened, 2, '0002.beach-names.yaml', changeSet('Beach', '2027-03-01T00:00:00Z'));
      fireEvent.click((await asked()).getByRole('button', { name: 'Cancel' }));
      end('2027-03-01');
      fireEvent.click(creator());
      await waitFor(() => expect(refusal()).toBe('0002.beach-names.yaml is awaiting deployment and changes Beach. 0001.park-names.yaml is awaiting deployment and changes Park.'));
      expect(dialogue()).toBeNull();
    });

    it('does not count when its change set takes effect after the end', async () => {
      const opened = await worked();
      arrive(opened, 1, '0001.park-names.yaml', changeSet('Park', '2027-03-01T00:00:00.001Z'));
      end('2027-03-01');
      await asked();
      expect(refusal()).toBeUndefined();
    });
  });

  describe('stored work', () => {
    function again(store: ReturnType<typeof memoryStore>) {
      cleanup();
      reset();
      resetSession();
      resetShared();
      storeIn(store);
      return open({ access: AUTHOR });
    }

    it('keeps the end, and brings it back when the page is opened again', async () => {
      const store = memoryStore();
      storeIn(store);
      const opened = await worked();
      end('2027-03-01', '09:30');
      await opened.workbook().flush();
      expect((await store.entries()).map(({ value }) => value)).toMatchObject([{ shape: 2, date: '2027-01-01', time: '00:00', endDate: '2027-03-01', endTime: '09:30' }]);
      const { workbook } = await again(store);
      await waitFor(() => expect(tabs()).toEqual(['Park', 'Beach']));
      expect([until().value, untilTime().value]).toEqual(['2027-03-01', '09:30']);
      await loaded('Park');
      await loaded('Beach');
      expect(workbook().changes).toBe(4);
      expect(changeSets(await asked()).map(({ moment }) => moment)).toEqual(['2027-01-01 00:00 UTC', '2027-03-01 09:30 UTC']);
    });

    it('keeps no end once she has cleared it', async () => {
      const store = memoryStore();
      storeIn(store);
      const opened = await worked();
      end('2027-03-01', '09:30');
      await opened.workbook().flush();
      end('');
      await opened.workbook().flush();
      expect((await store.entries()).flatMap(({ value }) => ['endDate', 'endTime'].filter((name) => name in (value as object)))).toEqual([]);
    });

    it('keeps a workbook that holds nothing but an end', async () => {
      const store = memoryStore();
      storeIn(store);
      const { workbook } = await open({ access: AUTHOR });
      await screen.findByLabelText('Effective until');
      end('2027-03-01');
      await workbook().flush();
      await again(store);
      await waitFor(() => expect(until().value).toBe('2027-03-01'));
    });

    it('brings back work that was stored before a workbook could end, with no end', async () => {
      const store = memoryStore();
      storeIn(store);
      const opened = await worked();
      await opened.workbook().flush();
      expect((await store.entries()).flatMap(({ value }) => ['endDate', 'endTime'].filter((name) => name in (value as object)))).toEqual([]);
      await again(store);
      await waitFor(() => expect(tabs()).toEqual(['Park', 'Beach']));
      expect([until().value, untilTime().value]).toEqual(['', '00:00']);
    });
  });
});
