import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import type { DriverServer } from '@filby/driver-interface';
import { Access, ChangeListing, ReleaseState, SignInMethod, SignInStatus } from '@filby/driver-interface';
import { createFilbyDriver } from '../src/index.js';
import { accepted, ids, page } from './support.js';

const readme = readFileSync(new URL('../../README.md', import.meta.url), 'utf8');
const [file, seed, releases, ...rest] = [...readme.matchAll(/```json\n([\s\S]*?)```/g)].map((match) => JSON.parse(match[1] as string));
const options = file.drivers['@filby/in-memory-driver'];
const servers: DriverServer[] = [
  { id: 'staging', name: 'Staging', source: {} },
  { id: 'production', name: 'Production', source: {}, upstream: 'staging' },
];

describe('The examples in the README', () => {
  beforeEach(() => {
    mock.method(console, 'warn', () => {});
  });

  afterEach(() => {
    mock.restoreAll();
  });

  it('are a configuration file for Filby UI, a seed and a release', () => {
    assert.deepEqual(rest, []);
    assert.deepEqual(Object.keys(file), ['servers', 'drivers']);
    assert.deepEqual(file.servers, [
      { name: 'Staging', url: 'http://localhost:3000', source: { driver: '@filby/in-memory-driver' } },
      { name: 'Production', url: 'http://localhost:3001', source: { driver: '@filby/in-memory-driver' }, release: { from: 'Staging' } },
    ]);
    assert.deepEqual(Object.keys(options), ['name', 'users', 'access']);
    assert.deepEqual(Object.keys(seed), ['changes', 'drafts']);
    assert.deepEqual(Object.keys(releases), ['releases']);
  });

  it('create a driver that behaves as the README says', async () => {
    const driver = createFilbyDriver({ options: { ...options, seed: { ...seed, ...releases } }, servers });
    assert.deepEqual(await driver.capabilities(), { name: 'In-Memory Stub', signIn: SignInMethod.PASSWORD, mergesOnApproval: false });
    assert.deepEqual(await driver.access({ server: 'staging' }), [Access.READ_CHANGES]);
    assert.deepEqual(ids(accepted(await driver.listChanges({ server: 'production', listing: ChangeListing.AVAILABLE, page })).items), ['parks']);
    const present = accepted(await driver.listChanges({ server: 'production', listing: ChangeListing.PRESENT, page })).items;
    assert.deepEqual(ids(present), ['vat-rates']);
    assert.deepEqual(present[0]?.release, { proposer: { id: 'ben', name: 'Ben Hughes' }, proposedAt: '2026-11-04T09:00:00Z', approvals: [{ approver: { id: 'ada', name: 'Ada Okafor' }, approvedAt: '2026-11-04T09:00:00Z' }], merger: { id: 'ada', name: 'Ada Okafor' } });

    const cy = accepted(await driver.signIn({ method: SignInMethod.PASSWORD, userName: 'cy', password: 'cy' }));
    const ben = accepted(await driver.signIn({ method: SignInMethod.PASSWORD, userName: 'ben', password: 'ben' }));
    if (cy.status !== SignInStatus.SIGNED_IN || ben.status !== SignInStatus.SIGNED_IN) assert.fail('Expected Cy and Ben to be signed in');
    assert.deepEqual(await driver.access({ session: cy.session, server: 'staging' }), [Access.READ_CHANGES, Access.READ_DRAFTS]);
    assert.deepEqual(await driver.access({ session: cy.session, server: 'production' }), [Access.READ_CHANGES]);
    assert.deepEqual(ids(accepted(await driver.listDrafts({ session: cy.session, server: 'staging', page })).items), ['park-opening-dates']);
    assert.equal(accepted(await driver.approveRelease({ session: ben.session, server: 'production', release: 'parks-to-production' })).state, ReleaseState.APPROVED);
  });

  it('create a driver from the seed without the release', () => {
    createFilbyDriver({ options: { ...options, seed }, servers });
  });
});
