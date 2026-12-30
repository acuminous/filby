import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, it, mock } from 'node:test';
import type { DriverServer } from '@filby/driver-interface';
import { Access, ChangeListing, ReleaseState, SignInMethod, SignInStatus } from '@filby/driver-interface';
import { createFilbyDriver } from '../src/index.js';
import { accepted, ids, page } from './support.js';

const reference = readFileSync(new URL('../../REFERENCE.md', import.meta.url), 'utf8');
const [file, releases, ...rest] = [...reference.matchAll(/```json\n([\s\S]*?)```/g)].map((match) => JSON.parse(match[1] as string));
const { seed, ...options } = file.drivers['@filby/in-memory-driver'];
const servers: DriverServer[] = [
  { id: 'park-db-staging', name: 'Park DB (Staging)', source: {} },
  { id: 'park-db-production', name: 'Park DB (Production)', source: {}, upstream: 'park-db-staging' },
];

describe('The examples in the In-Memory Driver reference', () => {
  beforeEach(() => {
    mock.method(console, 'warn', () => {});
  });

  afterEach(() => {
    mock.restoreAll();
  });

  it('are a Filby UI configuration with a seed and an optional release', () => {
    assert.deepEqual(rest, []);
    assert.deepEqual(Object.keys(file), ['servers', 'drivers']);
    assert.deepEqual(file.servers, [
      { name: 'Park DB', environment: 'Staging', url: 'http://localhost:3000', source: { driver: '@filby/in-memory-driver' } },
      { name: 'Park DB', environment: 'Production', url: 'http://localhost:3001', source: { driver: '@filby/in-memory-driver' }, upstream: 'Staging' },
    ]);
    assert.deepEqual(Object.keys(options), ['name', 'users', 'access']);
    assert.deepEqual(Object.keys(seed), ['changes', 'drafts']);
    assert.deepEqual(Object.keys(releases), ['releases']);
  });

  it('give Sarah read-only access and let Donna approve the release', async () => {
    const driver = createFilbyDriver({ options: { ...options, seed: { ...seed, ...releases } }, servers });
    assert.deepEqual(await driver.capabilities(), { name: 'In-Memory Stub', signIn: SignInMethod.PASSWORD, mergesOnApproval: false, createsDrafts: true });
    assert.deepEqual(await driver.access({ server: 'park-db-staging' }), [Access.READ_CHANGES]);
    assert.deepEqual(ids(accepted(await driver.listChanges({ server: 'park-db-production', listing: ChangeListing.AVAILABLE, page })).items), ['parks']);
    const present = accepted(await driver.listChanges({ server: 'park-db-production', listing: ChangeListing.PRESENT, page })).items;
    assert.deepEqual(ids(present), ['vat-rates']);
    assert.deepEqual(present[0]?.release, { proposer: { id: 'donna', name: 'Donna Noble' }, proposedAt: '2026-11-04T09:00:00Z', approvals: [{ approver: { id: 'rose', name: 'Rose Tyler' }, approvedAt: '2026-11-04T09:00:00Z' }], merger: { id: 'rose', name: 'Rose Tyler' } });

    const sarah = accepted(await driver.signIn({ method: SignInMethod.PASSWORD, userName: 'sarah', password: 'sarah' }));
    const donna = accepted(await driver.signIn({ method: SignInMethod.PASSWORD, userName: 'donna', password: 'donna' }));
    if (sarah.status !== SignInStatus.SIGNED_IN || donna.status !== SignInStatus.SIGNED_IN) assert.fail('Expected Sarah and Donna to be signed in');
    assert.deepEqual(await driver.access({ session: sarah.session, server: 'park-db-staging' }), [Access.READ_CHANGES, Access.READ_DRAFTS]);
    assert.deepEqual(await driver.access({ session: sarah.session, server: 'park-db-production' }), [Access.READ_CHANGES]);
    assert.deepEqual(ids(accepted(await driver.listDrafts({ session: sarah.session, server: 'park-db-staging', page })).items), ['park-opening-dates']);
    assert.equal(accepted(await driver.approveRelease({ session: donna.session, server: 'park-db-production', release: 'parks-to-production' })).state, ReleaseState.APPROVED);
  });

  it('make Parks available to Production before anyone proposes a release', async () => {
    const driver = createFilbyDriver({ options: file.drivers['@filby/in-memory-driver'], servers });
    const server = 'park-db-production';
    assert.deepEqual(ids(accepted(await driver.listChanges({ server, listing: ChangeListing.AVAILABLE, page })).items), ['parks']);
    assert.deepEqual(accepted(await driver.listReleases({ server, page })).items, []);
  });
});
