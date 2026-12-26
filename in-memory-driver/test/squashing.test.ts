import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Driver } from '@filby/driver-interface';
import { ChangeListing, RefusalReason, ReleaseState } from '@filby/driver-interface';
import type { Seed } from '../src/index.js';
import { createControlledDriver, createDriver } from '../src/index.js';
import { accepted, configured, everyReleaseAccess, everything, ids, page, quiet, refused, seeded, signIn } from './support.js';

const release = 'release-to-production';
const times = ['2027-01-01T00:00:00.000Z', '2027-01-02T00:00:00.000Z', '2027-01-03T00:00:00.000Z', '2027-01-04T00:00:00.000Z', '2027-01-05T00:00:00.000Z'];
const ada = { id: 'ada', name: 'Ada Example' };
const ben = { id: 'ben', name: 'Ben Example' };

function controlled(seed: Seed = seeded(), configuration = everything) {
  let tick = 0;
  return createControlledDriver(configuration, seed, { ...quiet, now: () => new Date(times[tick++] ?? times.at(-1) ?? '') });
}

function squashedSeed(): Seed {
  const seed = seeded();
  Object.assign(seed.releases[0] ?? {}, { name: '#12', approvals: [{ approver: 'ben', approvedAt: '2026-12-07T09:00:00.000Z' }], squashed: { merger: 'ben', mergedAt: '2026-12-08T09:00:00.000Z' } });
  return seed;
}

async function listed(driver: Driver, session: string, listing: ChangeListing) {
  return accepted(await driver.listChanges({ session, server: 'Production', listing, page })).items;
}

async function releases(driver: Driver, session: string) {
  return accepted(await driver.listReleases({ session, server: 'Production', page })).items;
}

describe('A release that the controller squashes', () => {
  it('is merged by the user and unlinked, and names no changes', async () => {
    const { controller } = controlled();
    const squashed = accepted(await controller.as('ben').squashRelease('Production', release));
    assert.deepEqual(squashed, { id: release, server: 'Production', state: ReleaseState.MERGED, changes: [], link: 'https://changes.example.com/releases/1', unlinked: true, proposer: ada, proposedAt: '2026-12-06T09:00:00.000Z', approvals: [], merger: ben, mergedAt: times[0] });
    assert.deepEqual(controller.state().servers[1]?.releases, [squashed]);
  });

  it('leaves its changes available to the server and puts none on it', async () => {
    const { driver, controller } = controlled();
    accepted(await controller.as('ben').squashRelease('Production', release));
    const session = await signIn(driver, 'ada');
    assert.deepEqual(ids(await listed(driver, session, ChangeListing.PRESENT)), ['webhook-handler', 'vat-rates']);
    assert.deepEqual(ids(await listed(driver, session, ChangeListing.AVAILABLE)), ['catalogue', 'parks']);
    assert.deepEqual(accepted(await driver.waiting({ session, server: 'Production' })), { toPropose: true, toApprove: false, toMerge: false });
  });

  it('can be squashed once it is approved, and keeps its approvals', async () => {
    const { controller } = controlled();
    const approved = accepted(await controller.as('ben').approveRelease('Production', release));
    const squashed = accepted(await controller.as('ada').squashRelease('Production', release));
    assert.equal(squashed.unlinked, true);
    assert.deepEqual(squashed.approvals, approved.approvals);
    assert.deepEqual(squashed.merger, ada);
  });

  it('is squashed whatever access the user has', async () => {
    const { controller } = controlled(seeded(), configured({ users: { ada: { Production: everyReleaseAccess } } }));
    assert.equal(accepted(await controller.as('cy').squashRelease('Production', release)).unlinked, true);
  });

  it('is refused when the release is not open or does not exist', async () => {
    const { controller } = controlled();
    refused(await controller.as('ben').squashRelease('Production', 'release-9'), RefusalReason.NOT_FOUND);
    refused(await controller.as('ben').squashRelease('Staging', release), RefusalReason.NOT_FOUND);
    accepted(await controller.as('ben').squashRelease('Production', release));
    refused(await controller.as('ben').squashRelease('Production', release), RefusalReason.WRONG_STATE);
    assert.throws(() => controller.as('dee'), { message: 'dee is not a user of the in-memory driver' });
  });

  it('cannot be approved, merged or withdrawn afterwards', async () => {
    const { driver, controller } = controlled();
    accepted(await controller.as('ada').squashRelease('Production', release));
    const session = await signIn(driver, 'ben');
    refused(await driver.approveRelease({ session, server: 'Production', release }), RefusalReason.WRONG_STATE);
    refused(await driver.mergeRelease({ session, server: 'Production', release }), RefusalReason.WRONG_STATE);
    refused(await driver.withdrawRelease({ session, server: 'Production', release }), RefusalReason.WRONG_STATE);
  });

  it('is linked once a later release that carries its changes is merged, and the changes then name the later release', async () => {
    const { driver, controller } = controlled();
    accepted(await controller.as('ben').squashRelease('Production', release));
    const session = await signIn(driver, 'ada');
    const later = accepted(await controller.as('ada').proposeRelease('Production', 'catalogue'));
    assert.deepEqual(ids(later.changes), ['catalogue', 'parks']);
    assert.equal(later.name, '#1');
    accepted(await controller.as('ben').approveRelease('Production', later.id));
    assert.deepEqual(
      (await releases(driver, session)).map(({ id, unlinked }) => [id, unlinked]),
      [
        [later.id, undefined],
        [release, true],
      ],
    );
    accepted(await controller.as('ada').mergeRelease('Production', later.id));
    assert.deepEqual(
      (await releases(driver, session)).map(({ id, state, unlinked, changes }) => [id, state, unlinked, ids(changes)]),
      [
        [later.id, ReleaseState.MERGED, undefined, ['catalogue', 'parks']],
        [release, ReleaseState.MERGED, undefined, []],
      ],
    );
    const present = await listed(driver, session, ChangeListing.PRESENT);
    assert.deepEqual(ids(present), ['catalogue', 'parks', 'webhook-handler', 'vat-rates']);
    assert.deepEqual(
      present.slice(0, 2).map((change) => [change.release?.proposer.id, change.release?.merger.id, change.since]),
      [
        ['ada', 'ada', times[3]],
        ['ada', 'ada', times[3]],
      ],
    );
    assert.deepEqual(await listed(driver, session, ChangeListing.AVAILABLE), []);
  });

  it('stays unlinked when a later release stops short of its newest change', async () => {
    const seed = seeded();
    Object.assign(seed.releases[0] ?? {}, { upTo: 'catalogue' });
    const { driver, controller } = controlled(seed);
    accepted(await controller.as('ben').squashRelease('Production', release));
    const later = accepted(await controller.as('ada').proposeRelease('Production', 'parks'));
    accepted(await controller.as('ben').approveRelease('Production', later.id));
    accepted(await controller.as('ada').mergeRelease('Production', later.id));
    const session = await signIn(driver, 'ada');
    assert.deepEqual(
      (await releases(driver, session)).map(({ id, unlinked }) => [id, unlinked]),
      [
        [later.id, undefined],
        [release, true],
      ],
    );
  });

  it('is open again after a reset', async () => {
    const { controller } = controlled();
    accepted(await controller.as('ben').squashRelease('Production', release));
    controller.reset();
    assert.deepEqual(
      controller.state().servers[1]?.releases.map(({ state, unlinked }) => [state, unlinked]),
      [[ReleaseState.PROPOSED, undefined]],
    );
  });
});

describe('A seed with a squashed release', () => {
  it('has a merged release that is unlinked, with its name, its merger and its changes still available', async () => {
    const driver = createDriver(everything, squashedSeed(), quiet);
    const session = await signIn(driver, 'ada');
    const [found] = await releases(driver, session);
    assert.deepEqual(found, { id: release, server: 'Production', state: ReleaseState.MERGED, changes: [], name: '#12', link: 'https://changes.example.com/releases/1', unlinked: true, proposer: ada, proposedAt: '2026-12-06T09:00:00.000Z', approvals: [{ approver: ben, approvedAt: '2026-12-07T09:00:00.000Z' }], merger: ben, mergedAt: '2026-12-08T09:00:00.000Z', hints: { mayApprove: false, mayMerge: false } });
    assert.deepEqual(ids(accepted(await driver.listReleases({ session, server: 'Production', state: ReleaseState.MERGED, page })).items), [release]);
    assert.deepEqual(ids(await listed(driver, session, ChangeListing.AVAILABLE)), ['catalogue', 'parks']);
    assert.deepEqual(ids(await listed(driver, session, ChangeListing.PRESENT)), ['webhook-handler', 'vat-rates']);
  });

  it('can hold an open release to the same server after it', async () => {
    const seed = squashedSeed();
    seed.releases?.push({ id: 'another', server: 'Production', upTo: 'catalogue', proposer: 'ben', proposedAt: '2026-12-09T09:00:00.000Z' });
    const driver = createDriver(everything, seed, quiet);
    const session = await signIn(driver, 'ada');
    assert.deepEqual(
      (await releases(driver, session)).map(({ id, state, unlinked, changes }) => [id, state, unlinked, ids(changes)]),
      [
        ['another', ReleaseState.PROPOSED, undefined, ['catalogue', 'parks']],
        [release, ReleaseState.MERGED, true, []],
      ],
    );
  });
});

describe('A release that the driver proposes', () => {
  it('is named by a number, which no other release it proposes has', async () => {
    const { driver, controller } = controlled();
    accepted(await controller.as('ben').withdrawRelease('Production', release));
    const session = await signIn(driver, 'ada');
    const first = accepted(await driver.proposeRelease({ session, server: 'Production', upTo: 'parks' }));
    accepted(await driver.withdrawRelease({ session, server: 'Production', release: first.id }));
    const second = accepted(await driver.proposeRelease({ session, server: 'Production', upTo: 'parks' }));
    assert.deepEqual([first.name, second.name], ['#1', '#2']);
    assert.equal((await releases(driver, session)).at(-1)?.name, undefined);
  });
});
