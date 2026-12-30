import { Access, ChangeType } from '@filby/driver-interface';
import type { Arriving } from './store.js';
import type { Configuration } from './types.js';

type Loose = Record<string, unknown>;
type Fail = (message: string) => never;

const members: string[] = Object.values(Access);
const readMembers: string[] = [Access.READ_CHANGES, Access.READ_DRAFTS];
const draftMembers: string[] = [Access.READ_DRAFTS, Access.CREATE_DRAFT, Access.UPDATE_DRAFT, Access.PROPOSE_DRAFT, Access.APPROVE_DRAFT, Access.MERGE_DRAFT, Access.WITHDRAW_DRAFT];
const releaseMembers: string[] = [Access.PROPOSE_RELEASE, Access.APPROVE_RELEASE, Access.MERGE_RELEASE, Access.WITHDRAW_RELEASE];
const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
const describedKeys = ['title', 'comment', 'author', 'migrations', 'changeTypes', 'packageVersion', 'link'];
const migrationKeys = ['namespace', 'level', 'name', 'link', 'content'];

function failing(prefix: string): Fail {
  return (message) => {
    throw new Error(`${prefix}${message}`);
  };
}

function isObject(value: unknown): value is Loose {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

function isDate(value: unknown): value is string {
  if (typeof value !== 'string' || !DATE_TIME.test(value) || Number.isNaN(Date.parse(value))) return false;
  const written = value.slice(0, 19);
  return new Date(`${written}Z`).toISOString().slice(0, 19) === written;
}

function isLink(value: unknown) {
  return typeof value === 'string' && URL.canParse(value);
}

function list(value: unknown, path: string, fail: Fail): unknown[] {
  if (!Array.isArray(value)) return fail(`${path} must be a list`);
  return value;
}

function object(value: unknown, path: string, fail: Fail): Loose {
  if (!isObject(value)) return fail(`${path} must be an object`);
  return value;
}

function text(value: unknown, path: string, fail: Fail): string {
  if (!isText(value)) return fail(`${path} must be a string that is not blank`);
  return value;
}

function date(value: unknown, path: string, fail: Fail): string {
  if (!isDate(value)) return fail(`${path} must be an ISO 8601 date and time`);
  return value;
}

function link(value: unknown, path: string, fail: Fail) {
  if (value !== undefined && !isLink(value)) fail(`${path} must be an absolute URL`);
}

function only(record: Loose, what: string, known: string[], fail: Fail) {
  for (const key of Object.keys(record)) if (!known.includes(key)) fail(`${what} holds ${key}, which is not one of ${known.join(', ')}`);
}

function own(record: Loose, key: string): unknown {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}

function validateAccess(held: unknown, path: string, server: { name: string; upstream?: string }, fail: Fail): string[] {
  const seen: string[] = [];
  for (const member of list(held, path, fail)) {
    if (typeof member !== 'string' || !members.includes(member)) fail(`${path} holds ${String(member)}, which is not one of ${members.join(', ')}`);
    if (seen.includes(member as string)) fail(`${path} holds ${String(member)} more than once`);
    if (server.upstream === undefined && releaseMembers.includes(member as string)) fail(`${path} holds ${String(member)}, and ${server.name} has no upstream to receive a release from`);
    if (server.upstream !== undefined && draftMembers.includes(member as string)) fail(`${path} holds ${String(member)}, and drafts belong to a server with no upstream`);
    seen.push(member as string);
  }
  return seen;
}

function validateServerAccess(value: unknown, path: string, servers: Map<string, { name: string; upstream?: string }>, fail: Fail, visitor: boolean) {
  for (const [name, held] of Object.entries(object(value, path, fail))) {
    const server = servers.get(name);
    if (!server) return fail(`${path} names ${name}, which is not a server`);
    for (const member of validateAccess(held, `${path}.${name}`, server, fail)) {
      if (visitor && !readMembers.includes(member)) fail(`${path}.${name} holds ${member}, and a visitor who has not signed in can only read`);
    }
  }
}

function described(item: Loose, path: string, fail: Fail, user: (value: unknown, path: string) => string, strict = false) {
  const at = (key: string) => (path ? `${path}.${key}` : key);
  text(item.title, at('title'), fail);
  if (typeof item.comment !== 'string') fail(`${at('comment')} must be a string`);
  text(item.packageVersion, at('packageVersion'), fail);
  const author = user(item.author, at('author'));
  link(item.link, at('link'), fail);
  const migrations = list(item.migrations, at('migrations'), fail).map((each, index) => {
    const place = `${at('migrations')}[${index}]`;
    const migration = object(each, place, fail);
    if (strict) only(migration, place, migrationKeys, fail);
    const namespace = text(migration.namespace, `${place}.namespace`, fail);
    if (!Number.isInteger(migration.level) || (migration.level as number) < 0) fail(`${place}.level must be a whole number`);
    text(migration.name, `${place}.name`, fail);
    link(migration.link, `${place}.link`, fail);
    if (migration.content !== undefined && typeof migration.content !== 'string') fail(`${place}.content must be a string`);
    return `${namespace} ${String(migration.level)}`;
  });
  const types = list(item.changeTypes, at('changeTypes'), fail);
  const known: unknown[] = Object.values(ChangeType);
  if (types.length === 0) fail(`${at('changeTypes')} must hold at least one change type`);
  for (const type of types) if (!known.includes(type)) fail(`${at('changeTypes')} holds ${String(type)}, and a change type is MIGRATIONS, CODE or OTHER`);
  if (new Set(types).size !== types.length) fail(`${at('changeTypes')} names a change type more than once`);
  if (types.includes(ChangeType.MIGRATIONS) !== migrations.length > 0) fail(`${at('changeTypes')} must hold MIGRATIONS when ${at('migrations')} lists any, and only then`);
  return { author, migrations };
}

export function validateArriving(configuration: Configuration, arriving: unknown, added: Map<string, string>): asserts arriving is Arriving {
  const fail = failing('The arrival is not valid: ');
  const users = new Set(configuration.users.map((user) => user.userName));
  const arrival = object(arriving, 'the arrival', fail);
  const { migrations } = described(arrival, '', fail, (value, path) => {
    if (typeof value !== 'string' || !users.has(value)) return fail(`${path} is ${String(value)}, who is not a user`);
    return value;
  });
  const seen = new Map(added);
  for (const [index, migration] of migrations.entries()) {
    const earlier = seen.get(migration);
    if (earlier) fail(`migrations[${index}] adds the migration ${migration}, which ${earlier} already adds`);
    seen.set(migration, 'the arrival');
  }
}

export function validateConfiguration(configuration: unknown): asserts configuration is Configuration {
  const fail = failing('The configuration of the in-memory driver is not valid: ');
  if (!isObject(configuration)) return fail('the configuration must be an object');
  only(configuration, 'the configuration', ['name', 'users', 'servers', 'migrations', 'access'], fail);
  if (configuration.name !== undefined) text(configuration.name, 'name', fail);

  const folders = new Set<string>();
  const namespaces = new Set<string>();
  if (configuration.migrations !== undefined && list(configuration.migrations, 'migrations', fail).length === 0) fail('migrations must list at least one folder');
  for (const [index, each] of ((configuration.migrations as unknown[] | undefined) ?? []).entries()) {
    const entry = object(each, `migrations[${index}]`, fail);
    only(entry, `migrations[${index}]`, ['folder', 'namespace'], fail);
    const folder = text(entry.folder, `migrations[${index}].folder`, fail);
    const namespace = entry.namespace === undefined ? 'default' : text(entry.namespace, `migrations[${index}].namespace`, fail);
    if (folders.has(folder)) fail(`more than one migrations folder is named ${folder}`);
    if (namespaces.has(namespace)) fail(`more than one migrations folder has the namespace ${namespace}`);
    folders.add(folder);
    namespaces.add(namespace);
  }

  const users = new Set<string>();
  for (const [index, each] of list(configuration.users, 'users', fail).entries()) {
    const user = object(each, `users[${index}]`, fail);
    only(user, `users[${index}]`, ['userName', 'name', 'password'], fail);
    const userName = text(user.userName, `users[${index}].userName`, fail);
    text(user.name, `users[${index}].name`, fail);
    text(user.password, `users[${index}].password`, fail);
    if (users.has(userName)) fail(`more than one user is named ${userName}`);
    users.add(userName);
  }

  const servers = new Map<string, { name: string; upstream?: string }>();
  for (const [index, each] of list(configuration.servers, 'servers', fail).entries()) {
    const server = object(each, `servers[${index}]`, fail);
    only(server, `servers[${index}]`, ['name', 'upstream', 'branch'], fail);
    const name = text(server.name, `servers[${index}].name`, fail);
    if (servers.has(name)) fail(`more than one server is named ${name}`);
    if (server.branch !== undefined) text(server.branch, `servers[${index}].branch`, fail);
    if (server.upstream === undefined) {
      servers.set(name, { name });
      continue;
    }
    const upstream = text(server.upstream, `servers[${index}].upstream`, fail);
    if (!servers.has(upstream)) fail(`the upstream of ${name} is ${upstream}, which is not a server listed before it`);
    servers.set(name, { name, upstream });
  }

  if (configuration.access === undefined) return;
  const access = object(configuration.access, 'access', fail);
  only(access, 'access', ['nobody', 'users'], fail);
  if (access.nobody !== undefined) validateServerAccess(access.nobody, 'access.nobody', servers, fail, true);
  if (access.users === undefined) return;
  for (const [userName, held] of Object.entries(object(access.users, 'access.users', fail))) {
    if (!users.has(userName)) fail(`access.users names ${userName}, who is not a user`);
    validateServerAccess(held, `access.users.${userName}`, servers, fail, false);
  }
}

export function validateSeed(configuration: Configuration, seed: unknown): void {
  const fail: Fail = failing('The seed of the in-memory driver is not valid: ');
  if (!isObject(seed)) fail('the seed must be an object');
  only(seed, 'the seed', ['changes', 'drafts', 'releases'], fail);

  const users = new Set(configuration.users.map((user) => user.userName));
  const servers = new Map(configuration.servers.map((server) => [server.name, server]));
  const ids = new Set<string>();
  const added = new Map<string, string>();
  const latest = new Map<string, { index: number; time: number }>();
  const reached = new Map<string, Loose>();

  function user(value: unknown, path: string): string {
    if (typeof value !== 'string' || !users.has(value)) return fail(`${path} is ${String(value)}, who is not a user`);
    return value;
  }

  function server(value: unknown, path: string) {
    const found = typeof value === 'string' ? servers.get(value) : undefined;
    if (!found) return fail(`${path} is ${String(value)}, which is not a server`);
    return found;
  }

  function identifier(item: Loose, path: string, taken: Set<string>, kind: string): string {
    const id = text(item.id, `${path}.id`, fail);
    if (taken.has(id)) fail(`more than one ${kind} has the id ${id}`);
    taken.add(id);
    return id;
  }

  for (const [index, each] of list(seed.changes ?? [], 'changes', fail).entries()) {
    const path = `changes[${index}]`;
    const change = object(each, path, fail);
    only(change, path, ['id', ...describedKeys, 'approver', 'since', 'releasedBy'], fail);
    const id = identifier(change, path, ids, 'change or draft');
    const { author, migrations } = described(change, path, fail, user, true);
    if (change.approver !== undefined && user(change.approver, `${path}.approver`) === author) fail(`${path}.approver is ${author}, who authored it`);
    for (const migration of migrations) {
      const earlier = added.get(migration);
      if (earlier) fail(`${path} adds the migration ${migration}, which ${earlier} already adds`);
      added.set(migration, path);
    }

    const since = object(change.since, `${path}.since`, fail);
    if (Object.keys(since).length === 0) fail(`${path}.since must give the date the change reached at least one server`);
    for (const [name, value] of Object.entries(since)) {
      const { upstream } = servers.get(name) ?? fail(`${path}.since names ${name}, which is not a server`);
      const time = Date.parse(date(value, `${path}.since.${name}`, fail));
      if (upstream !== undefined && own(since, upstream) === undefined) fail(`${path} is on ${name} and not on ${upstream}, its upstream`);
      const before = latest.get(name);
      if (before && time < before.time) fail(`${path} reached ${name} before changes[${before.index}], and changes are listed oldest first`);
      latest.set(name, { index, time });
    }
    const releasedBy = change.releasedBy === undefined ? {} : object(change.releasedBy, `${path}.releasedBy`, fail);
    for (const name of Object.keys(releasedBy)) {
      if (own(since, name) === undefined || servers.get(name)?.upstream === undefined) fail(`${path}.releasedBy names ${name}, which is not a server that the change reached by a release`);
    }
    for (const name of Object.keys(since)) {
      if (servers.get(name)?.upstream === undefined) continue;
      if (own(releasedBy, name) === undefined) fail(`${path}.releasedBy must name who proposed and who approved the release that carried the change to ${name}`);
      const by = object(own(releasedBy, name), `${path}.releasedBy.${name}`, fail);
      only(by, `${path}.releasedBy.${name}`, ['proposer', 'proposedAt', 'approver', 'approvedAt', 'merger'], fail);
      const proposer = user(by.proposer, `${path}.releasedBy.${name}.proposer`);
      if (user(by.approver, `${path}.releasedBy.${name}.approver`) === proposer) fail(`${path}.releasedBy.${name}.approver is ${proposer}, who proposed the release`);
      if (by.merger !== undefined) user(by.merger, `${path}.releasedBy.${name}.merger`);
      const merged = Date.parse(String(own(since, name)));
      const approved = by.approvedAt === undefined ? merged : Date.parse(date(by.approvedAt, `${path}.releasedBy.${name}.approvedAt`, fail));
      const proposed = by.proposedAt === undefined ? approved : Date.parse(date(by.proposedAt, `${path}.releasedBy.${name}.proposedAt`, fail));
      if (approved > merged) fail(`${path}.releasedBy.${name}.approvedAt is after the change reached ${name}`);
      if (proposed > approved) fail(`${path}.releasedBy.${name}.proposedAt is after the release was approved`);
    }
    reached.set(id, since);
  }

  for (const [index, each] of list(seed.drafts ?? [], 'drafts', fail).entries()) {
    const path = `drafts[${index}]`;
    const draft = object(each, path, fail);
    only(draft, path, ['id', 'server', ...describedKeys, 'preparedAt', 'proposer', 'proposedAt', 'approver', 'approvedAt'], fail);
    identifier(draft, path, ids, 'change or draft');
    if (server(draft.server, `${path}.server`).upstream !== undefined) fail(`${path}.server is ${String(draft.server)}, and drafts belong to a server with no upstream`);
    const { author, migrations } = described(draft, path, fail, user, true);
    for (const migration of migrations) {
      const earlier = added.get(migration);
      if (earlier) fail(`${path} adds the migration ${migration}, which ${earlier} already adds`);
      added.set(migration, path);
    }
    date(draft.preparedAt, `${path}.preparedAt`, fail);
    if ((draft.proposer === undefined) !== (draft.proposedAt === undefined)) fail(`${path} must have both proposer and proposedAt, or neither`);
    if ((draft.approver === undefined) !== (draft.approvedAt === undefined)) fail(`${path} must have both approver and approvedAt, or neither`);
    if (draft.proposer === undefined && draft.approver !== undefined) fail(`${path} has an approver and no proposer, and a draft is proposed before it is approved`);
    if (draft.proposer === undefined) continue;
    user(draft.proposer, `${path}.proposer`);
    const proposed = Date.parse(date(draft.proposedAt, `${path}.proposedAt`, fail));
    if (draft.approver === undefined) continue;
    if (user(draft.approver, `${path}.approver`) === author) fail(`${path}.approver is ${author}, who authored it`);
    if (Date.parse(date(draft.approvedAt, `${path}.approvedAt`, fail)) < proposed) fail(`${path}.approvedAt is before the draft was proposed`);
  }

  const releases = new Set<string>();
  const receiving = new Set<string>();
  for (const [index, each] of list(seed.releases ?? [], 'releases', fail).entries()) {
    const path = `releases[${index}]`;
    const release = object(each, path, fail);
    only(release, path, ['id', 'server', 'upTo', 'proposer', 'proposedAt', 'approvals', 'squashed', 'name', 'link'], fail);
    identifier(release, path, releases, 'release');
    const { name, upstream } = server(release.server, `${path}.server`);
    if (upstream === undefined) fail(`${path}.server is ${name}, which has no upstream to receive a release from`);
    const proposer = user(release.proposer, `${path}.proposer`);
    let latest = Date.parse(date(release.proposedAt, `${path}.proposedAt`, fail));
    const approvers = new Set<string>();
    for (const [place, each] of list(release.approvals ?? [], `${path}.approvals`, fail).entries()) {
      const at = `${path}.approvals[${place}]`;
      const approval = object(each, at, fail);
      only(approval, at, ['approver', 'approvedAt'], fail);
      const approver = user(approval.approver, `${at}.approver`);
      if (approver === proposer) fail(`${at}.approver is ${proposer}, who proposed the release`);
      if (approvers.has(approver)) fail(`${at}.approver is ${approver}, who has already approved the release`);
      approvers.add(approver);
      const approved = Date.parse(date(approval.approvedAt, `${at}.approvedAt`, fail));
      if (approved < latest) fail(`${at}.approvedAt is before ${place === 0 ? 'the release was proposed' : 'the approval listed before it'}`);
      latest = approved;
    }
    link(release.link, `${path}.link`, fail);
    if (release.name !== undefined) text(release.name, `${path}.name`, fail);
    if (release.squashed !== undefined) {
      const squashed = object(release.squashed, `${path}.squashed`, fail);
      only(squashed, `${path}.squashed`, ['merger', 'mergedAt'], fail);
      user(squashed.merger, `${path}.squashed.merger`);
      if (Date.parse(date(squashed.mergedAt, `${path}.squashed.mergedAt`, fail)) < latest) fail(`${path}.squashed.mergedAt is before ${approvers.size === 0 ? 'the release was proposed' : 'the release was approved'}`);
    } else {
      if (receiving.has(name)) fail(`${path} is a second open release to ${name}, and a server has one at a time`);
      receiving.add(name);
    }
    const since = typeof release.upTo === 'string' ? reached.get(release.upTo) : undefined;
    if (!since || own(since, upstream) === undefined || own(since, name) !== undefined) fail(`${path}.upTo is ${String(release.upTo)}, which is not a change that is available to ${name}`);
  }
}
