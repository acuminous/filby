import type { Change, Draft, Hints, Release, User } from '@filby/driver-interface';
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
  parameters?: { require_last_push_approval?: boolean; allowed_merge_methods?: string[] };
};

type Reviewed = {
  number: number;
  reviewDecision: string | null;
  viewerDidAuthor: boolean;
  viewerLatestReview: { state: string } | null;
};

export type Rules = {
  lastPushApproval: boolean;
  methods?: string[];
};

export type Review = {
  approved: boolean;
  authored: boolean;
  approvedByViewer: boolean;
};

export type Reviews = (number: number) => Promise<Review>;

const reviewed = 'number reviewDecision viewerDidAuthor viewerLatestReview { state }';
const OPEN = `query Open($owner: String!, $name: String!, $branch: String!) { repository(owner: $owner, name: $name) { pullRequests(states: OPEN, baseRefName: $branch, first: 100, orderBy: { field: CREATED_AT, direction: DESC }) { nodes { ${reviewed} } } } }`;
const ONE = `query One($owner: String!, $name: String!, $number: Int!) { repository(owner: $owner, name: $name) { pullRequest(number: $number) { ${reviewed} } } }`;

const states: Record<string, string> = { [ReleaseState.PROPOSED]: 'open', [ReleaseState.APPROVED]: 'open', [ReleaseState.MERGED]: 'closed', [ReleaseState.WITHDRAWN]: 'closed' };

export type Pulls = ReturnType<typeof createPulls>;

export function createPulls(configuration: Configuration, github: GitHub, history: History, changes: Changes) {
  const { repo } = history;
  const [owner = '', name = ''] = configuration.repository.split('/');

  function toReview(found: Reviewed | null | undefined): Review {
    return { approved: found?.reviewDecision === 'APPROVED', authored: found?.viewerDidAuthor === true, approvedByViewer: found?.viewerLatestReview?.state === 'APPROVED' };
  }

  async function ask<Data>(session: Session, query: string, variables: Record<string, unknown>): Promise<Data> {
    const { data, errors } = await github.graphql<Data>(session, query, { owner, name, ...variables });
    if (errors?.length || !data) throw new Error(`GitHub did not say whether a pull request is approved${errors?.[0] ? `: ${errors[0].message}` : ''}`);
    return data;
  }

  async function review(session: Session, number: number): Promise<Review> {
    const data = await ask<{ repository: { pullRequest: Reviewed | null } | null }>(session, ONE, { number });
    return toReview(data.repository?.pullRequest);
  }

  function reviews(session: Session, branch: string): Reviews {
    let listed: Promise<Map<number, Review>> | undefined;
    return async (number) => {
      listed ??= ask<{ repository: { pullRequests: { nodes: (Reviewed | null)[] } } | null }>(session, OPEN, { branch }).then((data) => new Map((data.repository?.pullRequests.nodes ?? []).flatMap((each) => (each ? [[each.number, toReview(each)]] : []))));
      return (await listed).get(number) ?? review(session, number);
    };
  }

  async function rules(session: Session, branch: string): Promise<Rules> {
    const reply = await github.all<ApiRule>(session, `${repo}/rules/branches/${refPath(branch)}?per_page=100`);
    if (reply.status !== 200) return { lastPushApproval: false };
    const held = reply.body.filter(({ type }) => type === 'pull_request').map(({ parameters }) => parameters ?? {});
    const allowed = held.flatMap(({ allowed_merge_methods }) => (Array.isArray(allowed_merge_methods) ? [allowed_merge_methods] : []));
    const [first, ...rest] = allowed;
    return { lastPushApproval: held.some(({ require_last_push_approval }) => require_last_push_approval === true), ...(first && { methods: first.filter((method) => rest.every((each) => each.includes(method))) }) };
  }

  async function mayMerge(session: Session, branch: string, method: string): Promise<boolean> {
    const [{ push }, { methods }] = await Promise.all([github.permissions(session), rules(session, branch)]);
    return push && (methods === undefined || methods.includes(method));
  }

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
    return account ? changes.person(session, account) : { id: 'ghost', name: 'ghost', link: `${configuration.addresses.site}/ghost` };
  }

  async function proposal(session: Session, found: ApiPull): Promise<{ proposer: User; proposedAt: string }> {
    const reply = await github.all<ApiEvent>(session, `${repo}/issues/${found.number}/events?per_page=100`);
    const ready = reply.status === 200 ? reply.body.filter(({ event }) => event === 'ready_for_review').at(-1) : undefined;
    if (ready?.actor) return { proposer: await changes.person(session, ready.actor), proposedAt: ready.created_at };
    return { proposer: await author(session, found.user), proposedAt: found.created_at };
  }

  async function pushedLast(session: Session, found: ApiPull, user: User): Promise<boolean> {
    const commit = await history.load(session, found.head.sha);
    return commit?.account !== undefined && String(commit.account.id) === user.id;
  }

  async function draftHints(session: Session, found: ApiPull, held: Review | undefined): Promise<Required<Hints>> {
    if (!held) return { mayApprove: false, mayMerge: false };
    if (held.approved) return { mayApprove: false, mayMerge: await mayMerge(session, found.base.ref, 'squash') };
    if (held.authored || held.approvedByViewer) return { mayApprove: false, mayMerge: false };
    const { push } = await github.permissions(session);
    const { lastPushApproval } = await rules(session, found.base.ref);
    return { mayApprove: push && !(lastPushApproval && (await pushedLast(session, found, session.user))), mayMerge: false };
  }

  async function held(session: Session, found: ApiPull, given?: Reviews): Promise<Review | undefined> {
    if (found.draft || found.state !== 'open') return undefined;
    return given ? given(found.number) : review(session, found.number);
  }

  async function draft(session: Session, found: ApiPull, given?: Reviews): Promise<Draft> {
    const [files, approvals, standing] = await Promise.all([github.all<ApiFile>(session, `${repo}/pulls/${found.number}/files?per_page=100`), found.draft ? [] : changes.approvals(session, found.number), held(session, found, given)]);
    if (files.status !== 200) throw unexpected(files, `the files of the pull request ${found.number}`);
    const blobs = `${configuration.addresses.site}/${found.head.repo?.full_name ?? configuration.repository}/blob/${found.head.sha}`;
    const state = found.draft ? DraftState.DRAFT : standing?.approved ? DraftState.APPROVED : DraftState.PROPOSED;
    const approval = state === DraftState.APPROVED ? approvals[0] : undefined;
    const hints: Hints = await draftHints(session, found, standing);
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

  function stateOf(found: ApiPull, standing: Review | undefined): ReleaseState {
    if (found.merged_at !== null) return ReleaseState.MERGED;
    if (found.state !== 'open') return ReleaseState.WITHDRAWN;
    return standing?.approved ? ReleaseState.APPROVED : ReleaseState.PROPOSED;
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

  async function describe(session: Session, server: Server, labels: Labels | undefined, listed: ApiPull, standing?: Review): Promise<Omit<Release, 'hints'>> {
    const open = listed.state === 'open';
    const found = listed.merged_at !== null && listed.merged_by === undefined ? ((await pull(session, String(listed.number))) ?? listed) : listed;
    const approvals = await changes.approvals(session, found.number, open);
    return compact({
      id: String(found.number),
      server: server.id,
      state: stateOf(found, standing),
      changes: await carried(session, server, labels, found),
      name: `#${found.number}`,
      link: found.html_url,
      proposer: await author(session, found.user),
      proposedAt: found.created_at,
      approvals,
      merger: found.merged_at !== null && found.merged_by ? await changes.person(session, found.merged_by) : undefined,
      mergedAt: found.merged_at ?? undefined,
    });
  }

  async function releaseHints(session: Session, found: ApiPull, standing: Review | undefined): Promise<Required<Hints>> {
    if (!standing) return { mayApprove: false, mayMerge: false };
    const { push } = await github.permissions(session);
    return { mayApprove: push && !standing.authored && !standing.approvedByViewer, mayMerge: standing.approved && (await mayMerge(session, found.base.ref, 'merge')) };
  }

  async function unlinked(session: Session, server: Server, found: ApiPull): Promise<boolean> {
    if (found.merged_at === null) return false;
    const merge = found.merge_commit_sha === null ? undefined : await history.load(session, found.merge_commit_sha);
    if (merge?.parents.length === 2) return false;
    const at = await history.head(session, server.branch);
    const newest = at.state === 'found' ? await history.load(session, at.sha) : undefined;
    return !newest || !(await history.within(session, found.head.sha, newest));
  }

  async function release(session: Session, server: Server, labels: Labels | undefined, found: ApiPull, given?: Reviews): Promise<Release> {
    const standing = await held(session, found, given);
    const described = found.state === 'open' ? await describe(session, server, labels, found, standing) : await github.once(session, `release ${found.number} ${found.updated_at}`, () => describe(session, server, labels, found));
    return { ...described, ...((await unlinked(session, server, found)) && { unlinked: true }), hints: await releaseHints(session, found, standing) };
  }

  async function* releases(session: Session, server: Server, state: ReleaseState | undefined, given: Reviews = reviews(session, server.branch)): AsyncGenerator<ApiPull> {
    if (server.upstream === undefined) return;
    for await (const found of pulls(session, server.branch, state === undefined ? 'all' : (states[state] as string))) {
      if (found.draft) continue;
      if (state === ReleaseState.MERGED && found.merged_at === null) continue;
      if (state === ReleaseState.WITHDRAWN && found.merged_at !== null) continue;
      if ((state === ReleaseState.PROPOSED || state === ReleaseState.APPROVED) && (await given(found.number)).approved !== (state === ReleaseState.APPROVED)) continue;
      yield found;
    }
  }

  async function openRelease(session: Session, server: Server): Promise<ApiPull | undefined> {
    if (server.upstream === undefined) return undefined;
    for await (const found of pulls(session, server.branch, 'open')) if (!found.draft) return found;
    return undefined;
  }

  async function earlierRelease(session: Session, server: Server, number: number): Promise<ApiPull | undefined> {
    let earliest: ApiPull | undefined;
    for await (const found of pulls(session, server.branch, 'open')) if (!found.draft && found.number < number && !(earliest && earliest.number < found.number)) earliest = found;
    return earliest;
  }

  async function findRelease(session: Session, server: Server, id: string): Promise<ApiPull | undefined> {
    const found = server.upstream === undefined ? undefined : await pull(session, id);
    return found && !found.draft && found.base.ref === server.branch ? found : undefined;
  }

  async function findDraft(session: Session, server: Server, id: string): Promise<ApiPull | undefined> {
    const found = server.upstream === undefined ? await pull(session, id) : undefined;
    return found && found.base.ref === server.branch ? found : undefined;
  }

  return { author, pulls, drafts, openDraft, findDraft, draft, draftHints, releases, release, releaseHints, openRelease, earlierRelease, findRelease, reviews, review };
}
