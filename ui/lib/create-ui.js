import { fileURLToPath } from 'node:url';

import { createDriverRoutes, isDriverRoute } from './driver-routes.js';
import { createDrivers } from './drivers.js';
import { createFiles } from './files.js';
import { FRAMING } from './headers.js';
import { createHooks, createReleases } from './releases.js';
import { createServers } from './servers.js';
import { validateUiOptions } from './validate-config.js';

const METHODS = ['GET', 'HEAD'];
const CONFIG_PATH = '/config.json';
const SERVER_PATH = /^\/servers\/([^/]+)\/(api|admin)(?:\/.*)?$/;

export function createUi(options = {}) {
  validateUiOptions(options);
  const { servers, drivers, hooks, releases, timeFormat = 'relative', basePath = '', dist = fileURLToPath(new URL('../dist', import.meta.url)) } = options;
  const base = basePath.replace(/\/+$/, '');
  const list = createServers(servers);
  const loaded = createDrivers(list, drivers);
  const timings = createReleases(releases);
  const driverRoutes = createDriverRoutes(list, loaded, base, timings.pageSize);
  const files = createFiles(dist, base);
  const config = JSON.stringify({ servers: list.map((server) => describe(server, loaded.of(server))), hooks: createHooks(hooks), ...(loaded.list.length > 0 && { releases: timings }), ...(timeFormat !== 'relative' && { timeFormat }) });

  async function respond(request) {
    const url = new URL(request.url);
    const pathname = within(url.pathname, base);
    if (pathname === undefined) return json(404, { error: `No route for ${url.pathname}` });
    if (loaded.list.length > 0 && isDriverRoute(pathname)) return driverRoutes(request, pathname);
    if (!METHODS.includes(request.method)) return json(405, { error: `Method ${request.method} is not allowed` }, { Allow: METHODS.join(', ') });
    if (pathname === CONFIG_PATH) return new Response(config, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache', ...FRAMING } });
    const [path, id, kind] = pathname.match(SERVER_PATH) ?? [];
    if (!path) return files(pathname);
    const server = list.find((candidate) => candidate.id === id);
    if (!server) return json(404, { error: `Server '${id}' does not exist` });
    const prefix = `${base}/servers/${id}/${kind}`;
    return server.fetch(request, kind, prefix, `${url.pathname.slice(prefix.length)}${url.search}`);
  }

  return {
    async fetch(request) {
      const response = await respond(request);
      return request.method === 'HEAD' ? new Response(null, { status: response.status, headers: response.headers }) : response;
    },
  };
}

export function isDataRoute(pathname) {
  return pathname === CONFIG_PATH || SERVER_PATH.test(pathname) || isDriverRoute(pathname);
}

function describe({ id, name, service, environment, apiUrl, tour }, placed) {
  return { id, name, ...(environment !== undefined && { service, environment }), apiUrl, tour, driver: placed?.driver.id, upstream: placed?.upstream };
}

function within(pathname, base) {
  if (pathname === base) return '/';
  return pathname.startsWith(`${base}/`) ? pathname.slice(base.length) : undefined;
}

function json(status, body, headers) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache', ...FRAMING, ...headers } });
}
