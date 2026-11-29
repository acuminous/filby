import { once } from 'node:events';
import { serve } from '@hono/node-server';

export type Server = ReturnType<typeof serve>;
export type Handler = 'projections' | 'admin';
export type Seen = { method: string; path: string; headers: Record<string, string> };
export type Call = { handler: Handler; method: string; path: string; basePath: string | undefined };

const VALIDATORS = { ETag: '"abc"', 'Last-Modified': 'Mon, 01 Jan 2024 00:00:00 GMT', 'Cache-Control': 'max-age=31536000, immutable' };

export function application(mounts: Record<string, Handler>, seen: Seen[] = []) {
  return (request: Request) => {
    const url = new URL(request.url);
    seen.push({ method: request.method, path: `${url.pathname}${url.search}`, headers: Object.fromEntries(request.headers) });
    const mount = Object.keys(mounts).find((path) => url.pathname === path || url.pathname.startsWith(`${path}/`));
    const handler = mount === undefined ? undefined : mounts[mount];
    return mount === undefined || handler === undefined ? new Response('Not mounted', { status: 404 }) : handle(request, mount, handler);
  };
}

export function instance(calls: Call[] = []) {
  const call = (handler: Handler) => async (request: Request, options: { basePath?: string } = {}) => {
    const url = new URL(request.url);
    calls.push({ handler, method: request.method, path: `${url.pathname}${url.search}`, basePath: options.basePath });
    return handle(request, options.basePath ?? '', handler);
  };
  return { fetchProjections: call('projections'), fetchAdmin: call('admin') };
}

export async function listen(fetch: (request: Request) => Response | Promise<Response>) {
  const server = serve({ fetch, port: 0 });
  return { server, port: await port(server) };
}

export async function port(server: Server) {
  if (!server.listening) await once(server, 'listening');
  const address = server.address();
  if (!address || typeof address === 'string') throw new Error('Not listening on a port');
  return address.port;
}

export function close(server: Server) {
  return new Promise<void>((resolve, reject) => server.close((err) => (err ? reject(err) : resolve())));
}

function handle(request: Request, basePath: string, handler: Handler) {
  const response = respond(request, basePath, handler);
  return request.method === 'HEAD' ? new Response(null, { status: response.status, headers: response.headers }) : response;
}

function respond(request: Request, basePath: string, handler: Handler) {
  const url = new URL(request.url);
  const path = url.pathname.slice(basePath.length);
  if (path === '/echo') return json(200, { handler, path, query: url.search }, { 'Cache-Control': 'no-cache', 'X-Secret': 'hidden', 'Set-Cookie': 'session=1' });
  if (path === '/moved') return new Response(null, { status: 307, headers: { Location: `${url.origin}${basePath}/echo` } });
  if (path === '/elsewhere') return new Response(null, { status: 307, headers: { Location: `https://elsewhere.example.com${basePath}/echo`, Link: `<https://elsewhere.example.com${basePath}/echo>; rel="next"` } });
  if (path === '/projections/Parks/v1') return documents(request, url);
  return json(404, { error: `No route for ${url.pathname}` }, { 'Cache-Control': 'no-cache' });
}

function documents(request: Request, url: URL) {
  if (!url.searchParams.has('fby_change_set_id')) return new Response(null, { status: 307, headers: { Location: `${url.pathname}?fby_change_set_id=3`, 'Cache-Control': 'no-cache' } });
  if (request.headers.get('If-None-Match') === VALIDATORS.ETag) return new Response(null, { status: 304, headers: VALIDATORS });
  const link = `<${url.pathname}?fby_change_set_id=3&fby_page=1>; rel="prev", <${url.pathname}?fby_change_set_id=3&fby_page=3>; rel="next"`;
  return json(200, [{ code: 'DC' }], { ...VALIDATORS, 'X-Total-Count': '7', Link: link });
}

function json(status: number, body: unknown, headers: Record<string, string>) {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
}
