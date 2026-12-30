import path from 'node:path';
import { createFilbyDriver } from '@filby/in-memory-driver';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { isDataRoute } from '../lib/create-ui.js';
import { createUi } from '../lib/index.js';
import { instance } from './upstream.js';

type Ui = ReturnType<typeof createUi>;

const DIST = path.resolve('test/fixtures/dist');
const ORIGIN = 'http://ui.test';
const DRIVER = '@filby/in-memory-driver';
const OWN_PAGE = { 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json' };
const FIRST = ['READ_CHANGES', 'READ_DRAFTS', 'PROPOSE_DRAFT', 'APPROVE_DRAFT', 'MERGE_DRAFT', 'WITHDRAW_DRAFT'];
const LATER = ['READ_CHANGES', 'PROPOSE_RELEASE', 'APPROVE_RELEASE', 'MERGE_RELEASE', 'WITHDRAW_RELEASE'];
const ROUTES = ['propose-draft', 'approve-draft', 'merge-draft', 'withdraw-draft', 'propose-release', 'approve-release', 'merge-release', 'withdraw-release'];
const BODIES: Record<string, Record<string, string>> = { 'propose-draft': { draft: 'draft-1' }, 'approve-draft': { draft: 'draft-1' }, 'merge-draft': { draft: 'draft-1' }, 'withdraw-draft': { draft: 'draft-1' }, 'propose-release': { upTo: 'change-2' }, 'approve-release': { release: 'release-1' }, 'merge-release': { release: 'release-1' }, 'withdraw-release': { release: 'release-1' } };

const staging = { name: 'Staging', filby: instance(), branch: 'main' };
const production = { name: 'Production', filby: instance() };
const local = { name: 'Demo', environments: [{ name: 'Local', filby: instance() }] };
const parks = (...environments: { name: string; filby: ReturnType<typeof instance>; branch?: string }[]) => ({ name: 'Parks', source: { driver: DRIVER }, environments });

function change(number: number) {
  return { id: `change-${number}`, title: `Change ${number}`, comment: '', author: 'ada', migrations: [], changeTypes: ['CODE'], packageVersion: '0.0.0', since: { 'parks-staging': `2026-12-0${number}T09:00:00.000Z` } };
}

function memory() {
  const options = {
    users: ['ada', 'ben', 'cy'].map((userName) => ({ userName, name: { ada: 'Ada Okafor', ben: 'Ben Hughes', cy: 'Cy Thomas' }[userName] as string, password: userName })),
    access: { nobody: { 'parks-staging': ['READ_CHANGES'], 'parks-production': ['READ_CHANGES'] }, users: { ada: { 'parks-staging': FIRST, 'parks-production': LATER }, ben: { 'parks-staging': FIRST, 'parks-production': LATER }, cy: { 'parks-staging': ['READ_CHANGES', 'READ_DRAFTS'], 'parks-production': ['READ_CHANGES'] } } },
    seed: { changes: [change(1), change(2), change(3)], drafts: [{ id: 'draft-1', server: 'parks-staging', title: 'Draft 1', comment: '', author: 'ada', migrations: [], changeTypes: ['CODE'], packageVersion: '0.0.0', preparedAt: '2026-12-08T09:00:00.000Z' }] },
  };
  return createFilbyDriver({ options: options as never, servers: [{ id: 'parks-staging', name: 'Staging', source: { branch: 'main' } }, { id: 'parks-production', name: 'Production', source: {}, upstream: 'parks-staging' }] });
}

function ui(driver = memory(), basePath = '') {
  return createUi({ dist: DIST, basePath, spaces: [parks(staging, production), local], drivers: { [DRIVER]: driver } });
}

function send(to: Ui, route: string, init: RequestInit = {}) {
  return to.fetch(new Request(`${ORIGIN}${route}`, init));
}

async function signedIn(to: Ui, userName: string, base = '') {
  const response = await send(to, `${base}/drivers/filby-in-memory-driver/sign-in`, { method: 'POST', headers: OWN_PAGE, body: JSON.stringify({ userName, password: userName }) });
  return { Cookie: (response.headers.get('Set-Cookie') ?? '').split('; ')[0] ?? '' };
}

async function act(to: Ui, userName: string | undefined, route: string, body: unknown) {
  const response = await send(to, route, { method: 'POST', headers: { ...OWN_PAGE, ...(userName && (await signedIn(to, userName))) }, body: JSON.stringify(body) });
  return [response.status, await response.json()];
}

async function read(to: Ui, userName: string, route: string) {
  return (await (await send(to, route, { headers: await signedIn(to, userName) })).json()).value;
}

describe('the routes that propose, approve, merge and withdraw', () => {
  beforeEach(() => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  describe('a draft', () => {
    it('is proposed as the signed-in user', async () => {
      const made = ui();
      expect(await act(made, 'ben', '/servers/parks-staging/propose-draft', { draft: 'draft-1' })).toEqual([200, { ok: true, value: {} }]);
      const [draft] = (await read(made, 'ada', '/servers/parks-staging/drafts')).items;
      expect([draft.state, draft.proposer]).toEqual(['PROPOSED', { id: 'ben', name: 'Ben Hughes' }]);
    });

    it('is approved by a user who did not author it, and is not yet a change on the branch', async () => {
      const made = ui();
      await act(made, 'ada', '/servers/parks-staging/propose-draft', { draft: 'draft-1' });
      expect(await act(made, 'ben', '/servers/parks-staging/approve-draft', { draft: 'draft-1' })).toEqual([200, { ok: true, value: {} }]);
      const [draft] = (await read(made, 'ada', '/servers/parks-staging/drafts')).items;
      expect([draft.state, draft.approver]).toEqual(['APPROVED', { id: 'ben', name: 'Ben Hughes' }]);
      expect((await read(made, 'ada', '/servers/parks-staging/changes')).items[0].title).toBe('Change 3');
    });

    it('is merged once it is approved, by its author, and is then a change on the branch', async () => {
      const made = ui();
      await act(made, 'ada', '/servers/parks-staging/propose-draft', { draft: 'draft-1' });
      expect(await act(made, 'ada', '/servers/parks-staging/merge-draft', { draft: 'draft-1' })).toEqual([200, { ok: false, refusal: { reason: 'WRONG_STATE', message: 'The draft has not been approved' } }]);
      await act(made, 'ben', '/servers/parks-staging/approve-draft', { draft: 'draft-1' });
      expect(await act(made, 'ada', '/servers/parks-staging/merge-draft', { draft: 'draft-1' })).toEqual([200, { ok: true, value: {} }]);
      expect((await read(made, 'ada', '/servers/parks-staging/drafts')).items).toEqual([]);
      expect((await read(made, 'ada', '/servers/parks-staging/changes')).items[0].title).toBe('Draft 1');
    });

    it('is not approved by its author, and the refusal of the driver is passed on', async () => {
      const made = ui();
      await act(made, 'ben', '/servers/parks-staging/propose-draft', { draft: 'draft-1' });
      expect(await act(made, 'ada', '/servers/parks-staging/approve-draft', { draft: 'draft-1' })).toEqual([200, { ok: false, refusal: { reason: 'NOT_PERMITTED', message: 'The author of a draft cannot approve it' } }]);
      expect((await read(made, 'ada', '/servers/parks-staging/drafts')).items).toHaveLength(1);
    });

    it('is a draft again once it is withdrawn', async () => {
      const made = ui();
      await act(made, 'ben', '/servers/parks-staging/propose-draft', { draft: 'draft-1' });
      expect(await act(made, 'ada', '/servers/parks-staging/withdraw-draft', { draft: 'draft-1' })).toEqual([200, { ok: true, value: {} }]);
      const [draft] = (await read(made, 'ada', '/servers/parks-staging/drafts')).items;
      expect([draft.state, draft.proposer]).toEqual(['DRAFT', undefined]);
    });
  });

  describe('a release', () => {
    it('is proposed up to a change, as the signed-in user, and carries every available change before it', async () => {
      const made = ui();
      expect(await act(made, 'ada', '/servers/parks-production/propose-release', { upTo: 'change-2' })).toEqual([200, { ok: true, value: {} }]);
      expect((await read(made, 'ben', '/servers/parks-production/proposal')).proposal).toMatchObject({ id: 'release-1', proposer: { id: 'ada', name: 'Ada Okafor' }, changes: ['change-2', 'change-1'] });
    });

    it('is approved by a user who did not propose it, and its changes are not yet on the branch', async () => {
      const made = ui();
      await act(made, 'ada', '/servers/parks-production/propose-release', { upTo: 'change-2' });
      expect(await act(made, 'ben', '/servers/parks-production/approve-release', { release: 'release-1' })).toEqual([200, { ok: true, value: {} }]);
      expect((await read(made, 'ada', '/servers/parks-production/changes')).items).toEqual([]);
      expect((await read(made, 'ada', '/servers/parks-production/proposal')).proposal).toMatchObject({ id: 'release-1', state: 'APPROVED', changes: ['change-2', 'change-1'] });
    });

    it('is merged once it is approved, by the user who proposed it, and its changes are then on the branch', async () => {
      const made = ui();
      await act(made, 'ada', '/servers/parks-production/propose-release', { upTo: 'change-2' });
      expect(await act(made, 'ada', '/servers/parks-production/merge-release', { release: 'release-1' })).toEqual([200, { ok: false, refusal: { reason: 'WRONG_STATE', message: 'The release has not been approved' } }]);
      await act(made, 'ben', '/servers/parks-production/approve-release', { release: 'release-1' });
      expect(await act(made, 'ada', '/servers/parks-production/merge-release', { release: 'release-1' })).toEqual([200, { ok: true, value: {} }]);
      expect((await read(made, 'ada', '/servers/parks-production/changes')).items.map(({ id }: { id: string }) => id)).toEqual(['change-2', 'change-1']);
      expect(await read(made, 'ada', '/servers/parks-production/proposal')).toEqual({});
    });

    it('is closed when it is withdrawn after it was approved', async () => {
      const made = ui();
      await act(made, 'ada', '/servers/parks-production/propose-release', { upTo: 'change-2' });
      await act(made, 'ben', '/servers/parks-production/approve-release', { release: 'release-1' });
      expect(await act(made, 'ada', '/servers/parks-production/withdraw-release', { release: 'release-1' })).toEqual([200, { ok: true, value: {} }]);
      expect(await read(made, 'ada', '/servers/parks-production/proposal')).toEqual({});
      expect((await read(made, 'ada', '/servers/parks-production/changes')).items).toEqual([]);
    });

    it('is not approved by the user who proposed it', async () => {
      const made = ui();
      await act(made, 'ada', '/servers/parks-production/propose-release', { upTo: 'change-2' });
      expect(await act(made, 'ada', '/servers/parks-production/approve-release', { release: 'release-1' })).toEqual([200, { ok: false, refusal: { reason: 'NOT_PERMITTED', message: 'The user who proposed a release cannot approve it' } }]);
      expect((await read(made, 'ada', '/servers/parks-production/changes')).items).toEqual([]);
    });

    it('is closed once it is withdrawn, and its changes are available again', async () => {
      const made = ui();
      await act(made, 'ada', '/servers/parks-production/propose-release', { upTo: 'change-2' });
      expect(await act(made, 'ben', '/servers/parks-production/withdraw-release', { release: 'release-1' })).toEqual([200, { ok: true, value: {} }]);
      expect(await read(made, 'ada', '/servers/parks-production/proposal')).toEqual({});
      expect((await read(made, 'ada', '/servers/parks-production/available')).items).toHaveLength(3);
    });
  });

  describe('the open release that the page reads', () => {
    it('says whether the signed-in user may approve and may merge it, as the driver hints', async () => {
      const made = ui();
      await act(made, 'ada', '/servers/parks-production/propose-release', { upTo: 'change-2' });
      expect((await read(made, 'ada', '/servers/parks-production/proposal')).proposal.hints).toEqual({ mayApprove: false, mayMerge: false });
      expect((await read(made, 'ben', '/servers/parks-production/proposal')).proposal.hints).toEqual({ mayApprove: true, mayMerge: false });
      expect((await (await send(made, '/servers/parks-production/proposal')).json()).value.proposal.hints).toBeUndefined();
      await act(made, 'ben', '/servers/parks-production/approve-release', { release: 'release-1' });
      expect((await read(made, 'ada', '/servers/parks-production/proposal')).proposal.hints).toEqual({ mayApprove: false, mayMerge: true });
    });

    it('has its state and every approval, with who gave it and when', async () => {
      const made = ui();
      await act(made, 'ada', '/servers/parks-production/propose-release', { upTo: 'change-2' });
      expect((await read(made, 'ada', '/servers/parks-production/proposal')).proposal).toMatchObject({ state: 'PROPOSED', approvals: [] });
      await act(made, 'ben', '/servers/parks-production/approve-release', { release: 'release-1' });
      const { proposal } = await read(made, 'ada', '/servers/parks-production/proposal');
      expect([proposal.state, proposal.approvals]).toEqual(['APPROVED', [{ approver: { id: 'ben', name: 'Ben Hughes' }, approvedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/) }]]);
    });

    it('passes on only the hints that the driver gives as true or false', async () => {
      const driver = memory();
      const listReleases = driver.listReleases.bind(driver);
      driver.listReleases = async (request) => {
        const result = await listReleases(request);
        if (result.ok) for (const release of result.value.items) release.hints = { mayMerge: true, mayApprove: 'yes' as never, other: true } as never;
        return result;
      };
      const made = ui(driver);
      await act(made, 'ada', '/servers/parks-production/propose-release', { upTo: 'change-2' });
      expect((await read(made, 'ada', '/servers/parks-production/proposal')).proposal.hints).toEqual({ mayMerge: true });
    });
  });

  describe('what every one of them refuses', () => {
    it.each(ROUTES)('%s passes on the refusal of the driver for a visitor who has not signed in, and for a user who is not permitted', async (route) => {
      const made = ui();
      const server = route.endsWith('draft') ? 'parks-staging' : 'parks-production';
      const [status, nobody] = await act(made, undefined, `/servers/${server}/${route}`, BODIES[route]);
      expect([status, nobody.ok, nobody.refusal.reason]).toEqual([200, false, 'NOT_SIGNED_IN']);
      const [, cy] = await act(made, 'cy', `/servers/${server}/${route}`, BODIES[route]);
      expect([cy.ok, cy.refusal.reason, cy.refusal.message]).toEqual([false, 'NOT_PERMITTED', expect.stringContaining('Cy Thomas is not permitted to')]);
    });

    it.each(ROUTES)('%s accepts only POST', async (route) => {
      const response = await send(ui(), `/servers/parks-staging/${route}`);
      expect([response.status, response.headers.get('Allow'), await response.json()]).toEqual([405, 'POST', { error: 'Method GET is not allowed' }]);
    });

    it.each(ROUTES)('%s accepts a request only from a page of the same origin', async (route) => {
      const driver = memory();
      const called = vi.fn();
      for (const operation of ['proposeDraft', 'approveDraft', 'mergeDraft', 'withdrawDraft', 'proposeRelease', 'approveRelease', 'mergeRelease', 'withdrawRelease'] as const) driver[operation] = called;
      const made = ui(driver);
      const cookie = await signedIn(made, 'ada');
      const body = JSON.stringify(BODIES[route]);
      const from: Record<string, string>[] = [{ 'Content-Type': 'application/json' }, { 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'cross-site' }, { 'Content-Type': 'application/json', 'Sec-Fetch-Site': 'same-site' }, { 'Content-Type': 'application/json', Origin: 'http://elsewhere.test' }];
      for (const headers of from) {
        const response = await send(made, `/servers/parks-staging/${route}`, { method: 'POST', headers: { ...headers, ...cookie }, body });
        expect([response.status, await response.json()]).toEqual([403, { error: 'This request is accepted only from a page of this Filby UI' }]);
      }
      expect(called).not.toHaveBeenCalled();
    });

    it.each(ROUTES)('%s accepts only a JSON object, of the content type application/json, that names what to act on', async (route) => {
      const made = ui();
      const cookie = await signedIn(made, 'ada');
      const post = async (headers: Record<string, string>, body: string) => {
        const response = await send(made, `/servers/parks-staging/${route}`, { method: 'POST', headers: { 'Sec-Fetch-Site': 'same-origin', ...headers, ...cookie }, body });
        return [response.status, (await response.json()).error];
      };
      const [key] = Object.keys(BODIES[route] as Record<string, string>);
      expect(await post({ 'Content-Type': 'text/plain' }, JSON.stringify(BODIES[route]))).toEqual([415, 'The body of this request must be JSON, with the content type application/json']);
      expect(await post({ 'Content-Type': 'application/json' }, '[]')).toEqual([400, 'The body of this request must be a JSON object']);
      expect(await post({ 'Content-Type': 'application/json' }, JSON.stringify({ [key as string]: 'x'.repeat(20000) }))).toEqual([400, 'The body of this request must be a JSON object']);
      for (const value of [undefined, '', 7, null]) expect(await post({ 'Content-Type': 'application/json' }, JSON.stringify({ [key as string]: value }))).toEqual([400, `This request needs '${key}', as text`]);
    });

    it.each(ROUTES)('%s answers a server that does not exist or has no source with a 404', async (route) => {
      const made = ui();
      expect(await act(made, 'ada', `/servers/preview/${route}`, BODIES[route])).toEqual([404, { error: "Server 'preview' does not exist" }]);
      expect(await act(made, 'ada', `/servers/demo-local/${route}`, BODIES[route])).toEqual([404, { error: "Server 'demo-local' has no source" }]);
    });

    it.each(ROUTES)('%s answers with a 502 when the driver fails', async (route) => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const driver = memory();
      const failing = () => {
        throw new Error('The repository is down');
      };
      for (const operation of ['proposeDraft', 'approveDraft', 'mergeDraft', 'withdrawDraft', 'proposeRelease', 'approveRelease', 'mergeRelease', 'withdrawRelease'] as const) driver[operation] = failing;
      expect(await act(ui(driver), 'ada', `/servers/parks-staging/${route}`, BODIES[route])).toEqual([502, { error: `The driver '${DRIVER}' failed` }]);
    });
  });

  it.each(ROUTES)('%s forbids a page of another site to frame its answer', async (route) => {
    const made = ui();
    const server = route.endsWith('draft') ? 'parks-staging' : 'parks-production';
    const answered = await send(made, `/servers/${server}/${route}`, { method: 'POST', headers: { ...OWN_PAGE, ...(await signedIn(made, 'ada')) }, body: JSON.stringify(BODIES[route]) });
    expect(answered.headers.get('Content-Security-Policy')).toBe("frame-ancestors 'self'");
    expect((await send(made, `/servers/${server}/${route}`)).headers.get('Content-Security-Policy')).toBe("frame-ancestors 'self'");
  });

  it('are served under a base path, and by the development server', async () => {
    const made = ui(memory(), '/filby');
    const response = await send(made, '/filby/servers/parks-staging/propose-draft', { method: 'POST', headers: { ...OWN_PAGE, ...(await signedIn(made, 'ada', '/filby')) }, body: JSON.stringify({ draft: 'draft-1' }) });
    expect(await response.json()).toEqual({ ok: true, value: {} });
    for (const route of ROUTES) expect(isDataRoute(`/servers/parks-staging/${route}`), route).toBe(true);
    expect(isDataRoute('/servers/parks-staging/propose')).toBe(false);
  });
});
