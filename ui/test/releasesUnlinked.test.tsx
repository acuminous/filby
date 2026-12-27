import { fireEvent, screen, waitFor, within } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type Setup, applied, change, menu, open, pager, released, requests, row, serverBar, statuses, table, text, titles } from './pipeline';

const REST = 'was merged into the parks-staging branch without a merge commit resulting in the changes table becoming out of step with the server. Proposing, approving and merging the most recent change will bring them back in step.';
const TEXT = `Release #12 ${REST}`;
const UNLINKED = ['marker unlinked', 'A release was merged without a merge commit'];
const PARTIAL = ['marker amber', 'A release is partially deployed'];
const NONE = [undefined, undefined];

const DEPLOYED = released(15, '2026-11-24T10:30:00.000Z', '2026-11-25T10:30:00.000Z');
const OFFERED = change(17, '2026-12-08T16:40:00.000Z');
const NEWER = change(18, '2026-12-09T14:05:00.000Z', { author: 'cy' });

const SQUASHED = { id: 'release-12', server: 'parks-staging', upTo: 'change-17', proposer: 'ben', proposedAt: '2026-12-11T09:40:00.000Z', approvals: [{ approver: 'ada', approvedAt: '2026-12-11T09:45:00.000Z' }], squashed: { merger: 'ben', mergedAt: '2026-12-11T09:50:00.000Z' }, name: '#12', link: 'https://repository.example.com/releases/12' };
const SETUP: Setup = { changes: [DEPLOYED, OFFERED, NEWER], releases: [SQUASHED], applied: { development: applied(15, 17, 18), staging: applied(15) } };

function bar() {
  return document.querySelector('.unlinked-bar');
}

function sentence() {
  return text(bar()?.querySelector('p'));
}

function button() {
  return bar()?.querySelector('button') ?? null;
}

function icon(server: string) {
  const button = menu().getByRole('button', { name: new RegExp(`^${server}`) });
  return [button.querySelector('.icon .marker')?.className, button.querySelector('.sr-only')?.textContent ?? undefined];
}

async function entry(server: string, label: string) {
  const link = within(await menu().findByRole('list', { name: server })).getByRole('link', { name: new RegExp(`^${label}`) });
  const marker = link.querySelector('[role=img]');
  return [marker?.className, marker?.getAttribute('aria-label') ?? undefined];
}

async function act(title: string, name: string) {
  fireEvent.click(within((await row(title)) as HTMLElement).getByRole('button', { name }));
  const dialogue = await screen.findByRole('dialog');
  await waitFor(() => expect(dialogue.querySelector('ol')).not.toBeNull());
  fireEvent.click(within(dialogue).getByRole('button', { name }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
}

describe('A release that was merged without a merge commit', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-12-11T10:00:00.000Z'), toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe('on the Releases page of the server that received it', () => {
    it('is named in one bar between the branches and the table, with a link to the release', async () => {
      await open(SETUP);
      const changes = await table();
      expect(sentence()).toBe(TEXT);
      expect(bar()?.previousElementSibling?.className).toBe('branches');
      expect(bar()?.nextElementSibling).toBe(changes.parentElement);
      const link = bar()?.querySelector('a');
      expect([text(link), link?.getAttribute('href'), link?.getAttribute('target'), link?.getAttribute('rel')]).toEqual(['Release #12', 'https://repository.example.com/releases/12', '_blank', 'noreferrer']);
      expect(document.querySelectorAll('.unlinked-bar')).toHaveLength(1);
      expect(document.querySelectorAll('table.releases .notice')).toHaveLength(0);
      expect(await titles()).toEqual(['Change 18', 'Change 17', 'Change 15']);
    });

    it('has no button, though the row of the most recent change offers Propose', async () => {
      await open({ ...SETUP, user: 'ben' });
      await waitFor(async () => expect(within((await row('Change 18')) as HTMLElement).queryByRole('button', { name: 'Propose' })).not.toBeNull());
      expect([sentence(), button()]).toEqual([TEXT, null]);
    });

    it('leaves its changes available, with nothing said under any of them', async () => {
      await open({ ...SETUP, user: 'ada' });
      expect(await statuses()).toEqual([
        ['Change 18', 'Available'],
        ['Change 17', 'Available'],
        ['Change 15', 'Deployed', expect.stringContaining('Proposed by Ben Hughes'), expect.stringContaining('Approved by Ada Okafor'), expect.stringContaining('Merged by Ada Okafor'), expect.stringContaining('Deployed')],
      ]);
      expect(text(serverBar())).toContain('Up to date');
    });

    it('is named without a link when the driver gives none', async () => {
      const { link, ...unlinked } = SQUASHED;
      await open({ ...SETUP, releases: [unlinked] });
      await table();
      expect([sentence(), bar()?.querySelector('a')]).toEqual([TEXT, null]);
    });

    it('is not a link to an address that is not a web address', async () => {
      await open({ ...SETUP, releases: [{ ...SQUASHED, link: 'javascript:alert(1)' }] });
      await table();
      expect([sentence(), bar()?.querySelector('a')]).toEqual([TEXT, null]);
    });

    it('is called a release when the driver gives it no name', async () => {
      const { name, ...unnamed } = SQUASHED;
      await open({ ...SETUP, releases: [unnamed] });
      await table();
      expect([sentence(), text(bar()?.querySelector('a'))]).toEqual([`A release ${REST}`, 'A release']);
    });

    it('stays above every page of the table', async () => {
      const offered = Array.from({ length: 6 }, (_, index) => change(17 + index, `2026-12-0${index + 2}T10:00:00.000Z`));
      await open({ ...SETUP, changes: [DEPLOYED, ...offered], applied: { development: applied(15, 17, 18, 19, 20, 21, 22), staging: applied(15) } });
      await table();
      expect(sentence()).toBe(TEXT);
      fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
      await waitFor(() => expect(pager()).toMatch(/^6/));
      expect(sentence()).toBe(TEXT);
    });

    it('is not shown for a release that is proposed', async () => {
      const { squashed, ...proposed } = SQUASHED;
      await open({ ...SETUP, releases: [proposed] });
      expect((await titles()).length).toBe(3);
      expect(bar()).toBeNull();
    });

    it('is not asked for, or shown, on the page of a server with no upstream', async () => {
      const { sent } = await open({ ...SETUP, url: '/parks-development/releases' });
      await table();
      expect(bar()).toBeNull();
      expect(requests(sent, 'parks-development').filter((path) => path.startsWith('unlinked'))).toEqual([]);
    });

    it('keeps the table, without the warning, when the driver refuses to say', async () => {
      const alter = (driver: { listReleases: (request: { state?: string }) => Promise<unknown> }) => {
        const listReleases = driver.listReleases.bind(driver);
        driver.listReleases = async (request) => (request.state === 'MERGED' ? { ok: false, refusal: { reason: 'OTHER', message: 'The releases cannot be read' } } : listReleases(request));
      };
      await open({ ...SETUP, alter: alter as never });
      expect(await titles()).toEqual(['Change 18', 'Change 17', 'Change 15']);
      expect(bar()).toBeNull();
      expect(screen.queryByRole('alert')).toBeNull();
    });

    it('goes, with its marker, once a later release that carries its changes is merged from the page', async () => {
      const { acting, driver } = await open({ ...SETUP, user: 'ben' });
      await table();
      expect(sentence()).toBe(TEXT);
      await waitFor(() => expect(icon('Staging')).toEqual(UNLINKED));
      await act('Change 18', 'Propose');
      await waitFor(async () => expect((await statuses())[0]?.[1]).toBe('Awaiting approval'));
      expect(sentence()).toBe(TEXT);
      const [proposal] = ((await driver.listReleases({ session: await acting('ada'), server: 'parks-staging', state: 'PROPOSED', page: { number: 1, size: 1 } })) as { value: { items: { id: string }[] } }).value.items;
      await driver.approveRelease({ session: await acting('ada'), server: 'parks-staging', release: proposal?.id ?? '' });
      fireEvent.click(screen.getByRole('button', { name: /^Refresh/ }));
      await waitFor(async () => expect((await statuses())[0]?.[1]).toBe('Awaiting merge'));
      await act('Change 18', 'Merge');
      await waitFor(() => expect(bar()).toBeNull());
      expect(await titles()).toEqual(['Change 18', 'Change 17', 'Change 15']);
      await waitFor(() => expect(icon('Staging')).not.toEqual(UNLINKED));
      expect(await entry('Staging', 'Releases')).not.toEqual(UNLINKED);
    });
  });

  describe('in the menu', () => {
    const elsewhere = { ...SETUP, url: '/parks-staging/projections' };

    it('puts an amber marker on the icon of the server and on its Releases entry, for a visitor who is not signed in too', async () => {
      await open(elsewhere);
      await waitFor(() => expect(icon('Staging')).toEqual(UNLINKED));
      expect(await entry('Staging', 'Releases')).toEqual(UNLINKED);
      expect(icon('Development')).toEqual(NONE);
    });

    it('takes the place of the blue marker for a user who could propose its changes', async () => {
      const { sent } = await open({ ...elsewhere, user: 'ada' });
      await waitFor(() => expect(icon('Staging')).toEqual(UNLINKED));
      expect(await entry('Staging', 'Releases')).toEqual(UNLINKED);
      expect(requests(sent, 'parks-staging').filter((path) => path.startsWith('waiting'))).not.toEqual([]);
    });

    it('gives way to the marker of a partially deployed release', async () => {
      const partial = released(16, '2026-12-05T11:20:00.000Z', '2026-12-11T08:10:00.000Z', { migrations: [{ namespace: 'default', level: 16, name: '0016.change.yaml' }, { namespace: 'default', level: 20, name: '0020.change.yaml' }] });
      await open({ ...elsewhere, changes: [DEPLOYED, partial, OFFERED, NEWER], applied: { development: applied(15, 16, 17, 18, 20), staging: applied(15, 16) } });
      await waitFor(() => expect(icon('Staging')).toEqual(PARTIAL));
    });

    it('is taken from the Releases page while that page is on screen', async () => {
      const { sent } = await open(SETUP);
      await table();
      await waitFor(() => expect(icon('Staging')).toEqual(UNLINKED));
      expect(await entry('Staging', 'Releases')).toEqual(UNLINKED);
      expect(requests(sent, 'parks-staging').filter((path) => path.startsWith('unlinked'))).toHaveLength(1);
    });
  });
});
