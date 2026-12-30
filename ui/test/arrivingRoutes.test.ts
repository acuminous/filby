import path from 'node:path';
import { createFilbyDriver } from '@filby/in-memory-driver';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createUi } from '../lib/index.js';
import { instance } from './upstream.js';

type Ui = ReturnType<typeof createUi>;

const DIST = path.resolve('test/fixtures/dist');
const ORIGIN = 'http://ui.test';
const DRIVER = '@filby/in-memory-driver';
const ROUTES = ['drafts', 'available', 'proposal', 'waiting'];
const READINGS = [...ROUTES, 'unlinked'];
const FIRST = ['READ_CHANGES', 'READ_DRAFTS', 'PROPOSE_DRAFT', 'APPROVE_DRAFT', 'MERGE_DRAFT', 'WITHDRAW_DRAFT'];
const LATER = ['READ_CHANGES', 'PROPOSE_RELEASE', 'APPROVE_RELEASE', 'MERGE_RELEASE', 'WITHDRAW_RELEASE'];

const development = { name: 'Development', filby: instance(), branch: 'main' };
const staging = { name: 'Staging', filby: instance() };
const local = { name: 'Demo', environments: [{ name: 'Local', filby: instance() }] };
const parks = (...environments: { name: string; filby: ReturnType<typeof instance>; branch?: string }[]) => ({ name: 'Parks', source: { driver: DRIVER }, environments });

function change(number: number, since: Record<string, string>) {
  const name = `${String(number).padStart(4, '0')}.change.yaml`;
  return { id: `change-${number}`, title: `Change ${number}`, comment: '', author: 'ada', migrations: [{ namespace: 'default', level: number, name, link: `https://repository.example.com/${name}` }], changeTypes: ['MIGRATIONS'], packageVersion: '0.0.0', since };
}

function draft(number: number, proposal: { proposer?: string; proposedAt?: string; approver?: string; approvedAt?: string } = {}) {
  return { id: `draft-${number}`, server: 'parks-development', title: `Draft ${number}`, comment: '', author: 'ada', migrations: [], changeTypes: ['CODE'], packageVersion: '0.0.0', preparedAt: new Date(Date.UTC(2026, 11, number)).toISOString(), ...proposal };
}

function merged(count: number) {
  return Array.from({ length: count }, (_, index) => change(index + 1, { 'parks-development': new Date(Date.UTC(2026, 0, 1) + index * 60000).toISOString() }));
}

function ui(seed: Record<string, unknown> = {}) {
  const options = {
    users: [
      { userName: 'ada', name: 'Ada Okafor', password: 'ada' },
      { userName: 'ben', name: 'Ben Hughes', password: 'ben' },
      { userName: 'cy', name: 'Cy Thomas', password: 'cy' },
    ],
    access: { nobody: { 'parks-staging': ['READ_CHANGES'] }, users: { ada: { 'parks-development': FIRST, 'parks-staging': LATER }, ben: { 'parks-development': FIRST, 'parks-staging': LATER } } },
    seed,
  };
  return createUi({ dist: DIST, spaces: [parks(development, staging), local], drivers: { [DRIVER]: { factory: createFilbyDriver, options } } } as never);
}

function send(to: Ui, route: string, init: RequestInit = {}) {
  return to.fetch(new Request(`${ORIGIN}${route}`, init));
}

async function signedIn(to: Ui, userName: string) {
  const response = await send(to, '/drivers/filby-in-memory-driver/sign-in', { method: 'POST', headers: { 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json' }, body: JSON.stringify({ userName, password: userName }) });
  return { Cookie: (response.headers.get('Set-Cookie') ?? '').split('; ')[0] ?? '' };
}

async function read(to: Ui, route: string, userName?: string) {
  const response = await send(to, route, userName ? { headers: await signedIn(to, userName) } : {});
  return response.json();
}

describe('the routes for what is on its way to a server', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('/servers/<id>/drafts', () => {
    it('gives one page of the drafts for the server, newest first, as the driver describes them', async () => {
      const made = ui({ drafts: [draft(1), draft(2, { proposer: 'ben', proposedAt: '2026-12-03T09:00:00.000Z' }), draft(3)] });
      const response = await send(made, '/servers/parks-development/drafts?page=1&size=2', { headers: await signedIn(made, 'ben') });
      expect(response.headers.get('Cache-Control')).toBe('no-store');
      const answer = await response.json();
      expect(answer.value.items.map(({ id, state }: { id: string; state: string }) => [id, state])).toEqual([
        ['draft-3', 'DRAFT'],
        ['draft-2', 'PROPOSED'],
      ]);
      expect(answer.value.items[1]).toMatchObject({ title: 'Draft 2', author: { id: 'ada', name: 'Ada Okafor' }, proposer: { id: 'ben', name: 'Ben Hughes' }, proposedAt: '2026-12-03T09:00:00.000Z', preparedAt: '2026-12-02T00:00:00.000Z' });
      expect(answer.value.more).toBe(true);
      expect((await read(made, '/servers/parks-development/drafts?page=2&size=2', 'ben')).value.items.map(({ id }: { id: string }) => id)).toEqual(['draft-1']);
    });

    it('passes on the refusal of the driver', async () => {
      const made = ui({ drafts: [draft(1)] });
      expect(await read(made, '/servers/parks-development/drafts')).toEqual({ ok: false, refusal: { reason: 'NOT_SIGNED_IN', message: 'Sign in to In-Memory Stub to read the drafts for parks-development' } });
      expect(await read(made, '/servers/parks-development/drafts', 'cy')).toEqual({ ok: false, refusal: { reason: 'NOT_PERMITTED', message: 'Cy Thomas is not permitted to read the drafts for parks-development' } });
    });
  });

  describe('/servers/<id>/available', () => {
    it('gives one page of the changes the upstream has and the server lacks, newest first', async () => {
      const made = ui({ changes: [{ ...change(1, { 'parks-development': '2026-01-01T00:00:00.000Z', 'parks-staging': '2026-01-02T00:00:00.000Z' }), releasedBy: { 'parks-staging': { proposer: 'ben', approver: 'ada' } } }, ...merged(4).slice(1)] });
      const first = await read(made, '/servers/parks-staging/available?page=1&size=2');
      expect(first.value.items.map(({ id }: { id: string }) => id)).toEqual(['change-4', 'change-3']);
      expect(first.value.items[0]).toMatchObject({ title: 'Change 4', since: '2026-01-01T00:03:00.000Z', migrations: [{ namespace: 'default', level: 4, name: '0004.change.yaml' }] });
      expect((await read(made, '/servers/parks-staging/available?page=2&size=2')).value.items.map(({ id }: { id: string }) => id)).toEqual(['change-2']);
    });

    it('gives nothing for a server with no upstream', async () => {
      expect(await read(ui({ changes: merged(3) }), '/servers/parks-development/available', 'ada')).toEqual({ ok: true, value: { items: [], more: false } });
    });

    it('rejects a page or a size that is not a whole number above zero', async () => {
      const response = await send(ui(), '/servers/parks-staging/available?page=0');
      expect(response.status).toBe(400);
    });
  });

  describe('/servers/<id>/proposal', () => {
    it('gives the proposed release of the server, with who proposed it, when, and the id of each change it carries', async () => {
      const made = ui({ changes: merged(4), releases: [{ id: 'release-1', server: 'parks-staging', upTo: 'change-3', proposer: 'ben', proposedAt: '2026-12-11T09:40:00.000Z' }] });
      expect(await read(made, '/servers/parks-staging/proposal')).toEqual({ ok: true, value: { proposal: { id: 'release-1', state: 'PROPOSED', proposer: { id: 'ben', name: 'Ben Hughes' }, proposedAt: '2026-12-11T09:40:00.000Z', approvals: [], changes: ['change-3', 'change-2', 'change-1'] } } });
    });

    it('gives a release that is approved and not merged, with each approval in the order it was given', async () => {
      const approvals = [
        { approver: 'ada', approvedAt: '2026-12-11T09:45:00.000Z' },
        { approver: 'cy', approvedAt: '2026-12-11T09:50:00.000Z' },
      ];
      const made = ui({ changes: merged(4), releases: [{ id: 'release-1', server: 'parks-staging', upTo: 'change-3', proposer: 'ben', proposedAt: '2026-12-11T09:40:00.000Z', approvals }] });
      expect((await read(made, '/servers/parks-staging/proposal')).value.proposal).toEqual({
        id: 'release-1',
        state: 'APPROVED',
        proposer: { id: 'ben', name: 'Ben Hughes' },
        proposedAt: '2026-12-11T09:40:00.000Z',
        approvals: [
          { approver: { id: 'ada', name: 'Ada Okafor' }, approvedAt: '2026-12-11T09:45:00.000Z' },
          { approver: { id: 'cy', name: 'Cy Thomas' }, approvedAt: '2026-12-11T09:50:00.000Z' },
        ],
        changes: ['change-3', 'change-2', 'change-1'],
      });
    });

    it('gives no proposal for a server that has none', async () => {
      expect(await read(ui({ changes: merged(4) }), '/servers/parks-staging/proposal')).toEqual({ ok: true, value: {} });
    });
  });

  describe('/servers/<id>/unlinked', () => {
    const squashed = { id: 'release-1', server: 'parks-staging', upTo: 'change-3', proposer: 'ben', proposedAt: '2026-12-11T09:40:00.000Z', squashed: { merger: 'ada', mergedAt: '2026-12-11T09:50:00.000Z' } };

    it('gives the newest merged release of the server when the driver says it is unlinked, with its id, and its name and link where the driver gives them', async () => {
      const named = ui({ changes: merged(4), releases: [{ ...squashed, name: '#12', link: 'https://repository.example.com/releases/12' }] });
      expect(await read(named, '/servers/parks-staging/unlinked')).toEqual({ ok: true, value: { unlinked: { id: 'release-1', name: '#12', link: 'https://repository.example.com/releases/12' } } });
      expect(await read(ui({ changes: merged(4), releases: [squashed] }), '/servers/parks-staging/unlinked')).toEqual({ ok: true, value: { unlinked: { id: 'release-1' } } });
    });

    it('gives nothing for a server whose newest merged release is not unlinked, or that has none', async () => {
      const users = ['ada', 'ben'].map((userName) => ({ userName, name: userName, password: userName }));
      const access = { nobody: { 'parks-staging': ['READ_CHANGES'] }, users: { ada: { 'parks-staging': LATER }, ben: { 'parks-staging': LATER } } };
      const servers = [
        { id: 'parks-development', name: 'Development', source: {} },
        { id: 'parks-staging', name: 'Staging', source: {}, upstream: 'parks-development' },
      ];
      const driver = createFilbyDriver({ options: { users, access, seed: { changes: merged(4), releases: [squashed] } } as never, servers });
      const made = createUi({ dist: DIST, spaces: [parks(development, staging)], drivers: { [DRIVER]: driver } } as never);
      const session = async (userName: string) => {
        const step = await driver.signIn({ method: 'PASSWORD', userName, password: userName });
        if (!step.ok || step.value.status !== 'SIGNED_IN') throw new Error(`${userName} could not sign in`);
        return step.value.session;
      };
      const later = await driver.proposeRelease({ session: await session('ben'), server: 'parks-staging', upTo: 'change-4' });
      if (!later.ok) throw new Error(later.refusal.message);
      expect((await read(made, '/servers/parks-staging/unlinked')).value.unlinked.id).toBe('release-1');
      await driver.approveRelease({ session: await session('ada'), server: 'parks-staging', release: later.value.id });
      await driver.mergeRelease({ session: await session('ben'), server: 'parks-staging', release: later.value.id });
      expect(await read(made, '/servers/parks-staging/unlinked')).toEqual({ ok: true, value: {} });
      expect(await read(ui({ changes: merged(4), releases: [{ id: 'release-1', server: 'parks-staging', upTo: 'change-3', proposer: 'ben', proposedAt: '2026-12-11T09:40:00.000Z' }] }), '/servers/parks-staging/unlinked')).toEqual({ ok: true, value: {} });
    });

    it('gives nothing for a server with no upstream, without asking the driver', async () => {
      expect(await read(ui({ changes: merged(3) }), '/servers/parks-development/unlinked')).toEqual({ ok: true, value: {} });
    });

    it('gives nothing when the driver does not say whether a release is unlinked, and leaves out a name or a link that is not text', async () => {
      const release = { id: '12', server: 'parks-staging', state: 'MERGED', changes: [], proposer: { id: 'ada', name: 'Ada Okafor' }, proposedAt: '2026-12-11T09:40:00.000Z', approvals: [] };
      const answering = (found: Record<string, unknown>) => {
        const driver = { ...createFilbyDriver({ options: { users: [] }, servers: [{ id: 'parks-development', name: 'Development', source: {} }, { id: 'parks-staging', name: 'Staging', source: {}, upstream: 'parks-development' }] }), listReleases: async () => ({ ok: true, value: { items: [found], more: false } }) };
        return createUi({ dist: DIST, spaces: [parks(development, staging)], drivers: { [DRIVER]: driver } } as never);
      };
      expect(await read(answering(release), '/servers/parks-staging/unlinked')).toEqual({ ok: true, value: {} });
      expect(await read(answering({ ...release, unlinked: 'yes' }), '/servers/parks-staging/unlinked')).toEqual({ ok: true, value: {} });
      expect(await read(answering({ ...release, unlinked: true, name: ' ', link: 12 }), '/servers/parks-staging/unlinked')).toEqual({ ok: true, value: { unlinked: { id: '12' } } });
    });

    it('passes on the refusal of the driver', async () => {
      const made = createUi({ dist: DIST, spaces: [parks(development, staging), local], drivers: { [DRIVER]: { factory: createFilbyDriver, options: { users: [] } } } } as never);
      expect((await read(made, '/servers/parks-staging/unlinked')).refusal.reason).toBe('NOT_SIGNED_IN');
    });

    it('answers with a 502 when the driver fails', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const servers = [
        { id: 'parks-development', name: 'Development', source: {} },
        { id: 'parks-staging', name: 'Staging', source: {}, upstream: 'parks-development' },
      ];
      const listReleases = () => {
        throw new Error('The repository is down');
      };
      const made = createUi({ dist: DIST, spaces: [parks(development, staging)], drivers: { [DRIVER]: { ...createFilbyDriver({ options: { users: [] }, servers }), listReleases } } } as never);
      const response = await send(made, '/servers/parks-staging/unlinked');
      expect([response.status, await response.json()]).toEqual([502, { error: `The driver '${DRIVER}' failed` }]);
    });
  });

  describe('/servers/<id>/waiting', () => {
    it('says what is waiting for the signed-in user, which differs between two users', async () => {
      const made = ui({ changes: merged(2), drafts: [draft(1, { proposer: 'ada', proposedAt: '2026-12-03T09:00:00.000Z' })] });
      expect(await read(made, '/servers/parks-development/waiting', 'ada')).toEqual({ ok: true, value: { toPropose: false, toApprove: false, toMerge: false } });
      expect(await read(made, '/servers/parks-development/waiting', 'ben')).toEqual({ ok: true, value: { toPropose: false, toApprove: true, toMerge: false } });
      expect(await read(made, '/servers/parks-staging/waiting', 'ben')).toEqual({ ok: true, value: { toPropose: true, toApprove: false, toMerge: false } });
    });

    it('says that an approved release waits to be merged, and that an approved draft does', async () => {
      const approvals = [{ approver: 'ada', approvedAt: '2026-12-11T09:45:00.000Z' }];
      const approved = draft(1, { proposer: 'ada', proposedAt: '2026-12-03T09:00:00.000Z', approver: 'ben', approvedAt: '2026-12-03T10:00:00.000Z' });
      const made = ui({ changes: merged(4), drafts: [approved], releases: [{ id: 'release-1', server: 'parks-staging', upTo: 'change-3', proposer: 'ben', proposedAt: '2026-12-11T09:40:00.000Z', approvals }] });
      expect(await read(made, '/servers/parks-staging/waiting', 'ben')).toEqual({ ok: true, value: { toPropose: false, toApprove: false, toMerge: true } });
      expect(await read(made, '/servers/parks-development/waiting', 'ada')).toEqual({ ok: true, value: { toPropose: false, toApprove: false, toMerge: true } });
    });

    it('is refused for a visitor who is not signed in', async () => {
      expect((await read(ui(), '/servers/parks-staging/waiting')).refusal.reason).toBe('NOT_SIGNED_IN');
    });
  });

  it.each(READINGS)('answers /servers/<id>/%s for a server that does not exist or has no source with a 404', async (route) => {
    expect((await send(ui(), `/servers/preview/${route}`)).status).toBe(404);
    expect((await send(ui(), `/servers/demo-local/${route}`)).status).toBe(404);
  });

  it.each(READINGS)('accepts only GET and HEAD at /servers/<id>/%s', async (route) => {
    const response = await send(ui(), `/servers/parks-staging/${route}`, { method: 'POST' });
    expect([response.status, response.headers.get('Allow')]).toEqual([405, 'GET, HEAD']);
  });

  it.each(ROUTES)('answers /servers/<id>/%s with a 502 when the driver fails', async (route) => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const failing = () => {
      throw new Error('The repository is down');
    };
    const driver = { ...createFilbyDriver({ options: { users: [] }, servers: [{ id: 'parks-development', name: 'Development', source: {} }] }), listDrafts: failing, listChanges: failing, listReleases: failing, waiting: failing };
    const made = createUi({ dist: DIST, spaces: [parks(development)], drivers: { [DRIVER]: driver } } as never);
    const response = await send(made, `/servers/parks-development/${route}`);
    expect([response.status, await response.json()]).toEqual([502, { error: `The driver '${DRIVER}' failed` }]);
  });
});
