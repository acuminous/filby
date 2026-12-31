import path from 'node:path';
import { createControlledDriver } from '@filby/in-memory-driver';
import { fireEvent, screen, waitFor, within } from '@testing-library/preact';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createUi } from '../lib/index.js';
import { browse } from './browser';
import { polling } from './fixtures';
import { menu, row, rows, text, texts } from './pipeline';
import { renderAt } from './render';

const DIST = path.resolve(import.meta.dirname, 'fixtures/dist');
const DRIVER = '@filby/in-memory-driver';
const SERVER = 'parks-development';
const FOLDER = 'data/migrations';
const NOW = '2026-12-11T10:00:00.000Z';
const NAMES = { ada: 'Ada Okafor', ben: 'Ben Hughes', cy: 'Cy Thomas' };
const EVERYTHING = ['READ_CHANGES', 'READ_DRAFTS', 'CREATE_DRAFT', 'UPDATE_DRAFT', 'PROPOSE_DRAFT', 'APPROVE_DRAFT', 'MERGE_DRAFT', 'WITHDRAW_DRAFT'];
const JUNE = '2027-06-01T00:00:00Z';
const MAY = '2027-05-01T00:00:00Z';

type UserName = keyof typeof NAMES;
type Setup = { user?: UserName; proposed?: boolean; approved?: boolean; access?: string[] };

const changeSet = (entity: string, effective: string) => JSON.stringify([{ operation: 'ADD_CHANGE_SET', description: `${entity} changes`, effective, changes: [{ entity: `${entity}@1`, action: 'SET', data: [{ code: 'A' }] }] }]);

function filby() {
  const answer = (body: unknown, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { headers: { 'Content-Type': 'application/json', ...headers } });
  return {
    fetchProjections: async () => answer([]),
    fetchAdmin: async (request: Request) => {
      const { pathname } = new URL(request.url);
      if (pathname.endsWith('/status')) return answer({ hooks: [], notifications: { instance: polling({ lastSuccessfulPollAt: NOW }) } });
      if (pathname.endsWith('/instances')) return answer([{ id: '00000000-0000-4000-8000-000000000000', version: '1.0.0', started: NOW, refreshed: NOW }]);
      return answer([], { 'X-Total-Count': '0' });
    },
  };
}

async function open({ user = 'ada', proposed = false, approved = false, access = EVERYTHING }: Setup = {}) {
  const configuration = {
    users: Object.entries(NAMES).map(([userName, name]) => ({ userName, name, password: userName })),
    servers: [{ name: SERVER, branch: 'main' }],
    migrations: [{ folder: FOLDER }],
    access: { nobody: { [SERVER]: ['READ_CHANGES'] }, users: Object.fromEntries(Object.keys(NAMES).map((userName) => [userName, { [SERVER]: userName === user ? access : EVERYTHING }])) },
  };
  const { driver, controller } = createControlledDriver(configuration as never);
  const space = { name: 'Parks', source: { driver: DRIVER }, drafts: { migrations: `${FOLDER}/` }, environments: [{ name: 'Development', filby: filby(), branch: 'main' }] };
  const browser = browse(createUi({ dist: DIST, spaces: [space], drivers: { [DRIVER]: driver }, workbook: { timezone: 'Europe/London' } } as never));
  const created = await driver.createDraft?.({ session: await session(driver, 'ada'), server: SERVER, title: 'Park names', comment: '', folder: FOLDER, migrations: [{ migration: { name: 'park-names.yaml', content: changeSet('Park', JUNE) }, files: [] }], proposed });
  if (!created?.ok) throw new Error('The draft was not created');
  if (approved) await controller.as('ben').approveDraft(SERVER, created.value.id);
  const merges = (entity: string, effective: string) => {
    const level = (controller.state().servers[0]?.changes.length ?? 0) + 1;
    controller.changeArrives(SERVER, { author: 'ben', title: `${entity} changes`, comment: '', migrations: [{ namespace: 'default', level, name: `000${level}.${entity.toLowerCase()}-changes.yaml`, content: changeSet(entity, effective) }], changeTypes: ['MIGRATIONS'], packageVersion: '1.0.0' } as never);
  };
  const show = async () => {
    await fetch('/drivers/filby-in-memory-driver/sign-in', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userName: user, password: user }) });
    renderAt(`/${SERVER}/releases`);
  };
  return { ...browser, controller, merges, show };
}

async function session(driver: ReturnType<typeof createControlledDriver>['driver'], userName: UserName) {
  const step = await driver.signIn({ method: 'PASSWORD', userName, password: userName });
  if (!step.ok || step.value.status !== 'SIGNED_IN') throw new Error(`${userName} could not sign in`);
  return step.value.session;
}

async function behind(setup: Setup = {}) {
  const opened = await open(setup);
  opened.merges('Beach', MAY);
  await opened.show();
  return opened;
}

async function overtaken(setup: Setup = {}) {
  const opened = await open(setup);
  opened.merges('Park', MAY);
  await opened.show();
  return opened;
}

async function draft() {
  const found = await row('Park names');
  return { status: text(found.querySelector('td.standing > div:first-child')), mark: texts(found, 'td.standing .currency'), files: texts(found, '.files li'), buttons: texts(found, '.acts button') };
}

async function ask() {
  fireEvent.click(within((await row('Park names')) as HTMLElement).getByRole('button', { name: 'Update' }));
  const dialogue = await screen.findByRole('dialog');
  await waitFor(() => expect(dialogue.querySelector('ol')).not.toBeNull());
  return dialogue as HTMLDialogElement;
}

function confirm(dialogue: HTMLElement, name: string) {
  fireEvent.click(within(dialogue).getByRole('button', { name }));
}

describe('A draft made in Filby UI, on the Releases page', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: new Date(NOW), toFake: ['Date', 'setInterval', 'clearInterval'] });
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  describe('that is current', () => {
    it('has no mark, and offers what its status allows', async () => {
      const { show } = await open();
      await show();
      expect(await draft()).toEqual({ status: 'Draft', mark: [], files: ['0001.park-names.yaml'], buttons: ['Propose'] });
    });
  });

  describe('that is behind', () => {
    it('is marked Behind beneath its status, and offers Update before Propose', async () => {
      await behind();
      expect(await draft()).toEqual({ status: 'Draft', mark: ['Behind'], files: ['0001.park-names.yaml'], buttons: ['Update', 'Propose'] });
      expect((await row('Park names')).querySelector('.currency .badge')?.className).toBe('badge badge-sm badge-soft badge-warning');
    });

    it('offers Update and Withdraw to its author once it is proposed', async () => {
      await behind({ proposed: true });
      expect(await draft()).toMatchObject({ status: 'Awaiting approval', mark: ['Behind'], buttons: ['Update', 'Withdraw'] });
    });

    it('offers Update and Reject, and not Approve, to someone who could approve it once it is current', async () => {
      await behind({ user: 'ben', proposed: true });
      expect(await draft()).toMatchObject({ status: 'Awaiting approval', mark: ['Behind'], buttons: ['Update', 'Reject'] });
    });

    it('offers Update and Reject, and not Merge, once it is approved', async () => {
      await behind({ user: 'cy', proposed: true, approved: true });
      expect(await draft()).toMatchObject({ status: 'Awaiting merge', mark: ['Behind'], buttons: ['Update', 'Reject'] });
    });

    it('does not offer Update to a user without the access to update a draft', async () => {
      await behind({ access: EVERYTHING.filter((member) => member !== 'UPDATE_DRAFT') });
      expect(await draft()).toMatchObject({ mark: ['Behind'], buttons: ['Propose'] });
    });

    it('offers nothing to a visitor who has not signed in', async () => {
      const opened = await open({ access: EVERYTHING });
      opened.merges('Beach', MAY);
      renderAt(`/${SERVER}/releases`);
      await waitFor(async () => expect((await rows()).map((each) => text(each.querySelector('.name')))).toEqual(['Beach changes']));
      expect(texts(document.body, '.acts button')).toEqual([]);
    });

    it('puts the mark and the buttons beneath the author where the table has no Status column', async () => {
      const opened = await open();
      opened.merges('Beach', MAY);
      const versions = vi.fn(async () => new Response(JSON.stringify([{ id: '00000000-0000-4000-8000-000000000000', version: null, started: NOW, refreshed: NOW }]), { headers: { 'Content-Type': 'application/json' } }));
      const plain = globalThis.fetch;
      vi.stubGlobal('fetch', (input: string | URL, init?: RequestInit) => (String(input).endsWith('/admin/instances') ? versions() : plain(input, init)));
      await opened.show();
      const found = await row('Park names');
      expect(texts(found, 'td.author .currency')).toEqual(['Behind']);
      expect(texts(found, 'td.author .acts button')).toEqual(['Update', 'Propose']);
    });
  });

  describe('Update', () => {
    it('asks first, in a dialogue titled Update draft that lists the draft', async () => {
      const { posted } = await behind();
      const dialogue = await ask();
      expect(text(within(dialogue).getByRole('heading'))).toBe('Update draft');
      expect(texts(dialogue, 'ol > li .name')).toEqual(['Park names']);
      expect(within(dialogue).getAllByRole('button').map(text)).toEqual(['Cancel', 'Update']);
      confirm(dialogue, 'Cancel');
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      expect(posted().filter(({ path: sent }) => sent.endsWith('/update-draft'))).toEqual([]);
    });

    it('gives the draft the next number, after which it is current and can be proposed', async () => {
      const { posted } = await behind();
      confirm(await ask(), 'Update');
      await waitFor(async () => expect(await draft()).toEqual({ status: 'Draft', mark: [], files: ['0002.park-names.yaml'], buttons: ['Propose'] }));
      expect(screen.queryByRole('dialog')).toBeNull();
      expect(posted().filter(({ path: sent }) => sent.endsWith('/update-draft'))).toEqual([{ method: 'POST', path: `/servers/${SERVER}/update-draft`, body: { draft: 'draft-1' } }]);
    });

    it('lets someone who did not author a proposed draft update it and then approve it', async () => {
      await behind({ user: 'ben', proposed: true });
      confirm(await ask(), 'Update');
      await waitFor(async () => expect(await draft()).toEqual({ status: 'Awaiting approval', mark: [], files: ['0002.park-names.yaml'], buttons: ['Approve', 'Reject'] }));
    });

    it('shows the refusal of the driver in the dialogue, and leaves the row as it was', async () => {
      const { merges } = await behind();
      const dialogue = await ask();
      merges('Park', MAY);
      confirm(dialogue, 'Update');
      await waitFor(() => expect(text(within(dialogue).getByRole('alert'))).toBe('The draft has been overtaken by a migration on main'));
      expect(await draft()).toMatchObject({ status: 'Draft', files: ['0001.park-names.yaml'] });
      confirm(dialogue, 'Cancel');
      await waitFor(async () => expect(await draft()).toEqual({ status: 'Draft', mark: ['Overtaken'], files: ['0001.park-names.yaml'], buttons: [] }));
    });

    it('shows a failure of the driver in the dialogue, and leaves the row as it was', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const { controller } = await behind();
      const dialogue = await ask();
      controller.fail('updateDraft');
      confirm(dialogue, 'Update');
      await waitFor(() => expect(text(within(dialogue).getByRole('alert'))).toBe("The driver '@filby/in-memory-driver' failed"));
      expect(await draft()).toEqual({ status: 'Draft', mark: ['Behind'], files: ['0001.park-names.yaml'], buttons: ['Update', 'Propose'] });
    });
  });

  describe('that is overtaken', () => {
    it('is marked Overtaken, and offers nothing while it is a draft', async () => {
      await overtaken();
      expect(await draft()).toEqual({ status: 'Draft', mark: ['Overtaken'], files: ['0001.park-names.yaml'], buttons: [] });
      expect((await row('Park names')).querySelector('.currency .badge')?.className).toBe('badge badge-sm badge-soft badge-error');
    });

    it('leaves the server with no marker, where a draft that is behind gives it one', async () => {
      const marker = () => menu().getByRole('button', { name: /^Development/ }).querySelector('.icon .marker')?.className;
      const opened = await open();
      opened.merges('Beach', MAY);
      await opened.show();
      await waitFor(() => expect(marker()).toContain('blue'));
      opened.merges('Park', MAY);
      await vi.advanceTimersByTimeAsync(60000);
      await waitFor(async () => expect((await draft()).mark).toEqual(['Overtaken']));
      await waitFor(() => expect(marker()).toBeUndefined());
    });

    it('offers only Withdraw to its author once it is proposed', async () => {
      await overtaken({ proposed: true });
      expect(await draft()).toMatchObject({ status: 'Awaiting approval', mark: ['Overtaken'], buttons: ['Withdraw'] });
    });

    it('offers only Reject, and neither Approve nor Merge, to someone else', async () => {
      await overtaken({ user: 'ben', proposed: true });
      expect(await draft()).toMatchObject({ status: 'Awaiting approval', mark: ['Overtaken'], buttons: ['Reject'] });
    });

    it('offers only Reject once it is approved', async () => {
      await overtaken({ user: 'cy', proposed: true, approved: true });
      expect(await draft()).toMatchObject({ status: 'Awaiting merge', mark: ['Overtaken'], buttons: ['Reject'] });
    });

    it('goes back to a draft that offers nothing when it is withdrawn', async () => {
      await overtaken({ proposed: true });
      fireEvent.click(within((await row('Park names')) as HTMLElement).getByRole('button', { name: 'Withdraw' }));
      const dialogue = await screen.findByRole('dialog');
      await waitFor(() => expect(dialogue.querySelector('ol')).not.toBeNull());
      confirm(dialogue, 'Withdraw');
      await waitFor(async () => expect(await draft()).toEqual({ status: 'Draft', mark: ['Overtaken'], files: ['0001.park-names.yaml'], buttons: [] }));
    });
  });

  describe('while the page is open', () => {
    it('becomes Behind without a reload when another migration is merged', async () => {
      const { merges, show } = await open();
      await show();
      expect(await draft()).toMatchObject({ mark: [], buttons: ['Propose'] });
      merges('Beach', MAY);
      await vi.advanceTimersByTimeAsync(60000);
      await waitFor(async () => expect(await draft()).toMatchObject({ mark: ['Behind'], buttons: ['Update', 'Propose'] }));
    });

    it('becomes Overtaken without a reload when a migration that counts against it is merged', async () => {
      const { merges, show } = await open({ proposed: true });
      await show();
      expect(await draft()).toMatchObject({ mark: [], buttons: ['Withdraw'] });
      merges('Park', MAY);
      await vi.advanceTimersByTimeAsync(60000);
      await waitFor(async () => expect(await draft()).toMatchObject({ mark: ['Overtaken'], buttons: ['Withdraw'] }));
    });
  });
});
