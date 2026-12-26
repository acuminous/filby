import { fireEvent, screen, waitFor } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { formatDateTime } from '../src/format';
import { type Setup, applied, change, draft, open as launch, statuses as listed, menu, migration, released, requests, row as found, serverBar, table as shown, text, texts, titles } from './pipeline';

const CODE_WARNING = 'This change includes code not yet deployed to Development';
const MIGRATIONS_WARNING = 'This change includes migrations not yet deployed to Development';
const BOTH_WARNING = 'This change includes migrations and code not yet deployed to Development';
const CHANGE_ERROR = "Error retrieving this change's package version";
const DEVELOPMENT_ERROR = 'Error retrieving Development server package version';
const STAGING_ERROR = 'Error retrieving Staging server package version';

const WINTER = released(15, '2026-11-24T10:30:00.000Z', '2026-11-25T10:30:00.000Z', { packageVersion: '1.4.2' });
const PARKS = released(16, '2026-12-01T11:20:00.000Z', '2026-12-02T09:57:00.000Z', { packageVersion: '1.5.0', changeTypes: ['MIGRATIONS', 'CODE'] });
const HANDLER = released(17, '2026-12-03T10:05:00.000Z', '2026-12-04T10:05:00.000Z', { title: 'Fix the handler', packageVersion: '1.5.1', migrations: [], changeTypes: ['CODE'] });
const SEASON = change(18, '2026-12-08T16:40:00.000Z', { packageVersion: '1.5.1' });
const SEARCH = change(19, '2026-12-09T14:05:00.000Z', { title: 'Fix the search', packageVersion: '1.5.2', migrations: [], changeTypes: ['CODE'] });
const OFFERS = change(20, '2026-12-10T09:00:00.000Z', { packageVersion: '1.6.0', changeTypes: ['MIGRATIONS', 'CODE'] });

const PRESENT = [WINTER, PARKS, HANDLER];
const PIPELINE = [...PRESENT, SEASON, SEARCH, OFFERS];
const RUNNING: Setup = { changes: PRESENT, applied: { development: applied(15, 16), staging: applied(15, 16) }, versions: { development: ['1.5.1'], staging: ['1.5.1'] }, packageVersions: true };
const OFFERED: Setup = { changes: PIPELINE, applied: { development: applied(15, 16, 18), staging: applied(15, 16) }, versions: { development: ['1.5.2'], staging: ['1.5.1'] }, packageVersions: true };

let reading = { count: 0 };

async function open(setup: Setup) {
  const mine = { count: 0 };
  reading = mine;
  const opened = await launch(setup);
  const plain = globalThis.fetch;
  vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => {
    if (!String(input).includes('/package-versions')) return plain(input, init);
    mine.count++;
    try {
      return await plain(input, init);
    } finally {
      mine.count--;
    }
  });
  return opened;
}

async function versionsRead() {
  await waitFor(() => expect(reading.count).toBe(0));
  await new Promise((resolve) => setTimeout(resolve, 0));
}

async function table() {
  const found = await shown();
  await versionsRead();
  return found;
}

async function statuses() {
  await shown();
  await versionsRead();
  return listed();
}

async function row(title: string) {
  await table();
  return found(title);
}

function notices() {
  return [...document.querySelectorAll('table.releases tr.notices .notice')].map((each) => [text(each.closest('tr')?.previousElementSibling?.querySelector('.name')), text(each), each.className]);
}

function branches() {
  return texts(document.querySelector('.branches') as HTMLElement, ':scope > span');
}

function pageErrors() {
  return texts(document, '.page-header .version-error-row .notice.error');
}

function tags(found: Element) {
  return texts(found.querySelector('td.change') as HTMLElement, ':scope > .name, :scope > .level, :scope > .version');
}

function failing(...ids: string[]) {
  return (driver: { getPackageVersion?: (request: { change: string }) => Promise<unknown> }) => {
    const read = driver.getPackageVersion?.bind(driver);
    driver.getPackageVersion = async (request) => {
      if (ids.includes(request.change)) throw new Error('The repository is down');
      return read?.(request);
    };
  };
}

function gated() {
  let open = () => {};
  const gate = new Promise<void>((resolve) => {
    open = resolve;
  });
  const alter = (driver: { getPackageVersion?: (request: { change: string }) => Promise<unknown> }) => {
    const read = driver.getPackageVersion?.bind(driver);
    driver.getPackageVersion = async (request) => {
      await gate;
      return read?.(request);
    };
  };
  return { alter: alter as never, open };
}

async function refresh() {
  const button = screen.getByRole('button', { name: 'Refresh' }) as HTMLButtonElement;
  await waitFor(() => expect(button.disabled).toBe(false));
  fireEvent.click(button);
  await waitFor(() => expect(button.disabled).toBe(true));
  await waitFor(() => expect(button.disabled).toBe(false));
  await versionsRead();
}

describe('Package versions on the Releases page', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-12-11T10:00:00.000Z'), toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe('the tag beside a change', () => {
    it('follows the migration level of a change on the branch, and follows the title of a change that adds no migrations', async () => {
      await open(RUNNING);
      expect(tags(await row('Change 16'))).toEqual(['Change 16', 'Migration level 16', 'Package version 1.5.0']);
      expect(tags(await row('Fix the handler'))).toEqual(['Fix the handler', 'Package version 1.5.1']);
    });

    it('is on every available change that includes code, and not on one with migrations only', async () => {
      await open(OFFERED);
      expect((await Promise.all(['Change 20', 'Fix the search', 'Change 18'].map(row))).map(tags)).toEqual([
        ['Change 20', 'Migration level 20', 'Package version 1.6.0'],
        ['Fix the search', 'Package version 1.5.2'],
        ['Change 18', 'Migration level 18'],
      ]);
    });

    it('holds a package icon before the version, as the tag for the version of the server does', async () => {
      await open(RUNNING);
      const tag = (await row('Change 16')).querySelector('.version') as HTMLElement;
      const running = serverBar().querySelector('.version') as HTMLElement;
      expect(tag.querySelector('svg')?.getAttribute('class')).toBe(running.querySelector('svg')?.getAttribute('class'));
      expect([tag.firstElementChild?.tagName, tag.className, running.className]).toEqual(['svg', 'version', 'version']);
    });

    it('is not on a draft', async () => {
      await open({ ...RUNNING, drafts: [draft(1, '2026-12-08T13:10:00.000Z', { packageVersion: '1.7.0' } as never)], url: '/development/releases', user: 'ada' });
      expect(tags(await row('Draft 1'))).toEqual(['Draft 1']);
      expect(tags(await row('Change 16'))).toEqual(['Change 16', 'Migration level 16', 'Package version 1.5.0']);
      expect(notices()).toEqual([]);
    });

    it('is read once for each change, with a request for each, and not again on a refresh', async () => {
      const { sent } = await open(OFFERED);
      await table();
      const read = () => requests(sent, 'staging').filter((path) => path.startsWith('package-versions'));
      expect(read().sort()).toEqual(['package-versions?change=change-15', 'package-versions?change=change-16', 'package-versions?change=change-17', 'package-versions?change=change-18', 'package-versions?change=change-19', 'package-versions?change=change-20']);
      await refresh();
      expect(read()).toHaveLength(6);
    });

    it('is read for the older changes that the reader pages to', async () => {
      const older = Array.from({ length: 12 }, (_, index) => change(index + 1, new Date(Date.UTC(2026, 10, 1) + index * 3600000).toISOString(), { packageVersion: `1.0.${index}`, changeTypes: ['MIGRATIONS' as const, 'CODE' as const] }));
      const { sent } = await open({ changes: older, applied: { development: [] }, versions: { development: ['1.0.0'] }, url: '/development/releases', packageVersions: true });
      await table();
      fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
      await waitFor(async () => expect(await titles()).toContain('Change 7'));
      fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
      await waitFor(async () => expect(await titles()).toEqual(['Change 2', 'Change 1']));
      expect(tags(await row('Change 1'))).toEqual(['Change 1', 'Migration level 1', 'Package version 1.0.0']);
      expect(requests(sent, 'development').filter((path) => path.startsWith('package-versions')).map((path) => path.split('change=').length - 1)).toEqual(Array.from({ length: 12 }, () => 1));
    });
  });

  describe('the line of branches', () => {
    it('shows the package version of the newest change on the branch of the server, after the migration level of the branch', async () => {
      await open(OFFERED);
      await table();
      expect(branches()).toEqual(['main', 'staging', 'Migration level 16', 'Package version 1.5.1']);
      expect(texts(serverBar(), ':scope > span')).toEqual(['Staging', 'Migration level 16', 'Package version 1.5.1', 'Up to date']);
    });

    it('shows the version of the branch beside a server that runs an older one', async () => {
      await open({ ...RUNNING, versions: { development: ['1.5.1'], staging: ['1.4.2', '1.5.0'] } });
      await table();
      expect(branches()).toEqual(['main', 'staging', 'Migration level 16', 'Package version 1.5.1']);
      expect(texts(serverBar(), ':scope > span')).toEqual(['Staging', 'Migration level 16', 'Package version 1.4.2 – 1.5.0', '2 changes pending']);
    });

    it('shows no package version when the version of the newest change could not be read', async () => {
      await open({ ...RUNNING, alter: failing('change-17') as never });
      await table();
      expect(branches()).toEqual(['main', 'staging', 'Migration level 16']);
    });
  });

  describe('the status of a change that includes code', () => {
    it('is Awaiting deployment for a code only change until the server runs its package version, and Deployed after', async () => {
      const { staging } = await open({ ...RUNNING, versions: { development: ['1.5.1'], staging: ['1.5.0'] } });
      expect((await statuses())[0]).toEqual(['Fix the handler', 'Awaiting deployment', `Released by Ben Hughes, approved by Ada Okafor 7 days ago · ${formatDateTime('2026-12-04T10:05:00.000Z')}`]);
      expect(texts(serverBar(), ':scope > span')).toEqual(['Staging', 'Migration level 16', 'Package version 1.5.0', '1 change pending']);
      staging.versions = ['1.5.1'];
      await refresh();
      expect((await statuses())[0]).toEqual(['Fix the handler', 'Deployed', `Released by Ben Hughes, approved by Ada Okafor 7 days ago · ${formatDateTime('2026-12-04T10:05:00.000Z')}`]);
      expect(texts(serverBar(), ':scope > span')).toEqual(['Staging', 'Migration level 16', 'Package version 1.5.1', 'Up to date']);
      expect((await row('Fix the handler')).querySelector('td.standing > div')?.className).toBe('settled');
    });

    it('says when a deployed code only change was merged, on a server that no release carried it to', async () => {
      await open({ ...RUNNING, url: '/development/releases' });
      expect((await statuses())[0]).toEqual(['Fix the handler', 'Deployed', `Merged 8 days ago · ${formatDateTime('2026-12-03T10:05:00.000Z')}`]);
      expect((await statuses())[1]).toEqual(['Change 16', 'Deployed', `1 day ago · ${formatDateTime('2026-12-10T08:00:00.000Z')}`]);
    });

    it('compares with the lowest version when the instances of the server differ', async () => {
      await open({ ...RUNNING, versions: { development: ['1.5.1'], staging: ['1.5.1', '1.5.0', null] } });
      expect((await statuses())[0]?.slice(0, 2)).toEqual(['Fix the handler', 'Awaiting deployment']);
    });

    it('is Awaiting deployment for a change with migrations and code whose migrations are applied, until the server runs its package version', async () => {
      const { staging } = await open({ ...RUNNING, versions: { development: ['1.5.1'], staging: ['1.4.2'] } });
      expect((await statuses()).map(([title, status]) => [title, status])).toEqual([
        ['Fix the handler', 'Awaiting deployment'],
        ['Change 16', 'Awaiting deployment'],
        ['Change 15', 'Deployed'],
      ]);
      expect(text(serverBar().querySelector('.pending'))).toBe('2 changes pending');
      staging.versions = ['1.5.0'];
      await refresh();
      expect((await statuses()).map(([title, status]) => [title, status])).toEqual([
        ['Fix the handler', 'Awaiting deployment'],
        ['Change 16', 'Deployed'],
      ]);
    });

    it('is Awaiting deployment for a change with migrations and code while none of its migrations are applied, whatever the server runs', async () => {
      await open({ ...RUNNING, applied: { staging: applied(15) } });
      expect((await statuses()).map(([title, status]) => [title, status])).toEqual([
        ['Fix the handler', 'Deployed'],
        ['Change 16', 'Awaiting deployment'],
        ['Change 15', 'Deployed'],
      ]);
    });

    it('keeps Partially deployed for migrations that are partly applied', async () => {
      const both = released(16, '2026-12-01T11:20:00.000Z', '2026-12-02T09:57:00.000Z', { packageVersion: '1.5.0', changeTypes: ['MIGRATIONS', 'CODE'], migrations: [migration(16), migration(17)] });
      await open({ ...RUNNING, changes: [WINTER, both] });
      expect((await statuses())[0]?.slice(0, 2)).toEqual(['Change 16', 'Partially deployed']);
    });

    it.each([
      ['no instance reports a version', { versions: { staging: [] } }, []],
      ['the server has no route for its instances', { down: 404 }, []],
      ['the version of the server has not been retrieved since the page opened', { instances: { staging: 500 } }, [STAGING_ERROR]],
    ] as [string, { versions?: Setup['versions']; down?: number; instances?: Setup['instances'] }, string[]][])('falls back to Merged and to the migrations alone while %s', async (_, { versions, down, instances }, errors) => {
      const { staging } = await open({ ...RUNNING, versions: versions ?? RUNNING.versions, instances });
      await table();
      if (down) {
        staging.instances = down;
        await refresh();
      }
      expect((await statuses()).map(([title, status]) => [title, status])).toEqual([
        ['Fix the handler', 'Merged'],
        ['Change 16', 'Deployed'],
      ]);
      expect(tags(await row('Fix the handler'))).toEqual(['Fix the handler', 'Package version 1.5.1']);
      expect(pageErrors()).toEqual(errors);
      expect(text(serverBar().querySelector('.pending'))).toBe('Up to date');
    });

    it('keeps the statuses it last confirmed while the server is not responding', async () => {
      const { staging } = await open({ ...RUNNING, versions: { development: ['1.5.1'], staging: ['1.5.0'] } });
      expect((await statuses())[0]?.slice(0, 2)).toEqual(['Fix the handler', 'Awaiting deployment']);
      staging.instances = 503;
      staging.down = 503;
      await refresh();
      expect((await statuses())[0]?.slice(0, 2)).toEqual(['Fix the handler', 'Awaiting deployment']);
      expect(texts(serverBar(), ':scope > span')).toEqual(['Staging', 'Migration level 16', 'Package version 1.5.0', 'Not responding']);
      expect(pageErrors()).toEqual([]);
    });

    it('blocks the available changes while a code only change on the branch is awaiting deployment', async () => {
      await open({ ...OFFERED, versions: { development: ['1.6.0'], staging: ['1.5.0'] }, applied: { development: applied(15, 16, 18, 20), staging: applied(15, 16) } });
      expect((await statuses()).map(([title, status]) => [title, status])).toEqual([
        ['Change 20', 'Blocked by deployment'],
        ['Fix the search', 'Blocked by deployment'],
        ['Change 18', 'Blocked by deployment'],
        ['Fix the handler', 'Awaiting deployment'],
        ['Change 16', 'Deployed'],
      ]);
    });
  });

  describe('the warning on an available change', () => {
    it('says code, migrations, or migrations and code, on the changes that hold what the upstream server lacks', async () => {
      await open({ ...OFFERED, versions: { development: ['1.5.1'], staging: ['1.5.1'] }, applied: { development: applied(15, 16, 18), staging: applied(15, 16) } });
      await table();
      expect(notices()).toEqual([
        ['Change 20', BOTH_WARNING, 'notice warning'],
        ['Fix the search', CODE_WARNING, 'notice warning'],
      ]);
      expect((await row('Change 20')).className).toBe('warned');
      expect((await row('Change 18')).className).toBe('');
    });

    it('is about migrations alone on a change whose code the upstream server runs', async () => {
      await open({ ...OFFERED, versions: { development: ['1.6.0'], staging: ['1.5.1'] }, applied: { development: applied(15, 16), staging: applied(15, 16) } });
      await table();
      expect(notices()).toEqual([
        ['Change 20', MIGRATIONS_WARNING, 'notice warning'],
        ['Change 18', MIGRATIONS_WARNING, 'notice warning'],
      ]);
    });

    it('is not shown for a change with the version the upstream server runs', async () => {
      await open({ ...OFFERED, applied: { development: applied(15, 16, 18, 20), staging: applied(15, 16) } });
      await table();
      expect(notices()).toEqual([['Change 20', CODE_WARNING, 'notice warning']]);
    });

    it('says the code may not be deployed when a change has the version the upstream server runs and so has the change before it', async () => {
      const shared = [...PRESENT, { ...SEASON, packageVersion: '1.5.2' }, SEARCH, OFFERS];
      await open({ ...OFFERED, changes: shared, applied: { development: applied(15, 16, 18, 20), staging: applied(15, 16) } });
      await table();
      expect(notices()).toEqual([
        ['Change 20', CODE_WARNING, 'notice warning'],
        ['Fix the search', 'This change includes code that may not be deployed to Development', 'notice warning'],
      ]);
    });

    it('compares with the lowest version that the instances of the upstream server report', async () => {
      await open({ ...OFFERED, versions: { development: ['1.6.0', '1.5.1', null], staging: ['1.5.1'] }, applied: { development: applied(15, 16, 18, 20), staging: applied(15, 16) } });
      await table();
      expect(notices().map(([title, sentence]) => [title, sentence])).toEqual([
        ['Change 20', CODE_WARNING],
        ['Fix the search', CODE_WARNING],
      ]);
    });

    it('goes once the upstream server runs the version', async () => {
      const { development } = await open({ ...OFFERED, applied: { development: applied(15, 16, 18, 20), staging: applied(15, 16) } });
      await table();
      expect(notices()).toHaveLength(1);
      development.versions = ['1.6.0'];
      await refresh();
      expect(notices()).toEqual([]);
    });

    it.each([
      ['no instance of the upstream server reports a version', { versions: [] }],
      ['the upstream server has no route for its instances', { instances: 404 }],
    ] as [string, { versions?: (string | null)[]; instances?: 404 }][])('is not shown for code, and neither is an error, while %s', async (_, { versions, instances }) => {
      const opened = await open({ ...OFFERED, versions: { development: versions ?? ['1.5.1'], staging: ['1.5.1'] }, applied: { development: applied(15, 16), staging: applied(15, 16) } });
      await table();
      if (instances) {
        opened.development.instances = instances;
        await refresh();
      }
      expect(notices().map(([title, sentence]) => [title, sentence])).toEqual([
        ['Change 20', MIGRATIONS_WARNING],
        ['Change 18', MIGRATIONS_WARNING],
      ]);
      expect(pageErrors()).toEqual([]);
    });
  });

  describe('the error for a server', () => {
    it.each([500, 503, 'no connection'] as const)('names the upstream server once, under the line of branches, and hides the warnings about code, when its instances answer %s', async (instances) => {
      const { development } = await open({ ...OFFERED, versions: { development: ['1.5.1'], staging: ['1.5.1'] }, applied: { development: applied(15, 16), staging: applied(15, 16) } });
      await table();
      expect(notices().map(([, sentence]) => sentence)).toEqual([BOTH_WARNING, CODE_WARNING, MIGRATIONS_WARNING]);
      development.instances = instances;
      await refresh();
      expect(pageErrors()).toEqual([DEVELOPMENT_ERROR]);
      expect(notices().map(([title, sentence]) => [title, sentence])).toEqual([
        ['Change 20', MIGRATIONS_WARNING],
        ['Change 18', MIGRATIONS_WARNING],
      ]);
      expect(document.querySelector('.version-error-row')?.previousElementSibling?.className).toBe('aside refresh');
      development.instances = undefined;
      await refresh();
      expect(pageErrors()).toEqual([]);
      expect(notices()).toHaveLength(3);
    });

    it('shows the error for the upstream server and the error for the server itself together, one to a row', async () => {
      const { development, staging } = await open(OFFERED);
      await table();
      development.instances = 500;
      staging.instances = 500;
      await refresh();
      expect(pageErrors()).toEqual([DEVELOPMENT_ERROR, STAGING_ERROR]);
      expect(document.querySelectorAll('.version-error-row')).toHaveLength(1);
      expect(texts(serverBar(), ':scope > span')).toEqual(['Staging', 'Migration level 16', 'Package version 1.5.1', 'Up to date']);
    });

    it('keeps the statuses, the count and the blocking that came from the version it last read, while the version of the server cannot be read', async () => {
      const { staging } = await open({ ...OFFERED, versions: { development: ['1.5.2'], staging: ['1.5.0'] } });
      const before = (await statuses()).map(([title, status]) => [title, status]);
      expect(before).toEqual([
        ['Change 20', 'Blocked by deployment'],
        ['Fix the search', 'Blocked by deployment'],
        ['Change 18', 'Blocked by deployment'],
        ['Fix the handler', 'Awaiting deployment'],
        ['Change 16', 'Deployed'],
      ]);
      staging.instances = 500;
      await refresh();
      expect(pageErrors()).toEqual([STAGING_ERROR]);
      expect((await statuses()).map(([title, status]) => [title, status])).toEqual(before);
      expect(texts(serverBar(), ':scope > span')).toEqual(['Staging', 'Migration level 16', 'Package version 1.5.0', '1 change pending']);
    });

    it('is not shown for the upstream server on the page of a server that has none', async () => {
      const { development } = await open({ ...RUNNING, url: '/development/releases' });
      await table();
      development.instances = 500;
      await refresh();
      expect(pageErrors()).toEqual(['Error retrieving Development server package version']);
    });
  });

  describe('the error for a change', () => {
    it('is under a change whose package version the driver could not read, which then has no version tag, whether the change is available or on the branch', async () => {
      await open({ ...OFFERED, alter: failing('change-19', 'change-16') as never, applied: { development: applied(15, 16, 18, 20), staging: applied(15, 16) }, versions: { development: ['1.6.0'], staging: ['1.5.1'] } });
      await table();
      expect(notices()).toEqual([
        ['Fix the search', CHANGE_ERROR, 'notice error'],
        ['Change 16', CHANGE_ERROR, 'notice error'],
      ]);
      expect(tags(await row('Fix the search'))).toEqual(['Fix the search']);
      expect(tags(await row('Change 16'))).toEqual(['Change 16', 'Migration level 16']);
      expect(tags(await row('Change 18'))).toEqual(['Change 18', 'Migration level 18']);
      expect(pageErrors()).toEqual([]);
    });

    it('is under a change whose package version the driver refuses to give', async () => {
      const alter = (driver: { getPackageVersion?: (request: { change: string }) => Promise<unknown> }) => {
        const read = driver.getPackageVersion?.bind(driver);
        driver.getPackageVersion = async (request) => (request.change === 'change-16' ? { ok: false, refusal: { reason: 'NOT_FOUND', message: 'No package.json' } } : read?.(request));
      };
      await open({ ...RUNNING, alter: alter as never });
      await table();
      expect(notices()).toEqual([['Change 16', CHANGE_ERROR, 'notice error']]);
    });

    it('follows a warning about the migrations of the same change', async () => {
      await open({ ...OFFERED, alter: failing('change-20') as never, applied: { development: applied(15, 16, 18), staging: applied(15, 16) } });
      await table();
      expect(notices()).toEqual([
        ['Change 20', MIGRATIONS_WARNING, 'notice warning'],
        ['Change 20', CHANGE_ERROR, 'notice error'],
      ]);
    });

    it('leaves the status of the change as it would be without package versions', async () => {
      await open({ ...RUNNING, alter: failing('change-17') as never, versions: { development: ['1.5.1'], staging: ['1.5.0'] } });
      expect((await statuses())[0]?.slice(0, 2)).toEqual(['Fix the handler', 'Merged']);
    });

    it('is under every change that was asked for when the request itself fails', async () => {
      await open(RUNNING);
      const plain = globalThis.fetch;
      vi.stubGlobal('fetch', async (input: string | URL, init?: RequestInit) => (String(input).includes('/package-versions') ? new Response(JSON.stringify({ error: 'The driver failed' }), { status: 502 }) : plain(input, init)));
      await table();
      expect(notices().map(([title, sentence]) => [title, sentence])).toEqual([
        ['Fix the handler', CHANGE_ERROR],
        ['Change 16', CHANGE_ERROR],
      ]);
    });

    it('leaves the list ending where it would without package versions, with its count, when no version could be read', async () => {
      await open({ ...OFFERED, alter: failing('change-15', 'change-16', 'change-17', 'change-18', 'change-19', 'change-20') as never });
      expect((await statuses()).map(([title, status]) => [title, status])).toEqual([
        ['Change 20', 'Available'],
        ['Fix the search', 'Available'],
        ['Change 18', 'Available'],
        ['Fix the handler', 'Merged'],
        ['Change 16', 'Deployed'],
      ]);
      expect(texts(serverBar(), ':scope > span')).toEqual(['Staging', 'Migration level 16', 'Package version 1.5.1']);
    });

    it('goes when a later refresh reads the version, which asks only for the changes that have none', async () => {
      let down = true;
      const alter = (driver: { getPackageVersion?: (request: { change: string }) => Promise<unknown> }) => {
        const read = driver.getPackageVersion?.bind(driver);
        driver.getPackageVersion = async (request) => {
          if (down && request.change === 'change-16') throw new Error('The repository is down');
          return read?.(request);
        };
      };
      const { sent } = await open({ ...RUNNING, alter: alter as never });
      await table();
      expect(notices()).toHaveLength(1);
      down = false;
      await refresh();
      expect(notices()).toEqual([]);
      expect(tags(await row('Change 16'))).toEqual(['Change 16', 'Migration level 16', 'Package version 1.5.0']);
      expect(requests(sent, 'staging').filter((path) => path.startsWith('package-versions'))).toEqual(['package-versions?change=change-17', 'package-versions?change=change-16', 'package-versions?change=change-15', 'package-versions?change=change-16']);
    });
  });

  describe('while the package versions are being read', () => {
    it('lists the changes with no version tag and no error, with the statuses they have without package versions, and adds the versions when they arrive', async () => {
      const { alter, open: release } = gated();
      await open({ ...OFFERED, versions: { development: ['1.5.2'], staging: ['1.5.0'] }, alter });
      expect((await listed()).map(([title, status]) => [title, status])).toEqual([
        ['Change 20', 'Available'],
        ['Fix the search', 'Available'],
        ['Change 18', 'Available'],
        ['Fix the handler', 'Merged'],
        ['Change 16', 'Deployed'],
      ]);
      expect(tags(await found('Change 16'))).toEqual(['Change 16', 'Migration level 16']);
      expect(notices()).toEqual([['Change 20', MIGRATIONS_WARNING, 'notice warning']]);
      expect(branches()).toEqual(['main', 'staging', 'Migration level 16']);
      release();
      await waitFor(async () => expect(tags(await found('Change 16'))).toEqual(['Change 16', 'Migration level 16', 'Package version 1.5.0']));
      expect((await statuses()).map(([title, status]) => [title, status]).slice(3)).toEqual([
        ['Fix the handler', 'Awaiting deployment'],
        ['Change 16', 'Deployed'],
      ]);
      expect(notices()).toEqual([['Change 20', BOTH_WARNING, 'notice warning']]);
    });

    it('asks once for a change whose version is still being read when the page is refreshed', async () => {
      const { alter, open: release } = gated();
      const { sent } = await open({ ...RUNNING, alter });
      await shown();
      const button = screen.getByRole('button', { name: 'Refresh' }) as HTMLButtonElement;
      await waitFor(() => expect(button.disabled).toBe(false));
      fireEvent.click(button);
      await waitFor(() => expect(button.disabled).toBe(true));
      await waitFor(() => expect(button.disabled).toBe(false));
      release();
      await waitFor(async () => expect(tags(await found('Change 16'))).toContain('Package version 1.5.0'));
      expect(requests(sent, 'staging').filter((path) => path.startsWith('package-versions'))).toHaveLength(3);
    });

    it('keeps the versions that arrive while a refresh is reading the branch', async () => {
      let release = () => {};
      const gate = new Promise<void>((resolve) => {
        release = resolve;
      });
      let lists = 0;
      const { alter, open: versions } = gated();
      let armed = false;
      const slow = (driver: { listChanges: (request: { listing: string; server: string }) => Promise<unknown> }) => {
        (alter as unknown as (driver: unknown) => void)(driver);
        const list = driver.listChanges.bind(driver);
        driver.listChanges = async (request) => {
          if (armed && request.listing === 'PRESENT' && request.server === 'staging' && ++lists) await gate;
          return list(request);
        };
      };
      const { sent } = await open({ ...RUNNING, versions: { development: ['1.5.1'], staging: ['1.5.0'] }, alter: slow as never });
      await shown();
      const button = screen.getByRole('button', { name: 'Refresh' }) as HTMLButtonElement;
      await waitFor(() => expect(button.disabled).toBe(false));
      armed = true;
      fireEvent.click(button);
      for (let tries = 0; tries < 200 && lists < 1; tries++) await new Promise((resolve) => setTimeout(resolve, 5));
      expect(lists).toBe(1);
      versions();
      await waitFor(async () => expect(tags(await found('Fix the handler'))).toEqual(['Fix the handler', 'Package version 1.5.1']));
      release();
      await waitFor(() => expect(button.disabled).toBe(false));
      await versionsRead();
      expect(tags(await found('Fix the handler'))).toEqual(['Fix the handler', 'Package version 1.5.1']);
      expect((await listed())[0]?.slice(0, 2)).toEqual(['Fix the handler', 'Awaiting deployment']);
      expect(requests(sent, 'staging').filter((path) => path.startsWith('package-versions'))).toHaveLength(3);
    });

    it('shows no count, and never Up to date, while a change that includes code has no version yet, and the count once it has', async () => {
      const { alter, open: release } = gated();
      await open({ ...RUNNING, alter });
      await shown();
      expect(text(serverBar().querySelector('.pending'))).toBeUndefined();
      release();
      await waitFor(() => expect(text(serverBar().querySelector('.pending'))).toBe('Up to date'));
    });

    it('shows a count that is a minimum while a change that includes code has no version yet', async () => {
      const { alter, open: release } = gated();
      const pending = change(18, '2026-12-08T16:40:00.000Z', { packageVersion: '1.5.2', since: { development: '2026-12-08T16:40:00.000Z', staging: '2026-12-09T16:40:00.000Z' }, releasedBy: { staging: { proposer: 'ben', approver: 'ada' } } });
      await open({ ...RUNNING, changes: [...PRESENT, pending], alter });
      await shown();
      expect(text(serverBar().querySelector('.pending'))).toBe('1+ changes pending');
      release();
      await waitFor(() => expect(text(serverBar().querySelector('.pending'))).toBe('1 change pending'));
    });
  });

  describe('with a driver that does not read package versions', () => {
    it('shows no version tag, no warning about code and no error, and leaves a code only change Merged', async () => {
      const { sent, development } = await open({ ...OFFERED, packageVersions: false, versions: { development: ['1.5.1'], staging: ['1.5.0'] }, applied: { development: applied(15, 16), staging: applied(15, 16) } });
      await table();
      expect(document.querySelectorAll('table.releases .version, .branches .version')).toHaveLength(0);
      expect(notices().map(([title, sentence]) => [title, sentence])).toEqual([
        ['Change 20', MIGRATIONS_WARNING],
        ['Change 18', MIGRATIONS_WARNING],
      ]);
      expect((await statuses()).at(-2)?.slice(0, 2)).toEqual(['Fix the handler', 'Merged']);
      expect(texts(serverBar(), ':scope > span')).toEqual(['Staging', 'Migration level 16', 'Package version 1.5.0', 'Up to date']);
      development.instances = 500;
      await refresh();
      expect(pageErrors()).toEqual([]);
      expect(requests(sent, 'staging').filter((path) => path.startsWith('package-versions'))).toEqual([]);
      expect(requests(sent, 'development').filter((path) => path.startsWith('admin/instances'))).toEqual([]);
    });
  });

  describe('the markers in the menu', () => {
    const waiting: Setup = { ...OFFERED, applied: { development: applied(15, 16, 18, 20), staging: applied(15, 16) }, url: '/development/projections', user: 'ada' };

    function icon(server: string) {
      return menu().getByRole('button', { name: new RegExp(`^${server}`) }).querySelector('.icon .marker')?.className;
    }

    async function settled(sent: { path: string }[]) {
      const found = () => requests(sent, 'staging').some((path) => path.startsWith('package-versions'));
      for (let tries = 0; tries < 200 && !found(); tries++) await new Promise((resolve) => setTimeout(resolve, 5));
      await new Promise((resolve) => setTimeout(resolve, 20));
    }

    it('show blue for a server the user can propose to, whose code only changes are all deployed', async () => {
      const { sent } = await open({ ...waiting, versions: { development: ['1.6.0'], staging: ['1.5.1'] } });
      await settled(sent);
      expect(icon('Staging')).toBe('marker blue');
    });

    it('show nothing while a code only change on the branch of the server is awaiting deployment, as its Releases page blocks every proposal', async () => {
      const { sent } = await open({ ...waiting, versions: { development: ['1.6.0'], staging: ['1.5.0'] } });
      await settled(sent);
      expect(icon('Staging')).toBeUndefined();
    });

    it('show what the migrations say while the package versions are being read, and what the versions say once they arrive', async () => {
      const { alter, open: release } = gated();
      await open({ ...waiting, versions: { development: ['1.6.0'], staging: ['1.5.0'] }, alter });
      await waitFor(() => expect(icon('Staging')).toBe('marker blue'));
      release();
      await waitFor(() => expect(icon('Staging')).toBeUndefined());
    });

    it('keep what came from the version of the server they last read while its instances cannot be read', async () => {
      const { sent, staging } = await open({ ...waiting, versions: { development: ['1.6.0'], staging: ['1.5.0'] }, options: { refreshInterval: '1s' } });
      await settled(sent);
      expect(icon('Staging')).toBeUndefined();
      staging.instances = 500;
      const read = requests(sent, 'staging').filter((path) => path.startsWith('changes')).length;
      vi.advanceTimersByTime(1000);
      await waitFor(() => expect(requests(sent, 'staging').filter((path) => path.startsWith('changes')).length).toBeGreaterThan(read));
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(icon('Staging')).toBeUndefined();
    });

    it('read the package version of each change once, however often the menu refreshes', async () => {
      const { sent } = await open({ ...waiting, versions: { development: ['1.6.0'], staging: ['1.5.1'] }, options: { refreshInterval: '1s' } });
      await settled(sent);
      vi.advanceTimersByTime(1000);
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(requests(sent, 'staging').filter((path) => path.startsWith('changes')).length).toBeGreaterThan(1);
      expect(requests(sent, 'staging').filter((path) => path.startsWith('package-versions'))).toHaveLength(3);
    });
  });
});
