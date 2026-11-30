import fs from 'node:fs';
import { createServer as createHttpServer } from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { type ViteDevServer, createServer } from 'vite';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { devServers } from '../lib/dev.js';
import { type Seen, type Server, application, close, listen, port } from './upstream.js';

const ROOT = path.resolve('test/fixtures/dist');

describe('the development server', () => {
  const seen: Seen[] = [];
  let upstream: Server;
  let vite: ViteDevServer;
  let http: Server;
  let base: string;
  let address: string;
  let directory: string;
  const id = 'example';

  beforeAll(async () => {
    const listening = await listen(application({ '/reference': 'projections', '/admin': 'admin' }, seen));
    upstream = listening.server;
    address = `http://localhost:${listening.port}`;
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'filby-ui-'));
    const file = path.join(directory, 'filby-ui.json');
    const server = { name: 'Example', url: address, apiPath: '/reference', migrationsUrl: 'https://github.com/acme/refdata/blob/main/migrations' };
    fs.writeFileSync(file, JSON.stringify({ basePath: '/filby', servers: [server] }));
    vite = await start({ FILBY_UI_CONFIG: file });
    http = createHttpServer(vite.middlewares).listen(0);
    base = `http://localhost:${await port(http)}`;
  });

  afterAll(async () => {
    await Promise.all([close(http), close(upstream), vite.close()]);
    fs.rmSync(directory, { recursive: true });
  });

  it('serves the servers listed in the file that FILBY_UI_CONFIG names, at the root whatever its base path', async () => {
    const response = await fetch(`${base}/config.json`);
    expect(response.headers.get('Content-Type')).toBe('application/json');
    expect(await response.json()).toEqual({ servers: [{ id, name: 'Example', apiUrl: `${address}/reference`, adminUrl: `${address}/admin`, migrationsUrl: 'https://github.com/acme/refdata/blob/main/migrations' }] });
  });

  it('serves each server under the same routes as the launcher', async () => {
    seen.length = 0;
    expect(await (await fetch(`${base}/servers/${id}/api/echo?code=DC`)).json()).toEqual({ handler: 'projections', path: '/echo', query: '?code=DC' });
    expect(await (await fetch(`${base}/servers/${id}/admin/echo`)).json()).toEqual({ handler: 'admin', path: '/echo', query: '' });
    expect(seen.map(({ path }) => path)).toEqual(['/reference/echo?code=DC', '/admin/echo']);

    const redirect = await fetch(`${base}/servers/${id}/api/projections/Parks/v1`, { redirect: 'manual' });
    expect(redirect.headers.get('Location')).toBe(`/servers/${id}/api/projections/Parks/v1?fby_change_set_id=3`);

    const missing = await fetch(`${base}/servers/staging/api/echo`);
    expect(missing.status).toBe(404);
    expect(await missing.json()).toEqual({ error: "Server 'staging' does not exist" });
  });

  it('leaves every other path to Vite, and gives the page the base element the launcher gives it', async () => {
    for (const route of ['/', `/${id}/projections`, `/servers/${id}/projections`, `/${id}/hooks/httpbin%2Fadd-change-set%2F*`]) {
      const response = await fetch(`${base}${route}`, { headers: { Accept: 'text/html' } });
      expect(response.status, route).toBe(200);
      const html = await response.text();
      expect(html, route).toContain('<div id="app">');
      expect(html, route).toMatch(/<head>[\s\S]*<base href="\/">[\s\S]*<\/head>/);
    }
  });

  it('serves an empty server list without FILBY_UI_CONFIG', async () => {
    const unconfigured = await start({ FILBY_API_HOST: 'localhost', FILBY_API_PORT: '3000', FILBY_SERVER_NAME: 'Removed' });
    const server = createHttpServer(unconfigured.middlewares).listen(0);
    try {
      const response = await fetch(`http://localhost:${await port(server)}/config.json`);
      expect(await response.json()).toEqual({ servers: [] });
    } finally {
      await Promise.all([close(server), unconfigured.close()]);
    }
  });
});

function start(env: Record<string, string>) {
  return createServer({ configFile: false, root: ROOT, logLevel: 'silent', plugins: [devServers(env)], server: { middlewareMode: true, hmr: false, ws: false }, optimizeDeps: { noDiscovery: true } });
}
