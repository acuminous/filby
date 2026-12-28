import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createServer, request as send } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, beforeEach, describe, it } from 'node:test';

import { createSandbox } from '../lib/index.js';

const EPHEMERAL = { ui: 0, control: 0, stubs: 0 };

describe('The sandbox', () => {
  let sandbox;

  before(async () => {
    sandbox = await createSandbox({ scenario: 'awaiting-deployment', ports: EPHEMERAL }).start();
  });

  after(async () => {
    await sandbox.stop();
  });

  beforeEach(async () => {
    await post('/api/reset');
  });

  async function request(path, init) {
    const response = await fetch(`${sandbox.urls.control}${path}`, init);
    return { status: response.status, headers: response.headers, body: await response.json() };
  }

  function post(path, body = {}) {
    return request(path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  }

  async function accepted(path, body) {
    const answer = await post(path, body);
    assert.equal(answer.status, 200, JSON.stringify(answer.body));
    return answer.body;
  }

  async function refused(path, body, error) {
    assert.deepEqual(await post(path, body).then(({ status, body: answer }) => ({ status, answer })), { status: 400, answer: { error } });
  }

  async function ui(path) {
    const response = await fetch(`${sandbox.urls.ui}${path}`);
    return { status: response.status, body: await response.json() };
  }

  const of = (state, id) => state.servers.find((server) => server.id === id);
  const ids = (items) => items.map(({ id }) => id);

  describe('serves Filby UI', () => {
    it('with the servers of the scenario, each on the driver and pointing at its stub', async () => {
      const { body } = await ui('/config.json');
      assert.deepEqual(body.servers, [
        { id: 'park-db-development', name: 'Park DB (Development)', service: 'Park DB', environment: 'Development', apiUrl: `${sandbox.urls.servers.development}/api`, driver: 'filby-in-memory-driver' },
        { id: 'park-db-staging', name: 'Park DB (Staging)', service: 'Park DB', environment: 'Staging', apiUrl: `${sandbox.urls.servers.staging}/api`, driver: 'filby-in-memory-driver', upstream: 'park-db-development' },
        { id: 'park-db-production', name: 'Park DB (Production)', service: 'Park DB', environment: 'Production', apiUrl: `${sandbox.urls.servers.production}/api`, driver: 'filby-in-memory-driver', upstream: 'park-db-staging' },
      ]);
    });

    it('which reads the branch of a server from the driver', async () => {
      assert.deepEqual((await ui('/servers/park-db-staging/branches')).body, { ok: true, value: { branch: 'staging', upstream: 'main' } });
      const { body } = await ui('/servers/park-db-staging/changes?page=1&size=5');
      assert.deepEqual(ids(body.value.items), ['summer-offers', 'pitch-prices', 'season-dates', 'catalogue-2026', 'park-webhooks']);
      assert.deepEqual((await ui('/drivers/filby-in-memory-driver/capabilities')).body, { name: 'In-Memory Stub', signIn: 'PASSWORD' });
    });

    it('which reads what a server has applied, its versions and its hooks from the stub', async () => {
      const applied = await ui('/servers/park-db-staging/admin/migrations?fby_page=1&fby_page_size=1000');
      assert.deepEqual(applied.body.filter(({ namespace }) => namespace === 'default').map(({ level }) => level), [6, 5, 4, 3, 2, 1]);
      assert.deepEqual((await ui('/servers/park-db-staging/admin/instances')).body.map(({ version }) => version), ['1.4.0']);
      assert.deepEqual((await ui('/servers/park-db-production/admin/instances')).body.map(({ version }) => version), ['1.4.0', '1.4.0']);
      assert.equal((await ui('/servers/park-db-staging/admin/status')).body.hooks.length, 2);
      for (const list of ['projections', 'entities', 'enums']) assert.deepEqual((await ui(`/servers/park-db-staging/admin/${list}`)).body, []);
      assert.equal((await ui('/servers/park-db-staging/admin/hooks')).body.length, 2);
    });
  });

  describe('reports its state', () => {
    it('with the scenario, the scenarios, the users and the address of Filby UI', async () => {
      const { status, body } = await request('/api/state');
      assert.equal(status, 200);
      const { scenario, scenarios, users, operations, faults, ui: address } = body.state;
      assert.equal(scenario.name, 'awaiting-deployment');
      assert.match(scenario.description, /^A release reached Staging/);
      assert.ok(scenarios.some(({ name }) => name === 'partially-deployed'));
      assert.deepEqual(users, [
        { userName: 'rose', name: 'Rose Tyler', password: 'rose' },
        { userName: 'donna', name: 'Donna Noble', password: 'donna' },
        { userName: 'sarah', name: 'Sarah Jane Smith', password: 'sarah' },
      ]);
      assert.ok(operations.includes('listChanges'));
      assert.deepEqual(faults, {});
      assert.equal(address, sandbox.urls.ui);
    });

    it('with each server, its branch from the driver and what its stub holds', async () => {
      const staging = of((await request('/api/state')).body.state, 'staging');
      assert.deepEqual(
        { id: staging.id, name: staging.name, branch: staging.branch, upstream: staging.upstream, url: staging.url, releasesPage: staging.releasesPage, levels: staging.levels },
        { id: 'staging', name: 'Staging', branch: 'staging', upstream: 'development', url: sandbox.urls.servers.staging, releasesPage: `${sandbox.urls.ui}/park-db-staging/releases`, levels: { branch: { default: 8 }, server: { default: 6 } } },
      );
      assert.deepEqual(staging.changes.map(({ id, status, migrations }) => ({ id, status, applied: migrations.map(({ applied }) => applied) })).slice(0, 4), [
        { id: 'summer-offers', status: 'AWAITING', applied: [false] },
        { id: 'pitch-prices', status: 'AWAITING', applied: [false] },
        { id: 'season-dates', status: 'DEPLOYED', applied: [true] },
        { id: 'catalogue-2026', status: 'DEPLOYED', applied: [true, true] },
      ]);
      assert.deepEqual(ids(staging.available), ['late-availability']);
      assert.deepEqual({ port: staging.stub.port, url: staging.stub.url, mode: staging.stub.mode, routes: staging.stub.routes, versions: staging.stub.versions }, { port: Number(new URL(staging.url).port), url: staging.url, mode: { kind: 'ANSWERING' }, routes: {}, versions: ['1.4.0'] });
      assert.equal(staging.stub.applied.length, 9);
    });
  });

  describe('makes a change arrive', () => {
    it('with migrations numbered after the highest on any branch', async () => {
      const { id, state } = await accepted('/api/driver/changes', { server: 'development', author: 'sarah', title: 'Glamping pods', migrations: 2, code: true });
      const [change] = of(state, 'development').changes;
      assert.deepEqual(
        { id: change.id, title: change.title, comment: change.comment, author: change.author.name, code: change.changeTypes.includes('CODE'), status: change.status, migrations: change.migrations },
        {
          id,
          title: 'Glamping pods',
          comment: '',
          author: 'Sarah Jane Smith',
          code: true,
          status: 'AWAITING',
          migrations: [
            { namespace: 'default', level: 10, name: '0010.glamping-pods-1.yaml', applied: false },
            { namespace: 'default', level: 11, name: '0011.glamping-pods-2.yaml', applied: false },
          ],
        },
      );
      assert.deepEqual(ids(of(state, 'staging').available), [id, 'late-availability']);
      assert.equal((await ui('/servers/park-db-development/changes?page=1&size=5')).body.value.items[0].id, id);
    });

    it('with one migration unless it says otherwise, or with the migrations it lists', async () => {
      const one = await accepted('/api/driver/changes', { server: 'development', author: 'rose', title: 'One' });
      assert.deepEqual(of(one.state, 'development').changes[0].migrations.map(({ level, name }) => ({ level, name })), [{ level: 10, name: '0010.one.yaml' }]);
      const none = await accepted('/api/driver/changes', { server: 'development', author: 'rose', title: 'None', migrations: 0, code: true });
      assert.deepEqual({ migrations: of(none.state, 'development').changes[0].migrations, changeTypes: of(none.state, 'development').changes[0].changeTypes, status: of(none.state, 'development').changes[0].status }, { migrations: [], changeTypes: ['CODE'], status: 'AWAITING' });
      const listed = await accepted('/api/driver/changes', { server: 'development', author: 'rose', title: 'Listed', migrations: [{ namespace: 'prices', level: 1, name: '0001.prices.sql' }] });
      assert.deepEqual(of(listed.state, 'development').levels, { branch: { default: 10, prices: 1 }, server: { default: 8 } });
    });

    it('with the package version of the newest change on the branch, the next patch version when it has code, or the one it gives, which Filby UI reads', async () => {
      const plain = await accepted('/api/driver/changes', { server: 'development', author: 'rose', title: 'Plain' });
      assert.equal(of(plain.state, 'development').changes[0].packageVersion, '1.5.0');
      const versioned = await accepted('/api/driver/changes', { server: 'development', author: 'rose', title: 'Versioned', packageVersion: '1.6.0' });
      assert.equal(of(versioned.state, 'development').changes[0].packageVersion, '1.6.0');
      assert.equal(of(versioned.state, 'staging').available[0].packageVersion, '1.6.0');
      const next = await accepted('/api/driver/drafts', { server: 'development', author: 'rose', title: 'Next' });
      assert.equal(of(next.state, 'development').drafts[0].packageVersion, '1.6.0');
      const draft = await accepted('/api/driver/drafts', { server: 'development', author: 'rose', title: 'A draft', packageVersion: '1.7.0' });
      assert.equal(of(draft.state, 'development').drafts[0].packageVersion, '1.7.0');
      const code = await accepted('/api/driver/changes', { server: 'development', author: 'rose', title: 'Code', code: true });
      assert.equal(of(code.state, 'development').changes[0].packageVersion, '1.7.1');
      const only = await accepted('/api/driver/changes', { server: 'development', author: 'rose', title: 'Code only', migrations: 0, code: true });
      assert.equal(of(only.state, 'development').changes[0].packageVersion, '1.7.2');
      assert.deepEqual((await ui(`/servers/park-db-staging/package-versions?change=${versioned.id}&change=${plain.id}`)).body.value.items, [
        { id: versioned.id, version: '1.6.0' },
        { id: plain.id, version: '1.5.0' },
      ]);
    });

    it('that edits migrations already on the branch, alone or with migrations and code, which changes no package version', async () => {
      const before = of((await request('/api/state')).body.state, 'development').changes[0].packageVersion;
      const only = await accepted('/api/driver/changes', { server: 'development', author: 'rose', title: 'Edits only', migrations: 0, edits: true });
      const [edited] = of(only.state, 'development').changes;
      assert.deepEqual({ migrations: edited.migrations, changeTypes: edited.changeTypes, status: edited.status, packageVersion: edited.packageVersion }, { migrations: [], changeTypes: ['MIGRATION_EDITS'], status: 'MERGED', packageVersion: before });
      const all = await accepted('/api/driver/changes', { server: 'development', author: 'rose', title: 'Everything', code: true, edits: true });
      assert.deepEqual(of(all.state, 'development').changes[0].changeTypes, ['MIGRATIONS', 'CODE', 'MIGRATION_EDITS']);
      const draft = await accepted('/api/driver/drafts', { server: 'development', author: 'rose', title: 'A draft of edits', migrations: [], edits: true });
      assert.deepEqual(of(draft.state, 'development').drafts[0].changeTypes, ['MIGRATION_EDITS']);
    });

    it('as a draft', async () => {
      const { id, state } = await accepted('/api/driver/drafts', { server: 'development', author: 'donna', title: 'Glamping pods' });
      assert.deepEqual(of(state, 'development').drafts.map((draft) => ({ id: draft.id, state: draft.state, author: draft.author.id, levels: draft.migrations.map(({ level }) => level) })), [{ id, state: 'DRAFT', author: 'donna', levels: [10] }]);
    });

    it('unless the driver or the sandbox refuses it', async () => {
      await refused('/api/driver/changes', { server: 'staging', author: 'rose', title: 'Direct' }, 'Nothing arrives on staging, which receives its changes in releases from development');
      await refused('/api/driver/changes', { server: 'development', author: 'dee', title: 'Unknown' }, 'The arrival is not valid: author is dee, who is not a user');
      await refused('/api/driver/changes', { server: 'development', author: 'rose' }, 'An arrival needs a title');
      await refused('/api/driver/drafts', { server: 'development', author: 'rose', title: 'Many', migrations: 21 }, 'The migrations of an arrival are a list, or a number of them from 0 to 20');
      await refused('/api/driver/changes', { server: 'development', author: 'rose', title: 'Blank', packageVersion: ' ' }, 'The arrival is not valid: packageVersion must be a string that is not blank');
      await refused('/api/driver/changes', { server: 'development', author: 'rose', title: 'Again', migrations: [{ namespace: 'default', level: 9, name: '0009.again.yaml' }] }, 'The arrival is not valid: migrations[0] adds the migration default 9, which the change late-availability already adds');
    });

    it('unless it has no migrations, no code and no edits to migrations', async () => {
      const before = of((await request('/api/state')).body.state, 'development');
      await refused('/api/driver/changes', { server: 'development', author: 'rose', title: 'Nothing', migrations: 0 }, 'An arrival needs migrations, code or edits to migrations');
      await refused('/api/driver/changes', { server: 'development', author: 'rose', title: 'Nothing', migrations: 0, code: false, edits: false }, 'An arrival needs migrations, code or edits to migrations');
      await refused('/api/driver/changes', { server: 'development', author: 'rose', title: 'Nothing', migrations: [] }, 'An arrival needs migrations, code or edits to migrations');
      await refused('/api/driver/drafts', { server: 'development', author: 'rose', title: 'Nothing', migrations: 0 }, 'An arrival needs migrations, code or edits to migrations');
      await refused('/api/driver/drafts', { server: 'development', author: 'rose', title: 'Nothing', migrations: [], packageVersion: '9.0.0' }, 'An arrival needs migrations, code or edits to migrations');
      const after = of((await request('/api/state')).body.state, 'development');
      assert.deepEqual({ changes: ids(after.changes), drafts: ids(after.drafts) }, { changes: ids(before.changes), drafts: ids(before.drafts) });
    });

    it('with the package version after the newest by semantic version, where a pre-release is older than its release', async () => {
      await accepted('/api/driver/changes', { server: 'development', author: 'rose', title: 'Released', migrations: 0, code: true, packageVersion: '1.10.0' });
      await accepted('/api/driver/changes', { server: 'development', author: 'rose', title: 'Candidate', migrations: 0, code: true, packageVersion: '1.10.0-rc.1' });
      await accepted('/api/driver/changes', { server: 'development', author: 'rose', title: 'Named', migrations: 0, code: true, packageVersion: 'nightly' });
      const plain = await accepted('/api/driver/changes', { server: 'development', author: 'rose', title: 'Plain' });
      assert.equal(of(plain.state, 'development').changes[0].packageVersion, '1.10.0');
      const code = await accepted('/api/driver/drafts', { server: 'development', author: 'rose', title: 'Code', code: true });
      assert.equal(of(code.state, 'development').drafts[0].packageVersion, '1.10.1');
    });
  });

  describe('acts as a named user', () => {
    it('to take a draft to a change and release it to the next server, proposed, approved and merged by different users', async () => {
      const { id } = await accepted('/api/driver/drafts', { server: 'development', author: 'donna', title: 'Glamping pods' });
      const proposed = await accepted('/api/driver/actions', { user: 'donna', action: 'proposeDraft', server: 'development', draft: id });
      assert.equal(proposed.result.value.state, 'PROPOSED');
      const own = await accepted('/api/driver/actions', { user: 'donna', action: 'approveDraft', server: 'development', draft: id });
      assert.equal(own.result.refusal.reason, 'NOT_PERMITTED');
      const approvedDraft = await accepted('/api/driver/actions', { user: 'rose', action: 'approveDraft', server: 'development', draft: id });
      assert.deepEqual(of(approvedDraft.state, 'development').drafts.map((draft) => [draft.id, draft.state, draft.approver.id]), [[id, 'APPROVED', 'rose']]);
      const mergedDraft = await accepted('/api/driver/actions', { user: 'donna', action: 'mergeDraft', server: 'development', draft: id });
      assert.deepEqual(of(mergedDraft.state, 'development').drafts, []);
      assert.equal(of(mergedDraft.state, 'development').changes[0].id, id);
      const release = await accepted('/api/driver/actions', { user: 'rose', action: 'proposeRelease', server: 'staging', upTo: id });
      assert.deepEqual(of(release.state, 'staging').releases.map(({ state, changes }) => ({ state, changes: ids(changes) })), [{ state: 'PROPOSED', changes: [id, 'late-availability'] }]);
      const approved = await accepted('/api/driver/actions', { user: 'donna', action: 'approveRelease', server: 'staging', release: release.result.value.id });
      assert.deepEqual(of(approved.state, 'staging').releases.map(({ state, approvals }) => [state, approvals.map(({ approver }) => approver.id)]), [['APPROVED', ['donna']]]);
      assert.notEqual(of(approved.state, 'staging').changes[0].id, id);
      assert.deepEqual(ids(of(approved.state, 'staging').available), [id, 'late-availability']);
      const merged = await accepted('/api/driver/actions', { user: 'sarah', action: 'mergeRelease', server: 'staging', release: release.result.value.id });
      assert.deepEqual(of(merged.state, 'staging').releases.map(({ state, proposer, approvals, merger }) => [state, proposer.id, approvals.map(({ approver }) => approver.id), merger.id]), [['MERGED', 'rose', ['donna'], 'sarah']]);
      assert.deepEqual(ids(of(merged.state, 'staging').changes).slice(0, 2), [id, 'late-availability']);
      assert.deepEqual(of(merged.state, 'staging').changes[0].release.merger.id, 'sarah');
      assert.deepEqual(of(merged.state, 'staging').available, []);
      assert.deepEqual(ids(of(merged.state, 'production').available).slice(0, 2), [id, 'late-availability']);
    });

    it('to withdraw a draft and a release', async () => {
      const { id } = await accepted('/api/driver/drafts', { server: 'development', author: 'donna', title: 'Glamping pods' });
      await accepted('/api/driver/actions', { user: 'donna', action: 'proposeDraft', server: 'development', draft: id });
      assert.equal((await accepted('/api/driver/actions', { user: 'sarah', action: 'withdrawDraft', server: 'development', draft: id })).result.value.state, 'DRAFT');
      const release = await accepted('/api/driver/actions', { user: 'rose', action: 'proposeRelease', server: 'staging', upTo: 'late-availability' });
      assert.equal((await accepted('/api/driver/actions', { user: 'rose', action: 'withdrawRelease', server: 'staging', release: release.result.value.id })).result.value.state, 'WITHDRAWN');
    });

    it('to squash a release, which the server can apply and whose changes stay available until a later release is merged', async () => {
      const release = await accepted('/api/driver/actions', { user: 'rose', action: 'proposeRelease', server: 'staging', upTo: 'late-availability' });
      const squashed = await accepted('/api/driver/actions', { user: 'donna', action: 'squashRelease', server: 'staging', release: release.result.value.id });
      assert.deepEqual(of(squashed.state, 'staging').releases.map(({ state, unlinked, merger }) => [state, unlinked, merger.id]), [['MERGED', true, 'donna']]);
      assert.deepEqual(ids(of(squashed.state, 'staging').available), ['late-availability']);
      assert.deepEqual(ids(of(squashed.state, 'staging').squashed), ['late-availability']);
      assert.deepEqual(of(squashed.state, 'staging').levels, { branch: { default: 9 }, server: { default: 6 } });
      const applied = await accepted('/api/servers/staging/applied', { level: 'ALL' });
      assert.deepEqual(of(applied.state, 'staging').levels, { branch: { default: 9 }, server: { default: 9 } });
      assert.deepEqual(of(applied.state, 'staging').squashed.map(({ status }) => status), ['DEPLOYED']);
      assert.deepEqual((await ui('/servers/park-db-staging/unlinked')).body.value, { unlinked: { id: release.result.value.id, name: '#1' } });
      const again = await accepted('/api/driver/actions', { user: 'donna', action: 'squashRelease', server: 'staging', release: release.result.value.id });
      assert.equal(again.result.refusal.reason, 'WRONG_STATE');
      const later = await accepted('/api/driver/actions', { user: 'rose', action: 'proposeRelease', server: 'staging', upTo: 'late-availability' });
      await accepted('/api/driver/actions', { user: 'donna', action: 'approveRelease', server: 'staging', release: later.result.value.id });
      const merged = await accepted('/api/driver/actions', { user: 'rose', action: 'mergeRelease', server: 'staging', release: later.result.value.id });
      assert.deepEqual(of(merged.state, 'staging').releases.map(({ state, unlinked }) => [state, unlinked]), [['MERGED', undefined], ['MERGED', undefined]]);
      assert.equal(of(merged.state, 'staging').changes[0].id, 'late-availability');
      assert.deepEqual(of(merged.state, 'staging').squashed, []);
      assert.deepEqual(of(merged.state, 'staging').levels, { branch: { default: 9 }, server: { default: 9 } });
      assert.deepEqual((await ui('/servers/park-db-staging/unlinked')).body.value, {});
    });

    it('unless the request is not one it knows', async () => {
      await refused('/api/driver/actions', { user: 'rose', action: 'deploy', server: 'staging' }, 'An action is one of proposeDraft, approveDraft, mergeDraft, withdrawDraft, proposeRelease, approveRelease, mergeRelease, withdrawRelease, squashRelease, not deploy');
      await refused('/api/driver/actions', { user: 'rose', action: 'proposeRelease', server: 'staging' }, "The action proposeRelease needs 'upTo'");
      await refused('/api/driver/actions', { user: 'dee', action: 'proposeRelease', server: 'staging', upTo: 'late-availability' }, 'dee is not a user of the in-memory driver');
      await refused('/api/driver/actions', { user: 'rose', action: 'proposeRelease', server: 'test', upTo: 'late-availability' }, "There is no server with the id 'test'");
    });
  });

  describe('sets a fault on the driver', () => {
    it('that makes an operation fail until it is restored', async (context) => {
      context.mock.method(console, 'error', () => {});
      const { state } = await accepted('/api/driver/faults', { operation: 'listChanges', kind: 'FAIL' });
      assert.deepEqual(state.faults, { listChanges: { kind: 'FAIL', message: 'The in-memory driver was told to fail listChanges' } });
      assert.deepEqual(await ui('/servers/park-db-staging/changes'), { status: 502, body: { error: "The driver '@filby/in-memory-driver' failed" } });
      assert.equal((await ui('/servers/park-db-staging/branches')).status, 200);
      const restored = await accepted('/api/driver/faults', { operation: 'listChanges', kind: 'NONE' });
      assert.deepEqual(restored.state.faults, {});
      assert.equal((await ui('/servers/park-db-staging/changes')).status, 200);
    });

    it('that makes the package version of every change unreadable, which Filby UI reports for each change', async (context) => {
      context.mock.method(console, 'error', () => {});
      await accepted('/api/driver/faults', { operation: 'getPackageVersion', kind: 'FAIL' });
      assert.deepEqual((await ui('/servers/park-db-staging/package-versions?change=summer-offers')).body.value.items, [{ id: 'summer-offers', version: null }]);
      await accepted('/api/driver/faults', { operation: 'getPackageVersion', kind: 'NONE' });
      assert.deepEqual((await ui('/servers/park-db-staging/package-versions?change=summer-offers')).body.value.items, [{ id: 'summer-offers', version: '1.5.0' }]);
    });

    it('that makes an operation answer slowly', async () => {
      const { state } = await accepted('/api/driver/faults', { operation: 'branch', kind: 'SLOW', milliseconds: 150 });
      assert.deepEqual(state.faults, { branch: { kind: 'SLOW', milliseconds: 150 } });
      const started = Date.now();
      assert.equal((await ui('/servers/park-db-development/branches')).status, 200);
      assert.ok(Date.now() - started >= 140);
      await accepted('/api/driver/faults', { kind: 'NONE' });
    });

    it('unless it is not one the driver has', async () => {
      await refused('/api/driver/faults', { operation: 'listChanges', kind: 'BREAK' }, 'A fault is one of FAIL, SLOW, NONE, not BREAK');
      await refused('/api/driver/faults', { operation: 'listEverything', kind: 'FAIL' }, 'listEverything is not an operation of a driver. The operations are capabilities, signIn, continueSignIn, signOut, whoAmI, branch, access, waiting, listDrafts, getDraft, proposeDraft, approveDraft, mergeDraft, withdrawDraft, listChanges, getPackageVersion, listReleases, proposeRelease, approveRelease, mergeRelease, withdrawRelease, getOrigin');
      await refused('/api/driver/faults', { operation: 'branch', kind: 'SLOW' }, 'A slow operation waits for a number of milliseconds above zero');
    });
  });

  describe('applies migrations to a server', () => {
    it('up to a level, which can be part of a change', async () => {
      await accepted('/api/driver/changes', { server: 'development', author: 'rose', title: 'Catalogue 2027', migrations: 2 });
      const { state } = await accepted('/api/servers/development/applied', { level: 10 });
      const development = of(state, 'development');
      assert.deepEqual(development.levels.server, { default: 10 });
      assert.deepEqual(development.changes.slice(0, 2).map(({ id, status, migrations }) => ({ id, status, applied: migrations.map(({ applied }) => applied) })), [
        { id: 'change-1', status: 'PARTIAL', applied: [true, false] },
        { id: 'late-availability', status: 'DEPLOYED', applied: [true] },
      ]);
      const applied = (await ui('/servers/park-db-development/admin/migrations')).body;
      assert.deepEqual(applied.slice(0, 2).map(({ level, comment, file }) => ({ level, comment, file })), [
        { level: 10, comment: 'catalogue-2027-1', file: { name: '0010.catalogue-2027-1.yaml', url: null } },
        { level: 9, comment: 'late-availability', file: { name: '0009.late-availability.yaml', url: null } },
      ]);
      assert.ok(Date.now() - Date.parse(applied[0].applied) < 5000);
    });

    it('keeping the time of what was already applied, and removing what is above the level', async () => {
      const before = of((await request('/api/state')).body.state, 'staging').stub.applied;
      const raised = await accepted('/api/servers/staging/applied', { level: 7 });
      assert.deepEqual(of(raised.state, 'staging').stub.applied.slice(1), before);
      assert.deepEqual(of(raised.state, 'staging').changes.slice(0, 2).map(({ status }) => status), ['AWAITING', 'DEPLOYED']);
      const lowered = await accepted('/api/servers/staging/applied', { level: 4 });
      assert.deepEqual(of(lowered.state, 'staging').levels.server, { default: 4 });
      assert.deepEqual(of(lowered.state, 'staging').stub.applied, before.filter(({ namespace, level }) => namespace === 'filby' || level <= 4));
    });

    it('with everything on its branch, or nothing', async () => {
      const all = await accepted('/api/servers/staging/applied', { level: 'ALL' });
      assert.deepEqual(of(all.state, 'staging').levels, { branch: { default: 8 }, server: { default: 8 } });
      const none = await accepted('/api/servers/staging/applied', { level: 'NONE' });
      assert.deepEqual(of(none.state, 'staging').levels.server, {});
      assert.deepEqual(of(none.state, 'staging').stub.applied.map(({ namespace }) => namespace), ['filby', 'filby', 'filby']);
    });

    it('in one namespace and not the others', async () => {
      await accepted('/api/driver/changes', { server: 'development', author: 'rose', title: 'Prices', migrations: [{ namespace: 'prices', level: 1, name: '0001.prices.sql' }, { namespace: 'prices', level: 2, name: '0002.prices.sql' }] });
      const prices = await accepted('/api/servers/development/applied', { level: 1, namespace: 'prices' });
      assert.deepEqual(of(prices.state, 'development').levels.server, { default: 8, prices: 1 });
      const other = await accepted('/api/servers/development/applied', { level: 9 });
      assert.deepEqual(of(other.state, 'development').levels.server, { default: 9, prices: 1 });
      const cleared = await accepted('/api/servers/development/applied', { level: 'NONE', namespace: 'prices' });
      assert.deepEqual(of(cleared.state, 'development').levels.server, { default: 9 });
    });

    it('unless the level is not one', async () => {
      await refused('/api/servers/staging/applied', { level: 'latest' }, "A level is a whole number, 'ALL' or 'NONE'");
      await refused('/api/servers/staging/applied', {}, "A level is a whole number, 'ALL' or 'NONE'");
      await refused('/api/servers/test/applied', { level: 1 }, "There is no server with the id 'test'");
    });
  });

  describe('changes what a server reports', () => {
    it('as the versions of its instances', async () => {
      const { state } = await accepted('/api/servers/staging/versions', { versions: ['1.4.0', '1.5.0', null] });
      assert.deepEqual(of(state, 'staging').stub.versions, ['1.4.0', '1.5.0', null]);
      assert.deepEqual((await ui('/servers/park-db-staging/admin/instances')).body.map(({ version }) => version), ['1.4.0', '1.5.0', null]);
      await refused('/api/servers/staging/versions', { versions: '1.5.0' }, 'The versions must be a list with a string or null for each instance');
    });

    it('which decides whether a change with code is deployed, by semantic version', async () => {
      const { id } = await accepted('/api/driver/changes', { server: 'development', author: 'rose', title: 'Code', migrations: 0, code: true, packageVersion: '1.10.0' });
      const statusWith = async (versions) => of((await accepted('/api/servers/development/versions', { versions })).state, 'development').changes.find((change) => change.id === id).status;
      assert.equal(await statusWith(['1.10.0']), 'DEPLOYED');
      assert.equal(await statusWith(['1.10.0-rc.1']), 'AWAITING');
      assert.equal(await statusWith(['1.9.9']), 'AWAITING');
      assert.equal(await statusWith(['1.10.1', '1.10.0+build.7', null]), 'DEPLOYED');
      assert.equal(await statusWith(['1.10.1', '1.9.0']), 'AWAITING');
      assert.equal(await statusWith(['1.10.1', 'nightly']), 'MERGED');
      assert.equal(await statusWith([null]), 'MERGED');
    });

    it('as the state of a hook', async () => {
      const name = 'booking-system/add-change-set/parks-v1';
      const { state } = await accepted('/api/servers/production/hooks', { name, state: 'GAVE_UP' });
      assert.deepEqual(of(state, 'production').stub.hooks.map((hook) => hook.state), ['GAVE_UP', 'OK']);
      const [hook] = (await ui('/servers/park-db-production/admin/status')).body.hooks;
      assert.deepEqual({ name: hook.name, exhausted: hook.deliveries[0].pending.map(({ exhausted }) => exhausted) }, { name, exhausted: [true] });
      await refused('/api/servers/production/hooks', { name: 'missing', state: 'OK' }, 'Production has no hook named missing');
    });
  });

  describe('changes the mode of a server', () => {
    it('to silent, which Filby UI cannot reach, and back', async () => {
      const silent = await accepted('/api/servers/staging/mode', { kind: 'SILENT' });
      assert.deepEqual(of(silent.state, 'staging').stub.mode, { kind: 'SILENT' });
      assert.deepEqual(await ui('/servers/park-db-staging/admin/migrations'), { status: 502, body: { error: "Server 'Park DB (Staging)' could not be reached" } });
      assert.equal((await ui('/servers/park-db-production/admin/migrations')).status, 200);
      assert.equal((await ui('/servers/park-db-staging/changes')).status, 200);
      const answering = await accepted('/api/servers/staging/mode', { kind: 'ANSWERING' });
      assert.equal(of(answering.state, 'staging').stub.port, of(silent.state, 'staging').stub.port);
      assert.equal((await ui('/servers/park-db-staging/admin/migrations')).status, 200);
    });

    it('to a status or a malformed body, for every route or for one', async () => {
      await accepted('/api/servers/staging/mode', { kind: 'STATUS', status: 503 });
      assert.equal((await ui('/servers/park-db-staging/admin/migrations')).status, 503);
      await accepted('/api/servers/staging/mode', { kind: 'ANSWERING' });
      const scoped = await accepted('/api/servers/staging/mode', { kind: 'MALFORMED', route: 'instances' });
      assert.deepEqual({ mode: of(scoped.state, 'staging').stub.mode, routes: of(scoped.state, 'staging').stub.routes }, { mode: { kind: 'ANSWERING' }, routes: { instances: { kind: 'MALFORMED' } } });
      assert.equal(await (await fetch(`${sandbox.urls.ui}/servers/park-db-staging/admin/instances`)).text(), '{"malformed":');
      assert.equal((await ui('/servers/park-db-staging/admin/migrations')).status, 200);
      await refused('/api/servers/staging/mode', { kind: 'STATUS' }, 'The STATUS mode needs a status from 400 to 599');
      await refused('/api/servers/staging/mode', { kind: 'SILENT', route: 'instances' }, 'A mode here is ANSWERING, STATUS, MALFORMED, not SILENT');
    });
  });

  describe('loads a scenario', () => {
    it('by name, on the same ports, with a new driver and new stubs', async () => {
      const before = (await request('/api/state')).body.state;
      await accepted('/api/servers/staging/mode', { kind: 'SILENT' });
      await accepted('/api/driver/faults', { operation: 'branch', kind: 'FAIL' });
      const { state } = await accepted('/api/scenario', { name: 'partially-deployed' });
      assert.equal(state.scenario.name, 'partially-deployed');
      assert.deepEqual(state.faults, {});
      assert.deepEqual(state.servers.map(({ url }) => url), before.servers.map(({ url }) => url));
      assert.equal(of(state, 'staging').changes[0].status, 'PARTIAL');
      assert.equal((await ui('/servers/park-db-staging/changes?page=1&size=5')).body.value.items[0].id, 'catalogue-2027');
      assert.deepEqual((await ui('/servers/park-db-staging/admin/migrations')).body.filter(({ namespace }) => namespace === 'default')[0].level, 7);
      await refused('/api/scenario', { name: 'missing' }, "There is no scenario named 'missing'");
      await refused('/api/scenario', {}, "A scenario is named in lower case letters, digits and hyphens, and 'undefined' is not");
      assert.equal((await request('/api/state')).body.state.scenario.name, 'partially-deployed');
      await accepted('/api/scenario', { name: 'awaiting-deployment' });
    });

    it('again when it is reset, which undoes every change', async () => {
      await accepted('/api/driver/changes', { server: 'development', author: 'rose', title: 'Extra' });
      await accepted('/api/servers/staging/applied', { level: 'ALL' });
      await accepted('/api/servers/staging/versions', { versions: [] });
      const { state } = await accepted('/api/reset');
      assert.equal(state.scenario.name, 'awaiting-deployment');
      assert.equal(of(state, 'development').changes[0].id, 'late-availability');
      assert.deepEqual({ levels: of(state, 'staging').levels.server, versions: of(state, 'staging').stub.versions }, { levels: { default: 6 }, versions: ['1.4.0'] });
    });
  });

  describe('serves its control page', () => {
    it('with its script and its styles', async () => {
      for (const [path, type, text] of [
        ['/', 'text/html; charset=utf-8', '<title>Filby sandbox</title>'],
        ['/control.js', 'text/javascript; charset=utf-8', '/api/state'],
        ['/control.css', 'text/css; charset=utf-8', 'prefers-color-scheme: dark'],
      ]) {
        const response = await fetch(`${sandbox.urls.control}${path}`);
        assert.deepEqual({ status: response.status, type: response.headers.get('Content-Type') }, { status: 200, type });
        assert.ok((await response.text()).includes(text));
      }
    });

    it('and refuses what it does not have', async () => {
      assert.deepEqual(await request('/api/missing').then(({ status, body }) => ({ status, body })), { status: 404, body: { error: 'The sandbox has nothing at /api/missing' } });
      assert.equal((await request('/../package.json')).status, 404);
      assert.deepEqual(await request('/api/state', { method: 'POST' }).then(({ status, headers }) => ({ status, allow: headers.get('Allow') })), { status: 405, allow: 'GET' });
      assert.deepEqual(await request('/api/reset').then(({ status, headers }) => ({ status, allow: headers.get('Allow') })), { status: 405, allow: 'POST' });
      assert.equal((await request('/api/reset', { method: 'POST', body: '{}' })).status, 415);
      assert.equal((await request('/api/reset', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '[]' })).status, 400);
      assert.equal((await request('/api/reset', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{' })).status, 400);
    });

    it('and reads a body as UTF-8, whichever bytes each chunk ends on', async () => {
      const { port } = new URL(sandbox.urls.control);
      const body = Buffer.from(JSON.stringify({ name: 'café' }));
      const split = body.indexOf(0xc3) + 1;
      const answer = await sent({ port, path: '/api/scenario', method: 'POST', headers: { 'Content-Type': 'application/json' } }, [body.subarray(0, split), body.subarray(split)]);
      assert.deepEqual(answer, { status: 400, body: { error: "A scenario is named in lower case letters, digits and hyphens, and 'café' is not" } });
    });

    it('and refuses a body of more than 65536 bytes, however many characters it holds', async () => {
      const body = (length) => JSON.stringify({ title: 'é'.repeat(length) });
      const reset = (text) => request('/api/reset', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: text });
      assert.equal(Buffer.byteLength(body(32762)), 65536);
      assert.equal((await reset(body(32762))).status, 200);
      assert.deepEqual(await reset(body(32763)).then(({ status, body: answer }) => ({ status, answer })), { status: 400, answer: { error: 'The body of this request must be a JSON object' } });
      assert.equal((await request('/api/state')).status, 200);
    });

    it('and answers 400 for a request it cannot read, and carries on', async () => {
      const { port } = new URL(sandbox.urls.control);
      assert.equal(await statusOf({ port, path: '//' }), 400);
      assert.equal(await statusOf({ port, path: '/api/servers/%E0%A4%A/mode', method: 'POST', headers: { 'Content-Type': 'application/json' } }), 400);
      assert.equal((await request('/api/state')).status, 200);
    });
  });
});

describe('Starting the sandbox', () => {
  it('uses the ports it is given, with the stubs on the ports after the first', async (context) => {
    const taken = createServer();
    await new Promise((resolve) => taken.listen(0, '127.0.0.1', resolve));
    context.after(() => taken.close());
    const { port } = taken.address();
    await assert.rejects(createSandbox({ ports: { ...EPHEMERAL, ui: port } }).start(), { message: `Port ${port} is in use, so Filby UI cannot listen on it` });
    await assert.rejects(createSandbox({ ports: { ...EPHEMERAL, control: port } }).start(), { message: `Port ${port} is in use, so the control page cannot listen on it` });
    await assert.rejects(createSandbox({ ports: { ...EPHEMERAL, stubs: port } }).start(), { message: `Port ${port} is in use, so the stub for Development cannot listen on it` });
  });

  it('gives a server that starts silent the port it answers on later', async (context) => {
    const sandbox = await createSandbox({ scenario: 'not-responding', ports: EPHEMERAL }).start();
    context.after(() => sandbox.stop());
    const { staging } = sandbox.urls.servers;
    assert.notEqual(new URL(staging).port, '0');
    await assert.rejects(fetch(`${staging}/admin/instances`));
    assert.equal((await fetch(`${sandbox.urls.ui}/servers/park-db-staging/admin/instances`)).status, 502);
    await sandbox.setMode('staging', { kind: 'ANSWERING' });
    assert.equal(sandbox.urls.servers.staging, staging);
    assert.equal((await fetch(`${sandbox.urls.ui}/servers/park-db-staging/admin/instances`)).status, 200);
  });

  it('keeps the scenario it has working when the stubs of another cannot start', async (context) => {
    const directory = await mkdtemp(join(tmpdir(), 'filby-sandbox-'));
    context.after(() => rm(directory, { recursive: true }));
    const users = [{ userName: 'rose', name: 'Rose Tyler', password: 'rose' }];
    await writeFile(join(directory, 'one.json'), JSON.stringify({ users, servers: [{ name: 'Test' }], state: { test: { versions: ['1.0.0'] } } }));
    await writeFile(join(directory, 'two.json'), JSON.stringify({ users, servers: [{ name: 'Test' }, { name: 'Live', branch: 'live', from: 'Test' }] }));
    const taken = createServer();
    context.after(() => taken.close());
    const stubs = await beside(taken);
    const sandbox = await createSandbox({ scenario: 'one', directory, ports: { ...EPHEMERAL, stubs } }).start();
    context.after(() => sandbox.stop());
    sandbox.fault({ operation: 'listChanges', kind: 'FAIL' });

    await assert.rejects(sandbox.loadScenario('two'), { message: `Port ${stubs + 1} is in use, so the stub for Live cannot listen on it` });

    const state = await sandbox.state();
    assert.equal(state.scenario.name, 'one');
    assert.deepEqual(Object.keys(state.faults), ['listChanges']);
    assert.deepEqual((await (await fetch(`${sandbox.urls.ui}/servers/park-db-test/admin/instances`)).json()).map(({ version }) => version), ['1.0.0']);
  });

  it('closes every Filby UI it replaces, and the last one when it stops', async (context) => {
    const sweeps = new Set();
    const { setInterval: set, clearInterval: clear } = globalThis;
    context.mock.method(globalThis, 'setInterval', (work, delay, ...rest) => {
      const timer = set(work, delay, ...rest);
      if (delay === 60000) sweeps.add(timer);
      return timer;
    });
    context.mock.method(globalThis, 'clearInterval', (timer) => {
      sweeps.delete(timer);
      clear(timer);
    });
    const sandbox = await createSandbox({ ports: EPHEMERAL }).start();
    context.after(() => sandbox.stop());
    assert.equal(sweeps.size, 1);
    await sandbox.loadScenario('awaiting-merge');
    assert.equal(sweeps.size, 1);
    await sandbox.reset();
    assert.equal(sweeps.size, 1);
    await assert.rejects(sandbox.loadScenario('missing'));
    assert.equal(sweeps.size, 1);
    assert.equal((await fetch(`${sandbox.urls.ui}/config.json`)).status, 200);
    await sandbox.stop();
    assert.equal(sweeps.size, 0);
  });

  it('is refused for a scenario that does not exist', async () => {
    await assert.rejects(createSandbox({ scenario: 'missing', ports: EPHEMERAL }).start(), { message: "There is no scenario named 'missing'" });
  });
});

function statusOf(options) {
  return new Promise((resolve, reject) => {
    send({ host: '127.0.0.1', ...options }, (response) => {
      response.resume();
      resolve(response.statusCode);
    })
      .on('error', reject)
      .end(options.method === 'POST' ? '{}' : undefined);
  });
}

function sent(options, chunks) {
  return new Promise((resolve, reject) => {
    const outgoing = send({ host: '127.0.0.1', ...options }, (response) => {
      const received = [];
      response.on('data', (chunk) => received.push(chunk));
      response.on('end', () => resolve({ status: response.statusCode, body: JSON.parse(Buffer.concat(received).toString('utf8')) }));
    }).on('error', reject);
    const [first, ...rest] = chunks;
    outgoing.write(first, () => setTimeout(() => outgoing.end(Buffer.concat(rest)), 50));
  });
}

async function beside(taken) {
  for (let attempt = 0; attempt < 20; attempt++) {
    const free = createServer();
    await new Promise((resolve) => free.listen(0, '127.0.0.1', resolve));
    const { port } = free.address();
    await new Promise((resolve) => free.close(resolve));
    const listening = await new Promise((resolve) => {
      taken.once('error', () => resolve(false));
      taken.listen(port + 1, '127.0.0.1', () => resolve(true));
    });
    if (listening) return port;
  }
  throw new Error('No two neighbouring ports were free');
}
