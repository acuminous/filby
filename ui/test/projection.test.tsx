import { cleanup, fireEvent, screen, waitFor, within } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type Model, type Routes, changeSet, delivery, hook, hookStatus, migration, pending, projection, serverRoutes, stubApi } from './fixtures';
import { applied, declaration, declarationRoutes } from './projectionFixtures';
import { renderAt } from './render';

const CHANGE_SETS = [
  applied({ id: 1, effective: '2020-01-01T00:00:00.000Z', description: '2020 Parks', lastModified: '2019-12-01T10:30:00.000Z', migration: migration('0002.parks-2020.yaml') }),
  applied({ id: 2, effective: '2021-01-01T00:00:00.000Z', description: '2021 Parks', lastModified: '2020-12-01T09:00:00.000Z', migration: migration('0003.parks-2021.yaml'), entityTag: 'ffff0000' }),
  applied({ id: 3, effective: '2022-01-01T00:00:00.000Z', description: '2022 Parks', lastModified: '2021-05-01T16:45:00.000Z', migration: migration('0004.parks-2022.yaml') }),
];

function production(model: Model = {}): Routes {
  return serverRoutes('production', { projections: [projection()], changeLogs: { 'Parks v1': CHANGE_SETS }, ...model });
}

function main() {
  return within(screen.getByRole('main'));
}

async function history() {
  const list = await main().findByRole('list');
  return within(list)
    .getAllByRole('listitem')
    .map((item) => ({
      when: item.querySelector('.when')?.textContent,
      what: item.querySelector('.what')?.textContent,
      meta: item.querySelector('.meta')?.textContent,
      state: item.className,
      current: item.querySelector('a')?.getAttribute('aria-current'),
      reissued: item.querySelector('.reissued')?.textContent,
    }));
}

function tab(label: string) {
  return within(screen.getByRole('navigation', { name: 'Projection' })).getByRole('link', { name: new RegExp(`^${label}`) });
}

function tabs() {
  return within(screen.getByRole('navigation', { name: 'Projection' }))
    .getAllByRole('link')
    .map((link) => ({
      label: link.firstChild?.textContent,
      count: link.querySelector('.count')?.textContent,
      warning: link.querySelector('[role=img]')?.getAttribute('aria-label') ?? undefined,
      href: link.getAttribute('href'),
      current: link.getAttribute('aria-current'),
    }));
}

describe('Projection', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2021-06-15T12:00:00.000Z'), toFake: ['Date'] });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  describe('the page', () => {
    it('has the name as its title, the version beside it, the description beneath and the trail above', async () => {
      stubApi(serverRoutes('production', { projections: [projection({ name: 'VAT Rates', description: 'The VAT rates that apply to models' })], changeLogs: { 'VAT Rates v1': CHANGE_SETS } }));
      renderAt('/production/projections/VAT%20Rates/v1');
      await history();
      expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('VAT Rates');
      expect(screen.getByRole('heading', { level: 1 }).nextElementSibling?.textContent).toBe('v1');
      expect(screen.getByText('The VAT rates that apply to models')).toBeTruthy();
      expect(screen.getByRole('navigation', { name: 'Breadcrumb' }).textContent).toBe('ExampleProductionProjectionsVAT Rates v1');
      expect(screen.queryByRole('navigation', { name: 'Version' })).toBeNull();
    });

    it('shows a single version as the switcher shows the selected one, with nothing to click', async () => {
      stubApi(serverRoutes('production', { projections: [projection({ name: 'VAT Rates' })], changeLogs: { 'VAT Rates v1': CHANGE_SETS } }));
      renderAt('/production/projections/VAT%20Rates/v1');
      await history();
      const lone = screen.getByRole('heading', { level: 1 }).nextElementSibling as HTMLElement;
      expect([lone.className, lone.innerHTML]).toEqual(['versions', '<span>v1</span>']);
      expect(screen.queryByRole('link', { name: 'v1' })).toBeNull();
    });

    it('offers each version beside the title when there are several, keeping the tab', async () => {
      stubApi(serverRoutes('production', { projections: [projection(), projection({ version: 2 }), projection({ version: 3, description: 'The third' }), projection({ name: 'Parks (Detailed)' })] }));
      renderAt('/production/projections/Parks/v3/hooks');
      const versions = await screen.findByRole('navigation', { name: 'Version' });
      expect(
        within(versions)
          .getAllByRole('link')
          .map((link) => [link.textContent, link.getAttribute('href'), link.getAttribute('aria-current')]),
      ).toEqual([
        ['v1', '/production/projections/Parks/v1/hooks', null],
        ['v2', '/production/projections/Parks/v2/hooks', null],
        ['v3', '/production/projections/Parks/v3/hooks', 'page'],
      ]);
      expect(screen.getByText('The third')).toBeTruthy();
      fireEvent.click(within(versions).getByRole('link', { name: 'v1' }));
      await waitFor(() => expect(location.pathname).toBe('/production/projections/Parks/v1/hooks'));
      expect(await screen.findByText('Holiday parks and their seasons')).toBeTruthy();
      expect(within(screen.getByRole('navigation', { name: 'Version' })).getByRole('link', { current: 'page' }).textContent).toBe('v1');
    });

    it('has Timeline, Design and Hooks tabs, opening on the timeline', async () => {
      stubApi(production({ hooks: [hook(), hook({ name: 'sns/parks', projection: { name: 'Parks', version: 1 } })] }));
      renderAt('/production/projections/Parks/v1');
      await history();
      await waitFor(() =>
        expect(tabs()).toEqual([
          { label: 'Timeline', count: '3', warning: undefined, href: '/production/projections/Parks/v1', current: 'page' },
          { label: 'Design', count: undefined, warning: undefined, href: '/production/projections/Parks/v1/design', current: null },
          { label: 'Hooks', count: '2', warning: undefined, href: '/production/projections/Parks/v1/hooks', current: null },
        ]),
      );
    });

    it('moves between the tabs without asking for the change sets again', async () => {
      const requests = stubApi({ ...production(), ...declarationRoutes('production', [declaration({ root: null, dependencies: [{ name: 'Park', version: 1 }] })]) });
      renderAt('/production/projections/Parks/v1');
      await history();
      fireEvent.click(tab('Design'));
      await waitFor(() => expect(location.pathname).toBe('/production/projections/Parks/v1/design'));
      expect(await main().findByRole('heading', { name: 'Dependencies' })).toBeTruthy();
      expect(screen.queryByText('2021 Parks')).toBeNull();
      expect(tabs().map(({ current }) => current)).toEqual([null, 'page', null]);
      fireEvent.click(tab('Hooks'));
      await waitFor(() => expect(location.pathname).toBe('/production/projections/Parks/v1/hooks'));
      expect(await main().findByText('No hooks')).toBeTruthy();
      fireEvent.click(tab('Timeline'));
      await waitFor(() => expect(location.pathname).toBe('/production/projections/Parks/v1'));
      expect((await history()).length).toBe(3);
      expect(requests.filter(({ pathname }) => pathname.endsWith('/change-sets'))).toHaveLength(1);
      expect(requests.filter(({ pathname }) => pathname === '/servers/production/admin/projections/Parks/v1')).toHaveLength(1);
    });

    it('has no JSON view', async () => {
      stubApi(production());
      renderAt('/production/projections/Parks/v1?view=json');
      expect((await history()).length).toBe(3);
      expect(screen.queryByRole('radio')).toBeNull();
      expect(screen.queryByLabelText('Response body')).toBeNull();
    });

    it('shows a 404 for a tab it does not have', async () => {
      const requests = stubApi(production());
      renderAt('/production/projections/Parks/v1/nonsense');
      expect((await screen.findByRole('alert')).textContent).toBe('Error 404 No screen for /production/projections/Parks/v1/nonsense');
      expect(requests.filter(({ pathname }) => pathname.endsWith('/change-sets'))).toEqual([]);
    });

    it('shows a 404 for a version that is not a version', async () => {
      stubApi(production());
      renderAt('/production/projections/Parks/latest');
      expect((await screen.findByRole('alert')).textContent).toBe('Error 404 No screen for /production/projections/Parks/latest');
    });

    it('goes up to the projections with Escape', async () => {
      stubApi(production());
      renderAt('/production/projections/Parks/v1/hooks');
      await main().findByText('No hooks');
      fireEvent.keyDown(window, { key: 'Escape' });
      await waitFor(() => expect(location.pathname).toBe('/production/projections'));
    });

    it('blurs an input with Escape instead of leaving', async () => {
      stubApi(production());
      renderAt('/production/projections/Parks/v1');
      await history();
      const input = screen.getByRole('searchbox');
      input.focus();
      fireEvent.keyDown(input, { key: 'Escape' });
      expect(document.activeElement).not.toBe(input);
      expect(location.pathname).toBe('/production/projections/Parks/v1');
    });
  });

  describe('Timeline', () => {
    it('lists the change sets newest first, marking the live one, with when each was applied and its file', async () => {
      const requests = stubApi(production());
      renderAt('/production/projections/Parks/v1');
      expect(await history()).toEqual([
        { when: 'Jan 1, 2022, 12:00 AM', what: '#32022 Parks', meta: 'applied May 1, 2021, 4:45 PM · 0004.parks-2022.yaml', state: 'future', current: null, reissued: undefined },
        { when: 'Jan 1, 2021, 12:00 AM', what: '#22021 Parkslive', meta: 'applied Dec 1, 2020, 9:00 AM · 0003.parks-2021.yaml', state: 'live', current: 'true', reissued: undefined },
        { when: 'Jan 1, 2020, 12:00 AM', what: '#12020 Parks', meta: 'applied Dec 1, 2019, 10:30 AM · 0002.parks-2020.yaml', state: '', current: null, reissued: undefined },
      ]);
      expect(requests.map(String)).toContain('http://localhost/servers/production/admin/projections/Parks/v1/change-sets');
      expect(requests.filter(({ pathname }) => pathname.endsWith('/changelog'))).toEqual([]);
    });

    it('requests the change sets of a projection whose name needs encoding', async () => {
      const requests = stubApi(serverRoutes('production', { projections: [projection({ name: 'VAT Rates' })], changeLogs: { 'VAT Rates v2': CHANGE_SETS } }));
      renderAt('/production/projections/VAT%20Rates/v2');
      expect((await history()).length).toBe(3);
      expect(requests.map(String)).toContain('http://localhost/servers/production/admin/projections/VAT%20Rates/v2/change-sets');
    });

    it('has no label on a future change set, no as of box and no entity tag', async () => {
      stubApi(production());
      renderAt('/production/projections/Parks/v1');
      await history();
      expect(screen.getByRole('main').textContent).not.toMatch(/not yet live|as of|change set \d|ffff0000|a1b2c3d4/i);
      expect(screen.queryByLabelText(/As of/)).toBeNull();
      expect(main().queryAllByRole('textbox')).toEqual([]);
    });

    it('links a file to the address Filby gives for it, in a new tab and outside the link to the change set', async () => {
      const url = 'https://github.com/acme/refdata/blob/4f2a9c1/migrations/0002%20parks%231.yaml';
      stubApi(production({ changeLogs: { 'Parks v1': [applied({ migration: migration('0002 parks#1.yaml', url) })] } }));
      renderAt('/production/projections/Parks/v1');
      await history();
      const link = main().getByRole('link', { name: '0002 parks#1.yaml' });
      expect(link.getAttribute('href')).toBe(url);
      expect(link.getAttribute('target')).toBe('_blank');
      expect(link.parentElement?.closest('a')).toBeNull();
    });

    it('shows a file name as text when Filby gives no address for it, beside a file that has one', async () => {
      const url = 'https://git.example.com/schema/tree/4f2a9c1/migrations/0003.parks-2021.yaml';
      const changeSets = CHANGE_SETS.slice(0, 2).map((changeSet) => (changeSet.id === 2 ? { ...changeSet, migration: migration('0003.parks-2021.yaml', url) } : changeSet));
      stubApi(production({ changeLogs: { 'Parks v1': changeSets } }));
      renderAt('/production/projections/Parks/v1');
      expect((await history()).map(({ meta }) => meta)).toEqual(['applied Dec 1, 2020, 9:00 AM · 0003.parks-2021.yaml', 'applied Dec 1, 2019, 10:30 AM · 0002.parks-2020.yaml']);
      const links = main().getAllByRole('link', { name: /\.yaml$/ });
      expect(links.map((link) => link.getAttribute('href'))).toEqual([url]);
    });

    it('shows a file name as text when the address Filby gives for it is not an http or https address', async () => {
      stubApi(production({ changeLogs: { 'Parks v1': [applied({ migration: migration('0002.parks-2020.yaml', 'javascript:alert(1)') })] } }));
      renderAt('/production/projections/Parks/v1');
      expect((await history()).map(({ meta }) => meta)).toEqual(['applied Dec 1, 2019, 10:30 AM · 0002.parks-2020.yaml']);
      expect(main().queryByRole('link', { name: /\.yaml$/ })).toBeNull();
    });

    it('links the same file on two servers to the address each server gives for it', async () => {
      const addresses = { production: 'https://github.com/acme/refdata/blob/4f2a9c1/migrations/0002.parks-2020.yaml', staging: 'https://git.example.com/refdata/tree/staging/migrations/0002.parks-2020.yaml' };
      const served = (id: 'production' | 'staging') => serverRoutes(id, { projections: [projection()], changeLogs: { 'Parks v1': [applied({ migration: migration('0002.parks-2020.yaml', addresses[id]) })] } });
      stubApi({ ...served('production'), ...served('staging') });
      renderAt('/production/projections/Parks/v1');
      await history();
      expect(main().getByRole('link', { name: '0002.parks-2020.yaml' }).getAttribute('href')).toBe(addresses.production);
      cleanup();
      renderAt('/staging/projections/Parks/v1');
      await history();
      expect(main().getByRole('link', { name: '0002.parks-2020.yaml' }).getAttribute('href')).toBe(addresses.staging);
    });

    it('shows no file for a change set whose migration is not known', async () => {
      const url = 'https://github.com/acme/refdata/blob/4f2a9c1/migrations/0003.parks-2021.yaml';
      stubApi(production({ changeLogs: { 'Parks v1': [changeSet({ id: 1 }), applied({ id: 2, effective: '2021-01-01T00:00:00.000Z', migration: migration('0003.parks-2021.yaml', url) })] } }));
      renderAt('/production/projections/Parks/v1');
      expect((await history()).map(({ meta }) => meta)).toEqual(['applied Dec 1, 2019, 10:30 AM · 0003.parks-2021.yaml', 'applied Dec 1, 2019, 10:30 AM']);
      expect(main().getAllByRole('link', { name: /\.yaml$/ })).toHaveLength(1);
    });

    it('shows an effective date as a date and time, with no text that waits for a pointer', async () => {
      stubApi(production());
      renderAt('/production/projections/Parks/v1');
      const effective = await screen.findByText('Jan 1, 2022, 12:00 AM');
      expect([effective.getAttribute('datetime'), effective.getAttribute('title')]).toEqual(['2022-01-01T00:00:00.000Z', null]);
      expect(effective.closest('.moment')).toBeNull();
    });

    it('opens the documents at a change set', async () => {
      stubApi(production());
      renderAt('/production/projections/Parks/v1');
      fireEvent.click(await screen.findByText('2021 Parks'));
      await waitFor(() => expect(location.pathname).toBe('/production/projections/Parks/v1/change-sets/2'));
    });

    it('says that a re-issue re-issues the earlier change set and links to the documents at it', async () => {
      stubApi(production({ changeLogs: { 'Parks v1': [applied({ id: 1 }), applied({ id: 4, effective: '2021-01-01T00:00:00.000Z', description: '2021 Parks', reissuedFrom: 2 })] } }));
      renderAt('/production/projections/Parks/v1');
      const items = await history();
      expect(items.map(({ reissued }) => reissued)).toEqual(['Re-issues change set 2', undefined]);
      expect(items.map(({ what }) => what)).toEqual(['#42021 Parkslive', '#12020 Parks']);
      const link = screen.getByRole('link', { name: 'change set 2' });
      expect(link.parentElement?.closest('a')).toBeNull();
      fireEvent.click(link);
      await waitFor(() => expect(location.pathname).toBe('/production/projections/Parks/v1/change-sets/2'));
    });

    it('marks no change set as live before the first takes effect', async () => {
      stubApi(production({ changeLogs: { 'Parks v1': [applied({ id: 1, effective: '2022-01-01T00:00:00.000Z' })] } }));
      renderAt('/production/projections/Parks/v1');
      expect(await history()).toMatchObject([{ what: '#12020 Parks', state: 'future', current: null }]);
    });

    it('does not wait for the declaration or the hooks', async () => {
      stubApi({ ...production(), '/servers/production/admin/projections/Parks/v1': { status: 500, body: { error: 'Database unavailable' } }, '/servers/production/admin/status': { status: 500, body: { error: 'Database unavailable' } } });
      renderAt('/production/projections/Parks/v1');
      expect((await history()).length).toBe(3);
      expect(screen.queryByRole('alert')).toBeNull();
    });

    it('shows the API error', async () => {
      stubApi({ ...production(), '/servers/production/admin/projections/Parks/v9/change-sets': { status: 404, body: { error: "Projection 'Parks v9' does not exist" } } });
      renderAt('/production/projections/Parks/v9');
      expect((await screen.findByRole('alert')).textContent).toBe("Error 404 Projection 'Parks v9' does not exist");
      expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Parks');
    });

    it('says when there are no change sets', async () => {
      stubApi(production({ changeLogs: {} }));
      renderAt('/production/projections/Parks/v1');
      expect(await screen.findByText('No change sets')).toBeTruthy();
      expect(tabs()[0]).toMatchObject({ label: 'Timeline', count: '0' });
    });
  });

  describe('the Hooks tab', () => {
    const PARKS = { name: 'Parks', version: 1 };
    const FAILING = hook({ name: 'sns/parks', projection: PARKS });

    it('shows a warning triangle in place of the number of hooks while one is failing', async () => {
      stubApi(production({ hooks: [hook(), FAILING], status: [hookStatus(hook()), hookStatus(FAILING, [delivery({ pending: [pending({ attempts: 2 })] })])] }));
      renderAt('/production/projections/Parks/v1');
      await history();
      await waitFor(() => expect(tabs()[2]).toEqual({ label: 'Hooks', count: undefined, warning: 'A hook needs attention', href: '/production/projections/Parks/v1/hooks', current: null }));
      expect(within(screen.getByRole('navigation', { name: 'Projection' })).getByRole('img').className).toBe('warning failing');
    });

    it('colours the triangle on the tab orange while the worst of its hooks is overdue', async () => {
      stubApi(production({ hooks: [hook(), FAILING], status: [hookStatus(hook()), hookStatus(FAILING, [delivery({ pending: [pending({ scheduledFor: '2021-06-15T11:50:00.000Z' })] })])] }));
      renderAt('/production/projections/Parks/v1');
      await history();
      await waitFor(() => expect(tabs()[2]).toMatchObject({ label: 'Hooks', count: undefined, warning: 'A hook needs attention' }));
      expect(within(screen.getByRole('navigation', { name: 'Projection' })).getByRole('img').className).toBe('warning overdue');
    });

    it('shows the number of hooks while a hook that covers every projection is failing for another projection only', async () => {
      const everywhere = hook();
      stubApi(production({ hooks: [everywhere], status: [hookStatus(everywhere, [delivery(), delivery({ projection: { name: 'VAT Rates', version: 1 }, pending: [pending({ attempts: 10, exhausted: true })] })])] }));
      renderAt('/production/projections/Parks/v1');
      await history();
      await waitFor(() => expect(tabs()[2]).toMatchObject({ label: 'Hooks', count: '1', warning: undefined }));
    });
  });
});
