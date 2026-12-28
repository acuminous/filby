import type { Approval, Change, Draft, Release, Result, User } from '@filby/driver-interface';
import { RefusalReason } from '@filby/driver-interface';
import type { ApiPull, Changes } from './changes.js';
import { compact } from './changes.js';
import type { GitHub, GraphAnswer } from './github.js';
import type { ApiFile, History } from './history.js';
import { toTrailer } from './message.js';
import { refPath } from './history.js';
import type { Pulls } from './pulls.js';
import type { Refused } from './results.js';
import { answer, refuse } from './results.js';
import type { Account, Configuration, Reply, Server, Session } from './types.js';

type Signed = {
  author?: User;
  approvals: Approval[];
  trailers: string[];
};

type Said = {
  message?: unknown;
  errors?: unknown;
};

const READY = 'mutation Ready($id: ID!) { markPullRequestReadyForReview(input: { pullRequestId: $id }) { pullRequest { isDraft } } }';
const UNREADY = 'mutation Unready($id: ID!) { convertPullRequestToDraft(input: { pullRequestId: $id }) { pullRequest { isDraft } } }';
const RELEASE_BRANCH = 'filby-release-';
const generic = ['Unprocessable Entity', 'Validation Failed'];

export type Actions = ReturnType<typeof createActions>;

function wordsOf(body: unknown): string {
  const { message, errors } = (typeof body === 'object' && body !== null ? body : {}) as Said;
  const details = (Array.isArray(errors) ? errors : []).map((each) => (typeof each === 'string' ? each : typeof each?.message === 'string' ? each.message : '')).filter((each) => each !== '');
  const headline = typeof message === 'string' && !(details.length > 0 && generic.includes(message)) ? [message] : [];
  return [...headline, ...details].join(' ').replace(/\s+/g, ' ').trim();
}

export function createActions(configuration: Configuration, github: GitHub, history: History, changes: Changes, pulls: Pulls) {
  const { repo } = history;
  const { repository } = configuration;
  const advice = {
    draft: `A draft is merged by squashing it, so allow squash merging in the settings of ${repository} and in the rules of the branch`,
    release: `A release must be merged with a merge commit, so allow merge commits in the settings of ${repository} and in the rules of the branch`,
  };

  function declined(reply: Reply<unknown>, purpose: string, link: string, advised?: string): Refused {
    const words = wordsOf(reply.body);
    const message = `GitHub would not ${purpose}: ${words === '' ? `it answered ${reply.status}` : words}`;
    if (reply.status === 403 || reply.status === 404 || /approve your own/i.test(words)) return refuse(RefusalReason.NOT_PERMITTED, message, link);
    if (reply.status === 405 && advised !== undefined && /not allowed on this repository/i.test(words)) return refuse(RefusalReason.OTHER, `${message} ${advised}`, link);
    if (reply.status === 405 || reply.status === 409) return refuse(RefusalReason.WRONG_STATE, message, link);
    if (reply.status === 422 && /pull request already exists/i.test(words)) return refuse(RefusalReason.PROPOSAL_OPEN, message, link);
    return refuse(RefusalReason.OTHER, message, link);
  }

  function declinedGraph({ errors = [] }: GraphAnswer<unknown>, purpose: string, link: string): Refused {
    const words = errors.map(({ message }) => message).join(' ');
    const message = `GitHub would not ${purpose}${words === '' ? '' : `: ${words}`}`;
    const permission = errors.some(({ type }) => type === 'FORBIDDEN' || type === 'NOT_FOUND');
    return refuse(permission ? RefusalReason.NOT_PERMITTED : RefusalReason.OTHER, message, link);
  }

  function noDraft(server: Server, id: string): Refused {
    return refuse(RefusalReason.NOT_FOUND, `There is no open pull request ${id} against ${server.branch}`);
  }

  function noRelease(server: Server, id: string): Refused {
    return refuse(RefusalReason.NOT_FOUND, `There is no release ${id} to ${server.branch}`);
  }

  async function toDraft(session: Session, server: Server, id: string): Promise<Result<Draft>> {
    const found = await pulls.openDraft(session, server, id);
    return found ? answer(await pulls.draft(session, found)) : noDraft(server, id);
  }

  async function toRelease(session: Session, server: Server, id: string): Promise<Result<Release>> {
    const found = await pulls.findRelease(session, server, id);
    return found ? answer(await pulls.release(session, server, await history.labels(session, history.upstreamOf(server)), found)) : noRelease(server, id);
  }

  function trailer(key: string, name: string, account: Account): string {
    return toTrailer(key, name, account, configuration.addresses);
  }

  async function signed(session: Session, found: ApiPull): Promise<Signed> {
    const author = found.user ? await changes.person(session, found.user) : undefined;
    const approved = await Promise.all((await changes.standing(session, found.number)).map(async ({ user, submitted_at }) => ({ user, approver: await changes.person(session, user), approvedAt: submitted_at })));
    const trailers = [...(found.user && author ? [trailer('Authored-by', author.name, found.user)] : []), ...approved.map(({ user, approver }) => trailer('Approved-by', approver.name, user)), `Draft: ${found.html_url}`];
    return { ...(author && { author }), approvals: approved.map(({ approver, approvedAt }) => ({ approver, approvedAt })), trailers };
  }

  function messageOf(found: ApiPull, { trailers }: Signed): string {
    return [(found.body ?? '').trim(), trailers.join('\n')].filter((part) => part !== '').join('\n\n');
  }

  async function mergedAs(session: Session, found: ApiPull, sha: string, { author, approvals: [approval] }: Signed): Promise<Change> {
    try {
      const commit = await history.load(session, sha);
      if (commit) return await changes.change(session, { commit });
    } catch {}
    console.warn(`The pull request ${found.number} of ${repository} was merged as ${sha}, and GitHub did not return that commit, so the change was described from the pull request`);
    const files = await github.all<ApiFile>(session, `${repo}/pulls/${found.number}/files?per_page=100`).catch(() => undefined);
    const classified = changes.classify(files?.status === 200 ? files.body : [], `${configuration.addresses.site}/${repository}/blob/${sha}`);
    return compact({ id: sha, title: found.title, comment: (found.body ?? '').trim(), ...classified, link: found.html_url, author: author ?? (await pulls.author(session, null)), approver: approval?.approver, approvedAt: approval?.approvedAt, since: new Date(configuration.now()).toISOString() });
  }

  function isOwn(found: ApiPull): boolean {
    return found.head.ref.startsWith(RELEASE_BRANCH) && found.head.repo?.full_name.toLowerCase() === repository.toLowerCase();
  }

  async function removeBranch(session: Session, branch: string) {
    const failure = await github.write(session, 'DELETE', `${repo}/git/refs/heads/${refPath(branch)}`).then(
      (reply) => (reply.status === 204 || reply.status === 422 ? undefined : wordsOf(reply.body) || `it answered ${reply.status}`),
      (error: Error) => error.message,
    );
    if (failure !== undefined) console.warn(`GitHub did not delete the branch ${branch} of ${repository}, which a release no longer needs: ${failure}`);
  }

  async function approve(session: Session, found: ApiPull, what: 'draft' | 'release'): Promise<Refused | undefined> {
    const { approved, approvedByViewer } = await pulls.review(session, found.number);
    if (approvedByViewer) return refuse(RefusalReason.WRONG_STATE, `${session.user.name} has already approved the ${what}`, found.html_url);
    if (approved && what === 'draft') return refuse(RefusalReason.WRONG_STATE, 'The draft has already been approved', found.html_url);
    const reply = await github.write(session, 'POST', `${repo}/pulls/${found.number}/reviews`, { event: 'APPROVE', commit_id: found.head.sha });
    return reply.status === 200 ? undefined : declined(reply, `approve the ${what}`, found.html_url);
  }

  async function merge(session: Session, found: ApiPull, what: 'draft' | 'release', body: Record<string, string>): Promise<Result<string>> {
    if (!(await pulls.review(session, found.number)).approved) return refuse(RefusalReason.WRONG_STATE, `The ${what} has not been approved`, found.html_url);
    const reply = await github.write<{ sha?: string; merged?: boolean }>(session, 'PUT', `${repo}/pulls/${found.number}/merge`, { ...body, sha: found.head.sha });
    return reply.status === 200 && reply.body?.merged === true && typeof reply.body.sha === 'string' ? answer(reply.body.sha) : declined(reply, `merge the ${what}`, found.html_url, advice[what]);
  }

  async function proposeDraft(session: Session, server: Server, id: string): Promise<Result<Draft>> {
    const found = await pulls.openDraft(session, server, id);
    if (!found) return noDraft(server, id);
    if (!found.draft) return refuse(RefusalReason.WRONG_STATE, 'The draft has already been proposed', found.html_url);
    const result = await github.graphql(session, READY, { id: found.node_id });
    if (result.errors?.length) return declinedGraph(result, 'propose the draft', found.html_url);
    return toDraft(session, server, id);
  }

  async function approveDraft(session: Session, server: Server, id: string): Promise<Result<Draft>> {
    const found = await pulls.openDraft(session, server, id);
    if (!found) return noDraft(server, id);
    if (found.draft) return refuse(RefusalReason.WRONG_STATE, 'The draft has not been proposed', found.html_url);
    return (await approve(session, found, 'draft')) ?? toDraft(session, server, id);
  }

  async function mergeDraft(session: Session, server: Server, id: string): Promise<Result<Change>> {
    const found = await pulls.openDraft(session, server, id);
    if (!found) return noDraft(server, id);
    if (found.draft) return refuse(RefusalReason.WRONG_STATE, 'The draft has not been proposed', found.html_url);
    const signatures = await signed(session, found);
    const merged = await merge(session, found, 'draft', { merge_method: 'squash', commit_title: found.title, commit_message: messageOf(found, signatures) });
    return merged.ok ? answer(await mergedAs(session, found, merged.value, signatures)) : merged;
  }

  async function withdrawDraft(session: Session, server: Server, id: string): Promise<Result<Draft>> {
    const found = await pulls.openDraft(session, server, id);
    if (!found) return noDraft(server, id);
    if (found.draft) return refuse(RefusalReason.WRONG_STATE, 'The draft has not been proposed', found.html_url);
    const result = await github.graphql(session, UNREADY, { id: found.node_id });
    if (result.errors?.length) return declinedGraph(result, 'withdraw the draft', found.html_url);
    for (const { id: review } of await changes.standing(session, found.number)) {
      const dismissed = await github.write(session, 'PUT', `${repo}/pulls/${found.number}/reviews/${review}/dismissals`, { message: 'The draft was withdrawn', event: 'DISMISS' });
      if (dismissed.status !== 200) return declined(dismissed, 'dismiss an approval of the withdrawn draft', found.html_url);
    }
    return toDraft(session, server, id);
  }

  async function chosen(session: Session, server: Server, upTo: string): Promise<{ title: string } | undefined> {
    if (!/^[0-9a-f]{40}$/.test(upTo)) return undefined;
    for await (const { commit } of history.available(session, server)) if (commit.sha === upTo) return { title: commit.message.split('\n')[0] ?? '' };
    return undefined;
  }

  async function proposeRelease(session: Session, server: Server, upTo: string): Promise<Result<Release>> {
    if (server.upstream === undefined) return refuse(RefusalReason.NOT_FOUND, `No change is available to ${server.branch}, because it is the branch of the first server`);
    const open = await pulls.openRelease(session, server);
    if (open) return refuse(RefusalReason.PROPOSAL_OPEN, `Another release to ${server.branch} is awaiting approval or merge`, open.html_url);
    const change = await chosen(session, server, upTo);
    if (!change) return refuse(RefusalReason.NOT_FOUND, `There is no change ${upTo} available to ${server.branch}`);
    const link = `${configuration.addresses.site}/${repository}/commit/${upTo}`;
    const branch = `${RELEASE_BRANCH}${server.branch.replace(/[^\w.-]+/g, '-')}-${upTo.slice(0, 12)}`;
    const created = await github.write(session, 'POST', `${repo}/git/refs`, { ref: `refs/heads/${branch}`, sha: upTo });
    if (created.status !== 201 && !(created.status === 422 && /already exists/i.test(wordsOf(created.body)))) return declined(created, 'create a branch for the release', link);
    const opened = await github.write<ApiPull>(session, 'POST', `${repo}/pulls`, { title: `Release to ${server.branch}`, head: branch, base: server.branch, body: `Carries every change up to "${change.title}" (${upTo}).` });
    if (opened.status !== 201) {
      if (created.status === 201) await removeBranch(session, branch);
      return declined(opened, 'open a pull request for the release', link);
    }
    const earlier = await pulls.earlierRelease(session, server, opened.body.number);
    if (!earlier) return toRelease(session, server, String(opened.body.number));
    const closed = await github.write(session, 'PATCH', `${repo}/pulls/${opened.body.number}`, { state: 'closed' });
    if (closed.status !== 200) return declined(closed, 'withdraw the release it proposed while another was open', opened.body.html_url);
    await removeBranch(session, branch);
    return refuse(RefusalReason.PROPOSAL_OPEN, `Another release to ${server.branch} is awaiting approval or merge`, earlier.html_url);
  }

  async function openRelease(session: Session, server: Server, id: string): Promise<Result<ApiPull>> {
    const found = await pulls.findRelease(session, server, id);
    if (!found) return noRelease(server, id);
    if (found.state !== 'open') return refuse(RefusalReason.WRONG_STATE, `The release has been ${found.merged_at === null ? 'withdrawn' : 'merged'}`, found.html_url);
    return answer(found);
  }

  async function approveRelease(session: Session, server: Server, id: string): Promise<Result<Release>> {
    const found = await openRelease(session, server, id);
    if (!found.ok) return found;
    return (await approve(session, found.value, 'release')) ?? toRelease(session, server, id);
  }

  async function mergeRelease(session: Session, server: Server, id: string): Promise<Result<Release>> {
    const found = await openRelease(session, server, id);
    if (!found.ok) return found;
    const merged = await merge(session, found.value, 'release', { merge_method: 'merge', commit_title: `${found.value.title} (#${found.value.number})`, commit_message: (found.value.body ?? '').trim() });
    if (!merged.ok) return merged;
    if (isOwn(found.value)) await removeBranch(session, found.value.head.ref);
    return toRelease(session, server, id);
  }

  async function withdrawRelease(session: Session, server: Server, id: string): Promise<Result<Release>> {
    const found = await openRelease(session, server, id);
    if (!found.ok) return found;
    const closed = await github.write(session, 'PATCH', `${repo}/pulls/${found.value.number}`, { state: 'closed' });
    if (closed.status !== 200) return declined(closed, 'withdraw the release', found.value.html_url);
    if (isOwn(found.value)) await removeBranch(session, found.value.head.ref);
    return toRelease(session, server, id);
  }

  return { proposeDraft, approveDraft, mergeDraft, withdrawDraft, proposeRelease, approveRelease, mergeRelease, withdrawRelease };
}
