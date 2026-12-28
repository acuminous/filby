import { fireEvent, screen, waitFor } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type Setup, applied, change, draft, menu, migration, open, pager, released, requests, serverBar, table, text, texts, titles } from './pipeline';

const AMBER = ['marker amber', 'A release is partially deployed'];
const NONE = [undefined, undefined];

const DEPLOYED = released(15, '2026-11-24T10:30:00.000Z', '2026-11-25T10:30:00.000Z');
const PARTIAL = released(16, '2026-12-05T11:20:00.000Z', '2026-12-06T08:10:00.000Z', { migrations: [migration(16), migration(20)] });
const OFFERED = change(17, '2026-12-08T16:40:00.000Z');
const NEWEST = change(18, '2026-12-09T14:05:00.000Z');
const AVAILABLE: Setup = { changes: [DEPLOYED, OFFERED, NEWEST], applied: { development: applied(15, 17, 18), staging: applied(15) } };

type Driver = Parameters<NonNullable<Setup['alter']>>[0];

function many(count: number, from: number) {
  return Array.from({ length: count }, (_, index) => change(from + index, new Date(Date.UTC(2026, 11, 1) + (from + index) * 3600000).toISOString()));
}

function icon(server: string) {
  const button = menu().getByRole('button', { name: new RegExp(`^${server}`) });
  return [button.querySelector('.icon .marker')?.className, button.querySelector('.sr-only')?.textContent ?? undefined];
}

function next() {
  return screen.getByRole('button', { name: 'Next page' }) as HTMLButtonElement;
}

function alerts() {
  return screen.queryAllByRole('alert').map(text);
}

async function refresh(sent: { path: string }[], server: string, route: string) {
  const count = () => requests(sent, server).filter((path) => path.startsWith(route)).length;
  const before = count();
  fireEvent.click(screen.getByRole('button', { name: /^Refresh/ }));
  await waitFor(() => expect(count()).toBeGreaterThan(before));
  await waitFor(() => expect((screen.getByRole('button', { name: /^Refresh/ }) as HTMLButtonElement).disabled).toBe(false));
}

function failing(broken: { listing?: string; releases?: boolean }) {
  return (driver: Driver) => {
    const listChanges = driver.listChanges.bind(driver);
    const listReleases = driver.listReleases.bind(driver);
    driver.listChanges = async (request) => {
      if (request.listing === broken.listing) throw new Error('The repository is not answering');
      return listChanges(request);
    };
    driver.listReleases = async (request) => {
      if (broken.releases) throw new Error('The repository is not answering');
      return listReleases(request);
    };
  };
}

describe('Reading what is on its way to a server, on the Releases page', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-12-11T10:00:00.000Z'), toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it('keeps the changes on the branch after a refresh when the drafts fill their last block exactly', async () => {
    const drafts = Array.from({ length: 5 }, (_, index) => draft(index + 1, `2026-12-11T09:0${index}:00.000Z`));
    const { sent } = await open({ changes: [change(15, '2026-11-24T10:30:00.000Z')], drafts, applied: { development: applied(15) }, url: '/parks-development/releases', user: 'ada', options: { pageSize: 5 } });
    expect(await titles()).toEqual(['Draft 5', 'Draft 4', 'Draft 3', 'Draft 2', 'Draft 1']);
    fireEvent.click(next());
    await waitFor(async () => expect(await titles()).toEqual(['Change 15']));
    expect(pager()).toBe('6–6 of 6');
    await refresh(sent, 'parks-development', 'drafts');
    expect(await titles()).toEqual(['Change 15']);
    expect(pager()).toBe('6–6 of 6');
    expect(requests(sent, 'parks-development').filter((path) => path.startsWith('drafts'))).toEqual(['drafts?page=1&size=5', 'drafts?page=1&size=5']);
  });

  it.each([
    ['the available changes', { listing: 'AVAILABLE' }, 'available'],
    ['the proposed release', { releases: true }, 'proposal'],
  ])('keeps the table and what it held, and shows the error beneath, when the driver fails to read %s on a refresh', async (_, fault, route) => {
    const broken: { listing?: string; releases?: boolean } = {};
    const { sent } = await open({ ...AVAILABLE, alter: failing(broken) });
    expect(await titles()).toEqual(['Change 18', 'Change 17', 'Change 15']);
    Object.assign(broken, fault);
    await refresh(sent, 'parks-staging', route);
    expect(await titles()).toEqual(['Change 18', 'Change 17', 'Change 15']);
    expect(texts(serverBar(), ':scope > span')).toEqual(['Staging', 'Migration level 15', 'Up to date']);
    expect(alerts()).toEqual(["Error 502 The driver '@filby/in-memory-driver' failed"]);
    broken.listing = undefined;
    broken.releases = undefined;
    await refresh(sent, 'parks-staging', route);
    expect(alerts()).toEqual([]);
    expect(await titles()).toEqual(['Change 18', 'Change 17', 'Change 15']);
  });

  it('lists the changes on the branch, with the error beneath, when the driver fails to read the available changes as the page opens', async () => {
    await open({ ...AVAILABLE, alter: failing({ listing: 'AVAILABLE' }) });
    expect(await titles()).toEqual(['Change 15']);
    expect(alerts()).toEqual(["Error 502 The driver '@filby/in-memory-driver' failed"]);
  });

  it('keeps the available changes it holds, and says why, when the driver refuses a later block of them', async () => {
    const expired = { on: false };
    const alter = (driver: Driver) => {
      const listChanges = driver.listChanges.bind(driver);
      driver.listChanges = async (request) => {
        if (expired.on && request.listing === 'AVAILABLE' && request.page.number > 1) return { ok: false, refusal: { reason: 'NOT_SIGNED_IN', message: 'Your session has expired' } } as never;
        return listChanges(request);
      };
    };
    const { sent } = await open({ changes: [DEPLOYED, ...many(8, 20)], applied: { development: applied(15), staging: applied(15) }, options: { pageSize: 5 }, alter });
    expect(await titles()).toEqual(['Change 27', 'Change 26', 'Change 25', 'Change 24', 'Change 23']);
    expired.on = true;
    fireEvent.click(next());
    await waitFor(() => expect(alerts()).toEqual(['Error Your session has expired']));
    expect(await titles()).toEqual(['Change 27', 'Change 26', 'Change 25', 'Change 24', 'Change 23']);
    expect(requests(sent, 'parks-staging').filter((path) => path.startsWith('available'))).toEqual(['available?page=1&size=5', 'available?page=2&size=5']);
    expired.on = false;
    fireEvent.click(next());
    await waitFor(async () => expect(await titles()).toEqual(['Change 22', 'Change 21', 'Change 20', 'Change 15']));
    expect(alerts()).toEqual([]);
  });

  it('keeps the available changes it holds, and says why, when the driver refuses a later block of them on a refresh', async () => {
    const expired = { on: false };
    const alter = (driver: Driver) => {
      const listChanges = driver.listChanges.bind(driver);
      driver.listChanges = async (request) => {
        if (expired.on && request.listing === 'AVAILABLE' && request.page.number > 1) return { ok: false, refusal: { reason: 'NOT_SIGNED_IN', message: 'Your session has expired' } } as never;
        return listChanges(request);
      };
    };
    const { sent } = await open({ changes: [DEPLOYED, ...many(8, 20)], applied: { development: applied(15), staging: applied(15) }, options: { pageSize: 5 }, alter });
    await table();
    fireEvent.click(next());
    await waitFor(() => expect(pager()).toBe('6–9 of 9'));
    expired.on = true;
    await refresh(sent, 'parks-staging', 'available?page=2');
    expect(pager()).toBe('6–9 of 9');
    expect(await titles()).toEqual(['Change 22', 'Change 21', 'Change 20', 'Change 15']);
    expect(alerts()).toEqual(['Error Your session has expired']);
  });

  describe('a first block that the driver refuses', () => {
    function refusing(route: 'AVAILABLE' | 'releases', reason: string) {
      return (driver: Driver) => {
        const listChanges = driver.listChanges.bind(driver);
        const listReleases = driver.listReleases.bind(driver);
        const refusal = { ok: false, refusal: { reason, message: 'The repository is archived' } } as never;
        driver.listChanges = async (request) => (request.listing === route ? refusal : listChanges(request));
        driver.listReleases = async (request) => (route === 'releases' ? refusal : listReleases(request));
      };
    }

    it.each([
      ['the available changes', 'AVAILABLE'],
      ['the proposed release', 'releases'],
    ] as [string, 'AVAILABLE' | 'releases'][])('lists the changes on the branch, and says why beneath, when the driver refuses %s for a reason other than who is asking', async (_, route) => {
      await open({ ...AVAILABLE, alter: refusing(route, 'OTHER') });
      await waitFor(() => expect(alerts()).toEqual(['Error The repository is archived']));
      expect(await titles()).toEqual(['Change 15']);
    });

    it.each([
      ['the available changes', 'AVAILABLE', 'NOT_SIGNED_IN'],
      ['the available changes', 'AVAILABLE', 'NOT_PERMITTED'],
      ['the proposed release', 'releases', 'NOT_SIGNED_IN'],
      ['the proposed release', 'releases', 'NOT_PERMITTED'],
    ] as [string, 'AVAILABLE' | 'releases', string][])('reads %s as none, and says nothing, when the driver refuses with %s %s', async (_, route, reason) => {
      const { sent } = await open({ ...AVAILABLE, alter: refusing(route, reason) });
      expect(await titles()).toEqual(route === 'AVAILABLE' ? ['Change 15'] : ['Change 18', 'Change 17', 'Change 15']);
      await waitFor(() => expect(requests(sent, 'parks-staging').some((path) => path.startsWith('proposal'))).toBe(true));
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(alerts()).toEqual([]);
    });
  });

  describe('whether the driver has more', () => {
    function short(driver: Driver) {
      const listChanges = driver.listChanges.bind(driver);
      driver.listChanges = async (request) => listChanges({ ...request, page: { ...request.page, size: 2 } });
    }

    it('goes on reading after a block that is not full when the driver says there are more', async () => {
      const { sent } = await open({ changes: many(4, 20), url: '/parks-development/releases', options: { pageSize: 5 }, alter: short });
      await waitFor(async () => expect(await titles()).toEqual(['Change 23', 'Change 22', 'Change 21', 'Change 20']));
      expect(pager()).toBe('1–4 of 4');
      expect(requests(sent, 'parks-development').filter((path) => path.startsWith('changes?'))).toContain('changes?page=2&size=5');
    });

    it('asks for no further block after a full one when the driver says there are no more', async () => {
      const { sent } = await open({ changes: many(5, 20), url: '/parks-development/releases', options: { pageSize: 5 } });
      expect(await titles()).toEqual(['Change 24', 'Change 23', 'Change 22', 'Change 21', 'Change 20']);
      await waitFor(() => expect(pager()).toBe('1–5 of 5'));
      expect(next().disabled).toBe(true);
      expect(requests(sent, 'parks-development').filter((path) => path.startsWith('changes?'))).toEqual(['changes?page=1&size=5']);
    });
  });

  it('stays on the page the user went to when the next block arrives after they left Releases', async () => {
    let held: (() => void) | undefined;
    const alter = (driver: Driver) => {
      const listChanges = driver.listChanges.bind(driver);
      driver.listChanges = async (request) => {
        if (request.listing === 'PRESENT' && request.page.number > 1) await new Promise<void>((resolve) => (held = resolve));
        return listChanges(request);
      };
    };
    await open({ changes: many(8, 20), applied: { development: applied(20) }, url: '/parks-development/releases', options: { pageSize: 5 }, alter });
    expect(await titles()).toEqual(['Change 27', 'Change 26', 'Change 25', 'Change 24', 'Change 23']);
    fireEvent.click(next());
    await waitFor(() => expect(held).toBeDefined());
    fireEvent.click(menu().getByRole('link', { name: /^Hooks/ }));
    await waitFor(() => expect(location.pathname).toBe('/parks-development/hooks'));
    held?.();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(`${location.pathname}${location.search}`).toBe('/parks-development/hooks');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Hooks');
  });

  it('has no row of tags under the title of a change that has none', async () => {
    await open({ changes: [change(15, '2026-11-24T10:30:00.000Z')], drafts: [draft(1, '2026-12-11T09:00:00.000Z')], applied: { development: applied(15) }, url: '/parks-development/releases', user: 'ada' });
    expect(await titles()).toEqual(['Draft 1', 'Change 15']);
    const cells = [...(await table()).querySelectorAll('td.change')].map((cell) => [...cell.children].map((child) => child.className));
    expect(cells).toEqual([['name'], ['name', 'tags', 'files']]);
  });

  it('asks the driver nothing while it retries a server that is not responding', async () => {
    const { sent, staging } = await open({ ...AVAILABLE, user: 'ada' });
    await table();
    const driver = () => requests(sent, 'parks-staging').filter((path) => !path.startsWith('admin/') && !path.startsWith('api/'));
    await waitFor(() => expect(driver().filter((path) => path.startsWith('waiting'))).toHaveLength(1));
    const before = driver();
    staging.down = 502;
    fireEvent.click(screen.getByRole('button', { name: /^Refresh/ }));
    await waitFor(() => expect(texts(serverBar(), ':scope > span')).toEqual(['Staging', 'Migration level 15', 'Not responding']));
    for (let retry = 0; retry < 3; retry++) {
      const { length } = staging.reads;
      await vi.advanceTimersByTimeAsync(10000);
      await waitFor(() => expect(staging.reads.length).toBeGreaterThan(length));
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    expect(driver()).toEqual(before);
  });

  it('brings the marker in the menu up to date when Next reads older changes', async () => {
    const merged = Array.from({ length: 5 }, (_, index) => released(30 + index, `2026-12-10T09:0${index}:00.000Z`, `2026-12-11T09:0${index}:00.000Z`, { migrations: [], changeTypes: ['CODE'] }));
    await open({ changes: [DEPLOYED, PARTIAL, ...merged], applied: { development: applied(15, 16, 20), staging: applied(15, 16) }, options: { pageSize: 5 } });
    expect(await titles()).toEqual(['Change 34', 'Change 33', 'Change 32', 'Change 31', 'Change 30']);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(icon('Staging')).toEqual(NONE);
    fireEvent.click(next());
    await waitFor(async () => expect(await titles()).toEqual(['Change 16', 'Change 15']));
    await waitFor(() => expect(icon('Staging')).toEqual(AMBER));
  });
});
