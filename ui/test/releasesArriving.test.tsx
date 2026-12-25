import { fireEvent, screen, waitFor, within } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { formatDateTime } from '../src/format';
import { applied, change, draft, menu, migration, open, pager, released, requests, row, rows, serverBar, statuses, table, text, texts, titles } from './pipeline';

const WARNING = 'This change includes migrations not yet deployed to Development';

const DEPLOYED = released(15, '2026-11-24T10:30:00.000Z', '2026-11-25T10:30:00.000Z');
const AWAITING = released(16, '2026-12-05T11:20:00.000Z', '2026-12-11T09:57:00.000Z');
const OFFERED = change(17, '2026-12-08T16:40:00.000Z');
const NEWEST = change(18, '2026-12-09T14:05:00.000Z', { author: 'cy' });
const CODE = change(19, '2026-12-10T09:00:00.000Z', { migrations: [], changesOtherThanMigrations: true });

const PROPOSED = draft(1, '2026-12-08T13:10:00.000Z', { author: 'cy', proposer: 'ben', proposedAt: '2026-12-11T09:55:00.000Z', comment: 'Offers for the Easter fortnight', migrations: [migration(20, 'easter-offers')], changesOtherThanMigrations: false });
const PREPARED = draft(2, '2026-12-11T09:40:00.000Z');

function many(count: number, from = 1) {
  return Array.from({ length: count }, (_, index) => change(from + index, new Date(Date.UTC(2026, 11, 1) + (from + index) * 3600000).toISOString()));
}

function notices() {
  return [...document.querySelectorAll('table.releases tr.notices')].map((each) => [text(each.previousElementSibling?.querySelector('.name')), text(each)]);
}

async function openReleases(server: string) {
  fireEvent.click(await menu().findByRole('button', { name: server }));
  fireEvent.click(await within(await menu().findByRole('list', { name: server })).findByRole('link', { name: /^Releases/ }));
}

function next() {
  return screen.getByRole('button', { name: 'Next page' }) as HTMLButtonElement;
}

describe('What is on its way to a server, on the Releases page', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-12-11T10:00:00.000Z'), toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe('drafts, on the first server of a pipeline', () => {
    const setup = { changes: [DEPLOYED, AWAITING], drafts: [PROPOSED, PREPARED], applied: { development: applied(15, 16) }, url: '/development/releases' };

    it('lists every draft before the changes on the branch, newest first, with its status and the line beneath', async () => {
      await open({ ...setup, user: 'ada' });
      expect(await statuses()).toEqual([
        ['Draft 2', 'Draft', `Prepared 20 minutes ago · ${formatDateTime('2026-12-11T09:40:00.000Z')}`],
        ['Draft 1', 'Awaiting approval', `Proposed by Ben Hughes 5 minutes ago · ${formatDateTime('2026-12-11T09:55:00.000Z')}`],
        ['Change 16', 'Deployed', `1 day ago · ${formatDateTime('2026-12-10T08:00:00.000Z')}`],
      ]);
    });

    it('says Proposed by you to the user who proposed the draft', async () => {
      await open({ ...setup, user: 'ben' });
      expect((await statuses())[1]).toEqual(['Draft 1', 'Awaiting approval', `Proposed by you 5 minutes ago · ${formatDateTime('2026-12-11T09:55:00.000Z')}`]);
    });

    it('names nobody, and does not say you, for a proposed draft whose proposer the driver does not give to a visitor who is not signed in', async () => {
      const alter = (driver: { listDrafts: (request: never) => Promise<unknown> }) => {
        const listDrafts = driver.listDrafts.bind(driver);
        driver.listDrafts = async (request) => {
          const answer = (await listDrafts(request)) as { ok: boolean; value: { items: { proposer?: unknown }[] } };
          for (const item of answer.value.items) delete item.proposer;
          return answer;
        };
      };
      await open({ ...setup, nobody: { development: ['READ_CHANGES', 'READ_DRAFTS'], staging: ['READ_CHANGES'] }, alter: alter as never });
      expect((await statuses())[1]).toEqual(['Draft 1', 'Awaiting approval', `Proposed 5 minutes ago · ${formatDateTime('2026-12-11T09:55:00.000Z')}`]);
    });

    it('shows a draft as it shows a change: its link, the levels and migrations it adds, its comment, its type and its author', async () => {
      await open({ ...setup, user: 'ada' });
      const found = await row('Draft 1');
      expect(found.querySelector('a.name')?.getAttribute('href')).toBe('https://repository.example.com/drafts/1');
      expect(texts(found, '.level')).toEqual(['Migration level 20']);
      expect(text(found.querySelector('.comment'))).toBe('Offers for the Easter fortnight');
      expect([...found.querySelectorAll('.files a')].map((link) => [text(link), link.getAttribute('href')])).toEqual([['0020.easter-offers.yaml', 'https://repository.example.com/migrations/0020.easter-offers.yaml']]);
      expect([text(found.querySelector('td.type')), text(found.querySelector('td.author'))]).toEqual(['Migrations only', 'Cy Thomas']);
      expect(found.querySelector('td:last-child')?.childNodes.length).toBe(0);
      expect(text((await row('Draft 2')).querySelector('td.type'))).toBe('Code only');
    });

    it('shows statuses as text, and warns of nothing', async () => {
      await open({ ...setup, user: 'ada' });
      await table();
      expect(document.querySelector('table.releases .badge')).toBeNull();
      expect(notices()).toEqual([]);
    });

    it('leaves the drafts out of the count of pending changes and of the level of the branch', async () => {
      await open({ ...setup, user: 'ada' });
      await table();
      expect(texts(serverBar(), ':scope > span')).toEqual(['Development', 'Migration level 16', 'Up to date']);
      expect(texts(document.querySelector('.branches') as HTMLElement, ':scope > span')).toEqual(['main', 'Migration level 16']);
    });

    it('counts the drafts towards the page size', async () => {
      await open({ changes: many(6), drafts: [PROPOSED, PREPARED], applied: { development: applied(1, 2) }, url: '/development/releases', user: 'ada' });
      expect(await titles()).toEqual(['Draft 2', 'Draft 1', 'Change 6', 'Change 5', 'Change 4']);
      expect(pager()).toBe('1–5 of 7');
      fireEvent.click(next());
      await waitFor(async () => expect(await titles()).toEqual(['Change 3', 'Change 2']));
    });

    it('shows the changes on the branch alone to a visitor whom the driver does not let read drafts', async () => {
      await open(setup);
      expect(await titles()).toEqual(['Change 16']);
      expect(screen.queryByRole('alert')).toBeNull();
    });

    it('says No changes when the branch has neither', async () => {
      await open({ url: '/development/releases', user: 'ada' });
      expect(await screen.findByText('No changes')).toBeTruthy();
    });

    it('lists the drafts of a branch that has no changes', async () => {
      await open({ drafts: [PREPARED], url: '/development/releases', user: 'ada' });
      expect(await titles()).toEqual(['Draft 2']);
    });

    it('keeps the status of a draft while the server has never answered, because the driver gives it', async () => {
      const { development } = await open({ ...setup, user: 'ada', url: '/staging/projections' });
      development.down = 503;
      await openReleases('Development');
      await waitFor(() => expect(texts(serverBar(), ':scope > span')).toEqual(['Development', 'Not responding']));
      expect((await statuses()).map(([title, status]) => [title, status])).toEqual([
        ['Draft 2', 'Draft'],
        ['Draft 1', 'Awaiting approval'],
        ['Change 16', undefined],
        ['Change 15', undefined],
      ]);
    });

    it('asks the driver for the drafts and never for available changes', async () => {
      const { sent } = await open({ ...setup, user: 'ada' });
      await table();
      expect(requests(sent, 'development').filter((path) => /^(drafts|available|proposal)/.test(path))).toEqual(['drafts?page=1&size=10']);
    });
  });

  describe('available changes, on a server with an upstream', () => {
    const setup = { changes: [DEPLOYED, OFFERED, NEWEST, CODE], applied: { development: applied(15, 17, 18), staging: applied(15) } };

    it('lists every change the upstream has and the server lacks before the changes on the branch, newest first, with Merged and when it reached the upstream', async () => {
      await open(setup);
      expect(await statuses()).toEqual([
        ['Change 19', 'Available', `Merged 1 day ago · ${formatDateTime('2026-12-10T09:00:00.000Z')}`],
        ['Change 18', 'Available', `Merged 2 days ago · ${formatDateTime('2026-12-09T14:05:00.000Z')}`],
        ['Change 17', 'Available', `Merged 3 days ago · ${formatDateTime('2026-12-08T16:40:00.000Z')}`],
        ['Change 15', 'Deployed', 'Released by Ben Hughes, approved by Ada Okafor', `1 day ago · ${formatDateTime('2026-12-10T08:00:00.000Z')}`],
      ]);
      expect((await rows()).map((each) => [text(each.querySelector('td.type')), text(each.querySelector('td.author'))])).toEqual([
        ['Code only', 'Ada OkaforApproved by Ben Hughes'],
        ['Migrations only', 'Cy ThomasApproved by Ben Hughes'],
        ['Migrations only', 'Ada OkaforApproved by Ben Hughes'],
        ['Migrations only', 'Ada OkaforApproved by Ben Hughes'],
      ]);
    });

    it('leaves the available changes out of the count of pending changes and of the level of the branch', async () => {
      await open(setup);
      await table();
      expect(texts(serverBar(), ':scope > span')).toEqual(['Staging', 'Migration level 15', 'Up to date']);
      expect(texts(document.querySelector('.branches') as HTMLElement, ':scope > span')).toEqual(['main', 'staging', 'Migration level 15']);
    });

    it('shows nothing of them on the page of the upstream', async () => {
      await open({ ...setup, url: '/development/releases' });
      expect((await statuses()).map(([title, status]) => [title, status])).toEqual([
        ['Change 19', 'Merged'],
        ['Change 18', 'Deployed'],
      ]);
    });

    it('blocks every available change while a change on the branch is awaiting deployment', async () => {
      await open({ changes: [DEPLOYED, AWAITING, OFFERED, NEWEST], applied: { development: applied(15, 16, 17, 18), staging: applied(15) } });
      expect((await statuses()).slice(0, 3)).toEqual([
        ['Change 18', 'Blocked by deployment', `Merged 2 days ago · ${formatDateTime('2026-12-09T14:05:00.000Z')}`],
        ['Change 17', 'Blocked by deployment', `Merged 3 days ago · ${formatDateTime('2026-12-08T16:40:00.000Z')}`],
        ['Change 16', 'Awaiting deployment', `Released by Ben Hughes, approved by Ada Okafor 3 minutes ago · ${formatDateTime('2026-12-11T09:57:00.000Z')}`],
      ]);
    });

    it('blocks every available change while a change on the branch is partially deployed', async () => {
      const partial = released(16, '2026-12-05T11:20:00.000Z', '2026-12-11T08:10:00.000Z', { migrations: [migration(16), migration(20)] });
      await open({ changes: [DEPLOYED, partial, OFFERED], applied: { development: applied(15, 16, 17, 20), staging: applied(15, 16) } });
      expect((await statuses()).map(([title, status]) => [title, status])).toEqual([
        ['Change 17', 'Blocked by partially deployed release'],
        ['Change 16', 'Partially deployed'],
        ['Change 15', 'Deployed'],
      ]);
      expect(document.body.textContent).not.toMatch(/fail/i);
    });

    it('shows the changes of the proposed release as Awaiting approval with who proposed it, and blocks the newer ones', async () => {
      await open({ ...setup, releases: [{ id: 'release-1', server: 'staging', upTo: 'change-18', proposer: 'ben', proposedAt: '2026-12-11T09:40:00.000Z' }], user: 'ada' });
      expect((await statuses()).slice(0, 3)).toEqual([
        ['Change 19', 'Blocked by proposal', `Merged 1 day ago · ${formatDateTime('2026-12-10T09:00:00.000Z')}`],
        ['Change 18', 'Awaiting approval', `Proposed by Ben Hughes 20 minutes ago · ${formatDateTime('2026-12-11T09:40:00.000Z')}`],
        ['Change 17', 'Awaiting approval', `Proposed by Ben Hughes 20 minutes ago · ${formatDateTime('2026-12-11T09:40:00.000Z')}`],
      ]);
    });

    it('says Proposed by you to the user who proposed the release, and names the proposer to another user', async () => {
      const releases = [{ id: 'release-1', server: 'staging', upTo: 'change-18', proposer: 'ben', proposedAt: '2026-12-11T09:40:00.000Z' }];
      await open({ ...setup, releases, user: 'ben' });
      expect((await statuses())[1]?.[2]).toBe(`Proposed by you 20 minutes ago · ${formatDateTime('2026-12-11T09:40:00.000Z')}`);
    });

    it('shows no button, because nothing on the page changes anything', async () => {
      await open({ ...setup, user: 'ada' });
      const found = await table();
      expect(found.querySelectorAll('button')).toHaveLength(0);
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    describe('the warning', () => {
      it('is under each available change with a migration that the upstream server has not applied, and under no other', async () => {
        await open({ ...setup, applied: { development: applied(15, 17), staging: applied(15) } });
        await table();
        expect(notices()).toEqual([['Change 18', WARNING]]);
      });

      it('is repeated under each change it applies to', async () => {
        await open({ ...setup, applied: { development: applied(15), staging: applied(15) } });
        await table();
        expect(notices()).toEqual([
          ['Change 18', WARNING],
          ['Change 17', WARNING],
        ]);
      });

      it('is a pill in a row of its own that spans the table, with a triangle before the sentence and no text that waits for a pointer', async () => {
        await open({ ...setup, applied: { development: applied(15), staging: applied(15) } });
        const found = await row('Change 18');
        expect(found.className).toBe('warned');
        const cell = found.nextElementSibling?.querySelector('td');
        expect(cell?.getAttribute('colspan')).toBe('5');
        const pill = cell?.querySelector('.notice');
        expect(pill?.className).toBe('notice warning');
        expect(pill?.firstElementChild?.tagName.toLowerCase()).toBe('svg');
        expect(pill?.firstElementChild?.getAttribute('aria-hidden')).toBe('true');
        expect(document.querySelector('table.releases [title]')).toBeNull();
        expect((await row('Change 19')).className).toBe('');
      });

      it('is under a change that is blocked and under one that is awaiting approval', async () => {
        await open({ changes: [DEPLOYED, OFFERED, NEWEST], applied: { development: applied(15), staging: applied(15) }, releases: [{ id: 'release-1', server: 'staging', upTo: 'change-17', proposer: 'ben', proposedAt: '2026-12-11T09:40:00.000Z' }] });
        expect((await statuses()).slice(0, 2).map(([title, status]) => [title, status])).toEqual([
          ['Change 18', 'Blocked by proposal'],
          ['Change 17', 'Awaiting approval'],
        ]);
        expect(notices().map(([title]) => title)).toEqual(['Change 18', 'Change 17']);
      });

      it('does not count as a row of the page', async () => {
        await open({ changes: [...many(4), ...many(3, 20)], applied: { development: applied(1, 2, 3, 4), staging: [] }, url: '/staging/releases?fby_page_size=2' });
        expect(await titles()).toEqual(['Change 22', 'Change 21']);
        expect(notices()).toHaveLength(2);
        expect(pager()).toBe('1–2 of 7');
      });

      it('is absent while the upstream server does not answer, and the page still lists the changes', async () => {
        const { development } = await open({ ...setup, applied: { development: applied(15), staging: applied(15) }, url: '/development/projections' });
        development.down = 503;
        await openReleases('Staging');
        expect(await titles()).toEqual(['Change 19', 'Change 18', 'Change 17', 'Change 15']);
        expect(notices()).toEqual([]);
        development.down = undefined;
        fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
        await waitFor(() => expect(notices()).toHaveLength(2));
      });

      it('goes once the upstream server has applied the migrations', async () => {
        const { development } = await open({ ...setup, applied: { development: applied(15), staging: applied(15) } });
        await waitFor(() => expect(notices()).toHaveLength(2));
        development.applied = applied(15, 17, 18);
        await vi.advanceTimersByTimeAsync(60000);
        await waitFor(() => expect(notices()).toEqual([]));
      });
    });

    describe('reading', () => {
      it('asks the driver once for the available changes, once for the proposed release and once for the changes on the branch', async () => {
        const { sent } = await open(setup);
        await table();
        expect(requests(sent, 'staging').filter((path) => /^(drafts|available|proposal|changes)/.test(path)).sort()).toEqual(['available?page=1&size=10', 'changes?page=1&size=10', 'proposal']);
      });

      it('reads further available changes when Next is pressed on the last page it holds, and lists the changes on the branch after the last of them', async () => {
        const { sent } = await open({ changes: [...many(3).map((each) => released(Number(each.id.split('-')[1]), each.since.development as string, '2026-12-01T00:00:00.000Z')), ...many(8, 20)], applied: { development: applied(1, 2, 3), staging: applied(1, 2, 3) }, options: { pageSize: 5 } });
        expect(await titles()).toEqual(['Change 27', 'Change 26', 'Change 25', 'Change 24', 'Change 23']);
        expect(pager()).toBe('1–5');
        expect(texts(serverBar(), ':scope > span')).toEqual(['Staging', 'Migration level 3', 'Up to date']);
        fireEvent.click(next());
        await waitFor(async () => expect(await titles()).toEqual(['Change 22', 'Change 21', 'Change 20', 'Change 3', 'Change 2']));
        expect(pager()).toBe('6–10 of 11');
        expect(requests(sent, 'staging').filter((path) => path.startsWith('available'))).toEqual(['available?page=1&size=5', 'available?page=2&size=5']);
      });

      it('reads the available changes again on a refresh, as far as the reader has paged, and drops one that has gone', async () => {
        const { sent, driver, acting } = await open({ changes: [DEPLOYED, ...many(8, 20)], applied: { development: applied(15), staging: applied(15) }, options: { pageSize: 5 }, user: 'cy' });
        await table();
        fireEvent.click(next());
        await waitFor(() => expect(pager()).toBe('6–9 of 9'));
        const proposed = await driver.proposeRelease({ session: await acting('ben'), server: 'staging', upTo: 'change-21' });
        if (!proposed.ok) throw new Error(proposed.refusal.message);
        await driver.approveRelease({ session: await acting('ada'), server: 'staging', release: proposed.value.id });
        fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
        await waitFor(async () => expect((await statuses()).map(([title, status]) => [title, status])).toEqual([
          ['Change 22', 'Blocked by deployment'],
          ['Change 21', 'Awaiting deployment'],
          ['Change 20', 'Awaiting deployment'],
          ['Change 15', 'Deployed'],
        ]));
        expect(requests(sent, 'staging').filter((path) => path.startsWith('available'))).toEqual(['available?page=1&size=5', 'available?page=2&size=5', 'available?page=1&size=5', 'available?page=2&size=5']);
        expect(texts(serverBar(), ':scope > span').at(-1)).toBe('2 changes pending');
      });

      it('shows a change that has been proposed since the last reading as Awaiting approval on a refresh', async () => {
        const { driver, acting } = await open({ ...setup, user: 'ada' });
        expect((await statuses())[2]?.[1]).toBe('Available');
        await driver.proposeRelease({ session: await acting('ben'), server: 'staging', upTo: 'change-17' });
        await vi.advanceTimersByTimeAsync(60000);
        await waitFor(async () => expect((await statuses()).slice(0, 3).map(([title, status, line]) => [title, status, line?.split(' · ')[0]])).toEqual([
          ['Change 19', 'Blocked by proposal', 'Merged 1 day ago'],
          ['Change 18', 'Blocked by proposal', 'Merged 2 days ago'],
          ['Change 17', 'Awaiting approval', 'Proposed by Ben Hughes 1 minute ago'],
        ]));
      });

      it('keeps the available changes and their statuses while the server is not responding', async () => {
        const { staging } = await open({ ...setup, applied: { development: applied(15), staging: applied(15) } });
        await table();
        staging.down = 503;
        fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));
        await waitFor(() => expect(texts(serverBar(), ':scope > span')).toEqual(['Staging', 'Migration level 15', 'Not responding']));
        expect((await statuses()).map(([title, status]) => [title, status])).toEqual([
          ['Change 19', 'Available'],
          ['Change 18', 'Available'],
          ['Change 17', 'Available'],
          ['Change 15', 'Deployed'],
        ]);
        expect(notices()).toHaveLength(2);
      });

      it('gives an available change no status while the server has never answered, unless the driver alone gives it', async () => {
        const { staging } = await open({ ...setup, releases: [{ id: 'release-1', server: 'staging', upTo: 'change-17', proposer: 'ben', proposedAt: '2026-12-11T09:40:00.000Z' }], url: '/development/projections' });
        staging.down = 503;
        await openReleases('Staging');
        await waitFor(() => expect(texts(serverBar(), ':scope > span')).toEqual(['Staging', 'Not responding']));
        expect((await statuses()).map(([title, status]) => [title, status])).toEqual([
          ['Change 19', 'Blocked by proposal'],
          ['Change 18', 'Blocked by proposal'],
          ['Change 17', 'Awaiting approval'],
          ['Change 15', undefined],
        ]);
      });

      it('gives an available change no status while the server has never answered and nothing is proposed', async () => {
        const { staging } = await open({ ...setup, url: '/development/projections' });
        staging.down = 503;
        await openReleases('Staging');
        await waitFor(() => expect(texts(serverBar(), ':scope > span')).toEqual(['Staging', 'Not responding']));
        expect((await statuses()).map(([title, status]) => [title, status])).toEqual([
          ['Change 19', undefined],
          ['Change 18', undefined],
          ['Change 17', undefined],
          ['Change 15', undefined],
        ]);
      });

      it('reads everything again when the user signs out', async () => {
        const releases = [{ id: 'release-1', server: 'staging', upTo: 'change-17', proposer: 'ada', proposedAt: '2026-12-11T09:40:00.000Z' }];
        const { sent } = await open({ ...setup, releases, user: 'ada' });
        expect((await statuses())[2]?.[2]).toMatch(/^Proposed by you/);
        const available = () => requests(sent, 'staging').filter((path) => path.startsWith('available'));
        expect(available()).toHaveLength(1);
        fireEvent.click(menu().getByRole('button', { name: 'Sign out' }));
        await waitFor(async () => expect((await statuses())[2]?.[2]).toMatch(/^Proposed by Ada Okafor/));
        expect(available()).toHaveLength(2);
      });
    });
  });
});
