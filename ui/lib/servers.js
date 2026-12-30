import parseDuration from 'parse-duration';

import { createFetch, twice } from './http.js';
import { FRAMING } from './headers.js';

const PASSTHROUGH = ['Content-Type', 'ETag', 'Last-Modified', 'Cache-Control', 'X-Total-Count'];
const REWRITTEN = ['Location', 'Link'];
const HANDLERS = { api: 'fetchProjections', admin: 'fetchAdmin' };
const ABSOLUTE = /(?:^|<)(?:[a-z][a-z0-9+.-]*:|\/\/)/i;
const AUTHORIZATION = /^FILBY_UI_.+_AUTHORIZATION$/;
const DEFAULT_REQUEST_TIMEOUT = '30s';
const SHORTEST_REQUEST_TIMEOUT = 1000;
const LONGEST_REQUEST_TIMEOUT = 300000;
const RETRIED = ['GET', 'HEAD'];

export function createServers(spaces, requestTimeout = DEFAULT_REQUEST_TIMEOUT) {
  const within = createFetch(toTimeout(requestTimeout));
  const repeated = spaces.find(({ name }, index) => spaces.findIndex((each) => each.name === name) < index);
  if (repeated) throw new Error(`Two spaces have the name '${repeated.name}'`);
  const list = spaces.flatMap((space) => createSpace(space, within));
  for (const [index, server] of list.entries()) {
    const earlier = list.slice(0, index).find(({ id }) => id === server.id);
    if (earlier) throw new Error(`Environments '${earlier.name}' and '${server.name}' have the same id '${server.id}'`);
  }
  const used = list.filter(({ apiUrl }) => apiUrl !== undefined).map(({ name }) => authorizationVariable(name));
  for (const variable of Object.keys(process.env).filter((key) => AUTHORIZATION.test(key) && !used.includes(key))) {
    console.warn(`The environment variable ${variable} matches no environment with a url`);
  }
  for (const server of list) {
    if (server.tour) server.tour = { ...server.tour, steps: server.tour.steps.map((step) => placeStep(step, server, list)) };
  }
  return list;
}

function createSpace({ name, source, drafts, environments }, within) {
  if (drafts !== undefined && source === undefined) throw new Error(`The space '${name}' has drafts, and it has no source`);
  const servers = environments.map((environment) => createServer(name, source, environment, within));
  if (source === undefined) return servers;
  const first = drafts && { drafts: { migrations: drafts.migrations.replace(/\/$/, '') } };
  return servers.map((server, index) => ({ ...server, ...(index > 0 ? { upstream: servers[index - 1].id } : first) }));
}

function toTimeout(requestTimeout) {
  const timeout = parseDuration(requestTimeout);
  if (!Number.isInteger(timeout) || timeout < SHORTEST_REQUEST_TIMEOUT || timeout > LONGEST_REQUEST_TIMEOUT) throw new Error("requestTimeout must be a whole number of milliseconds from 1 second to 5 minutes, such as '30s'");
  return timeout;
}

function placeStep({ environment, ...step }, server, list) {
  if (step.signIn !== undefined && server.source === undefined) throw new Error(`The tour of environment '${server.name}' has a step that signs in, and the space '${server.space}' has no source to sign in to`);
  if (environment === undefined) return step;
  const found = list.find((each) => each.space === server.space && each.environment === environment);
  if (!found) throw new Error(`The tour of environment '${server.name}' has a step for '${environment}', which is not an environment of the space '${server.space}'`);
  return { ...step, server: found.id };
}

export function rewritePrefix(value, origin, from, to) {
  return value.replace(new RegExp(`(^|<)(?:${escapeRegExp(origin)})?${escapeRegExp(from)}(?=[/?>]|$)`, 'g'), (_, lead) => `${lead}${to}`);
}

function createServer(space, source, settings, within) {
  const { name: environment, url, filby, tour, branch } = settings;
  const name = fullName(space, environment);
  if (url !== undefined && filby !== undefined) throw new Error(`Environment '${name}' has both a url and a filby instance`);
  if (url === undefined && filby === undefined) throw new Error(`Environment '${name}' needs a url or a filby instance`);
  if (branch !== undefined && source === undefined) throw new Error(`Environment '${name}' has a branch, and the space '${space}' has no source`);
  const { send, urls } = filby === undefined ? remote({ ...settings, name }, within) : local(filby);
  return { id: toId(name), name, space, environment, apiUrl: urls?.api, tour, ...(source && { source: { ...source, ...(branch !== undefined && { branch }) } }), fetch: (request, kind, prefix, rest) => relay(request, send, kind, prefix, rest) };
}

export function fullName(space, environment) {
  return `${space} (${environment})`;
}

export function authorizationVariable(name) {
  return `FILBY_UI_${toId(name).toUpperCase().replaceAll('-', '_')}_AUTHORIZATION`;
}

export function toId(name) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

function remote({ name, url, apiPath = '/api', adminPath = '/admin', headers: given }, within) {
  const headers = credentialed(name, given);
  const { origin, pathname } = new URL(url);
  const base = trim(pathname);
  const paths = { api: join(base, apiPath), admin: join(base, adminPath) };
  const urls = { api: `${origin}${paths.api}`, admin: `${origin}${paths.admin}` };
  const retrying = twice(within);
  const send = async (request, kind, prefix, rest) => {
    const condition = request.headers.get('If-None-Match');
    const init = { method: request.method, headers: { ...(condition !== null && { 'If-None-Match': condition }), ...headers }, redirect: 'manual', signal: request.signal };
    const response = await (RETRIED.includes(request.method) ? retrying : within)(`${urls[kind]}${rest}`, init).catch(() => undefined);
    return { response: response ?? unreachable(name), own: response === undefined, rewrite: (value) => rewritePrefix(value, origin, paths[kind], prefix) };
  };
  return { send, urls };
}

function credentialed(name, headers = {}) {
  const authorization = process.env[authorizationVariable(name)];
  if (authorization === undefined) return headers;
  const others = Object.fromEntries(Object.entries(headers).filter(([key]) => key.toLowerCase() !== 'authorization'));
  return { ...others, Authorization: authorization };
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
