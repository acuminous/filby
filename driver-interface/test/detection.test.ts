import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { Access, cases, casesFor, interfaceVersion, missingExtras, SignInMethod, unmetNeeds } from '../src/index.js';
import type { Fault, StubOptions } from './stub.js';
import { createStub } from './stub.js';

const changesWithoutUser = 'Without a signed-in user, the driver reads changes where its access says so and refuses otherwise';
const draftsWithoutUser = 'Without a signed-in user, the driver reads drafts where its access says so and refuses otherwise';
const pagedChanges = 'Changes are read a page at a time, by page number, each saying whether there are more';
const pagedDrafts = 'Drafts are read a page at a time, by page number, each saying whether there are more';
const pagedReleases = 'Releases are read a page at a time, by page number, each saying whether there are more';
const pagedAvailable = 'Available changes are read a page at a time, by page number, each saying whether there are more';
const passwordSignIn = 'A user name and password sign a user in';
const wrongPassword = 'A wrong password is refused';
const draftApprovalHint = 'A hint about approving a draft agrees with what the driver lets the user do';
const releaseApprovalHint = 'A hint about approving a release agrees with what the driver lets the user do';
const approvedDraft = 'An approved draft is not a change until it is merged';
const approvedRelease = 'An approved release is not on the server until it is merged';
const mergedRelease = 'A release that is approved and merged puts its changes on the server';
const onlyMergedUnlinked = 'Only a merged release is unlinked, and never one that the driver merged';
const unlinkedRelease = 'A release that is merged without a link to its changes is unlinked, and its changes stay available';
const laterRelease = 'A later release that the driver merges carries the changes of an unlinked release, which is then linked';
const sharedSession = 'A session that one instance starts is honoured by another instance that shares its session store';
const sharedSignOut = 'Signing out on one instance ends the session on another instance that shares its session store';
const sharedSignIn = 'A device sign-in that one instance starts is continued by another instance that shares its session store';
const sharedRenewal = 'Two instances that find access due for renewal at the same moment ask for one renewal, and both carry on';
const nobodyCreates = 'A driver that creates drafts gives nobody the access to create or update one without signing in';
const nextNumber = 'A draft made in the UI takes the next number on the branch, and its migration is named after it';
const createdProposed = 'A draft made in the UI as proposed is awaiting approval, as if its author had created it and then proposed it';
const createdWithoutUser = 'No draft is created or updated without a signed-in user';
const noChangeSet = 'A draft with no change set is not created';
const outsideFolder = 'A draft whose files would be written outside the migrations folder is not created';
const unnamedFile = 'A draft with a file that its migration does not name, or with two files of one name, is not created';
const sameNumber = 'Two drafts made in the UI take the same number, and the second is behind once the first is merged';
const updated = 'Updating a draft that is behind gives it the next number and leaves the rest of it as it was';
const staysCurrent = 'A draft stays current while nothing that arrives adds a migration to its namespace';
const onlyBehind = 'A draft is only behind when the change set that arrived is for another entity, or takes effect after its own';
const overtakenByChangeSet = 'A draft is overtaken by a change set for one of its entities that takes effect on or before its own';
const overtakenByEntity = 'A draft is overtaken by an ALTER_ENTITY or a DROP_ENTITY for one of its entities, and only behind after one for another entity';
const overtakenByUnreadable = 'A draft is overtaken by a migration that cannot be read for what it touches';
const onlyBehindUpdated = 'Only a draft that is behind can be updated';
const notMerged = 'A draft that is behind or overtaken cannot be merged';
const undeployed = 'Migrations that are merged and not deployed are listed newest first, with what each touches';
const undeployedDraft = 'A merged draft made in the UI is listed as not deployed, with what it touches';
const twoMigrations = 'A draft of two migrations gives them consecutive numbers, in the order it was given them';
const twoMerged = 'A merged draft of two migrations is one change that adds both, and each is listed as not deployed with what it touches';
const twoUpdated = 'Updating a draft of two migrations that is behind gives both the next numbers, and keeps their order';
const twoOvertaken = 'A draft of two migrations is overtaken by a change set that counts against either of them';
const twoOrNone = 'A draft of two migrations is not created when either of them would be refused alone';
const separate: StubOptions = { mergesOnApproval: false };

const detectedBy: Record<Fault, { names: string[]; options?: StubOptions }> = {
  incompatibleInterfaceVersion: { names: ['The driver states the version of the interface it was built against'] },
  invalidInterfaceVersion: { names: ['The driver states the version of the interface it was built against'] },
  namelessDriver: { names: ['The driver gives its name, its sign-in method and whether it merges on approval'] },
  acceptsAnyPassword: { names: ['A wrong password is refused'] },
  namelessBranch: { names: ['Each server names its branch'] },
  branchForAnyServer: { names: ['A server the driver was not given has no branch'] },
  signOutKeepsSession: { names: ['Signing out ends one session and leaves the others'] },
  readsWhenItSaysItCannot: { names: [changesWithoutUser, draftsWithoutUser] },
  refusesReadsItSaysItAllows: { names: [changesWithoutUser, draftsWithoutUser], options: { anonymous: [Access.READ_CHANGES, Access.READ_DRAFTS] } },
  nobodyMayApprove: { names: ['Access without a signed-in user never includes proposing, approving, merging or withdrawing'] },
  refusesWhatAccessGives: { names: ['An operation that access gives a user is never refused as not permitted'] },
  signedInUserCannotReadChanges: { names: ['Access for a signed-in user is a list of distinct members that includes reading changes'] },
  waitingAnswersNobody: { names: [changesWithoutUser] },
  actsWithoutUser: { names: ['No draft is proposed, approved, merged or withdrawn without a signed-in user', 'No release is proposed, approved, merged or withdrawn without a signed-in user', createdWithoutUser] },
  ignoresPageSize: { names: [pagedChanges, pagedDrafts, pagedReleases, pagedAvailable] },
  ignoresPageNumber: { names: [pagedChanges, pagedDrafts, pagedReleases, pagedAvailable] },
  neverSaysMore: { names: [pagedChanges, pagedDrafts, pagedReleases, pagedAvailable] },
  originIgnoresNamespace: { names: ['Migrations that share a level in different namespaces are kept apart'] },
  originOfAnotherLevel: { names: ['The origin of a migration that arrived names who authored it'] },
  listsOldestFirst: { names: ['The first server lists every open draft, whoever authored it, newest first', 'Changes are listed newest first'] },
  hidesDraftsOfOtherAuthors: { names: ['The first server lists every open draft, whoever authored it, newest first'] },
  authorApprovesDraft: { names: [draftApprovalHint] },
  withdrawingClosesDraft: { names: ['Withdrawing a proposed draft returns it to draft'] },
  releaseCarriesOnlyChosen: { names: ['A proposed release carries the chosen change and every available change before it'] },
  manyProposedReleases: { names: ['A server has at most one proposed release at a time'] },
  proposerApprovesRelease: { names: [releaseApprovalHint] },
  withdrawingLeavesReleaseProposed: { names: ['Withdrawing a proposed release closes it'] },
  approvingLeavesChangesAvailable: { names: [mergedRelease] },
  forgetsWhoReleased: { names: ['A change that a release carried names who proposed, approved and merged the release', 'A change that a release carried keeps its author and the approver of its draft'] },
  releaseNamesProposerAsApprover: { names: ['A change that a release carried names who proposed, approved and merged the release', 'A change that a release carried keeps its author and the approver of its draft'] },
  draftChangeNamesRelease: { names: ['A change that came from an approved draft names no release on the first server', 'A change that a release carried keeps its author and the approver of its draft'] },
  offeredChangeNamesRelease: { names: ['A change that the first server offers names no release, as an available change or in a release'] },
  originForgetsRelease: { names: ['The origin of a migration that a release carried names who proposed, approved and merged the release'] },
  originNamesProposerAsAuthor: { names: ['The origin of a migration from an approved draft names who authored and who approved it'] },
  hintsEveryoneMayApprove: { names: [draftApprovalHint, releaseApprovalHint] },
  approvalNotMerged: { names: ['A driver that merges on approval answers an approval of a draft with the change', 'A driver that merges on approval answers an approval of a release with the merged release'] },
  approvingMergesDraft: { names: [approvedDraft], options: separate },
  approvingMergesRelease: { names: [approvedRelease], options: separate },
  mergesUnapprovedDraft: { names: ['A draft that has not been approved cannot be merged'], options: separate },
  mergesUnapprovedRelease: { names: ['A release that has not been approved cannot be merged'], options: separate },
  mergingKeepsDraft: { names: [approvedDraft], options: separate },
  mergingLeavesChangesAvailable: { names: [approvedRelease, mergedRelease], options: separate },
  forgetsWhoMerged: { names: [approvedRelease, mergedRelease], options: separate },
  approvedReleaseAllowsAnotherProposal: { names: [approvedRelease], options: separate },
  approvedDraftCannotBeWithdrawn: { names: ['Withdrawing an approved draft returns it to draft'], options: separate },
  approvedReleaseCannotBeWithdrawn: { names: ['Withdrawing an approved release closes it'], options: separate },
  withdrawingKeepsDraftApproval: { names: ['Withdrawing an approved draft returns it to draft'], options: separate },
  hintsEveryoneMayMerge: { names: ['A hint about merging a draft agrees with what the driver lets the user do', 'A hint about merging a release agrees with what the driver lets the user do'], options: separate },
  onePackageVersionForEveryChange: { names: ['A change has the package version it arrived with, on the server that has it and on the server it is available to'] },
  packageVersionForAnyChange: { names: ['A change that a server neither has nor is offered has no package version'] },
  packageVersionForAnyServer: { names: ['A change that a server neither has nor is offered has no package version'] },
  nothingWaitsToBeMerged: { names: ['An approved draft waits to be merged, and no longer once it is merged', 'An approved release waits to be merged, and no longer once it is merged'], options: separate },
  somethingAlwaysWaitsToBeMerged: { names: ['A driver that merges on approval never has a draft waiting to be merged', 'A driver that merges on approval never has a release waiting to be merged', 'Nothing waits for anyone on a server with no drafts and no available changes'] },
  everyMergedReleaseUnlinked: { names: [onlyMergedUnlinked] },
  unlinkedNotReported: { names: [unlinkedRelease, laterRelease] },
  unlinkedChangesArrive: { names: [unlinkedRelease] },
  unlinkedForEver: { names: [laterRelease] },
  instancesKeepSessionsApart: { names: [sharedSession, sharedSignOut] },
  instancesKeepSignInsApart: { names: [sharedSignIn], options: { signIn: SignInMethod.DEVICE } },
  everyInstanceRenews: { names: [sharedRenewal] },
  ignoresPageNumberAndAlwaysSaysMore: { names: ['Changes are listed newest first'] },
  approvesApprovedDraft: { names: ['An approved draft cannot be approved again'], options: separate },
  anotherUserApprovesApprovedDraft: { names: ['An approved draft cannot be approved again'], options: separate },
  userApprovesReleaseTwice: { names: ['A user who has approved a release cannot approve it again'], options: separate },
  datesWithoutZone: { names: ['A change that arrives on the first server is available to the second', 'Proposing a draft records who proposed it and when', 'A proposed release carries the chosen change and every available change before it'] },
  otherHasNoChangeType: { names: ['A change that only edits a migration an earlier change added has the type OTHER, and adds no migration'] },
  nobodyMayCreate: { names: [nobodyCreates] },
  draftTakesNumberOne: { names: [nextNumber, updated] },
  draftKeepsGivenName: { names: [nextNumber, sameNumber, updated] },
  draftNeverProposed: { names: [createdProposed] },
  createsDraftWithNoChangeSet: { names: [noChangeSet] },
  createsDraftOutsideFolder: { names: [outsideFolder] },
  createsDraftWithUnnamedFile: { names: [unnamedFile] },
  everyDraftCurrent: { names: [sameNumber, updated, onlyBehind, overtakenByChangeSet, overtakenByEntity, overtakenByUnreadable, onlyBehindUpdated, notMerged] },
  behindAfterAnyChange: { names: [staysCurrent] },
  behindWhenOvertaken: { names: [overtakenByChangeSet, overtakenByEntity, overtakenByUnreadable, onlyBehindUpdated] },
  overtakenByLaterChangeSet: { names: [onlyBehind] },
  unreadableNeverCounts: { names: [overtakenByUnreadable] },
  updateKeepsNumber: { names: [updated] },
  updateWithdrawsProposal: { names: [updated] },
  updatesCurrentDraft: { names: [onlyBehindUpdated] },
  updatesOvertakenDraft: { names: [onlyBehindUpdated] },
  mergesBehindDraft: { names: [notMerged] },
  undeployedIgnoresDeployed: { names: [undeployed, undeployedDraft] },
  undeployedReadsLastEntry: { names: [undeployed] },
  undeployedWithoutTouches: { names: [undeployed, undeployedDraft] },
  draftHoldsFirstMigrationOnly: { names: [twoMigrations, twoMerged, twoUpdated] },
  migrationsShareNumber: { names: [twoMigrations, twoMerged, twoUpdated] },
  touchesOfFirstMigrationOnly: { names: [twoMerged, twoOvertaken] },
  updateRenumbersFirstMigrationOnly: { names: [twoUpdated] },
  checksFirstMigrationOnly: { names: [twoOrNone] },
  fileNamedByAnyMigration: { names: [twoOrNone] },
  nothingEverWaits: { names: ['A draft waits to be proposed, then to be approved, and no longer once it is merged', 'An available change waits to be proposed, then to be approved, and no longer once it is merged'] },
};

function named(name: string) {
  const found = cases.find((each) => each.name === name);
  assert.ok(found, `No case is named ${name}`);
  return found;
}

describe('The cases detect a driver that breaks a rule', () => {
  for (const [fault, { names, options = {} }] of Object.entries(detectedBy) as [Fault, { names: string[]; options?: StubOptions }][]) {
    for (const name of names) {
      it(`${fault} fails: ${name}`, async () => {
        await assert.rejects(named(name).run(createStub({ ...options, fault })), assert.AssertionError);
        await named(name).run(createStub(options));
      });
    }
  }
});

describe('The cases', () => {
  it('have distinct names', () => {
    const names = cases.map((each) => each.name);
    assert.deepEqual(names, [...new Set(names)]);
  });

  it('are chosen by what a driver can do', async () => {
    const password = casesFor(await createStub().driver.capabilities()).map((each) => each.name);
    const device = casesFor(await createStub({ signIn: SignInMethod.DEVICE }).driver.capabilities()).map((each) => each.name);
    assert.ok(password.includes('A wrong password is refused'));
    assert.ok(!device.includes('A wrong password is refused'));
    assert.ok(device.includes('A device sign-in starts with a code and a link, and waits'));
    assert.ok(!password.includes('A device sign-in starts with a code and a link, and waits'));
  });

  it('for drafts made in the UI are chosen only for a driver that creates drafts, and are added after every other case', async () => {
    const without = casesFor(await createStub({ creates: false }).driver.capabilities()).map((each) => each.name);
    const made = cases.filter((each) => !without.includes(each.name) && each.applies({ name: 'Stub', signIn: SignInMethod.PASSWORD, mergesOnApproval: true, createsDrafts: true })).map((each) => each.name);
    assert.equal(made.length, 25);
    assert.deepEqual(
      cases.slice(80).map((each) => each.name),
      made,
    );
    assert.deepEqual(without, casesFor({ name: 'Stub', signIn: SignInMethod.PASSWORD, mergesOnApproval: true }).map((each) => each.name));
    assert.equal(createStub({ creates: false }).driver.createDraft, undefined);
  });

  it('are exported without a test runner', () => {
    for (const file of ['../src/index.js', '../src/interface.js', '../src/cases.js', '../src/store-cases.js', '../src/memory-store.js', '../src/compatibility.js', '../src/version.js']) {
      const source = readFileSync(new URL(file, import.meta.url), 'utf8');
      assert.doesNotMatch(source, /node:test|vitest|jest|mocha/);
    }
  });
});

describe('A case that needs access the fixture users lack', () => {
  const drafts: Access[] = [Access.READ_DRAFTS, Access.CREATE_DRAFT, Access.UPDATE_DRAFT, Access.PROPOSE_DRAFT, Access.APPROVE_DRAFT, Access.MERGE_DRAFT, Access.WITHDRAW_DRAFT];
  const releases: Access[] = [Access.PROPOSE_RELEASE, Access.APPROVE_RELEASE, Access.MERGE_RELEASE, Access.WITHDRAW_RELEASE];

  const merging = cases.filter((each) => each.applies({ name: 'Stub', signIn: SignInMethod.PASSWORD, mergesOnApproval: true, createsDrafts: true }));

  async function sorted(options: StubOptions) {
    const fixture = createStub(options);
    const skipped: string[] = [];
    const passed: string[] = [];
    for (const each of casesFor(await fixture.driver.capabilities())) {
      const unmet = await unmetNeeds(each, fixture);
      if (unmet.length > 0) {
        skipped.push(each.name);
        continue;
      }
      await each.run(fixture);
      passed.push(each.name);
    }
    return { skipped, passed };
  }

  function needing(members: Access[]) {
    return merging.filter((each) => each.needs.some((need) => members.includes(need.access))).map((each) => each.name);
  }

  it('is skipped for a driver with no drafts, and the rest pass', async () => {
    const { skipped, passed } = await sorted({ drafts: false });
    assert.deepEqual(skipped, needing(drafts));
    assert.equal(skipped.length, 39);
    assert.equal(passed.length, 49);
  });

  it('is skipped for a driver with no release actions, and the rest pass', async () => {
    const { skipped, passed } = await sorted({ releases: false });
    assert.deepEqual(skipped, needing(releases));
    assert.equal(skipped.length, 20);
    assert.equal(passed.length, 68);
  });

  it('is not skipped for a driver that gives every member', async () => {
    const { skipped, passed } = await sorted({});
    assert.deepEqual(skipped, []);
    assert.equal(passed.length, 88);
  });

  it('names each member that is missing', async () => {
    const fixture = createStub({ drafts: false });
    assert.deepEqual(await unmetNeeds(named('Proposing a draft records who proposed it and when'), fixture), [
      { server: 'first', access: Access.READ_DRAFTS },
      { server: 'first', access: Access.PROPOSE_DRAFT },
    ]);
    assert.deepEqual(await unmetNeeds(named('A server has at most one proposed release at a time'), fixture), []);
  });
});

describe('A case that needs an optional member of the fixture', () => {
  const extra = cases.filter((each) => each.extras?.length).map((each) => each.name);

  it('names the member when the fixture lacks it', () => {
    assert.deepEqual(extra, [unlinkedRelease, laterRelease, sharedSession, sharedSignOut, sharedSignIn, sharedRenewal]);
    for (const name of [unlinkedRelease, laterRelease]) assert.deepEqual(missingExtras(named(name), createStub({ unlinked: false })), ['releaseMergesUnlinked']);
    for (const name of [sharedSession, sharedSignOut, sharedSignIn]) assert.deepEqual(missingExtras(named(name), createStub({ shared: false })), ['otherInstance']);
    assert.deepEqual(missingExtras(named(sharedRenewal), createStub({ shared: false })), ['otherInstance', 'accessExpires', 'renewals']);
  });

  it('lacks nothing when the fixture supplies the member', () => {
    for (const each of cases) assert.deepEqual(missingExtras(each, createStub()), []);
  });
});

describe('A case that needs a password', () => {
  it('fails, and is not skipped, when the fixture of a driver that signs in with a password supplies none', async () => {
    const fixture = createStub({ password: false });
    for (const name of [passwordSignIn, wrongPassword]) {
      assert.deepEqual(missingExtras(named(name), fixture), []);
      assert.deepEqual(await unmetNeeds(named(name), fixture), []);
      await assert.rejects(named(name).run(fixture), { name: 'AssertionError', message: 'A fixture for a driver that signs in with a password must supply password()' });
    }
  });

  it('does not apply to a driver that signs in another way', async () => {
    for (const signIn of [SignInMethod.DEVICE, SignInMethod.REDIRECT]) {
      const names = casesFor(await createStub({ signIn }).driver.capabilities()).map((each) => each.name);
      assert.ok(!names.includes(passwordSignIn));
      assert.ok(!names.includes(wrongPassword));
    }
  });
});

describe('The interface version', () => {
  it('is the version in package.json', () => {
    const { version } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
    assert.equal(interfaceVersion, version);
  });
});
