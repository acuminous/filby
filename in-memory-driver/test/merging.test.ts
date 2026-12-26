import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Draft, Driver } from '@filby/driver-interface';
import { Access, ChangeListing, DraftState, RefusalReason, ReleaseState } from '@filby/driver-interface';
import type { Seed } from '../src/index.js';
import { createDriver } from '../src/index.js';
import { accepted, configured, everyDraftAccess, everyReleaseAccess, ids, page, quiet, refused, seeded, signIn } from './support.js';

const all = { Staging: everyDraftAccess, Production: everyReleaseAccess };
const configuration = configured({ users: { ada: all, ben: all, cy: all } });
const release = 'release-to-production';
const ada = { id: 'ada', name: 'Ada Example' };
const ben = { id: 'ben', name: 'Ben Example' };
const cy = { id: 'cy', name: 'Cy Example' };

async function started(seed: Seed = seeded(), now?: () => Date) {
  const driver = createDriver(configuration, seed, { ...quiet, ...(now && { now }) });
  return { driver, ada: await signIn(driver, 'ada'), ben: await signIn(driver, 'ben'), cy: await signIn(driver, 'cy') };
}

function ticking() {
  let seconds = 0;
  return () => new Date(Date.UTC(2027, 0, 1, 0, 0, seconds++));
}

async function onProduction(driver: Driver, session: string) {
  return ids(accepted(await driver.listChanges({ session, server: 'Production', listing: ChangeListing.PRESENT, page })).items);
}

async function proposal(driver: Driver, session: string) {
  const [found] = accepted(await driver.listReleases({ session, server: 'Production', page })).items;
  if (!found) assert.fail('Expected a release');
  return found;
}

async function draft(driver: Driver, session: string, id = 'summer-offers'): Promise<Draft> {
  return accepted(await driver.getDraft({ session, server: 'Staging', draft: id }));
}

describe('Approving a release', () => {
  it('does not merge it', async () => {
    const { driver, ben: session } = await started();
    const approved = accepted(await driver.approveRelease({ session, server: 'Production', release }));
    assert.equal(approved.state, ReleaseState.APPROVED);
    assert.equal('merger' in approved, false);
    assert.equal('mergedAt' in approved, false);
    assert.deepEqual(await onProduction(driver, session), ['webhook-handler', 'vat-rates']);
    assert.deepEqual(ids(accepted(await driver.listChanges({ session, server: 'Production', listing: ChangeListing.AVAILABLE, page })).items), ['catalogue', 'parks']);
  });

  it('is refused as not permitted for the user who proposed it', async () => {
    const { driver, ada: session } = await started();
    const refusal = refused(await driver.approveRelease({ session, server: 'Production', release }), RefusalReason.NOT_PERMITTED);
    assert.equal(refusal.message, 'The user who proposed a release cannot approve it');
    assert.equal((await proposal(driver, session)).state, ReleaseState.PROPOSED);
  });

  it('can be done by several users, and lists each approval in the order it was given', async () => {
    const sessions = await started(seeded(), ticking());
    const { driver } = sessions;
    accepted(await driver.approveRelease({ session: sessions.cy, server: 'Production', release }));
    const approved = accepted(await driver.approveRelease({ session: sessions.ben, server: 'Production', release }));
    assert.equal(approved.state, ReleaseState.APPROVED);
    assert.deepEqual(approved.approvals, [
      { approver: cy, approvedAt: '2027-01-01T00:00:00.000Z' },
      { approver: ben, approvedAt: '2027-01-01T00:00:01.000Z' },
    ]);
    accepted(await driver.mergeRelease({ session: sessions.ada, server: 'Production', release }));
    const [merged] = accepted(await driver.listChanges({ session: sessions.ada, server: 'Production', listing: ChangeListing.PRESENT, page })).items;
    assert.deepEqual(merged?.release, { proposer: ada, proposedAt: '2026-12-06T09:00:00.000Z', approvals: approved.approvals, merger: ada });
  });

  it('is refused for a user who has already approved it', async () => {
    const { driver, ben: session } = await started();
    accepted(await driver.approveRelease({ session, server: 'Production', release }));
    const refusal = refused(await driver.approveRelease({ session, server: 'Production', release }), RefusalReason.WRONG_STATE);
    assert.equal(refusal.message, 'Ben Example has already approved the release');
    assert.equal((await proposal(driver, session)).approvals.length, 1);
  });
});

describe('Merging a release', () => {
  it('is refused until the release is approved', async () => {
    const { driver, ben: session } = await started();
    refused(await driver.mergeRelease({ session, server: 'Production', release }), RefusalReason.WRONG_STATE);
    assert.deepEqual(await onProduction(driver, session), ['webhook-handler', 'vat-rates']);
  });

  it('can be done by the user who proposed it, and puts its changes on the server', async () => {
    const sessions = await started(seeded(), ticking());
    const { driver } = sessions;
    accepted(await driver.approveRelease({ session: sessions.ben, server: 'Production', release }));
    const merged = accepted(await driver.mergeRelease({ session: sessions.ada, server: 'Production', release }));
    assert.equal(merged.state, ReleaseState.MERGED);
    assert.deepEqual(merged.merger, ada);
    assert.equal(merged.mergedAt, '2027-01-01T00:00:01.000Z');
    assert.deepEqual(await onProduction(driver, sessions.ada), ['parks', 'webhook-handler', 'vat-rates']);
    const [parks] = accepted(await driver.listChanges({ session: sessions.ada, server: 'Production', listing: ChangeListing.PRESENT, page })).items;
    assert.equal(parks?.since, merged.mergedAt);
  });

  it('can be done by a user who approved it', async () => {
    const { driver, ben: session } = await started();
    accepted(await driver.approveRelease({ session, server: 'Production', release }));
    assert.deepEqual(accepted(await driver.mergeRelease({ session, server: 'Production', release })).merger, ben);
  });

  it('is refused once the release is merged or withdrawn', async () => {
    const { driver, ada: proposer, ben: approver } = await started();
    accepted(await driver.approveRelease({ session: approver, server: 'Production', release }));
    accepted(await driver.mergeRelease({ session: proposer, server: 'Production', release }));
    refused(await driver.mergeRelease({ session: proposer, server: 'Production', release }), RefusalReason.WRONG_STATE);
    refused(await driver.approveRelease({ session: approver, server: 'Production', release }), RefusalReason.WRONG_STATE);
    refused(await driver.withdrawRelease({ session: proposer, server: 'Production', release }), RefusalReason.WRONG_STATE);
  });
});

describe('A release that is approved and not merged', () => {
  it('can be withdrawn, which leaves its changes available', async () => {
    const { driver, ada: proposer, ben: approver } = await started();
    accepted(await driver.approveRelease({ session: approver, server: 'Production', release }));
    assert.equal(accepted(await driver.withdrawRelease({ session: proposer, server: 'Production', release })).state, ReleaseState.WITHDRAWN);
    refused(await driver.mergeRelease({ session: proposer, server: 'Production', release }), RefusalReason.WRONG_STATE);
    assert.deepEqual(await onProduction(driver, proposer), ['webhook-handler', 'vat-rates']);
    assert.deepEqual(ids(accepted(await driver.proposeRelease({ session: approver, server: 'Production', upTo: 'catalogue' })).changes), ['catalogue', 'parks']);
  });

  it('stops another release from being proposed, and waits only to be merged, by each user who may merge it', async () => {
    const { driver, ada: proposer, ben: approver, cy: other } = await started();
    accepted(await driver.approveRelease({ session: approver, server: 'Production', release }));
    const refusal = refused(await driver.proposeRelease({ session: other, server: 'Production', upTo: 'catalogue' }), RefusalReason.PROPOSAL_OPEN);
    assert.equal(refusal.message, 'Another release to Production is awaiting merge');
    for (const session of [proposer, approver, other]) {
      const waiting = accepted(await driver.waiting({ session, server: 'Production' }));
      const [listed] = accepted(await driver.listReleases({ session, server: 'Production', state: ReleaseState.APPROVED, page: { number: 1, size: 1 } })).items;
      assert.deepEqual(waiting, { toPropose: false, toApprove: false, toMerge: listed?.hints?.mayMerge });
    }
    accepted(await driver.mergeRelease({ session: proposer, server: 'Production', release }));
    assert.equal(accepted(await driver.waiting({ session: proposer, server: 'Production' })).toMerge, false);
  });

  it('can be held by a seed, with its approvals', async () => {
    const [seededRelease] = seeded().releases;
    if (!seededRelease) assert.fail('Expected a release in the seed');
    const approvals = [
      { approver: 'ben', approvedAt: '2026-12-07T09:00:00.000Z' },
      { approver: 'cy', approvedAt: '2026-12-08T09:00:00.000Z' },
    ];
    const { driver, ada: session } = await started({ ...seeded(), releases: [{ ...seededRelease, approvals }] });
    const held = await proposal(driver, session);
    assert.equal(held.state, ReleaseState.APPROVED);
    assert.deepEqual(held.approvals, [
      { approver: ben, approvedAt: '2026-12-07T09:00:00.000Z' },
      { approver: cy, approvedAt: '2026-12-08T09:00:00.000Z' },
    ]);
    assert.deepEqual(await onProduction(driver, session), ['webhook-handler', 'vat-rates']);
    assert.equal(accepted(await driver.mergeRelease({ session, server: 'Production', release })).state, ReleaseState.MERGED);
  });
});

describe('The hints of a release', () => {
  it('say who may approve and who may merge as the release moves on', async () => {
    const sessions = await started();
    const { driver } = sessions;
    const hints = async () => [(await proposal(driver, sessions.ada)).hints, (await proposal(driver, sessions.ben)).hints, (await proposal(driver, sessions.cy)).hints];
    assert.deepEqual(await hints(), [
      { mayApprove: false, mayMerge: false },
      { mayApprove: true, mayMerge: false },
      { mayApprove: true, mayMerge: false },
    ]);
    accepted(await driver.approveRelease({ session: sessions.ben, server: 'Production', release }));
    assert.deepEqual(await hints(), [
      { mayApprove: false, mayMerge: true },
      { mayApprove: false, mayMerge: true },
      { mayApprove: true, mayMerge: true },
    ]);
    accepted(await driver.mergeRelease({ session: sessions.ada, server: 'Production', release }));
    assert.deepEqual(await hints(), [
      { mayApprove: false, mayMerge: false },
      { mayApprove: false, mayMerge: false },
      { mayApprove: false, mayMerge: false },
    ]);
  });

  it('say that a user without the access to merge may not', async () => {
    const withoutMerge = everyReleaseAccess.filter((each) => each !== Access.MERGE_RELEASE);
    const driver = createDriver(configured({ users: { ada: all, ben: { Staging: everyDraftAccess, Production: withoutMerge } } }), seeded(), quiet);
    const session = await signIn(driver, 'ben');
    assert.deepEqual(accepted(await driver.approveRelease({ session, server: 'Production', release })).hints, { mayApprove: false, mayMerge: false });
    assert.equal(accepted(await driver.waiting({ session, server: 'Production' })).toMerge, false);
    assert.equal(accepted(await driver.waiting({ session: await signIn(driver, 'ada'), server: 'Production' })).toMerge, true);
    refused(await driver.mergeRelease({ session, server: 'Production', release }), RefusalReason.NOT_PERMITTED);
  });
});

describe('Approving a draft', () => {
  it('does not merge it', async () => {
    const sessions = await started(seeded(), ticking());
    const { driver } = sessions;
    const approved = accepted(await driver.approveDraft({ session: sessions.ada, server: 'Staging', draft: 'summer-offers' }));
    if (!('state' in approved)) assert.fail('Expected the draft and not a change');
    assert.equal(approved.state, DraftState.APPROVED);
    assert.deepEqual(approved.approver, ada);
    assert.equal(approved.approvedAt, '2027-01-01T00:00:00.000Z');
    assert.deepEqual(ids(accepted(await driver.listChanges({ session: sessions.ada, server: 'Staging', listing: ChangeListing.PRESENT, page })).items), ['catalogue', 'parks', 'webhook-handler', 'vat-rates']);
  });

  it('is refused as not permitted for its author, and a second time for anyone', async () => {
    const sessions = await started();
    const { driver } = sessions;
    const refusal = refused(await driver.approveDraft({ session: sessions.ben, server: 'Staging', draft: 'summer-offers' }), RefusalReason.NOT_PERMITTED);
    assert.equal(refusal.message, 'The author of a draft cannot approve it');
    accepted(await driver.approveDraft({ session: sessions.ada, server: 'Staging', draft: 'summer-offers' }));
    refused(await driver.approveDraft({ session: sessions.cy, server: 'Staging', draft: 'summer-offers' }), RefusalReason.WRONG_STATE);
    assert.deepEqual((await draft(driver, sessions.cy)).approver, ada);
  });
});

describe('Merging a draft', () => {
  it('is refused until the draft is approved', async () => {
    const { driver, ada: session } = await started();
    refused(await driver.mergeDraft({ session, server: 'Staging', draft: 'opening-dates' }), RefusalReason.WRONG_STATE);
    refused(await driver.mergeDraft({ session, server: 'Staging', draft: 'summer-offers' }), RefusalReason.WRONG_STATE);
  });

  it('can be done by its author, and makes it a change that names who approved it and when', async () => {
    const sessions = await started(seeded(), ticking());
    const { driver } = sessions;
    accepted(await driver.approveDraft({ session: sessions.ada, server: 'Staging', draft: 'summer-offers' }));
    const change = accepted(await driver.mergeDraft({ session: sessions.ben, server: 'Staging', draft: 'summer-offers' }));
    assert.deepEqual([change.id, change.author, change.approver, change.approvedAt, change.since], ['summer-offers', ben, ada, '2027-01-01T00:00:00.000Z', '2027-01-01T00:00:01.000Z']);
    refused(await driver.getDraft({ session: sessions.ben, server: 'Staging', draft: 'summer-offers' }), RefusalReason.NOT_FOUND);
    assert.deepEqual(ids(accepted(await driver.listChanges({ session: sessions.ben, server: 'Production', listing: ChangeListing.AVAILABLE, page })).items), ['summer-offers', 'catalogue', 'parks']);
  });
});

describe('A draft that is approved and not merged', () => {
  it('returns to draft with no approver when it is withdrawn', async () => {
    const { driver, ada: session } = await started();
    accepted(await driver.approveDraft({ session, server: 'Staging', draft: 'summer-offers' }));
    const withdrawn = accepted(await driver.withdrawDraft({ session, server: 'Staging', draft: 'summer-offers' }));
    assert.equal(withdrawn.state, DraftState.DRAFT);
    assert.equal('approver' in withdrawn, false);
    assert.equal('approvedAt' in withdrawn, false);
    refused(await driver.mergeDraft({ session, server: 'Staging', draft: 'summer-offers' }), RefusalReason.WRONG_STATE);
  });

  it('cannot be proposed again, and waits to be merged and for nobody to approve it', async () => {
    const { driver, ada: session, cy: other } = await started({ ...seeded(), drafts: seeded().drafts.slice(1) });
    assert.deepEqual(accepted(await driver.waiting({ session: other, server: 'Staging' })), { toPropose: false, toApprove: true, toMerge: false });
    accepted(await driver.approveDraft({ session, server: 'Staging', draft: 'summer-offers' }));
    refused(await driver.proposeDraft({ session: other, server: 'Staging', draft: 'summer-offers' }), RefusalReason.WRONG_STATE);
    assert.deepEqual(accepted(await driver.waiting({ session: other, server: 'Staging' })), { toPropose: false, toApprove: false, toMerge: true });
    accepted(await driver.mergeDraft({ session: other, server: 'Staging', draft: 'summer-offers' }));
    assert.deepEqual(accepted(await driver.waiting({ session: other, server: 'Staging' })), { toPropose: false, toApprove: false, toMerge: false });
  });

  it('can be held by a seed, with its approver', async () => {
    const drafts = seeded().drafts.map((each) => (each.id === 'summer-offers' ? { ...each, approver: 'cy', approvedAt: '2026-12-13T09:00:00.000Z' } : each));
    const { driver, ben: session } = await started({ ...seeded(), drafts });
    const held = await draft(driver, session);
    assert.deepEqual([held.state, held.approver, held.approvedAt], [DraftState.APPROVED, cy, '2026-12-13T09:00:00.000Z']);
    assert.deepEqual(held.hints, { mayApprove: false, mayMerge: true });
    assert.deepEqual(accepted(await driver.mergeDraft({ session, server: 'Staging', draft: 'summer-offers' })).approver, cy);
  });

  it('says in its hints that a user with the access may merge it, and nobody may approve it', async () => {
    const sessions = await started();
    const { driver } = sessions;
    assert.deepEqual((await draft(driver, sessions.ada)).hints, { mayApprove: true, mayMerge: false });
    assert.deepEqual((await draft(driver, sessions.ben)).hints, { mayApprove: false, mayMerge: false });
    accepted(await driver.approveDraft({ session: sessions.ada, server: 'Staging', draft: 'summer-offers' }));
    for (const session of [sessions.ada, sessions.ben, sessions.cy]) assert.deepEqual((await draft(driver, session)).hints, { mayApprove: false, mayMerge: true });
  });
});
