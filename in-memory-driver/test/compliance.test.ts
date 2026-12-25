import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Case, Fixture } from '@filby/driver-interface';
import { Access, cases, unmetNeeds } from '@filby/driver-interface';
import { registerCases } from '@filby/driver-interface/node-test';
import { createFixture } from '../src/fixture.js';
import type { Configuration } from '../src/index.js';
import { everyDraftAccess, everyReleaseAccess, everything, forBoth, quiet, roles } from './support.js';

const otherSignInMethods = ['A device sign-in starts with a code and a link, and waits', 'A redirect sign-in starts with a link to follow', 'A sign-in that was never started cannot be continued'];

const draftCases = cases.filter((each) => each.needs.some((need) => need.server === 'first')).map((each) => each.name);
const releaseCases = cases.filter((each) => each.needs.some((need) => need.server === 'second')).map((each) => each.name);
const needing = (...members: Access[]) => cases.filter((each) => each.needs.some((need) => members.includes(need.access))).map((each) => each.name);

const fixture = (configuration: Configuration) => createFixture(configuration, roles, quiet);

async function skipped(each: Case, supplied: Fixture) {
  if (!each.applies(await supplied.driver.capabilities())) return true;
  return (await unmetNeeds(each, supplied)).length > 0;
}

async function skippedNames(configuration: Configuration) {
  const supplied = fixture(configuration);
  const names: string[] = [];
  for (const each of cases) if (await skipped(each, supplied)) names.push(each.name);
  return names;
}

const visitorsRead = forBoth(everyDraftAccess, everyReleaseAccess, { Staging: [Access.READ_CHANGES, Access.READ_DRAFTS], Production: [Access.READ_CHANGES] });
const visitorsReadChanges = forBoth(everyDraftAccess, everyReleaseAccess, { Staging: [Access.READ_CHANGES] });
const noDrafts = forBoth([Access.READ_CHANGES], everyReleaseAccess);
const noReleaseActions = forBoth(everyDraftAccess, [Access.READ_CHANGES]);
const noApproving = forBoth([Access.READ_CHANGES, Access.READ_DRAFTS, Access.PROPOSE_DRAFT, Access.WITHDRAW_DRAFT], [Access.READ_CHANGES, Access.PROPOSE_RELEASE, Access.WITHDRAW_RELEASE]);

registerCases(fixture(everything), 'An in-memory driver whose users have every access');
registerCases(fixture(visitorsRead), 'An in-memory driver that shows changes and drafts without a signed-in user');
registerCases(fixture(visitorsReadChanges), 'An in-memory driver that shows the first server and no drafts without a signed-in user');
registerCases(fixture(noDrafts), 'An in-memory driver whose users have no access to drafts');
registerCases(fixture(noReleaseActions), 'An in-memory driver whose users cannot propose, approve or withdraw a release');
registerCases(fixture(noApproving), 'An in-memory driver whose users cannot approve');

describe('The compliance cases that are skipped', () => {
  it('are only those for other sign-in methods when both users have every access', async () => {
    assert.equal(cases.length, 52);
    assert.deepEqual(await skippedNames(everything), otherSignInMethods);
    assert.deepEqual(await skippedNames(visitorsRead), otherSignInMethods);
    assert.deepEqual(await skippedNames(visitorsReadChanges), otherSignInMethods);
  });

  it('include every case that needs a draft when the users have no access to drafts', async () => {
    const names = await skippedNames(noDrafts);
    assert.deepEqual([...names].sort(), [...otherSignInMethods, ...draftCases].sort());
    assert.equal(names.length, 19);
  });

  it('include every case that acts on a release when the users cannot', async () => {
    const names = await skippedNames(noReleaseActions);
    assert.deepEqual([...names].sort(), [...otherSignInMethods, ...releaseCases].sort());
    assert.equal(names.length, 18);
  });

  it('include every case that approves when the users cannot', async () => {
    const names = await skippedNames(noApproving);
    assert.deepEqual([...names].sort(), [...otherSignInMethods, ...needing(Access.APPROVE_DRAFT, Access.APPROVE_RELEASE)].sort());
  });
});
