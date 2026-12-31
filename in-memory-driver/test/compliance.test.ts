import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Case, Fixture } from '@filby/driver-interface';
import { Access, cases, unmetNeeds } from '@filby/driver-interface';
import { registerCases } from '@filby/driver-interface/node-test';
import { createFixture } from '../src/fixture.js';
import type { Configuration } from '../src/index.js';
import { everyDraftAccess, everyReleaseAccess, everything, forBoth, quiet, roles } from './support.js';

const otherDrivers = ['A device sign-in starts with a code and a link, and waits', 'A redirect sign-in starts with a link to follow', 'A sign-in that was never started cannot be continued', 'A driver that merges on approval answers an approval of a draft with the change', 'A driver that merges on approval answers an approval of a release with the merged release', 'A driver that merges on approval never has a draft waiting to be merged', 'A driver that merges on approval never has a release waiting to be merged', 'A device sign-in that one instance starts is continued by another instance that shares its session store'];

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
const noApproving = forBoth([Access.READ_CHANGES, Access.READ_DRAFTS, Access.CREATE_DRAFT, Access.UPDATE_DRAFT, Access.PROPOSE_DRAFT, Access.MERGE_DRAFT, Access.WITHDRAW_DRAFT], [Access.READ_CHANGES, Access.PROPOSE_RELEASE, Access.MERGE_RELEASE, Access.WITHDRAW_RELEASE]);
const noMerging = forBoth([Access.READ_CHANGES, Access.READ_DRAFTS, Access.CREATE_DRAFT, Access.UPDATE_DRAFT, Access.PROPOSE_DRAFT, Access.APPROVE_DRAFT, Access.WITHDRAW_DRAFT], [Access.READ_CHANGES, Access.PROPOSE_RELEASE, Access.APPROVE_RELEASE, Access.WITHDRAW_RELEASE]);

registerCases(fixture(everything), 'An in-memory driver whose users have every access');
registerCases(fixture(visitorsRead), 'An in-memory driver that shows changes and drafts without a signed-in user');
registerCases(fixture(visitorsReadChanges), 'An in-memory driver that shows the first server and no drafts without a signed-in user');
registerCases(fixture(noDrafts), 'An in-memory driver whose users have no access to drafts');
registerCases(fixture(noReleaseActions), 'An in-memory driver whose users cannot propose, approve or withdraw a release');
registerCases(fixture(noApproving), 'An in-memory driver whose users cannot approve');
registerCases(fixture(noMerging), 'An in-memory driver whose users cannot merge');

describe('The compliance cases that are skipped', () => {
  it('are only those for other sign-in methods and for a driver that merges on approval when both users have every access', async () => {
    assert.equal(cases.length, 105);
    assert.deepEqual(await skippedNames(everything), otherDrivers);
    assert.deepEqual(await skippedNames(visitorsRead), otherDrivers);
    assert.deepEqual(await skippedNames(visitorsReadChanges), otherDrivers);
  });

  it('include every case that needs a draft when the users have no access to drafts', async () => {
    const names = await skippedNames(noDrafts);
    assert.deepEqual([...names].sort(), [...new Set([...otherDrivers, ...draftCases])].sort());
    assert.equal(names.length, 51);
  });

  it('include every case that acts on a release when the users cannot', async () => {
    const names = await skippedNames(noReleaseActions);
    assert.deepEqual([...names].sort(), [...new Set([...otherDrivers, ...releaseCases])].sort());
    assert.equal(names.length, 33);
  });

  it('include every case that approves when the users cannot', async () => {
    const names = await skippedNames(noApproving);
    assert.deepEqual([...names].sort(), [...new Set([...otherDrivers, ...needing(Access.APPROVE_DRAFT, Access.APPROVE_RELEASE)])].sort());
  });

  it('include every case that merges when the users cannot', async () => {
    const names = await skippedNames(noMerging);
    assert.deepEqual([...names].sort(), [...otherDrivers, ...needing(Access.MERGE_DRAFT, Access.MERGE_RELEASE)].sort());
  });
});
