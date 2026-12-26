import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { Access, cases, casesFor, interfaceVersion, SignInMethod, unmetNeeds } from '../src/index.js';
import type { Fault, StubOptions } from './stub.js';
import { createStub } from './stub.js';

const changesWithoutUser = 'Without a signed-in user, the driver reads changes where its access says so and refuses otherwise';
const draftsWithoutUser = 'Without a signed-in user, the driver reads drafts where its access says so and refuses otherwise';
const pagedChanges = 'Changes are read a page at a time, by page number, with a total';
const pagedDrafts = 'Drafts are read a page at a time, by page number, with a total';

const detectedBy: Record<Fault, { names: string[]; options?: StubOptions }> = {
  incompatibleInterfaceVersion: { names: ['The driver states the version of the interface it was built against'] },
  invalidInterfaceVersion: { names: ['The driver states the version of the interface it was built against'] },
  namelessDriver: { names: ['The driver gives its name and its sign-in method'] },
  acceptsAnyPassword: { names: ['A wrong password is refused'] },
  namelessBranch: { names: ['Each server names its branch'] },
  branchForAnyServer: { names: ['A server the driver was not given has no branch'] },
  signOutKeepsSession: { names: ['Signing out ends one session and leaves the others'] },
  readsWhenItSaysItCannot: { names: [changesWithoutUser, draftsWithoutUser] },
  refusesReadsItSaysItAllows: { names: [changesWithoutUser, draftsWithoutUser], options: { anonymous: [Access.READ_CHANGES, Access.READ_DRAFTS] } },
  nobodyMayApprove: { names: ['Access without a signed-in user never includes proposing, approving or withdrawing'] },
  refusesWhatAccessGives: { names: ['An operation that access gives a user is never refused as not permitted'] },
  signedInUserCannotReadChanges: { names: ['Access for a signed-in user is a list of distinct members that includes reading changes'] },
  waitingAnswersNobody: { names: [changesWithoutUser] },
  actsWithoutUser: { names: ['No draft is proposed, approved or withdrawn without a signed-in user', 'No release is proposed, approved or withdrawn without a signed-in user'] },
  ignoresPageSize: { names: [pagedChanges, pagedDrafts] },
  ignoresPageNumber: { names: [pagedChanges, pagedDrafts] },
  totalCountsThePage: { names: [pagedChanges, pagedDrafts] },
  originIgnoresNamespace: { names: ['Migrations that share a level in different namespaces are kept apart'] },
  originOfAnotherLevel: { names: ['The origin of a migration that arrived names who authored it'] },
  listsOldestFirst: { names: ['The first server lists every open draft, whoever authored it, newest first', 'Changes are listed newest first'] },
  hidesDraftsOfOtherAuthors: { names: ['The first server lists every open draft, whoever authored it, newest first'] },
  authorApprovesDraft: { names: ['The author of a draft cannot approve it, whoever proposed it'] },
  proposerCannotApproveDraft: { names: ["A user who proposes someone else's draft can approve it", 'The author of a draft cannot approve it, whoever proposed it'] },
  withdrawingClosesDraft: { names: ['Withdrawing a proposed draft returns it to draft'] },
  releaseCarriesOnlyChosen: { names: ['A proposed release carries the chosen change and every available change before it'] },
  manyProposedReleases: { names: ['A server has at most one proposed release at a time'] },
  proposerApprovesRelease: { names: ['The user who proposes a release cannot approve it'] },
  withdrawingLeavesReleaseProposed: { names: ['Withdrawing a proposed release closes it'] },
  approvingLeavesChangesAvailable: { names: ['Another user can approve a proposed release, and its changes are then on the server'] },
  forgetsWhoReleased: { names: ['A change that a release carried names who proposed and who approved the release', 'A change that a release carried keeps its author and the approver of its draft'] },
  releaseNamesProposerAsApprover: { names: ['A change that a release carried names who proposed and who approved the release', 'A change that a release carried keeps its author and the approver of its draft'] },
  draftChangeNamesRelease: { names: ['A change that came from an approved draft names no release on the first server', 'A change that a release carried keeps its author and the approver of its draft'] },
  offeredChangeNamesRelease: { names: ['A change that the first server offers names no release, as an available change or in a release'] },
  originForgetsRelease: { names: ['The origin of a migration that a release carried names who proposed and who approved the release'] },
  originNamesProposerAsAuthor: { names: ['The origin of a migration from an approved draft names who authored and who approved it'] },
  hintsEveryoneMayApprove: { names: ['A hint about approving a draft agrees with who authored it', 'A hint about approving a release agrees with who proposed it'] },
  saysItReadsPackageVersions: { names: ['The driver says that it reads package versions exactly when it has the operation'], options: { packageVersions: false } },
  hidesThatItReadsPackageVersions: { names: ['The driver says that it reads package versions exactly when it has the operation'] },
  onePackageVersionForEveryChange: { names: ['A change has the package version it arrived with, on the server that has it and on the server it is available to'] },
  packageVersionForAnyChange: { names: ['A change that a server neither has nor is offered has no package version'] },
  packageVersionForAnyServer: { names: ['A change that a server neither has nor is offered has no package version'] },
  nothingEverWaits: { names: ['A draft waits to be proposed, then to be approved by a user who did not author it', 'An available change waits to be proposed, then to be approved by a user who did not propose it'] },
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

  it('leave out reading a package version for a driver without the operation', async () => {
    const reading = cases.filter((each) => each.name.includes('package version') && !each.name.startsWith('The driver says')).map((each) => each.name);
    const without = casesFor(await createStub({ packageVersions: false }).driver.capabilities()).map((each) => each.name);
    const having = casesFor(await createStub().driver.capabilities()).map((each) => each.name);
    assert.equal(reading.length, 3);
    for (const name of reading) {
      assert.ok(having.includes(name));
      assert.ok(!without.includes(name));
    }
    assert.ok(without.includes('The driver says that it reads package versions exactly when it has the operation'));
  });

  it('are exported without a test runner', () => {
    for (const file of ['../src/index.js', '../src/interface.js', '../src/cases.js', '../src/compatibility.js', '../src/version.js']) {
      const source = readFileSync(new URL(file, import.meta.url), 'utf8');
      assert.doesNotMatch(source, /node:test|vitest|jest|mocha/);
    }
  });
});

describe('A case that needs access the fixture users lack', () => {
  const drafts: Access[] = [Access.READ_DRAFTS, Access.PROPOSE_DRAFT, Access.APPROVE_DRAFT, Access.WITHDRAW_DRAFT];
  const releases: Access[] = [Access.PROPOSE_RELEASE, Access.APPROVE_RELEASE, Access.WITHDRAW_RELEASE];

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
    return cases.filter((each) => each.needs.some((need) => members.includes(need.access))).map((each) => each.name);
  }

  it('is skipped for a driver with no drafts, and the rest pass', async () => {
    const { skipped, passed } = await sorted({ drafts: false });
    assert.deepEqual(skipped, needing(drafts));
    assert.equal(skipped.length, 16);
    assert.equal(passed.length, 37);
  });

  it('is skipped for a driver with no release actions, and the rest pass', async () => {
    const { skipped, passed } = await sorted({ releases: false });
    assert.deepEqual(skipped, needing(releases));
    assert.equal(skipped.length, 15);
    assert.equal(passed.length, 38);
  });

  it('is not skipped for a driver that gives every member', async () => {
    const { skipped, passed } = await sorted({});
    assert.deepEqual(skipped, []);
    assert.equal(passed.length, 53);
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

describe('The interface version', () => {
  it('is the version in package.json', () => {
    const { version } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
    assert.equal(interfaceVersion, version);
  });
});
