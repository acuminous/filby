import { spawn } from 'node:child_process';
import { once } from 'node:events';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { configure, usage } from '../lib/config.js';
import { type Seen, type Server, application, close, listen } from './upstream.js';

const BIN = path.resolve('bin/filby-ui.js');

describe('config', () => {
  it('requires the host and port', async () => {
    expect(await configure({})).toEqual({ missing: ['FILBY_API_HOST', 'FILBY_API_PORT'] });
    expect(await configure({ FILBY_API_HOST: 'localhost' })).toEqual({ missing: ['FILBY_API_PORT'] });
  });

  it('defaults the name, paths, protocol and port', async () => {
    const server = { name: 'localhost:3000', url: 'http://localhost:3000', apiPath: '/api', adminPath: '/admin' };
    const config = await configure({ FILBY_API_HOST: 'localhost', FILBY_API_PORT: '3000' });
    expect(config).toEqual({ options: { servers: [server] }, port: 4000 });
    expect(config.options.servers[0]).not.toHaveProperty('migrationsUrl');
  });

  it('honours the name, paths, protocol and port', async () => {
    const env = { FILBY_API_HOST: 'example.com', FILBY_API_PORT: '443', FILBY_API_PATH: '/reference', FILBY_ADMIN_PATH: '/manage', FILBY_API_PROTOCOL: 'https', FILBY_SERVER_NAME: 'Production', FILBY_MIGRATIONS_URL: 'https://github.com/acme/refdata/blob/main/migrations', PORT: '8080' };
    const server = { name: 'Production', url: 'https://example.com:443', apiPath: '/reference', adminPath: '/manage', migrationsUrl: 'https://github.com/acme/refdata/blob/main/migrations' };
    expect(await configure(env)).toEqual({ options: { servers: [server] }, port: 8080 });
  });

  it('treats an empty path as the root', async () => {
    const { options } = await configure({ FILBY_API_HOST: 'localhost', FILBY_API_PORT: '3000', FILBY_API_PATH: '', FILBY_ADMIN_PATH: '' });
    expect(options.servers[0]).toMatchObject({ apiPath: '', adminPath: '' });
  });

  it('takes the options from the default export of the file named by FILBY_UI_CONFIG', async () => {
    const options = {
      basePath: '/filby',
      servers: [
        { name: 'Production', url: 'https://filby.example.com' },
        { name: 'Staging', url: 'https://staging.example.com', apiPath: '/reference' },
      ],
    };
    expect(await configure({ FILBY_UI_CONFIG: 'test/fixtures/servers.json' })).toEqual({ options, port: 4000 });
    expect(await configure({ FILBY_UI_CONFIG: path.resolve('test/fixtures/servers.json'), FILBY_API_HOST: 'localhost', FILBY_API_PORT: '3000', PORT: '8080' })).toEqual({ options, port: 8080 });
  });

  it('describes the launcher as it is published', () => {
    expect(usage()).toMatch(/npx @filby\/ui$/);
    expect(usage()).not.toMatch(/filby\.fetch\b|github:/);
    for (const name of ['FILBY_UI_CONFIG', 'FILBY_API_HOST', 'FILBY_API_PORT', 'FILBY_API_PROTOCOL', 'FILBY_API_PATH', 'FILBY_ADMIN_PATH', 'FILBY_SERVER_NAME', 'FILBY_MIGRATIONS_URL', 'PORT']) expect(usage()).toContain(name);
  });
});

describe('bin', () => {
  const production: Seen[] = [];
  const staging: Seen[] = [];
  const upstreams: Server[] = [];
  let ports: number[];

  beforeAll(async () => {
    const applications = [application({ '/api': 'projections', '/admin': 'admin' }, production), application({ '/reference': 'projections', '/manage': 'admin' }, staging)];
    const listening = await Promise.all(applications.map(listen));
    upstreams.push(...listening.map(({ server }) => server));
    ports = listening.map(({ port }) => port);
  });

  afterAll(async () => {
    await Promise.all(upstreams.map(close));
  });

  it('prints usage and exits when no server is configured', async () => {
    const child = spawn(process.execPath, [BIN], { env: { PATH: process.env.PATH }, stdio: ['ignore', 'pipe', 'pipe'] });
    const stderr = collect(child.stderr);
    const [code] = await once(child, 'exit');
    expect(code).toBe(1);
    expect(await stderr).toMatch(/FILBY_UI_CONFIG/);
    expect(await stderr).toMatch(/Missing: FILBY_API_HOST, FILBY_API_PORT/);
  });

  it('starts with the two required variables alone', async () => {
    const env = { FILBY_API_HOST: 'localhost', FILBY_API_PORT: String(ports[0]) };
    await launch(env, os.tmpdir(), async (line) => {
      const match = line.match(/^filby-ui listening on http:\/\/localhost:(\d+), serving localhost:(\d+)$/);
      expect(match, line).not.toBeNull();
      expect(match?.[2]).toBe(String(ports[0]));
      const base = `http://localhost:${match?.[1]}`;
      const id = `localhost-${ports[0]}`;

      expect(await (await fetch(`${base}/config.json`)).json()).toEqual({ servers: [{ id, name: `localhost:${ports[0]}`, apiUrl: `http://localhost:${ports[0]}/api`, adminUrl: `http://localhost:${ports[0]}/admin` }] });
      expect(await (await fetch(`${base}/servers/${id}/api/echo`)).json()).toMatchObject({ handler: 'projections', path: '/echo' });
      expect(await (await fetch(`${base}/servers/${id}/admin/echo`)).json()).toMatchObject({ handler: 'admin', path: '/echo' });

      const redirect = await fetch(`${base}/servers/${id}/api/projections/Parks/v1`, { redirect: 'manual' });
      expect(redirect.status).toBe(307);
      expect(redirect.headers.get('Location')).toBe(`/servers/${id}/api/projections/Parks/v1?fby_change_set_id=3`);
    });
  });

  it('serves the build with assets that resolve from any of its routes', async () => {
    const env = { FILBY_API_HOST: 'localhost', FILBY_API_PORT: String(ports[0]) };
    await launch(env, os.tmpdir(), async (line) => {
      const base = line.replace(/^.*(http:\/\/localhost:\d+).*$/, '$1');
      const response = await fetch(`${base}/production/projections/Parks/v1`);
      expect(response.status).toBe(200);
      const html = await response.text();
      expect(html).toContain('<div id="app">');
      expect(html).toMatch(/<head>\s*<base href="\/">/);
      const assets = [...html.matchAll(/(?:src|href)="([^"]+\.(?:js|css))"/g)].map((match) => match[1] ?? '');
      expect(assets.length).toBeGreaterThan(0);
      for (const asset of assets) {
        expect(asset).toMatch(/^\.\/assets\//);
        const bundle = await fetch(new URL(asset, `${base}/`));
        expect(bundle.headers.get('Cache-Control')).toBe('public, max-age=31536000, immutable');
        expect((await bundle.arrayBuffer()).byteLength).toBeGreaterThan(1000);
      }
    });
  });

  it('tells the browser where the migrations live when FILBY_MIGRATIONS_URL says', async () => {
    const env = { FILBY_API_HOST: 'localhost', FILBY_API_PORT: String(ports[0]), FILBY_SERVER_NAME: 'Production', FILBY_MIGRATIONS_URL: 'https://github.com/acme/refdata/blob/main/migrations' };
    await launch(env, os.tmpdir(), async (line) => {
      const base = line.replace(/^.*(http:\/\/localhost:\d+).*$/, '$1');
      expect(await (await fetch(`${base}/config.json`)).json()).toEqual({ servers: [{ id: 'production', name: 'Production', apiUrl: `http://localhost:${ports[0]}/api`, adminUrl: `http://localhost:${ports[0]}/admin`, migrationsUrl: 'https://github.com/acme/refdata/blob/main/migrations' }] });
    });
  });

  it('starts with FILBY_UI_CONFIG naming a file with two servers', async () => {
    const env = { FILBY_UI_CONFIG: 'test/fixtures/servers.js', PRODUCTION_URL: `http://localhost:${ports[0]}`, PRODUCTION_TOKEN: 'secret', STAGING_URL: `http://localhost:${ports[1]}` };
    await launch(env, process.cwd(), async (line) => {
      const match = line.match(/^filby-ui listening on http:\/\/localhost:(\d+), serving Production, Staging$/);
      expect(match, line).not.toBeNull();
      const base = `http://localhost:${match?.[1]}`;
      production.length = 0;
      staging.length = 0;

      expect(await (await fetch(`${base}/config.json`)).json()).toEqual({
        servers: [
          { id: 'production', name: 'Production', apiUrl: `http://localhost:${ports[0]}/api`, adminUrl: `http://localhost:${ports[0]}/admin` },
          { id: 'staging', name: 'Staging', apiUrl: `http://localhost:${ports[1]}/reference`, adminUrl: `http://localhost:${ports[1]}/manage` },
        ],
      });
      expect(await (await fetch(`${base}/servers/production/api/echo`)).json()).toMatchObject({ handler: 'projections' });
      expect(await (await fetch(`${base}/servers/production/admin/echo`)).json()).toMatchObject({ handler: 'admin' });
      expect(await (await fetch(`${base}/servers/staging/api/echo`)).json()).toMatchObject({ handler: 'projections' });
      expect(await (await fetch(`${base}/servers/staging/admin/echo`)).json()).toMatchObject({ handler: 'admin' });

      expect(production.map(({ path, headers }) => [path, headers.authorization])).toEqual([['/api/echo', 'Bearer secret'], ['/admin/echo', 'Bearer secret']]);
      expect(staging.map(({ path, headers }) => [path, headers.authorization])).toEqual([['/reference/echo', undefined], ['/manage/echo', undefined]]);
    });
  });

  it('starts with FILBY_UI_CONFIG naming a JSON file, under the base path it sets', async () => {
    await launch({ FILBY_UI_CONFIG: 'test/fixtures/servers.json' }, process.cwd(), async (line) => {
      const match = line.match(/^filby-ui listening on (http:\/\/localhost:\d+\/filby), serving Production, Staging$/);
      expect(match, line).not.toBeNull();
      expect(await (await fetch(`${match?.[1]}/config.json`)).json()).toEqual({
        servers: [
          { id: 'production', name: 'Production', apiUrl: 'https://filby.example.com/api', adminUrl: 'https://filby.example.com/admin' },
          { id: 'staging', name: 'Staging', apiUrl: 'https://staging.example.com/reference', adminUrl: 'https://staging.example.com/admin' },
        ],
      });
      expect(await (await fetch(`${match?.[1]}/production/projections`)).text()).toMatch(/<head>\s*<base href="\/filby\/">/);
    });
  });

  it('exits when the configuration is rejected', async () => {
    const env = { PATH: process.env.PATH, FILBY_UI_CONFIG: 'test/fixtures/servers.js', PRODUCTION_URL: 'http://localhost:1', STAGING_URL: 'nonsense' };
    const child = spawn(process.execPath, [BIN], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    const stderr = collect(child.stderr);
    const [code] = await once(child, 'exit');
    expect(code).toBe(1);
    expect(await stderr).toMatch(/Server 'Staging' has an invalid url 'nonsense'/);
  });
});

async function launch(env: Record<string, string>, cwd: string, check: (line: string) => Promise<void>) {
  const child = spawn(process.execPath, [BIN], { env: { PATH: process.env.PATH, PORT: '0', ...env }, cwd, stdio: ['ignore', 'pipe', 'inherit'] });
  const exited = once(child, 'exit');
  try {
    await check(await firstLine(child.stdout));
  } finally {
    child.kill();
    await exited;
  }
}

async function collect(stream: NodeJS.ReadableStream) {
  let text = '';
  for await (const chunk of stream) text += chunk;
  return text;
}

async function firstLine(stream: NodeJS.ReadableStream) {
  let text = '';
  for await (const chunk of stream) {
    text += chunk;
    if (text.includes('\n')) break;
  }
  return text.split('\n')[0] ?? '';
}
