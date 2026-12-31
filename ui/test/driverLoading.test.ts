import { spawn } from 'node:child_process';
import { once } from 'node:events';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { interfaceVersion } from '@filby/driver-interface';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { load, usage } from '../lib/config.js';
import { createUi } from '../lib/index.js';
import { compareVersions } from '../src/versions';

const BIN = path.resolve('bin/filby-ui.js');
const DIST = path.resolve('test/fixtures/dist');

const DRIVER = `
export function createFilbyDriver({ options, servers }) {
  const user = { id: 'ada', name: servers.map(({ id, upstream }) => id + '<' + (upstream ?? '')).join(' ') };
  return {
    interfaceVersion: options.version,
    capabilities: async () => ({ name: options.name, signIn: 'PASSWORD' }),
    signIn: async () => ({ ok: true, value: { status: 'SIGNED_IN', session: 'session-1', user } }),
    whoAmI: async ({ session }) => (session === 'session-1' ? { ok: true, value: user } : { ok: false, refusal: { reason: 'NOT_SIGNED_IN', message: 'Nobody is signed in' } }),
  };
}
`;

const ENV_DRIVER = `
const name = process.env.EXAMPLE_SYSTEM_NAME;

export function createFilbyDriver({ options }) {
  return { interfaceVersion: options.version, capabilities: async () => ({ name, signIn: 'PASSWORD' }) };
}
`;

describe('loading drivers', () => {
  let directory: string;

  function install(name: string, files: Record<string, string>) {
    const home = path.join(directory, 'node_modules', name);
    fs.mkdirSync(home, { recursive: true });
    for (const [file, content] of Object.entries(files)) fs.writeFileSync(path.join(home, file), content);
  }

  function configuration(file: string, driver: string, options: unknown = { name: 'Example Repository', version: interfaceVersion }) {
    const environments = [
      { name: 'Staging', url: 'https://staging.example.com', branch: 'main' },
      { name: 'Production', url: 'https://filby.example.com', branch: 'production' },
    ];
    const spaces = [{ name: 'Parks', source: { driver }, environments }];
    const location = path.join(directory, file);
    fs.writeFileSync(location, JSON.stringify({ spaces, ...(options !== null && { drivers: { [driver]: options } }) }));
    return location;
  }

  beforeAll(() => {
    directory = fs.mkdtempSync(path.join(fs.realpathSync(os.tmpdir()), 'filby-ui-drivers-'));
    const manifest = (name: string) => JSON.stringify({ name, version: '1.0.0', type: 'module', main: 'index.js' });
    install('@example/repository-driver', { 'package.json': manifest('@example/repository-driver'), 'index.js': DRIVER });
    install('not-a-driver', { 'package.json': manifest('not-a-driver'), 'index.js': 'export const createDriver = () => ({});\n' });
    install('unbuilt-driver', { 'package.json': JSON.stringify({ name: 'unbuilt-driver', version: '1.0.0', type: 'module', main: 'dist/index.js' }) });
    install('import-only-driver', { 'package.json': JSON.stringify({ name: 'import-only-driver', version: '1.0.0', type: 'module', exports: { '.': { types: './index.d.ts', import: './index.js' } } }), 'index.js': DRIVER });
    install('closed-driver', { 'package.json': JSON.stringify({ name: 'closed-driver', version: '1.0.0', type: 'module', exports: { './internal': './index.js' } }), 'index.js': DRIVER });
    install('env-driver', { 'package.json': manifest('env-driver'), 'index.js': ENV_DRIVER });
    install('broken-driver', { 'package.json': manifest('broken-driver'), 'index.js': "import 'a-package-it-needs';\n" });
  });

  afterAll(() => {
    fs.rmSync(directory, { recursive: true });
  });

  describe('config', () => {
    it('imports the package that a source names, from beside the file, and pairs its factory with the options the file gives', async () => {
      const options = await load(configuration('named.json', '@example/repository-driver'));
      expect(Object.keys(options.drivers)).toEqual(['@example/repository-driver']);
      expect(options.drivers['@example/repository-driver'].options).toEqual({ name: 'Example Repository', version: interfaceVersion });
      const ui = createUi({ ...options, dist: DIST });
      expect(await (await ui.fetch(new Request('http://ui.test/drivers/example-repository-driver/capabilities'))).json()).toEqual({ name: 'Example Repository', signIn: 'PASSWORD' });
      expect(await (await ui.fetch(new Request('http://ui.test/config.json'))).json()).toMatchObject({ servers: [{ id: 'parks-staging', driver: 'example-repository-driver' }, { id: 'parks-production', driver: 'example-repository-driver', upstream: 'parks-staging' }] });
    });

    it('imports a package that is installed beside Filby UI and not beside the file', async () => {
      const options = await load(configuration('beside.json', '@filby/in-memory-driver', { users: [] }));
      expect(options.drivers['@filby/in-memory-driver']).toEqual({ factory: expect.any(Function), options: { users: [] } });
      expect(options.drivers['@filby/in-memory-driver'].factory.name).toBe('createFilbyDriver');
    });

    it('imports a package beside the file that offers its entry to import alone', async () => {
      const options = await load(configuration('import-only.json', 'import-only-driver'));
      expect(options.drivers['import-only-driver'].factory.name).toBe('createFilbyDriver');
    });

    it('gives a driver with no options an empty object', async () => {
      const options = await load(configuration('bare.json', '@example/repository-driver', null));
      expect(options.drivers['@example/repository-driver'].options).toEqual({});
    });

    it('stops with the commands that install a package that is missing', async () => {
      const location = configuration('missing.json', '@example/missing-driver');
      await expect(load(location)).rejects.toThrow(`The driver '@example/missing-driver' is not installed. Install it beside Filby UI with 'npm install @example/missing-driver', or add it when starting with npx: npx -p @filby/ui -p @example/missing-driver filby-ui --config ${location}`);
    });

    it('stops with the cause when a package is installed and cannot be loaded', async () => {
      await expect(load(configuration('unbuilt.json', 'unbuilt-driver'))).rejects.toThrow(/^The driver 'unbuilt-driver' could not be loaded: Cannot find module '.*unbuilt-driver.dist.index\.js'/);
      await expect(load(configuration('closed.json', 'closed-driver'))).rejects.toThrow("The driver 'closed-driver' could not be loaded: The package 'closed-driver' exports nothing that can be imported");
      await expect(load(configuration('broken.json', 'broken-driver'))).rejects.toThrow(/^The driver 'broken-driver' could not be loaded: Cannot find package 'a-package-it-needs'/);
    });

    it('stops when a package does not export the factory', async () => {
      await expect(load(configuration('other.json', 'not-a-driver'))).rejects.toThrow("The package 'not-a-driver' does not export createFilbyDriver, so it cannot be loaded as a driver");
    });
  });

  describe('the holiday park example', () => {
    const example = path.resolve('../examples/holiday-park/filby-ui.json');
    const migrations = fs.readdirSync(path.resolve('../examples/migrations')).filter((file) => file.endsWith('.yaml'));

    async function ui() {
      const warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const made = createUi({ ...(await load(example)), dist: DIST });
      expect(warned).toHaveBeenCalledTimes(1);
      warned.mockRestore();
      return made;
    }

    it('lets a visitor read the changes of Park DB (Staging), and signs in each of its users with full access to drafts', async () => {
      const made = await ui();
      expect(await (await made.fetch(new Request('http://ui.test/drivers/filby-in-memory-driver/capabilities'))).json()).toEqual({ name: 'In-Memory Stub', signIn: 'PASSWORD' });
      expect(await (await made.fetch(new Request('http://ui.test/servers/park-db-staging/access'))).json()).toEqual(['READ_CHANGES']);
      for (const userName of ['rose', 'donna', 'sarah']) {
        const response = await made.fetch(new Request('http://ui.test/drivers/filby-in-memory-driver/sign-in', { method: 'POST', headers: { 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json' }, body: JSON.stringify({ userName, password: userName }) }));
        expect(await response.json()).toMatchObject({ ok: true, value: { status: 'SIGNED_IN', user: { id: userName } } });
        const Cookie = (response.headers.get('Set-Cookie') ?? '').split('; ')[0] as string;
        expect(await (await made.fetch(new Request('http://ui.test/servers/park-db-staging/access', { headers: { Cookie } }))).json()).toEqual(['READ_CHANGES', 'READ_DRAFTS', 'CREATE_DRAFT', 'UPDATE_DRAFT', 'PROPOSE_DRAFT', 'APPROVE_DRAFT', 'MERGE_DRAFT', 'WITHDRAW_DRAFT']);
      }
    });

    it('names each migration of the example once, by its namespace, level and file name, in the order the files were added', () => {
      const { seed } = JSON.parse(fs.readFileSync(example, 'utf8')).drivers['@filby/in-memory-driver'];
      const named = [...seed.changes, ...seed.drafts].flatMap((each: { migrations: { namespace: string; level: number; name: string; link: string }[] }) => each.migrations);
      expect(named.map(({ name }: { name: string }) => name)).toEqual(migrations);
      for (const { namespace, level, name, link } of named) {
        expect(namespace).toBe('default');
        expect(level).toBe(Number(name.slice(0, 4)));
        expect(link).toBe(`https://github.com/acuminous/filby/blob/main/examples/migrations/${name}`);
      }
      expect(fs.existsSync(path.resolve('../examples/migrations/.marvrc'))).toBe(false);
      expect(seed.drafts.map(({ id, proposer }: { id: string; proposer?: string }) => [id, proposer])).toEqual([['log-failed-webhooks', 'sarah'], ['health-check-timeout', undefined]]);
    });

    it('has every migration of the example on the branch of Park DB (Staging), which is staging, and none in a draft', async () => {
      const made = await ui();
      expect(await (await made.fetch(new Request('http://ui.test/servers/park-db-staging/branches'))).json()).toEqual({ ok: true, value: { branch: 'staging' } });
      const { items: value } = (await (await made.fetch(new Request('http://ui.test/servers/park-db-staging/changes?size=100'))).json()).value;
      expect(value.flatMap((change: { migrations: { name: string }[] }) => change.migrations.map(({ name }) => name)).reverse()).toEqual(migrations);
      expect(value.filter((change: { migrations: unknown[] }) => change.migrations.length === 0).map(({ title }: { title: string }) => title)).toEqual(['Shorten the webhook timeout', 'Add examples to the OpenAPI document', 'Retry failed webhooks for longer']);
    });

    it('has a second server, Park DB (Production), which receives releases from Park DB (Staging) and has every migration on its branch', async () => {
      const made = await ui();
      const read = async (route: string) => (await made.fetch(new Request(`http://ui.test/servers/park-db-production/${route}`))).json();
      expect(await read('branches')).toEqual({ ok: true, value: { branch: 'production', upstream: 'staging' } });
      expect(await read('access')).toEqual(['READ_CHANGES']);
      const { items } = (await read('changes?size=100')).value;
      expect(items.flatMap((change: { migrations: { name: string }[] }) => change.migrations.map(({ name }) => name)).reverse()).toEqual(migrations);
      expect(items.every((change: { release?: unknown }) => change.release !== undefined)).toBe(true);
    });

    it('has two changes in a release awaiting approval on Park DB (Production) that add no migrations, because both servers are the one service and report the same migrations', async () => {
      const made = await ui();
      const { items } = (await (await made.fetch(new Request('http://ui.test/servers/park-db-production/available'))).json()).value;
      expect(items.map(({ title, migrations }: { title: string; migrations: unknown[] }) => [title, migrations.length])).toEqual([
        ['Shorten the webhook timeout', 0],
        ['Add examples to the OpenAPI document', 0],
      ]);
      const { proposal } = (await (await made.fetch(new Request('http://ui.test/servers/park-db-production/proposal'))).json()).value;
      expect([proposal.changes, proposal.proposer.name, proposal.approvals]).toEqual([['webhook-timeout', 'openapi-examples'], 'Donna Noble', []]);
      const [{ name: space, environments }] = JSON.parse(fs.readFileSync(example, 'utf8')).spaces;
      expect(environments.map(({ name, url }: { name: string; url: string }) => [space, name, url])).toEqual([
        ['Park DB', 'Staging', 'http://localhost:3000'],
        ['Park DB', 'Production', 'http://localhost:3000'],
      ]);
    });

    it('gives every change a package version that the example application has reached, so each has a tag and none is awaiting its code', async () => {
      const made = await ui();
      const { version: running } = JSON.parse(fs.readFileSync(path.resolve('../examples/holiday-park/package.json'), 'utf8'));
      const { items } = (await (await made.fetch(new Request('http://ui.test/servers/park-db-staging/changes?size=100'))).json()).value;
      const asked = items.map(({ id }: { id: string }) => `change=${encodeURIComponent(id)}`);
      const blocks = await Promise.all([asked.slice(0, 10), asked.slice(10)].map(async (block) => (await made.fetch(new Request(`http://ui.test/servers/park-db-staging/package-versions?${block.join('&')}`))).json()));
      const read = blocks.flatMap(({ value }) => value.items) as { id: string; version: string | null }[];
      expect(read).toHaveLength(17);
      expect(read.filter(({ version }) => version === null)).toEqual([]);
      expect(read.filter(({ version }) => compareVersions(version as string, running) > 0)).toEqual([]);
      expect(read[0]?.version).toBe(running);
    });

    it('lets each user of the example propose, approve, merge and withdraw a release to Park DB (Production), and shows them its drafts on Park DB (Staging)', async () => {
      const made = await ui();
      const response = await made.fetch(new Request('http://ui.test/drivers/filby-in-memory-driver/sign-in', { method: 'POST', headers: { 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json' }, body: JSON.stringify({ userName: 'donna', password: 'donna' }) }));
      const Cookie = (response.headers.get('Set-Cookie') ?? '').split('; ')[0] as string;
      const read = async (route: string) => (await made.fetch(new Request(`http://ui.test/servers/${route}`, { headers: { Cookie } }))).json();
      expect(await read('park-db-production/access')).toEqual(['READ_CHANGES', 'PROPOSE_RELEASE', 'APPROVE_RELEASE', 'MERGE_RELEASE', 'WITHDRAW_RELEASE']);
      expect(await read('park-db-production/waiting')).toEqual({ ok: true, value: { toPropose: false, toApprove: false, toMerge: false } });
      expect((await read('park-db-staging/drafts')).value.items.map(({ title, state }: { title: string; state: string }) => [title, state])).toEqual([
        ['Time out the health check', 'DRAFT'],
        ['Log the response of a failed webhook', 'PROPOSED'],
      ]);
      expect(await read('park-db-staging/waiting')).toEqual({ ok: true, value: { toPropose: true, toApprove: true, toMerge: false } });
    });

    it('starts with a release to Park DB (Production) that another user may approve and not the user who proposed it, who may merge it', async () => {
      const made = await ui();
      const as = async (userName: string) => {
        const response = await made.fetch(new Request('http://ui.test/drivers/filby-in-memory-driver/sign-in', { method: 'POST', headers: { 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json' }, body: JSON.stringify({ userName, password: userName }) }));
        const Cookie = (response.headers.get('Set-Cookie') ?? '').split('; ')[0] as string;
        return async (route: string, body?: unknown) => (await made.fetch(new Request(`http://ui.test/servers/park-db-production/${route}`, { ...(body !== undefined && { method: 'POST', body: JSON.stringify(body) }), headers: { Cookie, 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json' } }))).json();
      };
      const [rose, donna] = [await as('rose'), await as('donna')];
      const { proposal } = (await donna('proposal')).value;
      expect([proposal.changes, proposal.hints]).toEqual([['webhook-timeout', 'openapi-examples'], { mayApprove: false, mayMerge: false }]);
      expect((await donna('approve-release', { release: proposal.id })).refusal.reason).toBe('NOT_PERMITTED');
      expect((await rose('proposal')).value.proposal.hints).toEqual({ mayApprove: true, mayMerge: false });
      expect(await rose('approve-release', { release: proposal.id })).toEqual({ ok: true, value: {} });
      expect((await rose('changes?size=1')).value.items[0].title).not.toBe('Shorten the webhook timeout');
      expect((await donna('proposal')).value.proposal.hints).toEqual({ mayApprove: false, mayMerge: true });
      expect(await donna('merge-release', { release: proposal.id })).toEqual({ ok: true, value: {} });
      expect((await rose('changes?size=2')).value.items.map(({ title, release }: { title: string; release: { proposer: { name: string }; approvals: { approver: { name: string } }[] } }) => [title, release.proposer.name, ...release.approvals.map(({ approver }) => approver.name)])).toEqual([
        ['Shorten the webhook timeout', 'Donna Noble', 'Rose Tyler'],
        ['Add examples to the OpenAPI document', 'Donna Noble', 'Rose Tyler'],
      ]);
    });
  });

  describe('bin', () => {
    it('serves the UI with the driver a file names, and signs a user in', async () => {
      const child = spawn(process.execPath, [BIN, '--config', configuration('served.json', '@example/repository-driver')], { env: { PATH: process.env.PATH, PORT: '0' }, stdio: ['ignore', 'pipe', 'inherit'] });
      const exited = once(child, 'exit');
      try {
        const line = await firstLine(child.stdout);
        const match = line.match(/^filby-ui listening on (http:\/\/localhost:\d+), serving Parks \(Staging\), Parks \(Production\)$/);
        expect(match, line).not.toBeNull();
        const base = match?.[1] as string;
        const response = await fetch(`${base}/drivers/example-repository-driver/sign-in`, { method: 'POST', headers: { Origin: base, 'Content-Type': 'application/json' }, body: JSON.stringify({ userName: 'ada', password: 'secret' }) });
        expect(await response.json()).toEqual({ ok: true, value: { status: 'SIGNED_IN', user: { id: 'ada', name: 'parks-staging< parks-production<parks-staging' } } });
        const cookie = (response.headers.get('Set-Cookie') ?? '').split('; ')[0] as string;
        expect(cookie).toBe('filby-ui-session-example-repository-driver=session-1');
        expect(await (await fetch(`${base}/drivers/example-repository-driver/user`, { headers: { Cookie: cookie } })).json()).toMatchObject({ ok: true, value: { id: 'ada' } });
      } finally {
        child.kill();
        await exited;
      }
    });

    it('loads the variables of the file that --env names before it imports a driver', async () => {
      const env = path.join(directory, 'driver.env');
      fs.writeFileSync(env, 'EXAMPLE_SYSTEM_NAME=Example Repository\n');
      const child = spawn(process.execPath, [BIN, '--config', configuration('env.json', 'env-driver', { version: interfaceVersion }), '--env', env], { env: { PATH: process.env.PATH, PORT: '0' }, stdio: ['ignore', 'pipe', 'inherit'] });
      const exited = once(child, 'exit');
      try {
        const base = (await firstLine(child.stdout)).replace(/^.*(http:\/\/localhost:\d+).*$/, '$1');
        expect(await (await fetch(`${base}/drivers/env-driver/capabilities`)).json()).toEqual({ name: 'Example Repository', signIn: 'PASSWORD' });
      } finally {
        child.kill();
        await exited;
      }
    });

    it('prints the problem and its usage, and does not listen, when a driver is not installed', async () => {
      const location = configuration('absent.json', '@example/missing-driver');
      const { code, stdout, stderr } = await run(['--config', location]);
      expect(code).toBe(1);
      expect(stdout).toBe('');
      expect(stderr).toBe(`The driver '@example/missing-driver' is not installed. Install it beside Filby UI with 'npm install @example/missing-driver', or add it when starting with npx: npx -p @filby/ui -p @example/missing-driver filby-ui --config ${location}\n${usage()}\n`);
    });

    it('prints the problem and its usage, and does not listen, when a driver was built against another version of the interface', async () => {
      const { code, stdout, stderr } = await run(['--config', configuration('old.json', '@example/repository-driver', { name: 'Example Repository', version: '99.0.0' })]);
      expect(code).toBe(1);
      expect(stdout).toBe('');
      expect(stderr).toBe(`The driver '@example/repository-driver' was built against version 99.0.0 of @filby/driver-interface, which is not compatible with version ${interfaceVersion} that Filby UI uses\n${usage()}\n`);
    });

    it('prints the problem and its usage, and does not listen, when a space has drafts and its driver cannot create them', async () => {
      const { spaces, drivers } = JSON.parse(fs.readFileSync(configuration('reading.json', '@example/repository-driver'), 'utf8'));
      const location = path.join(directory, 'drafted.json');
      fs.writeFileSync(location, JSON.stringify({ spaces: [{ ...spaces[0], name: 'Park DB', drafts: { migrations: 'migrations' } }], drivers, drafting: { timezone: 'Europe/London' } }));
      expect(await run(['--config', location])).toEqual({ code: 1, stdout: '', stderr: `The space 'Park DB' has drafts, and the driver '@example/repository-driver' cannot create them\n${usage()}\n` });
    });
  });
});

async function run(args: string[]) {
  const child = spawn(process.execPath, [BIN, ...args], { env: { PATH: process.env.PATH, PORT: '0' }, stdio: ['ignore', 'pipe', 'pipe'] });
  const [stdout, stderr, [code]] = await Promise.all([collect(child.stdout), collect(child.stderr), once(child, 'exit')]);
  return { code, stdout, stderr };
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
