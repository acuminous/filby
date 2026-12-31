import { fileURLToPath } from 'node:url';

import { createActivity } from './activity.js';
import { createDriverRoutes, isDriverRoute } from './driver-routes.js';
import { createDrivers } from './drivers.js';
import { createFiles } from './files.js';
import { FRAMING } from './headers.js';
import { createHooks, createReleases, createWorkbook, keepAliveFor } from './releases.js';
import { createServers } from './servers.js';
import { createSessionStores } from './session-stores.js';
import { validateUiOptions } from './validate-config.js';

const METHODS = ['GET', 'HEAD'];
const CONFIG_PATH = '/config.json';
const SERVER_PATH = /^\/servers\/([^/]+)\/(api|admin)(?:\/.*)?$/;
const POSTED_PATH = /^\/servers\/[^/]+\/admin\/entities\/[^/]+\/v\d+\/preprocess(?:\/questions)?$/;

export function createUi(options = {}, environment = {}) {
  validateUiOptions(options);
  const { spaces, drivers, sessions, hooks, releases, workbook, requestTimeout, timeFormat = 'relative', basePath = '', dist = fileURLToPath(new URL('../dist', import.meta.url)) } = options;
  const base = basePath.replace(/\/+$/, '');
  const list = createServers(spaces, requestTimeout);
  const workbookSettings = createWorkbook(workbook, list);
  const stores = createSessionStores(sessions, environment);
  const loaded = createDrivers(list, drivers, stores);
  const timings = createReleases(releases);
  const driverRoutes = createDriverRoutes(list, loaded, base, timings.pageSize, createActivity(stores, environment.now));
  stores.onSweep(driverRoutes.expire);
  const files = createFiles(dist, base);
  const config = JSON.stringify({ servers: list.map((server) => describe(server, loaded.of(server))), hooks: createHooks(hooks), ...(loaded.list.length > 0 && { releases: timings }), ...(workbookSettings && { workbook: { ...workbookSettings, keepAlive: keepAliveFor(stores.idleLimit) } }), ...(timeFormat !== 'relative' && { timeFormat }) });

  async function respond(request) {
    const url = new URL(request.url);
    const pathname = within(url.pathname, base);
    if (pathname === undefined) return json(404, { error: `No route for ${url.pathname}` });
    if (loaded.list.length > 0) await driverRoutes.touch(request);
    if (loaded.list.length > 0 && isDriverRoute(pathname)) return driverRoutes.respond(request, pathname);
    const posted = request.method === 'POST' && POSTED_PATH.test(pathname);
    if (!posted && !METHODS.includes(request.method)) return json(405, { error: `Method ${request.method} is not allowed` }, { Allow: METHODS.join(', ') });
    if (pathname === CONFIG_PATH) return new Response(config, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache', ...FRAMING } });
    const [path, id, kind] = pathname.match(SERVER_PATH) ?? [];
    if (!path) return files(pathname);
    const server = list.find((candidate) => candidate.id === id);
    if (!server) return json(404, { error: `Server '${id}' does not exist` });
    const refusal = posted ? await driverRoutes.refusal(request, server) : undefined;
    if (refusal) return refusal;
    const prefix = `${base}/servers/${id}/${kind}`;
    return server.fetch(request, kind, prefix, `${url.pathname.slice(prefix.length)}${url.search}`);
  }

  return {
    async fetch(request) {
      const response = await respond(request);
      return request.method === 'HEAD' ? new Response(null, { status: response.status, headers: response.headers }) : response;
    },
    ready: () => stores.ready(),
    close: () => stores.close(),
  };
}

export function isDataRoute(pathname) {
  return pathname === CONFIG_PATH || SERVER_PATH.test(pathname) || isDriverRoute(pathname);
}

function describe({ id, name, space, environment, apiUrl, tour, drafts }, placed) {
  return { id, name, space, environment, apiUrl, tour, driver: placed?.driver.id, upstream: placed?.upstream, drafts: drafts && true };
}

function within(pathname, base) {
  if (pathname === base) return '/';
  return pathname.startsWith(`${base}/`) ? pathname.slice(base.length) : undefined;
}

function json(status, body, headers) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache', ...FRAMING, ...headers } });
}
