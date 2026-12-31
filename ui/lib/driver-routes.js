import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { renderMigrationFile } from '@filby/framework';

import { idleOf } from './activity.js';
import { FRAMING } from './headers.js';
import { PAGE_SIZE_MAX } from './releases.js';
import { BODY_LIMIT } from './servers.js';

const DRIVER_PATH = /^\/drivers\/([^/]+)\/(capabilities|user|sign-in|sign-in\/continue|sign-out)$/;
const SERVER_PATH = /^\/servers\/([^/]+)\/(access|branches|changes|package-versions|drafts|available|proposal|unlinked|waiting|undeployed|origin)$/;
const ACTION_PATH = /^\/servers\/([^/]+)\/(propose-draft|approve-draft|merge-draft|withdraw-draft|update-draft|propose-release|approve-release|merge-release|withdraw-release)$/;
const CREATE_PATH = /^\/servers\/([^/]+)\/create-draft$/;
const SUBJECTS = { 'propose-draft': ['proposeDraft', 'draft'], 'approve-draft': ['approveDraft', 'draft'], 'merge-draft': ['mergeDraft', 'draft'], 'withdraw-draft': ['withdrawDraft', 'draft'], 'update-draft': ['updateDraft', 'draft'], 'propose-release': ['proposeRelease', 'upTo'], 'approve-release': ['approveRelease', 'release'], 'merge-release': ['mergeRelease', 'release'], 'withdraw-release': ['withdrawRelease', 'release'] };
const READ = ['GET', 'HEAD'];
const POSTED = ['sign-in', 'sign-in/continue', 'sign-out'];
const MAX_BODY = 16384;
const DEPLOYED = /^(.*)@(0|[1-9]\d*)$/;
const LEVEL = /^(0|[1-9]\d*)$/;
const MEBIBYTE = 1024 * 1024;
const NOT_OWN_PAGE = 'This request is accepted only from a page of this Filby UI';
const NOT_SIGNED_IN = 'Sign in to send rows to this environment';
const PACKAGE_VERSION_READERS = 4;
const OPEN = ['PROPOSED', 'APPROVED'];
const HINTS = ['mayApprove', 'mayMerge'];
const STEPS = { SIGNED_IN: ['status', 'user'], AWAITING_CODE: ['status', 'attempt', 'code', 'link', 'expiresAt', 'retryAfterSeconds'], AWAITING_RETURN: ['status', 'attempt', 'link'] };

export function isDriverRoute(pathname) {
  return DRIVER_PATH.test(pathname) || SERVER_PATH.test(pathname) || ACTION_PATH.test(pathname) || CREATE_PATH.test(pathname);
}

export const CSV_LIMITS = { csv: { rowLimit: BODY_LIMIT, byteLimit: BODY_LIMIT } };

export function createDriverRoutes(servers, drivers, base, pageSize, activity) {
  const actions = { capabilities, user, 'sign-in': signIn, 'sign-in/continue': continueSignIn, 'sign-out': signOut };
  const readings = { access, branches, changes, 'package-versions': packageVersions, drafts, available, proposal, unlinked, waiting, undeployed, origin };

  async function respond(request, pathname) {
    const [served, serverId, reading] = pathname.match(SERVER_PATH) ?? [];
    if (served) return READ.includes(request.method) ? read(request, serverId, readings[reading]) : notAllowed(request, READ);
    const [acted, actedOn, verb] = pathname.match(ACTION_PATH) ?? [];
    if (acted) return posted(request, (body) => act(request, actedOn, verb, body));
    const [creating, createdOn] = pathname.match(CREATE_PATH) ?? [];
    if (creating) return request.method === 'POST' ? signedIn(request, createdOn, () => posted(request, (body) => create(request, createdOn, body), BODY_LIMIT)) : notAllowed(request, ['POST']);
    const [, id, action] = pathname.match(DRIVER_PATH);
    const entry = drivers.list.find((candidate) => candidate.id === id);
    if (!entry) return json(404, { error: `Driver '${id}' does not exist` });
    if (!POSTED.includes(action)) return READ.includes(request.method) ? actions[action](request, entry) : notAllowed(request, READ);
    return posted(request, (body) => actions[action](request, entry, body));
  }

  async function posted(request, answer, limit) {
    if (request.method !== 'POST') return notAllowed(request, ['POST']);
    if (!isFromOwnPage(request)) return json(403, { error: NOT_OWN_PAGE });
    if (!isJson(request)) return json(415, { error: 'The body of this request must be JSON, with the content type application/json' });
    const text = await textOf(request, limit ?? MAX_BODY);
    if (text === undefined && limit !== undefined) return json(413, { error: `The change set is larger than ${limit / MEBIBYTE} MiB` });
    const body = parse(text);
    if (!body) return json(400, { error: 'The body of this request must be a JSON object' });
    return answer(body);
  }

  async function signedIn(request, id, answer) {
    const server = servers.find((candidate) => candidate.id === id);
    if (!server) return json(404, { error: `Server '${id}' does not exist` });
    return (await refusal(request, server)) ?? answer();
  }

  async function create(request, id, body) {
    const { title, comment, migrations, proposed } = body;
    if (typeof title !== 'string' || typeof comment !== 'string' || typeof proposed !== 'boolean' || !isMigrations(migrations)) return json(400, { error: "This request needs a 'title' and a 'comment' as text, 'proposed' as true or false, and a list of at least one of 'migrations', each a 'migration' and a list of its 'files', with a name and content for each" });
    const folder = servers.find((candidate) => candidate.id === id)?.drafts?.migrations;
    return placedAt(id, async (entry) => {
      if (folder === undefined) return json(404, { error: `Server '${id}' takes no drafts made in Filby UI` });
      const fault = await unreadable(migrations);
      if (fault !== undefined) return json(422, { error: fault });
      const result = await entry.driver.createDraft({ ...withSession(await current(request, entry)), server: id, title, comment, folder, migrations: migrations.map(({ migration, files }) => ({ migration: fileOf(migration), files: files.map(fileOf) })), proposed });
      return json(200, result.ok ? { ok: true, value: { id: result.value.id, state: result.value.state } } : refused(result));
    });
  }

  async function act(request, id, verb, body) {
    const [operation, subject] = SUBJECTS[verb];
    if (typeof body[subject] !== 'string' || !body[subject]) return json(400, { error: `This request needs '${subject}', as text` });
    return placedAt(id, async (entry) => {
      if (typeof entry.driver[operation] !== 'function') return json(404, { error: `Server '${id}' takes no drafts made in Filby UI` });
      const result = await entry.driver[operation]({ ...withSession(await current(request, entry)), server: id, [subject]: body[subject] });
      return json(200, result.ok ? { ok: true, value: {} } : refused(result));
    });
  }

  async function capabilities(_, { driver }) {
    const { name, signIn: method } = await driver.capabilities();
    return json(200, { name, signIn: method });
  }

  async function user(request, entry) {
    const session = sessionOf(request, entry);
    const result = await entry.driver.whoAmI(withSession(await current(request, entry)));
    if (result.ok) return json(200, { ok: true, value: result.value });
    return json(200, refused(result), session !== undefined && result.refusal.reason === 'NOT_SIGNED_IN' ? { 'Set-Cookie': cookie(request, entry) } : {});
  }

  async function signIn(request, entry, body) {
    const { signIn: method } = await entry.driver.capabilities();
    const { userName, password, returnTo } = body;
    if (method === 'PASSWORD' && (typeof userName !== 'string' || typeof password !== 'string')) return json(400, { error: 'A sign-in with a password needs a userName and a password' });
    if (method === 'REDIRECT' && !isOwnAddress(request, returnTo)) return json(400, { error: 'A sign-in by redirect needs a returnTo that is an address of this Filby UI' });
    const fields = { PASSWORD: { userName, password }, DEVICE: {}, REDIRECT: { returnTo } }[method];
    return step(request, entry, await entry.driver.signIn({ method, ...fields }));
  }

  async function continueSignIn(request, entry, body) {
    const { attempt, returned } = body;
    if (typeof attempt !== 'string' || !attempt) return json(400, { error: 'Continuing a sign-in needs its attempt' });
    if (returned !== undefined && !isTextRecord(returned)) return json(400, { error: 'The returned parameters of a sign-in must be an object of strings' });
    return step(request, entry, await entry.driver.continueSignIn({ attempt, ...(returned && { returned }) }));
  }

  async function signOut(request, entry) {
    const session = sessionOf(request, entry);
    if (session !== undefined) await activity.of(entry.id).end(session);
    if (session !== undefined) await entry.driver.signOut({ session });
    return new Response(null, { status: 204, headers: { 'Cache-Control': 'no-store', ...FRAMING, 'Set-Cookie': cookie(request, entry) } });
  }

  async function read(request, id, reading) {
    return placedAt(id, async (entry, upstream) => reading({ ...withSession(await current(request, entry)), server: id }, entry.driver, upstream, new URL(request.url).searchParams));
  }

  async function placedAt(id, answer) {
    const server = servers.find((candidate) => candidate.id === id);
    if (!server) return json(404, { error: `Server '${id}' does not exist` });
    const placed = drivers.of(server);
    if (!placed) return json(404, { error: `Server '${id}' has no source` });
    return guarded(placed.driver, async () => answer(placed.driver, placed.upstream));
  }

  async function access(request, driver) {
    return json(200, await driver.access(request));
  }

  async function branches({ server }, driver, upstream) {
    const own = await driver.branch({ server });
    if (!own.ok) return json(200, refused(own));
    if (upstream === undefined) return json(200, { ok: true, value: { branch: own.value.name } });
    const before = await driver.branch({ server: upstream });
    return json(200, before.ok ? { ok: true, value: { branch: own.value.name, upstream: before.value.name } } : refused(before));
  }

  async function changes(request, driver, _, query) {
    return listed(query, (page) => driver.listChanges({ ...request, listing: 'PRESENT', page }));
  }

  async function packageVersions(request, driver, _, query) {
    const asked = [...new Set(query.getAll('change'))];
    if (asked.length === 0 || asked.length > pageSize || asked.includes('')) return json(400, { error: `Package versions are read for 1 to ${pageSize} changes at a time, each named by its id` });
    const versions = new Map();
    const waiting = [...asked];
    const reader = async () => {
      for (let id = waiting.shift(); id !== undefined; id = waiting.shift()) versions.set(id, await packageVersion(request, driver, id));
    };
    await Promise.all(Array.from({ length: PACKAGE_VERSION_READERS }, reader));
    return json(200, { ok: true, value: { items: asked.map((id) => ({ id, version: versions.get(id) })) } });
  }

  async function packageVersion(request, driver, change) {
    try {
      const result = await driver.getPackageVersion({ ...request, change });
      const version = result?.ok ? result.value?.version : undefined;
      return typeof version === 'string' && version.trim() !== '' ? version : null;
    } catch (err) {
      console.error(`The driver could not read the package version of the change ${JSON.stringify(change)}`, err);
      return null;
    }
  }

  async function available(request, driver, _, query) {
    return listed(query, (page) => driver.listChanges({ ...request, listing: 'AVAILABLE', page }));
  }

  async function drafts(request, driver, _, query) {
    return listed(query, (page) => driver.listDrafts({ ...request, page }));
  }

  async function listed(query, list) {
    const number = whole(query.get('page') ?? '1');
    const size = whole(query.get('size') ?? String(pageSize));
    if (!number || !size || size > PAGE_SIZE_MAX) return json(400, { error: `A page is a whole number above zero, and a page size is a whole number from 1 to ${PAGE_SIZE_MAX}` });
    const result = await list({ number, size });
    return json(200, result.ok ? { ok: true, value: { items: result.value.items, more: result.value.more } } : refused(result));
  }

  async function proposal(request, driver) {
    const results = await Promise.all(OPEN.map((state) => driver.listReleases({ ...request, state, page: { number: 1, size: 1 } })));
    const unread = results.find((result) => !result.ok);
    if (unread) return json(200, refused(unread));
    const [release] = results.flatMap((result) => result.value.items);
    if (!release) return json(200, { ok: true, value: {} });
    const { id, state, proposer, proposedAt } = release;
    const approvals = (release.approvals ?? []).map(({ approver, approvedAt }) => ({ approver, approvedAt }));
    const hints = HINTS.filter((hint) => typeof release.hints?.[hint] === 'boolean').map((hint) => [hint, release.hints[hint]]);
    return json(200, { ok: true, value: { proposal: { id, state, proposer, proposedAt, approvals, changes: release.changes.map((change) => change.id), ...(hints.length > 0 && { hints: Object.fromEntries(hints) }) } } });
  }

  async function unlinked(request, driver, upstream) {
    if (upstream === undefined) return json(200, { ok: true, value: {} });
    const result = await driver.listReleases({ ...request, state: 'MERGED', page: { number: 1, size: 1 } });
    if (!result.ok) return json(200, refused(result));
    const [release] = result.value.items;
    if (release?.unlinked !== true) return json(200, { ok: true, value: {} });
    const { id, name, link } = release;
    return json(200, { ok: true, value: { unlinked: { id, ...(typeof name === 'string' && name.trim() !== '' && { name }), ...(typeof link === 'string' && { link }) } } });
  }

  async function undeployed(request, driver, _, query) {
    const deployed = query.getAll('deployed').map((each) => each.match(DEPLOYED));
    if (deployed.includes(null)) return json(400, { error: "Each 'deployed' names a namespace and the highest level applied in it, as namespace@level" });
    if (typeof driver.listUndeployed !== 'function') return json(404, { error: `Server '${request.server}' takes no drafts made in Filby UI` });
    const result = await driver.listUndeployed({ ...request, deployed: deployed.map(([, namespace, level]) => ({ namespace, level: Number(level) })) });
    return json(200, result.ok ? { ok: true, value: { items: result.value.map(({ namespace, level, name, link, touched }) => ({ namespace, level, name, ...(typeof link === 'string' && { link }), touched })) } } : refused(result));
  }

  async function origin(request, driver, _, query) {
    const namespace = query.get('namespace');
    const level = query.get('level') ?? '';
    if (!namespace || !LEVEL.test(level)) return json(400, { error: "This request needs a 'namespace' and a 'level', which is a whole number" });
    const result = await driver.getOrigin({ ...request, namespace, level: Number(level) });
    if (!result.ok) return json(200, refused(result));
    const { author, approver, link } = result.value;
    return json(200, { ok: true, value: { author: { name: author.name }, ...(approver && { approver: { name: approver.name } }), ...(typeof link === 'string' && { link }) } });
  }

  async function waiting(request, driver) {
    const result = await driver.waiting(request);
    return json(200, result.ok ? { ok: true, value: { toPropose: result.value.toPropose, toApprove: result.value.toApprove, toMerge: result.value.toMerge } } : refused(result));
  }

  async function current(request, entry) {
    const session = sessionOf(request, entry);
    if (session === undefined || (await activity.of(entry.id).live(session))) return session;
    await activity.of(entry.id).end(session);
    await ended(entry, session);
    return undefined;
  }

  async function ended(entry, session) {
    await Promise.resolve()
      .then(() => entry.driver.signOut({ session }))
      .catch((err) => console.error(`The driver '${entry.name}' could not sign out a session that ended`, err));
  }

  async function expire(removed) {
    for (const entry of drivers.list) for (const session of activity.of(entry.id).lapsed(removed)) await ended(entry, session);
  }

  async function touch(request) {
    const idle = idleOf(request);
    if (idle === undefined) return;
    for (const entry of drivers.list) {
      const session = sessionOf(request, entry);
      if (session !== undefined) await activity.of(entry.id).touch(session, idle).catch((err) => console.error(`The session of the driver '${entry.name}' could not be kept alive`, err));
    }
  }

  async function step(request, entry, result) {
    if (!result.ok) return json(200, refused(result));
    if (result.value.status === 'SIGNED_IN') await replace(request, entry, result.value.session);
    const value = Object.fromEntries((STEPS[result.value.status] ?? []).map((key) => [key, result.value[key]]));
    return json(200, { ok: true, value }, result.value.status === 'SIGNED_IN' ? { 'Set-Cookie': cookie(request, entry, result.value.session) } : {});
  }

  async function replace(request, entry, session) {
    const sessions = activity.of(entry.id);
    await sessions.begin(session);
    const previous = sessionOf(request, entry);
    if (previous === undefined || previous === session) return;
    await sessions.end(previous).catch((err) => console.error(`The record of a session that a sign-in to the driver '${entry.name}' replaced could not be removed`, err));
    await ended(entry, previous);
  }

  function cookie(request, { id }, session) {
    const secure = new URL(request.url).protocol === 'https:' || request.headers.get('X-Forwarded-Proto')?.split(',')[0].trim() === 'https';
    const value = session === undefined ? '; Max-Age=0' : encodeURIComponent(session);
    return `${cookieName(id)}=${value}; Path=${base || '/'}; HttpOnly; SameSite=Lax${secure ? '; Secure' : ''}`;
  }

  function isOwnAddress(request, address) {
    if (typeof address !== 'string' || !URL.canParse(address)) return false;
    const { origin, pathname } = new URL(address);
    return origin === (request.headers.get('Origin') ?? new URL(request.url).origin) && (pathname === base || pathname.startsWith(`${base}/`));
  }

  async function refusal(request, server) {
    if (!isFromOwnPage(request)) return json(403, { error: NOT_OWN_PAGE });
    const placed = drivers.of(server);
    if (!placed) return json(401, { error: NOT_SIGNED_IN });
    return guarded(placed.driver, async () => {
      const session = await current(request, placed.driver);
      const user = session === undefined ? undefined : await placed.driver.driver.whoAmI({ session });
      return user?.ok ? undefined : json(401, { error: NOT_SIGNED_IN });
    });
  }

  async function guarded(entry, answer) {
    try {
      return await answer();
    } catch (err) {
      console.error(`The driver '${entry.name}' failed`, err);
      return json(502, { error: `The driver '${entry.name}' failed` });
    }
  }

  return {
    touch,
    expire,
    refusal,
    respond(request, pathname) {
      const [, id] = pathname.match(DRIVER_PATH) ?? [];
      const entry = drivers.list.find((candidate) => candidate.id === id);
      return entry ? guarded(entry, () => respond(request, pathname)) : respond(request, pathname);
    },
  };
}

function sessionOf(request, { id }) {
  const name = cookieName(id);
  for (const pair of (request.headers.get('Cookie') ?? '').split(';')) {
    const [key, ...value] = pair.trim().split('=');
    if (key === name) return decode(value.join('='));
  }
  return undefined;
}

function whole(text) {
  return /^[1-9]\d*$/.test(text) ? Number(text) : undefined;
}

function decode(value) {
  try {
    return decodeURIComponent(value) || undefined;
  } catch {
    return undefined;
  }
}

function cookieName(id) {
  return `filby-ui-session-${id}`;
}

function withSession(session) {
  return session === undefined ? {} : { session };
}

function refused({ refusal }) {
  const { reason, message, link } = refusal;
  return { ok: false, refusal: { reason, message, ...(link !== undefined && { link }) } };
}

function isFromOwnPage(request) {
  const site = request.headers.get('Sec-Fetch-Site');
  if (site !== null) return site === 'same-origin';
  const origin = request.headers.get('Origin');
  return origin !== null && URL.canParse(origin) && new URL(origin).host === new URL(request.url).host;
}

function isJson(request) {
  return (request.headers.get('Content-Type') ?? '').split(';')[0].trim().toLowerCase() === 'application/json';
}

function parse(text) {
  if (text === undefined) return undefined;
  try {
    const body = JSON.parse(text || '{}');
    return typeof body === 'object' && body !== null && !Array.isArray(body) ? body : undefined;
  } catch {
    return undefined;
  }
}

async function textOf(request, limit) {
  if (!request.body) return '';
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  for (let part = await reader.read(); !part.done; part = await reader.read()) {
    size += part.value.byteLength;
    if (size > limit) {
      await reader.cancel().catch(() => undefined);
      return undefined;
    }
    chunks.push(part.value);
  }
  return new TextDecoder().decode(Buffer.concat(chunks));
}

function isFile(value) {
  return typeof value === 'object' && value !== null && typeof value.name === 'string' && typeof value.content === 'string';
}

function isMigrations(value) {
  return Array.isArray(value) && value.length > 0 && value.every((each) => typeof each === 'object' && each !== null && isFile(each.migration) && Array.isArray(each.files) && each.files.every(isFile));
}

function fileOf({ name, content }) {
  return { name, content };
}

function isPlain(name) {
  return name.trim() !== '' && name !== '.' && name !== '..' && !/[\\/\0]/.test(name);
}

async function unreadable(migrations) {
  const written = migrations.flatMap(({ migration, files }) => [migration, ...files]);
  const names = written.map(({ name }) => name);
  const outside = names.find((name) => !isPlain(name));
  if (outside !== undefined) return `The file name '${outside}' is not the name of a file in a migrations folder`;
  const twice = names.find((name, index) => names.indexOf(name) !== index);
  if (twice !== undefined) return `More than one file is named ${twice}`;
  const directory = await mkdtemp(path.join(tmpdir(), 'filby-ui-draft-'));
  try {
    for (const [index, each] of migrations.entries()) {
      const fault = await unrendered(path.join(directory, String(index)), each);
      if (fault !== undefined) return fault;
    }
    return undefined;
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

async function unrendered(directory, { migration, files }) {
  const said = (err) => String(err.message).replaceAll(`${directory}${path.sep}`, '');
  try {
    await mkdir(directory);
    for (const { name, content } of [migration, ...files]) await writeFile(path.join(directory, name), content);
  } catch (err) {
    return said(err);
  }
  try {
    renderMigrationFile(directory, migration.name, CSV_LIMITS);
    return undefined;
  } catch (err) {
    const message = said(err);
    return message.startsWith(`${migration.name}: `) ? message : `${migration.name}: ${message}`;
  }
}

function isTextRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value) && Object.values(value).every((each) => typeof each === 'string');
}

function notAllowed(request, methods) {
  return json(405, { error: `Method ${request.method} is not allowed` }, { Allow: methods.join(', ') });
}

function json(status, body, headers) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...FRAMING, ...headers } });
}
