import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { configure, usage } from '../lib/config.js';
import { type Seen, type Server, application, close, listen } from './upstream.js';

const BIN = path.resolve('bin/filby-ui.js');
const REPOSITORY = path.resolve('..');
const OPTIONS = {
  basePath: '/filby',
  servers: [
    { name: 'Production', url: 'https://filby.example.com' },
    { name: 'Staging', url: 'https://staging.example.com', apiPath: '/reference' },
  ],
};
const SERVERS = [
  { id: 'production', name: 'Production', apiUrl: 'https://filby.example.com/api' },
  { id: 'staging', name: 'Staging', apiUrl: 'https://staging.example.com/reference' },
];
const REMOVED = {
  FILBY_UI_CONFIG: 'test/fixtures/servers.js',
  FILBY_API_HOST: 'localhost',
  FILBY_API_PORT: '3000',
  FILBY_API_PROTOCOL: 'https',
  FILBY_API_PATH: '/reference',
  FILBY_ADMIN_PATH: '/manage',
  FILBY_SERVER_NAME: 'Removed',
};

describe('config', () => {
  it('requires --config', async () => {
    await expect(configure([], {})).rejects.toThrow("Missing option '--config'");
    await expect(configure([], REMOVED)).rejects.toThrow("Missing option '--config'");
  });

  it('takes nothing else on the command line', async () => {
    await expect(configure(['http://localhost:3000'], {})).rejects.toThrow(/Unexpected argument 'http:\/\/localhost:3000'/);
    await expect(configure(['--config', 'test/fixtures/servers.json', '--port', '8080'], {})).rejects.toThrow(/Unknown option '--port'/);
  });

  it('takes the options from a JSON file', async () => {
    expect((await configure(['--config', 'test/fixtures/servers.json'], {})).options).toEqual(OPTIONS);
    expect((await configure(['--config', path.resolve('test/fixtures/servers.json')], {})).options).toEqual(OPTIONS);
  });

  it('takes the options from the default export of a JavaScript module', async () => {
    const { options } = await configure(['--config', 'test/fixtures/servers.js'], {});
    expect(options.servers).toMatchObject([{ name: 'Production' }, { name: 'Staging', apiPath: '/reference', adminPath: '/manage' }]);
  });

  it('listens on port 4000 unless PORT names another', async () => {
    expect((await configure(['--config', 'test/fixtures/servers.json'], {})).port).toBe(4000);
    expect((await configure(['--config', 'test/fixtures/servers.json'], { PORT: '8080' })).port).toBe(8080);
  });

  it('ignores the variables that used to configure the launcher', async () => {
    expect(await configure(['--config', 'test/fixtures/servers.json'], REMOVED)).toEqual({ options: OPTIONS, port: 4000 });
  });

  it('reports a file that does not exist', async () => {
    await expect(configure(['--config', 'test/fixtures/missing.json'], {})).rejects.toThrow(/^Cannot read config 'test\/fixtures\/missing\.json': ENOENT/);
  });

  it('describes the launcher as it is published', () => {
    expect(usage()).toMatch(/^Usage: filby-ui --config <file>\n/);
    expect(usage()).toMatch(/npx @filby\/ui --config filby-ui\.json$/);
    expect(usage()).toContain('PORT');
    expect(usage()).not.toMatch(/FILBY_|filby\.fetch\b|github:/);
    expect(usage()).toContain('Serves a UI for the Filby applications that the file lists.');
  });
});

describe('bin', () => {
  const production: Seen[] = [];
  const staging: Seen[] = [];
  const upstreams: Server[] = [];
  let ports: number[];
  let applications: Record<string, string>;

  beforeAll(async () => {
    const handlers = [application({ '/api': 'projections', '/admin': 'admin' }, production), application({ '/reference': 'projections', '/manage': 'admin' }, staging)];
    const listening = await Promise.all(handlers.map(listen));
    upstreams.push(...listening.map(({ server }) => server));
    ports = listening.map(({ port }) => port);
    applications = { PRODUCTION_URL: `http://localhost:${ports[0]}`, PRODUCTION_TOKEN: 'secret', STAGING_URL: `http://localhost:${ports[1]}` };
  });

  afterAll(async () => {
    await Promise.all(upstreams.map(close));
  });

  it('prints the problem and its usage, and does not listen, without --config', async () => {
    expect(await run([], REMOVED)).toEqual({ code: 1, stdout: '', stderr: `Missing option '--config'\n${usage()}\n` });
  });

  it('prints the problem and its usage, and does not listen, when the file does not exist', async () => {
    const { code, stdout, stderr } = await run(['--config', 'test/fixtures/missing.json']);
    expect(code).toBe(1);
    expect(stdout).toBe('');
    expect(stderr).toMatch(/^Cannot read config 'test\/fixtures\/missing\.json': ENOENT.*\n/);
    expect(stderr.endsWith(`\n${usage()}\n`), stderr).toBe(true);
  });

  it('prints the problem and its usage, and does not listen, when the file cannot be loaded', async () => {
    const { code, stdout, stderr } = await run(['--config', 'test/fixtures']);
    expect(code).toBe(1);
    expect(stdout).toBe('');
    expect(stderr).toMatch(/^Cannot read config 'test\/fixtures': .+\n/);
    expect(stderr.endsWith(`\n${usage()}\n`), stderr).toBe(true);
  });

  it('prints the problem and its usage, and does not listen, when createUi rejects the options', async () => {
    const env = { PRODUCTION_URL: 'http://localhost:1', STAGING_URL: 'nonsense' };
    expect(await run(['--config', 'test/fixtures/servers.js'], env)).toEqual({ code: 1, stdout: '', stderr: `Server 'Staging' has an invalid url 'nonsense'; it must start with http:// or https://\n${usage()}\n` });
  });

  it('serves the servers a JSON file lists, under the base path it sets', async () => {
    await launch(['--config', 'test/fixtures/servers.json'], {}, process.cwd(), async (line) => {
      const match = line.match(/^filby-ui listening on (http:\/\/localhost:\d+\/filby), serving Production, Staging$/);
      expect(match, line).not.toBeNull();
      expect(await (await fetch(`${match?.[1]}/config.json`)).json()).toEqual({ servers: SERVERS });
      expect(await (await fetch(`${match?.[1]}/production/projections`)).text()).toMatch(/<head>\s*<base href="\/filby\/">/);
    });
  });

  it('serves the servers the default export of a JavaScript module lists', async () => {
    await launch(['--config', 'test/fixtures/servers.js'], applications, process.cwd(), async (line) => {
      const match = line.match(/^filby-ui listening on (http:\/\/localhost:\d+), serving Production, Staging$/);
      expect(match, line).not.toBeNull();
      const base = match?.[1];
      production.length = 0;
      staging.length = 0;

      expect(await (await fetch(`${base}/config.json`)).json()).toEqual({
        servers: [
          { id: 'production', name: 'Production', apiUrl: `http://localhost:${ports[0]}/api` },
          { id: 'staging', name: 'Staging', apiUrl: `http://localhost:${ports[1]}/reference` },
        ],
      });
      expect(await (await fetch(`${base}/servers/production/api/echo`)).json()).toMatchObject({ handler: 'projections', path: '/echo' });
      expect(await (await fetch(`${base}/servers/production/admin/echo`)).json()).toMatchObject({ handler: 'admin', path: '/echo' });
      expect(await (await fetch(`${base}/servers/staging/api/echo`)).json()).toMatchObject({ handler: 'projections', path: '/echo' });
      expect(await (await fetch(`${base}/servers/staging/admin/echo`)).json()).toMatchObject({ handler: 'admin', path: '/echo' });

      expect(production.map(({ path, headers }) => [path, headers.authorization])).toEqual([['/api/echo', 'Bearer secret'], ['/admin/echo', 'Bearer secret']]);
      expect(staging.map(({ path, headers }) => [path, headers.authorization])).toEqual([['/reference/echo', undefined], ['/manage/echo', undefined]]);

      const redirect = await fetch(`${base}/servers/production/api/projections/Parks/v1`, { redirect: 'manual' });
      expect(redirect.status).toBe(307);
      expect(redirect.headers.get('Location')).toBe('/servers/production/api/projections/Parks/v1?fby_change_set_id=3');
    });
  });

  it('takes the path of the file relative to the working directory', async () => {
    await launch(['--config', 'servers.json'], {}, path.resolve('test/fixtures'), async (line) => {
      expect(line).toMatch(/^filby-ui listening on http:\/\/localhost:\d+\/filby, serving Production, Staging$/);
    });
    const { code, stderr } = await run(['--config', 'servers.json']);
    expect(code).toBe(1);
    expect(stderr).toMatch(/^Cannot read config 'servers\.json': ENOENT/);
  });

  it('serves the build with assets that resolve from any of its routes', async () => {
    await launch(['--config', path.resolve('test/fixtures/servers.js')], applications, os.tmpdir(), async (line) => {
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

  it('listens on the port that PORT names', async () => {
    const port = await unused();
    await launch(['--config', 'test/fixtures/servers.json'], { PORT: String(port) }, process.cwd(), async (line) => {
      expect(line).toBe(`filby-ui listening on http://localhost:${port}/filby, serving Production, Staging`);
      expect((await fetch(`http://localhost:${port}/filby/config.json`)).status).toBe(200);
    });
  });

  it('serves the same servers whatever the variables that used to configure it say', async () => {
    await launch(['--config', 'test/fixtures/servers.json'], REMOVED, process.cwd(), async (line) => {
      const match = line.match(/^filby-ui listening on (http:\/\/localhost:\d+\/filby), serving Production, Staging$/);
      expect(match, line).not.toBeNull();
      expect(await (await fetch(`${match?.[1]}/config.json`)).json()).toEqual({ servers: SERVERS });
    });
  });

  it('serves the example application as Example, with its tour, and as Production, which receives releases from it, as npm run example:ui starts it', async () => {
    const { scripts } = JSON.parse(fs.readFileSync(path.join(REPOSITORY, 'package.json'), 'utf8'));
    expect(scripts['example:ui']).toMatch(/ node ui\/bin\/filby-ui\.js --config examples\/holiday-park\/filby-ui\.json$/);
    await launch(['--config', 'examples/holiday-park/filby-ui.json'], {}, REPOSITORY, async (line) => {
      const match = line.match(/^filby-ui listening on (http:\/\/localhost:\d+), serving Example, Production$/);
      expect(match, line).not.toBeNull();
      const { servers } = JSON.parse(fs.readFileSync(path.join(REPOSITORY, 'examples/holiday-park/filby-ui.json'), 'utf8'));
      const server = { id: 'example', name: 'Example', apiUrl: 'http://localhost:3000/api', tour: servers[0].tour, driver: 'filby-in-memory-driver' };
      expect(server.tour.steps.length).toBeGreaterThan(0);
      const production = { id: 'production', name: 'Production', apiUrl: 'http://localhost:3000/api', driver: 'filby-in-memory-driver', upstream: 'example' };
      expect(await (await fetch(`${match?.[1]}/config.json`)).json()).toEqual({ servers: [server, production], releases: { refreshInterval: 60000, retryInterval: 10000, retryTimeout: 60000, pageSize: 10 } });
    });
  });
});

async function launch(args: string[], env: Record<string, string>, cwd: string, check: (line: string) => Promise<void>) {
  const child = spawn(process.execPath, [BIN, ...args], { env: { PATH: process.env.PATH, PORT: '0', ...env }, cwd, stdio: ['ignore', 'pipe', 'inherit'] });
  const exited = once(child, 'exit');
  try {
    await check(await firstLine(child.stdout));
  } finally {
    child.kill();
    await exited;
  }
}

async function run(args: string[], env: Record<string, string> = {}) {
  const child = spawn(process.execPath, [BIN, ...args], { env: { PATH: process.env.PATH, PORT: '0', ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  const [stdout, stderr, [code]] = await Promise.all([collect(child.stdout), collect(child.stderr), once(child, 'exit')]);
  return { code, stdout, stderr };
}

async function unused() {
  const { server, port } = await listen(() => new Response());
  await close(server);
  return port;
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
