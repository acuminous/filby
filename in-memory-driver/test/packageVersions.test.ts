import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Access, ChangeListing, RefusalReason } from '@filby/driver-interface';
import { createFixture } from '../src/fixture.js';
import { createDriver } from '../src/index.js';
import { accepted, configured, everyDraftAccess, everyReleaseAccess, everything, page, quiet, refused, roles, seeded, signIn } from './support.js';

const all = { Staging: everyDraftAccess, Production: everyReleaseAccess };
const configuration = configured({ nobody: { Staging: [Access.READ_CHANGES] }, users: { ada: all, ben: all } });

function reading(driver: ReturnType<typeof createDriver>) {
  return driver.getPackageVersion.bind(driver);
}

describe('The package version of a change', () => {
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

  it('must be given for every change and draft of a seed', () => {
    const change = seeded();
    Reflect.deleteProperty(change.changes[0] ?? {}, 'packageVersion');
    assert.throws(() => createDriver(configuration, change, quiet), { message: 'The seed of the in-memory driver is not valid: changes[0].packageVersion must be a string that is not blank' });
    const draft = seeded();
    Reflect.deleteProperty(draft.drafts[0] ?? {}, 'packageVersion');
    assert.throws(() => createDriver(configuration, draft, quiet), { message: 'The seed of the in-memory driver is not valid: drafts[0].packageVersion must be a string that is not blank' });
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

  it('is the one its draft was seeded with, once the draft is merged', async () => {
    const driver = createDriver(configuration, seeded(), quiet);
    const session = await signIn(driver, 'ben');
    accepted(await driver.approveDraft({ session: await signIn(driver, 'ada'), server: 'Staging', draft: 'summer-offers' }));
    accepted(await driver.mergeDraft({ session, server: 'Staging', draft: 'summer-offers' }));
    assert.deepEqual(accepted(await reading(driver)({ session, server: 'Staging', change: 'summer-offers' })), { version: '1.6.0' });
    assert.deepEqual(accepted(await reading(driver)({ session, server: 'Production', change: 'summer-offers' })), { version: '1.6.0' });
  });

  it('is the one a change arrives with through the fixture', async () => {
    const fixture = createFixture(everything, roles, quiet);
    const session = await fixture.signIn('one');
    const change = await fixture.changeArrives({ author: 'one', title: 'A change', comment: '', migrations: [], changeTypes: ['CODE'], packageVersion: '2.0.0' });
    assert.deepEqual(accepted(await reading(fixture.driver)({ session, server: 'Staging', change })), { version: '2.0.0' });
  });
});
