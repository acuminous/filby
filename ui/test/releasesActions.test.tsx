import { fireEvent, screen, waitFor, within } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { timeFormat } from '../src/times';
import { type Setup, applied, change, draft, menu, migration, open, pager, released, row, rows, statuses, table, text, texts, titles } from './pipeline';

const WARNING = 'Not yet deployed to Development';
const FIRST = ['READ_CHANGES', 'READ_DRAFTS', 'PROPOSE_DRAFT', 'APPROVE_DRAFT', 'MERGE_DRAFT', 'WITHDRAW_DRAFT'];
const LATER = ['READ_CHANGES', 'PROPOSE_RELEASE', 'APPROVE_RELEASE', 'MERGE_RELEASE', 'WITHDRAW_RELEASE'];

const DEPLOYED = released(15, '2026-11-24T10:30:00.000Z', '2026-11-25T10:30:00.000Z');
const AWAITING = released(16, '2026-12-05T11:20:00.000Z', '2026-12-11T09:57:00.000Z');
const OFFERED = change(17, '2026-12-08T16:40:00.000Z');
const NEWER = change(18, '2026-12-09T14:05:00.000Z', { author: 'cy' });
const CODE = change(19, '2026-12-10T09:00:00.000Z', { migrations: [], changeTypes: ['CODE'] });

const PROPOSED = draft(1, '2026-12-08T13:10:00.000Z', { author: 'cy', proposer: 'ben', proposedAt: '2026-12-11T09:55:00.000Z', migrations: [migration(20, 'easter-offers')], changeTypes: ['MIGRATIONS'] });
const PREPARED = draft(2, '2026-12-11T09:40:00.000Z');

const DRAFTS: Setup = { changes: [DEPLOYED], drafts: [PROPOSED, PREPARED], applied: { development: applied(15) }, url: '/parks-development/releases' };
const OFFER: Setup = { changes: [DEPLOYED, OFFERED, NEWER, CODE], applied: { development: applied(15, 17), staging: applied(15) } };
const PROPOSAL = { id: 'release-1', server: 'parks-staging', upTo: 'change-18', proposer: 'ben', proposedAt: '2026-12-11T09:40:00.000Z' };
const APPROVAL = { ...PROPOSAL, approvals: [{ approver: 'ada', approvedAt: '2026-12-11T09:50:00.000Z' }] };
const APPROVED = { ...PROPOSED, approver: 'ada', approvedAt: '2026-12-11T09:58:00.000Z' };

function many(count: number, from = 20) {
  return Array.from({ length: count }, (_, index) => change(from + index, new Date(Date.UTC(2026, 11, 10, 10) + index * 60000).toISOString()));
}

async function buttons() {
  return (await rows()).map((each) => [text(each.querySelector('.name')), ...[...each.querySelectorAll('.acts button')].map(text)]);
}

async function button(title: string, name: string) {
  return within((await row(title)) as HTMLElement).getByRole('button', { name }) as HTMLButtonElement;
}

async function ask(title: string, name: string) {
  fireEvent.click(await button(title, name));
  const dialogue = await screen.findByRole('dialog');
  await waitFor(() => expect(dialogue.querySelector('ol')).not.toBeNull());
  return dialogue as HTMLDialogElement;
}

function listed(dialogue: HTMLElement) {
  return [...dialogue.querySelectorAll('ol > li')].map((each) => [text(each.querySelector('.name')), ...texts(each, '.notice')]);
}

function confirm(dialogue: HTMLElement, name: string) {
  fireEvent.click(within(dialogue).getByRole('button', { name }));
}

async function closed() {
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
}

async function until(met: () => boolean) {
  for (let tries = 0; tries < 200 && !met(); tries++) await new Promise((resolve) => setTimeout(resolve, 5));
  expect(met()).toBe(true);
}

function icon(server: string) {
  return menu().getByRole('button', { name: new RegExp(`^${server}`) }).querySelector('.icon .marker')?.className;
}

function authorOf(row: Element) {
  const cell = row.querySelector('td.author')?.cloneNode(true) as HTMLElement;
  for (const moment of cell.querySelectorAll('.moment')) moment.remove();
  return [...cell.children].map((line) => (line.textContent ?? '').trim()).join(' / ');
}

describe('Proposing, approving, merging and withdrawing, on the Releases page', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-12-11T10:00:00.000Z'), toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe('the buttons for a draft, on the first server of a pipeline', () => {
    it('offers Propose on a draft, and Approve and Reject on a proposed draft that another user proposed', async () => {
      await open({ ...DRAFTS, user: 'ada' });
      expect(await buttons()).toEqual([['Draft 2', 'Propose'], ['Draft 1', 'Approve', 'Reject'], ['Change 15']]);
    });

    it('offers Reject and not Approve to the author of a draft that another user proposed', async () => {
      await open({ ...DRAFTS, user: 'cy' });
      expect((await buttons())[1]).toEqual(['Draft 1', 'Reject']);
    });

    it('offers Approve to the user who proposed a draft that somebody else authored', async () => {
      await open({ ...DRAFTS, user: 'ben' });
      expect((await buttons())[1]).toEqual(['Draft 1', 'Approve', 'Withdraw']);
    });

    it('offers Merge and Reject, and neither Propose nor Approve, on an approved draft', async () => {
      await open({ ...DRAFTS, drafts: [APPROVED, PREPARED], user: 'cy' });
      expect((await buttons())[1]).toEqual(['Draft 1', 'Merge', 'Reject']);
    });

    it('does not offer Merge on an approved draft to a user whom the driver does not let merge', async () => {
      await open({ ...DRAFTS, drafts: [APPROVED, PREPARED], user: 'cy', access: { cy: { 'parks-development': ['READ_CHANGES', 'READ_DRAFTS', 'APPROVE_DRAFT', 'WITHDRAW_DRAFT'], 'parks-staging': LATER } } });
      expect((await buttons())[1]).toEqual(['Draft 1', 'Reject']);
    });

    it('offers only what the driver says the user may do', async () => {
      await open({ ...DRAFTS, user: 'ada', access: { ada: { 'parks-development': ['READ_CHANGES', 'READ_DRAFTS', 'WITHDRAW_DRAFT'], 'parks-staging': LATER } } });
      expect(await buttons()).toEqual([['Draft 2'], ['Draft 1', 'Reject'], ['Change 15']]);
    });

    it('offers nothing to a visitor who has not signed in', async () => {
      await open({ ...DRAFTS, nobody: { 'parks-development': ['READ_CHANGES', 'READ_DRAFTS'], 'parks-staging': ['READ_CHANGES'] } });
      expect(await buttons()).toEqual([['Draft 2'], ['Draft 1'], ['Change 15']]);
    });

    it('puts the buttons beneath the status of their row, in a table with no column of their own', async () => {
      await open({ ...DRAFTS, user: 'ada' });
      const found = [...(await table()).querySelectorAll('.acts')];
      expect(found.length).toBeGreaterThan(0);
      expect(found.every((each) => each.parentElement?.className === 'standing' && each.parentElement.lastElementChild === each)).toBe(true);
      expect(texts(await table(), 'thead th')).toEqual(['Change', 'Author', 'Status']);
    });

    it('leaves every time as it was when a button beneath the status is pressed', async () => {
      await open({ ...DRAFTS, user: 'ada' });
      const cell = (await button('Draft 1', 'Approve')).closest('td') as HTMLElement;
      expect(cell.querySelector('.moment')).not.toBeNull();
      await ask('Draft 1', 'Approve');
      expect([timeFormat.value, 'held' in cell.dataset]).toEqual(['relative', false]);
    });

    it('puts the buttons beneath the author where the table has no Status column', async () => {
      await open({ ...OFFER, user: 'ada', versions: { staging: [null] } });
      const found = [...(await table()).querySelectorAll('.acts')];
      expect(found.length).toBeGreaterThan(0);
      expect(found.every((each) => each.parentElement?.className === 'author' && each.parentElement.lastElementChild === each)).toBe(true);
    });

    it('gives the three buttons one colour, and an icon each', async () => {
      await open({ ...DRAFTS, user: 'ada' });
      const found = [...(await table()).querySelectorAll('.acts button')];
      expect(found.map((each) => each.className)).toEqual(['btn btn-sm btn-primary', 'btn btn-sm btn-primary', 'btn btn-sm btn-primary']);
      expect(found.map((each) => each.querySelector('svg')?.getAttribute('class'))).toEqual([expect.stringContaining('git-pull-request-arrow'), expect.stringContaining('lucide-check'), expect.stringContaining('lucide-x')]);
      expect(found.every((each) => !each.hasAttribute('title'))).toBe(true);
    });
  });

  describe('the buttons for a release, on a server with an upstream', () => {
    it('offers Propose on every available change, and nothing on a change that is on the branch', async () => {
      await open({ ...OFFER, user: 'ada' });
      expect(await buttons()).toEqual([['Change 19', 'Propose'], ['Change 18', 'Propose'], ['Change 17', 'Propose'], ['Change 15']]);
    });

    it('offers nothing on a change that is blocked', async () => {
      await open({ changes: [DEPLOYED, AWAITING, OFFERED], applied: { development: applied(15, 16, 17), staging: applied(15) }, user: 'ada' });
      expect((await statuses()).map(([title, status]) => [title, status]).slice(0, 2)).toEqual([['Change 17', 'Blocked by deployment'], ['Change 16', 'Awaiting deployment']]);
      expect(await buttons()).toEqual([['Change 17'], ['Change 16'], ['Change 15']]);
    });

    it('offers Approve and Reject on the newest change of a proposal, to a user who did not propose it', async () => {
      await open({ ...OFFER, releases: [PROPOSAL], user: 'ada' });
      expect(await buttons()).toEqual([['Change 19'], ['Change 18', 'Approve', 'Reject'], ['Change 17'], ['Change 15']]);
    });

    it('offers Withdraw and not Approve to the user who proposed the release', async () => {
      await open({ ...OFFER, releases: [PROPOSAL], user: 'ben' });
      expect(await buttons()).toEqual([['Change 19'], ['Change 18', 'Withdraw'], ['Change 17'], ['Change 15']]);
    });

    it('offers Merge and Withdraw on the newest change of an approved release to the user who proposed it', async () => {
      await open({ ...OFFER, releases: [APPROVAL], user: 'ben' });
      expect(await buttons()).toEqual([['Change 19'], ['Change 18', 'Merge', 'Withdraw'], ['Change 17'], ['Change 15']]);
    });

    it('offers Approve as well on an approved release to a user who has not approved it', async () => {
      await open({ ...OFFER, releases: [APPROVAL], user: 'cy', access: { cy: { 'parks-development': FIRST, 'parks-staging': LATER } } });
      expect((await buttons())[1]).toEqual(['Change 18', 'Approve', 'Merge', 'Reject']);
    });

    it('does not offer Approve again to the user who approved the release', async () => {
      await open({ ...OFFER, releases: [APPROVAL], user: 'ada' });
      expect((await buttons())[1]).toEqual(['Change 18', 'Merge', 'Reject']);
    });

    it('offers Merge only where the driver says the user may merge, whatever the access', async () => {
      const alter = (driver: { listReleases: (request: never) => Promise<unknown> }) => {
        const listReleases = driver.listReleases.bind(driver);
        driver.listReleases = async (request) => {
          const answer = (await listReleases(request)) as { ok: boolean; value: { items: { hints?: unknown }[] } };
          for (const item of answer.value.items) item.hints = { mayApprove: false, mayMerge: false };
          return answer;
        };
      };
      await open({ ...OFFER, releases: [APPROVAL], user: 'ben', alter: alter as never });
      expect((await buttons())[1]).toEqual(['Change 18', 'Withdraw']);
    });

    it('does not offer Merge to a user without the access to merge a release', async () => {
      await open({ ...OFFER, releases: [APPROVAL], user: 'ben', access: { ben: { 'parks-development': FIRST, 'parks-staging': ['READ_CHANGES', 'PROPOSE_RELEASE', 'APPROVE_RELEASE', 'WITHDRAW_RELEASE'] } } });
      expect((await buttons())[1]).toEqual(['Change 18', 'Withdraw']);
    });

    it('offers only what the driver says the user may do', async () => {
      await open({ ...OFFER, user: 'cy', access: { cy: { 'parks-development': FIRST, 'parks-staging': ['READ_CHANGES'] } } });
      expect(await buttons()).toEqual([['Change 19'], ['Change 18'], ['Change 17'], ['Change 15']]);
    });

    it('offers nothing to a visitor who has not signed in', async () => {
      await open({ ...OFFER, releases: [PROPOSAL] });
      expect(await buttons()).toEqual([['Change 19'], ['Change 18'], ['Change 17'], ['Change 15']]);
    });
  });

  describe('the rows a button acts on', () => {
    const tinted = async () => [...(await table()).querySelectorAll('tbody tr.chosen')].map((each) => (each.classList.contains('notices') ? 'notice' : text(each.querySelector('.name'))));

    it('are tinted while the pointer is over Propose, which takes every earlier available change', async () => {
      await open({ ...OFFER, user: 'ada' });
      fireEvent.mouseEnter(await button('Change 18', 'Propose'));
      expect(await tinted()).toEqual(['Change 18', 'notice', 'Change 17']);
      fireEvent.mouseLeave(await button('Change 18', 'Propose'));
      expect(await tinted()).toEqual([]);
    });

    it('are tinted while the keyboard focus is on the button', async () => {
      await open({ ...OFFER, user: 'ada' });
      (await button('Change 19', 'Propose')).focus();
      await waitFor(async () => expect(await tinted()).toEqual(['Change 19', 'Change 18', 'notice', 'Change 17']));
      (await button('Change 19', 'Propose')).blur();
      await waitFor(async () => expect(await tinted()).toEqual([]));
    });

    it('are every change of the proposal for Approve and for Reject', async () => {
      await open({ ...OFFER, releases: [PROPOSAL], user: 'ada' });
      fireEvent.mouseEnter(await button('Change 18', 'Approve'));
      expect(await tinted()).toEqual(['Change 18', 'notice', 'Change 17']);
      fireEvent.mouseLeave(await button('Change 18', 'Approve'));
      (await button('Change 18', 'Reject')).focus();
      await waitFor(async () => expect(await tinted()).toEqual(['Change 18', 'notice', 'Change 17']));
    });

    it('lose the tint when the dialogue opens, and do not have it once the action has succeeded', async () => {
      await open({ ...OFFER, user: 'ada' });
      fireEvent.mouseEnter(await button('Change 18', 'Propose'));
      const dialogue = await ask('Change 18', 'Propose');
      expect(await tinted()).toEqual([]);
      confirm(dialogue, 'Propose');
      await closed();
      await waitFor(async () => expect((await statuses())[1]?.[1]).toBe('Awaiting approval'));
      expect(await tinted()).toEqual([]);
    });

    it('are the draft alone for a draft', async () => {
      await open({ ...DRAFTS, user: 'ada' });
      fireEvent.mouseEnter(await button('Draft 1', 'Approve'));
      expect(await tinted()).toEqual(['Draft 1']);
    });
  });

  describe('proposing a release', () => {
    it('asks first, in a dialogue that names the server and the branches and gives the level and the version of the server', async () => {
      const { posted } = await open({ ...OFFER, user: 'ada', versions: { staging: ['1.5.0'] } });
      const dialogue = await ask('Change 18', 'Propose');
      expect(dialogue.open).toBe(true);
      expect(text(within(dialogue).getByRole('heading'))).toBe('Propose a release to Staging');
      expect(dialogue.getAttribute('aria-labelledby')).toBe(within(dialogue).getByRole('heading').id);
      expect(texts(dialogue.querySelector('.branches') as HTMLElement, ':scope > span')).toEqual(['main', 'parks-staging', 'Migration level 15', 'Package version 1.5.0']);
      expect(posted().filter(({ path }) => path.startsWith('/servers/'))).toEqual([]);
    });

    it('keeps the buttons, and leaves the level and the version of the server out of the dialogue, for a server with an instance that reports no version', async () => {
      const { posted } = await open({ ...OFFER, user: 'ada', versions: { staging: ['1.5.0', null] } });
      await waitFor(() => expect(document.querySelector('.server-bar.failed')).not.toBeNull());
      expect(await buttons()).toEqual([['Change 19', 'Propose'], ['Change 18', 'Propose'], ['Change 17', 'Propose'], ['Change 15']]);
      const dialogue = await ask('Change 18', 'Propose');
      expect(texts(dialogue.querySelector('.branches') as HTMLElement, ':scope > span')).toEqual(['main', 'parks-staging']);
      expect(listed(dialogue).map(([title]) => title)).toEqual(['Change 18', 'Change 17']);
      confirm(dialogue, 'Propose');
      await closed();
      expect(posted().at(-1)).toEqual({ method: 'POST', path: '/servers/parks-staging/propose-release', body: { upTo: 'change-18' } });
    });

    it('says under the branches that the version of the server could not be retrieved, as the page does', async () => {
      const { staging } = await open({ ...OFFER, user: 'ada', url: '/parks-staging/projections' });
      staging.instances = 500;
      fireEvent.click(await menu().findByRole('link', { name: /^Releases/ }));
      const dialogue = await ask('Change 18', 'Propose');
      expect(texts(dialogue, ':scope > .body > .version-error-row')).toEqual(['Error retrieving Staging server package version']);
      expect(dialogue.querySelector('.branches + .version-error-row .notice.error')).not.toBeNull();
      confirm(dialogue, 'Cancel');
      await closed();
      expect(texts(await ask('Change 18', 'Propose'), '.branches .version')).toEqual([]);
    });

    it('marks a listed change that edits existing migrations as the page does, and gives it no warning', async () => {
      await open({ ...OFFER, changes: [...(OFFER.changes ?? []), change(20, '2026-12-10T10:00:00.000Z', { migrations: [], changeTypes: ['OTHER'] })], user: 'ada' });
      const dialogue = await ask('Change 20', 'Propose');
      const [first, second] = [...dialogue.querySelectorAll('ol > li')];
      expect(texts(first as Element, '.name, .tags > span, .notice')).toEqual(['Change 20', 'Other']);
      expect(texts(second as Element, '.name')).toEqual(['Change 19']);
      expect(texts(second as Element, '.other')).toEqual([]);
    });

    it('lists the chosen change and every available change before it, each with the warning it carries, and without its type or its author', async () => {
      await open({ ...OFFER, user: 'ada' });
      const dialogue = await ask('Change 19', 'Propose');
      expect(listed(dialogue)).toEqual([
        ['Change 19'],
        ['Change 18', WARNING],
        ['Change 17'],
      ]);
      expect(texts(dialogue, '.type, .author')).toEqual([]);
      const [, second] = [...dialogue.querySelectorAll('ol > li')];
      expect(texts(second as Element, '.level')).toEqual(['Migration level 18']);
      expect([...(second as Element).querySelectorAll('.files a')].map((link) => [text(link), link.getAttribute('href')])).toEqual([['0018.change.yaml', 'https://repository.example.com/migrations/0018.change.yaml']]);
      expect((second as Element).querySelector('a.name')?.getAttribute('href')).toBe('https://repository.example.com/changes/18');
    });

    it('leaves out the available changes that are newer than the chosen one', async () => {
      await open({ ...OFFER, user: 'ada' });
      expect(listed(await ask('Change 17', 'Propose')).map(([title]) => title)).toEqual(['Change 17']);
    });

    it('lists the changes that are on later pages of the table, and reads them from the driver when it is opened', async () => {
      const { sent } = await open({ changes: [DEPLOYED, ...many(12)], applied: { development: applied(15, ...many(12).map((_, index) => 20 + index)), staging: applied(15) }, user: 'ada', options: { pageSize: 5 } });
      expect(await titles()).toEqual(['Change 31', 'Change 30', 'Change 29', 'Change 28', 'Change 27']);
      const before = sent.length;
      const dialogue = await ask('Change 30', 'Propose');
      expect(listed(dialogue).map(([title]) => title)).toEqual(['Change 30', 'Change 29', 'Change 28', 'Change 27', 'Change 26', 'Change 25', 'Change 24', 'Change 23', 'Change 22', 'Change 21', 'Change 20']);
      expect(sent.slice(before).map(({ path }) => path).filter((path) => path.includes('/available'))).toEqual(['/servers/parks-staging/available?page=1&size=5', '/servers/parks-staging/available?page=2&size=5', '/servers/parks-staging/available?page=3&size=5']);
    });

    it('proposes up to the chosen change when it is confirmed, and the page and the menu then show the proposal at once', async () => {
      const { posted } = await open({ ...OFFER, user: 'ada' });
      await table();
      await waitFor(() => expect(icon('Staging')).toBe('marker blue'));
      confirm(await ask('Change 18', 'Propose'), 'Propose');
      await closed();
      expect(posted().at(-1)).toEqual({ method: 'POST', path: '/servers/parks-staging/propose-release', body: { upTo: 'change-18' } });
      await waitFor(async () => expect((await statuses()).slice(0, 3)).toEqual([['Change 19', 'Blocked by proposal'], ['Change 18', 'Awaiting approval', expect.stringContaining('Proposed by you')], ['Change 17', 'Awaiting approval', expect.stringContaining('Proposed by you')]]));
      expect(await buttons()).toEqual([['Change 19'], ['Change 18', 'Withdraw'], ['Change 17'], ['Change 15']]);
      await waitFor(() => expect(icon('Staging')).toBeUndefined());
    });

    it('changes nothing when it is cancelled, and returns the focus to the button', async () => {
      const { posted } = await open({ ...OFFER, user: 'ada' });
      const opener = await button('Change 18', 'Propose');
      opener.focus();
      const dialogue = await ask('Change 18', 'Propose');
      confirm(dialogue, 'Cancel');
      await closed();
      expect(document.activeElement).toBe(opener);
      expect(posted().filter(({ path }) => path.startsWith('/servers/'))).toEqual([]);
      expect((await statuses())[1]?.[1]).toBe('Available');
    });

    it('is cancelled by Escape', async () => {
      const { posted } = await open({ ...OFFER, user: 'ada' });
      const dialogue = await ask('Change 18', 'Propose');
      fireEvent(dialogue, new Event('cancel', { cancelable: true }));
      await closed();
      expect(posted().filter(({ path }) => path.startsWith('/servers/'))).toEqual([]);
    });
  });

  describe('approving a release', () => {
    it('asks first, naming the server, with every change of the proposal and the warnings that Propose showed', async () => {
      await open({ ...OFFER, releases: [PROPOSAL], user: 'ada' });
      const dialogue = await ask('Change 18', 'Approve');
      expect(text(within(dialogue).getByRole('heading'))).toBe('Approve the release to Staging');
      expect(listed(dialogue)).toEqual([
        ['Change 18', WARNING],
        ['Change 17'],
      ]);
    });

    it('lists the changes of the proposal that are on later pages of the table', async () => {
      await open({ changes: [DEPLOYED, ...many(12)], applied: { development: applied(15), staging: applied(15) }, releases: [{ ...PROPOSAL, upTo: 'change-26' }], user: 'ada', options: { pageSize: 5 } });
      expect(await titles()).toEqual(['Change 31', 'Change 30', 'Change 29', 'Change 28', 'Change 27']);
      fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
      await waitFor(async () => expect(await titles()).toContain('Change 26'));
      const dialogue = await ask('Change 26', 'Approve');
      expect(listed(dialogue).map(([title, warning]) => [title, warning])).toEqual([26, 25, 24, 23, 22, 21, 20].map((number) => [`Change ${number}`, WARNING]));
    });

    it('approves the release when it is confirmed, and its changes are then awaiting merge, with the approval beneath', async () => {
      const { posted } = await open({ ...OFFER, releases: [PROPOSAL], user: 'ada' });
      confirm(await ask('Change 18', 'Approve'), 'Approve');
      await closed();
      expect(posted().at(-1)).toEqual({ method: 'POST', path: '/servers/parks-staging/approve-release', body: { release: 'release-1' } });
      await waitFor(async () => expect((await statuses()).slice(0, 3)).toEqual([['Change 19', 'Blocked by proposal'], ['Change 18', 'Awaiting merge', expect.stringContaining('Proposed by Ben Hughes'), expect.stringContaining('Approved by you')], ['Change 17', 'Awaiting merge', expect.stringContaining('Proposed by Ben Hughes'), expect.stringContaining('Approved by you')]]));
      expect(await buttons()).toEqual([['Change 19'], ['Change 18', 'Merge', 'Reject'], ['Change 17'], ['Change 15']]);
    });

    it('shows the refusal of the driver in the dialogue, which stays open, when the hint was wrong', async () => {
      const alter = (driver: { listReleases: (request: never) => Promise<unknown> }) => {
        const listReleases = driver.listReleases.bind(driver);
        driver.listReleases = async (request) => {
          const answer = (await listReleases(request)) as { ok: boolean; value: { items: { hints?: unknown }[] } };
          for (const item of answer.value.items) item.hints = { mayApprove: true };
          return answer;
        };
      };
      await open({ ...OFFER, releases: [PROPOSAL], user: 'ben', alter: alter as never });
      const dialogue = await ask('Change 18', 'Approve');
      confirm(dialogue, 'Approve');
      const refusal = await within(dialogue).findByRole('alert');
      expect([refusal.className, text(refusal)]).toEqual(['notice error', 'The user who proposed a release cannot approve it']);
      expect(dialogue.open).toBe(true);
      expect((within(dialogue).getByRole('button', { name: 'Approve' }) as HTMLButtonElement).disabled).toBe(false);
      expect((await statuses())[1]?.[1]).toBe('Awaiting approval');
    });
  });

  describe('with a driver that merges as it approves', () => {
    const alter = (driver: Record<string, (request: never) => Promise<unknown>>) => {
      const real = (operation: string) => (driver[operation] as (request: never) => Promise<unknown>).bind(driver);
      const [access, approveRelease, mergeRelease] = [real('access'), real('approveRelease'), real('mergeRelease')];
      driver.access = async (request) => ((await access(request)) as string[]).filter((member) => !member.startsWith('MERGE_'));
      driver.approveRelease = async (request) => {
        const approved = (await approveRelease(request)) as { ok: boolean };
        return approved.ok ? mergeRelease(request) : approved;
      };
    };

    it('puts the changes of a release on the branch when Approve is confirmed, and never offers Merge', async () => {
      const { posted } = await open({ ...OFFER, releases: [PROPOSAL], user: 'ada', alter: alter as never });
      expect((await buttons())[1]).toEqual(['Change 18', 'Approve', 'Reject']);
      confirm(await ask('Change 18', 'Approve'), 'Approve');
      await closed();
      expect(posted().at(-1)).toEqual({ method: 'POST', path: '/servers/parks-staging/approve-release', body: { release: 'release-1' } });
      await waitFor(async () => expect((await statuses()).slice(0, 3)).toEqual([['Change 19', 'Blocked by deployment'], ['Change 18', 'Awaiting deployment', expect.stringContaining('Proposed by Ben Hughes'), expect.stringContaining('Approved by Ada Okafor'), expect.stringContaining('Merged by Ada Okafor')], ['Change 17', 'Awaiting deployment', expect.stringContaining('Proposed by Ben Hughes'), expect.stringContaining('Approved by Ada Okafor'), expect.stringContaining('Merged by Ada Okafor')]]));
      expect((await buttons()).flat()).not.toContain('Merge');
    });
  });

  describe('merging a release', () => {
    it('asks first, naming the server, with every change of the release and the warnings that Propose showed', async () => {
      await open({ ...OFFER, releases: [APPROVAL], user: 'ben' });
      const dialogue = await ask('Change 18', 'Merge');
      expect(text(within(dialogue).getByRole('heading'))).toBe('Merge the release to Staging');
      expect(listed(dialogue)).toEqual([
        ['Change 18', WARNING],
        ['Change 17'],
      ]);
    });

    it('merges the release when it is confirmed, and its changes are then awaiting deployment', async () => {
      const { posted } = await open({ ...OFFER, releases: [APPROVAL], user: 'ben' });
      confirm(await ask('Change 18', 'Merge'), 'Merge');
      await closed();
      expect(posted().at(-1)).toEqual({ method: 'POST', path: '/servers/parks-staging/merge-release', body: { release: 'release-1' } });
      await waitFor(async () => expect((await statuses()).slice(0, 3)).toEqual([['Change 19', 'Blocked by deployment'], ['Change 18', 'Awaiting deployment', expect.stringContaining('Proposed by Ben Hughes'), expect.stringContaining('Approved by Ada Okafor'), expect.stringContaining('Merged by Ben Hughes')], ['Change 17', 'Awaiting deployment', expect.stringContaining('Proposed by Ben Hughes'), expect.stringContaining('Approved by Ada Okafor'), expect.stringContaining('Merged by Ben Hughes')]]));
      expect((await buttons()).flat()).not.toContain('Merge');
    });

    it('gives each approval of a merged release a line of its own', async () => {
      const approvals = [...APPROVAL.approvals, { approver: 'cy', approvedAt: '2026-12-11T09:55:00.000Z' }];
      await open({ ...OFFER, releases: [{ ...APPROVAL, approvals }], user: 'ben' });
      confirm(await ask('Change 18', 'Merge'), 'Merge');
      await closed();
      await waitFor(async () => expect((await statuses())[1]).toEqual(['Change 18', 'Awaiting deployment', expect.stringContaining('Proposed by Ben Hughes'), expect.stringContaining('Approved by Ada Okafor'), expect.stringContaining('Approved by Cy Thomas'), expect.stringContaining('Merged by Ben Hughes')]));
    });
  });

  describe('withdrawing a release', () => {
    it('asks first, under a short title, with every change of the proposal and no warning', async () => {
      await open({ ...OFFER, releases: [PROPOSAL], user: 'ben' });
      const dialogue = await ask('Change 18', 'Withdraw');
      expect(text(within(dialogue).getByRole('heading'))).toBe('Withdraw proposal');
      expect(dialogue.querySelector('.notice')).toBeNull();
      expect(listed(dialogue)).toEqual([
        ['Change 18'],
        ['Change 17'],
      ]);
    });

    it('closes the proposal when it is confirmed, and its changes are available again', async () => {
      const { posted } = await open({ ...OFFER, releases: [PROPOSAL], user: 'ben' });
      confirm(await ask('Change 18', 'Withdraw'), 'Withdraw');
      await closed();
      expect(posted().at(-1)).toEqual({ method: 'POST', path: '/servers/parks-staging/withdraw-release', body: { release: 'release-1' } });
      await waitFor(async () => expect((await statuses()).slice(0, 3).map(([title, status]) => [title, status])).toEqual([['Change 19', 'Available'], ['Change 18', 'Available'], ['Change 17', 'Available']]));
      expect(await buttons()).toEqual([['Change 19', 'Propose'], ['Change 18', 'Propose'], ['Change 17', 'Propose'], ['Change 15']]);
    });

    it('closes a release that was approved and not merged, and its changes are available again', async () => {
      const { posted } = await open({ ...OFFER, releases: [APPROVAL], user: 'ben' });
      confirm(await ask('Change 18', 'Withdraw'), 'Withdraw');
      await closed();
      expect(posted().at(-1)).toEqual({ method: 'POST', path: '/servers/parks-staging/withdraw-release', body: { release: 'release-1' } });
      await waitFor(async () => expect((await statuses()).slice(0, 3).map(([, status]) => status)).toEqual(['Available', 'Available', 'Available']));
    });
  });

  describe('a draft', () => {
    it('is proposed from the dialogue that a release uses, with the same title, and is then awaiting approval', async () => {
      const { posted } = await open({ ...DRAFTS, user: 'ada' });
      const dialogue = await ask('Draft 2', 'Propose');
      expect(text(within(dialogue).getByRole('heading'))).toBe('Propose a release to Development');
      expect(texts(dialogue.querySelector('.branches') as HTMLElement, ':scope > span')).toEqual(['main', 'Migration level 15']);
      expect(listed(dialogue)).toEqual([['Draft 2']]);
      confirm(dialogue, 'Propose');
      await closed();
      expect(posted().at(-1)).toEqual({ method: 'POST', path: '/servers/parks-development/propose-draft', body: { draft: 'draft-2' } });
      await waitFor(async () => expect((await statuses())[0]).toEqual(['Draft 2', 'Awaiting approval', expect.stringContaining('Proposed by you')]));
      expect((await buttons())[0]).toEqual(['Draft 2', 'Withdraw']);
    });

    it('is approved by a user who did not author it, and is then awaiting merge', async () => {
      const { posted } = await open({ ...DRAFTS, user: 'ada' });
      const dialogue = await ask('Draft 1', 'Approve');
      expect(text(within(dialogue).getByRole('heading'))).toBe('Approve the release to Development');
      expect(listed(dialogue)).toEqual([['Draft 1']]);
      confirm(dialogue, 'Approve');
      await closed();
      expect(posted().at(-1)).toEqual({ method: 'POST', path: '/servers/parks-development/approve-draft', body: { draft: 'draft-1' } });
      await waitFor(async () => expect((await statuses()).slice(0, 2)).toEqual([['Draft 2', 'Draft', expect.stringContaining('Prepared')], ['Draft 1', 'Awaiting merge', expect.stringContaining('Proposed by Ben Hughes'), expect.stringContaining('Approved by you')]]));
      expect((await buttons())[1]).toEqual(['Draft 1', 'Merge', 'Reject']);
    });

    it('is merged once it is approved, and is then a change on the branch that is awaiting deployment', async () => {
      const { posted } = await open({ ...DRAFTS, drafts: [APPROVED, PREPARED], user: 'cy' });
      const dialogue = await ask('Draft 1', 'Merge');
      expect(text(within(dialogue).getByRole('heading'))).toBe('Merge the release to Development');
      expect(listed(dialogue)).toEqual([['Draft 1']]);
      confirm(dialogue, 'Merge');
      await closed();
      expect(posted().at(-1)).toEqual({ method: 'POST', path: '/servers/parks-development/merge-draft', body: { draft: 'draft-1' } });
      await waitFor(async () => expect((await statuses()).map(([title, status]) => [title, status])).toEqual([['Draft 2', 'Draft'], ['Draft 1', 'Awaiting deployment'], ['Change 15', 'Deployed']]));
      expect(authorOf(await row('Draft 1'))).toBe('Cy Thomas / Approved on Development by Ada Okafor');
    });

    it('is a draft again once another user rejects it after it was approved', async () => {
      const { posted } = await open({ ...DRAFTS, drafts: [APPROVED, PREPARED], user: 'cy' });
      const dialogue = await ask('Draft 1', 'Reject');
      expect(text(within(dialogue).getByRole('heading'))).toBe('Reject proposal');
      confirm(dialogue, 'Reject');
      await closed();
      expect(posted().at(-1)).toEqual({ method: 'POST', path: '/servers/parks-development/withdraw-draft', body: { draft: 'draft-1' } });
      await waitFor(async () => expect((await statuses())[1]).toEqual(['Draft 1', 'Draft', expect.stringContaining('Prepared')]));
    });

    it('is a draft again once its proposal is withdrawn', async () => {
      const { posted } = await open({ ...DRAFTS, user: 'ben' });
      const dialogue = await ask('Draft 1', 'Withdraw');
      expect(text(within(dialogue).getByRole('heading'))).toBe('Withdraw proposal');
      confirm(dialogue, 'Withdraw');
      await closed();
      expect(posted().at(-1)).toEqual({ method: 'POST', path: '/servers/parks-development/withdraw-draft', body: { draft: 'draft-1' } });
      await waitFor(async () => expect((await statuses())[1]).toEqual(['Draft 1', 'Draft', expect.stringContaining('Prepared')]));
      expect((await buttons())[1]).toEqual(['Draft 1', 'Propose']);
    });

    it('cannot be approved by its author: the refusal of the driver is shown when the hint was wrong', async () => {
      const alter = (driver: { listDrafts: (request: never) => Promise<unknown> }) => {
        const listDrafts = driver.listDrafts.bind(driver);
        driver.listDrafts = async (request) => {
          const answer = (await listDrafts(request)) as { ok: boolean; value: { items: { hints?: unknown }[] } };
          for (const item of answer.value.items) item.hints = { mayApprove: true };
          return answer;
        };
      };
      await open({ ...DRAFTS, user: 'cy', alter: alter as never });
      const dialogue = await ask('Draft 1', 'Approve');
      confirm(dialogue, 'Approve');
      expect(text(await within(dialogue).findByRole('alert'))).toBe('The author of a draft cannot approve it');
      expect((await statuses())[1]?.[1]).toBe('Awaiting approval');
    });

    it('marks the next server at once when it is merged, because the change is then available to it', async () => {
      await open({ ...DRAFTS, drafts: [APPROVED, PREPARED], applied: { development: applied(15), staging: applied(15) }, changes: [DEPLOYED], user: 'ada' });
      await table();
      expect(icon('Staging')).toBeUndefined();
      confirm(await ask('Draft 1', 'Merge'), 'Merge');
      await closed();
      await waitFor(() => expect(icon('Staging')).toBe('marker blue'));
    });
  });

  describe('while an action is on its way, and when it fails', () => {
    function held(operation: 'proposeRelease') {
      let release: () => void = () => {};
      let reached: () => void = () => {};
      const asked = new Promise<void>((resolve) => {
        reached = resolve;
      });
      const alter = (driver: Record<string, (request: never) => Promise<unknown>>) => {
        const real = (driver[operation] as (request: never) => Promise<unknown>).bind(driver);
        driver[operation] = (request) =>
          new Promise((resolve) => {
            release = () => resolve(real(request));
            reached();
          });
      };
      return { alter: alter as never, release: () => asked.then(() => release()) };
    }

    it('disables both buttons of the dialogue until the driver answers', async () => {
      const { alter, release } = held('proposeRelease');
      await open({ ...OFFER, user: 'ada', alter });
      const dialogue = await ask('Change 18', 'Propose');
      const [cancel, propose] = within(dialogue).getAllByRole('button') as HTMLButtonElement[];
      confirm(dialogue, 'Propose');
      await waitFor(() => expect([cancel?.disabled, propose?.disabled]).toEqual([true, true]));
      fireEvent(dialogue, new Event('cancel', { cancelable: true }));
      expect(screen.queryByRole('dialog')).not.toBeNull();
      await release();
      await closed();
    });

    it('leaves the dialogue open with the error in it when the driver fails', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const alter = (driver: { proposeRelease: () => never }) => {
        driver.proposeRelease = () => {
          throw new Error('The repository is down');
        };
      };
      await open({ ...OFFER, user: 'ada', alter: alter as never });
      const dialogue = await ask('Change 18', 'Propose');
      confirm(dialogue, 'Propose');
      const failure = await within(dialogue).findByRole('alert');
      expect([failure.className, text(failure)]).toEqual(['notice error', "The driver '@filby/in-memory-driver' failed"]);
      expect(dialogue.open).toBe(true);
      expect(listed(dialogue)).toHaveLength(2);
    });

    it('shows the error in the dialogue when the changes it would carry cannot be read', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      let pages = 0;
      const alter = (driver: { listChanges: (request: { listing: string }) => Promise<unknown> }) => {
        const listChanges = driver.listChanges.bind(driver);
        driver.listChanges = async (request) => {
          if (request.listing === 'AVAILABLE' && ++pages > 1) throw new Error('The repository is down');
          return listChanges(request);
        };
      };
      await open({ changes: [DEPLOYED, ...many(12)], applied: { development: applied(15), staging: applied(15) }, user: 'ada', options: { pageSize: 5 }, alter: alter as never });
      fireEvent.click(await button('Change 30', 'Propose'));
      const dialogue = await screen.findByRole('dialog');
      expect(text(await within(dialogue).findByRole('alert'))).toBe("The driver '@filby/in-memory-driver' failed");
      expect((within(dialogue).getByRole('button', { name: 'Propose' }) as HTMLButtonElement).disabled).toBe(true);
    });
  });

  describe('reading the changes a dialogue lists', () => {
    type Listing = { listChanges: (request: { listing: string; page: { number: number; size: number } }) => Promise<{ ok: boolean; value: { items: { title: string }[]; more: boolean } }> };
    const LONG: Setup = { changes: [DEPLOYED, ...many(12)], applied: { development: applied(15), staging: applied(15) }, user: 'ada', options: { pageSize: 5 } };
    const available = (sent: { path: string }[]) => sent.map(({ path }) => path).filter((path) => path.includes('/available'));

    function arriving(title: string) {
      let reads = 0;
      return (driver: Listing) => {
        const listChanges = driver.listChanges.bind(driver);
        driver.listChanges = async (request) => {
          if (request.listing !== 'AVAILABLE' || ++reads > 1) return listChanges(request);
          const every = await listChanges({ ...request, page: { number: 1, size: 1000 } });
          const seen = every.value.items.filter((each) => each.title !== title);
          return { ok: true, value: { items: seen.slice(0, request.page.size), more: request.page.size < seen.length } };
        };
      };
    }

    it('ends, and lists every change once, when a change has arrived since the table read its first page', async () => {
      const { sent } = await open({ ...LONG, alter: arriving('Change 31') as never });
      expect(await titles()).toEqual(['Change 30', 'Change 29', 'Change 28', 'Change 27', 'Change 26']);
      const dialogue = await ask('Change 30', 'Propose');
      expect(listed(dialogue).map(([title]) => title)).toEqual([30, 29, 28, 27, 26, 25, 24, 23, 22, 21, 20].map((number) => `Change ${number}`));
      const asked = available(sent).length;
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(available(sent)).toHaveLength(asked);
    });

    it('leaves the table as it was: the rows, and a paging control with no total', async () => {
      await open(LONG);
      await table();
      expect(pager()).toBe('1–5');
      await ask('Change 30', 'Propose');
      expect(pager()).toBe('1–5');
      expect(await titles()).toEqual(['Change 31', 'Change 30', 'Change 29', 'Change 28', 'Change 27']);
    });

    it('stops asking the driver once the dialogue is cancelled', async () => {
      let release: () => void = () => {};
      let reads = 0;
      const alter = (driver: Listing) => {
        const listChanges = driver.listChanges.bind(driver);
        driver.listChanges = async (request) => {
          if (request.listing === 'AVAILABLE' && ++reads === 2) await new Promise<void>((resolve) => (release = resolve));
          return listChanges(request);
        };
      };
      const { sent } = await open({ ...LONG, alter: alter as never });
      await table();
      fireEvent.click(await button('Change 30', 'Propose'));
      const dialogue = await screen.findByRole('dialog');
      await until(() => reads === 2);
      confirm(dialogue, 'Cancel');
      await closed();
      const asked = available(sent).length;
      release();
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(available(sent)).toHaveLength(asked);
    });

    it('shows the reason the driver gave when it refuses to list them', async () => {
      let reads = 0;
      const alter = (driver: Listing) => {
        const listChanges = driver.listChanges.bind(driver);
        driver.listChanges = async (request) => (request.listing === 'AVAILABLE' && ++reads > 1 ? ({ ok: false, refusal: { reason: 'OTHER', message: 'The repository is being moved' } } as never) : listChanges(request));
      };
      await open({ ...LONG, alter: alter as never });
      fireEvent.click(await button('Change 30', 'Propose'));
      expect(text(await within(await screen.findByRole('dialog')).findByRole('alert'))).toBe('The repository is being moved');
    });
  });

  describe('a dialogue and the page behind it', () => {
    function failing() {
      const state = { down: false };
      const alter = (driver: { listChanges: (request: never) => Promise<unknown> }) => {
        const listChanges = driver.listChanges.bind(driver);
        driver.listChanges = async (request) => {
          if (state.down) throw new Error('The repository is down');
          return listChanges(request);
        };
      };
      return { state, alter: alter as never };
    }

    function branchLine() {
      const line = document.querySelector('.branches') as HTMLElement;
      return [line.className, text(line.querySelector('.pending'))];
    }

    it('keeps the table, shows the error on the line of branches, disables the buttons and asks the driver alone every 10 seconds when the driver fails, then turns the error red after 1 minute', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const { state, alter } = failing();
      const { staging } = await open({ ...OFFER, user: 'ada', alter });
      expect((await button('Change 18', 'Propose')).disabled).toBe(false);
      state.down = true;
      fireEvent.click(screen.getByRole('button', { name: /^Refresh/ }));
      await waitFor(() => expect(branchLine()).toEqual(['branches troubled', "Error 502 The driver '@filby/in-memory-driver' failed"]));
      expect((await button('Change 18', 'Propose')).disabled).toBe(true);
      expect(document.querySelector('.server-bar')?.className).toBe('server-bar');
      expect(icon('Staging')).toBe('marker silent');
      expect(text(document.querySelector('.refresh span'))).toBe('10s');
      const reads = staging.reads.length;
      await vi.advanceTimersByTimeAsync(30000);
      expect(staging.reads.length).toBe(reads);
      await vi.advanceTimersByTimeAsync(30000);
      await waitFor(() => expect(branchLine()).toEqual(['branches failed', "Error 502 The driver '@filby/in-memory-driver' failed"]));
      expect(document.querySelector('table.releases')).not.toBeNull();
      expect(text(document.querySelector('.refresh span'))).toBe('60s');
      expect(icon('Staging')).toBe('marker failed');
      state.down = false;
      fireEvent.click(screen.getByRole('button', { name: /^Refresh/ }));
      await waitFor(() => expect(branchLine()).toEqual(['branches', undefined]));
      await waitFor(() => expect(icon('Staging')).not.toBe('marker failed'));
      expect((await button('Change 18', 'Propose')).disabled).toBe(false);
    });

    it('disables the buttons and closes the dialogue while the server does not answer, and enables the buttons when it answers again', async () => {
      const { staging } = await open({ ...OFFER, user: 'ada' });
      await ask('Change 18', 'Propose');
      staging.down = 502;
      fireEvent.click(screen.getByRole('button', { name: /^Refresh/ }));
      await waitFor(() => expect(document.querySelector('.server-bar')?.className).toBe('server-bar troubled'));
      expect((await button('Change 18', 'Propose')).disabled).toBe(true);
      expect(screen.queryByRole('dialog')).toBeNull();
      await vi.advanceTimersByTimeAsync(60000);
      await waitFor(() => expect(document.querySelector('.server-bar')?.className).toBe('server-bar failed'));
      expect((await button('Change 18', 'Propose')).disabled).toBe(true);
      staging.down = undefined;
      fireEvent.click(screen.getByRole('button', { name: /^Refresh/ }));
      await waitFor(() => expect(document.querySelector('.server-bar')?.className).toBe('server-bar'));
      expect((await button('Change 18', 'Propose')).disabled).toBe(false);
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('closes the dialogue when the driver fails, and does not bring it back by itself', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const { state, alter } = failing();
      await open({ ...OFFER, user: 'ada', alter });
      await ask('Change 18', 'Propose');
      state.down = true;
      fireEvent.click(screen.getByRole('button', { name: /^Refresh/ }));
      await waitFor(() => expect(branchLine()[0]).toBe('branches troubled'));
      expect(screen.queryByRole('dialog')).toBeNull();
      state.down = false;
      fireEvent.click(screen.getByRole('button', { name: /^Refresh/ }));
      await waitFor(() => expect(branchLine()[0]).toBe('branches'));
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('shows what the action did even when a refresh that started before it answers after it', async () => {
      let armed = false;
      let release: () => void = () => {};
      const alter = (driver: { listReleases: (request: never) => Promise<unknown> }) => {
        const listReleases = driver.listReleases.bind(driver);
        driver.listReleases = async (request) => {
          const answer = await listReleases(request);
          if (!armed) return answer;
          armed = false;
          await new Promise<void>((resolve) => (release = resolve));
          return answer;
        };
      };
      await open({ ...OFFER, user: 'ada', alter: alter as never });
      const dialogue = await ask('Change 18', 'Propose');
      armed = true;
      fireEvent.click(screen.getByRole('button', { name: /^Refresh/ }));
      await until(() => !armed);
      confirm(dialogue, 'Propose');
      await closed();
      await new Promise((resolve) => setTimeout(resolve, 50));
      release();
      await new Promise((resolve) => setTimeout(resolve, 50));
      await waitFor(async () => expect((await statuses())[1]?.[1]).toBe('Awaiting approval'));
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect((await statuses()).slice(0, 3).map(([, status]) => status)).toEqual(['Blocked by proposal', 'Awaiting approval', 'Awaiting approval']);
    });
  });

  describe('an answer that does not come, or cannot be read', () => {
    function answering(route: string, answer: () => Promise<Response>) {
      const real = fetch;
      vi.stubGlobal('fetch', (input: string | URL, init?: RequestInit) => (String(input).endsWith(route) ? answer() : real(input, init)));
    }

    it('gives up after 30 seconds, says so in the dialogue and lets the user cancel', async () => {
      await open({ ...OFFER, user: 'ada' });
      const dialogue = await ask('Change 18', 'Propose');
      const real = setTimeout;
      vi.stubGlobal('setTimeout', (run: () => void, delay?: number) => real(run, delay === 30000 ? 10 : delay));
      answering('/propose-release', () => new Promise(() => {}));
      confirm(dialogue, 'Propose');
      const failure = await within(dialogue).findByRole('alert');
      expect([failure.className, text(failure)]).toEqual(['notice error', 'No answer within 30 seconds']);
      const [cancel, propose] = within(dialogue).getAllByRole('button') as HTMLButtonElement[];
      expect([cancel?.disabled, propose?.disabled]).toEqual([false, true]);
      confirm(dialogue, 'Cancel');
      await closed();
    });

    it('treats a request that fails before it is answered as it treats one that goes unanswered', async () => {
      const { sent } = await open({ ...OFFER, user: 'ada' });
      const dialogue = await ask('Change 18', 'Propose');
      answering('/propose-release', () => Promise.reject(new TypeError('Load failed')));
      confirm(dialogue, 'Propose');
      const failure = await within(dialogue).findByRole('alert');
      expect([failure.className, text(failure)]).toEqual(['notice error', 'Load failed']);
      const [cancel, propose] = within(dialogue).getAllByRole('button') as HTMLButtonElement[];
      expect([cancel?.disabled, propose?.disabled]).toEqual([false, true]);
      const before = sent.length;
      confirm(dialogue, 'Cancel');
      await closed();
      await until(() => ['/servers/parks-staging/waiting', '/servers/parks-staging/proposal'].every((path) => sent.slice(before).some((each) => each.path === path)));
    });

    it('leaves Confirm enabled when the server answers with an error, because nothing was done', async () => {
      await open({ ...OFFER, user: 'ada' });
      const dialogue = await ask('Change 18', 'Propose');
      answering('/propose-release', async () => new Response(JSON.stringify({ error: 'The driver failed' }), { status: 502, headers: { 'Content-Type': 'application/json' } }));
      confirm(dialogue, 'Propose');
      const failure = await within(dialogue).findByRole('alert');
      expect(text(failure)).toBe('The driver failed');
      expect((within(dialogue).getByRole('button', { name: 'Propose' }) as HTMLButtonElement).disabled).toBe(false);
    });

    it('reads the page and the markers of the other servers again when a dialogue that showed an error is closed', async () => {
      const { sent } = await open({ ...OFFER, user: 'ada' });
      const dialogue = await ask('Change 18', 'Propose');
      const real = setTimeout;
      vi.stubGlobal('setTimeout', (run: () => void, delay?: number) => real(run, delay === 30000 ? 10 : delay));
      answering('/propose-release', () => new Promise(() => {}));
      confirm(dialogue, 'Propose');
      await within(dialogue).findByRole('alert');
      const before = sent.length;
      confirm(dialogue, 'Cancel');
      await closed();
      await until(() => ['/servers/parks-development/waiting', '/servers/parks-staging/waiting', '/servers/parks-staging/proposal'].every((path) => sent.slice(before).some((each) => each.path === path)));
    });

    it('shows an error in the dialogue, and is not left busy, when the answer is not one it understands', async () => {
      await open({ ...OFFER, user: 'ada' });
      const dialogue = await ask('Change 18', 'Propose');
      answering('/propose-release', async () => new Response('{}', { status: 200, headers: { 'Content-Type': 'application/json' } }));
      confirm(dialogue, 'Propose');
      const failure = await within(dialogue).findByRole('alert');
      expect([failure.className, text(failure)]).toEqual(['notice error', 'The answer could not be read']);
      expect((within(dialogue).getByRole('button', { name: 'Cancel' }) as HTMLButtonElement).disabled).toBe(false);
    });
  });

  describe('a page that changes under a button, or while a reading is on its way', () => {
    type Listing = { listChanges: (request: { listing: string; page: { number: number; size: number } }) => Promise<{ ok: boolean; value: { items: { title: string }[]; more: boolean } }> };
    const LONG: Setup = { changes: [DEPLOYED, ...many(12)], applied: { development: applied(15), staging: applied(15) }, user: 'ada', options: { pageSize: 5 } };
    const tinted = async () => [...(await table()).querySelectorAll('tbody tr.chosen')].map((each) => (each.classList.contains('notices') ? 'notice' : text(each.querySelector('.name'))));
    const available = (sent: { path: string }[]) => sent.map(({ path }) => path).filter((path) => path.includes('/available'));

    it('leaves no row tinted once an action confirmed from the keyboard has removed its button', async () => {
      await open({ ...OFFER, user: 'ada' });
      const opener = await button('Change 18', 'Propose');
      opener.focus();
      expect(await tinted()).toEqual(['Change 18', 'notice', 'Change 17']);
      const dialogue = await ask('Change 18', 'Propose');
      within(dialogue).getByRole('button', { name: 'Cancel' }).focus();
      confirm(dialogue, 'Propose');
      await closed();
      await waitFor(async () => expect((await statuses())[1]?.[1]).toBe('Awaiting approval'));
      expect(await tinted()).toEqual([]);
    });

    it('leaves no row tinted when a refresh removes the button under the pointer', async () => {
      const { driver, acting } = await open({ ...OFFER, user: 'ada' });
      fireEvent.mouseEnter(await button('Change 18', 'Propose'));
      expect(await tinted()).toEqual(['Change 18', 'notice', 'Change 17']);
      await driver.proposeRelease({ session: await acting('ben'), server: 'parks-staging', upTo: 'change-19' });
      fireEvent.click(screen.getByRole('button', { name: /^Refresh/ }));
      await waitFor(async () => expect((await statuses())[1]?.[1]).toBe('Awaiting approval'));
      expect((await buttons())[1]).toEqual(['Change 18']);
      expect(await tinted()).toEqual([]);
    });

    it('does not show a reading that was on its way when the action was confirmed, and disables the buttons until the next one arrives', async () => {
      let stage = 0;
      let first: () => void = () => {};
      let second: () => void = () => {};
      const alter = (driver: Listing) => {
        const listChanges = driver.listChanges.bind(driver);
        driver.listChanges = async (request) => {
          if (request.listing === 'AVAILABLE' && stage === 1) {
            stage = 2;
            await new Promise<void>((resolve) => (first = resolve));
          } else if (request.listing === 'PRESENT' && stage === 3) {
            stage = 4;
            await new Promise<void>((resolve) => (second = resolve));
          }
          return listChanges(request);
        };
      };
      await open({ ...OFFER, releases: [APPROVAL], user: 'ben', alter: alter as never });
      const dialogue = await ask('Change 18', 'Merge');
      stage = 1;
      fireEvent.click(screen.getByRole('button', { name: /^Refresh/ }));
      await until(() => stage === 2);
      confirm(dialogue, 'Merge');
      await closed();
      stage = 3;
      first();
      await until(() => stage === 4);
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(await titles()).toEqual(['Change 19', 'Change 18', 'Change 17', 'Change 15']);
      const offered = [...(await table()).querySelectorAll('.acts button')] as HTMLButtonElement[];
      expect(offered.map((each) => [text(each), each.disabled])).toEqual([['Merge', true], ['Withdraw', true]]);
      second();
      await waitFor(async () => expect((await statuses()).slice(0, 3).map(([, status]) => status)).toEqual(['Blocked by deployment', 'Awaiting deployment', 'Awaiting deployment']));
    });

    it('does not put a later page that was asked for before a refresh over what the refresh read', async () => {
      let armed = true;
      let release: () => void = () => {};
      const alter = (driver: Listing) => {
        const listChanges = driver.listChanges.bind(driver);
        driver.listChanges = async (request) => {
          if (request.listing === 'AVAILABLE' && request.page.number === 2 && armed) {
            armed = false;
            const answer = await listChanges(request);
            await new Promise<void>((resolve) => (release = resolve));
            return answer;
          }
          return listChanges(request);
        };
      };
      const { driver, acting } = await open({ ...LONG, alter: alter as never });
      await table();
      fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
      await until(() => !armed);
      await driver.proposeRelease({ session: await acting('ben'), server: 'parks-staging', upTo: 'change-31' });
      fireEvent.click(screen.getByRole('button', { name: /^Refresh/ }));
      await waitFor(async () => expect((await statuses())[0]?.[1]).toBe('Awaiting approval'));
      release();
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect((await statuses()).map(([, status]) => status)).toEqual(Array(5).fill('Awaiting approval'));
    });

    it('lists every change it will carry when a full page of new changes arrives between two of its readings', async () => {
      let shifted = false;
      const alter = (driver: Listing) => {
        const listChanges = driver.listChanges.bind(driver);
        driver.listChanges = async (request) => (request.listing === 'AVAILABLE' && shifted && request.page.number > 1 ? listChanges({ ...request, page: { ...request.page, number: request.page.number - 1 } }) : listChanges(request));
      };
      const { sent } = await open({ ...LONG, alter: alter as never });
      await table();
      shifted = true;
      const before = sent.length;
      const dialogue = await ask('Change 30', 'Propose');
      expect(listed(dialogue).map(([title]) => title)).toEqual([30, 29, 28, 27, 26, 25, 24, 23, 22, 21, 20].map((number) => `Change ${number}`));
      expect(available(sent.slice(before))).toHaveLength(4);
    });

    it('gives up after 100 pages, with an error and no list, when the listing never ends', async () => {
      let endless = false;
      const alter = (driver: Listing) => {
        const listChanges = driver.listChanges.bind(driver);
        driver.listChanges = async (request) => listChanges(request.listing === 'AVAILABLE' && endless ? { ...request, page: { ...request.page, number: 1 } } : request);
      };
      const { sent } = await open({ ...LONG, alter: alter as never });
      await table();
      endless = true;
      const before = sent.length;
      fireEvent.click(await button('Change 30', 'Propose'));
      const dialogue = await screen.findByRole('dialog');
      expect(text(await within(dialogue).findByRole('alert', {}, { timeout: 5000 }))).toBe('The changes could not all be read');
      expect(dialogue.querySelector('ol')).toBeNull();
      expect((within(dialogue).getByRole('button', { name: 'Propose' }) as HTMLButtonElement).disabled).toBe(true);
      expect(available(sent.slice(before))).toHaveLength(100);
    });

    it('keeps the buttons it had when the driver fails to say what the user may do', async () => {
      let failing = false;
      const alter = (driver: { access: (request: never) => Promise<unknown> }) => {
        const access = driver.access.bind(driver);
        driver.access = async (request) => {
          if (failing) throw new Error('The repository is down');
          return access(request);
        };
      };
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const { sent } = await open({ ...OFFER, user: 'ada', alter: alter as never });
      const before = await buttons();
      expect(before.flat()).toContain('Propose');
      failing = true;
      const asked = sent.length;
      fireEvent.click(screen.getByRole('button', { name: /^Refresh/ }));
      await until(() => sent.slice(asked).some(({ path }) => path === '/servers/parks-staging/access'));
      await waitFor(() => expect((screen.getByRole('button', { name: /^Refresh/ }) as HTMLButtonElement).disabled).toBe(false));
      expect(await buttons()).toEqual(before);
    });
  });
});
