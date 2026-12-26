import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Case, Fixture } from '@filby/driver-interface';
import { Access, cases, unmetNeeds } from '@filby/driver-interface';
import { registerCases } from '@filby/driver-interface/node-test';
import { createFixture } from './support.js';

const fixture = createFixture();

const reading = [
  'The driver states the version of the interface it was built against',
  'The driver gives its name, its sign-in method and whether it merges on approval',
  'A signed-in user is the current user',
  'Nobody is the current user without a session',
  'Signing out ends one session and leaves the others',
  'A device sign-in starts with a code and a link, and waits',
  'A sign-in that was never started cannot be continued',
  'Each server names its branch',
  'A server the driver was not given has no branch',
  'Access for a signed-in user is a list of distinct members that includes reading changes',
  'Access without a signed-in user never includes proposing, approving, merging or withdrawing',
  'Without a signed-in user, the driver reads changes where its access says so and refuses otherwise',
  'Without a signed-in user, the driver reads drafts where its access says so and refuses otherwise',
  'An operation that access gives a user is never refused as not permitted',
  'The first server lists every open draft, whoever authored it, newest first',
  'A draft with no migrations is listed',
  'A change has the package version it arrived with, on the server that has it and on the server it is available to',
  'A change that a server neither has nor is offered has no package version',
  'Without a signed-in user, the driver reads a package version where its access says it reads changes and refuses otherwise',
  'Changes are read a page at a time, by page number, each saying whether there are more',
  'Drafts are read a page at a time, by page number, each saying whether there are more',
  'A draft is read by its identifier',
  'A change that arrives on the first server is available to the second',
  'Changes are listed newest first',
  'The origin of a migration that arrived names who authored it',
  'Migrations that share a level in different namespaces are kept apart',
  'Nothing waits for anyone on a server with no drafts and no available changes',
];

const actions: Access[] = [Access.PROPOSE_DRAFT, Access.APPROVE_DRAFT, Access.MERGE_DRAFT, Access.WITHDRAW_DRAFT, Access.PROPOSE_RELEASE, Access.APPROVE_RELEASE, Access.MERGE_RELEASE, Access.WITHDRAW_RELEASE];

async function skipped(each: Case, supplied: Fixture) {
  if (!each.applies(await supplied.driver.capabilities())) return true;
  return (await unmetNeeds(each, supplied)).length > 0;
}

registerCases(fixture, 'The GitHub driver, against a stand-in for GitHub');

describe('The compliance cases', () => {
  it('run for signing in and reading, and are skipped for what the driver does not do yet', async () => {
    const ran: string[] = [];
    for (const each of cases) if (!(await skipped(each, fixture))) ran.push(each.name);
    assert.equal(cases.length, 68);
    assert.deepEqual(ran, reading);
  });

  it('are skipped only for another sign-in method, for a driver that merges on approval, or for proposing, approving, merging and withdrawing', async () => {
    const capabilities = await fixture.driver.capabilities();
    const inapplicable = cases.filter((each) => !each.applies(capabilities)).map(({ name }) => name);
    assert.deepEqual(inapplicable, [
      'A user name and password sign a user in',
      'A wrong password is refused',
      'A redirect sign-in starts with a link to follow',
      'A driver that merges on approval answers an approval of a draft with the change',
      'A driver that merges on approval answers an approval of a release with the merged release',
      'A driver that merges on approval never has a draft waiting to be merged',
      'A driver that merges on approval never has a release waiting to be merged',
    ]);
    const waiting = cases.filter((each) => each.applies(capabilities) && !reading.includes(each.name));
    assert.equal(waiting.length, 34);
    for (const each of waiting) assert.ok(each.needs.some(({ access }) => actions.includes(access)), `Expected '${each.name}' to need an action the driver does not have yet`);
  });
});
