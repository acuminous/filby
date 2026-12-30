import { fireEvent, screen, waitFor, within } from '@testing-library/preact';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { Tour } from '../src/types';
import { SERVERS, changeSet, entity, projection, serverRoutes, stubApi } from './fixtures';
import { renderAt } from './render';

const TOUR: Tour = {
  steps: [
    { path: '/projections', target: 'table.index', title: 'Projections', text: 'Each row is one projection.' },
    { path: '/projections/Parks/v1', target: '.history', title: 'Change sets', text: 'Data is loaded in <b>change sets</b> & each has a date.' },
    { path: '/projections/Parks/v1', target: '.tabstrip', title: 'Tabs', text: 'The design is on the second tab.' },
    { path: '/entities', title: 'Entities', text: 'Entities hold the records.' },
  ],
};

function toured(tour: Tour | null = TOUR) {
  const [production, staging] = SERVERS;
  const servers = [{ ...production, ...(tour && { tour }) }, staging];
  const model = { projections: [projection()], entities: [entity()], changeLogs: { 'Parks v1': [changeSet()] } };
  return stubApi({ '/config.json': { body: { servers } }, ...serverRoutes('production', model), ...serverRoutes('staging', model) });
}

function menu() {
  return within(screen.getByRole('complementary'));
}

function topBar() {
  return within(document.querySelector('.topbar') as HTMLElement);
}

async function offer() {
  return within(await screen.findByRole('region', { name: 'Tour' }));
}

async function step() {
  const popover = await waitFor(() => {
    const found = document.querySelector<HTMLElement>('.driver-popover');
    expect(found?.querySelector('.driver-popover-title')?.textContent).toBeTruthy();
    expect(found?.contains(document.activeElement)).toBe(true);
    return found as HTMLElement;
  });
  return { popover, title: popover.querySelector('.driver-popover-title')?.textContent, text: popover.querySelector('.driver-popover-description')?.textContent, progress: popover.querySelector('.driver-popover-progress-text')?.textContent };
}

async function at(title: string) {
  await waitFor(async () => expect((await step()).title).toBe(title));
  return step();
}

// A press on Next or Back is ignored until the step on screen has finished arriving, so it is repeated until the step changes.
async function press(name: string) {
  const { title } = await step();
  await waitFor(() => {
    const popover = document.querySelector<HTMLElement>('.driver-popover');
    if (popover?.querySelector('.driver-popover-title')?.textContent !== title) return;
    fireEvent.click(within(popover as HTMLElement).getByRole('button', { name }));
    throw new Error(`The press on ${name} was ignored`);
  });
}

describe('Tour', () => {
  // The tour library takes over a second to animate between steps under happy-dom, so the tests ask for reduced motion.
  beforeEach(() => {
    vi.stubGlobal('matchMedia', () => ({ matches: true }));
  });

  describe('the offer', () => {
    it('offers the tour of the server on screen the first time the UI is used', async () => {
      toured();
      renderAt('/production/entities');
      expect((await offer()).getByText('Take a tour of Example (Production)?')).toBeTruthy();
    });

    it('makes no offer for a server without a tour, and shows no way to start one', async () => {
      toured(null);
      renderAt('/production/projections');
      await screen.findByRole('table');
      expect(screen.queryByRole('region', { name: 'Tour' })).toBeNull();
      expect(topBar().queryByRole('button', { name: 'Tour' })).toBeNull();
    });

    it('makes no offer on a server without a tour when another server has one', async () => {
      toured();
      renderAt('/staging/projections');
      await screen.findByRole('table');
      expect(screen.queryByRole('region', { name: 'Tour' })).toBeNull();
      expect(topBar().queryByRole('button', { name: 'Tour' })).toBeNull();
    });

    it('withdraws the offer when it is declined, and does not make it again', async () => {
      toured();
      const first = renderAt('/production/projections');
      fireEvent.click((await offer()).getByRole('button', { name: 'Not now' }));
      expect(screen.queryByRole('region', { name: 'Tour' })).toBeNull();
      expect(document.querySelector('.driver-popover')).toBeNull();
      first.unmount();
      renderAt('/production/projections');
      await screen.findByRole('table');
      expect(screen.queryByRole('region', { name: 'Tour' })).toBeNull();
    });

    it('does not make the offer again once the tour has been started', async () => {
      toured();
      const first = renderAt('/production/projections');
      fireEvent.click((await offer()).getByRole('button', { name: 'Start tour' }));
      await at('Projections');
      expect(screen.queryByRole('region', { name: 'Tour' })).toBeNull();
      first.unmount();
      renderAt('/production/projections');
      await screen.findByRole('table');
      expect(screen.queryByRole('region', { name: 'Tour' })).toBeNull();
    });

    it('still offers a way to start the tour after the offer was declined', async () => {
      toured();
      renderAt('/production/entities');
      fireEvent.click((await offer()).getByRole('button', { name: 'Not now' }));
      expect(menu().queryByRole('button', { name: 'Tour' })).toBeNull();
      fireEvent.click(topBar().getByRole('button', { name: 'Tour' }));
      expect(await at('Projections')).toMatchObject({ text: 'Each row is one projection.', progress: '1 of 4' });
      expect(location.pathname).toBe('/production/projections');
    });
  });

  describe('the steps', () => {
    async function start(url = '/production/projections') {
      toured();
      renderAt(url);
      fireEvent.click((await offer()).getByRole('button', { name: 'Start tour' }));
      return at('Projections');
    }

    it('opens the page of the first step and points at its target', async () => {
      await start('/production/entities');
      expect(location.pathname).toBe('/production/projections');
      await waitFor(() => expect(document.querySelector('.driver-active-element')).toBe(document.querySelector('table.index')));
    });

    it('moves to the next step on another page, once its target is there', async () => {
      await start();
      await press('Next');
      expect(await at('Change sets')).toMatchObject({ progress: '2 of 4' });
      expect(location.pathname).toBe('/production/projections/Parks/v1');
      expect(document.querySelector('.driver-active-element')).toBe(document.querySelector('.history'));
    });

    it('moves between steps on the same page without leaving it', async () => {
      await start();
      await press('Next');
      await at('Change sets');
      const entries = history.length;
      await press('Next');
      await at('Tabs');
      expect(history.length).toBe(entries);
      expect(document.querySelector('.driver-active-element')).toBe(document.querySelector('.tabstrip'));
    });

    it('goes back to the previous step and its page', async () => {
      await start();
      await press('Next');
      await at('Change sets');
      await press('Back');
      await at('Projections');
      expect(location.pathname).toBe('/production/projections');
    });

    it('shows a step with no target without pointing at anything', async () => {
      await start();
      for (const title of ['Change sets', 'Tabs', 'Entities']) {
        await press('Next');
        await at(title);
      }
      expect(location.pathname).toBe('/production/entities');
      expect(document.querySelector('.driver-active-element')?.id).toBe('driver-dummy-element');
    });

    it('ends after the last step and stays on its page', async () => {
      await start();
      for (const title of ['Change sets', 'Tabs', 'Entities']) {
        await press('Next');
        await at(title);
      }
      await press('Done');
      await waitFor(() => expect(document.querySelector('.driver-popover')).toBeNull());
      expect(location.pathname).toBe('/production/entities');
    });

    it('shows the words of a step as text, not as markup', async () => {
      await start();
      await press('Next');
      const { popover, text } = await at('Change sets');
      expect(text).toBe('Data is loaded in <b>change sets</b> & each has a date.');
      expect(popover.querySelector('.driver-popover-description b')).toBeNull();
    });

    it('closes on Escape without leaving the page, although Escape alone would', async () => {
      await start();
      await press('Next');
      await at('Change sets');
      fireEvent.keyDown(document.body, { key: 'Escape' });
      await waitFor(() => expect(document.querySelector('.driver-popover')).toBeNull());
      expect(location.pathname).toBe('/production/projections/Parks/v1');
      fireEvent.keyDown(document.body, { key: 'Escape' });
      await waitFor(() => expect(location.pathname).toBe('/production/projections'));
    });

    it('closes when the browser goes back', async () => {
      await start();
      await press('Next');
      await at('Change sets');
      fireEvent.popState(window);
      await waitFor(() => expect(document.querySelector('.driver-popover')).toBeNull());
    });

    it('starts again from the first step', async () => {
      await start();
      await press('Next');
      await at('Change sets');
      fireEvent.keyDown(document.body, { key: 'Escape' });
      await waitFor(() => expect(document.querySelector('.driver-popover')).toBeNull());
      fireEvent.click(topBar().getByRole('button', { name: 'Tour' }));
      expect(await at('Projections')).toMatchObject({ progress: '1 of 4' });
      expect(location.pathname).toBe('/production/projections');
    });
  });

  it('expands a collapsed menu when it starts, since its steps point at the menu', async () => {
    toured();
    localStorage.setItem('filby-ui:menu-collapsed', 'true');
    renderAt('/production/projections');
    expect(menu().queryByRole('navigation')).toBeNull();
    fireEvent.click((await offer()).getByRole('button', { name: 'Start tour' }));
    expect(await menu().findByRole('navigation', { name: 'Spaces' })).toBeTruthy();
    expect(menu().getByRole('button', { name: 'Collapse menu' })).toBeTruthy();
  });

  it('collapses and expands the menu when the browser refuses storage', async () => {
    toured();
    const refuse = () => {
      throw new Error('The operation is insecure');
    };
    const { getItem, setItem, removeItem } = Storage.prototype;
    Object.assign(Storage.prototype, { getItem: refuse, setItem: refuse, removeItem: refuse });
    try {
      renderAt('/production/projections');
      fireEvent.click(await menu().findByRole('button', { name: 'Collapse menu' }));
      fireEvent.click(await menu().findByRole('button', { name: 'Expand menu' }));
      expect(await menu().findByRole('navigation', { name: 'Spaces' })).toBeTruthy();
    } finally {
      Object.assign(Storage.prototype, { getItem, setItem, removeItem });
    }
  });

  it('works when the browser refuses storage', async () => {
    toured();
    const refuse = () => {
      throw new Error('The operation is insecure');
    };
    const getItem = Storage.prototype.getItem;
    const setItem = Storage.prototype.setItem;
    Storage.prototype.getItem = refuse;
    Storage.prototype.setItem = refuse;
    try {
      renderAt('/production/projections');
      fireEvent.click((await offer()).getByRole('button', { name: 'Not now' }));
      expect(screen.queryByRole('region', { name: 'Tour' })).toBeNull();
    } finally {
      Storage.prototype.getItem = getItem;
      Storage.prototype.setItem = setItem;
    }
  });
});
