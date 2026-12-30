import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, describe, it } from 'node:test';

import { createSandbox, listScenarios, loadScenario } from '../lib/index.js';

const NOW = new Date('2026-12-25T12:00:00.000Z');
const EXPECTED = ['awaiting-approval', 'awaiting-deployment', 'awaiting-merge', 'code-awaiting-deployment', 'code-warning', 'failing-hook', 'many-pending', 'migration-warning', 'not-responding', 'other-changes', 'package-version-error', 'partially-deployed', 'sign-in-required', 'squashed-release', 'two-versions', 'up-to-date', 'upstream-version-error', 'version-error'];
const USERS = [{ userName: 'rose', name: 'Rose Tyler', password: 'rose' }];
const CHANGE = { id: 'parks', title: 'Parks', comment: '', author: 'rose', migrations: [{ namespace: 'default', level: 1, name: '0001.parks.yaml' }], changeTypes: ['MIGRATIONS'], packageVersion: '1.0.0' };

describe('The scenarios of the sandbox', () => {
  let sandbox;

  before(async () => {
    sandbox = await createSandbox({ ports: { ui: 0, control: 0, stubs: 0 } }).start();
  });

  after(async () => {
    await sandbox.stop();
  });

  async function loaded(name) {
    await sandbox.loadScenario(name);
    const state = await sandbox.state();
    return { state, ...Object.fromEntries(state.servers.map((server) => [server.id, server])) };
  }

  const pending = ({ changes }) => changes.filter(({ status }) => status === 'AWAITING' || status === 'PARTIAL').map(({ id }) => id);
  const ids = (items) => items.map(({ id }) => id);
  const parts = (version) => version.split('.').map(Number);
  const descending = (one, other) => parts(other).reduce((found, part, index) => found || part - parts(one)[index], 0);

  it('are listed by name with a description', async () => {
    const scenarios = await listScenarios();
    assert.deepEqual(ids(scenarios.map(({ name }) => ({ id: name }))), EXPECTED);
    for (const { name, description } of scenarios) assert.ok(description.length > 20, `${name} has no description`);
  });

  for (const name of EXPECTED) {
    it(`include ${name}, which loads with a pipeline of three servers and the three users`, async () => {
      const { state } = await loaded(name);
      assert.equal(state.scenario.name, name);
      assert.deepEqual(state.servers.map(({ name: title, branch, upstream }) => ({ title, branch, upstream })), [
        { title: 'Development', branch: 'main', upstream: undefined },
        { title: 'Staging', branch: 'staging', upstream: 'development' },
        { title: 'Production', branch: 'production', upstream: 'staging' },
      ]);
      assert.deepEqual(state.users.map(({ userName }) => userName), ['rose', 'donna', 'sarah']);
      for (const { stub } of state.servers) assert.equal(stub.hooks.length, 2);
    });

    it(`give every change and draft of ${name} a package version, which never goes down along a branch`, async () => {
      const { state } = await loaded(name);
      for (const { id, changes, drafts } of state.servers) {
        const without = [...changes, ...drafts].filter(({ packageVersion }) => packageVersion === undefined);
        assert.deepEqual(ids(without), [], id);
        const versions = [...drafts, ...changes].flatMap(({ packageVersion }) => packageVersion ?? []);
        assert.deepEqual(versions, [...versions].sort(descending), `${name} ${id}`);
      }
    });

    it(`give every change of ${name} that has code a higher package version than the change before it`, async () => {
      const { state } = await loaded(name);
      for (const { id, changes } of state.servers) {
        const unchanged = changes.filter(({ changeTypes }, index) => changeTypes.includes('CODE') && index + 1 < changes.length && descending(changes[index + 1].packageVersion, changes[index].packageVersion) <= 0);
        assert.deepEqual(ids(unchanged), [], `${name} ${id}`);
      }
    });
  }

  it('have a server that is up to date running the package version of its newest change', async () => {
    const { development, staging, production } = await loaded('up-to-date');
    for (const server of [development, staging, production]) assert.deepEqual([...new Set(server.stub.versions)], [server.changes[0].packageVersion]);
  });

  it('have an up-to-date pipeline', async () => {
    const { development, staging, production } = await loaded('up-to-date');
    for (const server of [development, staging, production]) {
      assert.deepEqual(server.levels, { branch: { default: 6 }, server: { default: 6 } });
      assert.deepEqual(pending(server), []);
      assert.deepEqual(server.available, []);
      assert.deepEqual(server.stub.mode, { kind: 'ANSWERING' });
    }
    assert.deepEqual(development.changes.map(({ status }) => status), ['DEPLOYED', 'DEPLOYED', 'DEPLOYED', 'DEPLOYED', 'DEPLOYED', 'DEPLOYED']);
  });

  it('have changes awaiting deployment', async () => {
    const { development, staging } = await loaded('awaiting-deployment');
    assert.deepEqual(pending(staging), ['summer-offers', 'pitch-prices']);
    const [newer, older] = staging.changes.map(({ release, since }) => ({ ...release, since }));
    assert.deepEqual(newer, older);
    const [approval] = newer.approvals;
    assert.ok(newer.proposedAt < approval.approvedAt && approval.approvedAt < newer.since);
    assert.deepEqual([newer.proposer.id, newer.approvals.map(({ approver }) => approver.id), newer.merger.id], ['rose', ['donna'], 'sarah']);
    assert.deepEqual(pending(development), ['late-availability']);
    assert.deepEqual(ids(staging.available), ['late-availability']);
  });

  it('have changes that edit migrations already on the branch, which no server has to deploy', async () => {
    const { development, staging, production } = await loaded('other-changes');
    assert.deepEqual(development.changes.slice(0, 2).map(({ id, changeTypes, status }) => ({ id, changeTypes, status })), [
      { id: 'pitch-prices', changeTypes: ['MIGRATIONS', 'OTHER'], status: 'DEPLOYED' },
      { id: 'vat-rate-wording', changeTypes: ['OTHER'], status: 'MERGED' },
    ]);
    assert.deepEqual(development.drafts.map(({ id, changeTypes, migrations }) => ({ id, changeTypes, migrations })), [{ id: 'park-names', changeTypes: ['OTHER'], migrations: [] }]);
    assert.deepEqual({ id: staging.changes[0].id, status: staging.changes[0].status }, { id: 'vat-rate-wording', status: 'MERGED' });
    assert.deepEqual(ids(staging.available), ['pitch-prices']);
    assert.deepEqual(ids(production.available), ['vat-rate-wording']);
    for (const server of [development, staging, production]) assert.deepEqual(pending(server), []);
  });

  it('have a partially deployed release, and the changes it blocks', async () => {
    const { staging } = await loaded('partially-deployed');
    assert.deepEqual(staging.changes[0].migrations.map(({ level, applied }) => ({ level, applied })), [
      { level: 7, applied: true },
      { level: 8, applied: false },
    ]);
    assert.equal(staging.changes[0].status, 'PARTIAL');
    assert.deepEqual(ids(staging.available), ['summer-offers', 'pitch-prices']);
  });

  it('have a server that is not responding', async () => {
    const { staging } = await loaded('not-responding');
    assert.deepEqual(staging.stub.mode, { kind: 'SILENT' });
    await assert.rejects(fetch(`${staging.stub.url}/admin/migrations`));
    assert.deepEqual(pending(staging), ['summer-offers', 'pitch-prices']);
  });

  it('have drafts and a proposal awaiting approval', async () => {
    const { development, staging } = await loaded('awaiting-approval');
    assert.deepEqual(development.drafts.map(({ id, state, proposer }) => ({ id, state, proposer: proposer?.id })), [
      { id: 'vat-2027', state: 'PROPOSED', proposer: 'donna' },
      { id: 'glamping-pods', state: 'DRAFT', proposer: undefined },
    ]);
    assert.deepEqual(staging.releases.map(({ id, state, proposer, changes }) => ({ id, state, proposer: proposer.id, changes: ids(changes) })), [{ id: 'summer-to-staging', state: 'PROPOSED', proposer: 'rose', changes: ['summer-offers', 'pitch-prices'] }]);
    assert.deepEqual(ids(staging.available), ['late-availability', 'summer-offers', 'pitch-prices']);
  });

  it('have a draft and a release that are approved and await merge', async () => {
    const { development, staging } = await loaded('awaiting-merge');
    assert.deepEqual(development.drafts.map(({ id, state, proposer, approver }) => ({ id, state, proposer: proposer?.id, approver: approver?.id })), [
      { id: 'vat-2027', state: 'APPROVED', proposer: 'donna', approver: 'sarah' },
      { id: 'glamping-pods', state: 'DRAFT', proposer: undefined, approver: undefined },
    ]);
    assert.deepEqual(staging.releases.map(({ id, state, proposer, approvals, changes }) => ({ id, state, proposer: proposer.id, approvers: approvals.map(({ approver }) => approver.id), changes: ids(changes) })), [{ id: 'summer-to-staging', state: 'APPROVED', proposer: 'rose', approvers: ['donna'], changes: ['summer-offers', 'pitch-prices'] }]);
    assert.deepEqual(ids(staging.available), ['late-availability', 'summer-offers', 'pitch-prices']);
    assert.deepEqual(ids(staging.changes).slice(0, 1), ['season-dates']);
  });

  it('have a release that was squashed, whose changes are still available and which the server has applied', async () => {
    const { staging, state } = await loaded('squashed-release');
    assert.deepEqual(staging.releases.map(({ id, name, link, state: held, unlinked, merger, changes }) => ({ id, name, link, state: held, unlinked, merger: merger.id, changes })), [{ id: 'prices-to-staging', name: '#12', link: 'https://changes.example.com/releases/12', state: 'MERGED', unlinked: true, merger: 'rose', changes: [] }]);
    assert.deepEqual(ids(staging.available), ['late-availability', 'pitch-prices']);
    assert.deepEqual(ids(staging.changes).slice(0, 1), ['season-dates']);
    assert.deepEqual(staging.squashed.map(({ id, status }) => [id, status]), [['late-availability', 'DEPLOYED'], ['pitch-prices', 'DEPLOYED']]);
    assert.deepEqual(staging.levels, { branch: { default: 8 }, server: { default: 8 } });
    const answer = await (await fetch(`${state.ui}/servers/park-db-staging/unlinked`)).json();
    assert.deepEqual(answer, { ok: true, value: { unlinked: { id: 'prices-to-staging', name: '#12', link: 'https://changes.example.com/releases/12' } } });
  });

  it('have available changes whose migrations the upstream has not applied', async () => {
    const { development, staging } = await loaded('migration-warning');
    assert.deepEqual(ids(staging.available), ['late-availability', 'summer-offers', 'pitch-prices']);
    assert.deepEqual(pending(development), ['late-availability', 'summer-offers']);
  });

  it('have instances that report two versions', async () => {
    const { staging } = await loaded('two-versions');
    assert.deepEqual(staging.stub.versions, ['1.4.0', '1.5.0', '1.5.0']);
  });

  it('have a version that cannot be read while the migrations can', async () => {
    const { staging } = await loaded('version-error');
    assert.equal((await fetch(`${staging.stub.url}/admin/instances`)).status, 500);
    assert.equal((await fetch(`${staging.stub.url}/admin/migrations`)).status, 200);
  });

  it('have a change of code alone that Staging is not yet running', async () => {
    const { development, staging } = await loaded('code-awaiting-deployment');
    assert.deepEqual({ id: staging.changes[0].id, migrations: staging.changes[0].migrations, code: staging.changes[0].changeTypes.includes('CODE'), version: staging.changes[0].packageVersion }, { id: 'booking-emails', migrations: [], code: true, version: '1.5.0' });
    assert.deepEqual(staging.stub.versions, ['1.4.0']);
    assert.deepEqual(development.stub.versions, ['1.5.0']);
    assert.deepEqual(staging.available, []);
    assert.deepEqual(pending(staging), ['booking-emails']);
    assert.deepEqual(pending(development), []);
    await sandbox.setVersions('staging', { versions: ['1.5.0'] });
    assert.equal((await sandbox.state()).servers[1].changes[0].status, 'DEPLOYED');
    await sandbox.setVersions('staging', { versions: [] });
    assert.equal((await sandbox.state()).servers[1].changes[0].status, 'MERGED');
  });

  it('have available changes with code, with migrations and with both that Development has not deployed', async () => {
    const { development, staging } = await loaded('code-warning');
    assert.deepEqual(staging.available.map(({ id, migrations, changeTypes, packageVersion }) => [id, migrations.length, changeTypes.includes('CODE'), packageVersion]), [
      ['summer-offers', 1, true, '1.6.0'],
      ['booking-emails', 0, true, '1.5.0'],
      ['pitch-prices', 1, false, '1.4.0'],
    ]);
    assert.deepEqual(development.stub.versions, ['1.4.0']);
    assert.deepEqual(pending(development), ['summer-offers', 'booking-emails', 'pitch-prices']);
    assert.deepEqual(pending(staging), []);
  });

  it('have a driver that cannot read the package version of any change, until the fault is removed', async (context) => {
    context.mock.method(console, 'error', () => {});
    const { state, staging } = await loaded('package-version-error');
    assert.deepEqual(state.faults, { getPackageVersion: { kind: 'FAIL', message: 'The in-memory driver was told to fail getPackageVersion' } });
    assert.deepEqual(ids(staging.available), ['booking-emails', 'pitch-prices']);
    const read = async () => (await (await fetch(`${state.ui}/servers/park-db-staging/package-versions?change=booking-emails&change=season-dates`)).json()).value.items;
    assert.deepEqual(await read(), [
      { id: 'booking-emails', version: null },
      { id: 'season-dates', version: null },
    ]);
    sandbox.fault({ operation: 'getPackageVersion', kind: 'NONE' });
    assert.deepEqual(await read(), [
      { id: 'booking-emails', version: '1.5.0' },
      { id: 'season-dates', version: '1.4.0' },
    ]);
    await sandbox.reset();
    assert.deepEqual((await sandbox.state()).faults, state.faults);
  });

  it('have an upstream server whose version cannot be read while its migrations can', async () => {
    const { development, staging } = await loaded('upstream-version-error');
    assert.equal((await fetch(`${development.stub.url}/admin/instances`)).status, 500);
    assert.equal((await fetch(`${development.stub.url}/admin/migrations`)).status, 200);
    assert.equal((await fetch(`${staging.stub.url}/admin/instances`)).status, 200);
    assert.deepEqual(ids(staging.available), ['summer-offers', 'booking-emails', 'pitch-prices']);
  });

  it('have a failing hook and one that has given up', async () => {
    const { staging, production } = await loaded('failing-hook');
    assert.deepEqual(staging.stub.hooks.map(({ state }) => state), ['FAILING', 'OK']);
    assert.deepEqual(production.stub.hooks.map(({ state }) => state), ['OK', 'GAVE_UP']);
  });

  it('have more pending changes than one request holds', async () => {
    const { state, development } = await loaded('many-pending');
    assert.equal(pending(development).length, 14);
    const config = await (await fetch(`${state.ui}/config.json`)).json();
    assert.ok(pending(development).length > config.releases.pageSize);
  });

  it('have a pipeline that needs a sign-in', async () => {
    const { state } = await loaded('sign-in-required');
    const answer = await (await fetch(`${state.ui}/servers/park-db-staging/changes`)).json();
    assert.equal(answer.refusal.reason, 'NOT_SIGNED_IN');
  });
});

describe('A scenario', () => {
  let directory;

  before(async () => {
    directory = await mkdtemp(join(tmpdir(), 'filby-sandbox-'));
    const write = (name, scenario) => writeFile(join(directory, `${name}.json`), typeof scenario === 'string' ? scenario : JSON.stringify(scenario));
    await write('base', {
      description: 'The base',
      servers: [{ name: 'Test (EU)' }, { name: 'Live', branch: 'live', from: 'Test (EU)' }],
      users: USERS,
      changes: [{ ...CHANGE, since: { 'test-eu': '-3d' } }],
      state: { 'test-eu': { versions: ['1.0.0'], level: 'NONE' }, live: { versions: ['0.9.0'] } },
    });
    await write('extended', { extends: 'base', changes: [{ ...CHANGE, id: 'prices', migrations: [], changeTypes: ['OTHER'], since: { 'test-eu': '-90m' } }], drafts: [{ ...CHANGE, id: 'draft', migrations: [], changeTypes: ['OTHER'], server: 'test-eu', preparedAt: '-30s' }], state: { live: { mode: 'SILENT' } }, ui: { releases: { pageSize: 5 } } });
    await write('twice', { extends: 'extended', description: 'Extended twice', state: { 'test-eu': { level: 1 } } });
    await write('loop-a', { extends: 'loop-b' });
    await write('loop-b', { extends: 'loop-a' });
    await write('unknown-key', { extends: 'base', seed: {} });
    await write('unknown-state', { extends: 'base', state: { staging: {} } });
    await write('unknown-setting', { extends: 'base', state: { live: { version: '1.0.0' } } });
    await write('no-servers', { users: USERS });
    await write('no-users', { servers: [{ name: 'Test' }] });
    await write('bad-upstream', { users: USERS, servers: [{ name: 'Live', from: 'Test' }] });
    await write('out-of-order', { users: USERS, servers: [{ name: 'Test' }, { name: 'Stage', from: 'Test' }, { name: 'Live', from: 'Test' }] });
    await write('apart', { users: USERS, servers: [{ name: 'Test' }, { name: 'Live' }] });
    await write('bad-seed', { extends: 'base', changes: [{ ...CHANGE, id: 'again', migrations: [], changeTypes: ['OTHER'], since: { live: '-1d' } }] });
    await write('real-server', { extends: 'base', servers: [{ name: 'Test (EU)', url: 'http://127.0.0.1:9' }, { name: 'Live', from: 'Test (EU)' }] });
    await write('bad-ui', { extends: 'base', ui: { releases: { pageSize: 1 } } });
    await write('bad-url', { extends: 'base', servers: [{ name: 'Test (EU)', url: 'ftp://example.com' }, { name: 'Live', from: 'Test (EU)' }] });
    await write('nothing-applied', { extends: 'base', changes: [{ ...CHANGE, id: 'prices', migrations: [{ namespace: 'prices', level: 1, name: '0001.prices.sql' }], since: { 'test-eu': '-1d' } }] });
    await write('no-unit', { extends: 'base', changes: [{ ...CHANGE, id: 'prices', migrations: [], changeTypes: ['CODE'], since: { 'test-eu': '-90' } }] });
    await write('unknown-unit', { extends: 'base', drafts: [{ ...CHANGE, id: 'draft', migrations: [], changeTypes: ['CODE'], server: 'test-eu', preparedAt: '-2w' }] });
    await write('broken', '{');
  });

  after(async () => {
    await rm(directory, { recursive: true });
  });

  it('gives each server the id Filby UI gives it, and everyone every access unless it says otherwise', async () => {
    const scenario = await loadScenario('base', { directory, now: NOW });
    assert.deepEqual(scenario.servers, [
      { id: 'test-eu', name: 'Test (EU)' },
      { id: 'live', name: 'Live', branch: 'live', upstream: 'test-eu' },
    ]);
    assert.deepEqual(scenario.access, {
      nobody: { 'test-eu': ['READ_CHANGES'], live: ['READ_CHANGES'] },
      users: { rose: { 'test-eu': ['READ_CHANGES', 'READ_DRAFTS', 'CREATE_DRAFT', 'UPDATE_DRAFT', 'PROPOSE_DRAFT', 'APPROVE_DRAFT', 'MERGE_DRAFT', 'WITHDRAW_DRAFT'], live: ['READ_CHANGES', 'PROPOSE_RELEASE', 'APPROVE_RELEASE', 'MERGE_RELEASE', 'WITHDRAW_RELEASE'] } },
    });
    assert.deepEqual({ name: scenario.name, description: scenario.description, ui: scenario.ui }, { name: 'base', description: 'The base', ui: {} });
  });

  it('gives its times as a number of seconds, minutes, hours or days before it is loaded', async () => {
    const { seed } = await loadScenario('extended', { directory, now: NOW });
    assert.deepEqual(seed.changes.map(({ since }) => since), [{ 'test-eu': '2026-12-22T12:00:00.000Z' }, { 'test-eu': '2026-12-25T10:30:00.000Z' }]);
    assert.equal(seed.drafts[0].preparedAt, '2026-12-25T11:59:30.000Z');
  });

  it('adds its changes, drafts and releases to those of the scenario it extends, and its state to that of each server', async () => {
    const scenario = await loadScenario('twice', { directory, now: NOW });
    assert.deepEqual(scenario.seed.changes.map(({ id }) => id), ['parks', 'prices']);
    assert.deepEqual(scenario.seed.drafts.map(({ id }) => id), ['draft']);
    assert.deepEqual(scenario.state, { 'test-eu': { versions: ['1.0.0'], level: 1 }, live: { versions: ['0.9.0'], mode: 'SILENT' } });
    assert.deepEqual({ description: scenario.description, ui: scenario.ui, users: scenario.users }, { description: 'Extended twice', ui: { releases: { pageSize: 5 } }, users: USERS });
  });

  it('starts with the faults it gives the driver, and is refused for a fault the driver cannot have', async () => {
    await writeFile(join(directory, 'slow.json'), JSON.stringify({ extends: 'base', faults: { listChanges: { kind: 'SLOW', milliseconds: 20 }, branch: { kind: 'FAIL', message: 'No branch' } } }));
    const sandbox = await createSandbox({ scenario: 'slow', directory, ports: { ui: 0, control: 0, stubs: 0 } }).start();
    try {
      assert.deepEqual((await sandbox.state()).faults, { listChanges: { kind: 'SLOW', milliseconds: 20 }, branch: { kind: 'FAIL', message: 'No branch' } });
      await writeFile(join(directory, 'unknown.json'), JSON.stringify({ extends: 'base', faults: { listEverything: { kind: 'FAIL' } } }));
      await assert.rejects(sandbox.loadScenario('unknown'), /listEverything is not an operation of a driver/);
      await writeFile(join(directory, 'none.json'), JSON.stringify({ extends: 'base', faults: { branch: { kind: 'NONE' } } }));
      await assert.rejects(sandbox.loadScenario('none'), { message: "The scenario 'none' gives 'branch' a fault of NONE, which is not one of FAIL, SLOW" });
    } finally {
      await sandbox.stop();
    }
  });

  it('is refused with the reason when it is not valid', async () => {
    const refused = (name, message) => assert.rejects(loadScenario(name, { directory }), { message });
    await refused('missing', "There is no scenario named 'missing'");
    await refused('../base', "A scenario is named in lower case letters, digits and hyphens, and '../base' is not");
    await refused('broken', /^The scenario 'broken' is not valid JSON/);
    await refused('loop-a', "The scenario 'loop-a' extends itself, through 'loop-b' and 'loop-a'");
    await refused('unknown-key', "The scenario 'unknown-key' holds 'seed', which is not one of description, extends, servers, users, access, changes, drafts, releases, state, faults, ui");
    await refused('unknown-state', "The scenario 'unknown-state' gives a state for 'staging', which is not the id of one of its servers");
    await refused('no-servers', "The scenario 'no-servers' names no servers");
    await refused('no-users', "The scenario 'no-users' names no users");
    await refused('bad-upstream', "The scenario 'bad-upstream' has the server 'Live' receiving releases from 'Test', which is not one of its servers");
    await refused('out-of-order', "The scenario 'out-of-order' has the server 'Live' receiving releases from 'Test', and each server after the first receives its releases from the one before it");
    await refused('apart', "The scenario 'apart' has the server 'Live' receiving no releases, and each server after the first receives its releases from the one before it");
    await refused('no-unit', "The scenario 'no-unit' gives the time '-90', which is not a number of seconds, minutes, hours or days, such as -90s, -90m, -90h or -90d");
    await refused('unknown-unit', "The scenario 'unknown-unit' gives the time '-2w', which is not a number of seconds, minutes, hours or days, such as -90s, -90m, -90h or -90d");
  });

  describe('in a sandbox', () => {
    let sandbox;

    before(async () => {
      sandbox = await createSandbox({ scenario: 'twice', directory, ports: { ui: 0, control: 0, stubs: 0 } }).start();
    });

    after(async () => {
      await sandbox.stop();
    });

    it('starts each server at the level it gives, with everything applied where it gives none', async () => {
      const { servers, scenarios } = await sandbox.state();
      assert.deepEqual(servers.map(({ id, levels, stub }) => ({ id, levels, mode: stub.mode.kind, versions: stub.versions })), [
        { id: 'test-eu', levels: { branch: { default: 1 }, server: { default: 1 } }, mode: 'ANSWERING', versions: ['1.0.0'] },
        { id: 'live', levels: { branch: {}, server: {} }, mode: 'SILENT', versions: ['0.9.0'] },
      ]);
      assert.deepEqual(scenarios.find(({ name }) => name === 'broken'), { name: 'broken', description: "The scenario 'broken' is not valid JSON: Expected property name or '}' in JSON at position 1 (line 1 column 2)" });
      const config = await (await fetch(`${sandbox.urls.ui}/config.json`)).json();
      assert.equal(config.releases.pageSize, 5);
    });

    it('applies a migration ten minutes after its change reached the server, and Filby’s own long before', async () => {
      const [{ stub, changes }] = (await sandbox.state()).servers;
      const parks = changes.find(({ id }) => id === 'parks');
      assert.deepEqual(stub.applied.map(({ namespace, level, comment, file }) => ({ namespace, level, comment, file })), [
        { namespace: 'default', level: 1, comment: 'parks', file: { name: '0001.parks.yaml', url: null } },
        { namespace: 'filby', level: 3, comment: 'filby-3', file: null },
        { namespace: 'filby', level: 2, comment: 'filby-2', file: null },
        { namespace: 'filby', level: 1, comment: 'filby-1', file: null },
      ]);
      assert.equal(Date.parse(stub.applied[0].applied) - Date.parse(parks.since), 600_000);
    });

    it('applies nothing in any namespace where the level is NONE', async () => {
      await sandbox.loadScenario('nothing-applied');
      const [{ levels }] = (await sandbox.state()).servers;
      assert.deepEqual(levels, { branch: { default: 1, prices: 1 }, server: {} });
      await sandbox.loadScenario('twice');
    });

    it('keeps the scenario it has when another is refused', async () => {
      await assert.rejects(sandbox.loadScenario('bad-seed'), { message: 'The seed of the in-memory driver is not valid: changes[1] is on live and not on test-eu, its upstream' });
      await assert.rejects(sandbox.loadScenario('unknown-setting'), { message: "The scenario 'unknown-setting' gives 'live' a 'version', which is not one of level, versions, hooks, mode, routes" });
      await assert.rejects(sandbox.loadScenario('bad-ui'), { message: 'Invalid config: /releases/pageSize must be >= 5' });
      await assert.rejects(sandbox.loadScenario('bad-url'), { message: 'Invalid config: /spaces/0/environments/0/url must be an http:// or https:// address' });
      const { scenario, servers } = await sandbox.state();
      assert.equal(scenario.name, 'twice');
      assert.equal((await fetch(`${servers[0].stub.url}/admin/migrations`)).status, 200);
    });

    it('can point a server at a real Filby server, which gets no stub and no state', async () => {
      await sandbox.loadScenario('real-server');
      const { servers } = await sandbox.state();
      assert.deepEqual(servers.map(({ id, url, stub, changes }) => ({ id, url, stubbed: stub !== undefined, statuses: changes.map(({ status }) => status) })), [
        { id: 'test-eu', url: 'http://127.0.0.1:9', stubbed: false, statuses: [undefined] },
        { id: 'live', url: servers[1].stub.url, stubbed: true, statuses: [] },
      ]);
      await assert.rejects(sandbox.setVersions('test-eu', { versions: [] }), { message: 'Test (EU) is a real server at http://127.0.0.1:9, so the sandbox cannot change it' });
      await sandbox.loadScenario('twice');
    });
  });
});
