import { createControlledDriver } from '@filby/in-memory-driver';
import { createUi } from '@filby/ui';
import { serve } from '@hono/node-server';
import semver from 'semver';

import { createControl } from './control.js';
import { listScenarios, loadScenario, SCENARIOS } from './scenarios.js';
import { createStubServer } from './stub-server.js';

export const DRIVER = '@filby/in-memory-driver';
export const SERVICE = 'Park DB';
export const PORTS = { ui: 4100, control: 4101, stubs: 4102 };

const HOST = '127.0.0.1';
const DEPLOYMENT = 600_000;
const OWN = [1, 2, 3].map((level) => ({ namespace: 'filby', level, comment: `filby-${level}`, applied: '2024-01-15T09:00:00.000Z', file: null }));
const ACTIONS = { proposeDraft: 'draft', approveDraft: 'draft', mergeDraft: 'draft', withdrawDraft: 'draft', proposeRelease: 'upTo', approveRelease: 'release', mergeRelease: 'release', withdrawRelease: 'release', squashRelease: 'release' };
const FAULTS = ['FAIL', 'SLOW', 'NONE'];

export function createSandbox({ scenario = 'up-to-date', directory = SCENARIOS, ports = {}, dist } = {}) {
  const wanted = { ...PORTS, ...ports };
  const stubPorts = [];
  let current;
  let uiServer;
  let controlServer;

  async function load(name) {
    const loaded = await loadScenario(name, { directory });
    const servers = loaded.servers.map(({ id, upstream, branch }) => ({ name: id, ...(upstream !== undefined && { upstream }), ...(branch !== undefined && { branch }) }));
    const { driver, controller } = createControlledDriver({ users: loaded.users, access: loaded.access, servers }, loaded.seed, { warn() {} });
    for (const fault of loaded.faults) setFault(controller, fault);
    const branches = controller.state().servers;
    const squashed = new Map(loaded.servers.map(({ id }) => [id, new Set()]));
    for (const release of loaded.seed.releases.filter((each) => each.squashed !== undefined)) {
      const { available } = branches[loaded.servers.findIndex(({ id }) => id === release.server)];
      for (const { id } of available.slice(available.findIndex((change) => change.id === release.upTo))) squashed.get(release.server).add(id);
    }
    const stubs = loaded.servers.map(({ id, name: title, url }, index) => {
      return url === undefined ? { index, stub: createStubServer({ name: title, host: HOST, port: stubPorts[index] ?? (wanted.stubs === 0 ? 0 : wanted.stubs + index) }), given: loaded.state[id] ?? {} } : undefined;
    });
    for (const each of stubs.filter(Boolean)) {
      const { level = 'ALL', versions = [], hooks = [], mode = 'ANSWERING', routes = {}, ...rest } = each.given;
      const [unknown] = Object.keys(rest);
      if (unknown) throw new Error(`The scenario '${name}' gives '${loaded.servers[each.index].id}' a '${unknown}', which is not one of level, versions, hooks, mode, routes`);
      const added = migrationsOf(onBranch(branches[each.index], squashed.get(loaded.servers[each.index].id)));
      const limits = typeof level === 'object' && level !== null ? level : { default: level };
      const fallback = typeof level === 'string' ? level : 'ALL';
      const kept = added.filter(({ migration }) => within(migration, limits[migration.namespace] ?? fallback));
      await each.stub.set({ applied: [...OWN, ...kept.map(({ migration, since }) => toRow(migration, Math.min(Date.parse(since) + DEPLOYMENT, Date.now())))], versions, hooks, mode, routes });
    }

    const uiFor = (urls) =>
      createUi({
        servers: loaded.servers.map(({ name: environment, url, branch, upstream }, index) => ({ name: SERVICE, environment, url: url ?? urls[index], source: { driver: DRIVER, ...(branch !== undefined && { branch }) }, ...(upstream !== undefined && { upstream: loaded.servers.find(({ id }) => id === upstream).name }) })),
        drivers: { [DRIVER]: addressed(driver, loaded.servers) },
        ...loaded.ui,
        ...(dist !== undefined && { dist }),
      });
    await uiFor(loaded.servers.map(() => `http://${HOST}`)).close();

    const previous = (current?.servers ?? []).flatMap(({ stub }) => stub ?? []);
    await Promise.all(previous.map((stub) => stub.stop()));
    try {
      for (const each of stubs.filter(Boolean)) {
        await each.stub.start();
        stubPorts[each.index] = each.stub.port;
      }
    } catch (err) {
      await Promise.all(stubs.map((each) => each?.stub.stop()));
      for (const stub of previous) await stub.start();
      throw err;
    }
    current?.controller.restore();
    const placed = loaded.servers.map((server, index) => ({ ...server, stub: stubs[index]?.stub, url: server.url ?? stubs[index].stub.url }));
    const ui = uiFor(placed.map(({ url }) => url));
    const replaced = current?.ui;
    current = { scenario: loaded, driver, controller, ui, servers: placed, squashed };
    await replaced?.close();
  }

  function serverOf(id) {
    const index = current.servers.findIndex((server) => server.id === id);
    if (index < 0) throw new Error(`There is no server with the id '${String(id)}'`);
    const branch = current.controller.state().servers[index];
    return { ...current.servers[index], branch, onBranch: onBranch(branch, current.squashed.get(id)) };
  }

  function stubOf(id) {
    const server = serverOf(id);
    if (!server.stub) throw new Error(`${server.name} is a real server at ${server.url}, so the sandbox cannot change it`);
    return server;
  }

  function nextLevel() {
    const { servers } = current.controller.state();
    const levels = servers.flatMap(({ changes, drafts }) => [...changes, ...drafts]).flatMap(({ migrations }) => migrations.filter(({ namespace }) => namespace === 'default').map(({ level }) => level));
    return Math.max(0, ...levels) + 1;
  }

  function newestVersion(server) {
    const { servers } = current.controller.state();
    const { drafts = [], changes = [] } = servers.find(({ name }) => name === server) ?? {};
    const versions = [...drafts, ...changes].flatMap(({ packageVersion }) => packageVersion ?? []);
    return versions.reduce((newest, version) => (newest === undefined || compareVersions(version, newest) > 0 ? version : newest), undefined);
  }

  function arriving({ server, author, title, comment = '', migrations = 1, code = false, edits = false, packageVersion, link }) {
    if (typeof title !== 'string' || !title.trim()) throw new Error('An arrival needs a title');
    if (!Array.isArray(migrations) && (!Number.isInteger(migrations) || migrations < 0 || migrations > 20)) throw new Error('The migrations of an arrival are a list, or a number of them from 0 to 20');
    if ((Array.isArray(migrations) ? migrations.length : migrations) === 0 && !code && !edits) throw new Error('An arrival needs migrations, code or edits to migrations');
    const first = nextLevel();
    const added = Array.isArray(migrations) ? migrations : Array.from({ length: migrations }, (_, index) => ({ namespace: 'default', level: first + index, name: `${String(first + index).padStart(4, '0')}.${toSlug(title)}${migrations > 1 ? `-${index + 1}` : ''}.yaml` }));
    const version = packageVersion ?? versionAfter(newestVersion(server), code);
    return { author, title, comment, migrations: added, changeTypes: [...(added.length > 0 ? ['MIGRATIONS'] : []), ...(code ? ['CODE'] : []), ...(edits ? ['MIGRATION_EDITS'] : [])], ...(version !== undefined && { packageVersion: version }), ...(link !== undefined && { link }) };
  }

  const sandbox = {
    get urls() {
      return {
        ui: `http://localhost:${uiServer.address().port}`,
        control: `http://localhost:${controlServer.address().port}`,
        servers: Object.fromEntries(current.servers.map(({ id, url }) => [id, url])),
      };
    },

    async start() {
      try {
        await load(scenario);
        uiServer = await listening((ready) => serve({ fetch: (request) => current.ui.fetch(request), port: wanted.ui, hostname: HOST }, ready), wanted.ui, 'Filby UI');
        controlServer = await listening((ready) => createControl(sandbox).listen(wanted.control, HOST, ready), wanted.control, 'the control page');
      } catch (err) {
        await sandbox.stop();
        throw err;
      }
      return sandbox;
    },

    async stop() {
      current?.controller.restore();
      await Promise.all([...[uiServer, controlServer].map(closed), ...(current?.servers ?? []).map(({ stub }) => stub?.stop()), current?.ui.close()]);
    },

    async state() {
      const { scenario: loaded, controller, servers, squashed } = current;
      const { servers: branches, faults } = controller.state();
      return {
        scenario: { name: loaded.name, description: loaded.description },
        scenarios: await listScenarios(directory),
        ui: sandbox.urls.ui,
        users: loaded.users.map(({ userName, name, password }) => ({ userName, name, password })),
        operations: controller.operations,
        faults,
        servers: servers.map(({ id, name, upstream, url, stub }, index) => describe({ id, name, upstream, url, stub }, branches[index], squashed.get(id), sandbox.urls.ui)),
      };
    },

    async loadScenario(name) {
      await load(name);
    },

    async reset() {
      await load(current.scenario.name);
    },

    changeArrives({ server, ...arrival }) {
      return { id: current.controller.changeArrives(server, arriving({ server, ...arrival })) };
    },

    draftArrives({ server, ...arrival }) {
      return { id: current.controller.draftArrives(server, arriving({ server, ...arrival })) };
    },

    async act({ user, action, server, ...subject }) {
      const key = Object.hasOwn(ACTIONS, action) ? ACTIONS[action] : undefined;
      if (!key) throw new Error(`An action is one of ${Object.keys(ACTIONS).join(', ')}, not ${String(action)}`);
      if (typeof subject[key] !== 'string') throw new Error(`The action ${action} needs '${key}'`);
      const { branch } = serverOf(server);
      const carried = action === 'squashRelease' ? (branch.releases.find(({ id }) => id === subject[key])?.changes ?? []) : [];
      const result = await current.controller.as(user)[action](server, subject[key]);
      if (result.ok) for (const { id } of carried) current.squashed.get(server).add(id);
      return { result };
    },

    fault(fault) {
      setFault(current.controller, fault);
    },

    async apply(id, { level, namespace }) {
      const { stub, onBranch: changes } = stubOf(id);
      if (level !== 'ALL' && level !== 'NONE' && !(Number.isInteger(level) && level >= 0)) throw new Error("A level is a whole number, 'ALL' or 'NONE'");
      if (namespace !== undefined && (typeof namespace !== 'string' || !namespace)) throw new Error('A namespace is a string');
      const scope = namespace ?? (typeof level === 'number' ? 'default' : undefined);
      const held = stub.state().applied;
      const holding = (migration) => held.find((row) => row.namespace === migration.namespace && row.level === migration.level);
      const kept = migrationsOf(changes).filter(({ migration }) => (scope === undefined || migration.namespace === scope ? within(migration, level) : holding(migration)));
      const now = Date.now();
      await stub.set({ applied: [...OWN, ...kept.map(({ migration }) => holding(migration) ?? toRow(migration, now))] });
    },

    async setVersions(id, { versions }) {
      await stubOf(id).stub.set({ versions });
    },

    setHook(id, { name, state }) {
      stubOf(id).stub.setHook(name, state);
    },

    async setMode(id, { route, ...mode }) {
      await stubOf(id).stub.setMode(mode, route);
    },
  };

  return sandbox;
}

function describe({ stub, ...server }, { branch, changes, available, drafts, releases }, squashed, ui) {
  const applied = stub?.state().applied.filter(({ namespace }) => namespace !== 'filby');
  const isApplied = (migration) => applied.some((row) => row.namespace === migration.namespace && row.level === migration.level);
  const marked = (change) => {
    if (!applied) return change;
    const migrations = change.migrations.map((migration) => ({ ...migration, applied: isApplied(migration) }));
    return { ...change, migrations, status: statusOf(migrations, runs(change, stub.state().versions)) };
  };
  const all = onBranch({ changes, available }, squashed);
  return {
    ...server,
    branch,
    releasesPage: `${ui}/${pageOf(server)}/releases`,
    levels: { branch: highest(all.flatMap(({ migrations }) => migrations)), ...(applied && { server: highest(applied) }) },
    changes: changes.map(marked),
    squashed: all.slice(0, all.length - changes.length).map(marked),
    available,
    drafts,
    releases,
    ...(stub && { stub: { url: stub.url, port: stub.port, ...stub.state() } }),
  };
}

function setFault(controller, { operation, kind, message, milliseconds }) {
  if (!FAULTS.includes(kind)) throw new Error(`A fault is one of ${FAULTS.join(', ')}, not ${String(kind)}`);
  if (kind === 'NONE') controller.restore(operation);
  if (kind === 'FAIL') controller.fail(operation, message);
  if (kind === 'SLOW') controller.slow(operation, milliseconds);
}

function statusOf(migrations, running) {
  if (migrations.length === 0) return { true: 'DEPLOYED', false: 'AWAITING', undefined: 'MERGED' }[running];
  if (migrations.every(({ applied }) => applied)) return running === false ? 'AWAITING' : 'DEPLOYED';
  return migrations.some(({ applied }) => applied) ? 'PARTIAL' : 'AWAITING';
}

function versionAfter(newest, hasCode) {
  const [, major, minor, patch] = /^(\d+)\.(\d+)\.(\d+)$/.exec(newest ?? '') ?? [];
  return hasCode && patch !== undefined ? `${major}.${minor}.${Number(patch) + 1}` : newest;
}

function runs({ changeTypes, packageVersion }, versions) {
  const reported = versions.filter((version) => version !== null);
  if (!changeTypes.includes('CODE') || packageVersion === undefined || reported.length === 0) return undefined;
  if (![packageVersion, ...reported].every(isSemantic)) return undefined;
  return reported.every((version) => semver.compare(version, packageVersion) >= 0);
}

function isSemantic(version) {
  return /^\d/.test(version) && semver.valid(version) !== null;
}

function compareVersions(one, other) {
  const [a, b] = [isSemantic(one), isSemantic(other)];
  if (a && b) return semver.compare(one, other);
  if (a || b) return a ? 1 : -1;
  return one < other ? -1 : Number(one > other);
}

function highest(places) {
  const levels = {};
  for (const { namespace, level } of places) levels[namespace] = Math.max(levels[namespace] ?? level, level);
  return levels;
}

function onBranch({ changes, available }, squashed) {
  return [...available.filter(({ id }) => squashed.has(id)), ...changes];
}

function migrationsOf(changes) {
  return changes.flatMap(({ migrations, since }) => migrations.map((migration) => ({ migration, since })));
}

function within({ level }, limit) {
  if (limit === 'ALL') return true;
  if (limit === 'NONE') return false;
  if (!Number.isInteger(limit)) throw new Error(`A level is a whole number, 'ALL' or 'NONE', not ${JSON.stringify(limit)}`);
  return level <= limit;
}

function toRow({ namespace, level, name, link }, at) {
  const comment = name.replace(/^\d+\./, '').replace(/\.[^.]+$/, '');
  return { namespace, level, comment, applied: new Date(at).toISOString(), file: { name, url: link ?? null } };
}

function pageOf({ name }) {
  return toSlug(`${SERVICE} ${name}`);
}

function addressed(driver, servers) {
  const ids = new Map(servers.map((server) => [pageOf(server), server.id]));
  const placed = (request) => (ids.has(request?.server) ? { ...request, server: ids.get(request.server) } : request);
  return Object.fromEntries(Object.entries(driver).map(([key, value]) => [key, typeof value === 'function' ? (request, ...rest) => value(placed(request), ...rest) : value]));
}

function toSlug(title) {
  return title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'change';
}

function listening(listen, port, what) {
  return new Promise((resolve, reject) => {
    const server = listen(() => resolve(server));
    server.once('error', (err) => reject(err.code === 'EADDRINUSE' ? new Error(`Port ${port} is in use, so ${what} cannot listen on it`) : err));
  });
}

function closed(server) {
  if (!server) return undefined;
  return new Promise((resolve) => {
    server.close(resolve);
    server.closeAllConnections();
  });
}
