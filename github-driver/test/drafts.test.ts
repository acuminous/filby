import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import type { Draft } from '@filby/driver-interface';
import { ChangeType, DraftState, RefusalReason } from '@filby/driver-interface';
import { accepted, createWorld, ids, page, refused } from './support.js';

const world = createWorld();
const { github } = world;
const repository = `https://github.com/${github.repository}`;
const ada = { id: '1001', name: 'Ada Example', link: 'https://github.com/ada-example' };
const ben = { id: '1002', name: 'Ben Example', link: 'https://github.com/ben-example' };
const lastPushRule = [{ type: 'pull_request', ruleset_source_type: 'Repository', ruleset_source: 'example/reference-data', ruleset_id: 42, parameters: { required_approving_review_count: 1, dismiss_stale_reviews_on_push: false, require_code_owner_review: false, require_last_push_approval: true, required_review_thread_resolution: false } }];

let sessions: Record<'ada' | 'ben' | 'cy', string>;

async function drafts(as: 'ada' | 'ben' | 'cy' = 'ada'): Promise<Draft[]> {
  return accepted(await world.driver.listDrafts({ session: sessions[as], server: 'development', page })).items;
}

async function draft(id: number, as: 'ada' | 'ben' | 'cy' = 'ada'): Promise<Draft> {
  return accepted(await world.driver.getDraft({ session: sessions[as], server: 'development', draft: String(id) }));
}

describe('The drafts for the first server', () => {
  beforeEach(async () => {
    github.reset();
    world.restart();
    github.commit('development', { author: 'ada', message: 'Seed', changes: { 'migrations/0001.seed.yaml': '- seed' } });
    github.branch('staging', 'development');
    sessions = { ada: await world.signIn('ada'), ben: await world.signIn('ben'), cy: await world.signIn('cy') };
  });

  it('are the open pull requests against its branch, newest first', async () => {
    const older = github.open({ base: 'development', user: 'ben', title: 'Parks', body: 'Adds the parks.', draft: true, changes: { 'migrations/0002.parks.yaml': '- parks', 'migrations/0001.seed.yaml': '- seed, corrected' } });
    const closed = github.open({ base: 'development', user: 'ben', title: 'Closed', changes: { 'src/closed.js': '//' } });
    github.close(closed);
    github.open({ base: 'staging', user: 'ben', title: 'Release to staging', head: 'development' });
    const newer = github.open({ base: 'development', user: 'ada', title: 'Prices', draft: true, changes: { 'src/prices.js': '//', 'migrations/0003.prices.yaml': '- prices' } });
    const head = github.head('development');
    const [first, second, ...rest] = await drafts();
    assert.deepEqual(rest, []);
    assert.deepEqual(ids([first as Draft, second as Draft]), [String(newer), String(older)]);
    assert.deepEqual(second, {
      id: String(older),
      title: 'Parks',
      comment: 'Adds the parks.',
      migrations: [{ namespace: 'default', level: 2, name: '0002.parks.yaml', link: second?.migrations[0]?.link }],
      changeTypes: [ChangeType.MIGRATIONS, ChangeType.OTHER],
      link: `${repository}/pull/${older}`,
      state: DraftState.DRAFT,
      author: ben,
      preparedAt: '2026-11-01T09:03:00Z',
      hints: { mayApprove: false, mayMerge: false },
    });
    assert.match(second?.migrations[0]?.link ?? '', new RegExp(`^${repository}/blob/[0-9a-f]{40}/migrations/0002\\.parks\\.yaml$`));
    assert.ok(!second?.migrations[0]?.link?.includes(head as string));
    assert.equal(first?.comment, '');
    assert.deepEqual(first?.changeTypes, [ChangeType.MIGRATIONS, ChangeType.CODE]);
  });

  it('have the type for other changes when the pull request changes no file', async () => {
    github.open({ base: 'development', user: 'ben', title: 'Nothing', draft: true, changes: {} });
    const [draft] = await drafts();
    assert.deepEqual([draft?.migrations, draft?.changeTypes], [[], [ChangeType.OTHER]]);
  });

  it('are proposed once the pull request is ready for review, by the user who marked it ready', async () => {
    const number = github.open({ base: 'development', user: 'ben', title: 'Parks', draft: true, changes: { 'src/index.js': '//' } });
    assert.equal((await draft(number)).proposer, undefined);
    github.ready(number, 'cy');
    const proposed = await draft(number);
    assert.equal(proposed.state, DraftState.PROPOSED);
    assert.deepEqual(proposed.proposer, { id: '1003', name: 'cy-example', link: 'https://github.com/cy-example' });
    assert.equal(proposed.proposedAt, '2026-11-01T09:04:00Z');
    assert.deepEqual(proposed.author, ben);
    assert.deepEqual(await drafts(), [proposed]);
  });

  it('are proposed by their author when the pull request was opened ready for review', async () => {
    const number = github.open({ base: 'development', user: 'ben', title: 'Parks', changes: { 'src/index.js': '//' } });
    const proposed = await draft(number);
    assert.equal(proposed.state, DraftState.PROPOSED);
    assert.deepEqual(proposed.proposer, ben);
    assert.equal(proposed.proposedAt, proposed.preparedAt);
  });

  it('are approved while GitHub says the pull request is approved, and name the first approver whose review stands', async () => {
    const number = github.open({ base: 'development', user: 'ben', title: 'Parks', changes: { 'src/index.js': '//' } });
    github.review(number, 'cy', 'COMMENTED');
    assert.equal((await draft(number)).state, DraftState.PROPOSED);
    github.review(number, 'ada', 'APPROVED');
    github.review(number, 'cy', 'APPROVED');
    github.review(number, 'ada', 'COMMENTED');
    const approved = await draft(number);
    assert.equal(approved.state, DraftState.APPROVED);
    assert.deepEqual(approved.approver, ada);
    assert.equal(approved.approvedAt, '2026-11-01T09:05:00Z');
    github.review(number, 'ada', 'CHANGES_REQUESTED');
    const disputed = await draft(number);
    assert.equal(disputed.state, DraftState.PROPOSED);
    assert.equal(disputed.approver, undefined);
    github.review(number, 'ada', 'DISMISSED');
    assert.deepEqual((await draft(number)).approver, { id: '1003', name: 'cy-example', link: 'https://github.com/cy-example' });
    github.review(number, 'cy', 'DISMISSED');
    const again = await draft(number);
    assert.equal(again.state, DraftState.PROPOSED);
    assert.equal(again.approver, undefined);
    assert.equal(again.approvedAt, undefined);
  });

  it('are not approved while the pull request is a draft, whatever its reviews', async () => {
    const number = github.open({ base: 'development', user: 'ben', title: 'Parks', draft: true, changes: { 'src/index.js': '//' } });
    github.review(number, 'ada', 'APPROVED');
    const found = await draft(number);
    assert.equal(found.state, DraftState.DRAFT);
    assert.equal(found.approver, undefined);
  });

  it('is not approved by a review that GitHub accepts and does not count', async () => {
    const number = github.open({ base: 'development', user: 'ben', title: 'Parks', changes: { 'src/index.js': '//' } });
    github.push(number, { author: 'cy', message: 'A correction', changes: { 'src/index.js': '// corrected' } });
    github.setRules('development', lastPushRule);
    github.review(number, 'cy', 'APPROVED');
    const found = await draft(number);
    assert.equal(found.state, DraftState.PROPOSED);
    assert.equal(found.approver, undefined);
    assert.deepEqual(found.hints, { mayApprove: true, mayMerge: false });
    github.review(number, 'ada', 'APPROVED');
    assert.equal((await draft(number)).state, DraftState.APPROVED);
  });

  it('hint that anyone but the author may approve a proposed draft, and that anyone who can write may merge an approved one', async () => {
    const number = github.open({ base: 'development', user: 'ben', title: 'Parks', draft: true, changes: { 'src/index.js': '//' } });
    const hints = async () => ({ ada: (await draft(number, 'ada')).hints, ben: (await draft(number, 'ben')).hints, listed: (await drafts('ada'))[0]?.hints });
    const no = { mayApprove: false, mayMerge: false };
    assert.deepEqual(await hints(), { ada: no, ben: no, listed: no });
    github.ready(number, 'ben');
    assert.deepEqual(await hints(), { ada: { mayApprove: true, mayMerge: false }, ben: no, listed: { mayApprove: true, mayMerge: false } });
    github.review(number, 'ada', 'APPROVED');
    const merge = { mayApprove: false, mayMerge: true };
    assert.deepEqual(await hints(), { ada: merge, ben: merge, listed: merge });
    github.setRules('development', [{ type: 'pull_request', parameters: { required_approving_review_count: 1, allowed_merge_methods: ['merge', 'rebase'] } }]);
    assert.deepEqual(await hints(), { ada: no, ben: no, listed: no });
    github.setRules('development', []);
    github.setAccess('ben', 'read');
    world.clock.now += 31_000;
    assert.deepEqual((await draft(number, 'ben')).hints, no);
  });

  it('hint that the last user to push may not approve where the branch requires another user to approve the last push', async () => {
    const number = github.open({ base: 'development', user: 'ben', title: 'Parks', changes: { 'src/index.js': '//' } });
    github.push(number, { author: 'cy', message: 'A correction', changes: { 'src/index.js': '// corrected' } });
    assert.equal((await draft(number, 'cy')).hints?.mayApprove, true);
    github.setRules('development', lastPushRule);
    assert.equal((await draft(number, 'cy')).hints?.mayApprove, false);
    assert.equal((await draft(number, 'ada')).hints?.mayApprove, true);
    assert.equal((await draft(number, 'ben')).hints?.mayApprove, false);
  });

  it('treat a branch whose rules GitHub will not show as having none', async () => {
    const number = github.open({ base: 'development', user: 'ben', title: 'Parks', changes: { 'src/index.js': '//' } });
    github.push(number, { author: 'cy', message: 'A correction', changes: { 'src/index.js': '// corrected' } });
    github.setRules('development', 'unavailable');
    assert.equal((await draft(number, 'cy')).hints?.mayApprove, true);
    assert.equal((await draft(number, 'ben')).hints?.mayApprove, false);
    assert.equal(github.made(/\/rules\/branches\/development/, 403) > 0, true);
  });

  it('cannot be read when GitHub answers whether a pull request is approved with an error beside what it did find', async () => {
    const number = github.open({ base: 'development', user: 'ben', title: 'Parks', changes: { 'migrations/0002.parks.yaml': '- parks' } });
    github.review(number, 'ada', 'APPROVED');
    const partial = { data: { repository: { pullRequest: null, pullRequests: { nodes: [] } } }, errors: [{ type: 'SERVICE_UNAVAILABLE', message: 'Something went wrong while executing your query' }] };
    github.answerNext(/^POST \/graphql One$/, [200, partial]);
    await assert.rejects(draft(number), /^Error: GitHub did not say whether a pull request is approved: Something went wrong while executing your query$/);
    github.answerNext(/^POST \/graphql Open$/, [200, partial]);
    await assert.rejects(drafts(), /GitHub did not say whether a pull request is approved: Something went wrong/);
    assert.equal((await draft(number)).state, DraftState.APPROVED);
    assert.equal((await drafts())[0]?.state, DraftState.APPROVED);
  });

  it('are not found once closed or merged, against another branch, or by an identifier that is not a number', async () => {
    const closed = github.open({ base: 'development', user: 'ben', title: 'Closed', changes: { 'src/closed.js': '//' } });
    github.close(closed);
    const merged = github.open({ base: 'development', user: 'ben', title: 'Merged', changes: { 'src/merged.js': '//' } });
    github.accept(merged, { by: 'ada', method: 'squash', message: 'Merged (#2)' });
    const release = github.open({ base: 'staging', user: 'ben', title: 'Release to staging', head: 'development' });
    for (const id of [closed, merged, release, 999]) refused(await world.driver.getDraft({ session: sessions.ada, server: 'development', draft: String(id) }), RefusalReason.NOT_FOUND);
    github.forget();
    for (const id of ['parks', '1/files', '', '0', '-1']) refused(await world.driver.getDraft({ session: sessions.ada, server: 'development', draft: id }), RefusalReason.NOT_FOUND);
    assert.equal(github.made(/\/pulls\//), 0);
    assert.deepEqual(await drafts(), []);
  });
});
