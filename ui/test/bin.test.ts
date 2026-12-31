import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import { configure, usage } from '../lib/config.js';
import { validateConfig } from '../lib/validate-config.js';
import { type Seen, type Server, application, close, listen } from './upstream.js';

const BIN = path.resolve('bin/filby-ui.js');
const REPOSITORY = path.resolve('..');
const OPTIONS = {
  basePath: '/filby',
  spaces: [
    {
      name: 'Example',
      environments: [
        { name: 'Production', url: 'https://filby.example.com' },
        { name: 'Staging', url: 'https://staging.example.com', apiPath: '/reference' },
      ],
    },
  ],
};
const SERVERS = [
  { id: 'example-production', name: 'Example (Production)', space: 'Example', environment: 'Production', apiUrl: 'https://filby.example.com/api' },
  { id: 'example-staging', name: 'Example (Staging)', space: 'Example', environment: 'Staging', apiUrl: 'https://staging.example.com/reference' },
];
const REMOVED = {
  FILBY_UI_CONFIG: 'test/fixtures/removed.json',
  FILBY_API_HOST: 'localhost',
  FILBY_API_PORT: '3000',
  FILBY_API_PROTOCOL: 'https',
  FILBY_API_PATH: '/reference',
  FILBY_ADMIN_PATH: '/manage',
  FILBY_SERVER_NAME: 'Removed',
};

describe('config', () => {
  let directory: string;

  function write(name: string, content: string) {
    const file = path.join(directory, name);
    fs.writeFileSync(file, content);
    return file;
  }

  beforeAll(() => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'filby-ui-config-'));
  });

  afterAll(() => {
    fs.rmSync(directory, { recursive: true });
  });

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

  it('refuses a JavaScript module, and any other file that is not JSON', async () => {
    const module = write('servers.js', "export default { spaces: [{ name: 'Example', environments: [{ name: 'Production', url: 'https://filby.example.com' }] }] };\n");
    await expect(configure(['--config', module], {})).rejects.toThrow(`Config '${module}' is not JSON: Unexpected token`);
    const empty = write('empty.json', '');
    await expect(configure(['--config', empty], {})).rejects.toThrow(`Config '${empty}' is not JSON: Unexpected end of JSON input`);
  });

  it('checks the file against the schema that the package publishes', async () => {
    const config = (content: unknown) => configure(['--config', write('checked.json', JSON.stringify(content))], {});
    const example = { name: 'Example', environments: [{ name: 'Production', url: 'https://filby.example.com' }] };
    await expect(config([example])).rejects.toThrow('Invalid config: / must be object');
    await expect(config({ spaces: [{ name: 'Example', environments: [{ name: 'Production' }] }] })).rejects.toThrow("Invalid config: /spaces/0/environments/0 must have required property 'url'");
    await expect(config({ spaces: [{ name: 'Example', environments: [{ name: 'Production', filby: {} }] }] })).rejects.toThrow("Invalid config: /spaces/0/environments/0 must NOT have additional property 'filby'");
    await expect(config({ spaces: [example], drivers: { 'repository-driver': 'token' } })).rejects.toThrow('Invalid config: /drivers/repository-driver must be object');
    await expect(config({ $schema: 7, spaces: [example] })).rejects.toThrow('Invalid config: /$schema must be string');
    await expect(config({ spaces: [example], dist: 'build' })).rejects.toThrow("Invalid config: / must NOT have additional property 'dist'");
    await expect(config({ spaces: [example], releases: { retryInterval: '0s' } })).rejects.toThrow('Invalid config: /releases/retryInterval must match format "positive-human-duration"');
    await expect(config({ spaces: [example], workbook: { timezone: 'London' } })).rejects.toThrow('Invalid config: /workbook/timezone must be the IANA name of a time zone, such as Europe/London or UTC');
    await expect(config({ spaces: [{ ...example, drafts: { migrations: '../migrations' } }] })).rejects.toThrow('Invalid config: /spaces/0/drafts/migrations must be a path from the root of the repository, such as db/migrations, with no leading /, no \\ and no . or .. part');
    await expect(config({ spaces: [example], drafting: { rowLimit: 5 } })).rejects.toThrow("Invalid config: / must NOT have additional property 'drafting'");
  });

  it('accepts a file that names its schema', async () => {
    const config = { $schema: './node_modules/@filby/ui/schema.json', ...OPTIONS };
    expect((await configure(['--config', write('named.json', JSON.stringify(config))], {})).options).toEqual(config);
  });

  it('publishes the schema with the package, where an editor can read it', () => {
    const manifest = JSON.parse(fs.readFileSync('package.json', 'utf8'));
    expect(manifest.files).toContain('schema.json');
    expect(manifest.exports['./schema.json']).toBe('./schema.json');
    expect(JSON.parse(fs.readFileSync('schema.json', 'utf8')).properties.$schema).toEqual(expect.objectContaining({ type: 'string' }));
  });

  it('publishes the reference that the README links to', () => {
    expect(JSON.parse(fs.readFileSync('package.json', 'utf8')).files).toContain('REFERENCE.md');
    expect(fs.existsSync('REFERENCE.md')).toBe(true);
  });

  it('refuses a file that lists servers, which spaces replaced, and says what to change', async () => {
    const old = write('old.json', JSON.stringify({ servers: [{ name: 'Park DB', environment: 'Staging', url: 'https://staging.example.com', source: { driver: '@filby/github-driver', branch: 'staging' } }] }));
    await expect(configure(['--config', old], {})).rejects.toThrow("Invalid config: 'servers' is no longer read. Use 'spaces' instead. A space has the 'name' that its servers shared, their 'source' without the branch, and 'environments'. List the servers there in the order that releases pass through them, each with its old 'environment' as its 'name' and with its 'branch'. Remove 'upstream', which that order replaces.");
  });

  it('accepts every JSON example in the README', () => {
    const readme = fs.readFileSync('README.md', 'utf8');
    const examples = [...readme.matchAll(/```json\n([\s\S]*?)```/g)].map((match) => match[1] ?? '');
    expect(examples.length).toBeGreaterThan(0);
    for (const example of examples) expect(() => validateConfig(JSON.parse(example)), example).not.toThrow();
  });

  it('listens on port 4000 unless PORT names another', async () => {
    expect((await configure(['--config', 'test/fixtures/servers.json'], {})).port).toBe(4000);
    expect((await configure(['--config', 'test/fixtures/servers.json'], { PORT: '8080' })).port).toBe(8080);
  });

  it('refuses a PORT that is not a whole number from 0 to 65535', async () => {
    for (const PORT of ['0', '80', '65535']) expect((await configure(['--config', 'test/fixtures/servers.json'], { PORT })).port).toBe(Number(PORT));
    for (const PORT of ['65536', '-1', '80.5', '8e3', '0x50', 'http', ' 80']) await expect(configure(['--config', 'test/fixtures/servers.json'], { PORT }), PORT).rejects.toThrow(`PORT must be a whole number from 0 to 65535, and it is '${PORT}'`);
  });

  it('listens on every address unless HOST names one', async () => {
    expect(await configure(['--config', 'test/fixtures/servers.json'], {})).not.toHaveProperty('host');
    expect(await configure(['--config', 'test/fixtures/servers.json'], { HOST: '' })).not.toHaveProperty('host');
    expect((await configure(['--config', 'test/fixtures/servers.json'], { HOST: '127.0.0.1' })).host).toBe('127.0.0.1');
  });

  it('ignores the variables that used to configure the launcher', async () => {
    expect(await configure(['--config', 'test/fixtures/servers.json'], REMOVED)).toEqual({ options: OPTIONS, port: 4000 });
  });

  it('reports a file that does not exist', async () => {
    await expect(configure(['--config', 'test/fixtures/missing.json'], {})).rejects.toThrow(/^Cannot read config 'test\/fixtures\/missing\.json': ENOENT/);
  });

  it('describes the launcher as it is published', () => {
    expect(usage()).toMatch(/^Usage: filby-ui --config <file> \[--env <file>\]\n/);
    expect(usage()).toMatch(/npx @filby\/ui --config filby-ui\.json$/);
    expect(usage()).toContain('PORT');
    expect(usage()).toContain('HOST');
    expect(usage()).not.toMatch(/FILBY_|filby\.fetch\b|github:/);
    expect(usage()).toContain('Serves a UI for the Filby applications that the file lists.');
  });
});

describe('bin', () => {
  const production: Seen[] = [];
  const staging: Seen[] = [];
  const upstreams: Server[] = [];
  let ports: number[];
  let directory: string;
  let applications: string;

  function write(name: string, content: string) {
    const file = path.join(directory, name);
    fs.writeFileSync(file, content);
    return file;
  }

  beforeAll(async () => {
    const handlers = [application({ '/api': 'projections', '/admin': 'admin' }, production), application({ '/reference': 'projections', '/manage': 'admin' }, staging)];
    const listening = await Promise.all(handlers.map(listen));
    upstreams.push(...listening.map(({ server }) => server));
    ports = listening.map(({ port }) => port);
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'filby-ui-bin-'));
    const environments = [
      { name: 'Production', url: `http://localhost:${ports[0]}`, headers: { Authorization: 'Bearer secret' } },
      { name: 'Staging', url: `http://localhost:${ports[1]}`, apiPath: '/reference', adminPath: '/manage' },
    ];
    applications = write('applications.json', JSON.stringify({ spaces: [{ name: 'Example', environments }] }));
  });

  afterAll(async () => {
    await Promise.all(upstreams.map(close));
    fs.rmSync(directory, { recursive: true });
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

  it('prints every problem and its usage, and does not listen, when the file does not match the schema', async () => {
    const environments = [
      { name: 'Production', url: 'http://localhost:1', apiPath: 7 },
      { name: 'Staging', url: 'nonsense' },
    ];
    const stderr = `Invalid config: /spaces/0/environments/0/apiPath must be string\nInvalid config: /spaces/0/environments/1/url must be an http:// or https:// address\n${usage()}\n`;
    expect(await run(['--config', write('invalid.json', JSON.stringify({ spaces: [{ name: 'Example', environments }] }))])).toEqual({ code: 1, stdout: '', stderr });
  });

  it('prints the problem and its usage, and does not listen, when a space has drafts and the file gives no drafting time zone', async () => {
    const { workbook, ...example } = JSON.parse(fs.readFileSync(path.join(REPOSITORY, 'examples/holiday-park/filby-ui.json'), 'utf8'));
    expect(workbook).toEqual({ timezone: 'Europe/London' });
    expect(await run(['--config', write('zoneless.json', JSON.stringify(example))])).toEqual({ code: 1, stdout: '', stderr: `The space 'Park DB' has drafts, and workbook.timezone is not set\n${usage()}\n` });
    const [space] = example.spaces;
    const sourceless = { ...example, workbook, drivers: undefined, spaces: [{ name: space.name, drafts: space.drafts, environments: space.environments.map(({ branch, tour, ...environment }: { branch: string; tour: unknown }) => environment) }] };
    expect(await run(['--config', write('sourceless.json', JSON.stringify(sourceless))])).toEqual({ code: 1, stdout: '', stderr: `The space 'Park DB' has drafts, and it has no source\n${usage()}\n` });
  });

  it('prints the problem and its usage, and does not listen, when createUi rejects the options', async () => {
    const environments = [
      { name: 'Blue Green', url: 'http://localhost:1' },
      { name: 'blue-green', url: 'http://localhost:2' },
    ];
    expect(await run(['--config', write('duplicates.json', JSON.stringify({ spaces: [{ name: 'Example', environments }] }))])).toEqual({ code: 1, stdout: '', stderr: `Environments 'Example (Blue Green)' and 'Example (blue-green)' have the same id 'example-blue-green'\n${usage()}\n` });
  });

  it('prints the problem and its usage, and does not listen, when the file is a JavaScript module', async () => {
    const module = write('servers.js', "export default { spaces: [{ name: 'Example', environments: [{ name: 'Production', url: 'https://filby.example.com' }] }] };\n");
    const { code, stdout, stderr } = await run(['--config', module]);
    expect(code).toBe(1);
    expect(stdout).toBe('');
    expect(stderr.startsWith(`Config '${module}' is not JSON: Unexpected token`), stderr).toBe(true);
    expect(stderr.endsWith(`\n${usage()}\n`), stderr).toBe(true);
  });

  it('loads the variables of the file that --env names before it reads PORT', async () => {
    const port = await unused();
    const env = write('port.env', `PORT=${port}\n`);
    await launch(['--config', 'test/fixtures/servers.json', '--env', env], { PORT: undefined }, process.cwd(), async (line) => {
      expect(line).toBe(`filby-ui listening on http://localhost:${port}/filby, serving Example (Production), Example (Staging)`);
    });
  });

  it('keeps the value of a variable that is already set when the file of --env sets it too', async () => {
    const [port, other] = [await unused(), await unused()];
    const env = write('kept.env', `PORT=${other}\n`);
    await launch(['--config', 'test/fixtures/servers.json', '--env', env], { PORT: String(port) }, process.cwd(), async (line) => {
      expect(line).toBe(`filby-ui listening on http://localhost:${port}/filby, serving Example (Production), Example (Staging)`);
    });
  });

  it('takes the path of --env relative to the working directory', async () => {
    const port = await unused();
    write('relative.env', `PORT=${port}\n`);
    await launch(['--config', path.resolve('test/fixtures/servers.json'), '--env', 'relative.env'], { PORT: undefined }, directory, async (line) => {
      expect(line).toBe(`filby-ui listening on http://localhost:${port}/filby, serving Example (Production), Example (Staging)`);
    });
  });

  it('prints the problem and its usage, and does not listen, when the file of --env does not exist', async () => {
    const { code, stdout, stderr } = await run(['--config', 'test/fixtures/servers.json', '--env', 'test/fixtures/missing.env']);
    expect(code).toBe(1);
    expect(stdout).toBe('');
    expect(stderr).toMatch(/^Cannot read env file 'test\/fixtures\/missing\.env': ENOENT.*\n/);
    expect(stderr.endsWith(`\n${usage()}\n`), stderr).toBe(true);
  });

  it('serves the servers a JSON file lists, under the base path it sets', async () => {
    await launch(['--config', 'test/fixtures/servers.json'], {}, process.cwd(), async (line) => {
      const match = line.match(/^filby-ui listening on (http:\/\/localhost:\d+\/filby), serving Example \(Production\), Example \(Staging\)$/);
      expect(match, line).not.toBeNull();
      expect(await (await fetch(`${match?.[1]}/config.json`)).json()).toEqual({ hooks: { refreshInterval: 60000 }, servers: SERVERS });
      expect(await (await fetch(`${match?.[1]}/production/projections`)).text()).toMatch(/<head>\s*<base href="\/filby\/">/);
    });
  });

  it('serves the servers a JSON file lists at the root, with their paths and headers', async () => {
    await launch(['--config', applications], {}, process.cwd(), async (line) => {
      const match = line.match(/^filby-ui listening on (http:\/\/localhost:\d+), serving Example \(Production\), Example \(Staging\)$/);
      expect(match, line).not.toBeNull();
      const base = match?.[1];
      production.length = 0;
      staging.length = 0;

      expect(await (await fetch(`${base}/config.json`)).json()).toEqual({
        hooks: { refreshInterval: 60000 },
        servers: [
          { id: 'example-production', name: 'Example (Production)', space: 'Example', environment: 'Production', apiUrl: `http://localhost:${ports[0]}/api` },
          { id: 'example-staging', name: 'Example (Staging)', space: 'Example', environment: 'Staging', apiUrl: `http://localhost:${ports[1]}/reference` },
        ],
      });
      expect(await (await fetch(`${base}/servers/example-production/api/echo`)).json()).toMatchObject({ handler: 'projections', path: '/echo' });
      expect(await (await fetch(`${base}/servers/example-production/admin/echo`)).json()).toMatchObject({ handler: 'admin', path: '/echo' });
      expect(await (await fetch(`${base}/servers/example-staging/api/echo`)).json()).toMatchObject({ handler: 'projections', path: '/echo' });
      expect(await (await fetch(`${base}/servers/example-staging/admin/echo`)).json()).toMatchObject({ handler: 'admin', path: '/echo' });

      expect(production.map(({ path, headers }) => [path, headers.authorization])).toEqual([['/api/echo', 'Bearer secret'], ['/admin/echo', 'Bearer secret']]);
      expect(staging.map(({ path, headers }) => [path, headers.authorization])).toEqual([['/reference/echo', undefined], ['/manage/echo', undefined]]);

      const redirect = await fetch(`${base}/servers/example-production/api/projections/Parks/v1`, { redirect: 'manual' });
      expect(redirect.status).toBe(307);
      expect(redirect.headers.get('Location')).toBe('/servers/example-production/api/projections/Parks/v1?fby_change_set_id=3');
    });
  });

  it('takes the path of the file relative to the working directory', async () => {
    await launch(['--config', 'servers.json'], {}, path.resolve('test/fixtures'), async (line) => {
      expect(line).toMatch(/^filby-ui listening on http:\/\/localhost:\d+\/filby, serving Example \(Production\), Example \(Staging\)$/);
    });
    const { code, stderr } = await run(['--config', 'servers.json']);
    expect(code).toBe(1);
    expect(stderr).toMatch(/^Cannot read config 'servers\.json': ENOENT/);
  });

  it('serves the build with assets that resolve from any of its routes', async () => {
    await launch(['--config', applications], {}, os.tmpdir(), async (line) => {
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
      expect(line).toBe(`filby-ui listening on http://localhost:${port}/filby, serving Example (Production), Example (Staging)`);
      expect((await fetch(`http://localhost:${port}/filby/config.json`)).status).toBe(200);
    });
  });

  it('prints the problem and its usage, and does not listen, when PORT is not a port', async () => {
    expect(await run(['--config', 'test/fixtures/servers.json'], { PORT: '65536' })).toEqual({ code: 1, stdout: '', stderr: `PORT must be a whole number from 0 to 65535, and it is '65536'\n${usage()}\n` });
  });

  it('listens on the address that HOST names, and on no other', async () => {
    await launch(['--config', 'test/fixtures/servers.json'], { HOST: '127.0.0.1' }, process.cwd(), async (line) => {
      const match = line.match(/^filby-ui listening on http:\/\/127\.0\.0\.1:(\d+)\/filby, serving Example \(Production\), Example \(Staging\)$/);
      expect(match, line).not.toBeNull();
      expect((await fetch(`http://127.0.0.1:${match?.[1]}/filby/config.json`)).status).toBe(200);
      await expect(fetch(`http://[::1]:${match?.[1]}/filby/config.json`)).rejects.toThrow();
    });
    await launch(['--config', 'test/fixtures/servers.json'], { HOST: '::1' }, process.cwd(), async (line) => {
      expect(line).toMatch(/^filby-ui listening on http:\/\/\[::1\]:\d+\/filby, serving Example \(Production\), Example \(Staging\)$/);
    });
  });

  it('says in one line that it cannot listen, and stops, when the port is in use', async () => {
    const { server, port } = await listen(() => new Response());
    const { code, stdout, stderr } = await run(['--config', 'test/fixtures/servers.json'], { PORT: String(port) });
    await close(server);
    expect({ code, stdout }).toEqual({ code: 1, stdout: '' });
    expect(stderr).toMatch(new RegExp(`^filby-ui cannot listen on localhost:${port}: listen EADDRINUSE: address already in use .*\n$`));
  });

  it('says in one line that it cannot listen, and stops, when HOST is not an address of the machine', async () => {
    const { code, stdout, stderr } = await run(['--config', 'test/fixtures/servers.json'], { HOST: '192.0.2.1' });
    expect({ code, stdout }).toEqual({ code: 1, stdout: '' });
    expect(stderr).toMatch(/^filby-ui cannot listen on 192\.0\.2\.1:0: listen EADDRNOTAVAIL: .*\n$/);
  });

  it.each(['SIGTERM', 'SIGINT'] as const)('stops listening and exits with 0 on %s', async (signal) => {
    const child = spawn(process.execPath, [BIN, '--config', 'test/fixtures/servers.json'], { env: { PATH: process.env.PATH, PORT: '0' }, stdio: ['ignore', 'pipe', 'pipe'] });
    const exited = once(child, 'exit');
    const stderr = collect(child.stderr);
    const port = (await firstLine(child.stdout)).replace(/^.*localhost:(\d+).*$/, '$1');
    expect((await fetch(`http://localhost:${port}/filby/config.json`)).status).toBe(200);
    child.kill(signal);
    expect(await exited).toEqual([0, null]);
    expect(await stderr).toBe('');
    await expect(fetch(`http://localhost:${port}/filby/config.json`)).rejects.toThrow();
  });

  it('uses cotillion in the command alone, and not in what createUi loads', () => {
    expect(fs.readFileSync(BIN, 'utf8')).toContain("from 'cotillion'");
    for (const file of fs.readdirSync('lib')) expect(fs.readFileSync(path.join('lib', file), 'utf8'), file).not.toContain('cotillion');
  });

  it('serves the same servers whatever the variables that used to configure it say', async () => {
    await launch(['--config', 'test/fixtures/servers.json'], REMOVED, process.cwd(), async (line) => {
      const match = line.match(/^filby-ui listening on (http:\/\/localhost:\d+\/filby), serving Example \(Production\), Example \(Staging\)$/);
      expect(match, line).not.toBeNull();
      expect(await (await fetch(`${match?.[1]}/config.json`)).json()).toEqual({ hooks: { refreshInterval: 60000 }, servers: SERVERS });
    });
  });

  it('serves the example application as Park DB (Staging), with its tour, and as Park DB (Production), which receives releases from it, as npm run example:ui starts it', async () => {
    const { scripts } = JSON.parse(fs.readFileSync(path.join(REPOSITORY, 'package.json'), 'utf8'));
    expect(scripts['example:ui']).toMatch(/ node ui\/bin\/filby-ui\.js --config examples\/holiday-park\/filby-ui\.json$/);
    await launch(['--config', 'examples/holiday-park/filby-ui.json'], {}, REPOSITORY, async (line) => {
      const match = line.match(/^filby-ui listening on (http:\/\/localhost:\d+), serving Park DB \(Staging\), Park DB \(Production\)$/);
      expect(match, line).not.toBeNull();
      const example = JSON.parse(fs.readFileSync(path.join(REPOSITORY, 'examples/holiday-park/filby-ui.json'), 'utf8'));
      const [{ environments, drafts }] = example.spaces;
      expect(example.drivers['@filby/in-memory-driver'].migrations).toEqual([{ folder: drafts.migrations }]);
      const server = { id: 'park-db-staging', name: 'Park DB (Staging)', space: 'Park DB', environment: 'Staging', apiUrl: 'http://localhost:3000/api', tour: { steps: environments[0].tour.steps.map(({ environment, ...step }: { environment?: string }) => (environment === 'Production' ? { ...step, server: 'park-db-production' } : step)) }, driver: 'filby-in-memory-driver', drafts: true };
      expect(server.tour.steps.length).toBeGreaterThan(0);
      const production = { id: 'park-db-production', name: 'Park DB (Production)', space: 'Park DB', environment: 'Production', apiUrl: 'http://localhost:3000/api', driver: 'filby-in-memory-driver', upstream: 'park-db-staging' };
      expect(await (await fetch(`${match?.[1]}/config.json`)).json()).toEqual({ hooks: { refreshInterval: 60000 }, servers: [server, production], releases: { refreshInterval: 60000, retryInterval: 10000, retryTimeout: 60000, pageSize: 10 }, workbook: { timezone: 'Europe/London', lockTimezone: false, proposeNow: true, rowLimit: 100000, keepAlive: 120000 } });
    });
  });
});

async function launch(args: string[], env: Record<string, string | undefined>, cwd: string, check: (line: string) => Promise<void>) {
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
