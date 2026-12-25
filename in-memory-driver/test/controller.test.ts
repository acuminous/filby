import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { ChangeListing, DraftState, RefusalReason, ReleaseState } from '@filby/driver-interface';
import type { Arriving, Operation, Seed } from '../src/index.js';
import { createControlledDriver, FaultKind } from '../src/index.js';
import { accepted, everything, ids, page, quiet, refused, seeded, signIn, unversioned } from './support.js';

const times = ['2027-01-01T00:00:00.000Z', '2027-01-02T00:00:00.000Z', '2027-01-03T00:00:00.000Z', '2027-01-04T00:00:00.000Z'];

function controlled(seed: Seed = seeded()) {
  let tick = 0;
  return createControlledDriver(everything, seed, { ...quiet, now: () => new Date(times[tick++] ?? times.at(-1) ?? '') });
}

function arriving(extra: Partial<Arriving> = {}): Arriving {
  return { author: 'ada', title: 'Pitch prices', comment: 'Prices for 2027', migrations: [{ namespace: 'default', level: 6, name: '0006.pitch-prices.yaml' }], changesOtherThanMigrations: false, packageVersion: '1.6.0', ...extra };
}

describe('A change that the controller makes arrive', () => {
  it('is the newest change on the first server and is available to the next', async () => {
    const { driver, controller } = controlled();
    const id = controller.changeArrives('Staging', arriving());
    const session = await signIn(driver, 'ada');
    const [newest] = accepted(await driver.listChanges({ session, server: 'Staging', listing: ChangeListing.PRESENT, page: { number: 1, size: 1 } })).items;
    assert.deepEqual(newest, { id, title: 'Pitch prices', comment: 'Prices for 2027', migrations: [{ namespace: 'default', level: 6, name: '0006.pitch-prices.yaml' }], changesOtherThanMigrations: false, author: { id: 'ada', name: 'Ada Example' }, since: times[0] });
    assert.equal(accepted(await driver.listChanges({ session, server: 'Production', listing: ChangeListing.AVAILABLE, page })).items[0]?.id, id);
  });

  it('has the package version it arrives with, which the controller reports and the driver reads', async () => {
    const { driver, controller } = controlled();
    const id = controller.changeArrives('Staging', arriving({ packageVersion: '1.6.0' }));
    const read = await driver.getPackageVersion?.({ session: await signIn(driver, 'ada'), server: 'Production', change: id });
    assert.deepEqual(read, { ok: true, value: { version: '1.6.0' } });
    assert.equal(controller.state().servers[0]?.changes[0]?.packageVersion, '1.6.0');
    assert.equal(controller.state().servers[1]?.available[0]?.packageVersion, '1.6.0');
    assert.throws(() => controller.changeArrives('Staging', arriving({ packageVersion: ' ' })), { message: 'The arrival is not valid: packageVersion must be a string that is not blank' });
  });

  it('must have a package version when the changes of the seed have them, and must have none when they have none', async () => {
    const { packageVersion, ...plain } = arriving();
    const versioned = controlled();
    assert.throws(() => versioned.controller.changeArrives('Staging', plain), { message: 'The arrival is not valid: packageVersion is missing, and every change and draft of this driver has a package version' });
    assert.throws(() => versioned.controller.draftArrives('Staging', plain), { message: 'The arrival is not valid: packageVersion is missing, and every change and draft of this driver has a package version' });
    for (const seed of [unversioned(), {}]) {
      const without = controlled(seed);
      assert.throws(() => without.controller.changeArrives('Staging', arriving()), { message: 'The arrival is not valid: packageVersion is given, and no change or draft of this driver has a package version' });
      assert.equal(typeof without.controller.changeArrives('Staging', plain), 'string');
      assert.equal(without.controller.operations.includes('getPackageVersion'), false);
      assert.equal(without.driver.getPackageVersion, undefined);
    }
  });

  it('can add no migrations', async () => {
    const { driver, controller } = controlled();
    const id = controller.changeArrives('Staging', arriving({ migrations: [], changesOtherThanMigrations: true }));
    const [newest] = accepted(await driver.listChanges({ session: await signIn(driver, 'ada'), server: 'Staging', listing: ChangeListing.PRESENT, page })).items;
    assert.deepEqual({ id: newest?.id, migrations: newest?.migrations }, { id, migrations: [] });
  });

  it('is refused on a server that receives releases', () => {
    const { controller } = controlled();
    assert.throws(() => controller.changeArrives('Production', arriving()), { message: 'Nothing arrives on Production, which receives its changes in releases from Staging' });
    assert.throws(() => controller.draftArrives('Production', arriving()), { message: 'Nothing arrives on Production, which receives its changes in releases from Staging' });
  });

  it('is refused on a server that does not exist', () => {
    const { controller } = controlled();
    assert.throws(() => controller.changeArrives('Development', arriving()), { message: 'There is no server named Development' });
  });

  it('is refused when it is not valid', () => {
    const { controller } = controlled();
    assert.throws(() => controller.changeArrives('Staging', arriving({ author: 'dee' })), { message: 'The arrival is not valid: author is dee, who is not a user' });
    assert.throws(() => controller.changeArrives('Staging', arriving({ title: ' ' })), { message: 'The arrival is not valid: title must be a string that is not blank' });
    assert.throws(() => controller.draftArrives('Staging', arriving({ migrations: [{ namespace: 'default', level: -1, name: 'x.yaml' }] })), { message: 'The arrival is not valid: migrations[0].level must be a whole number' });
    assert.equal(controller.state().servers[0]?.changes.length, 4);
  });
});

describe('A draft that the controller makes arrive', () => {
  it('is the newest draft for the first server', async () => {
    const { driver, controller } = controlled();
    const id = controller.draftArrives('Staging', arriving());
    const session = await signIn(driver, 'ben');
    const [newest] = accepted(await driver.listDrafts({ session, server: 'Staging', page })).items;
    assert.deepEqual({ id: newest?.id, state: newest?.state, preparedAt: newest?.preparedAt, author: newest?.author.id }, { id, state: DraftState.DRAFT, preparedAt: times[0], author: 'ada' });
  });
});

describe('Acting as a named user', () => {
  it('takes a draft from arriving to a change', async () => {
    const { controller } = controlled();
    const id = controller.draftArrives('Staging', arriving());
    assert.equal(accepted(await controller.as('ada').proposeDraft('Staging', id)).state, DraftState.PROPOSED);
    assert.equal(accepted(await controller.as('ada').withdrawDraft('Staging', id)).state, DraftState.DRAFT);
    assert.equal(accepted(await controller.as('ben').proposeDraft('Staging', id)).proposer?.id, 'ben');
    refused(await controller.as('ada').approveDraft('Staging', id), RefusalReason.AUTHOR_CANNOT_APPROVE);
    assert.equal(accepted(await controller.as('ben').approveDraft('Staging', id)).approver?.id, 'ben');
    assert.equal(controller.state().servers[0]?.changes[0]?.id, id);
  });

  it('proposes, withdraws and approves a release', async () => {
    const { controller } = controlled({ ...seeded(), releases: [] });
    const withdrawn = accepted(await controller.as('ada').proposeRelease('Production', 'parks'));
    assert.equal(accepted(await controller.as('ada').withdrawRelease('Production', withdrawn.id)).state, ReleaseState.WITHDRAWN);
    const proposed = accepted(await controller.as('ada').proposeRelease('Production', 'catalogue'));
    refused(await controller.as('ada').approveRelease('Production', proposed.id), RefusalReason.AUTHOR_CANNOT_APPROVE);
    assert.equal(accepted(await controller.as('ben').approveRelease('Production', proposed.id)).state, ReleaseState.APPROVED);
    const production = controller.state().servers[1];
    assert.deepEqual(ids(production?.changes ?? []), ['catalogue', 'parks', 'webhook-handler', 'vat-rates']);
    assert.deepEqual(production?.available, []);
  });

  it('holds the user to the access the configuration gives', async () => {
    const { controller } = controlled();
    refused(await controller.as('cy').proposeDraft('Staging', 'opening-dates'), RefusalReason.NOT_PERMITTED);
  });

  it('leaves nobody signed in', async () => {
    const { driver, controller } = controlled();
    await controller.as('ada').proposeDraft('Staging', 'opening-dates');
    refused(await driver.listDrafts({ server: 'Staging', page }), RefusalReason.NOT_SIGNED_IN);
  });

  it('is refused for a user who does not exist', () => {
    const { controller } = controlled();
    assert.throws(() => controller.as('dee'), { message: 'dee is not a user of the in-memory driver' });
  });
});

describe('An operation that the controller makes fail', () => {
  it('throws until it is restored, and leaves the others alone', async () => {
    const { driver, controller } = controlled();
    const session = await signIn(driver, 'ada');
    controller.fail('listChanges');
    await assert.rejects(driver.listChanges({ session, server: 'Staging', listing: ChangeListing.PRESENT, page }), { message: 'The in-memory driver was told to fail listChanges' });
    assert.deepEqual(accepted(await driver.branch({ server: 'Staging' })), { name: 'Staging' });
    assert.deepEqual(controller.state().faults, { listChanges: { kind: FaultKind.FAIL, message: 'The in-memory driver was told to fail listChanges' } });
    controller.restore('listChanges');
    assert.equal(accepted(await driver.listChanges({ session, server: 'Staging', listing: ChangeListing.PRESENT, page })).total, 4);
    assert.deepEqual(controller.state().faults, {});
  });

  it('throws the message it was given', async () => {
    const { driver, controller } = controlled();
    controller.fail('branch', 'The repository is down');
    await assert.rejects(driver.branch({ server: 'Staging' }), { message: 'The repository is down' });
  });

  it('does not stop the controller from acting', async () => {
    const { controller } = controlled();
    controller.fail('proposeDraft');
    assert.equal(accepted(await controller.as('ada').proposeDraft('Staging', 'opening-dates')).state, DraftState.PROPOSED);
  });

  it('can be any operation of the driver, and nothing else', () => {
    const { driver, controller } = controlled();
    assert.deepEqual(
      controller.operations,
      Object.keys(driver).filter((key) => key !== 'interfaceVersion'),
    );
    for (const operation of controller.operations) controller.fail(operation);
    assert.equal(Object.keys(controller.state().faults).length, 20);
    assert.throws(() => controller.fail('interfaceVersion' as Operation), /interfaceVersion is not an operation of a driver/);
    assert.throws(() => controller.slow('listEverything' as Operation, 10), /listEverything is not an operation of a driver/);
  });
});

describe('An operation that the controller makes slow', () => {
  it('answers after the wait', async (context) => {
    context.mock.timers.enable({ apis: ['setTimeout'] });
    const { driver, controller } = controlled();
    controller.slow('branch', 5000);
    let answered = false;
    const answer = driver.branch({ server: 'Staging' }).then((result) => {
      answered = true;
      return result;
    });
    context.mock.timers.tick(4999);
    await Promise.resolve();
    assert.equal(answered, false);
    context.mock.timers.tick(1);
    assert.deepEqual(accepted(await answer), { name: 'Staging' });
    assert.deepEqual(controller.state().faults, { branch: { kind: FaultKind.SLOW, milliseconds: 5000 } });
  });

  it('answers at once when it is restored while a request waits', async () => {
    const { driver, controller } = controlled();
    controller.slow('branch', 60_000);
    const answer = driver.branch({ server: 'Staging' });
    controller.restore();
    assert.deepEqual(accepted(await answer), { name: 'Staging' });
  });

  it('is refused for a wait that is not above zero', () => {
    const { controller } = controlled();
    assert.throws(() => controller.slow('branch', 0), { message: 'A slow operation waits for a number of milliseconds above zero' });
  });
});

describe('Resetting through the controller', () => {
  it('returns to the seed, ends every session and removes every fault', async () => {
    const { driver, controller } = controlled();
    const before = controller.state();
    const session = await signIn(driver, 'ada');
    controller.changeArrives('Staging', arriving());
    controller.draftArrives('Staging', arriving({ title: 'A draft' }));
    await controller.as('ben').approveRelease('Production', 'release-to-production');
    controller.fail('listChanges');
    controller.reset();
    assert.deepEqual(controller.state(), before);
    refused(await driver.whoAmI({ session }), RefusalReason.NOT_SIGNED_IN);
  });
});

describe('The state the controller reports', () => {
  it('lists each server with its branch, changes, available changes, drafts and releases, newest first', () => {
    const { controller } = controlled();
    const { servers, faults } = controller.state();
    assert.deepEqual(faults, {});
    assert.deepEqual(
      servers.map(({ name, branch, upstream }) => ({ name, branch, upstream })),
      [
        { name: 'Staging', branch: 'Staging', upstream: undefined },
        { name: 'Production', branch: 'Production', upstream: 'Staging' },
      ],
    );
    const [staging, production] = servers;
    assert.deepEqual(ids(staging?.changes ?? []), ['catalogue', 'parks', 'webhook-handler', 'vat-rates']);
    assert.deepEqual(ids(staging?.drafts ?? []), ['summer-offers', 'opening-dates']);
    assert.deepEqual(
      staging?.drafts.map(({ state }) => state),
      [DraftState.PROPOSED, DraftState.DRAFT],
    );
    assert.deepEqual(ids(production?.changes ?? []), ['webhook-handler', 'vat-rates']);
    assert.deepEqual(ids(production?.available ?? []), ['catalogue', 'parks']);
    assert.deepEqual(
      production?.releases.map(({ id, state, changes }) => ({ id, state, changes: ids(changes) })),
      [{ id: 'release-to-production', state: ReleaseState.PROPOSED, changes: ['parks'] }],
    );
  });

  it('gives each change and draft the package version it has, and none to one without', () => {
    const { controller } = controlled();
    const id = controller.draftArrives('Staging', arriving({ packageVersion: '1.7.0' }));
    const [staging, production] = controller.state().servers;
    assert.deepEqual(
      staging?.changes.map(({ packageVersion }) => packageVersion),
      ['1.5.0', '1.4.1', '1.4.1', '1.4.0'],
    );
    assert.deepEqual(
      staging?.drafts.map(({ id: draft, packageVersion }) => [draft, packageVersion]),
      [
        [id, '1.7.0'],
        ['summer-offers', '1.6.0'],
        ['opening-dates', '1.5.1'],
      ],
    );
    assert.deepEqual(
      production?.available.map(({ packageVersion }) => packageVersion),
      ['1.5.0', '1.4.1'],
    );
  });

  it('is a copy', () => {
    const { controller } = controlled();
    controller.state().servers[0]?.changes.pop();
    assert.equal(controller.state().servers[0]?.changes.length, 4);
  });
});
