import { fireEvent, screen, waitFor, within } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { type Setup, applied, change, draft, open, pager, released, row, statuses, text, texts, titles } from './pipeline';

const MIGRATIONS = 'This change includes migrations not yet deployed to Development';
const CODE = 'This change includes code not yet deployed to Development';
const BOTH = 'This change includes migrations and code not yet deployed to Development';
const UNREAD = "Error retrieving this change's package version";
const DEVELOPMENT_ERROR = 'Error retrieving Development server package version';
const STAGING_ERROR = 'Error retrieving Staging server package version';

const DEPLOYED = released(15, '2026-11-24T10:30:00.000Z', '2026-11-25T10:30:00.000Z', { packageVersion: '1.4.0' });
const MIGRATED = change(17, '2026-12-08T16:40:00.000Z', { packageVersion: '1.4.0' });
const CODED = change(18, '2026-12-09T14:05:00.000Z', { author: 'cy', migrations: [], changeTypes: ['CODE'], packageVersion: '1.5.0' });
const MIXED = change(19, '2026-12-10T09:00:00.000Z', { changeTypes: ['MIGRATIONS', 'CODE'], packageVersion: '1.6.0' });

const OFFER: Setup = { changes: [DEPLOYED, MIGRATED, CODED, MIXED], applied: { development: applied(15), staging: applied(15) }, versions: { development: ['1.4.0'], staging: ['1.4.0'] }, packageVersions: true, user: 'ada' };
const PROPOSAL = { id: 'release-1', server: 'staging', upTo: 'change-19', proposer: 'ben', proposedAt: '2026-12-11T09:40:00.000Z' };
const LONG: Setup = { changes: [DEPLOYED, ...many(12)], applied: { development: applied(15), staging: applied(15) }, versions: { development: ['1.4.0'], staging: ['1.4.0'] }, packageVersions: true, user: 'ada', options: { pageSize: 5 } };

type Versioned = { getPackageVersion?: (request: { change: string }) => Promise<unknown> };

function many(count: number, from = 20) {
  return Array.from({ length: count }, (_, index) => change(from + index, new Date(Date.UTC(2026, 11, 10, 10) + index * 60000).toISOString(), { changeTypes: ['MIGRATIONS' as const, 'CODE' as const], packageVersion: `2.${index}.0` }));
}

function refusing(...ids: string[]) {
  return ((driver: Versioned) => {
    const read = driver.getPackageVersion?.bind(driver);
    driver.getPackageVersion = async (request) => (ids.includes(request.change) ? { ok: false, refusal: { reason: 'NOT_FOUND', message: 'No package.json' } } : read?.(request));
  }) as never;
}

function gated() {
  const waiting: (() => void)[] = [];
  const gate = {
    closed: false,
    open: () => {
      gate.closed = false;
      for (const resolve of waiting.splice(0)) resolve();
    },
  };
  const alter = (driver: Versioned) => {
    const read = driver.getPackageVersion?.bind(driver);
    driver.getPackageVersion = async (request) => {
      if (gate.closed) await new Promise<void>((resolve) => waiting.push(resolve));
      return read?.(request);
    };
  };
  return { alter: alter as never, gate };
}

function tags(found: Element | null | undefined) {
  return texts(found as Element, ':scope > .name, :scope > .level, :scope > .version');
}

async function pageTags(title: string) {
  return tags((await row(title)).querySelector('td.change'));
}

async function versioned(...named: string[]) {
  await waitFor(async () => {
    for (const title of named) expect(await pageTags(title)).toContainEqual(expect.stringContaining('Package version'));
  });
}

async function ask(title: string, name: string) {
  fireEvent.click(within((await row(title)) as HTMLElement).getByRole('button', { name }));
  const dialogue = await screen.findByRole('dialog');
  await waitFor(() => expect(dialogue.querySelector('ol')).not.toBeNull());
  return dialogue as HTMLDialogElement;
}

function items(dialogue: HTMLElement) {
  return [...dialogue.querySelectorAll('ol > li')];
}

function listedTags(dialogue: HTMLElement) {
  return items(dialogue).map((each) => tags(each.querySelector('.change')));
}

function notices(dialogue: HTMLElement) {
  return items(dialogue).map((each) => [text(each.querySelector('.name')), ...[...each.querySelectorAll(':scope > .notice')].map((notice) => `${notice.className}: ${text(notice)}`)]);
}

function notes(dialogue: HTMLElement) {
  return texts(dialogue, ':scope > .version-error-row .notice.error');
}

function press(dialogue: HTMLElement, name: string) {
  fireEvent.click(within(dialogue).getByRole('button', { name }));
}

async function closed() {
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
}

async function refresh() {
  const button = screen.getByRole('button', { name: 'Refresh' }) as HTMLButtonElement;
  await waitFor(() => expect(button.disabled).toBe(false));
  fireEvent.click(button);
}

function asked(sent: { path: string }[], from = 0) {
  return sent
    .slice(from)
    .map(({ path }) => path)
    .filter((path) => path.includes('/package-versions'))
    .map((path) => path.split('change=')[1]);
}

describe('Package versions in the dialogues of the Releases page', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date('2026-12-11T10:00:00.000Z'), toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe('the tags of a listed change', () => {
    const TAGS = [
      ['Change 19', 'Migration level 19', 'Package version 1.6.0'],
      ['Change 18', 'Package version 1.5.0'],
      ['Change 17', 'Migration level 17'],
    ];

    it('are its migration level and its package version in the Propose dialogue, as on the page', async () => {
      await open(OFFER);
      await versioned('Change 19', 'Change 18');
      const dialogue = await ask('Change 19', 'Propose');
      expect(listedTags(dialogue)).toEqual(TAGS);
      expect(listedTags(dialogue)).toEqual([await pageTags('Change 19'), await pageTags('Change 18'), await pageTags('Change 17')]);
      expect(items(dialogue).map((each) => each.querySelector('.version svg')?.getAttribute('class'))).toEqual([expect.stringContaining('lucide-package'), expect.stringContaining('lucide-package'), undefined]);
    });

    it('are the same in the Approve dialogue', async () => {
      await open({ ...OFFER, releases: [PROPOSAL] });
      await versioned('Change 19', 'Change 18');
      expect(listedTags(await ask('Change 19', 'Approve'))).toEqual(TAGS);
    });

    it('are the same in the Withdraw dialogue', async () => {
      await open({ ...OFFER, releases: [PROPOSAL], user: 'ben' });
      await versioned('Change 19', 'Change 18');
      expect(listedTags(await ask('Change 19', 'Withdraw'))).toEqual(TAGS);
    });

    it('have no package version when the driver reads none', async () => {
      await open({ ...OFFER, packageVersions: false });
      expect(listedTags(await ask('Change 19', 'Propose'))).toEqual([['Change 19', 'Migration level 19'], ['Change 18'], ['Change 17', 'Migration level 17']]);
    });
  });

  describe('the warnings under a listed change', () => {
    const WARNED = [
      ['Change 19', `notice warning: ${BOTH}`],
      ['Change 18', `notice warning: ${CODE}`],
      ['Change 17', `notice warning: ${MIGRATIONS}`, `notice error: ${UNREAD}`],
    ];

    it('are the migrations warning, the code warning, the combined warning and the version error of the change, in the Propose dialogue', async () => {
      await open({ ...OFFER, alter: refusing('change-17') });
      await versioned('Change 19', 'Change 18');
      const dialogue = await ask('Change 19', 'Propose');
      await waitFor(() => expect(notices(dialogue)).toEqual(WARNED));
      expect(listedTags(dialogue)[2]).toEqual(['Change 17', 'Migration level 17']);
    });

    it('are the same in the Approve dialogue', async () => {
      await open({ ...OFFER, releases: [PROPOSAL], alter: refusing('change-17') });
      await versioned('Change 19', 'Change 18');
      const dialogue = await ask('Change 19', 'Approve');
      await waitFor(() => expect(notices(dialogue)).toEqual(WARNED));
    });

    it('are left out of the Withdraw dialogue', async () => {
      await open({ ...OFFER, releases: [PROPOSAL], user: 'ben', alter: refusing('change-17') });
      await versioned('Change 19', 'Change 18');
      const dialogue = await ask('Change 19', 'Withdraw');
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(notices(dialogue)).toEqual([['Change 19'], ['Change 18'], ['Change 17']]);
    });

    it('have no code warning once the upstream server runs the package version of the change', async () => {
      await open({ ...OFFER, versions: { development: ['1.5.0'], staging: ['1.4.0'] } });
      await versioned('Change 19', 'Change 18');
      expect(notices(await ask('Change 19', 'Propose'))).toEqual([['Change 19', `notice warning: ${BOTH}`], ['Change 18'], ['Change 17', `notice warning: ${MIGRATIONS}`]]);
    });
  });

  describe('the line of branches and the errors under it', () => {
    it('gives the migration level and the package version of the server', async () => {
      await open(OFFER);
      const dialogue = await ask('Change 19', 'Propose');
      expect(texts(dialogue.querySelector('.branches') as HTMLElement, ':scope > span')).toEqual(['main', 'staging', 'Migration level 15', 'Package version 1.4.0']);
      expect(notes(dialogue)).toEqual([]);
    });

    it('says that the version of the upstream server could not be retrieved, as the page does', async () => {
      await open({ ...OFFER, instances: { development: 500 } });
      expect(notes(await ask('Change 19', 'Propose'))).toEqual([DEVELOPMENT_ERROR]);
      expect(texts(document, '.page-header .version-error-row .notice.error')).toEqual([DEVELOPMENT_ERROR]);
    });

    it('says that the version of the server could not be retrieved', async () => {
      await open({ ...OFFER, instances: { staging: 500 } });
      const dialogue = await ask('Change 19', 'Propose');
      expect(notes(dialogue)).toEqual([STAGING_ERROR]);
      expect(dialogue.querySelector('.branches + .version-error-row')).not.toBeNull();
    });

    it('says both in the Approve dialogue when neither could be retrieved', async () => {
      await open({ ...OFFER, releases: [PROPOSAL], instances: { development: 500, staging: 500 } });
      expect(notes(await ask('Change 19', 'Approve'))).toEqual([DEVELOPMENT_ERROR, STAGING_ERROR]);
    });

    it('says neither in the Withdraw dialogue', async () => {
      await open({ ...OFFER, releases: [PROPOSAL], user: 'ben', instances: { development: 500, staging: 500 } });
      expect(notes(await ask('Change 19', 'Withdraw'))).toEqual([]);
    });
  });

  describe('the package versions of the changes on later pages of the table', () => {
    const LATER = [26, 25, 24, 23, 22, 21, 20].map((number) => `change-${number}`);

    it('are read for the dialogue, one request for each change that the page has not read', async () => {
      const { sent } = await open(LONG);
      await versioned('Change 31', 'Change 30', 'Change 29', 'Change 28', 'Change 27');
      const before = sent.length;
      const dialogue = await ask('Change 30', 'Propose');
      await waitFor(() => expect(listedTags(dialogue).every((each) => each.length === 3)).toBe(true));
      expect(listedTags(dialogue).map((each) => each.at(-1))).toEqual([10, 9, 8, 7, 6, 5, 4, 3, 2, 1, 0].map((minor) => `Package version 2.${minor}.0`));
      expect(asked(sent, before).sort()).toEqual([...LATER].sort());
    });

    it('do not hold the list back: the changes are listed first and each tag appears when its version arrives', async () => {
      const { alter, gate } = gated();
      await open({ ...LONG, alter });
      await versioned('Change 31', 'Change 30', 'Change 29', 'Change 28', 'Change 27');
      gate.closed = true;
      const dialogue = await ask('Change 30', 'Propose');
      expect(listedTags(dialogue).map((each) => each.length)).toEqual([3, 3, 3, 3, 2, 2, 2, 2, 2, 2, 2]);
      expect((within(dialogue).getByRole('button', { name: 'Propose' }) as HTMLButtonElement).disabled).toBe(false);
      gate.open();
      await waitFor(() => expect(listedTags(dialogue).every((each) => each.length === 3)).toBe(true));
    });

    it('show the version error of a change that the driver could not read', async () => {
      await open({ ...LONG, alter: refusing('change-22') });
      const dialogue = await ask('Change 30', 'Propose');
      await waitFor(() => expect(notices(dialogue).find(([title]) => title === 'Change 22')).toEqual(['Change 22', `notice warning: ${MIGRATIONS}`, `notice error: ${UNREAD}`]));
    });

    it('leave the page as it was, and the page reads them itself when it reaches them', async () => {
      const { sent } = await open(LONG);
      await versioned('Change 31', 'Change 30', 'Change 29', 'Change 28', 'Change 27');
      const dialogue = await ask('Change 30', 'Propose');
      await waitFor(() => expect(listedTags(dialogue).every((each) => each.length === 3)).toBe(true));
      expect(pager()).toBe('1–5');
      expect(await titles()).toEqual(['Change 31', 'Change 30', 'Change 29', 'Change 28', 'Change 27']);
      press(dialogue, 'Cancel');
      await closed();
      const before = sent.length;
      fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
      await waitFor(async () => expect(await titles()).toContain('Change 26'));
      await versioned('Change 26', 'Change 22');
      expect(asked(sent, before).sort()).toEqual(['change-22', 'change-23', 'change-24', 'change-25', 'change-26']);
    });

    it('are not asked for once the dialogue is cancelled, beyond those already on their way', async () => {
      const { alter, gate } = gated();
      const { sent } = await open({ ...LONG, alter });
      await versioned('Change 31', 'Change 30', 'Change 29', 'Change 28', 'Change 27');
      gate.closed = true;
      const before = sent.length;
      const dialogue = await ask('Change 30', 'Propose');
      await waitFor(() => expect(asked(sent, before)).toHaveLength(4));
      press(dialogue, 'Cancel');
      await closed();
      gate.open();
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(asked(sent, before)).toHaveLength(4);
    });

    it('are not asked for a draft, which has none', async () => {
      const prepared = { ...draft(2, '2026-12-11T09:40:00.000Z'), packageVersion: '1.4.1' };
      const { sent } = await open({ changes: [{ ...DEPLOYED, changeTypes: ['MIGRATIONS', 'CODE'] }], drafts: [prepared], applied: { development: applied(15) }, versions: { development: ['1.4.0'] }, packageVersions: true, user: 'ada', url: '/development/releases' });
      await versioned('Change 15');
      const before = sent.length;
      const dialogue = await ask('Draft 2', 'Propose');
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(asked(sent, before)).toEqual([]);
      expect(listedTags(dialogue)).toEqual([['Draft 2']]);
    });

    it('do not make the dialogue ready again when one arrives while the action is on its way', async () => {
      const { alter, gate } = gated();
      let release: () => void = () => {};
      const held = (driver: { proposeRelease: (request: never) => Promise<unknown> }) => {
        (alter as (driver: unknown) => void)(driver);
        const real = driver.proposeRelease.bind(driver);
        driver.proposeRelease = (request) => new Promise((resolve) => (release = () => resolve(real(request))));
      };
      await open({ ...LONG, alter: held as never });
      await versioned('Change 31', 'Change 30', 'Change 29', 'Change 28', 'Change 27');
      gate.closed = true;
      const dialogue = await ask('Change 30', 'Propose');
      press(dialogue, 'Propose');
      const disabled = () => (within(dialogue).getAllByRole('button') as HTMLButtonElement[]).map((each) => each.disabled);
      await waitFor(() => expect(disabled()).toEqual([true, true]));
      gate.open();
      await waitFor(() => expect(listedTags(dialogue).every((each) => each.length === 3)).toBe(true));
      expect(disabled()).toEqual([true, true]);
      release();
      await closed();
    });
  });

  describe('after a release is approved', () => {
    it('reads Awaiting deployment for a change that includes code until the server runs its package version', async () => {
      const { staging } = await open({ ...OFFER, releases: [PROPOSAL] });
      await versioned('Change 19', 'Change 18');
      press(await ask('Change 19', 'Approve'), 'Approve');
      await closed();
      const standing = async () => (await statuses()).slice(0, 3).map(([title, status]) => [title, status]);
      await waitFor(async () => expect(await standing()).toEqual([['Change 19', 'Awaiting deployment'], ['Change 18', 'Awaiting deployment'], ['Change 17', 'Awaiting deployment']]));
      expect(await pageTags('Change 18')).toEqual(['Change 18', 'Package version 1.5.0']);
      staging.applied = applied(15, 17, 19);
      await refresh();
      await waitFor(async () => expect(await standing()).toEqual([['Change 19', 'Awaiting deployment'], ['Change 18', 'Awaiting deployment'], ['Change 17', 'Deployed']]));
      staging.versions = ['1.5.0'];
      await refresh();
      await waitFor(async () => expect(await standing()).toEqual([['Change 19', 'Awaiting deployment'], ['Change 18', 'Deployed'], ['Change 17', 'Deployed']]));
      staging.versions = ['1.6.0'];
      await refresh();
      await waitFor(async () => expect(await standing()).toEqual([['Change 19', 'Deployed'], ['Change 18', 'Deployed'], ['Change 17', 'Deployed']]));
    });

    it('reads Awaiting deployment at once for a change from a later page, whose package version only the dialogue had read', async () => {
      const { alter, gate } = gated();
      const coded = many(12).map((each) => ({ ...each, migrations: [], changeTypes: ['CODE' as const] }));
      await open({ ...LONG, changes: [DEPLOYED, ...coded], releases: [{ ...PROPOSAL, upTo: 'change-26' }], alter });
      await versioned('Change 31');
      fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
      await versioned('Change 26', 'Change 22');
      const dialogue = await ask('Change 26', 'Approve');
      await waitFor(() => expect(listedTags(dialogue).every((each) => each.length === 2)).toBe(true));
      gate.closed = true;
      press(dialogue, 'Approve');
      await closed();
      await waitFor(async () => expect((await statuses()).map(([, status]) => status)).toContain('Awaiting deployment'));
      fireEvent.click(screen.getByRole('button', { name: 'Next page' }));
      await waitFor(async () => expect(await titles()).toContain('Change 20'));
      expect((await statuses()).map(([title, status]) => [title, status])).toEqual([['Change 21', 'Awaiting deployment'], ['Change 20', 'Awaiting deployment'], ['Change 15', 'Deployed']]);
      gate.open();
    });

    it('reads Awaiting approval, with the tags, straight after a release is proposed', async () => {
      await open(OFFER);
      await versioned('Change 19', 'Change 18');
      press(await ask('Change 19', 'Propose'), 'Propose');
      await closed();
      await waitFor(async () => expect((await statuses()).slice(0, 3).map(([, status]) => status)).toEqual(['Awaiting approval', 'Awaiting approval', 'Awaiting approval']));
      expect(await pageTags('Change 18')).toEqual(['Change 18', 'Package version 1.5.0']);
    });
  });
});
