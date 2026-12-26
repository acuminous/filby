import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import type { Change, Release, ReleaseState as State } from '@filby/driver-interface';
import { ChangeListing, RefusalReason, ReleaseState } from '@filby/driver-interface';
import { accepted, createWorld, ids, page, pipeline, refused, servers } from './support.js';

const world = createWorld();
const { github } = world;
const repository = `https://github.com/${github.repository}`;
const ada = { id: '1001', name: 'Ada Example', link: 'https://github.com/ada-example' };
const ben = { id: '1002', name: 'Ben Example', link: 'https://github.com/ben-example' };

let session: string;

function change(number: number, author = 'ada'): string {
  return github.commit('development', { author, message: `Change ${number}`, changes: { [`migrations/000${number}.change.yaml`]: `- ${number}`, 'package.json': `{ "version": "1.0.${number}" }` } });
}

function release(base: string, head: string, { proposer = 'ada', approver = 'ben', merger = 'ada' } = {}): { number: number; merge: string } {
  const number = github.open({ base, user: proposer, title: `Release to ${base}`, head });
  github.review(number, approver, 'APPROVED');
  return { number, merge: github.accept(number, { by: merger, method: 'merge', message: `Release to ${base}` }) };
}

async function changes(server: string, listing: ChangeListing, as = session): Promise<Change[]> {
  return accepted(await world.driver.listChanges({ session: as, server, listing, page })).items;
}

async function releases(server = 'staging', state?: State, as = session): Promise<Release[]> {
  return accepted(await world.driver.listReleases({ session: as, server, page, ...(state && { state }) })).items;
}

describe('A server that receives releases', () => {
  let one: string;
  let two: string;
  let three: string;
  let four: string;
  let five: string;
  let first: { number: number; merge: string };

  beforeEach(async () => {
    github.reset();
    world.restart({}, servers);
    session = await world.signIn('ada');
    one = change(1);
    github.branch('staging', one);
    two = change(2, 'ben');
    three = change(3);
    four = change(4);
    first = release('staging', three);
    five = change(5);
  });

  it('has the changes that its releases carried, and those its branch shared with the upstream from the start', async () => {
    const present = await changes('staging', ChangeListing.PRESENT);
    assert.deepEqual(ids(present), [three, two, one]);
    assert.deepEqual(
      present.map(({ author }) => author.name),
      ['Ada Example', 'Ben Example', 'Ada Example'],
    );
    assert.equal(accepted(await world.driver.listChanges({ session, server: 'staging', listing: ChangeListing.PRESENT, page })).items.length, 3);
  });

  it('names who proposed, approved and merged the release that carried each change, and when it was merged', async () => {
    const [newer, older, shared] = await changes('staging', ChangeListing.PRESENT);
    const carried = { proposer: ada, proposedAt: '2026-11-01T09:05:00Z', approvals: [{ approver: ben, approvedAt: '2026-11-01T09:06:00Z' }], merger: ada };
    assert.deepEqual(newer?.release, carried);
    assert.deepEqual(older?.release, carried);
    assert.equal(newer?.since, '2026-11-01T09:07:00Z');
    assert.equal(older?.since, '2026-11-01T09:07:00Z');
    assert.equal(shared?.release, undefined);
    assert.equal(shared?.since, '2026-11-01T09:01:00Z');
    for (const each of await changes('development', ChangeListing.PRESENT)) assert.equal(each.release, undefined);
  });

  it('is offered the changes that its upstream has and it lacks', async () => {
    const available = await changes('staging', ChangeListing.AVAILABLE);
    assert.deepEqual(ids(available), [five, four]);
    for (const each of available) assert.equal(each.release, undefined);
    assert.equal(available[1]?.since, '2026-11-01T09:04:00Z');
    assert.deepEqual(await changes('development', ChangeListing.AVAILABLE), []);
  });

  it('carries each release up to the change it was proposed at, however many releases there have been', async () => {
    const second = release('staging', four, { proposer: 'ben', approver: 'ada', merger: 'ben' });
    const present = await changes('staging', ChangeListing.PRESENT);
    assert.deepEqual(ids(present), [four, three, two, one]);
    assert.deepEqual(
      present.map((each) => each.release?.proposer.name),
      ['Ben Example', 'Ada Example', 'Ada Example', undefined],
    );
    assert.deepEqual(ids(await changes('staging', ChangeListing.AVAILABLE)), [five]);
    assert.deepEqual(ids(await releases()), [String(second.number), String(first.number)]);
  });

  it('names the user who merged a release that had no pull request as its proposer and its merger', async () => {
    const merge = github.merge('staging', five, { author: 'ben', message: 'Merge development into staging' });
    const [newest] = await changes('staging', ChangeListing.PRESENT);
    assert.equal(newest?.id, five);
    assert.deepEqual(newest?.release, { proposer: ben, proposedAt: '2026-11-01T09:10:00Z', approvals: [], merger: ben });
    assert.notEqual(newest?.id, merge);
  });

  it('has nothing, and is offered everything, while its branch does not exist', async () => {
    world.restart({}, [servers[0] as (typeof servers)[0], { id: 'staging', name: 'Staging', source: { branch: 'not-created-yet' }, upstream: 'development' }]);
    session = await world.signIn('ada');
    assert.deepEqual(await changes('staging', ChangeListing.PRESENT), []);
    assert.deepEqual(ids(await changes('staging', ChangeListing.AVAILABLE)), [five, four, three, two, one]);
    assert.deepEqual(await releases(), []);
  });

  it('reads the package version of a change it has or is offered', async () => {
    for (const [id, version] of [
      [five, '1.0.5'],
      [one, '1.0.1'],
    ] as const)
      assert.deepEqual(accepted(await world.driver.getPackageVersion({ session, server: 'staging', change: id })), { version });
  });

  it('gives the origin of a migration it has with the release that carried it, and none for a migration it lacks', async () => {
    const carried = accepted(await world.driver.getOrigin({ session, server: 'staging', namespace: 'default', level: 2 }));
    assert.deepEqual(carried.author, ben);
    assert.deepEqual(carried.release?.proposer, ada);
    assert.deepEqual(carried.release?.approvals, [{ approver: ben, approvedAt: '2026-11-01T09:06:00Z' }]);
    assert.equal(accepted(await world.driver.getOrigin({ session, server: 'staging', namespace: 'default', level: 1 })).release, undefined);
    refused(await world.driver.getOrigin({ session, server: 'staging', namespace: 'default', level: 4 }), RefusalReason.NOT_FOUND);
    assert.equal(accepted(await world.driver.getOrigin({ session, server: 'development', namespace: 'default', level: 2 })).release, undefined);
  });

  it('lists a merged release with its changes, its approvals and who merged it', async () => {
    const [merged] = await releases();
    assert.deepEqual(
      { ...merged, changes: ids(merged?.changes ?? []) },
      {
        id: String(first.number),
        server: 'staging',
        state: ReleaseState.MERGED,
        changes: [three, two],
        name: `#${first.number}`,
        link: `${repository}/pull/${first.number}`,
        proposer: ada,
        proposedAt: '2026-11-01T09:05:00Z',
        approvals: [{ approver: ben, approvedAt: '2026-11-01T09:06:00Z' }],
        merger: ada,
        mergedAt: '2026-11-01T09:08:00Z',
        hints: { mayApprove: false, mayMerge: false },
      },
    );
    for (const each of merged?.changes ?? []) assert.equal(each.release, undefined);
  });

  it('lists an open release as proposed, then as approved while GitHub says it is, with every approval that stands', async () => {
    const number = github.open({ base: 'staging', user: 'ben', title: 'Release to staging', head: five });
    const [proposed] = await releases();
    assert.equal(proposed?.id, String(number));
    assert.equal(proposed?.state, ReleaseState.PROPOSED);
    assert.deepEqual(ids(proposed?.changes ?? []), [five, four]);
    assert.deepEqual(proposed?.approvals, []);
    assert.equal(proposed?.merger, undefined);
    assert.equal(proposed?.mergedAt, undefined);
    assert.deepEqual(proposed?.proposer, ben);
    github.review(number, 'ada', 'APPROVED');
    github.review(number, 'cy', 'APPROVED');
    const [approved] = await releases();
    assert.equal(approved?.state, ReleaseState.APPROVED);
    assert.deepEqual(approved?.approvals, [
      { approver: ada, approvedAt: '2026-11-01T09:11:00Z' },
      { approver: { id: '1003', name: 'cy-example', link: 'https://github.com/cy-example' }, approvedAt: '2026-11-01T09:12:00Z' },
    ]);
    github.review(number, 'cy', 'CHANGES_REQUESTED');
    const [disputed] = await releases();
    assert.equal(disputed?.state, ReleaseState.PROPOSED);
    assert.deepEqual(disputed?.approvals, [{ approver: ada, approvedAt: '2026-11-01T09:11:00Z' }]);
    assert.deepEqual(ids(await changes('staging', ChangeListing.AVAILABLE)), [five, four]);
    assert.deepEqual(ids(await changes('staging', ChangeListing.PRESENT)), [three, two, one]);
  });

  it('hints that a user may approve an open release they did not propose and have not approved', async () => {
    const number = github.open({ base: 'staging', user: 'ben', title: 'Release to staging', head: five });
    const benSession = await world.signIn('ben');
    const hint = async (as: string) => (await releases('staging', undefined, as))[0]?.hints;
    assert.deepEqual(await hint(session), { mayApprove: true, mayMerge: false });
    assert.deepEqual(await hint(benSession), { mayApprove: false, mayMerge: false });
    github.review(number, 'ada', 'APPROVED');
    assert.deepEqual(await hint(session), { mayApprove: false, mayMerge: true });
    assert.deepEqual(await hint(benSession), { mayApprove: false, mayMerge: true });
    github.setRules('staging', [{ type: 'pull_request', parameters: { required_approving_review_count: 1, allowed_merge_methods: ['squash'] } }]);
    assert.deepEqual(await hint(benSession), { mayApprove: false, mayMerge: false });
  });

  it('lists a release that was closed without merging as withdrawn, with the changes it would have carried', async () => {
    const number = github.open({ base: 'staging', user: 'ben', title: 'Release to staging', head: four });
    github.close(number);
    const [withdrawn] = await releases();
    assert.equal(withdrawn?.state, ReleaseState.WITHDRAWN);
    assert.deepEqual(ids(withdrawn?.changes ?? []), [four]);
    assert.equal(withdrawn?.merger, undefined);
    assert.deepEqual(ids(await changes('staging', ChangeListing.AVAILABLE)), [five, four]);
  });

  it('lists releases by state, newest first, and leaves out a pull request that is still a draft', async () => {
    const withdrawn = github.open({ base: 'staging', user: 'ben', title: 'Withdrawn', head: four });
    github.close(withdrawn);
    const approved = github.open({ base: 'staging', user: 'ben', title: 'Approved', head: four });
    github.review(approved, 'ada', 'APPROVED');
    github.open({ base: 'staging', user: 'ben', title: 'Not ready', head: five, draft: true });
    github.open({ base: 'development', user: 'ben', title: 'A draft for the first server', changes: { 'src/index.js': '//' } });
    assert.deepEqual(ids(await releases()), [String(approved), String(withdrawn), String(first.number)]);
    assert.deepEqual(ids(await releases('staging', ReleaseState.MERGED)), [String(first.number)]);
    assert.deepEqual(ids(await releases('staging', ReleaseState.WITHDRAWN)), [String(withdrawn)]);
    assert.deepEqual(ids(await releases('staging', ReleaseState.APPROVED)), [String(approved)]);
    assert.deepEqual(ids(await releases('staging', ReleaseState.PROPOSED)), []);
    assert.deepEqual(accepted(await world.driver.listReleases({ session, server: 'staging', page: { number: 2, size: 2 } })), { items: [(await releases())[2]], more: false });
    assert.equal(accepted(await world.driver.listReleases({ session, server: 'staging', page: { number: 1, size: 2 } })).more, true);
  });

  it('has no drafts, and the first server has no releases', async () => {
    github.open({ base: 'staging', user: 'ben', title: 'Release to staging', head: five });
    assert.deepEqual(accepted(await world.driver.listDrafts({ session, server: 'staging', page })), { items: [], more: false });
    assert.deepEqual(accepted(await world.driver.listReleases({ session, server: 'development', page })), { items: [], more: false });
    refused(await world.driver.getDraft({ session, server: 'staging', draft: '2' }), RefusalReason.NOT_FOUND);
  });
});

describe('A pipeline of three servers', () => {
  let zero: string;
  let one: string;
  let two: string;
  let three: string;

  beforeEach(async () => {
    github.reset();
    world.restart({}, pipeline);
    session = await world.signIn('ada');
    zero = change(0);
    github.branch('staging', zero);
    github.branch('production', zero);
    one = change(1);
    two = change(2, 'ben');
    const toStaging = release('staging', two);
    release('production', toStaging.merge, { proposer: 'ben', approver: 'ada', merger: 'ben' });
    three = change(3);
    release('staging', three, { proposer: 'ada', approver: 'ben', merger: 'ben' });
  });

  it('gives the last server the changes that reached it through the server before it', async () => {
    const present = await changes('production', ChangeListing.PRESENT);
    assert.deepEqual(ids(present), [two, one, zero]);
    assert.deepEqual(
      present.map((each) => each.release && { proposer: each.release.proposer.name, merger: each.release.merger.name }),
      [{ proposer: 'Ben Example', merger: 'Ben Example' }, { proposer: 'Ben Example', merger: 'Ben Example' }, undefined],
    );
    assert.equal(present[0]?.since, '2026-11-01T09:10:00Z');
  });

  it('offers the last server what the server before it has, with the release that carried it there', async () => {
    const [available, ...rest] = await changes('production', ChangeListing.AVAILABLE);
    assert.deepEqual(rest, []);
    assert.equal(available?.id, three);
    assert.deepEqual(available?.release, { proposer: ada, proposedAt: '2026-11-01T09:13:00Z', approvals: [{ approver: ben, approvedAt: '2026-11-01T09:14:00Z' }], merger: ben });
    assert.equal(available?.since, '2026-11-01T09:15:00Z');
    assert.deepEqual(await changes('staging', ChangeListing.AVAILABLE), []);
    assert.deepEqual(ids(await changes('staging', ChangeListing.PRESENT)), [three, two, one, zero]);
  });

  it('lists the changes of a release to the last server with the release that carried each to the server before it', async () => {
    const [merged] = await releases('production');
    assert.deepEqual(ids(merged?.changes ?? []), [two, one]);
    assert.deepEqual(
      merged?.changes.map((each) => each.release?.proposer.name),
      ['Ada Example', 'Ada Example'],
    );
    assert.deepEqual(merged?.merger, ben);
  });

  it('does not offer the last server a change that has only reached the first', async () => {
    const four = change(4);
    assert.deepEqual(ids(await changes('production', ChangeListing.AVAILABLE)), [three]);
    assert.deepEqual(ids(await changes('staging', ChangeListing.AVAILABLE)), [four]);
    refused(await world.driver.getPackageVersion({ session, server: 'production', change: four }), RefusalReason.NOT_FOUND);
    assert.deepEqual(accepted(await world.driver.getPackageVersion({ session, server: 'production', change: three })), { version: '1.0.3' });
  });
});
