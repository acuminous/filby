import { Access, ChangeListing, ChangeType, DraftState, interfaceVersion, RefusalReason, ReleaseState, SignInMethod, SignInStatus } from '../src/index.js';
import type { Approval, Arrival, Capabilities, Change, Draft, Driver, Fixture, FixtureUser, Hints, Migration, Page, PageRequest, Refusal, Release, Result, SignInStep, User } from '../src/index.js';

export type Fault =
  | 'incompatibleInterfaceVersion'
  | 'invalidInterfaceVersion'
  | 'namelessDriver'
  | 'acceptsAnyPassword'
  | 'namelessBranch'
  | 'branchForAnyServer'
  | 'signOutKeepsSession'
  | 'readsWhenItSaysItCannot'
  | 'refusesReadsItSaysItAllows'
  | 'nobodyMayApprove'
  | 'refusesWhatAccessGives'
  | 'signedInUserCannotReadChanges'
  | 'waitingAnswersNobody'
  | 'actsWithoutUser'
  | 'ignoresPageSize'
  | 'ignoresPageNumber'
  | 'neverSaysMore'
  | 'originOfAnotherLevel'
  | 'originIgnoresNamespace'
  | 'listsOldestFirst'
  | 'hidesDraftsOfOtherAuthors'
  | 'authorApprovesDraft'
  | 'withdrawingClosesDraft'
  | 'releaseCarriesOnlyChosen'
  | 'manyProposedReleases'
  | 'proposerApprovesRelease'
  | 'withdrawingLeavesReleaseProposed'
  | 'approvingLeavesChangesAvailable'
  | 'forgetsWhoReleased'
  | 'releaseNamesProposerAsApprover'
  | 'draftChangeNamesRelease'
  | 'offeredChangeNamesRelease'
  | 'originForgetsRelease'
  | 'originNamesProposerAsAuthor'
  | 'hintsEveryoneMayApprove'
  | 'approvalNotMerged'
  | 'approvingMergesDraft'
  | 'approvingMergesRelease'
  | 'mergesUnapprovedDraft'
  | 'mergesUnapprovedRelease'
  | 'mergingKeepsDraft'
  | 'mergingLeavesChangesAvailable'
  | 'forgetsWhoMerged'
  | 'approvedReleaseAllowsAnotherProposal'
  | 'approvedDraftCannotBeWithdrawn'
  | 'approvedReleaseCannotBeWithdrawn'
  | 'withdrawingKeepsDraftApproval'
  | 'hintsEveryoneMayMerge'
  | 'nothingEverWaits'
  | 'nothingWaitsToBeMerged'
  | 'somethingAlwaysWaitsToBeMerged'
  | 'onePackageVersionForEveryChange'
  | 'packageVersionForAnyChange'
  | 'packageVersionForAnyServer'
  | 'everyMergedReleaseUnlinked'
  | 'unlinkedNotReported'
  | 'unlinkedChangesArrive'
  | 'unlinkedForEver'
  | 'instancesKeepSessionsApart'
  | 'instancesKeepSignInsApart'
  | 'everyInstanceRenews'
  | 'approvesApprovedDraft'
  | 'anotherUserApprovesApprovedDraft'
  | 'userApprovesReleaseTwice'
  | 'datesWithoutZone'
  | 'ignoresPageNumberAndAlwaysSaysMore'
  | 'editsHaveNoChangeType';

export type StubOptions = {
  signIn?: SignInMethod;
  anonymous?: Access[];
  hints?: boolean;
  drafts?: boolean;
  releases?: boolean;
  mergesOnApproval?: boolean;
  unlinked?: boolean;
  shared?: boolean;
  password?: boolean;
  fault?: Fault;
};

type StoredChange = Omit<Change, 'approver'> & { approver?: User; approvedAt?: string; packageVersion?: string };
type StoredDraft = Omit<Draft, 'hints'>;
type StoredRelease = Omit<Release, 'hints'>;

const servers = { first: 'staging', second: 'production' };

const people: Record<FixtureUser, User & { password: string }> = {
  one: { id: 'u1', name: 'Ada Example', password: 'ada-secret' },
  two: { id: 'u2', name: 'Ben Example', password: 'ben-secret' },
};

function refusal(reason: RefusalReason, message: string): { ok: false; refusal: Refusal } {
  return { ok: false, refusal: { reason, message } };
}

function answer<Value>(value: Value): { ok: true; value: Value } {
  return { ok: true, value };
}

function publicUser({ id, name }: User): User {
  return { id, name };
}

export function createStub(options: StubOptions = {}): Fixture {
  const { signIn = SignInMethod.PASSWORD, anonymous = [], hints = true, drafts: draftsSupported = true, releases: releasesSupported = true, mergesOnApproval = true, unlinked: unlinkedSupported = true, shared = true, password: passwordSupplied = true, fault } = options;

  let sequence = 0;
  let sessions = new Map<string, User>();
  let attempts = new Map<string, number>();
  let homes = new Map<string, number>();
  let due = new Set<string>();
  let renewed = 0;
  let instance = 0;
  let drafts: StoredDraft[] = [];
  let releases: StoredRelease[] = [];
  let squashed = new Set<string>();
  let present: Record<string, StoredChange[]> = { [servers.first]: [], [servers.second]: [] };

  const next = (prefix: string) => `${prefix}-${++sequence}`;
  const now = () => {
    const date = new Date(Date.UTC(2026, 0, 1) + ++sequence * 1000).toISOString();
    return fault === 'datesWithoutZone' ? date.slice(0, 19) : date;
  };
  const migrations = (added: Arrival['migrations']): Migration[] => added.map(({ namespace, level, name }) => ({ namespace, level, name, link: `https://changes.example.com/migrations/${name}` }));
  const permitted: Record<string, Access[]> = {
    [servers.first]: draftsSupported ? [Access.READ_CHANGES, Access.READ_DRAFTS, Access.PROPOSE_DRAFT, Access.APPROVE_DRAFT, ...(mergesOnApproval ? [] : [Access.MERGE_DRAFT]), Access.WITHDRAW_DRAFT] : [Access.READ_CHANGES],
    [servers.second]: releasesSupported ? [Access.READ_CHANGES, Access.PROPOSE_RELEASE, Access.APPROVE_RELEASE, ...(mergesOnApproval ? [] : [Access.MERGE_RELEASE]), Access.WITHDRAW_RELEASE] : [Access.READ_CHANGES],
  };
  const open: string[] = [ReleaseState.PROPOSED, ReleaseState.APPROVED];
  const approval = (approver: User, approvedAt: string): Approval => ({ approver, approvedAt });
  const version: string = fault === 'incompatibleInterfaceVersion' ? '99.0.0' : fault === 'invalidInterfaceVersion' ? 'latest' : interfaceVersion;
  const newestFirst = <Item>(items: Item[]) => (fault === 'listsOldestFirst' ? [...items] : [...items].reverse());

  function user(session: string | undefined) {
    if (session === undefined || !sessions.has(session)) return undefined;
    if (fault === 'instancesKeepSessionsApart' && homes.get(session) !== instance) return undefined;
    const renewal = fault === 'everyInstanceRenews' ? `${session} on ${instance}` : `${session} on 0`;
    if (due.delete(renewal)) renewed += 1;
    return sessions.get(session);
  }

  function started(attempt: string) {
    return attempts.has(attempt) && (fault !== 'instancesKeepSignInsApart' || attempts.get(attempt) === instance);
  }

  function elsewhere(first: Driver): Driver {
    const entries = Object.entries(first).map(([name, member]) => {
      if (typeof member !== 'function') return [name, member];
      const call = member as (request: unknown) => unknown;
      return [
        name,
        (request: unknown) => {
          instance = 1;
          try {
            return call(request);
          } finally {
            instance = 0;
          }
        },
      ];
    });
    return Object.fromEntries(entries) as Driver;
  }

  function reader(session: string | undefined, needed: Access) {
    if (needed === Access.READ_DRAFTS && !draftsSupported) return refusal(RefusalReason.NOT_PERMITTED, 'This driver has no drafts');
    if (user(session)) return undefined;
    if (fault === 'readsWhenItSaysItCannot') return undefined;
    if (anonymous.includes(needed) && fault !== 'refusesReadsItSaysItAllows') return undefined;
    return refusal(RefusalReason.NOT_SIGNED_IN, 'Sign in to read changes');
  }

  function actor(session: string | undefined, supported: boolean): Result<User> {
    const current = user(session);
    if (current && (!supported || fault === 'refusesWhatAccessGives')) return refusal(RefusalReason.NOT_PERMITTED, 'This driver does not allow that');
    if (current) return answer(current);
    if (fault === 'actsWithoutUser') return answer(people.one);
    return refusal(RefusalReason.NOT_SIGNED_IN, 'Sign in to change anything');
  }

  function page<Item>(items: Item[], request: PageRequest): Page<Item> {
    const size = fault === 'ignoresPageSize' ? items.length : request.size;
    const start = fault === 'ignoresPageNumber' || fault === 'ignoresPageNumberAndAlwaysSaysMore' ? 0 : (request.number - 1) * size;
    const listed = items.slice(start, start + size);
    return { items: listed, more: fault === 'ignoresPageNumberAndAlwaysSaysMore' ? listed.length > 0 : fault !== 'neverSaysMore' && start + size < items.length };
  }

  function available(server: string): StoredChange[] {
    if (server !== servers.second) return [];
    const held = new Set((present[servers.second] as StoredChange[]).map((change) => change.id));
    const offered = (present[servers.first] as StoredChange[]).filter((change) => !held.has(change.id));
    if (fault !== 'offeredChangeNamesRelease') return offered;
    return offered.map((change) => ({ ...change, release: { proposer: change.author, proposedAt: change.since, approvals: [approval(change.author, change.since)], merger: change.author } }));
  }

  function publicChange({ packageVersion, ...change }: StoredChange): Change {
    return fault === 'editsHaveNoChangeType' ? { ...change, changeTypes: change.changeTypes.filter((type) => type !== ChangeType.MIGRATION_EDITS) } : change;
  }

  function hinted<Item extends StoredDraft | StoredRelease>(item: Item, author: User, session: string | undefined): Item & { hints?: Hints } {
    const current = user(session);
    if (!hints || !current) return item;
    return { ...item, hints: { mayApprove: fault === 'hintsEveryoneMayApprove' || (item.state === DraftState.PROPOSED && current.id !== author.id), mayMerge: fault === 'hintsEveryoneMayMerge' || (!mergesOnApproval && item.state === DraftState.APPROVED) } };
  }

  const draftFor = (draft: StoredDraft, session: string | undefined): Draft => hinted(draft, draft.author, session);
  const releaseFor = (release: StoredRelease, session: string | undefined): Release => hinted(isUnlinked(release) ? { ...release, unlinked: true } : release, release.proposer, session);

  function isUnlinked(release: StoredRelease) {
    if (fault === 'everyMergedReleaseUnlinked') return release.state === ReleaseState.MERGED;
    if (fault === 'unlinkedNotReported' || !squashed.has(release.id)) return false;
    if (fault === 'unlinkedForEver') return true;
    const [newest] = release.changes;
    return !(present[release.server] as StoredChange[]).some((change) => change.id === newest?.id);
  }

  function findDraft(server: string, id: string) {
    return server === servers.first ? drafts.find((draft) => draft.id === id) : undefined;
  }

  function findRelease(server: string, id: string) {
    return releases.find((release) => release.server === server && release.id === id);
  }

  function replaceDraft(draft: StoredDraft) {
    drafts = drafts.map((each) => (each.id === draft.id ? draft : each));
    return draft;
  }

  function replaceRelease(release: StoredRelease) {
    releases = releases.map((each) => (each.id === release.id ? release : each));
    return release;
  }

  function mergedDraft(draft: StoredDraft): Change {
    const { state, proposer, proposedAt, preparedAt, approver, approvedAt, ...rest } = draft;
    const since = now();
    const author = fault === 'originNamesProposerAsAuthor' && proposer ? proposer : draft.author;
    const released = approver && approvedAt && fault === 'draftChangeNamesRelease' ? { release: { proposer: approver, proposedAt: approvedAt, approvals: [approval(approver, approvedAt)], merger: approver } } : {};
    const change: StoredChange = { ...rest, id: next('change'), author, ...(approver && approvedAt ? { approver, approvedAt } : {}), since, ...released };
    if (fault !== 'mergingKeepsDraft') drafts = drafts.filter((each) => each.id !== draft.id);
    (present[servers.first] as StoredChange[]).push(change);
    return publicChange(change);
  }

  function carry(release: StoredRelease, merger: User, since: string) {
    const { proposer, proposedAt, approvals } = release;
    (present[release.server] as StoredChange[]).push(...[...release.changes].reverse().map((change) => ({ ...change, since, ...(fault === 'forgetsWhoReleased' ? {} : { release: { proposer, proposedAt, approvals, merger } }) })));
  }

  function mergedRelease(release: StoredRelease, merger: User): StoredRelease {
    const mergedAt = now();
    if (fault !== 'approvingLeavesChangesAvailable' && fault !== 'mergingLeavesChangesAvailable') carry(release, merger, mergedAt);
    return replaceRelease({ ...release, state: ReleaseState.MERGED, ...(fault === 'forgetsWhoMerged' ? {} : { merger, mergedAt }) });
  }

  function signedIn(person: User): SignInStep {
    const session = next('session');
    sessions.set(session, publicUser(person));
    homes.set(session, instance);
    return { status: SignInStatus.SIGNED_IN, session, user: publicUser(person) };
  }

  const driver: Driver = {
    interfaceVersion: version,

    async capabilities(): Promise<Capabilities> {
      return { name: fault === 'namelessDriver' ? ' ' : 'Stub', signIn, mergesOnApproval };
    },

    async signIn(request) {
      if (request.method !== signIn) return refusal(RefusalReason.OTHER, `This driver signs in by ${signIn}`);
      if (request.method === SignInMethod.PASSWORD) {
        const person = Object.values(people).find((each) => each.name === request.userName);
        if (!person || (person.password !== request.password && fault !== 'acceptsAnyPassword')) return refusal(RefusalReason.CREDENTIALS_REJECTED, 'The user name or password is wrong');
        return answer(signedIn(person));
      }
      const attempt = next('attempt');
      attempts.set(attempt, instance);
      if (request.method === SignInMethod.DEVICE) return answer({ status: SignInStatus.AWAITING_CODE, attempt, code: 'ABCD-1234', link: 'https://changes.example.com/device', expiresAt: now(), retryAfterSeconds: 5 });
      return answer({ status: SignInStatus.AWAITING_RETURN, attempt, link: `https://changes.example.com/authorise?return=${encodeURIComponent(request.returnTo)}` });
    },

    async continueSignIn(request) {
      if (!started(request.attempt)) return refusal(RefusalReason.NOT_FOUND, 'That sign-in was never started or has expired');
      if (signIn === SignInMethod.DEVICE) return answer({ status: SignInStatus.AWAITING_CODE, attempt: request.attempt, code: 'ABCD-1234', link: 'https://changes.example.com/device', expiresAt: now(), retryAfterSeconds: 5 });
      const person = Object.values(people).find((each) => each.id === request.returned?.user);
      if (!person) return refusal(RefusalReason.CREDENTIALS_REJECTED, 'The sign-in was not completed');
      attempts.delete(request.attempt);
      return answer(signedIn(person));
    },

    async signOut({ session }) {
      if (fault !== 'signOutKeepsSession' && (fault !== 'instancesKeepSessionsApart' || homes.get(session) === instance)) sessions.delete(session);
    },

    async whoAmI({ session }) {
      const current = user(session);
      return current ? answer(current) : refusal(RefusalReason.NOT_SIGNED_IN, 'Nobody is signed in');
    },

    async branch({ server }) {
      if (!Object.values(servers).includes(server) && fault !== 'branchForAnyServer') return refusal(RefusalReason.NOT_FOUND, 'No such server');
      return answer({ name: fault === 'namelessBranch' ? ' ' : `branch-of-${server}` });
    },

    async access({ session, server }) {
      if (!user(session)) return fault === 'nobodyMayApprove' ? [...anonymous, Access.APPROVE_DRAFT] : [...anonymous];
      const allowed = permitted[server] ?? [];
      return fault === 'signedInUserCannotReadChanges' ? allowed.filter((each) => each !== Access.READ_CHANGES) : [...allowed];
    },

    async waiting({ session, server }) {
      const current = user(session);
      if (!current) return fault === 'waitingAnswersNobody' ? answer({ toPropose: false, toApprove: false, toMerge: false }) : refusal(RefusalReason.NOT_SIGNED_IN, 'Sign in to see what is waiting for you');
      if (fault === 'nothingEverWaits') return answer({ toPropose: false, toApprove: false, toMerge: false });
      const merging = (approved: boolean) => fault === 'somethingAlwaysWaitsToBeMerged' || (fault !== 'nothingWaitsToBeMerged' && !mergesOnApproval && approved);
      if (server === servers.first) {
        return answer({
          toPropose: drafts.some((draft) => draft.state === DraftState.DRAFT),
          toApprove: drafts.some((draft) => draft.state === DraftState.PROPOSED && draft.author.id !== current.id),
          toMerge: merging(drafts.some((draft) => draft.state === DraftState.APPROVED)),
        });
      }
      const waiting = releases.find((release) => release.server === server && open.includes(release.state));
      return answer({ toPropose: !waiting && available(server).length > 0, toApprove: waiting?.state === ReleaseState.PROPOSED && waiting.proposer.id !== current.id, toMerge: merging(waiting?.state === ReleaseState.APPROVED) });
    },

    async listDrafts({ session, server, page: request }) {
      const refused = reader(session, Access.READ_DRAFTS);
      if (refused) return refused;
      const current = user(session);
      const open = server === servers.first ? drafts : [];
      const visible = fault === 'hidesDraftsOfOtherAuthors' ? open.filter((draft) => draft.author.id === current?.id) : open;
      return answer(page(newestFirst(visible).map((draft) => draftFor(draft, session)), request));
    },

    async getDraft({ session, server, draft: id }) {
      const refused = reader(session, Access.READ_DRAFTS);
      if (refused) return refused;
      const draft = findDraft(server, id);
      return draft ? answer(draftFor(draft, session)) : refusal(RefusalReason.NOT_FOUND, 'No such draft');
    },

    async proposeDraft({ session, server, draft: id }) {
      const acting = actor(session, draftsSupported);
      if (!acting.ok) return acting;
      const draft = findDraft(server, id);
      if (!draft) return refusal(RefusalReason.NOT_FOUND, 'No such draft');
      if (draft.state !== DraftState.DRAFT) return refusal(RefusalReason.WRONG_STATE, 'The draft is already proposed');
      return answer(draftFor(replaceDraft({ ...draft, state: DraftState.PROPOSED, proposer: acting.value, proposedAt: now() }), session));
    },

    async approveDraft({ session, server, draft: id }) {
      const acting = actor(session, draftsSupported);
      if (!acting.ok) return acting;
      const draft = findDraft(server, id);
      if (!draft) return refusal(RefusalReason.NOT_FOUND, 'No such draft');
      if (draft.state !== DraftState.PROPOSED && !(draft.state === DraftState.APPROVED && (fault === 'approvesApprovedDraft' || (fault === 'anotherUserApprovesApprovedDraft' && draft.approver?.id !== user(session)?.id)))) return refusal(RefusalReason.WRONG_STATE, 'The draft is not awaiting approval');
      if (fault !== 'authorApprovesDraft' && draft.author.id === acting.value.id) return refusal(RefusalReason.NOT_PERMITTED, 'The author of a draft cannot approve it');
      const approved: StoredDraft = { ...draft, state: DraftState.APPROVED, approver: acting.value, approvedAt: now() };
      if (fault === 'approvalNotMerged') return answer(draftFor(replaceDraft(approved), session));
      if (mergesOnApproval || fault === 'approvingMergesDraft') return answer(mergedDraft(approved));
      return answer(draftFor(replaceDraft(approved), session));
    },

    async mergeDraft({ session, server, draft: id }) {
      const acting = actor(session, draftsSupported && !mergesOnApproval);
      if (!acting.ok) return acting;
      const draft = findDraft(server, id);
      if (!draft) return refusal(RefusalReason.NOT_FOUND, 'No such draft');
      if (draft.state !== DraftState.APPROVED && fault !== 'mergesUnapprovedDraft') return refusal(RefusalReason.WRONG_STATE, 'The draft has not been approved');
      return answer(mergedDraft(draft));
    },

    async withdrawDraft({ session, server, draft: id }) {
      const acting = actor(session, draftsSupported);
      if (!acting.ok) return acting;
      const draft = findDraft(server, id);
      if (!draft) return refusal(RefusalReason.NOT_FOUND, 'No such draft');
      if (draft.state === DraftState.DRAFT || (draft.state === DraftState.APPROVED && fault === 'approvedDraftCannotBeWithdrawn')) return refusal(RefusalReason.WRONG_STATE, 'The draft has not been proposed');
      const { proposer, proposedAt, approver, approvedAt, ...rest } = draft;
      const withdrawn: StoredDraft = { ...rest, ...(fault === 'withdrawingKeepsDraftApproval' && approver ? { approver, approvedAt } : {}), state: DraftState.DRAFT };
      if (fault === 'withdrawingClosesDraft') drafts = drafts.filter((each) => each.id !== id);
      else replaceDraft(withdrawn);
      return answer(draftFor(withdrawn, session));
    },

    async listChanges({ session, server, listing, page: request }) {
      const refused = reader(session, Access.READ_CHANGES);
      if (refused) return refused;
      const listed = listing === ChangeListing.AVAILABLE ? available(server) : (present[server] ?? []);
      return answer(page(newestFirst(listed).map(publicChange), request));
    },

    async getPackageVersion({ session, server, change: id }) {
      const refused = reader(session, Access.READ_CHANGES);
      if (refused) return refused;
      if (!Object.values(servers).includes(server) && fault !== 'packageVersionForAnyServer') return refusal(RefusalReason.NOT_FOUND, 'No such server');
      const change = (present[servers.first] as StoredChange[]).find((each) => each.id === id);
      if (fault === 'packageVersionForAnyChange') return answer({ version: change?.packageVersion ?? '0.0.0' });
      if (change?.packageVersion === undefined) return refusal(RefusalReason.NOT_FOUND, 'No such change');
      return answer({ version: fault === 'onePackageVersionForEveryChange' ? '0.0.0' : change.packageVersion });
    },

    async listReleases({ session, server, state, page: request }) {
      const refused = reader(session, Access.READ_CHANGES);
      if (refused) return refused;
      const listed = releases.filter((release) => release.server === server && (state === undefined || release.state === state));
      return answer(page(newestFirst(listed).map((release) => releaseFor(release, session)), request));
    },

    async proposeRelease({ session, server, upTo }) {
      const acting = actor(session, releasesSupported);
      if (!acting.ok) return acting;
      if (server !== servers.second) return refusal(RefusalReason.NOT_FOUND, 'This server receives no releases');
      const blocking: string[] = fault === 'approvedReleaseAllowsAnotherProposal' ? [ReleaseState.PROPOSED] : open;
      if (fault !== 'manyProposedReleases' && releases.some((release) => release.server === server && blocking.includes(release.state))) return refusal(RefusalReason.PROPOSAL_OPEN, 'Another release to this server is open');
      const waiting = available(server);
      const chosen = waiting.findIndex((change) => change.id === upTo);
      if (chosen < 0) return refusal(RefusalReason.NOT_FOUND, 'That change is not available to this server');
      const carried = fault === 'releaseCarriesOnlyChosen' ? waiting.slice(chosen, chosen + 1) : waiting.slice(0, chosen + 1);
      const id = next('release');
      const release: StoredRelease = { id, server, state: ReleaseState.PROPOSED, changes: [...carried].reverse().map(publicChange), link: `https://changes.example.com/releases/${id}`, proposer: acting.value, proposedAt: now(), approvals: [] };
      releases.push(release);
      return answer(releaseFor(release, session));
    },

    async approveRelease({ session, server, release: id }) {
      const acting = actor(session, releasesSupported);
      if (!acting.ok) return acting;
      const release = findRelease(server, id);
      if (!release) return refusal(RefusalReason.NOT_FOUND, 'No such release');
      if (release.state !== ReleaseState.PROPOSED && !(fault === 'userApprovesReleaseTwice' && release.state === ReleaseState.APPROVED)) return refusal(RefusalReason.WRONG_STATE, 'The release is not awaiting approval');
      if (fault !== 'proposerApprovesRelease' && release.proposer.id === acting.value.id) return refusal(RefusalReason.NOT_PERMITTED, 'The user who proposed a release cannot approve it');
      const approved: StoredRelease = { ...release, state: ReleaseState.APPROVED, approvals: [...release.approvals, approval(fault === 'releaseNamesProposerAsApprover' ? release.proposer : acting.value, now())] };
      if (fault === 'approvalNotMerged') return answer(releaseFor(replaceRelease(approved), session));
      if (mergesOnApproval) return answer(releaseFor(mergedRelease(approved, fault === 'releaseNamesProposerAsApprover' ? release.proposer : acting.value), session));
      if (fault === 'approvingMergesRelease') carry(approved, acting.value, now());
      return answer(releaseFor(replaceRelease(approved), session));
    },

    async mergeRelease({ session, server, release: id }) {
      const acting = actor(session, releasesSupported && !mergesOnApproval);
      if (!acting.ok) return acting;
      const release = findRelease(server, id);
      if (!release) return refusal(RefusalReason.NOT_FOUND, 'No such release');
      if (release.state !== ReleaseState.APPROVED && !(fault === 'mergesUnapprovedRelease' && release.state === ReleaseState.PROPOSED)) return refusal(RefusalReason.WRONG_STATE, 'The release has not been approved');
      return answer(releaseFor(mergedRelease(release, acting.value), session));
    },

    async withdrawRelease({ session, server, release: id }) {
      const acting = actor(session, releasesSupported);
      if (!acting.ok) return acting;
      const release = findRelease(server, id);
      if (!release) return refusal(RefusalReason.NOT_FOUND, 'No such release');
      if (!open.includes(release.state) || (release.state === ReleaseState.APPROVED && fault === 'approvedReleaseCannotBeWithdrawn')) return refusal(RefusalReason.WRONG_STATE, 'The release is not open');
      const withdrawn: StoredRelease = { ...release, state: ReleaseState.WITHDRAWN };
      if (fault !== 'withdrawingLeavesReleaseProposed') replaceRelease(withdrawn);
      return answer(releaseFor(withdrawn, session));
    },

    async getOrigin({ session, server, namespace, level }) {
      const refused = reader(session, Access.READ_CHANGES);
      if (refused) return refused;
      const wanted = fault === 'originOfAnotherLevel' ? level + 1 : level;
      const matches = (migration: Migration) => migration.level === wanted && (migration.namespace === namespace || fault === 'originIgnoresNamespace');
      const change = (present[server] ?? []).find((each) => each.migrations.some(matches));
      const migration = change?.migrations.find(matches);
      if (!change || !migration) return refusal(RefusalReason.NOT_FOUND, 'No such migration');
      const origin = (present[servers.first] as StoredChange[]).find((each) => each.id === change.id) ?? change;
      return answer({
        migration,
        author: origin.author,
        authoredAt: origin.since,
        ...(origin.approver && origin.approvedAt ? { approver: origin.approver, approvedAt: origin.approvedAt } : {}),
        ...(change.release && fault !== 'originForgetsRelease' ? { release: change.release } : {}),
        ...(origin.link ? { link: origin.link } : {}),
      });
    },
  };

  function arrived(arrival: Arrival) {
    const { author, migrations: added, ...rest } = arrival;
    return { ...rest, migrations: migrations(added), author: publicUser(people[author]) };
  }

  return {
    driver,
    servers,

    async reset() {
      sessions = new Map();
      attempts = new Map();
      homes = new Map();
      due = new Set();
      renewed = 0;
      drafts = [];
      releases = [];
      squashed = new Set();
      present = { [servers.first]: [], [servers.second]: [] };
    },

    async signIn(who) {
      const step = signedIn(people[who]);
      if (step.status !== SignInStatus.SIGNED_IN) throw new Error('The stub could not sign in');
      return step.session;
    },

    ...(signIn === SignInMethod.PASSWORD && passwordSupplied ? { password: (who: FixtureUser) => ({ userName: people[who].name, password: people[who].password }) } : {}),

    async draftArrives(arrival) {
      if (!draftsSupported) throw new Error('This stub has no drafts');
      const id = next('draft');
      drafts.push({ ...arrived(arrival), id, link: `https://changes.example.com/drafts/${id}`, state: DraftState.DRAFT, preparedAt: now() });
      return id;
    },

    async changeArrives(arrival) {
      const id = next('change');
      (present[servers.first] as StoredChange[]).push({ ...arrived(arrival), id, link: `https://changes.example.com/changes/${id}`, since: now() });
      return id;
    },

    ...(shared
      ? {
          otherInstance: () => elsewhere(driver),
          async accessExpires() {
            due = new Set([...sessions.keys()].flatMap((session) => [`${session} on 0`, `${session} on 1`]));
          },
          renewals: async () => renewed,
        }
      : {}),

    ...(unlinkedSupported
      ? {
          async releaseMergesUnlinked(id: string) {
            const release = releases.find((each) => each.id === id);
            if (!release || !open.includes(release.state)) throw new Error('The stub has no open release with that identifier');
            const mergedAt = now();
            squashed.add(id);
            if (fault === 'unlinkedChangesArrive') carry(release, release.proposer, mergedAt);
            replaceRelease({ ...release, state: ReleaseState.MERGED, merger: release.proposer, mergedAt });
          },
        }
      : {}),
  };
}
