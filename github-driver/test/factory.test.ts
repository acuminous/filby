import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { DriverFactory, DriverServer } from '@filby/driver-interface';
import { interfaceVersion, SignInMethod } from '@filby/driver-interface';
import { createFilbyDriver } from '../src/index.js';
import { accepted, servers } from './support.js';

const options = { repository: 'example/reference-data', clientId: 'Iv23xxxxxxxxxxxxxxxx' };
const create = createFilbyDriver as DriverFactory<unknown>;

function rejects(given: unknown, to: DriverServer[], message: RegExp) {
  assert.throws(() => create({ options: given, servers: to }), (error: Error) => error.message.startsWith('The configuration of the GitHub driver is not valid: ') && message.test(error.message));
}

describe('The factory that Filby UI calls', () => {
  it('creates a driver that signs in with a code and does not merge as it approves', async () => {
    const driver = create({ options, servers });
    assert.equal(driver.interfaceVersion, interfaceVersion);
    assert.deepEqual(await driver.capabilities(), { name: 'GitHub', signIn: SignInMethod.DEVICE, mergesOnApproval: false });
    assert.deepEqual(accepted(await driver.branch({ server: 'staging' })), { name: 'staging' });
  });

  it('accepts one migrations folder, or several that each have a namespace', () => {
    create({ options: { ...options, migrations: 'db/migrations/' }, servers });
    create({ options: { ...options, migrations: [{ folder: 'migrations' }, { folder: './prices/migrations', namespace: 'prices' }], packageFile: 'services/api/package.json' }, servers });
  });

  it('refuses options that are missing, misspelt or of the wrong kind', () => {
    rejects(undefined, servers, /the options must be an object/);
    rejects({ clientId: options.clientId }, servers, /repository must name a GitHub repository as 'owner\/name'/);
    rejects({ ...options, repository: 'https://github.com/example/reference-data' }, servers, /repository must name/);
    rejects({ repository: options.repository }, servers, /clientId must be the client id of your GitHub App/);
    rejects({ ...options, branch: 'main' }, servers, /the options hold 'branch', which the driver does not read/);
    for (const requestTimeout of ['soon', '0s', '-5s', 30, '']) rejects({ ...options, requestTimeout }, servers, /requestTimeout must be a positive duration, such as '30s'/);
    rejects({ ...options, migrations: [] }, servers, /migrations must be a folder, or a list of folders/);
    rejects({ ...options, migrations: '../elsewhere' }, servers, /must be a path within the repository/);
    rejects({ ...options, migrations: [{ folder: 'a' }, { folder: 'b' }] }, servers, /two migrations folders have the namespace 'default'/);
    rejects({ ...options, migrations: [{ folder: 'a' }, { folder: 'a/b', namespace: 'b' }] }, servers, /is listed twice, or is inside another/);
    rejects({ ...options, migrations: [{ namespace: 'a' }] }, servers, /the folder of each entry of migrations must be a path/);
    rejects({ ...options, packageFile: 7 }, servers, /packageFile must be a path/);
  });

  it('accepts the host of a GitHub Enterprise installation, and refuses an address or anything else that is not a host name', () => {
    create({ options: { ...options, host: 'github.example.com' }, servers });
    create({ options: { ...options, host: ' GitHub.Example.com:8443 ' }, servers });
    create({ options: { ...options, host: 'octocorp.ghe.com' }, servers });
    for (const host of ['https://github.example.com', 'github.example.com/api/v3', 'github.example.com/', '', 7, 'git hub.example.com', '.example.com']) rejects({ ...options, host }, servers, /host must be the host name of your GitHub installation/);
  });

  it('refuses anything that looks like a secret', () => {
    for (const key of ['clientSecret', 'token', 'privateKey', 'password']) rejects({ ...options, [key]: 'x' }, servers, new RegExp(`the options hold '${key}'\\. A secret must not be given in a configuration file`));
  });

  it('refuses servers that give no branch, share a branch or do not form one pipeline', () => {
    const [first, second] = servers as [DriverServer, DriverServer];
    rejects(options, [], /no server names the driver/);
    rejects(options, [{ ...first, source: {} }, second], /the source of the server 'Development' must give its branch/);
    rejects(options, [{ ...first, source: { branch: 'development', repository: 'example/other' } }, second], /the source of the server 'Development' holds 'repository'/);
    rejects(options, [first, { ...second, source: { branch: 'development' } }], /two servers have the branch 'development'/);
    rejects(options, [first, { id: 'other', name: 'Other', source: { branch: 'other' } }], /2 servers have no upstream/);
  });
});
