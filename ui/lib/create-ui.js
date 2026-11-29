import { fileURLToPath } from 'node:url';

import { createFiles } from './files.js';
import { createServers } from './servers.js';

const METHODS = ['GET', 'HEAD'];
const CONFIG_PATH = '/config.json';
const SERVER_PATH = /^\/servers\/([^/]+)\/(api|admin)(?:\/.*)?$/;
const DIST = fileURLToPath(new URL('../dist', import.meta.url));

export function createUi({ servers, basePath = '', dist = DIST } = {}) {
  const base = basePath.replace(/\/+$/, '');
  const list = createServers(servers);
  const files = createFiles(dist, base);
  const config = JSON.stringify({ servers: list.map(({ id, name, apiUrl, adminUrl, migrationsUrl }) => ({ id, name, apiUrl, adminUrl, migrationsUrl })) });

  async function respond(request) {
    const url = new URL(request.url);
    const pathname = within(url.pathname, base);
    if (pathname === undefined) return json(404, { error: `No route for ${url.pathname}` });
    if (!METHODS.includes(request.method)) return json(405, { error: `Method ${request.method} is not allowed` }, { Allow: METHODS.join(', ') });
    if (pathname === CONFIG_PATH) return new Response(config, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache' } });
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
  return pathname === CONFIG_PATH || SERVER_PATH.test(pathname);
}

function within(pathname, base) {
  if (pathname === base) return '/';
  return pathname.startsWith(`${base}/`) ? pathname.slice(base.length) : undefined;
}

function json(status, body, headers) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache', ...headers } });
}
