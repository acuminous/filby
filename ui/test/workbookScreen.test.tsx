import { fireEvent, screen, waitFor, within } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';

import { entity, field, touching } from './fixtures';
import { FIRST, URL_OF, add, adder, box, describeWorkbook, items, loaded, menu, open, park, sheetOf, tab, tabs } from './workbookScreen';

function dialogue() {
  const dialog = screen.getByRole('dialog');
  return { heading: within(dialog).getByRole('heading').textContent, line: dialog.querySelector('.line')?.textContent, buttons: within(dialog).getAllByRole('button').map((button) => button.textContent), press: (name: string) => fireEvent.click(within(dialog).getByRole('button', { name })) };
}

function footer() {
  return document.querySelector('.page-foot')?.textContent;
}

function alert() {
  return screen.queryByRole('alert')?.textContent;
}

describe('where the Workbook is offered', () => {
  function groups() {
    return within(menu().getByRole('region', { name: 'Parks' }))
      .getAllByRole('button')
      .map((button) => [button.querySelector(':scope > span:not(.icon):not(.sr-only)')?.textContent, button.getAttribute('aria-expanded')]);
  }

  async function edit() {
    return within(await menu().findByRole('list', { name: 'Edit' }))
      .getAllByRole('link')
      .map((link) => [link.textContent, link.getAttribute('href')]);
  }

  it('is the one item of the Edit group, which is above the first environment of the space for a signed-in user', async () => {
    await open({ url: URL_OF.entities });
    expect(await edit()).toEqual([['Workbook', URL_OF.workbook]]);
    expect(groups()).toEqual([
      ['Edit', 'true'],
      ['Development', 'true'],
      ['Staging', 'false'],
    ]);
    expect(await items('Development')).toEqual(['Enums', 'Entities', 'Projections', 'Releases', 'Hooks']);
  });

  it('is offered for the first environment while a later environment of the space is on screen', async () => {
    await open({ url: '/parks-staging/entities' });
    expect(await edit()).toEqual([['Workbook', URL_OF.workbook]]);
    expect(groups()).toEqual([
      ['Edit', 'true'],
      ['Development', 'false'],
      ['Staging', 'true'],
    ]);
    expect(await items('Staging')).toEqual(['Enums', 'Entities', 'Projections', 'Releases', 'Hooks']);
  });

  it('closes and opens the Edit group', async () => {
    await open({ url: URL_OF.entities });
    await edit();
    fireEvent.click(menu().getByRole('button', { name: 'Edit' }));
    expect(groups()[0]).toEqual(['Edit', 'false']);
    expect(menu().queryByRole('link', { name: 'Workbook' })).toBeNull();
    fireEvent.click(menu().getByRole('button', { name: 'Edit' }));
    expect(await edit()).toEqual([['Workbook', URL_OF.workbook]]);
  });

  it('has no Edit group in a space that does not say where its drafts go', async () => {
    await open({ url: URL_OF.entities, drafts: false });
    await screen.findByRole('group', { name: 'Signed in' });
    expect(await items('Development')).toEqual(['Enums', 'Entities', 'Projections', 'Releases', 'Hooks']);
    expect(menu().queryByRole('button', { name: 'Edit' })).toBeNull();
  });

  it('has no Edit group for a user who has not signed in', async () => {
    await open({ url: URL_OF.entities, signedIn: false });
    expect(await items('Development')).toEqual(['Enums', 'Entities', 'Projections', 'Releases', 'Hooks']);
    expect(menu().queryByRole('button', { name: 'Edit' })).toBeNull();
  });

  it('has no Edit group while the first environment has no entities', async () => {
    await open({ url: URL_OF.entities, entities: [] });
    await screen.findByRole('group', { name: 'Signed in' });
    expect(await items('Development')).toEqual(['Enums', 'Entities', 'Projections', 'Releases', 'Hooks']);
    expect(menu().queryByRole('button', { name: 'Edit' })).toBeNull();
  });

  it('marks the Workbook as the page on screen, and nothing in an environment', async () => {
    await open();
    const link = await menu().findByRole('link', { name: 'Workbook' });
    expect(link.getAttribute('aria-current')).toBe('page');
    expect(menu().getAllByRole('link', { current: 'page' })).toEqual([link]);
  });

  it.each([
    ['a user who has not signed in', { signedIn: false }, URL_OF.workbook],
    ['a later environment', {}, '/parks-staging/workbook'],
    ['an environment with no entities', { entities: [] }, URL_OF.workbook],
    ['a space that does not say where its drafts go', { drafts: false }, URL_OF.workbook],
  ])('has no screen for %s', async (_, setup, url) => {
    await open({ ...setup, url });
    expect((await screen.findByRole('alert')).textContent).toBe(`Error 404 No screen for ${url}`);
    expect(screen.queryByRole('heading', { name: 'Workbook' })).toBeNull();
  });
});

describe('the properties of the workbook', () => {
  it('start with no date, midnight, the drafting time zone and no description', async () => {
    const { workbook } = await open({ timezone: 'Asia/Tokyo' });
    await screen.findByRole('heading', { name: 'Workbook' });
    expect(Intl.DateTimeFormat().resolvedOptions().timeZone).toBe('UTC');
    expect([box('Effective from').value, box('Time').value, box('Time zone').value, box('Description').value]).toEqual(['', '00:00', 'Asia/Tokyo', '']);
    await waitFor(() => expect(footer()).toBe('Times are shown in Asia/Tokyo'));
    fireEvent.change(box('Effective from'), { target: { value: '2027-01-01' } });
    expect(workbook().effective?.toISOString()).toBe('2026-12-31T15:00:00.000Z');
  });

  it('read a time that the clocks repeat as the earlier moment', async () => {
    const { workbook } = await open({ timezone: 'Europe/London' });
    await describeWorkbook('2027-10-31');
    fireEvent.change(box('Time'), { target: { value: '01:30' } });
    expect(workbook().effective?.toISOString()).toBe('2027-10-31T00:30:00.000Z');
    expect([box('Effective from'), box('Time')].map((input) => input.getAttribute('aria-invalid'))).toEqual(['false', 'false']);
  });

  it('mark a date and time that the clocks skip, and add no tab until it is changed', async () => {
    const { workbook } = await open({ timezone: 'Europe/London' });
    await describeWorkbook('2027-03-28');
    fireEvent.change(box('Time'), { target: { value: '01:30' } });
    expect([box('Effective from'), box('Time')].map((input) => input.getAttribute('aria-invalid'))).toEqual(['true', 'true']);
    expect(workbook().effective).toBeUndefined();
    add('Park');
    expect(tabs()).toEqual([]);
    fireEvent.change(box('Time'), { target: { value: '02:00' } });
    expect([box('Effective from'), box('Time')].map((input) => input.getAttribute('aria-invalid'))).toEqual(['false', 'false']);
    expect(workbook().effective?.toISOString()).toBe('2027-03-28T01:00:00.000Z');
  });

  it('go back to the drafting time zone when the workbook is discarded', async () => {
    await open({ timezone: 'Asia/Tokyo' });
    await describeWorkbook();
    fireEvent.change(box('Time zone'), { target: { value: 'America/New_York' } });
    await waitFor(() => expect(box('Time zone').value).toBe('America/New_York'));
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Discard' }));
    await waitFor(() => expect(box('Time zone').value).toBe('Asia/Tokyo'));
  });

  it('show the drafting time zone with no way to change it when the choice has been removed', async () => {
    const { workbook } = await open({ timezone: 'Asia/Tokyo', lockTimezone: true });
    await screen.findByRole('heading', { name: 'Workbook' });
    expect([box('Time zone').value, box('Time zone').readOnly, box('Time zone').list]).toEqual(['Asia/Tokyo', true, null]);
    expect(document.querySelector('.workbook-properties datalist')).toBeNull();
    fireEvent.change(box('Time zone'), { target: { value: 'America/New_York' } });
    await workbook().schedule({ zone: 'America/New_York' });
    expect([box('Time zone').value, workbook().state.value.zone]).toEqual(['Asia/Tokyo', 'Asia/Tokyo']);
    fireEvent.change(box('Effective from'), { target: { value: '2027-01-01' } });
    expect(workbook().effective?.toISOString()).toBe('2026-12-31T15:00:00.000Z');
    expect([box('Effective from').disabled, box('Time').disabled]).toEqual([false, false]);
  });

  it('offer the drafting time zone as it is written when the browser does not list it', async () => {
    await open({ timezone: 'US/Pacific' });
    await screen.findByRole('heading', { name: 'Workbook' });
    fireEvent.change(box('Time zone'), { target: { value: 'America/New_York' } });
    await waitFor(() => expect(box('Time zone').value).toBe('America/New_York'));
    fireEvent.change(box('Time zone'), { target: { value: 'us/pacific' } });
    await waitFor(() => expect(box('Time zone').value).toBe('US/Pacific'));
  });

  it('offers no entity until the date and the description are set', async () => {
    await open();
    await screen.findByRole('heading', { name: 'Workbook' });
    expect(adder().disabled).toBe(true);
    fireEvent.change(box('Effective from'), { target: { value: '2027-01-01' } });
    expect(adder().disabled).toBe(true);
    fireEvent.input(box('Description'), { target: { value: '2027 prices' } });
    expect(adder().disabled).toBe(false);
    expect([...adder().options].map((option) => option.textContent)).toEqual(['Add an entity', 'Park', 'Beach']);
  });

  it('names the time zone of the workbook at the foot of the page, and the time zone of the browser elsewhere', async () => {
    const { workbook } = await open();
    await screen.findByRole('heading', { name: 'Workbook' });
    expect(footer()).toBe('Times are shown in UTC');
    fireEvent.change(box('Time zone'), { target: { value: 'america/new_york' } });
    await waitFor(() => expect(footer()).toBe('Times are shown in America/New_York'));
    expect(box('Time zone').value).toBe('America/New_York');
    fireEvent.change(box('Effective from'), { target: { value: '2027-01-01' } });
    expect(workbook().effective?.toISOString()).toBe('2027-01-01T05:00:00.000Z');
    fireEvent.click(await menu().findByRole('link', { name: /^Entities/ }));
    await waitFor(() => expect(footer()).toBe('Times are shown in UTC'));
  });

  it('keeps the time zone it had when the text names no zone', async () => {
    await open();
    await screen.findByRole('heading', { name: 'Workbook' });
    fireEvent.input(box('Time zone'), { target: { value: 'Europe/Lon' } });
    expect(box('Time zone').value).toBe('Europe/Lon');
    fireEvent.change(box('Time zone'), { target: { value: 'Europe/Lon' } });
    await waitFor(() => expect(box('Time zone').value).toBe('UTC'));
    expect(footer()).toBe('Times are shown in UTC');
  });

  it('offers every zone name of the browser for the time zone', async () => {
    await open();
    await screen.findByRole('heading', { name: 'Workbook' });
    const offered = [...(box('Time zone').list?.options ?? [])].map((option) => option.value);
    expect(offered).toEqual(expect.arrayContaining(['UTC', 'Europe/London', 'America/New_York']));
  });

  it('shows no field for an end date', async () => {
    await open();
    await screen.findByRole('heading', { name: 'Workbook' });
    expect(screen.queryByLabelText(/Effective to|End/)).toBeNull();
  });
});

describe('loading a tab', () => {
  it('asks for the largest page the server allows, at the change set in force at the effective date', async () => {
    const { asked } = await open({ entities: [park('Park', 25)], pageMax: 10 });
    await describeWorkbook('2026-01-01');
    add('Park');
    await loaded('Park');
    expect(asked).toEqual([
      { entity: 'Park', changeSetId: 3, page: 1, size: 10 },
      { entity: 'Park', changeSetId: 3, page: 2, size: 10 },
      { entity: 'Park', changeSetId: 3, page: 3, size: 10 },
    ]);
  });

  it('lets the server choose the page when it does not say how large one may be', async () => {
    const { asked } = await open({ entities: [park('Park', 25)], pageMax: null, rowLimit: 500 });
    await describeWorkbook();
    add('Park');
    await loaded('Park');
    expect(asked).toEqual([{ entity: 'Park', changeSetId: 8, page: 1, size: 500 }]);
  });

  it('shows how many rows have loaded on the tab and in its body, until the last page arrives', async () => {
    const { page, workbook } = await open({ entities: [park('Park', 25)], pageMax: 10, hold: true });
    await describeWorkbook();
    add('Park');
    (await page('Park', 1)).release();
    const second = await page('Park', 2);
    const ring = () => within(tab('Park')).getByRole('progressbar', { name: 'Loading Park' });
    await waitFor(() => expect([ring().getAttribute('aria-valuenow'), ring().getAttribute('aria-valuemax')]).toEqual(['10', '25']));
    expect(document.querySelector('.workbook-progress')?.textContent).toBe('10 of 25 rows');
    second.release();
    (await page('Park', 3)).release();
    await loaded('Park');
    expect(sheetOf(workbook(), 'Park').size).toBe(25);
    expect(sheetOf(workbook(), 'Park').loading).toBe(false);
  });

  it('opens an empty sheet for an entity with no change set before the effective date', async () => {
    const { asked, workbook } = await open();
    await describeWorkbook('2020-01-01');
    add('Park');
    await loaded('Park');
    expect(asked).toEqual([]);
    expect(sheetOf(workbook(), 'Park').size).toBe(0);
  });

  it('does not open an entity with more rows than the limit, and says how many it has', async () => {
    await open({ entities: [park('Park', 1500), park('Beach', 2)], rowLimit: 1200 });
    await describeWorkbook();
    add('Park');
    await waitFor(() => expect(alert()).toBe('Park has 1,500 rows. The limit is 1,200.'));
    expect(tabs()).toEqual([]);
    add('Beach');
    await loaded('Beach');
    expect(alert()).toBeUndefined();
  });

  it('does not open an entity with a field of a type it cannot edit, and names the field and its type', async () => {
    const declaration = entity({ name: 'Opening', fields: [field('code', 'TEXT', { key: true }), field('daily', 'TIME WITH TIME ZONE'), field('name'), field('photo', 'BYTEA')] });
    const { asked } = await open({ entities: [{ declaration, changeSets: [touching({ id: 3, effective: '2024-10-01T00:00:00.000Z' })], rows: () => [{ code: 'DC', daily: '09:00:00+01', name: 'Devon Cliffs', photo: null }] }, park('Beach', 2)] });
    await describeWorkbook();
    add('Opening');
    await waitFor(() => expect(alert()).toBe('Opening cannot be opened. daily is TIME WITH TIME ZONE, photo is BYTEA.'));
    expect(tabs()).toEqual([]);
    expect(asked).toEqual([]);
    add('Beach');
    await loaded('Beach');
    expect(alert()).toBeUndefined();
  });

  it('does not open an entity whose rows in force hold a value that cannot be served, and names the field and the value', async () => {
    const declaration = entity({ name: 'Gauge', fields: [field('code', 'TEXT', { key: true }), field('level', 'REAL'), field('flow', 'DOUBLE PRECISION')] });
    const gauges = [{ code: 'A', level: 1.5, flow: 2.5 }, { code: 'B', level: 2.5, flow: Number.NEGATIVE_INFINITY }];
    const { asked } = await open({ entities: [{ declaration, changeSets: [touching({ id: 3, effective: '2024-10-01T00:00:00.000Z' })], rows: () => gauges }, park('Beach', 2)] });
    await describeWorkbook();
    add('Gauge');
    await waitFor(() => expect(alert()).toBe('Gauge cannot be opened. flow is -Infinity.'));
    expect(tabs()).toEqual([]);
    expect(asked.filter(({ entity: name }) => name === 'Gauge')).toHaveLength(1);
    add('Beach');
    await loaded('Beach');
    expect(alert()).toBeUndefined();
  });

  const located = () => ({ declaration: entity({ name: 'Park', fields: [field('code', 'TEXT', { key: true }), field('name'), field('area', 'CITEXT'), field('routes', 'citext[]')] }), changeSets: [touching({ id: 3, effective: '2024-10-01T00:00:00.000Z' })], rows: () => [{ code: 'DC', name: 'Devon Cliffs', area: 'South West', routes: '{Coast,"Red Cliff"}' }] });

  it('does not open an entity with a field of a type that is not among those it edits', async () => {
    const { asked } = await open({ entities: [located(), park('Beach', 2)] });
    await describeWorkbook();
    add('Park');
    await waitFor(() => expect(alert()).toBe('Park cannot be opened. area is CITEXT, routes is citext[].'));
    expect(tabs()).toEqual([]);
    expect(asked).toEqual([]);
  });

  it('opens an entity with a field of a type that the settings give as text, and a list of it, and edits both as text', async () => {
    const { workbook } = await open({ entities: [located(), park('Beach', 2)], textTypes: ['citext'] });
    await describeWorkbook();
    add('Park');
    await loaded('Park');
    expect(alert()).toBeUndefined();
    const sheet = sheetOf(workbook(), 'Park');
    expect(sheet.columns.map(({ name, kind, list }) => [name, kind, list])).toEqual([
      ['code', 'text', false],
      ['name', 'text', false],
      ['area', 'text', false],
      ['routes', 'text', true],
    ]);
    const [row = 0] = sheet.rows;
    expect(sheet.cells(row)).toEqual(['DC', 'Devon Cliffs', 'South West', '{Coast,"Red Cliff"}']);
    sheet.edit([{ row, column: 2, value: 'south west' }]);
    expect(sheet.written().set.map(({ cells }) => cells)).toEqual([['DC', 'Devon Cliffs', 'south west', '{Coast,"Red Cliff"}']]);
  });

  it('shows the error on the tab when a page fails three times, and stops asking', async () => {
    const { asked } = await open({ entities: [park('Park', 25)], pageMax: 10, failing: (_, page) => page === 2 });
    await describeWorkbook();
    add('Park');
    expect((await screen.findByRole('alert')).textContent).toBe('Error 500 The database is down');
    expect(within(tab('Park')).getByRole('img', { name: 'Could not be loaded' })).toBeTruthy();
    expect(asked.filter(({ page }) => page === 2)).toHaveLength(3);
  });

  it('loads when a page fails twice and then answers', async () => {
    const { workbook } = await open({ entities: [park('Park', 25)], pageMax: 10, failing: (_, page, attempt) => page === 3 && attempt < 3 });
    await describeWorkbook();
    add('Park');
    await loaded('Park');
    expect(sheetOf(workbook(), 'Park').size).toBe(25);
  });

  it('loads again when a backdated change set arrives during the load, since Filby re-issues the later change sets under new ids', async () => {
    const entity = park('Park', 3, sold());
    const { page, held, workbook } = await open({ entities: [entity], hold: true });
    await describeWorkbook('2027-01-15');
    add('Park');
    const first = await page('Park', 1);
    expect(first.changeSetId).toBe(10);
    entity.changeSets = reissued();
    first.release();
    await waitFor(() => expect(held.map(({ changeSetId }) => changeSetId)).toEqual([10, 21]));
    held[1]?.release();
    await loaded('Park');
    expect(workbook().state.value.tabs[0]?.load).toMatchObject({ status: 'ready', base: 21 });
  });

  it('stops loading a tab that is removed', async () => {
    const { page, held } = await open({ entities: [park('Park', 25)], pageMax: 10, hold: true });
    await describeWorkbook();
    add('Park');
    const first = await page('Park', 1);
    fireEvent.click(screen.getByRole('button', { name: 'Remove Park' }));
    expect(tabs()).toEqual([]);
    first.release();
    await waitFor(() => expect(adder().disabled).toBe(false));
    expect(held).toHaveLength(1);
    expect(tabs()).toEqual([]);
  });
});

describe('the tabs of the workbook', () => {
  it('start with none, add one for each entity chosen and stop offering an entity that is open', async () => {
    await open();
    await describeWorkbook();
    expect(tabs()).toEqual([]);
    add('Park');
    add('Beach');
    await loaded('Beach');
    expect(tabs()).toEqual(['Park', 'Beach']);
    expect(tab('Beach').getAttribute('aria-selected')).toBe('true');
    expect(adder().disabled).toBe(true);
    fireEvent.click(tab('Park'));
    expect(tab('Park').getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('tabpanel').getAttribute('aria-label')).toBe('Park');
  });

  it('shows the sheet of the tab on show in a grid named after its entity', async () => {
    const { workbook } = await open();
    await describeWorkbook();
    add('Park');
    await loaded('Park');
    add('Beach');
    await loaded('Beach');
    expect(within(screen.getByRole('tabpanel')).getByRole('grid').getAttribute('aria-label')).toBe('Beach');
    fireEvent.click(tab('Park'));
    expect(within(screen.getByRole('tabpanel')).getByRole('grid').getAttribute('aria-label')).toBe('Park');
    expect(sheetOf(workbook(), 'Park').entity).toEqual({ name: 'Park', version: 1 });
  });

  it('removes a tab with no changes without asking', async () => {
    await open();
    await describeWorkbook();
    add('Park');
    await loaded('Park');
    fireEvent.click(screen.getByRole('button', { name: 'Remove Park' }));
    expect(tabs()).toEqual([]);
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('shows a dot on a tab with changes, and asks before removing it', async () => {
    const { workbook } = await open();
    await describeWorkbook();
    add('Park');
    add('Beach');
    await loaded('Beach');
    await loaded('Park');
    const sheet = sheetOf(workbook(), 'Beach');
    expect(within(tab('Beach')).queryByRole('img', { name: 'Has changes' })).toBeNull();
    sheet.edit([{ row: 0, column: 1, value: 'Sandy Bay' }]);
    sheet.addRows(1, 2);
    await waitFor(() => expect(within(tab('Beach')).getByRole('img', { name: 'Has changes' })).toBeTruthy());
    expect(within(tab('Park')).queryByRole('img', { name: 'Has changes' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Remove Beach' }));
    expect(dialogue()).toMatchObject({ heading: 'Remove entity', line: 'Do you really want to remove Beach from the workbook? You will lose changes to 3 rows.', buttons: ['Cancel', 'Remove'] });
    dialogue().press('Cancel');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(tabs()).toEqual(['Park', 'Beach']);
    fireEvent.click(screen.getByRole('button', { name: 'Remove Beach' }));
    dialogue().press('Remove');
    expect(tabs()).toEqual(['Park']);
    expect(tab('Park').getAttribute('aria-selected')).toBe('true');
  });

  it('counts one changed row as one row', async () => {
    const { workbook } = await open();
    await describeWorkbook();
    add('Park');
    await loaded('Park');
    sheetOf(workbook(), 'Park').deleteRows([0]);
    fireEvent.click(screen.getByRole('button', { name: 'Remove Park' }));
    expect(dialogue().line).toBe('Do you really want to remove Park from the workbook? You will lose changes to 1 row.');
  });

  it('removes the dot when the changes are undone', async () => {
    const { workbook } = await open();
    await describeWorkbook();
    add('Park');
    await loaded('Park');
    const sheet = sheetOf(workbook(), 'Park');
    sheet.edit([{ row: 0, column: 1, value: 'Renamed' }]);
    await waitFor(() => expect(within(tab('Park')).getByRole('img', { name: 'Has changes' })).toBeTruthy());
    sheet.undo();
    await waitFor(() => expect(within(tab('Park')).queryByRole('img', { name: 'Has changes' })).toBeNull());
  });

  it('puts a tab in a new place', async () => {
    const { workbook } = await open({ entities: [park(), park('Beach'), park('Lodge')] });
    await describeWorkbook();
    for (const name of ['Park', 'Beach', 'Lodge']) add(name);
    await loaded('Lodge');
    workbook().move('Lodge@1', 0);
    await waitFor(() => expect(tabs()).toEqual(['Lodge', 'Park', 'Beach']));
    workbook().move('Lodge@1', 2);
    await waitFor(() => expect(tabs()).toEqual(['Park', 'Beach', 'Lodge']));
    expect(tab('Lodge').getAttribute('aria-selected')).toBe('true');
  });

  it('gives each tab a grip', async () => {
    await open();
    await describeWorkbook();
    add('Park');
    add('Beach');
    expect(document.querySelectorAll('.workbook-tabs .tab .grip')).toHaveLength(2);
  });
});

describe('changing the effective date with tabs open', () => {
  it('refuses a new date when a backdated change set has arrived since the tab loaded, although the same change set would be the last in force', async () => {
    const entity = park('Park', 3, sold());
    const { workbook } = await open({ entities: [entity] });
    await describeWorkbook('2027-01-15');
    add('Park');
    await loaded('Park');
    entity.changeSets = reissued();
    fireEvent.change(box('Effective from'), { target: { value: '2026-12-01' } });
    await waitFor(() => expect(alert()).toBe('Park has different rows in force on that date'));
    expect(workbook().effective?.toISOString()).toBe('2027-01-15T00:00:00.000Z');
  });

  it('keeps the new date while every open tab would start from the same rows', async () => {
    const { workbook } = await open();
    await describeWorkbook('2027-01-01');
    add('Park');
    await loaded('Park');
    fireEvent.change(box('Effective from'), { target: { value: '2026-06-01' } });
    await waitFor(() => expect(workbook().effective?.toISOString()).toBe('2026-06-01T00:00:00.000Z'));
    expect(box('Effective from').value).toBe('2026-06-01');
    expect(alert()).toBeUndefined();
  });

  it('refuses a date at which an open tab would start from other rows, and names the entity', async () => {
    const { workbook } = await open();
    await describeWorkbook('2027-01-01');
    add('Park');
    await loaded('Park');
    fireEvent.change(box('Effective from'), { target: { value: '2025-01-01' } });
    await waitFor(() => expect(alert()).toBe('Park has different rows in force on that date'));
    expect(workbook().effective?.toISOString()).toBe('2027-01-01T00:00:00.000Z');
    await waitFor(() => expect(box('Effective from').value).toBe('2027-01-01'));
  });

  it('is not blocked by a change set for an entity with no tab', async () => {
    const beach = park('Beach', 2, [touching({ id: 5, effective: '2026-09-01T00:00:00.000Z' })]);
    const { workbook } = await open({ entities: [park(), beach] });
    await describeWorkbook('2027-01-01');
    add('Park');
    await loaded('Park');
    fireEvent.change(box('Effective from'), { target: { value: '2026-06-01' } });
    await waitFor(() => expect(workbook().effective?.toISOString()).toBe('2026-06-01T00:00:00.000Z'));
  });

  it('checks the time and the time zone in the same way', async () => {
    const { workbook } = await open({ entities: [park('Park', 3, [touching({ id: 3, effective: '2026-12-31T22:00:00.000Z' })])] });
    await describeWorkbook('2027-01-01');
    add('Park');
    await loaded('Park');
    fireEvent.change(box('Time zone'), { target: { value: 'Asia/Tokyo' } });
    await waitFor(() => expect(alert()).toBe('Park has different rows in force on that date'));
    expect(box('Time zone').value).toBe('UTC');
    fireEvent.change(box('Time'), { target: { value: '09:30' } });
    await waitFor(() => expect(workbook().effective?.toISOString()).toBe('2027-01-01T09:30:00.000Z'));
    expect(alert()).toBeUndefined();
  });

  it('keeps the time when the new one is a time that the clocks skip', async () => {
    const { workbook } = await open({ timezone: 'Europe/London' });
    await describeWorkbook('2027-03-28');
    add('Park');
    await loaded('Park');
    fireEvent.change(box('Time'), { target: { value: '01:30' } });
    await waitFor(() => expect(box('Time').value).toBe('00:00'));
    expect(workbook().effective?.toISOString()).toBe('2027-03-28T00:00:00.000Z');
  });

  it('keeps the time zone when the clocks skip the date and time in the new one', async () => {
    const { workbook } = await open();
    await describeWorkbook('2027-03-28');
    fireEvent.change(box('Time'), { target: { value: '01:30' } });
    add('Park');
    await loaded('Park');
    fireEvent.change(box('Time zone'), { target: { value: 'Europe/London' } });
    await waitFor(() => expect(box('Time zone').value).toBe('UTC'));
    expect(workbook().effective?.toISOString()).toBe('2027-03-28T01:30:00.000Z');
    expect(footer()).toBe('Times are shown in UTC');
  });

  it('keeps the date when it is cleared', async () => {
    const { workbook } = await open();
    await describeWorkbook('2027-01-01');
    add('Park');
    await loaded('Park');
    fireEvent.change(box('Effective from'), { target: { value: '' } });
    await waitFor(() => expect(box('Effective from').value).toBe('2027-01-01'));
    expect(workbook().effective?.toISOString()).toBe('2027-01-01T00:00:00.000Z');
  });
});

describe('the workbook as a whole', () => {
  it('always asks before Discard, then empties the properties and the tabs', async () => {
    await open();
    await screen.findByRole('heading', { name: 'Workbook' });
    expect((screen.getByRole('button', { name: 'Discard' }) as HTMLButtonElement).disabled).toBe(true);
    await describeWorkbook();
    add('Park');
    await loaded('Park');
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(dialogue()).toMatchObject({ heading: 'Discard workbook', line: 'Do you really want to discard the workbook?', buttons: ['Cancel', 'Discard'] });
    dialogue().press('Cancel');
    expect(tabs()).toEqual(['Park']);
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    dialogue().press('Discard');
    expect(tabs()).toEqual([]);
    await waitFor(() => expect([box('Effective from').value, box('Time').value, box('Description').value]).toEqual(['', '00:00', '']));
  });

  it('keeps the workbook in progress while the user looks at another screen', async () => {
    await open();
    await describeWorkbook('2027-01-01', '2027 prices');
    add('Park');
    await loaded('Park');
    fireEvent.click(await menu().findByRole('link', { name: /^Entities/ }));
    await waitFor(() => expect(screen.queryByRole('heading', { name: 'Workbook' })).toBeNull());
    fireEvent.click(await menu().findByRole('link', { name: 'Workbook' }));
    await screen.findByRole('heading', { name: 'Workbook' });
    expect([box('Effective from').value, box('Description').value, tabs()]).toEqual(['2027-01-01', '2027 prices', ['Park']]);
  });

  it('fills the window when maximised, and Escape does not restore it', async () => {
    await open();
    await screen.findByRole('heading', { name: 'Workbook' });
    const screenOf = () => document.querySelector('.workbook')?.className;
    fireEvent.click(screen.getByRole('button', { name: 'Maximise' }));
    expect(screenOf()).toBe('workbook maxed');
    fireEvent.keyDown(document.body, { key: 'Escape' });
    expect(screenOf()).toBe('workbook maxed');
    fireEvent.click(screen.getByRole('button', { name: 'Restore' }));
    expect(screenOf()).toBe('workbook');
  });
});

function sold() {
  return [touching({ id: 3, effective: '2024-10-01T00:00:00.000Z' }), touching({ id: 8, effective: '2026-03-01T00:00:00.000Z' }), touching({ id: 10, effective: '2026-07-01T00:00:00.000Z' })];
}

function reissued() {
  return [touching({ id: 3, effective: '2024-10-01T00:00:00.000Z' }), touching({ id: 15, effective: '2025-01-01T00:00:00.000Z' }), touching({ id: 19, effective: '2026-03-01T00:00:00.000Z' }), touching({ id: 21, effective: '2026-07-01T00:00:00.000Z' })];
}

describe('the menu', () => {
  it('collapses to a strip with one button and no Filby icon, and expands again', async () => {
    await open();
    await screen.findByRole('heading', { name: 'Workbook' });
    fireEvent.click(menu().getByRole('button', { name: 'Collapse menu' }));
    expect(menu().getAllByRole('button').map((button) => button.getAttribute('aria-label'))).toEqual(['Expand menu']);
    expect(menu().queryByRole('link')).toBeNull();
    expect(screen.getByRole('complementary').querySelector('.brand')).toBeNull();
    expect(screen.getByRole('heading', { name: 'Workbook' })).toBeTruthy();
    fireEvent.click(menu().getByRole('button', { name: 'Expand menu' }));
    expect(await menu().findByRole('link', { name: 'Workbook' })).toBeTruthy();
    expect(screen.getByRole('complementary').querySelector('.brand')?.textContent).toBe('Filby');
  });

  it('stays collapsed when the page is opened again', async () => {
    localStorage.setItem('filby-ui:menu-collapsed', 'true');
    await open({ url: `/${FIRST}/entities` });
    expect(menu().getAllByRole('button').map((button) => button.getAttribute('aria-label'))).toEqual(['Expand menu']);
  });
});
