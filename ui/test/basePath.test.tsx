import { fireEvent, screen, waitFor, within } from '@testing-library/preact';
import { describe, expect, it } from 'vitest';

import { SERVERS, changeSet, entity, mountUnder, park, projection, serverRoutes, stubApi } from './fixtures';
import { declaration, declarationRoutes } from './projectionFixtures';
import { renderAt } from './render';

function stub() {
  mountUnder('/filby/');
  return stubApi({
    '/filby/config.json': { body: { servers: SERVERS } },
    ...serverRoutes('production', { projections: [projection()], entities: [entity()], changeLogs: { 'Parks v1': [changeSet({ description: '2020 Parks' })] } }, '/filby'),
    ...declarationRoutes('production', [declaration()], '/filby'),
    '/filby/servers/production/api/projections/Parks/v1': { body: [park()] },
  });
}

describe('Under a base path', () => {
  it('requests every route and links every page under it', async () => {
    const requests = stub();
    renderAt('/filby/production/projections');
    const link = await within(screen.getByRole('main')).findByRole('link', { name: 'Parks v1' });
    expect(link.getAttribute('href')).toBe('/filby/production/projections/Parks/v1');
    const menu = within(screen.getByRole('complementary'));
    expect(menu.getAllByRole('link').map((item) => item.getAttribute('href'))).toEqual(['/filby/', '/filby/production/projections', '/filby/production/entities', '/filby/production/enums', '/filby/production/hooks']);
    expect(menu.getByRole('link', { current: 'page' }).getAttribute('href')).toBe('/filby/production/projections');
    fireEvent.click(link);
    await waitFor(() => expect(location.pathname).toBe('/filby/production/projections/Parks/v1'));
    const changeSetLink = (await screen.findByText('2020 Parks')).closest('a') as HTMLAnchorElement;
    expect(changeSetLink.getAttribute('href')).toBe('/filby/production/projections/Parks/v1/change-sets/1');
    expect(within(screen.getByRole('navigation', { name: 'Breadcrumb' })).getByRole('link', { name: 'Projections' }).getAttribute('href')).toBe('/filby/production/projections');
    fireEvent.click(changeSetLink);
    await waitFor(() => expect(location.pathname).toBe('/filby/production/projections/Parks/v1/change-sets/1'));
    await waitFor(() => expect(requests.map(({ pathname }) => pathname)).toContain('/filby/servers/production/api/projections/Parks/v1'));
    expect((await screen.findByRole('link', { name: 'JSON' })).getAttribute('href')).toBe('/filby/production/projections/Parks/v1/change-sets/1?fby_view=json');
    fireEvent.click(screen.getByRole('link', { name: 'JSON' }));
    expect(await screen.findByText(`${location.origin}/filby/servers/production/api/projections/Parks/v1?fby_change_set_id=1`)).toBeTruthy();
    expect(requests.map(({ pathname }) => pathname).filter((pathname) => !pathname.startsWith('/filby/'))).toEqual([]);
  });

  it("lists the first server's projections at the base path, with or without its closing slash", async () => {
    stub();
    for (const url of ['/filby', '/filby/']) {
      const { unmount } = renderAt(url);
      expect(await within(screen.getByRole('main')).findByRole('link', { name: 'Parks v1' })).toBeTruthy();
      expect(screen.getByRole('navigation', { name: 'Breadcrumb' }).textContent).toBe('Production');
      unmount();
    }
  });

  it('searches and opens a result under it', async () => {
    stub();
    renderAt('/filby/production/hooks');
    const box = screen.getByRole('searchbox');
    fireEvent.focus(box);
    fireEvent.input(box, { target: { value: 'park' } });
    const result = (await within(screen.getByRole('search')).findByText('Parks')).closest('a') as HTMLAnchorElement;
    expect(result.getAttribute('href')).toBe('/filby/production/projections/Parks/v1');
    fireEvent.click(result);
    await waitFor(() => expect(location.pathname).toBe('/filby/production/projections/Parks/v1'));
  });

  it('goes up with Escape to a page under it', async () => {
    stub();
    renderAt('/filby/production/projections/Parks/v1');
    await screen.findByText('2020 Parks');
    fireEvent.keyDown(window, { key: 'Escape' });
    await waitFor(() => expect(location.pathname).toBe('/filby/production/projections'));
  });

  it('shows a 404 for a server that is not in the list', async () => {
    stub();
    renderAt('/filby/nowhere/projections');
    expect((await screen.findByRole('alert')).textContent).toBe('Error 404 No screen for /filby/nowhere/projections');
  });
});
