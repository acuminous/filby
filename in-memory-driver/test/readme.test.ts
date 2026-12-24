import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { Access, ChangeListing, ReleaseState, SignInMethod, SignInStatus } from '@filby/driver-interface';
import { createDriver } from '../src/index.js';
import { accepted, ids, page, quiet } from './support.js';

const readme = readFileSync(new URL('../../README.md', import.meta.url), 'utf8');
const [configuration, seed, releases, ...rest] = [...readme.matchAll(/```json\n([\s\S]*?)```/g)].map((match) => JSON.parse(match[1] as string));

describe('The examples in the README', () => {
  it('are a configuration, a seed and a release', () => {
    assert.deepEqual(rest, []);
    assert.deepEqual(Object.keys(configuration), ['name', 'users', 'servers', 'access']);
    assert.deepEqual(Object.keys(seed), ['changes', 'drafts']);
    assert.deepEqual(Object.keys(releases), ['releases']);
  });

  it('create a driver that behaves as the README says', async () => {
    const driver = createDriver(configuration, { ...seed, ...releases }, quiet);
    assert.deepEqual(await driver.capabilities(), { name: 'In-Memory Repository', signIn: SignInMethod.PASSWORD });
    assert.deepEqual(await driver.access({ server: 'Staging' }), [Access.READ_CHANGES]);
    assert.deepEqual(ids(accepted(await driver.listChanges({ server: 'Production', listing: ChangeListing.AVAILABLE, page })).items), ['parks']);
    const present = accepted(await driver.listChanges({ server: 'Production', listing: ChangeListing.PRESENT, page })).items;
    assert.deepEqual(ids(present), ['vat-rates']);
    assert.deepEqual(present[0]?.release, { proposer: { id: 'ben', name: 'Ben Hughes' }, approver: { id: 'ada', name: 'Ada Okafor' }, approvedAt: '2026-11-04T09:00:00Z' });

    const cy = accepted(await driver.signIn({ method: SignInMethod.PASSWORD, userName: 'cy', password: 'cy' }));
    const ben = accepted(await driver.signIn({ method: SignInMethod.PASSWORD, userName: 'ben', password: 'ben' }));
    if (cy.status !== SignInStatus.SIGNED_IN || ben.status !== SignInStatus.SIGNED_IN) assert.fail('Expected Cy and Ben to be signed in');
    assert.deepEqual(await driver.access({ session: cy.session, server: 'Staging' }), [Access.READ_CHANGES, Access.READ_DRAFTS]);
    assert.deepEqual(await driver.access({ session: cy.session, server: 'Production' }), [Access.READ_CHANGES]);
    assert.deepEqual(ids(accepted(await driver.listDrafts({ session: cy.session, server: 'Staging', page })).items), ['park-opening-dates']);
    assert.equal(accepted(await driver.approveRelease({ session: ben.session, server: 'Production', release: 'parks-to-production' })).state, ReleaseState.APPROVED);
  });

  it('create a driver from the seed without the release', () => {
    createDriver(configuration, seed, quiet);
  });
});
