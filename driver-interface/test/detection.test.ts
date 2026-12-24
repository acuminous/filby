import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';
import { cases, casesFor, contractVersion } from '../src/index.js';
import type { Fault, StubOptions } from './stub.js';
import { createStub } from './stub.js';

const detectedBy: Record<Fault, string[]> = {
  wrongContractVersion: ['The driver states the contract version it implements'],
  namelessDriver: ['The driver gives its name, its sign-in method and whether it reads without a signed-in user'],
  acceptsAnyPassword: ['A wrong password is refused'],
  signOutKeepsSession: ['Signing out ends one session and leaves the others'],
  readsWhenItSaysItCannot: ['A driver that does not read without a signed-in user refuses every read'],
  actsWithoutUser: ['Nothing is proposed, approved or withdrawn without a signed-in user'],
  ignoresPageSize: ['Lists are read a page at a time'],
  listsOldestFirst: ['The first server lists every open draft, whoever authored it, newest first', 'Changes are listed newest first'],
  hidesDraftsOfOtherAuthors: ['The first server lists every open draft, whoever authored it, newest first'],
  authorApprovesDraft: ['The author of a draft cannot approve it, whoever proposed it'],
  proposerCannotApproveDraft: ["A user who proposes someone else's draft can approve it", 'The author of a draft cannot approve it, whoever proposed it'],
  withdrawingClosesDraft: ['Withdrawing a proposed draft returns it to draft'],
  releaseCarriesOnlyChosen: ['A proposed release carries the chosen change and every available change before it'],
  manyProposedReleases: ['A server has at most one proposed release at a time'],
  proposerApprovesRelease: ['The user who proposes a release cannot approve it'],
  withdrawingLeavesReleaseProposed: ['Withdrawing a proposed release closes it'],
  approvingLeavesChangesAvailable: ['Another user can approve a proposed release, and its changes are then on the server'],
  originNamesProposerAsAuthor: ['The origin of a migration names who authored and who approved it'],
  hintsEveryoneMayApprove: ['A hint about approving a draft agrees with who authored it', 'A hint about approving a release agrees with who proposed it'],
  nothingEverWaits: ['A draft waits to be proposed, then to be approved by a user who did not author it', 'An available change waits to be proposed, then to be approved by a user who did not propose it'],
};

function named(name: string) {
  const found = cases.find((each) => each.name === name);
  assert.ok(found, `No case is named ${name}`);
  return found;
}

describe('The cases detect a driver that breaks a rule', () => {
  for (const [fault, names] of Object.entries(detectedBy) as [Fault, string[]][]) {
    for (const name of names) {
      it(`${fault} fails: ${name}`, async () => {
        const options: StubOptions = { fault };
        await assert.rejects(named(name).run(createStub(options)), assert.AssertionError);
        await named(name).run(createStub());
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
    const device = casesFor(await createStub({ signIn: 'device', readsWithoutUser: true }).driver.capabilities()).map((each) => each.name);
    assert.ok(password.includes('A wrong password is refused'));
    assert.ok(!device.includes('A wrong password is refused'));
    assert.ok(device.includes('A device sign-in starts with a code and a link, and waits'));
    assert.ok(device.includes('A driver that reads without a signed-in user answers every read'));
    assert.ok(!password.includes('A driver that reads without a signed-in user answers every read'));
  });

  it('are exported with the contract version and without a test runner', () => {
    assert.equal(contractVersion, 1);
    for (const file of ['../src/index.js', '../src/cases.js']) {
      const source = readFileSync(new URL(file, import.meta.url), 'utf8');
      assert.doesNotMatch(source, /node:test|vitest|jest|mocha/);
    }
  });
});
