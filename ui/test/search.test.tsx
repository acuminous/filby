import { fireEvent, screen, waitFor, within } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';

import { type Routes, changeSet, entity, enumeration, field, hook, projection, serverRoutes, stubApi } from './fixtures';
import { renderAt } from './render';

function production(): Routes {
  return serverRoutes('production', {
    projections: [projection({ name: 'Amenities' }), projection({ name: 'Parks (Detailed)' }), projection({ name: 'Parks (Detailed)', version: 2 }), projection({ name: 'VAT Rates' })],
    entities: [
      entity({ name: 'Amenity', fields: [field('code', 'TEXT', { key: true }), field('vat_code', 'vat_code')], projections: [{ name: 'Amenities', version: 1 }, { name: 'Parks (Detailed)', version: 1 }, { name: 'Parks (Detailed)', version: 2 }] }),
      entity({ name: 'Park Photo', fields: [field('park_code', 'TEXT', { key: true }), field('caption')], projections: [] }),
      entity({ name: 'VAT Rate', fields: [field('code', 'vat_code', { key: true }), field('rate', 'NUMERIC(5,2)')], projections: [{ name: 'VAT Rates', version: 1 }] }),
      entity({ name: 'VAT Rate', version: 2, fields: [field('code', 'vat_code', { key: true }), field('percentage', 'NUMERIC(5,2)')], projections: [{ name: 'VAT Rates', version: 1 }] }),
    ],
    enums: [enumeration('customer_type', ['Guest', 'Owner'], 'Customer Type'), enumeration('heating', ['Gas', 'Electric']), enumeration('vat_code', ['Standard', 'Holiday Caravan'], 'VAT Code')],
    hooks: [hook({ name: 'sns/add-change-set/vat-rates', projection: { name: 'VAT Rates', version: 1 } }), hook({ name: 'sns/add-projection', event: 'ADD_PROJECTION' })],
    changeLogs: { 'VAT Rates v1': [changeSet({ description: '2020 VAT rates' })] },
  });
}

function staging(): Routes {
  return serverRoutes('staging', { entities: [entity({ name: 'Beach', fields: [field('code', 'TEXT', { key: true }), field('vat_code', 'vat_code')], projections: [] })] });
}

function box() {
  return screen.getByRole('searchbox') as HTMLInputElement;
}

async function search(text: string, group: string) {
  fireEvent.focus(box());
  fireEvent.input(box(), { target: { value: text } });
  await within(screen.getByRole('search')).findByRole('list', { name: group });
  return results();
}

function results() {
  return Object.fromEntries(
    within(screen.getByRole('search'))
      .queryAllByRole('list')
      .map((found) => [
        found.getAttribute('aria-label'),
        within(found)
          .getAllByRole('link')
          .map((link) => [link.querySelector('.term')?.textContent, link.querySelector('.detail')?.textContent, link.getAttribute('href')]),
      ]),
  );
}

describe('Search', () => {
  it('sits above every page', async () => {
    stubApi(production());
    for (const url of ['/', '/production/entities', '/production/enums', '/production/hooks', '/production/entities/VAT%20Rate/v2', '/production/enums/vat_code', '/production/hooks/sns%2Fadd-change-set%2Fvat-rates', '/production/projections/VAT%20Rates/v1', '/production/projections/VAT%20Rates/v1/change-sets/1']) {
      const { unmount } = renderAt(url);
      expect(box().getAttribute('placeholder')).toBe('Search projections, entities, enums, hooks and fields');
      expect(screen.getByRole('main').contains(box())).toBe(false);
      unmount();
    }
  });

  it('finds a field by part of its name, naming its entity and the projections that serve it', async () => {
    stubApi(production());
    renderAt('/production/projections');
    expect((await search('capt', 'Fields')).Fields).toEqual([['caption', 'Park Photo · served by no projection', '/production/entities/Park%20Photo/v1/design']]);
    expect((await search('AT_CO', 'Fields')).Fields).toEqual([['vat_code', 'Amenity · served by Amenities, Parks (Detailed)', '/production/entities/Amenity/v1/design']]);
  });

  it('finds the fields of the latest version of an entity', async () => {
    stubApi(production());
    renderAt('/production/projections');
    expect((await search('percentage', 'Fields')).Fields).toEqual([['percentage', 'VAT Rate · served by VAT Rates', '/production/entities/VAT%20Rate/v2/design']]);
    fireEvent.input(box(), { target: { value: 'rate' } });
    await waitFor(() => expect(results().Fields).toBeUndefined());
  });

  it('finds an enum value, naming its enum', async () => {
    stubApi(production());
    renderAt('/production/projections');
    expect(await search('carav', 'Enum values')).toEqual({ 'Enum values': [['Holiday Caravan', 'VAT Code', '/production/enums/vat_code']] });
    expect(await search('electr', 'Enum values')).toEqual({ 'Enum values': [['Electric', 'heating', '/production/enums/heating']] });
  });

  it('finds an enum by its declared name and by its type name, naming both', async () => {
    stubApi(production());
    renderAt('/production/projections');
    expect((await search('customer t', 'Enums')).Enums).toEqual([['Customer Type', 'customer_type', '/production/enums/customer_type']]);
    expect((await search('customer_t', 'Enums')).Enums).toEqual([['Customer Type', 'customer_type', '/production/enums/customer_type']]);
  });

  it('names an enum once when its declaration has no declared name', async () => {
    stubApi(production());
    renderAt('/production/projections');
    expect((await search('heat', 'Enums')).Enums).toEqual([['heating', undefined, '/production/enums/heating']]);
  });

  it('finds projections, entities, enums and hooks by name', async () => {
    stubApi(production());
    renderAt('/production/hooks');
    expect(await search('vat', 'Fields')).toEqual({
      Projections: [['VAT Rates', 'v1', '/production/projections/VAT%20Rates/v1']],
      Entities: [['VAT Rate', 'v2', '/production/entities/VAT%20Rate/v2']],
      Enums: [['VAT Code', 'vat_code', '/production/enums/vat_code']],
      Hooks: [['sns/add-change-set/vat-rates', 'ADD_CHANGE_SET', '/production/hooks/sns%2Fadd-change-set%2Fvat-rates']],
      Fields: [['vat_code', 'Amenity · served by Amenities, Parks (Detailed)', '/production/entities/Amenity/v1/design']],
    });
  });

  it('lists a projection with several versions once, at its latest version', async () => {
    stubApi(production());
    renderAt('/production/hooks');
    expect((await search('detailed', 'Projections')).Projections).toEqual([['Parks (Detailed)', 'v2', '/production/projections/Parks%20(Detailed)/v2']]);
  });

  it('searches the server on screen', async () => {
    stubApi({ ...production(), ...staging() });
    renderAt('/staging/entities');
    expect(await search('vat', 'Fields')).toEqual({ Fields: [['vat_code', 'Beach · served by no projection', '/staging/entities/Beach/v1/design']] });
  });

  it('opens a projection from its result and clears the search', async () => {
    stubApi(production());
    renderAt('/production/hooks');
    await search('vat r', 'Projections');
    fireEvent.click(within(screen.getByRole('search')).getByText('VAT Rates'));
    await waitFor(() => expect(location.pathname).toBe('/production/projections/VAT%20Rates/v1'));
    expect(await screen.findByText('2020 VAT rates')).toBeTruthy();
    expect(box().value).toBe('');
    expect(results()).toEqual({});
  });

  it('opens the timeline of an entity at its latest version from its result', async () => {
    stubApi(production());
    renderAt('/production/hooks');
    await search('vat ra', 'Entities');
    fireEvent.click(within(within(screen.getByRole('search')).getByRole('list', { name: 'Entities' })).getByText('VAT Rate'));
    await waitFor(() => expect(location.pathname).toBe('/production/entities/VAT%20Rate/v2'));
    expect(await screen.findByRole('heading', { name: 'VAT Rate' })).toBeTruthy();
    expect(await within(screen.getByRole('main')).findByText('No change sets')).toBeTruthy();
    expect(box().value).toBe('');
  });

  it('opens the design of the entity of a field from its result', async () => {
    stubApi(production());
    renderAt('/production/hooks');
    await search('capt', 'Fields');
    fireEvent.click(within(screen.getByRole('search')).getByText('caption'));
    await waitFor(() => expect(location.pathname).toBe('/production/entities/Park%20Photo/v1/design'));
    expect(await screen.findByRole('heading', { name: 'Park Photo' })).toBeTruthy();
    expect(await within(screen.getByRole('main')).findByText('caption')).toBeTruthy();
  });

  it('opens an enum from its result', async () => {
    stubApi(production());
    renderAt('/production/projections');
    await search('vat c', 'Enums');
    fireEvent.click(within(screen.getByRole('search')).getByText('VAT Code'));
    await waitFor(() => expect(location.pathname).toBe('/production/enums/vat_code'));
    expect(await screen.findByRole('heading', { level: 1, name: 'VAT Code' })).toBeTruthy();
    expect(await within(screen.getByRole('main')).findByText('Holiday Caravan')).toBeTruthy();
    expect(box().value).toBe('');
  });

  it('opens the enum of an enum value from its result', async () => {
    stubApi(production());
    renderAt('/production/projections');
    await search('holiday', 'Enum values');
    fireEvent.click(within(screen.getByRole('search')).getByText('Holiday Caravan'));
    await waitFor(() => expect(location.pathname).toBe('/production/enums/vat_code'));
    expect(await screen.findByRole('heading', { level: 1, name: 'VAT Code' })).toBeTruthy();
    expect(await within(screen.getByRole('main')).findByText('Holiday Caravan')).toBeTruthy();
  });

  it('opens a hook from its result', async () => {
    stubApi(production());
    renderAt('/production/projections');
    await search('sns/add-p', 'Hooks');
    fireEvent.click(within(screen.getByRole('search')).getByText('sns/add-projection'));
    await waitFor(() => expect(location.pathname).toBe('/production/hooks/sns%2Fadd-projection'));
    expect(await screen.findByRole('heading', { level: 1, name: 'sns/add-projection' })).toBeTruthy();
    expect(await within(screen.getByRole('main')).findByRole('region', { name: 'Notifications' })).toBeTruthy();
  });

  it('opens the first result with Enter', async () => {
    stubApi(production());
    renderAt('/production/hooks');
    await search('vat r', 'Projections');
    fireEvent.submit(screen.getByRole('search'));
    await waitFor(() => expect(location.pathname).toBe('/production/projections/VAT%20Rates/v1'));
  });

  describe('with the arrow keys', () => {
    const active = () => [...screen.getByRole('search').querySelectorAll('.results a.active')].map((link) => link.querySelector('.term')?.textContent);
    const press = (key: string) => fireEvent.keyDown(box(), { key });

    it('moves through the results of every group in turn, down as far as the last and up as far as none, and keeps the focus in the box', async () => {
      stubApi(production());
      renderAt('/production/hooks');
      await search('vat', 'Fields');
      box().focus();
      expect(active()).toEqual([]);
      const met = ['VAT Rates', 'VAT Rate', 'VAT Code', 'sns/add-change-set/vat-rates', 'vat_code'].map(() => {
        press('ArrowDown');
        return active();
      });
      expect(met).toEqual([['VAT Rates'], ['VAT Rate'], ['VAT Code'], ['sns/add-change-set/vat-rates'], ['vat_code']]);
      press('ArrowDown');
      expect(active()).toEqual(['vat_code']);
      press('ArrowUp');
      expect(active()).toEqual(['sns/add-change-set/vat-rates']);
      for (let step = 0; step < 6; step++) press('ArrowUp');
      expect(active()).toEqual([]);
      expect(document.activeElement).toBe(box());
    });

    it('names the chosen result to assistive technology, and keeps the caret where it is', async () => {
      stubApi(production());
      renderAt('/production/hooks');
      await search('vat', 'Fields');
      expect(box().getAttribute('aria-activedescendant')).toBeNull();
      const event = new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true });
      box().dispatchEvent(event);
      await waitFor(() => expect(active()).toEqual(['VAT Rates']));
      expect(event.defaultPrevented).toBe(true);
      expect(document.getElementById(box().getAttribute('aria-activedescendant') ?? '')?.querySelector('.term')?.textContent).toBe('VAT Rates');
    });

    it('opens the chosen result with Enter', async () => {
      stubApi(production());
      renderAt('/production/hooks');
      await search('vat', 'Fields');
      press('ArrowDown');
      press('ArrowDown');
      press('ArrowDown');
      fireEvent.submit(screen.getByRole('search'));
      await waitFor(() => expect(location.pathname).toBe('/production/enums/vat_code'));
      expect(box().value).toBe('');
    });

    it('goes back to no chosen result when the text changes, so that Enter opens the first', async () => {
      stubApi(production());
      renderAt('/production/hooks');
      await search('vat', 'Fields');
      press('ArrowDown');
      press('ArrowDown');
      await search('vat r', 'Projections');
      expect(active()).toEqual([]);
      fireEvent.submit(screen.getByRole('search'));
      await waitFor(() => expect(location.pathname).toBe('/production/projections/VAT%20Rates/v1'));
    });

    it('does nothing while there are no results', async () => {
      stubApi(production());
      renderAt('/production/hooks');
      const event = new KeyboardEvent('keydown', { key: 'ArrowDown', bubbles: true, cancelable: true });
      box().dispatchEvent(event);
      expect(event.defaultPrevented).toBe(false);
    });
  });

  it('waits for two characters', async () => {
    stubApi(production());
    renderAt('/production/projections');
    await search('va', 'Fields');
    fireEvent.input(box(), { target: { value: 'v ' } });
    await waitFor(() => expect(results()).toEqual({}));
    expect(within(screen.getByRole('search')).queryByText('Nothing matches')).toBeNull();
  });

  it('says when nothing matches', async () => {
    stubApi(production());
    renderAt('/production/projections');
    await search('va', 'Fields');
    fireEvent.input(box(), { target: { value: 'zebra' } });
    expect(await within(screen.getByRole('search')).findByText('Nothing matches')).toBeTruthy();
    expect(results()).toEqual({});
  });

  it('clears the search with Escape', async () => {
    stubApi(production());
    renderAt('/production/projections');
    await search('vat', 'Fields');
    fireEvent.keyDown(box(), { key: 'Escape' });
    await waitFor(() => expect(results()).toEqual({}));
    expect(box().value).toBe('');
    expect(location.pathname).toBe('/production/projections');
  });

  it('hides the results when the search loses focus and shows them again when it regains it', async () => {
    stubApi(production());
    renderAt('/production/projections');
    await search('vat', 'Fields');
    fireEvent.focusOut(box(), { relatedTarget: screen.getByRole('button', { name: 'Production' }) });
    await waitFor(() => expect(results()).toEqual({}));
    expect(box().value).toBe('vat');
    fireEvent.focus(box());
    await waitFor(() => expect(Object.keys(results())).toContain('Fields'));
  });

  it('keeps the results while the focus moves to one of them or to nothing, as it does when a result is clicked', async () => {
    stubApi(production());
    renderAt('/production/projections');
    await search('vat', 'Fields');
    fireEvent.focusOut(box(), { relatedTarget: within(screen.getByRole('search')).getByText('VAT Rates').closest('a') });
    fireEvent.focusOut(box(), { relatedTarget: null });
    await waitFor(() => expect(Object.keys(results())).toContain('Fields'));
  });

  it('hides the results when somewhere else on the page is pressed', async () => {
    stubApi(production());
    renderAt('/production/projections');
    await search('vat', 'Fields');
    fireEvent.pointerDown(within(screen.getByRole('search')).getByText('VAT Rates'));
    expect(Object.keys(results())).toContain('Fields');
    fireEvent.pointerDown(screen.getByRole('main'));
    await waitFor(() => expect(results()).toEqual({}));
    expect(box().value).toBe('vat');
  });

  it('takes the focus when / is pressed outside a text box', async () => {
    stubApi(production());
    renderAt('/production/projections');
    fireEvent.keyDown(window, { key: '/' });
    expect(document.activeElement).toBe(box());
  });

  it('leaves the focus where it is when the / has already put it in a text box, as typing over a cell of the Workbook does', async () => {
    stubApi(production());
    renderAt('/production/projections');
    const area = document.body.appendChild(document.createElement('textarea'));
    const cell = document.body.appendChild(document.createElement('table'));
    cell.addEventListener('keydown', () => area.focus());
    expect(fireEvent.keyDown(cell, { key: '/' })).toBe(true);
    expect(document.activeElement).toBe(area);
    area.remove();
    cell.remove();
  });
});
