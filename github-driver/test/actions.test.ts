import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import type { Change, Draft, Result } from '@filby/driver-interface';
import { Access, ChangeListing, ChangeType, DraftState, RefusalReason, ReleaseState } from '@filby/driver-interface';
import { accepted, createWorld, ids, page, pipeline, refused, servers } from './support.js';

const world = createWorld();
const { github } = world;
const ada = { id: '1001', name: 'Ada Example', link: 'https://github.com/ada-example' };
const ben = { id: '1002', name: 'Ben Example', link: 'https://github.com/ben-example' };
const cy = { id: '1003', name: 'cy-example', link: 'https://github.com/cy-example' };
const reviewRule = (parameters: Record<string, unknown> = {}) => [{ type: 'pull_request', parameters: { required_approving_review_count: 1, ...parameters } }];
const nothing = { toPropose: false, toApprove: false, toMerge: false };

let sessions: Record<'ada' | 'ben' | 'cy', string>;

function change(number: number, author = 'ada'): string {
  return github.commit('development', { author, message: `Change ${number}\n\nComment ${number}`, changes: { [`migrations/000${number}.change.yaml`]: `- ${number}` } });
}

function prepared(user = 'ben', draft = true): string {
  return String(github.open({ base: 'development', user, title: 'Parks', body: 'Adds two parks', draft, changes: { 'migrations/0009.parks.yaml': '- parks' } }));
}

function drafted(result: Result<Change | Draft>): Draft {
  const value = accepted(result);
  if (!('state' in value)) assert.fail('Expected a draft and was given a change');
  return value;
}

function written() {
  return github.written().map(({ method, path, body }) => ({ method, path: path.replace(`/repos/${github.repository}`, ''), body }));
}

async function waiting(as: 'ada' | 'ben' | 'cy', server = 'development') {
  return accepted(await world.driver.waiting({ session: sessions[as], server }));
}

async function start(given = servers) {
  github.reset();
  world.clock.now = Date.parse('2026-12-01T09:00:00Z');
  world.restart({}, given);
  sessions = { ada: await world.signIn('ada'), ben: await world.signIn('ben'), cy: await world.signIn('cy') };
}

describe('Acting on a draft', () => {
  beforeEach(async () => {
    await start();
    change(1);
    github.branch('staging', 'development');
  });

  it('proposes a draft by marking its pull request ready for review, as the user who asked', async () => {
    const draft = prepared();
    github.forget();
    const proposed = accepted(await world.driver.proposeDraft({ session: sessions.cy, server: 'development', draft }));
    assert.equal(proposed.state, DraftState.PROPOSED);
    assert.deepEqual(proposed.proposer, cy);
    assert.deepEqual(proposed.author, ben);
    assert.equal(github.pull(Number(draft)).draft, false);
    assert.deepEqual(
      written().filter(({ body }) => !String(body?.query).startsWith('query')).map(({ path, body }) => `${path} ${String(body?.query).split('(')[0]}`),
      ['/graphql mutation Ready'],
    );
    refused(await world.driver.proposeDraft({ session: sessions.cy, server: 'development', draft }), RefusalReason.WRONG_STATE);
  });

  it('refuses an approval by the author in the words GitHub used', async () => {
    const draft = prepared('ben', false);
    const refusal = refused(await world.driver.approveDraft({ session: sessions.ben, server: 'development', draft }), RefusalReason.NOT_PERMITTED);
    assert.equal(refusal.message, 'GitHub would not approve the draft: Review Can not approve your own pull request');
    assert.equal(refusal.link, `https://github.com/${github.repository}/pull/${draft}`);
    assert.equal(github.made(/\/pulls\/\d+\/reviews$/, 422), 1);
  });

  it('approves a draft with an approving review of the commit it read, and refuses the same user a second approval', async () => {
    const draft = prepared('ben', false);
    const { headSha } = github.pull(Number(draft));
    github.forget();
    const approved = drafted(await world.driver.approveDraft({ session: sessions.ada, server: 'development', draft }));
    assert.equal(approved.state, DraftState.APPROVED);
    assert.deepEqual(approved.approver, ada);
    assert.deepEqual(approved.hints, { mayApprove: false, mayMerge: true });
    assert.deepEqual(
      written().filter(({ path }) => path !== '/graphql'),
      [{ method: 'POST', path: `/pulls/${draft}/reviews`, body: { event: 'APPROVE', commit_id: headSha } }],
    );
    refused(await world.driver.approveDraft({ session: sessions.ada, server: 'development', draft }), RefusalReason.WRONG_STATE);
  });

  it('refuses another user an approval of a draft that is already approved, without asking GitHub for one', async () => {
    const draft = prepared('ben', false);
    accepted(await world.driver.approveDraft({ session: sessions.ada, server: 'development', draft }));
    assert.deepEqual(accepted(await world.driver.getDraft({ session: sessions.cy, server: 'development', draft })).hints, { mayApprove: false, mayMerge: true });
    github.forget();
    const refusal = refused(await world.driver.approveDraft({ session: sessions.cy, server: 'development', draft }), RefusalReason.WRONG_STATE);
    assert.equal(refusal.message, 'The draft has already been approved');
    assert.equal(refusal.link, `https://github.com/${github.repository}/pull/${draft}`);
    assert.equal(github.made(/\/reviews$/), 0);
    assert.equal(github.pull(Number(draft)).reviews.length, 1);
  });

  it('answers an approval that GitHub accepts and does not count with a draft that is still proposed', async () => {
    const draft = prepared('ben', false);
    github.push(Number(draft), { author: 'cy', message: 'A correction', changes: { 'src/index.js': '// corrected' } });
    github.setRules('development', reviewRule({ require_last_push_approval: true }));
    const answered = drafted(await world.driver.approveDraft({ session: sessions.cy, server: 'development', draft }));
    assert.equal(answered.state, DraftState.PROPOSED);
    assert.equal(answered.approver, undefined);
    refused(await world.driver.mergeDraft({ session: sessions.ada, server: 'development', draft }), RefusalReason.WRONG_STATE);
    assert.equal(github.made(/\/merge$/), 0);
    assert.deepEqual(await waiting('ada'), { toPropose: false, toApprove: true, toMerge: false });
  });

  it('merges an approved draft by squashing it, with its title, its comment and who authored and approved it', async () => {
    const draft = prepared('ben', false);
    github.review(Number(draft), 'ada', 'APPROVED');
    github.review(Number(draft), 'cy', 'APPROVED');
    const { headSha } = github.pull(Number(draft));
    github.forget();
    const merged = accepted(await world.driver.mergeDraft({ session: sessions.cy, server: 'development', draft }));
    const link = `https://github.com/${github.repository}/pull/${draft}`;
    assert.deepEqual(
      written().filter(({ path }) => path !== '/graphql'),
      [
        {
          method: 'PUT',
          path: `/pulls/${draft}/merge`,
          body: {
            merge_method: 'squash',
            commit_title: 'Parks',
            commit_message: `Adds two parks\n\nAuthored-by: Ben Example <1002+ben-example@users.noreply.github.com>\nApproved-by: Ada Example <1001+ada-example@users.noreply.github.com>\nApproved-by: cy-example <1003+cy-example@users.noreply.github.com>\nDraft: ${link}`,
            sha: headSha,
          },
        },
      ],
    );
    assert.equal(merged.id, github.head('development'));
    assert.equal(merged.title, 'Parks');
    assert.equal(merged.comment, 'Adds two parks');
    assert.deepEqual(merged.author, ben);
    assert.deepEqual(merged.approver, ada);
    assert.deepEqual(ids(accepted(await world.driver.listChanges({ session: sessions.ada, server: 'development', listing: ChangeListing.PRESENT, page })).items)[0], merged.id);
    const origin = accepted(await world.driver.getOrigin({ session: sessions.ada, server: 'development', namespace: 'default', level: 9 }));
    assert.deepEqual([origin.author, origin.approver], [ben, ada]);
    refused(await world.driver.mergeDraft({ session: sessions.cy, server: 'development', draft }), RefusalReason.NOT_FOUND);
  });

  it('attempts the merge of an approved draft and reports what GitHub refused', async () => {
    const draft = prepared('ben', false);
    github.review(Number(draft), 'ada', 'APPROVED');
    const merge = () => world.driver.mergeDraft({ session: sessions.ada, server: 'development', draft });
    github.conflict(Number(draft));
    assert.equal(refused(await merge(), RefusalReason.WRONG_STATE).message, 'GitHub would not merge the draft: Pull Request has merge conflicts');
    github.pull(Number(draft)).conflicted = false;
    github.setRules('development', reviewRule({ allowed_merge_methods: ['merge'] }));
    assert.match(refused(await merge(), RefusalReason.WRONG_STATE).message, /^GitHub would not merge the draft: Repository rule violations found /);
    github.setRules('development', []);
    github.fail(500);
    await assert.rejects(merge(), /500/);
    github.fail(undefined);
    assert.equal(github.made(/\/merge$/, 405), 2);
    assert.equal(accepted(await merge()).title, 'Parks');
  });

  it('advises allowing squash merging when GitHub will not squash a draft because the repository does not allow it', async () => {
    const draft = prepared('ben', false);
    github.review(Number(draft), 'ada', 'APPROVED');
    github.allowSquashes(false);
    const off = refused(await world.driver.mergeDraft({ session: sessions.ada, server: 'development', draft }), RefusalReason.OTHER);
    assert.equal(off.message, 'GitHub would not merge the draft: Squash merges are not allowed on this repository. A draft is merged by squashing it, so allow squash merging in the settings of example/reference-data and in the rules of the branch');
    assert.equal(off.link, `https://github.com/${github.repository}/pull/${draft}`);
  });

  it('answers a merge that succeeded with the change as the pull request describes it when GitHub does not return the commit', async (t) => {
    const warned = t.mock.method(console, 'warn', () => {});
    const link = (draft: string) => `https://github.com/${github.repository}/pull/${draft}`;
    const draft = prepared('ben', false);
    github.review(Number(draft), 'ada', 'APPROVED');
    github.answerNext(/^GET .*\/commits\?sha=[0-9a-f]{40}&/, [422, { message: 'No commit found for SHA' }]);
    const merged = accepted(await world.driver.mergeDraft({ session: sessions.cy, server: 'development', draft }));
    const id = github.head('development') as string;
    assert.deepEqual(merged, {
      id,
      title: 'Parks',
      comment: 'Adds two parks',
      migrations: [{ namespace: 'default', level: 9, name: '0009.parks.yaml', link: `https://github.com/${github.repository}/blob/${id}/migrations/0009.parks.yaml` }],
      changeTypes: [ChangeType.MIGRATIONS],
      link: link(draft),
      author: ben,
      approver: ada,
      approvedAt: github.pull(Number(draft)).reviews[0]?.submitted_at,
      since: '2026-12-01T09:00:00.000Z',
    });
    assert.match(String(warned.mock.calls[0]?.arguments[0]), new RegExp(`^The pull request ${draft} of example/reference-data was merged as ${id}`));
    const [read] = accepted(await world.driver.listChanges({ session: sessions.cy, server: 'development', listing: ChangeListing.PRESENT, page })).items;
    assert.deepEqual({ ...read, since: merged.since }, merged);
    assert.notEqual(read?.since, merged.since);

    const next = String(github.open({ base: 'development', user: 'ada', title: 'Lodges', changes: { 'src/index.js': '// lodges' } }));
    github.review(Number(next), 'ben', 'APPROVED');
    github.answerNext(/^GET .*\/commits\?sha=[0-9a-f]{40}&/, [500, { message: 'Server Error' }], 2);
    github.answerNext(new RegExp(`^GET .*/pulls/${next}/files`), [500, { message: 'Server Error' }], 2);
    const blind = accepted(await world.driver.mergeDraft({ session: sessions.cy, server: 'development', draft: next }));
    assert.deepEqual([blind.id, blind.title, blind.migrations, blind.changeTypes, blind.link, blind.author, blind.approver], [github.head('development'), 'Lodges', [], [ChangeType.OTHER], link(next), ada, ben]);
    assert.equal(warned.mock.callCount(), 2);
  });

  it('withdraws a proposed or approved draft by converting it to a draft and dismissing its approvals', async () => {
    const draft = prepared('ben', false);
    github.review(Number(draft), 'ada', 'APPROVED');
    github.review(Number(draft), 'cy', 'APPROVED');
    github.forget();
    const withdrawn = accepted(await world.driver.withdrawDraft({ session: sessions.ben, server: 'development', draft }));
    assert.equal(withdrawn.state, DraftState.DRAFT);
    assert.equal(withdrawn.proposer, undefined);
    assert.equal(withdrawn.approver, undefined);
    assert.equal(github.pull(Number(draft)).state, 'open');
    assert.deepEqual(
      written().filter(({ body }) => !String(body?.query).startsWith('query')).map(({ method, path, body }) => `${method} ${path.replace(/\d+\/dismissals/, 'n/dismissals')} ${String(body?.query ?? body?.event).split('(')[0]}`),
      ['POST /graphql mutation Unready', `PUT /pulls/${draft}/reviews/n/dismissals DISMISS`, `PUT /pulls/${draft}/reviews/n/dismissals DISMISS`],
    );
    refused(await world.driver.withdrawDraft({ session: sessions.ben, server: 'development', draft }), RefusalReason.WRONG_STATE);
    const again = accepted(await world.driver.proposeDraft({ session: sessions.ben, server: 'development', draft }));
    assert.equal(again.state, DraftState.PROPOSED);
    assert.deepEqual(again.hints, { mayApprove: false, mayMerge: false });
    assert.equal(accepted(await world.driver.getDraft({ session: sessions.ada, server: 'development', draft })).hints?.mayApprove, true);
  });

  it('refuses a draft that is not open against the first branch as not found, and one in another state as the wrong state', async () => {
    const draft = prepared();
    const release = String(github.open({ base: 'staging', user: 'ben', title: 'Release to staging', head: 'development' }));
    for (const id of [release, '999', 'parks']) {
      refused(await world.driver.proposeDraft({ session: sessions.ada, server: 'development', draft: id }), RefusalReason.NOT_FOUND);
      refused(await world.driver.approveDraft({ session: sessions.ada, server: 'development', draft: id }), RefusalReason.NOT_FOUND);
      refused(await world.driver.mergeDraft({ session: sessions.ada, server: 'development', draft: id }), RefusalReason.NOT_FOUND);
      refused(await world.driver.withdrawDraft({ session: sessions.ada, server: 'development', draft: id }), RefusalReason.NOT_FOUND);
    }
    refused(await world.driver.proposeDraft({ session: sessions.ada, server: 'staging', draft }), RefusalReason.NOT_FOUND);
    refused(await world.driver.approveDraft({ session: sessions.ada, server: 'development', draft }), RefusalReason.WRONG_STATE);
    refused(await world.driver.mergeDraft({ session: sessions.ada, server: 'development', draft }), RefusalReason.WRONG_STATE);
    refused(await world.driver.withdrawDraft({ session: sessions.ada, server: 'development', draft }), RefusalReason.WRONG_STATE);
    refused(await world.driver.proposeDraft({ session: sessions.ada, server: 'elsewhere', draft }), RefusalReason.NOT_FOUND);
    refused(await world.driver.proposeDraft({ server: 'development', draft }), RefusalReason.NOT_SIGNED_IN);
  });

  it('says what waits for each user from what GitHub would let them do', async () => {
    assert.deepEqual(await waiting('ada'), nothing);
    const draft = prepared();
    assert.deepEqual(await waiting('ada'), { ...nothing, toPropose: true });
    github.ready(Number(draft), 'ben');
    assert.deepEqual(await waiting('ada'), { ...nothing, toApprove: true });
    assert.deepEqual(await waiting('ben'), nothing);
    github.review(Number(draft), 'ada', 'APPROVED');
    assert.deepEqual(await waiting('ada'), { ...nothing, toMerge: true });
    assert.deepEqual(await waiting('ben'), { ...nothing, toMerge: true });
    github.setRules('development', reviewRule({ allowed_merge_methods: ['merge'] }));
    assert.deepEqual(await waiting('ben'), nothing);
  });
});

describe('Acting without write access to the repository', () => {
  beforeEach(async () => {
    await start();
    change(1);
    github.branch('staging', 'development');
    change(2);
  });

  it('is not in the access of the user, is refused before GitHub is asked, and leaves nothing waiting to approve or merge', async () => {
    const draft = prepared('ada', false);
    const release = String(github.open({ base: 'staging', user: 'ada', title: 'Release to staging', head: 'development' }));
    github.review(Number(release), 'cy', 'APPROVED');
    github.setAccess('ben', 'read');
    world.clock.now += 31_000;
    assert.deepEqual(await world.driver.access({ session: sessions.ben, server: 'development' }), [Access.READ_CHANGES, Access.READ_DRAFTS]);
    assert.deepEqual(await world.driver.access({ session: sessions.ben, server: 'staging' }), [Access.READ_CHANGES]);
    assert.deepEqual(await world.driver.access({ session: sessions.ada, server: 'development' }), [Access.READ_CHANGES, Access.READ_DRAFTS, Access.PROPOSE_DRAFT, Access.APPROVE_DRAFT, Access.MERGE_DRAFT, Access.WITHDRAW_DRAFT]);
    assert.deepEqual(await world.driver.access({ session: sessions.ada, server: 'staging' }), [Access.READ_CHANGES, Access.PROPOSE_RELEASE, Access.APPROVE_RELEASE, Access.MERGE_RELEASE, Access.WITHDRAW_RELEASE]);
    assert.deepEqual(await world.driver.access({ session: sessions.ada, server: 'elsewhere' }), []);
    assert.deepEqual(await world.driver.access({ server: 'development' }), []);
    github.forget();
    const session = sessions.ben;
    const attempts = [
      await world.driver.approveDraft({ session, server: 'development', draft }),
      await world.driver.mergeDraft({ session, server: 'development', draft }),
      await world.driver.withdrawDraft({ session, server: 'development', draft }),
      await world.driver.proposeRelease({ session, server: 'staging', upTo: github.head('development') as string }),
      await world.driver.approveRelease({ session, server: 'staging', release }),
      await world.driver.mergeRelease({ session, server: 'staging', release }),
      await world.driver.withdrawRelease({ session, server: 'staging', release }),
    ];
    for (const attempt of attempts as Result<unknown>[]) assert.match(refused(attempt, RefusalReason.NOT_PERMITTED).message, /^Ben Example does not have write access to example\/reference-data on GitHub$/);
    assert.deepEqual(written(), []);
    assert.deepEqual(await waiting('ben'), nothing);
    assert.deepEqual(await waiting('ben', 'staging'), nothing);
    assert.deepEqual(await waiting('ada', 'staging'), { ...nothing, toMerge: true });
  });

  it('is refused in the words GitHub used when GitHub refuses a user the driver thought could write', async () => {
    const release = String(github.open({ base: 'staging', user: 'ada', title: 'Release to staging', head: 'development' }));
    github.review(Number(release), 'cy', 'APPROVED');
    await world.driver.access({ session: sessions.ben, server: 'staging' });
    github.setAccess('ben', 'read');
    const refusal = refused(await world.driver.mergeRelease({ session: sessions.ben, server: 'staging', release }), RefusalReason.NOT_PERMITTED);
    assert.match(refusal.message, /^GitHub would not merge the release: /);
    assert.equal(github.made(/\/merge$/, 403), 1);
  });
});

describe('Acting on a release', () => {
  let one: string;
  let two: string;
  let three: string;

  beforeEach(async () => {
    await start();
    one = change(1);
    github.branch('staging', one);
    two = change(2, 'ben');
    three = change(3);
  });

  async function releases(state?: ReleaseState) {
    return accepted(await world.driver.listReleases({ session: sessions.ada, server: 'staging', page, ...(state && { state }) })).items;
  }

  it('proposes a release by opening a pull request from a branch of its own at the chosen change', async () => {
    github.forget();
    const proposed = accepted(await world.driver.proposeRelease({ session: sessions.ada, server: 'staging', upTo: two }));
    const branch = `filby-release-staging-${two.slice(0, 12)}`;
    assert.deepEqual(written(), [
      { method: 'POST', path: '/git/refs', body: { ref: `refs/heads/${branch}`, sha: two } },
      { method: 'POST', path: '/pulls', body: { title: 'Release to staging', head: branch, base: 'staging', body: `Carries every change up to "Change 2" (${two}).` } },
      { method: 'POST', path: '/graphql', body: written()[2]?.body },
    ]);
    assert.equal(github.head(branch), two);
    assert.equal(proposed.state, ReleaseState.PROPOSED);
    assert.equal(proposed.name, `#${proposed.id}`);
    assert.deepEqual(ids(proposed.changes), [two]);
    assert.deepEqual(proposed.proposer, ada);
    assert.deepEqual(proposed.hints, { mayApprove: false, mayMerge: false });
    assert.deepEqual(await waiting('ben', 'staging'), { ...nothing, toApprove: true });
    assert.deepEqual(await waiting('ada', 'staging'), nothing);
    const refusal = refused(await world.driver.proposeRelease({ session: sessions.ben, server: 'staging', upTo: three }), RefusalReason.PROPOSAL_OPEN);
    assert.equal(refusal.link, proposed.link);
    refused(await world.driver.proposeRelease({ session: sessions.ada, server: 'development', upTo: three }), RefusalReason.NOT_FOUND);
  });

  it('withdraws the release it proposed, deletes its branch and refuses when an earlier release turns out to be open', async () => {
    const other = github.open({ base: 'staging', user: 'ben', title: 'Release to staging', head: two });
    const hidden = /^GET .*\/pulls\?state=open&base=staging/;
    github.answerNext(hidden, [200, []]);
    github.forget();
    const refusal = refused(await world.driver.proposeRelease({ session: sessions.ada, server: 'staging', upTo: three }), RefusalReason.PROPOSAL_OPEN);
    const branch = `filby-release-staging-${three.slice(0, 12)}`;
    assert.equal(refusal.message, 'Another release to staging is awaiting approval or merge');
    assert.equal(refusal.link, `https://github.com/${github.repository}/pull/${other}`);
    assert.deepEqual(
      written().map(({ method, path, body }) => `${method} ${path} ${body?.state ?? ''}`.trim()),
      ['POST /git/refs', 'POST /pulls', `PATCH /pulls/${other + 1} closed`, `DELETE /git/refs/heads/${branch}`],
    );
    assert.equal(github.pull(other + 1).state, 'closed');
    assert.equal(github.pull(other).state, 'open');
    assert.equal(github.head(branch), undefined);
    assert.deepEqual(ids(await releases(ReleaseState.PROPOSED)), [String(other)]);

    github.answerNext(hidden, [200, []]);
    github.answerNext(/^PATCH .*\/pulls\/\d+$/, [403, { message: 'Resource not accessible by integration' }]);
    const stuck = refused(await world.driver.proposeRelease({ session: sessions.ada, server: 'staging', upTo: three }), RefusalReason.NOT_PERMITTED);
    assert.equal(stuck.message, 'GitHub would not withdraw the release it proposed while another was open: Resource not accessible by integration');
    assert.equal(stuck.link, `https://github.com/${github.repository}/pull/${other + 2}`);
  });

  it('refuses a change that is not available to the server without writing anything', async () => {
    github.forget();
    for (const upTo of [one, 'f'.repeat(40), 'development', '']) refused(await world.driver.proposeRelease({ session: sessions.ada, server: 'staging', upTo }), RefusalReason.NOT_FOUND);
    assert.deepEqual(written(), []);
  });

  it('approves a release for each user who is not its proposer, and refuses the proposer in the words GitHub used', async () => {
    const { id: release } = accepted(await world.driver.proposeRelease({ session: sessions.ada, server: 'staging', upTo: three }));
    assert.equal(refused(await world.driver.approveRelease({ session: sessions.ada, server: 'staging', release }), RefusalReason.NOT_PERMITTED).message, 'GitHub would not approve the release: Review Can not approve your own pull request');
    refused(await world.driver.mergeRelease({ session: sessions.ada, server: 'staging', release }), RefusalReason.WRONG_STATE);
    const approved = accepted(await world.driver.approveRelease({ session: sessions.ben, server: 'staging', release }));
    assert.equal(approved.state, ReleaseState.APPROVED);
    assert.deepEqual(approved.hints, { mayApprove: false, mayMerge: true });
    refused(await world.driver.approveRelease({ session: sessions.ben, server: 'staging', release }), RefusalReason.WRONG_STATE);
    const twice = accepted(await world.driver.approveRelease({ session: sessions.cy, server: 'staging', release }));
    assert.deepEqual(
      twice.approvals.map(({ approver }) => approver),
      [ben, cy],
    );
    assert.deepEqual(await waiting('ada', 'staging'), { ...nothing, toMerge: true });
  });

  it('leaves nothing waiting to approve once a release is approved, though another user may still approve it', async () => {
    const { id: release } = accepted(await world.driver.proposeRelease({ session: sessions.ada, server: 'staging', upTo: three }));
    assert.deepEqual(await waiting('cy', 'staging'), { ...nothing, toApprove: true });
    accepted(await world.driver.approveRelease({ session: sessions.ben, server: 'staging', release }));
    assert.deepEqual(await waiting('cy', 'staging'), { ...nothing, toMerge: true });
    const [seen] = accepted(await world.driver.listReleases({ session: sessions.cy, server: 'staging', page })).items;
    assert.deepEqual(seen?.hints, { mayApprove: true, mayMerge: true });
  });

  it('merges an approved release with a merge commit, deletes the branch it made and leaves the release linked', async () => {
    const { id: release } = accepted(await world.driver.proposeRelease({ session: sessions.ada, server: 'staging', upTo: two }));
    accepted(await world.driver.approveRelease({ session: sessions.ben, server: 'staging', release }));
    const branch = `filby-release-staging-${two.slice(0, 12)}`;
    github.forget();
    const merged = accepted(await world.driver.mergeRelease({ session: sessions.cy, server: 'staging', release }));
    assert.deepEqual(
      written().filter(({ path }) => path !== '/graphql'),
      [
        { method: 'PUT', path: `/pulls/${release}/merge`, body: { merge_method: 'merge', commit_title: `Release to staging (#${release})`, commit_message: `Carries every change up to "Change 2" (${two}).`, sha: two } },
        { method: 'DELETE', path: `/git/refs/heads/${branch}`, body: {} },
      ],
    );
    assert.equal(github.head(branch), undefined);
    assert.equal(merged.state, ReleaseState.MERGED);
    assert.equal(merged.unlinked, undefined);
    assert.deepEqual(merged.merger, cy);
    assert.deepEqual(ids(merged.changes), [two]);
    const present = accepted(await world.driver.listChanges({ session: sessions.ada, server: 'staging', listing: ChangeListing.PRESENT, page })).items;
    assert.deepEqual(ids(present), [two, one]);
    assert.deepEqual(present[0]?.release, { proposer: ada, proposedAt: merged.proposedAt, approvals: merged.approvals, merger: cy });
    assert.deepEqual(await waiting('ada', 'staging'), { ...nothing, toPropose: true });
    refused(await world.driver.mergeRelease({ session: sessions.cy, server: 'staging', release }), RefusalReason.WRONG_STATE);
    refused(await world.driver.withdrawRelease({ session: sessions.cy, server: 'staging', release }), RefusalReason.WRONG_STATE);
  });

  it('reports what GitHub refused when it will not merge an approved release, and advises when merge commits are off', async () => {
    const { id: release, link } = accepted(await world.driver.proposeRelease({ session: sessions.ada, server: 'staging', upTo: two }));
    accepted(await world.driver.approveRelease({ session: sessions.ben, server: 'staging', release }));
    const merge = () => world.driver.mergeRelease({ session: sessions.ada, server: 'staging', release });
    github.allowMergeCommits(false);
    const off = refused(await merge(), RefusalReason.OTHER);
    assert.equal(off.message, 'GitHub would not merge the release: Merge commits are not allowed on this repository. A release must be merged with a merge commit, so allow merge commits in the settings of example/reference-data and in the rules of the branch');
    assert.equal(off.link, link);
    github.allowMergeCommits(true);
    github.conflict(Number(release));
    assert.equal(refused(await merge(), RefusalReason.WRONG_STATE).message, 'GitHub would not merge the release: Pull Request has merge conflicts');
    github.pull(Number(release)).conflicted = false;
    github.setRules('staging', reviewRule({ allowed_merge_methods: ['squash'] }));
    assert.equal(accepted(await world.driver.getOrigin({ session: sessions.ada, server: 'development', namespace: 'default', level: 2 })).release, undefined);
    assert.equal((await releases())[0]?.hints?.mayMerge, false);
    assert.match(refused(await merge(), RefusalReason.WRONG_STATE).message, /^GitHub would not merge the release: Repository rule violations found /);
    assert.equal((await releases())[0]?.state, ReleaseState.APPROVED);
    assert.ok(written().every(({ body }) => body?.merge_method === undefined || body.merge_method === 'merge'));
  });

  it('withdraws a release by closing its pull request, and deletes its branch only where the driver made it', async () => {
    const { id: own } = accepted(await world.driver.proposeRelease({ session: sessions.ada, server: 'staging', upTo: two }));
    const branch = `filby-release-staging-${two.slice(0, 12)}`;
    const withdrawn = accepted(await world.driver.withdrawRelease({ session: sessions.ben, server: 'staging', release: own }));
    assert.equal(withdrawn.state, ReleaseState.WITHDRAWN);
    assert.equal(github.head(branch), undefined);
    refused(await world.driver.withdrawRelease({ session: sessions.ben, server: 'staging', release: own }), RefusalReason.WRONG_STATE);
    refused(await world.driver.approveRelease({ session: sessions.ben, server: 'staging', release: own }), RefusalReason.WRONG_STATE);
    const again = accepted(await world.driver.proposeRelease({ session: sessions.ada, server: 'staging', upTo: two }));
    assert.equal(github.head(branch), two);
    accepted(await world.driver.withdrawRelease({ session: sessions.ada, server: 'staging', release: again.id }));
    const other = String(github.open({ base: 'staging', user: 'ben', title: 'Release to staging', head: 'development' }));
    github.forget();
    assert.equal(accepted(await world.driver.withdrawRelease({ session: sessions.ada, server: 'staging', release: other })).state, ReleaseState.WITHDRAWN);
    assert.deepEqual(
      written().filter(({ path }) => path !== '/graphql'),
      [{ method: 'PATCH', path: `/pulls/${other}`, body: { state: 'closed' } }],
    );
    assert.equal(github.head('development'), three);
    for (const id of ['999', 'release']) refused(await world.driver.withdrawRelease({ session: sessions.ada, server: 'staging', release: id }), RefusalReason.NOT_FOUND);
  });

  it('reports a merge or a withdrawal that succeeded when GitHub does not delete the branch of the release, and says so in the log', async (t) => {
    const warned = t.mock.method(console, 'warn', () => {});
    const removals = /^DELETE .*\/git\/refs\/heads\//;
    const { id: release } = accepted(await world.driver.proposeRelease({ session: sessions.ada, server: 'staging', upTo: two }));
    accepted(await world.driver.approveRelease({ session: sessions.ben, server: 'staging', release }));
    github.answerNext(removals, [500, { message: 'Server Error' }]);
    assert.equal(accepted(await world.driver.mergeRelease({ session: sessions.cy, server: 'staging', release })).state, ReleaseState.MERGED);
    assert.equal(github.head(`filby-release-staging-${two.slice(0, 12)}`), two);
    assert.equal(warned.mock.calls[0]?.arguments[0], `GitHub did not delete the branch filby-release-staging-${two.slice(0, 12)} of example/reference-data, which a release no longer needs: GitHub answered 500 to a request for /repos/example/reference-data/git/refs/heads/filby-release-staging-${two.slice(0, 12)}`);

    const branch = `filby-release-staging-${three.slice(0, 12)}`;
    const { id: second } = accepted(await world.driver.proposeRelease({ session: sessions.ada, server: 'staging', upTo: three }));
    github.answerNext(removals, [403, { message: 'Resource not accessible by integration' }]);
    assert.equal(accepted(await world.driver.withdrawRelease({ session: sessions.ben, server: 'staging', release: second })).state, ReleaseState.WITHDRAWN);
    assert.equal(github.head(branch), three);
    assert.equal(warned.mock.calls[1]?.arguments[0], `GitHub did not delete the branch ${branch} of example/reference-data, which a release no longer needs: Resource not accessible by integration`);

    const { id: third } = accepted(await world.driver.proposeRelease({ session: sessions.ada, server: 'staging', upTo: three }));
    github.answerNext(removals, [422, { message: 'Reference does not exist' }]);
    assert.equal(accepted(await world.driver.withdrawRelease({ session: sessions.ben, server: 'staging', release: third })).state, ReleaseState.WITHDRAWN);
    assert.equal(warned.mock.callCount(), 2);
  });

  it('reports what GitHub refused when it will not open the pull request of a release, whether or not it then deletes the branch', async (t) => {
    const warned = t.mock.method(console, 'warn', () => {});
    github.answerNext(/^POST .*\/pulls$/, [422, { message: 'Validation Failed', errors: [{ message: 'No commits between staging and the release' }] }]);
    github.answerNext(/^DELETE .*\/git\/refs\/heads\//, [500, { message: 'Server Error' }]);
    const refusal = refused(await world.driver.proposeRelease({ session: sessions.ada, server: 'staging', upTo: two }), RefusalReason.OTHER);
    assert.equal(refusal.message, 'GitHub would not open a pull request for the release: No commits between staging and the release');
    assert.equal(warned.mock.callCount(), 1);
  });

  it('finds the release that carried a change while GitHub does not yet name the pull request of its merge commit', async () => {
    const { id: release } = accepted(await world.driver.proposeRelease({ session: sessions.ada, server: 'staging', upTo: two }));
    accepted(await world.driver.approveRelease({ session: sessions.ben, server: 'staging', release }));
    github.hideMerges(true);
    accepted(await world.driver.mergeRelease({ session: sessions.ada, server: 'staging', release }));
    const [present] = accepted(await world.driver.listChanges({ session: sessions.ada, server: 'staging', listing: ChangeListing.PRESENT, page })).items;
    assert.deepEqual(present?.release?.proposer, ada);
    assert.deepEqual(present?.release?.merger, ada);
    assert.deepEqual(accepted(await world.driver.getOrigin({ session: sessions.ada, server: 'staging', namespace: 'default', level: 2 })).release?.approvals.map(({ approver }) => approver), [ben]);
  });
});

describe('A release that was merged on GitHub without a merge commit', () => {
  let two: string;
  let three: string;
  let squashed: number;

  beforeEach(async () => {
    await start();
    const one = change(1);
    github.branch('staging', one);
    two = change(2);
    three = change(3);
    squashed = github.open({ base: 'staging', user: 'ben', title: 'Release to staging', head: two });
    github.review(squashed, 'ada', 'APPROVED');
    github.accept(squashed, { by: 'ada', method: 'squash', message: `Release to staging (#${squashed})` });
  });

  async function newest() {
    return accepted(await world.driver.listReleases({ session: sessions.ada, server: 'staging', state: ReleaseState.MERGED, page: { number: 1, size: 1 } })).items[0];
  }

  it('is unlinked, carries no changes, and leaves its changes available', async () => {
    const release = await newest();
    assert.equal(release?.id, String(squashed));
    assert.equal(release?.name, `#${squashed}`);
    assert.equal(release?.state, ReleaseState.MERGED);
    assert.equal(release?.unlinked, true);
    assert.deepEqual(release?.changes, []);
    assert.deepEqual(ids(accepted(await world.driver.listChanges({ session: sessions.ada, server: 'staging', listing: ChangeListing.AVAILABLE, page })).items), [three, two]);
    assert.deepEqual(await waiting('ada', 'staging'), { ...nothing, toPropose: true });
  });

  it('is read again with conditional requests only, all answered as not modified', async () => {
    await newest();
    github.forget();
    assert.equal((await newest())?.unlinked, true);
    const made = github.requests();
    assert.deepEqual([...new Set(made.map(({ method, path, body }) => (method === 'GET' ? 'GET' : `${path} ${String(body?.query).split('(')[0]}`)))], ['GET']);
    assert.deepEqual([...new Set(made.map(({ status, conditional }) => `${status} ${conditional}`))], ['304 true']);
    assert.ok(made.length <= 3, `Expected at most 3 requests, and the driver made ${made.length}`);
  });

  it('is linked once a later release that carries its changes is merged with a merge commit', async () => {
    const later = accepted(await world.driver.proposeRelease({ session: sessions.ada, server: 'staging', upTo: three }));
    assert.deepEqual(ids(later.changes), [three, two]);
    assert.equal((await newest())?.unlinked, true);
    accepted(await world.driver.approveRelease({ session: sessions.ben, server: 'staging', release: later.id }));
    assert.equal((await newest())?.unlinked, true);
    accepted(await world.driver.mergeRelease({ session: sessions.ada, server: 'staging', release: later.id }));
    const merged = accepted(await world.driver.listReleases({ session: sessions.ada, server: 'staging', state: ReleaseState.MERGED, page })).items;
    assert.deepEqual(
      merged.map(({ id, unlinked }) => ({ id, unlinked })),
      [
        { id: later.id, unlinked: undefined },
        { id: String(squashed), unlinked: undefined },
      ],
    );
  });

  it('is unlinked again when a later release is squashed too, and each is linked by the merge commit that carries it', async () => {
    const second = github.open({ base: 'staging', user: 'ben', title: 'Release to staging', head: three });
    github.accept(second, { by: 'ada', method: 'squash', message: `Release to staging (#${second})` });
    assert.equal((await newest())?.id, String(second));
    assert.equal((await newest())?.unlinked, true);
    const linked = github.open({ base: 'staging', user: 'ben', title: 'Release to staging', head: two });
    github.review(linked, 'ada', 'APPROVED');
    accepted(await world.driver.mergeRelease({ session: sessions.ada, server: 'staging', release: String(linked) }));
    const merged = accepted(await world.driver.listReleases({ session: sessions.ada, server: 'staging', state: ReleaseState.MERGED, page })).items;
    assert.deepEqual(
      merged.map(({ id, unlinked }) => ({ id, unlinked: unlinked === true })),
      [
        { id: String(linked), unlinked: false },
        { id: String(second), unlinked: true },
        { id: String(squashed), unlinked: false },
      ],
    );
  });
});

describe('Acting on a pipeline of three servers', () => {
  it('carries a change to each server in turn with a release the driver proposed, and reads each back', async () => {
    await start(pipeline);
    const one = change(1);
    github.branch('staging', one);
    github.branch('production', one);
    const two = change(2);
    const three = change(3);
    const session = sessions.ada;
    const carry = async (server: string, upTo: string) => {
      const { id: release } = accepted(await world.driver.proposeRelease({ session, server, upTo }));
      accepted(await world.driver.approveRelease({ session: sessions.ben, server, release }));
      return accepted(await world.driver.mergeRelease({ session, server, release }));
    };
    const available = async (server: string) => ids(accepted(await world.driver.listChanges({ session, server, listing: ChangeListing.AVAILABLE, page })).items);
    const present = async (server: string) => ids(accepted(await world.driver.listChanges({ session, server, listing: ChangeListing.PRESENT, page })).items);
    assert.deepEqual(await available('production'), []);
    assert.deepEqual(ids((await carry('staging', three)).changes), [three, two]);
    assert.deepEqual(await available('production'), [three, two]);
    refused(await world.driver.proposeRelease({ session, server: 'production', upTo: one }), RefusalReason.NOT_FOUND);
    const partial = await carry('production', two);
    assert.deepEqual(ids(partial.changes), [two]);
    assert.equal(partial.unlinked, undefined);
    assert.deepEqual(await present('production'), [two, one]);
    assert.deepEqual(await available('production'), [three]);
    const rest = await carry('production', three);
    assert.deepEqual(ids(rest.changes), [three]);
    assert.deepEqual(await present('production'), [three, two, one]);
    assert.deepEqual(await available('production'), []);
    assert.deepEqual(await present('staging'), [three, two, one]);
    const origin = accepted(await world.driver.getOrigin({ session, server: 'production', namespace: 'default', level: 3 }));
    assert.deepEqual([origin.release?.proposer, origin.release?.merger], [ada, ada]);
    assert.deepEqual(await waiting('ada', 'production'), nothing);
  });
});

describe('The token of the user who acts', () => {
  it('is sent to GitHub with each write and appears in no refusal', async () => {
    await start();
    change(1);
    github.branch('staging', 'development');
    const draft = prepared('ben', false);
    const access = github.tokens('ben')[0]?.access;
    const refusal = refused(await world.driver.approveDraft({ session: sessions.ben, server: 'development', draft }), RefusalReason.NOT_PERMITTED);
    assert.ok(access !== undefined && !JSON.stringify(refusal).includes(access));
    assert.deepEqual([...new Set(github.written().filter(({ path }) => path.endsWith('/reviews')).map(({ token }) => token))], [access]);
  });
});
