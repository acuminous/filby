import { FRAMING } from './headers.js';

const PASSTHROUGH = ['Content-Type', 'ETag', 'Last-Modified', 'Cache-Control', 'X-Total-Count'];
const REWRITTEN = ['Location', 'Link'];
const HANDLERS = { api: 'fetchProjections', admin: 'fetchAdmin' };
const ABSOLUTE = /(?:^|<)(?:[a-z][a-z0-9+.-]*:|\/\/)/i;

export function createServers(servers) {
  if (!Array.isArray(servers)) throw new Error('The servers option must be a list');
  const list = servers.map(createServer);
  for (const [index, server] of list.entries()) {
    const earlier = list.slice(0, index).find(({ id }) => id === server.id);
    if (earlier) throw new Error(`Servers '${earlier.name}' and '${server.name}' have the same id '${server.id}'`);
  }
  return list;
}

export function rewritePrefix(value, origin, from, to) {
  return value.replace(new RegExp(`(^|<)(?:${escapeRegExp(origin)})?${escapeRegExp(from)}(?=[/?>]|$)`, 'g'), (_, lead) => `${lead}${to}`);
}

function createServer(server, index) {
  const { name, url, filby, tour, source, release } = server ?? {};
  if (typeof name !== 'string' || !name) throw new Error(`Server ${index + 1} has no name`);
  if (url !== undefined && filby !== undefined) throw new Error(`Server '${name}' has both a url and a filby instance`);
  if (url === undefined && filby === undefined) throw new Error(`Server '${name}' needs a url or a filby instance`);
  const id = toId(name);
  if (!id) throw new Error(`Server '${name}' has a name that gives an empty id; it needs a character from a to z or 0 to 9`);
  const { send, urls } = filby === undefined ? remote(server) : local(filby);
  return { id, name, apiUrl: urls?.api, tour: tour === undefined ? undefined : createTour(name, tour), source, release, fetch: (request, kind, prefix, rest) => relay(request, send, kind, prefix, rest) };
}

function createTour(name, tour) {
  if (!Array.isArray(tour?.steps) || tour.steps.length === 0) throw new Error(`The tour of server '${name}' needs a list of steps`);
  return { steps: tour.steps.map((step, index) => createStep(name, step, index)) };
}

function createStep(name, step, index) {
  const { path, target, title, text } = step ?? {};
  const fail = (problem) => new Error(`Step ${index + 1} of the tour of server '${name}' ${problem}`);
  if (typeof path !== 'string' || !path.startsWith('/')) throw fail('needs a path that starts with /');
  if (target !== undefined && (typeof target !== 'string' || !target)) throw fail('has a target that is not a CSS selector');
  if (typeof title !== 'string' || !title) throw fail('has no title');
  if (typeof text !== 'string' || !text) throw fail('has no text');
  return { path, target, title, text };
}

export function toId(name) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function remote({ name, url, apiPath = '/api', adminPath = '/admin', headers }) {
  const { origin, pathname } = parse(name, url);
  const paths = { api: join(pathname, apiPath), admin: join(pathname, adminPath) };
  const urls = { api: `${origin}${paths.api}`, admin: `${origin}${paths.admin}` };
  const send = async (request, kind, prefix, rest) => {
    const condition = request.headers.get('If-None-Match');
    const init = { method: request.method, headers: { ...(condition !== null && { 'If-None-Match': condition }), ...headers }, redirect: 'manual' };
    const response = await fetch(`${urls[kind]}${rest}`, init).catch(() => undefined);
    return { response: response ?? unreachable(name), own: response === undefined, rewrite: (value) => rewritePrefix(value, origin, paths[kind], prefix) };
  };
  return { send, urls };
}

function local(filby) {
  const send = async (request, kind, prefix) => {
    const response = await filby[HANDLERS[kind]](request, { basePath: prefix });
    return { response, rewrite: (value) => value };
  };
  return { send };
}

async function relay(request, send, kind, prefix, rest) {
  const { response, rewrite, own } = await send(request, kind, prefix, rest);
  if (own) return response;
  const headers = new Headers();
  for (const name of PASSTHROUGH) {
    const value = response.headers.get(name);
    if (value !== null) headers.set(name, value);
  }
  for (const name of REWRITTEN) {
    const value = rewrite(response.headers.get(name) ?? '');
    if (value && !ABSOLUTE.test(value)) headers.set(name, value);
  }
  return new Response(response.body, { status: response.status, headers });
}

function parse(name, url) {
  const parsed = web(url);
  if (!parsed) throw new Error(`Server '${name}' has an invalid url '${url}'; it must start with http:// or https://`);
  return { origin: parsed.origin, pathname: trim(parsed.pathname) };
}

function web(url) {
  const parsed = URL.canParse(url) ? new URL(url) : undefined;
  return parsed && ['http:', 'https:'].includes(parsed.protocol) ? parsed : undefined;
}

function unreachable(name) {
  return new Response(JSON.stringify({ error: `Server '${name}' could not be reached` }), { status: 502, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache', ...FRAMING } });
}

function join(pathname, path) {
  return trim(`${pathname}/${path.replace(/^\/+/, '')}`);
}

function trim(path) {
  return path.replace(/\/+$/, '');
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
}
