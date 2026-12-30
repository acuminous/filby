import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import type { DriverServer } from '@filby/driver-interface';
import { Access, ChangeListing, interfaceVersion, RefusalReason, SignInMethod } from '@filby/driver-interface';
import type { FactoryOptions } from '../src/index.js';
import { createFilbyDriver } from '../src/index.js';
import { accepted, everyDraftAccess, everyReleaseAccess, ids, page, refused, signIn } from './support.js';

const servers: DriverServer[] = [
  { id: 'production', name: 'Production', source: { branch: 'production' }, upstream: 'staging' },
  { id: 'staging', name: 'Staging', source: { branch: 'main' } },
];

const options: FactoryOptions = {
  name: 'Example Repository',
  users: [
    { userName: 'ada', name: 'Ada Example', password: 'ada-secret' },
    { userName: 'ben', name: 'Ben Example', password: 'ben-secret' },
  ],
  access: {
    nobody: { staging: [Access.READ_CHANGES] },
    users: { ada: { staging: everyDraftAccess, production: everyReleaseAccess }, ben: { staging: everyDraftAccess, production: everyReleaseAccess } },
  },
  seed: {
    changes: [
      { id: 'vat-rates', title: 'Initial VAT rates', comment: '', author: 'ada', approver: 'ben', migrations: [{ namespace: 'default', level: 1, name: '0001.initial-vat-rates.yaml' }], changeTypes: ['MIGRATIONS'], packageVersion: '1.0.0', since: { staging: '2026-11-01T09:00:00.000Z', production: '2026-11-03T09:00:00.000Z' }, releasedBy: { production: { proposer: 'ben', approver: 'ada' } } },
      { id: 'parks', title: 'Parks', comment: '', author: 'ben', migrations: [{ namespace: 'default', level: 2, name: '0002.parks.yaml' }], changeTypes: ['MIGRATIONS'], packageVersion: '1.0.0', since: { staging: '2026-12-01T09:00:00.000Z' } },
    ],
    drafts: [{ id: 'opening-dates', server: 'staging', title: 'Park opening dates', comment: '', author: 'ada', migrations: [], changeTypes: ['CODE'], packageVersion: '1.0.0', preparedAt: '2026-12-10T09:00:00.000Z' }],
  },
};

describe('The factory that Filby UI calls', () => {
  beforeEach(() => {
    mock.method(console, 'warn', () => {});
  });

  afterEach(() => {
    mock.restoreAll();
  });

  it('creates a driver for the servers Filby UI gives it, whatever order they are listed in', async () => {
    const driver = createFilbyDriver({ options, servers });
    assert.equal(driver.interfaceVersion, interfaceVersion);
    assert.deepEqual(await driver.capabilities(), { name: 'Example Repository', signIn: SignInMethod.PASSWORD, mergesOnApproval: false, createsDrafts: true });
    assert.deepEqual(await driver.access({ server: 'staging' }), [Access.READ_CHANGES]);
    assert.deepEqual(await driver.access({ server: 'production' }), []);
  });

  it('knows each server by the identifier Filby UI gives, in its access and in its seed', async () => {
    const driver = createFilbyDriver({ options, servers });
    const session = await signIn(driver, 'ada');
    assert.deepEqual(await driver.access({ session, server: 'production' }), everyReleaseAccess);
    assert.deepEqual(ids(accepted(await driver.listChanges({ session, server: 'staging', listing: ChangeListing.PRESENT, page })).items), ['parks', 'vat-rates']);
    assert.deepEqual(ids(accepted(await driver.listDrafts({ session, server: 'staging', page })).items), ['opening-dates']);
  });

  it('takes the upstream of each server from Filby UI', async () => {
    const driver = createFilbyDriver({ options, servers });
    const session = await signIn(driver, 'ben');
    assert.deepEqual(ids(accepted(await driver.listChanges({ session, server: 'staging', listing: ChangeListing.AVAILABLE, page })).items), []);
    await driver.proposeRelease({ session, server: 'production', upTo: 'parks' });
    assert.deepEqual(ids(accepted(await driver.listReleases({ session, server: 'production', page })).items[0]?.changes ?? []), ['parks']);
  });

  it('takes the branch of each server from its source, and names it after the identifier of the server without one', async () => {
    const driver = createFilbyDriver({ options, servers: [servers[0] as DriverServer, { id: 'staging', name: 'Staging', source: {} }] });
    assert.deepEqual(accepted(await driver.branch({ server: 'production' })), { name: 'production' });
    assert.deepEqual(accepted(await driver.branch({ server: 'staging' })), { name: 'staging' });
    assert.deepEqual(accepted(await createFilbyDriver({ options, servers }).branch({ server: 'staging' })), { name: 'main' });
  });

  it('refuses a request that names a server Filby UI did not give it', async () => {
    const driver = createFilbyDriver({ options, servers });
    const session = await signIn(driver, 'ada');
    refused(await driver.listChanges({ session, server: 'Staging', listing: ChangeListing.PRESENT, page }), RefusalReason.NOT_FOUND);
    refused(await driver.listDrafts({ session, server: 'preview', page }), RefusalReason.NOT_FOUND);
    assert.deepEqual(await driver.access({ session, server: 'preview' }), []);
  });

  it('starts with nothing when the options hold no seed', async () => {
    const { seed, ...unseeded } = options;
    const driver = createFilbyDriver({ options: unseeded, servers });
    assert.deepEqual(accepted(await driver.listChanges({ server: 'staging', listing: ChangeListing.PRESENT, page })), { items: [], more: false });
  });

  it('warns once that it keeps everything in memory', () => {
    createFilbyDriver({ options, servers });
    assert.equal((console.warn as unknown as { mock: { callCount(): number } }).mock.callCount(), 1);
  });

  it('rejects options and a seed that it cannot use, naming what is wrong', () => {
    const create = (given: unknown, to = servers) => () => createFilbyDriver({ options: given as FactoryOptions, servers: to });
    assert.throws(create(undefined), /The configuration of the in-memory driver is not valid: the options must be an object/);
    assert.throws(create({}), /users must be a list/);
    assert.throws(create({ ...options, servers: [{ name: 'staging' }] }), /Filby UI supplies the servers, so the options must not list them/);
    assert.throws(create({ ...options, access: { nobody: { Staging: [Access.READ_CHANGES] } } }), /access\.nobody names Staging, which is not a server/);
    assert.throws(create({ ...options, seed: { drafts: [{ ...options.seed?.drafts?.[0], server: 'production' }] } }), /drafts\[0\]\.server is production, and drafts belong to a server with no upstream/);
    assert.throws(create(options, [servers[1] as DriverServer]), /access\.users\.ada names production, which is not a server/);
    assert.throws(create(options, [servers[0] as DriverServer, { id: 'staging', name: 'Staging', source: { branch: 7 } }]), /servers\[0\]\.branch must be a string that is not blank/);
    assert.throws(create({ ...options, acess: options.access }), /The configuration of the in-memory driver is not valid: the configuration holds acess, which is not one of name, users, servers, migrations, access/);
    assert.throws(create({ ...options, seed: { change: [] } }), /The seed of the in-memory driver is not valid: the seed holds change, which is not one of changes, drafts, releases/);
  });

  it('rejects servers whose upstreams lead back to themselves', () => {
    const { seed, access, ...plain } = options;
    const server = (id: string, upstream: string): DriverServer => ({ id, name: id, source: {}, upstream });
    const create = (to: DriverServer[]) => () => createFilbyDriver({ options: plain, servers: to });
    assert.throws(create([server('staging', 'staging')]), { message: 'The configuration of the in-memory driver is not valid: staging is its own upstream' });
    assert.throws(create([server('production', 'staging'), server('staging', 'production')]), { message: 'The configuration of the in-memory driver is not valid: production is its own upstream, through staging' });
    assert.throws(create([{ id: 'development', name: 'development', source: {}, upstream: 'test' }, server('test', 'staging'), server('staging', 'production'), server('production', 'test')]), { message: 'The configuration of the in-memory driver is not valid: test is its own upstream, through staging and production' });
  });
});
