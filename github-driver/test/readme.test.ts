import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import type { DriverServer } from '@filby/driver-interface';
import { SignInMethod } from '@filby/driver-interface';
import { createFilbyDriver } from '../src/index.js';
import { accepted } from './support.js';

const readme = readFileSync(new URL('../../README.md', import.meta.url), 'utf8');
const [file, folders, enterprise, ...rest] = [...readme.matchAll(/```json\n([\s\S]*?)```/g)].map((match) => JSON.parse(match[1] as string));

function serversOf(configured: { name: string; environment: string; source: { driver: string; branch: string }; upstream?: string }[]): DriverServer[] {
  return configured.map(({ name, environment, source: { driver, ...source }, upstream }) => ({ id: environment.toLowerCase(), name: `${name} (${environment})`, source, ...(upstream && { upstream: upstream.toLowerCase() }) }));
}

describe('The examples in the README', () => {
  it('show the Filby UI configuration, multiple migration folders and a GitHub Enterprise host', () => {
    assert.deepEqual(rest, []);
    assert.deepEqual(Object.keys(file), ['servers', 'drivers']);
    assert.deepEqual(Object.keys(file.drivers), ['@filby/github-driver']);
    assert.deepEqual(Object.keys(folders), ['repository', 'clientId', 'migrations', 'packageFile']);
    assert.deepEqual(enterprise.drivers['@filby/github-driver'], { ...file.drivers['@filby/github-driver'], host: 'github.example.com' });
    for (const server of file.servers) assert.equal(server.source.driver, '@filby/github-driver');
  });

  it('create a driver for the pipeline the README describes', async () => {
    const servers = serversOf(file.servers);
    for (const options of [file.drivers['@filby/github-driver'], folders, enterprise.drivers['@filby/github-driver']]) {
      const driver = createFilbyDriver({ options, servers });
      assert.deepEqual(await driver.capabilities(), { name: 'GitHub', signIn: SignInMethod.DEVICE, mergesOnApproval: false });
      assert.deepEqual(
        await Promise.all(servers.map(async ({ id }) => accepted(await driver.branch({ server: id })).name)),
        ['main', 'staging', 'production'],
      );
      assert.deepEqual(await driver.access({ server: 'development' }), []);
    }
  });

  it('use a placeholder for the client id', () => {
    assert.deepEqual([...new Set(readme.match(/Iv23\w+/g))], ['Iv23xxxxxxxxxxxxxxxx']);
  });

  it('name every option the driver reads', () => {
    for (const option of ['repository', 'clientId', 'host', 'migrations', 'packageFile']) assert.match(readme, new RegExp(`\\| ${option} \\|`));
  });

  it('allow squash for drafts and require merge commits on the branches that receive releases', () => {
    for (const { environment, source, upstream } of file.servers) {
      const method = upstream ? 'Merge only' : 'Allow Squash for drafts';
      assert.ok(readme.includes(`| ${environment} | ${source.branch} | ${method} |`));
    }
  });
});
