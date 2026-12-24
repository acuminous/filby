import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { cases, casesFor, interfaceVersion } from '../src/index.js';
import type { Fault, StubOptions } from './stub.js';
import { createStub } from './stub.js';

const withoutUser = 'Without a signed-in user, the driver answers the reads its access lists and refuses the rest';

const detectedBy: Record<Fault, { names: string[]; options?: StubOptions }> = {
  incompatibleInterfaceVersion: { names: ['The driver states the version of the interface it was built against'] },
  invalidInterfaceVersion: { names: ['The driver states the version of the interface it was built against'] },
  namelessDriver: { names: ['The driver gives its name and its sign-in method'] },
  acceptsAnyPassword: { names: ['A wrong password is refused'] },
  signOutKeepsSession: { names: ['Signing out ends one session and leaves the others'] },
  readsWhenItSaysItCannot: { names: [withoutUser] },
  refusesReadsItSaysItAllows: { names: [withoutUser], options: { anonymous: ['READ_CHANGES', 'READ_DRAFTS'] } },
  nobodyMayApprove: { names: ['Access without a signed-in user never includes proposing, approving or withdrawing'] },
  signedInUserMayNotPropose: { names: ['Access for a signed-in user lists what that user may do on each server'] },
  waitingAnswersNobody: { names: [withoutUser] },
  actsWithoutUser: { names: ['Nothing is proposed, approved or withdrawn without a signed-in user'] },
  ignoresPageSize: { names: ['Lists are read a page at a time, by page number, with a total'] },
  ignoresPageNumber: { names: ['Lists are read a page at a time, by page number, with a total'] },
  totalCountsThePage: { names: ['Lists are read a page at a time, by page number, with a total'] },
  originIgnoresNamespace: { names: ['Migrations that share a level in different namespaces are kept apart'] },
  originOfAnotherLevel: { names: ['The origin of a migration names who authored and who approved it'] },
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
  originNamesProposerAsAuthor: { names: ['The origin of a migration names who authored and who approved it'] },
  hintsEveryoneMayApprove: { names: ['A hint about approving a draft agrees with who authored it', 'A hint about approving a release agrees with who proposed it'] },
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
    const device = casesFor(await createStub({ signIn: 'device' }).driver.capabilities()).map((each) => each.name);
    assert.ok(password.includes('A wrong password is refused'));
    assert.ok(!device.includes('A wrong password is refused'));
    assert.ok(device.includes('A device sign-in starts with a code and a link, and waits'));
    assert.ok(!password.includes('A device sign-in starts with a code and a link, and waits'));
  });

  it('are exported without a test runner', () => {
    for (const file of ['../src/index.js', '../src/cases.js', '../src/compatibility.js', '../src/version.js']) {
      const source = readFileSync(new URL(file, import.meta.url), 'utf8');
      assert.doesNotMatch(source, /node:test|vitest|jest|mocha/);
    }
  });
});

describe('The interface version', () => {
  it('is the version in package.json', () => {
    const { version } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
    assert.equal(interfaceVersion, version);
  });
});
