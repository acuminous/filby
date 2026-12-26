import type { Approval, Change, Draft, Hints, Release, User } from '@filby/driver-interface';
import { DraftState, ReleaseState } from '@filby/driver-interface';
import type { ApiPull, Changes } from './changes.js';
import { compact } from './changes.js';
import type { GitHub } from './github.js';
import { unexpected } from './github.js';
import type { ApiFile, History, Labels } from './history.js';
import { refPath } from './history.js';
import type { Account, Configuration, Reply, Server, Session } from './types.js';

type ApiEvent = {
  event: string;
  actor: Account | null;
  created_at: string;
};

type ApiRule = {
  type: string;
  parameters?: { require_last_push_approval?: boolean };
};

const states: Record<string, string> = { [ReleaseState.PROPOSED]: 'open', [ReleaseState.APPROVED]: 'open', [ReleaseState.MERGED]: 'closed', [ReleaseState.WITHDRAWN]: 'closed' };

export type Pulls = ReturnType<typeof createPulls>;

export function createPulls(configuration: Configuration, github: GitHub, history: History, changes: Changes) {
  const { repo } = history;

  async function* pulls(session: Session, branch: string, state: string): AsyncGenerator<ApiPull> {
    for (let path: string | undefined = `${repo}/pulls?state=${state}&base=${encodeURIComponent(branch)}&sort=created&direction=desc&per_page=100`; path !== undefined; ) {
      const reply: Reply<ApiPull[]> = await github.get<ApiPull[]>(session, path);
      if (reply.status !== 200) throw unexpected(reply, `the pull requests against ${branch}`);
      yield* reply.body;
      path = reply.next;
    }
  }

  async function pull(session: Session, id: string): Promise<ApiPull | undefined> {
    if (!/^[1-9]\d*$/.test(id)) return undefined;
    const reply = await github.get<ApiPull>(session, `${repo}/pulls/${id}`);
    if (reply.status === 404) return undefined;
    if (reply.status !== 200) throw unexpected(reply, `the pull request ${id}`);
    return reply.body;
  }

  async function author(session: Session, account: Account | null): Promise<User> {
    return account ? changes.person(session, account) : { id: 'ghost', name: 'ghost', link: 'https://github.com/ghost' };
  }

  async function proposal(session: Session, found: ApiPull): Promise<{ proposer: User; proposedAt: string }> {
    const reply = await github.all<ApiEvent>(session, `${repo}/issues/${found.number}/events?per_page=100`);
    const ready = reply.status === 200 ? reply.body.filter(({ event }) => event === 'ready_for_review').at(-1) : undefined;
    if (ready?.actor) return { proposer: await changes.person(session, ready.actor), proposedAt: ready.created_at };
    return { proposer: await author(session, found.user), proposedAt: found.created_at };
  }

  async function lastPushMustBeApprovedByAnother(session: Session, branch: string): Promise<boolean> {
    const reply = await github.all<ApiRule>(session, `${repo}/rules/branches/${refPath(branch)}?per_page=100`);
    if (reply.status !== 200) return false;
    return reply.body.some(({ type, parameters }) => type === 'pull_request' && parameters?.require_last_push_approval === true);
  }

  async function pushedLast(session: Session, found: ApiPull, user: User): Promise<boolean> {
    const commit = await history.load(session, found.head.sha);
    return commit?.account !== undefined && String(commit.account.id) === user.id;
  }

  async function mayApproveDraft(session: Session, found: ApiPull, state: DraftState, user: User): Promise<boolean> {
    if (state !== DraftState.PROPOSED || String(found.user?.id) === user.id) return false;
    if (!(await lastPushMustBeApprovedByAnother(session, found.base.ref))) return true;
    return !(await pushedLast(session, found, user));
  }

  async function draft(session: Session, found: ApiPull): Promise<Draft> {
    const [files, approvals] = await Promise.all([github.all<ApiFile>(session, `${repo}/pulls/${found.number}/files?per_page=100`), found.draft ? [] : changes.approvals(session, found.number)]);
    if (files.status !== 200) throw unexpected(files, `the files of the pull request ${found.number}`);
    const blobs = `https://github.com/${found.head.repo?.full_name ?? configuration.repository}/blob/${found.head.sha}`;
    const [approval] = approvals;
    const state = found.draft ? DraftState.DRAFT : approval ? DraftState.APPROVED : DraftState.PROPOSED;
    const hints: Hints = { mayApprove: await mayApproveDraft(session, found, state, session.user) };
    return compact({
      id: String(found.number),
      title: found.title,
      comment: found.body ?? '',
      ...changes.classify(files.body, blobs),
      link: found.html_url,
      state,
      author: await author(session, found.user),
      preparedAt: found.created_at,
      ...(!found.draft && (await proposal(session, found))),
      approver: approval?.approver,
      approvedAt: approval?.approvedAt,
      hints,
    });
  }

  async function* drafts(session: Session, server: Server): AsyncGenerator<ApiPull> {
    if (server.upstream === undefined) yield* pulls(session, server.branch, 'open');
  }

  async function openDraft(session: Session, server: Server, id: string): Promise<ApiPull | undefined> {
    const found = server.upstream === undefined ? await pull(session, id) : undefined;
    return found && found.state === 'open' && found.base.ref === server.branch ? found : undefined;
  }

  function stateOf(found: ApiPull, approvals: Approval[]): ReleaseState {
    if (found.merged_at !== null) return ReleaseState.MERGED;
    if (found.state !== 'open') return ReleaseState.WITHDRAWN;
    return approvals.length > 0 ? ReleaseState.APPROVED : ReleaseState.PROPOSED;
  }

  async function carried(session: Session, server: Server, labels: Labels | undefined, found: ApiPull): Promise<Change[]> {
    const merge = found.merged_at !== null && found.merge_commit_sha !== null ? await history.load(session, found.merge_commit_sha) : undefined;
    if (found.merged_at !== null && merge?.parents.length !== 2) return [];
    const [before, chosen] = merge ? (merge.parents as [string, string]) : [found.state === 'open' ? undefined : found.base.sha, found.head.sha];
    const from = await history.chosen(session, server, chosen);
    if (!from) return [];
    const held = before === undefined ? await history.start(session, server) : undefined;
    const until = before === undefined ? (held ? [held] : []) : await history.reached(session, server, before);
    return changes.listed(session, history.carried(session, labels, from, until));
  }

  async function describe(session: Session, server: Server, labels: Labels | undefined, listed: ApiPull): Promise<Omit<Release, 'hints'>> {
    const open = listed.state === 'open';
    const found = listed.merged_at !== null && listed.merged_by === undefined ? ((await pull(session, String(listed.number))) ?? listed) : listed;
    const approvals = await changes.approvals(session, found.number, open);
    return compact({
      id: String(found.number),
      server: server.id,
      state: stateOf(found, approvals),
      changes: await carried(session, server, labels, found),
      link: found.html_url,
      proposer: await author(session, found.user),
      proposedAt: found.created_at,
      approvals,
      merger: found.merged_at !== null && found.merged_by ? await changes.person(session, found.merged_by) : undefined,
      mergedAt: found.merged_at ?? undefined,
    });
  }

  async function release(session: Session, server: Server, labels: Labels | undefined, found: ApiPull): Promise<Release> {
    const open = found.state === 'open';
    const described = open ? await describe(session, server, labels, found) : await github.once(session, `release ${found.number} ${found.updated_at}`, () => describe(session, server, labels, found));
    const { id } = session.user;
    const mayApprove = open && described.proposer.id !== id && !described.approvals.some(({ approver }) => approver.id === id);
    return { ...described, hints: { mayApprove } };
  }

  async function* releases(session: Session, server: Server, state: ReleaseState | undefined): AsyncGenerator<ApiPull> {
    if (server.upstream === undefined) return;
    for await (const found of pulls(session, server.branch, state === undefined ? 'all' : (states[state] as string))) {
      if (found.draft) continue;
      if (state === ReleaseState.MERGED && found.merged_at === null) continue;
      if (state === ReleaseState.WITHDRAWN && found.merged_at !== null) continue;
      if ((state === ReleaseState.PROPOSED || state === ReleaseState.APPROVED) && (await changes.approvals(session, found.number)).length > 0 !== (state === ReleaseState.APPROVED)) continue;
      yield found;
    }
  }

  return { drafts, openDraft, draft, releases, release };
}
