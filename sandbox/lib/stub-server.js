import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { createServer } from 'node:http';

export const MODES = ['ANSWERING', 'SILENT', 'STATUS', 'MALFORMED'];
export const ROUTES = ['migrations', 'instances', 'status', 'declarations'];
export const HOOK_STATES = ['OK', 'FAILING', 'GAVE_UP'];

const EVENTS = ['ADD_PROJECTION', 'DROP_PROJECTION', 'ADD_CHANGE_SET', 'COMMENCE_CHANGE_SET'];
const METHODS = ['GET', 'HEAD'];
const PAGING = { size: 100, max: 1000 };
const MAX_ATTEMPTS = 10;
const MALFORMED = '{"malformed":';
const HOUR = 3_600_000;
const POSITIVE_INTEGER = /^[1-9]\d*$/;

export function createStubServer({ name, port = 0, host = '127.0.0.1', now = () => new Date() }) {
  let state = { applied: [], versions: [], hooks: [], mode: { kind: 'ANSWERING' }, routes: {} };
  let instances = [];
  let listener;
  let assigned = port;
  let started = false;

  const routes = [
    [/^\/admin\/migrations$/, 'migrations', listApplied],
    [/^\/admin\/instances$/, 'instances', () => json(200, instances.map((instance) => ({ ...instance, refreshed: now().toISOString() })))],
    [/^\/admin\/status$/, 'status', () => json(200, { hooks: state.hooks.map(toStatus), notifications: toNotifications() }, { 'Cache-Control': 'no-store' })],
    [/^\/admin\/hooks\/([^/]+)\/status$/, 'status', (_, [, encoded]) => found(encoded, (hook) => json(200, toStatus(hook), { 'Cache-Control': 'no-store' }))],
    [/^\/admin\/hooks$/, 'declarations', () => json(200, state.hooks.map(toDeclaration))],
    [/^\/admin\/hooks\/([^/]+)$/, 'declarations', (_, [, encoded]) => found(encoded, (hook) => json(200, toDeclaration(hook)))],
    [/^\/admin\/(projections|entities|enums)$/, 'declarations', () => json(200, [])],
  ];

  function respond(method, url) {
    const [pattern, route, answer] = routes.find(([each]) => each.test(url.pathname)) ?? [];
    const mode = state.routes[route] ?? state.mode;
    if (mode.kind === 'STATUS') return json(mode.status, { error: `The stub for ${name} was told to answer every request with ${mode.status}` });
    if (mode.kind === 'MALFORMED') return { status: 200, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }, body: MALFORMED };
    if (!METHODS.includes(method)) return json(405, { error: `Method ${method} is not allowed` }, { Allow: METHODS.join(', ') });
    if (!answer) return json(404, { error: `The stub for ${name} has nothing at ${url.pathname}` });
    return answer(url, url.pathname.match(pattern));
  }

  function listApplied(url) {
    const page = positive(url, 'fby_page') ?? 1;
    const size = Math.min(positive(url, 'fby_page_size') ?? PAGING.size, PAGING.max);
    if (Number.isNaN(page) || Number.isNaN(size)) return json(400, { error: "Query parameters 'fby_page' and 'fby_page_size' must be positive integers" });
    const rows = state.applied.slice((page - 1) * size, page * size);
    const links = [...(page > 1 ? [link(url, page - 1, 'prev')] : []), ...((page - 1) * size + rows.length < state.applied.length ? [link(url, page + 1, 'next')] : [])];
    return json(200, rows, { 'X-Total-Count': String(state.applied.length), ...(links.length > 0 && { Link: links.join(', ') }) });
  }

  function found(encoded, answer) {
    const hook = state.hooks.find((each) => each.name === decode(encoded));
    return hook ? answer(hook) : json(404, { error: `Hook '${decode(encoded)}' does not exist` });
  }

  function toStatus({ name: hook, event, projection, state: condition, since }) {
    const lastDelivered = new Date(Date.parse(since) - HOUR).toISOString();
    const waiting = { status: 'PENDING', scheduledFor: since, lastAttempted: since };
    const pending = { OK: [], FAILING: [{ ...waiting, attempts: 3, exhausted: false }], GAVE_UP: [{ ...waiting, attempts: MAX_ATTEMPTS, exhausted: true }] }[condition];
    return { name: hook, event, projection, subscribers: 1, maxAttempts: MAX_ATTEMPTS, deliveries: [{ projection, lastDelivered, pending }] };
  }

  function toNotifications() {
    const count = (condition) => state.hooks.filter((hook) => hook.state === condition).length;
    return {
      counts: { pending: count('FAILING') + count('GAVE_UP'), claimed: 0, overdue: 0, exhausted: count('GAVE_UP') },
      instance: { started: true, poller: 'idle', lastSuccessfulPollAt: now().toISOString(), failuresSinceLastSuccess: 0, lastError: null },
    };
  }

  function handle(request, response) {
    const url = URL.parse(request.url, `http://${host}`);
    const { status, headers, body } = url ? respond(request.method, url) : json(400, { error: `The stub for ${name} cannot read the request target ${request.url}` });
    response.writeHead(status, headers);
    response.end(request.method === 'HEAD' ? undefined : body);
  }

  async function listen() {
    if (listener) return;
    const server = createServer(handle);
    await new Promise((resolve, reject) => {
      server.once('listening', resolve);
      server.once('error', (err) => reject(err.code === 'EADDRINUSE' ? new Error(`Port ${assigned} is in use, so the stub for ${name} cannot listen on it`) : err));
      server.listen(assigned, host);
    });
    assigned = server.address().port;
    listener = server;
  }

  async function close() {
    if (!listener) return;
    const server = listener;
    listener = undefined;
    const closed = once(server, 'close');
    server.close();
    server.closeAllConnections();
    await closed;
  }

  async function arrange() {
    if (!started) return;
    await (state.mode.kind === 'SILENT' ? close() : listen());
  }

  return {
    name,

    get port() {
      return assigned;
    },

    get url() {
      return `http://${host}:${assigned}`;
    },

    async start() {
      await listen();
      started = true;
      await arrange();
    },

    stop() {
      started = false;
      return close();
    },

    state() {
      return structuredClone(state);
    },

    async set({ applied, versions, hooks, mode, routes: scoped }) {
      const next = structuredClone(state);
      if (applied !== undefined) next.applied = toApplied(applied);
      if (versions !== undefined) next.versions = toVersions(versions);
      if (hooks !== undefined) next.hooks = toHooks(hooks, now().toISOString());
      if (mode !== undefined) next.mode = toMode(mode, MODES);
      if (scoped !== undefined) next.routes = toRoutes(scoped);
      if (versions !== undefined) instances = next.versions.map((version) => ({ id: randomUUID(), version, started: new Date(now().getTime() - HOUR).toISOString() }));
      state = next;
      await arrange();
    },

    setHook(hook, condition) {
      if (!HOOK_STATES.includes(condition)) throw new Error(`A hook is ${HOOK_STATES.join(', ')}, not ${String(condition)}`);
      const index = state.hooks.findIndex((each) => each.name === hook);
      if (index < 0) throw new Error(`${name} has no hook named ${String(hook)}`);
      state.hooks[index] = { ...state.hooks[index], state: condition, since: now().toISOString() };
    },

    async setMode(mode, route) {
      if (route === undefined) {
        state.mode = toMode(mode, MODES);
        return arrange();
      }
      if (!ROUTES.includes(route)) throw new Error(`A mode can be set for ${ROUTES.join(', ')}, not ${String(route)}`);
      const { [route]: _, ...others } = state.routes;
      const scoped = toMode(mode, ['ANSWERING', 'STATUS', 'MALFORMED']);
      state.routes = scoped.kind === 'ANSWERING' ? others : { ...others, [route]: scoped };
    },
  };
}

function toApplied(applied) {
  if (!Array.isArray(applied)) throw new Error('The applied migrations must be a list');
  const rows = applied.map(({ namespace, level, comment = '', applied: at, file = null } = {}) => {
    if (typeof namespace !== 'string' || !namespace) throw new Error('An applied migration needs a namespace');
    if (!Number.isInteger(level) || level < 0) throw new Error('An applied migration needs a level that is a whole number');
    if (typeof at !== 'string' || Number.isNaN(Date.parse(at))) throw new Error('An applied migration needs the date and time it was applied');
    return { namespace, level, comment, applied: new Date(at).toISOString(), file };
  });
  return rows.sort((a, b) => Date.parse(b.applied) - Date.parse(a.applied) || b.level - a.level || a.namespace.localeCompare(b.namespace));
}

function toVersions(versions) {
  if (!Array.isArray(versions) || versions.some((version) => version !== null && (typeof version !== 'string' || !version))) throw new Error('The versions must be a list with a string or null for each instance');
  return [...versions];
}

function toHooks(hooks, since) {
  if (!Array.isArray(hooks)) throw new Error('The hooks must be a list');
  const listed = hooks.map(({ name, description = null, event = 'ADD_CHANGE_SET', projection, state = 'OK' } = {}) => {
    if (typeof name !== 'string' || !name) throw new Error('A hook needs a name');
    if (!EVENTS.includes(event)) throw new Error(`The hook ${name} has the event ${String(event)}, which is not one of ${EVENTS.join(', ')}`);
    if (typeof projection?.name !== 'string' || !Number.isInteger(projection?.version)) throw new Error(`The hook ${name} needs a projection with a name and a version`);
    if (!HOOK_STATES.includes(state)) throw new Error(`The hook ${name} is ${String(state)}, which is not one of ${HOOK_STATES.join(', ')}`);
    return { name, description, event, projection: { name: projection.name, version: projection.version }, state, since };
  });
  const repeated = listed.find(({ name }, index) => listed.findIndex((each) => each.name === name) !== index);
  if (repeated) throw new Error(`More than one hook is named ${repeated.name}`);
  return listed.sort((a, b) => a.name.localeCompare(b.name));
}

function toRoutes(routes) {
  if (typeof routes !== 'object' || routes === null || Array.isArray(routes)) throw new Error('The routes must be an object keyed by route');
  for (const route of Object.keys(routes)) if (!ROUTES.includes(route)) throw new Error(`A mode can be set for ${ROUTES.join(', ')}, not ${route}`);
  const scoped = Object.entries(routes).map(([route, mode]) => [route, toMode(mode, ['ANSWERING', 'STATUS', 'MALFORMED'])]);
  return Object.fromEntries(scoped.filter(([, mode]) => mode.kind !== 'ANSWERING'));
}

function toMode(mode, allowed) {
  const { kind, status } = typeof mode === 'string' ? { kind: mode } : (mode ?? {});
  if (!allowed.includes(kind)) throw new Error(`A mode here is ${allowed.join(', ')}, not ${String(kind)}`);
  if (kind !== 'STATUS') return { kind };
  if (!Number.isInteger(status) || status < 400 || status > 599) throw new Error('The STATUS mode needs a status from 400 to 599');
  return { kind, status };
}

function toDeclaration({ name, description, event, projection }) {
  return { name, description, event, projection };
}

function positive(url, key) {
  const value = url.searchParams.get(key);
  if (value === null) return undefined;
  return POSITIVE_INTEGER.test(value) ? Number(value) : Number.NaN;
}

function link(url, page, rel) {
  const target = new URL(url);
  target.searchParams.set('fby_page', page);
  return `<${target.pathname}${target.search}>; rel="${rel}"`;
}

function decode(encoded) {
  try {
    return decodeURIComponent(encoded);
  } catch {
    return encoded;
  }
}

function json(status, body, headers) {
  return { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache', ...headers }, body: JSON.stringify(body) };
}
