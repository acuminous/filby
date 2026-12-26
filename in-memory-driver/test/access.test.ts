import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Driver, Result } from '@filby/driver-interface';
import { Access, ChangeListing, DraftState, RefusalReason, ReleaseState } from '@filby/driver-interface';
import type { Configuration } from '../src/index.js';
import { createDriver } from '../src/index.js';
import { accepted, configured, everyDraftAccess, everyReleaseAccess, page, quiet, refused, seeded, signIn } from './support.js';

const all = { Staging: everyDraftAccess, Production: everyReleaseAccess };
const readOnly = { Staging: [Access.READ_CHANGES, Access.READ_DRAFTS], Production: [Access.READ_CHANGES] };

const actions: { member: Access; act(driver: Driver, session: string | undefined): Promise<Result<unknown>> }[] = [
  { member: Access.PROPOSE_DRAFT, act: (driver, session) => driver.proposeDraft({ session, server: 'Staging', draft: 'opening-dates' }) },
  { member: Access.APPROVE_DRAFT, act: (driver, session) => driver.approveDraft({ session, server: 'Staging', draft: 'summer-offers' }) },
  { member: Access.MERGE_DRAFT, act: (driver, session) => driver.mergeDraft({ session, server: 'Staging', draft: 'summer-offers' }) },
  { member: Access.WITHDRAW_DRAFT, act: (driver, session) => driver.withdrawDraft({ session, server: 'Staging', draft: 'summer-offers' }) },
  { member: Access.PROPOSE_RELEASE, act: (driver, session) => driver.proposeRelease({ session, server: 'Production', upTo: 'catalogue' }) },
  { member: Access.APPROVE_RELEASE, act: (driver, session) => driver.approveRelease({ session, server: 'Production', release: 'release-to-production' }) },
  { member: Access.MERGE_RELEASE, act: (driver, session) => driver.mergeRelease({ session, server: 'Production', release: 'release-to-production' }) },
  { member: Access.WITHDRAW_RELEASE, act: (driver, session) => driver.withdrawRelease({ session, server: 'Production', release: 'release-to-production' }) },
];

const reads: { operation: string; member: Access; read(driver: Driver, session: string | undefined): Promise<Result<unknown>> }[] = [
  { operation: 'listChanges for present changes', member: Access.READ_CHANGES, read: (driver, session) => driver.listChanges({ session, server: 'Staging', listing: ChangeListing.PRESENT, page }) },
  { operation: 'listChanges for available changes', member: Access.READ_CHANGES, read: (driver, session) => driver.listChanges({ session, server: 'Production', listing: ChangeListing.AVAILABLE, page }) },
  { operation: 'listReleases', member: Access.READ_CHANGES, read: (driver, session) => driver.listReleases({ session, server: 'Production', page }) },
  { operation: 'getOrigin', member: Access.READ_CHANGES, read: (driver, session) => driver.getOrigin({ session, server: 'Staging', namespace: 'default', level: 1 }) },
  { operation: 'listDrafts', member: Access.READ_DRAFTS, read: (driver, session) => driver.listDrafts({ session, server: 'Staging', page }) },
  { operation: 'getDraft', member: Access.READ_DRAFTS, read: (driver, session) => driver.getDraft({ session, server: 'Staging', draft: 'opening-dates' }) },
];

function without(member: Access) {
  return { Staging: everyDraftAccess.filter((each) => each !== member), Production: everyReleaseAccess.filter((each) => each !== member) };
}

function driverFor(access: Configuration['access']) {
  return createDriver(configured(access), seeded(), quiet);
}

async function snapshot(driver: Driver, session: string) {
  return {
    drafts: accepted(await driver.listDrafts({ session, server: 'Staging', page })),
    staging: accepted(await driver.listChanges({ session, server: 'Staging', listing: ChangeListing.PRESENT, page })),
    production: accepted(await driver.listChanges({ session, server: 'Production', listing: ChangeListing.PRESENT, page })),
    releases: accepted(await driver.listReleases({ session, server: 'Production', page })),
  };
}

describe('Access', () => {
  it('is exactly what the configuration gives a user on each server', async () => {
    const driver = driverFor({ users: { ada: all, cy: readOnly, ben: { Production: [Access.READ_CHANGES, Access.APPROVE_RELEASE] } } });
    const ada = await signIn(driver, 'ada');
    const ben = await signIn(driver, 'ben');
    const cy = await signIn(driver, 'cy');
    assert.deepEqual(await driver.access({ session: ada, server: 'Staging' }), everyDraftAccess);
    assert.deepEqual(await driver.access({ session: ada, server: 'Production' }), everyReleaseAccess);
    assert.deepEqual(await driver.access({ session: cy, server: 'Staging' }), [Access.READ_CHANGES, Access.READ_DRAFTS]);
    assert.deepEqual(await driver.access({ session: cy, server: 'Production' }), [Access.READ_CHANGES]);
    assert.deepEqual(await driver.access({ session: ben, server: 'Staging' }), []);
    assert.deepEqual(await driver.access({ session: ben, server: 'Production' }), [Access.READ_CHANGES, Access.APPROVE_RELEASE]);
  });

  it('is what the configuration gives nobody when there is no session or the session has ended', async () => {
    const driver = driverFor({ nobody: { Staging: [Access.READ_CHANGES, Access.READ_DRAFTS], Production: [Access.READ_CHANGES] }, users: { ada: all } });
    const ada = await signIn(driver, 'ada');
    await driver.signOut({ session: ada });
    for (const session of [undefined, ada, 'a session the driver never issued']) {
      assert.deepEqual(await driver.access({ session, server: 'Staging' }), [Access.READ_CHANGES, Access.READ_DRAFTS]);
      assert.deepEqual(await driver.access({ session, server: 'Production' }), [Access.READ_CHANGES]);
    }
  });

  it('gives a signed-in user what nobody has as well as their own', async () => {
    const driver = driverFor({ nobody: { Staging: [Access.READ_DRAFTS], Production: [Access.READ_CHANGES] }, users: { ada: { Staging: [Access.APPROVE_DRAFT, Access.READ_CHANGES], Production: [Access.READ_CHANGES] } } });
    const ada = await signIn(driver, 'ada');
    const cy = await signIn(driver, 'cy');
    assert.deepEqual(await driver.access({ session: ada, server: 'Staging' }), [Access.READ_CHANGES, Access.READ_DRAFTS, Access.APPROVE_DRAFT]);
    assert.deepEqual(await driver.access({ session: ada, server: 'Production' }), [Access.READ_CHANGES]);
    assert.deepEqual(await driver.access({ session: cy, server: 'Staging' }), [Access.READ_DRAFTS]);
    accepted(await driver.listDrafts({ session: cy, server: 'Staging', page }));
    refused(await driver.listChanges({ session: cy, server: 'Staging', listing: ChangeListing.PRESENT, page }), RefusalReason.NOT_PERMITTED);
  });

  it('is empty where the configuration gives nothing', async () => {
    const driver = driverFor({ users: { ada: all } });
    const ada = await signIn(driver, 'ada');
    const ben = await signIn(driver, 'ben');
    assert.deepEqual(await driver.access({ server: 'Staging' }), []);
    assert.deepEqual(await driver.access({ server: 'Production' }), []);
    assert.deepEqual(await driver.access({ session: ben, server: 'Staging' }), []);
    assert.deepEqual(await driver.access({ session: ada, server: 'a server the driver never held' }), []);
    assert.deepEqual(await createDriver({ users: [], servers: [{ name: 'Staging' }] }, {}, quiet).access({ server: 'Staging' }), []);
  });

  it('cannot be altered through the list the driver returns', async () => {
    const driver = driverFor({ users: { ada: all } });
    const ada = await signIn(driver, 'ada');
    (await driver.access({ session: ada, server: 'Staging' })).length = 0;
    assert.deepEqual(await driver.access({ session: ada, server: 'Staging' }), everyDraftAccess);
  });
});

describe('A signed-in user', () => {
  for (const { member, act } of actions) {
    it(`without ${member} is refused as not permitted, and nothing changes`, async () => {
      const driver = driverFor({ users: { ada: all, ben: without(member) } });
      const ada = await signIn(driver, 'ada');
      const ben = await signIn(driver, 'ben');
      const before = await snapshot(driver, ada);
      const refusal = refused(await act(driver, ben), RefusalReason.NOT_PERMITTED);
      assert.match(refusal.message, /Ben Example/);
      assert.deepEqual(await snapshot(driver, ada), before);
    });
  }

  it('with every action is not refused as not permitted for any of them', async () => {
    for (const { act } of actions) {
      const driver = driverFor({ users: { cy: all } });
      const result = await act(driver, await signIn(driver, 'cy'));
      if (!result.ok) assert.notEqual(result.refusal.reason, RefusalReason.NOT_PERMITTED);
    }
  });

  it('who can read and not act is refused every action', async () => {
    const driver = driverFor({ users: { ada: all, cy: readOnly } });
    const cy = await signIn(driver, 'cy');
    const before = await snapshot(driver, cy);
    for (const { act } of actions) refused(await act(driver, cy), RefusalReason.NOT_PERMITTED);
    assert.deepEqual(await snapshot(driver, cy), before);
  });

  it('is refused as not permitted before the driver looks for what the request names', async () => {
    const driver = driverFor({ users: { cy: readOnly } });
    const cy = await signIn(driver, 'cy');
    refused(await driver.proposeDraft({ session: cy, server: 'Staging', draft: 'a draft the driver never held' }), RefusalReason.NOT_PERMITTED);
    refused(await driver.approveRelease({ session: cy, server: 'Production', release: 'a release the driver never held' }), RefusalReason.NOT_PERMITTED);
  });

  for (const { operation, member, read } of reads) {
    it(`without ${member} is refused ${operation}`, async () => {
      const driver = driverFor({ users: { ben: without(member) } });
      refused(await read(driver, await signIn(driver, 'ben')), RefusalReason.NOT_PERMITTED);
      const permitted = driverFor({ users: { ben: all } });
      accepted(await read(permitted, await signIn(permitted, 'ben')));
    });
  }

  it('cannot propose a release to a first server, or a draft for a server with an upstream', async () => {
    const driver = driverFor({ users: { ada: all } });
    const ada = await signIn(driver, 'ada');
    refused(await driver.proposeRelease({ session: ada, server: 'Staging', upTo: 'catalogue' }), RefusalReason.NOT_PERMITTED);
    refused(await driver.proposeDraft({ session: ada, server: 'Production', draft: 'opening-dates' }), RefusalReason.NOT_PERMITTED);
    refused(await driver.listDrafts({ session: ada, server: 'Production', page }), RefusalReason.NOT_PERMITTED);
  });
});

describe('Without a signed-in user', () => {
  it('every action is refused as not signed in, whatever nobody may read', async () => {
    const driver = driverFor({ nobody: readOnly, users: { ada: all } });
    const ada = await signIn(driver, 'ada');
    await driver.signOut({ session: ada });
    for (const session of [undefined, ada, 'a session the driver never issued']) {
      for (const { act } of actions) refused(await act(driver, session), RefusalReason.NOT_SIGNED_IN);
      refused(await driver.waiting({ session, server: 'Staging' }), RefusalReason.NOT_SIGNED_IN);
    }
  });

  it('a read is answered where nobody has the access and refused as not signed in otherwise', async () => {
    const open = driverFor({ nobody: readOnly });
    const closed = driverFor({});
    for (const { read } of reads) {
      accepted(await read(open, undefined));
      refused(await read(closed, undefined), RefusalReason.NOT_SIGNED_IN);
    }
  });

  it('a draft and a release carry no hint', async () => {
    const driver = driverFor({ nobody: readOnly });
    for (const draft of accepted(await driver.listDrafts({ server: 'Staging', page })).items) assert.equal('hints' in draft, false);
    for (const release of accepted(await driver.listReleases({ server: 'Production', page })).items) assert.equal('hints' in release, false);
  });
});

describe('A request for a server the driver does not have', () => {
  it('is refused as not found', async () => {
    const driver = driverFor({ nobody: readOnly, users: { ada: all } });
    const ada = await signIn(driver, 'ada');
    const server = 'Nowhere';
    assert.match(refused(await driver.listChanges({ session: ada, server, listing: ChangeListing.PRESENT, page }), RefusalReason.NOT_FOUND).message, /Nowhere/);
    refused(await driver.listChanges({ server, listing: ChangeListing.PRESENT, page }), RefusalReason.NOT_FOUND);
    refused(await driver.listDrafts({ session: ada, server, page }), RefusalReason.NOT_FOUND);
    refused(await driver.proposeRelease({ session: ada, server, upTo: 'catalogue' }), RefusalReason.NOT_FOUND);
    refused(await driver.waiting({ session: ada, server }), RefusalReason.NOT_FOUND);
    refused(await driver.proposeRelease({ server, upTo: 'catalogue' }), RefusalReason.NOT_SIGNED_IN);
  });
});

describe('What waits for a user', () => {
  it('leaves out what the user has no access to propose or approve', async () => {
    const driver = driverFor({ users: { ada: all, ben: all, cy: readOnly } });
    const ada = await signIn(driver, 'ada');
    const ben = await signIn(driver, 'ben');
    const cy = await signIn(driver, 'cy');
    assert.deepEqual(accepted(await driver.waiting({ session: ada, server: 'Staging' })), { toPropose: true, toApprove: true, toMerge: false });
    assert.deepEqual(accepted(await driver.waiting({ session: ben, server: 'Staging' })), { toPropose: true, toApprove: false, toMerge: false });
    assert.deepEqual(accepted(await driver.waiting({ session: cy, server: 'Staging' })), { toPropose: false, toApprove: false, toMerge: false });
    assert.deepEqual(accepted(await driver.waiting({ session: ada, server: 'Production' })), { toPropose: false, toApprove: false, toMerge: false });
    assert.deepEqual(accepted(await driver.waiting({ session: ben, server: 'Production' })), { toPropose: false, toApprove: true, toMerge: false });
    assert.deepEqual(accepted(await driver.waiting({ session: cy, server: 'Production' })), { toPropose: false, toApprove: false, toMerge: false });
    accepted(await driver.withdrawRelease({ session: ada, server: 'Production', release: 'release-to-production' }));
    assert.deepEqual(accepted(await driver.waiting({ session: ada, server: 'Production' })), { toPropose: true, toApprove: false, toMerge: false });
    assert.deepEqual(accepted(await driver.waiting({ session: cy, server: 'Production' })), { toPropose: false, toApprove: false, toMerge: false });
  });
});

describe('The hint about approving', () => {
  it('is false for the author, for a user who cannot approve and for anything not proposed', async () => {
    const driver = driverFor({ users: { ada: all, ben: all, cy: readOnly } });
    const hints = async (userName: string) => {
      const session = await signIn(driver, userName);
      const drafts = accepted(await driver.listDrafts({ session, server: 'Staging', page })).items;
      const releases = accepted(await driver.listReleases({ session, server: 'Production', page })).items;
      assert.deepEqual(
        drafts.map((draft) => draft.state),
        [DraftState.PROPOSED, DraftState.DRAFT],
      );
      assert.deepEqual(
        releases.map((release) => release.state),
        [ReleaseState.PROPOSED],
      );
      return [...drafts, ...releases].map((item) => item.hints);
    };
    const no = { mayApprove: false, mayMerge: false };
    const yes = { mayApprove: true, mayMerge: false };
    assert.deepEqual(await hints('ada'), [yes, no, no]);
    assert.deepEqual(await hints('ben'), [no, no, yes]);
    assert.deepEqual(await hints('cy'), [no, no, no]);
  });
});
