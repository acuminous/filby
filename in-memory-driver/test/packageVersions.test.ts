import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Access, ChangeListing, RefusalReason } from '@filby/driver-interface';
import { createFixture } from '../src/fixture.js';
import { createDriver } from '../src/index.js';
import { accepted, configured, everyDraftAccess, everyReleaseAccess, everything, page, quiet, refused, roles, seeded, signIn, unversioned } from './support.js';

const all = { Staging: everyDraftAccess, Production: everyReleaseAccess };
const configuration = configured({ nobody: { Staging: [Access.READ_CHANGES] }, users: { ada: all, ben: all } });

function reading(driver: ReturnType<typeof createDriver>) {
  const read = driver.getPackageVersion?.bind(driver);
  if (!read) assert.fail('Expected the driver to read package versions');
  return read;
}

describe('The package version of a change', () => {
  it('is one of the things the driver says it reads', async () => {
    const driver = createDriver(configuration, seeded(), quiet);
    assert.equal((await driver.capabilities()).packageVersions, true);
    assert.equal(typeof driver.getPackageVersion, 'function');
  });

  it('is the one the seed gives, on a server that has the change', async () => {
    const driver = createDriver(configuration, seeded(), quiet);
    const read = reading(driver);
    const session = await signIn(driver, 'ada');
    assert.deepEqual(accepted(await read({ session, server: 'Staging', change: 'vat-rates' })), { version: '1.4.0' });
    assert.deepEqual(accepted(await read({ session, server: 'Production', change: 'vat-rates' })), { version: '1.4.0' });
    assert.deepEqual(accepted(await read({ session, server: 'Staging', change: 'catalogue' })), { version: '1.5.0' });
  });

  it('is the one the seed gives, on a server the change is available to', async () => {
    const driver = createDriver(configuration, seeded(), quiet);
    const session = await signIn(driver, 'ada');
    assert.deepEqual(accepted(await reading(driver)({ session, server: 'Production', change: 'catalogue' })), { version: '1.5.0' });
  });

  it('is not part of a listed change', async () => {
    const driver = createDriver(configuration, seeded(), quiet);
    const session = await signIn(driver, 'ada');
    for (const change of accepted(await driver.listChanges({ session, server: 'Staging', listing: ChangeListing.PRESENT, page })).items) assert.equal('packageVersion' in change, false);
    for (const draft of accepted(await driver.listDrafts({ session, server: 'Staging', page })).items) assert.equal('packageVersion' in draft, false);
  });

  it('is not read by a driver whose seed gives none, which does not have the operation or say that it reads them', async () => {
    for (const seed of [unversioned(), {}]) {
      const driver = createDriver(configuration, seed, quiet);
      assert.equal(driver.getPackageVersion, undefined);
      assert.equal('getPackageVersion' in driver, false);
      assert.deepEqual(Object.keys(await driver.capabilities()), ['name', 'signIn']);
    }
  });

  it('must be given for every change and draft of a seed that gives one', () => {
    const one = unversioned();
    Object.assign(one.changes[1] ?? {}, { packageVersion: '1.4.1' });
    assert.throws(() => createDriver(configuration, one, quiet), { message: 'The seed of the in-memory driver is not valid: changes[0].packageVersion is missing, and every change and draft has a package version when any has one' });
    const draft = unversioned();
    Object.assign(draft.drafts[1] ?? {}, { packageVersion: '1.6.0' });
    assert.throws(() => createDriver(configuration, draft, quiet), { message: 'The seed of the in-memory driver is not valid: changes[0].packageVersion is missing, and every change and draft has a package version when any has one' });
    const changes = { ...seeded(), drafts: unversioned().drafts };
    assert.throws(() => createDriver(configuration, changes, quiet), { message: 'The seed of the in-memory driver is not valid: drafts[0].packageVersion is missing, and every change and draft has a package version when any has one' });
  });

  it('is refused as not found for a draft, a change the server is not offered and a server that does not exist', async () => {
    const driver = createDriver(configuration, seeded(), quiet);
    const read = reading(driver);
    const session = await signIn(driver, 'ada');
    refused(await read({ session, server: 'Staging', change: 'summer-offers' }), RefusalReason.NOT_FOUND);
    refused(await read({ session, server: 'Staging', change: 'nothing' }), RefusalReason.NOT_FOUND);
    refused(await read({ session, server: 'Nowhere', change: 'vat-rates' }), RefusalReason.NOT_FOUND);
  });

  it('is read without a signed-in user only where a visitor may read changes', async () => {
    const driver = createDriver(configuration, seeded(), quiet);
    const read = reading(driver);
    assert.deepEqual(accepted(await read({ server: 'Staging', change: 'vat-rates' })), { version: '1.4.0' });
    refused(await read({ server: 'Production', change: 'vat-rates' }), RefusalReason.NOT_SIGNED_IN);
  });

  it('is the one its draft was seeded with, once the draft is approved', async () => {
    const driver = createDriver(configuration, seeded(), quiet);
    const session = await signIn(driver, 'ben');
    accepted(await driver.approveDraft({ session: await signIn(driver, 'ada'), server: 'Staging', draft: 'summer-offers' }));
    assert.deepEqual(accepted(await reading(driver)({ session, server: 'Staging', change: 'summer-offers' })), { version: '1.6.0' });
    assert.deepEqual(accepted(await reading(driver)({ session, server: 'Production', change: 'summer-offers' })), { version: '1.6.0' });
  });

  it('is the one a change arrives with through the fixture, and 0.0.0 for one that gives none', async () => {
    const fixture = createFixture(everything, roles, quiet);
    const session = await fixture.signIn('one');
    const versioned = await fixture.changeArrives({ author: 'one', title: 'A change', comment: '', migrations: [], changesOtherThanMigrations: true, packageVersion: '2.0.0' });
    const plain = await fixture.changeArrives({ author: 'one', title: 'Another change', comment: '', migrations: [], changesOtherThanMigrations: true });
    const read = reading(fixture.driver);
    assert.deepEqual(accepted(await read({ session, server: 'Staging', change: versioned })), { version: '2.0.0' });
    assert.deepEqual(accepted(await read({ session, server: 'Staging', change: plain })), { version: '0.0.0' });
  });
});
