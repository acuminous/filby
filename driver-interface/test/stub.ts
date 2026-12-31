import { Access, ChangeListing, ChangeType, DraftCurrency, DraftState, interfaceVersion, RefusalReason, ReleaseState, SignInMethod, SignInStatus, TouchOperation } from '../src/index.js';
import type { Approval, Arrival, Capabilities, Change, Draft, DraftFile, Driver, Fixture, FixtureUser, Hints, Migration, Page, PageRequest, Refusal, Release, Result, SignInStep, Touch, Touched, User } from '../src/index.js';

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
  | 'otherHasNoChangeType'
  | 'nobodyMayCreate'
  | 'draftTakesNumberOne'
  | 'draftKeepsGivenName'
  | 'draftNeverProposed'
  | 'createsDraftWithNoChangeSet'
  | 'createsDraftOutsideFolder'
  | 'createsDraftWithUnnamedFile'
  | 'everyDraftCurrent'
  | 'behindAfterAnyChange'
  | 'behindWhenOvertaken'
  | 'overtakenByLaterChangeSet'
  | 'unreadableNeverCounts'
  | 'updateKeepsNumber'
  | 'updateWithdrawsProposal'
  | 'updatesCurrentDraft'
  | 'updatesOvertakenDraft'
  | 'mergesBehindDraft'
  | 'undeployedIgnoresDeployed'
  | 'undeployedReadsLastEntry'
  | 'undeployedWithoutTouches'
  | 'draftHoldsFirstMigrationOnly'
  | 'migrationsShareNumber'
  | 'touchesOfFirstMigrationOnly'
  | 'updateRenumbersFirstMigrationOnly'
  | 'checksFirstMigrationOnly'
  | 'fileNamedByAnyMigration';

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
  creates?: boolean;
  fault?: Fault;
};

type StoredChange = Omit<Change, 'approver'> & { approver?: User; approvedAt?: string; packageVersion?: string };
type StoredDraft = Omit<Draft, 'hints'>;
type StoredRelease = Omit<Release, 'hints'>;
type Made = { names: string[]; base: number };
type Operation = { operation?: string; effective?: string; name?: string; version?: number; frames?: { entity: string; version?: number }[]; changes?: { entity: string; version?: number }[] };

const FOLDER = 'migrations';
const unreadable: Touched = { known: false };

function entityOf({ entity, version }: { entity: string; version?: number }) {
  const [name = '', suffix] = entity.split('@');
  return { name, version: version ?? Number(suffix) };
}

function touchedBy(name: string, content: string | undefined): Touched {
  if (content === undefined || name.endsWith('.sql')) return unreadable;
  const operations = JSON.parse(content) as Operation[];
  if (!Array.isArray(operations) || operations.length === 0) throw new Error('A migration is a list of operations');
  return {
    known: true,
    operations: operations.flatMap((each): Touch[] => {
      if (each.operation === TouchOperation.ADD_CHANGE_SET) return [{ operation: each.operation, description: '', effective: new Date(each.effective as string).toISOString(), entities: (each.frames ?? each.changes ?? []).map(entityOf) }];
      if (each.operation === TouchOperation.ALTER_ENTITY || each.operation === TouchOperation.DROP_ENTITY) return [{ operation: each.operation, entities: [{ name: each.name as string, version: each.version as number }] }];
      return [];
    }),
  };
}

function isPlain(name: string) {
  return name !== '' && name !== '.' && name !== '..' && !/[\\/]/.test(name);
}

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
  const { signIn = SignInMethod.PASSWORD, anonymous = [], hints = true, drafts: draftsSupported = true, releases: releasesSupported = true, mergesOnApproval = true, unlinked: unlinkedSupported = true, shared = true, password: passwordSupplied = true, creates = true, fault } = options;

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
  let made = new Map<string, Made>();
  let touching = new Map<string, Touched[]>();
  let present: Record<string, StoredChange[]> = { [servers.first]: [], [servers.second]: [] };

  const next = (prefix: string) => `${prefix}-${++sequence}`;
  const now = () => {
    const date = new Date(Date.UTC(2026, 0, 1) + ++sequence * 1000).toISOString();
    return fault === 'datesWithoutZone' ? date.slice(0, 19) : date;
  };
  const migrations = (added: Arrival['migrations']): Migration[] => added.map(({ namespace, level, name }) => ({ namespace, level, name, link: `https://changes.example.com/migrations/${name}` }));
  const permitted: Record<string, Access[]> = {
    [servers.first]: draftsSupported ? [Access.READ_CHANGES, Access.READ_DRAFTS, ...(creates ? [Access.CREATE_DRAFT, Access.UPDATE_DRAFT] : []), Access.PROPOSE_DRAFT, Access.APPROVE_DRAFT, ...(mergesOnApproval ? [] : [Access.MERGE_DRAFT]), Access.WITHDRAW_DRAFT] : [Access.READ_CHANGES],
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
    return fault === 'otherHasNoChangeType' ? { ...change, changeTypes: change.changeTypes.filter((type) => type !== ChangeType.OTHER) } : change;
  }

  function hinted<Item extends StoredDraft | StoredRelease>(item: Item, author: User, session: string | undefined): Item & { hints?: Hints } {
    const current = user(session);
    if (!hints || !current) return item;
    const mergeable = !('preparedAt' in item) || isMergeable(item);
    return { ...item, hints: { mayApprove: fault === 'hintsEveryoneMayApprove' || (item.state === DraftState.PROPOSED && current.id !== author.id && (mergeable || !mergesOnApproval)), mayMerge: fault === 'hintsEveryoneMayMerge' || (!mergesOnApproval && item.state === DraftState.APPROVED && mergeable) } };
  }

  function touchedOf(id: string, migrations: Migration[]): Touched[] {
    return migrations.map((_, index) => touching.get(id)?.[index] ?? unreadable);
  }

  function counts(arrived: Touched, own: Touched[]) {
    if (!arrived.known) return fault !== 'unreadableNeverCounts';
    const mine = own.flatMap((each) => (each.known ? each.operations : []));
    const shares = (operation: Touch) => mine.some((each) => each.entities.some((entity) => operation.entities.some((other) => other.name === entity.name && other.version === entity.version)));
    const latest = Math.max(...mine.flatMap((each) => ('effective' in each ? [Date.parse(each.effective)] : [])));
    return arrived.operations.some((operation) => shares(operation) && (!('effective' in operation) || fault === 'overtakenByLaterChangeSet' || Date.parse(operation.effective) <= latest));
  }

  function currencyOf(draft: StoredDraft): DraftCurrency | undefined {
    const origin = made.get(draft.id);
    if (!origin) return undefined;
    if (fault === 'everyDraftCurrent') return DraftCurrency.CURRENT;
    const since = (present[servers.first] as StoredChange[]).slice(origin.base);
    const namespace = draft.migrations[0]?.namespace;
    const arrived = since.flatMap((change) => touchedOf(change.id, change.migrations));
    if (fault !== 'behindWhenOvertaken' && arrived.some((each) => counts(each, touchedOf(draft.id, draft.migrations)))) return DraftCurrency.OVERTAKEN;
    if (since.some((change) => fault === 'behindAfterAnyChange' || change.migrations.some((migration) => migration.namespace === namespace))) return DraftCurrency.BEHIND;
    return DraftCurrency.CURRENT;
  }

  function isMergeable(draft: StoredDraft) {
    const currency = currencyOf(draft);
    return currency === undefined || currency === DraftCurrency.CURRENT || fault === 'mergesBehindDraft';
  }

  function nextLevel(namespace: string) {
    if (fault === 'draftTakesNumberOne') return 1;
    return 1 + Math.max(0, ...(present[servers.first] as StoredChange[]).flatMap((change) => change.migrations.filter((migration) => migration.namespace === namespace).map((migration) => migration.level)));
  }

  function numbered(level: number, name: string) {
    return fault === 'draftKeepsGivenName' ? name : `${String(level).padStart(4, '0')}.${name}`;
  }

  function levelOf(level: number, index: number) {
    return fault === 'migrationsShareNumber' ? level : level + index;
  }

  function isReadable(migration: DraftFile): Touched | undefined {
    try {
      const touched = touchedBy(migration.name, migration.content);
      if (fault === 'createsDraftWithNoChangeSet') return touched.known ? touched : { known: true, operations: [] };
      return touched.known && touched.operations.some((each) => each.operation === TouchOperation.ADD_CHANGE_SET) ? touched : undefined;
    } catch {
      return fault === 'createsDraftWithNoChangeSet' ? { known: true, operations: [] } : undefined;
    }
  }

  const draftFor = (draft: StoredDraft, session: string | undefined): Draft => {
    const currency = currencyOf(draft);
    return hinted(currency ? { ...draft, currency } : draft, draft.author, session);
  };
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
    touching.set(change.id, touchedOf(draft.id, draft.migrations));
    made.delete(draft.id);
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
      return { name: fault === 'namelessDriver' ? ' ' : 'Stub', signIn, mergesOnApproval, ...(creates && { createsDrafts: true }) };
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
      if (!user(session) && fault === 'nobodyMayCreate') return [...anonymous, Access.CREATE_DRAFT];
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
      if (mergesOnApproval && !isMergeable(draft)) return refusal(RefusalReason.WRONG_STATE, 'The draft is not current');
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
      if (!isMergeable(draft)) return refusal(RefusalReason.WRONG_STATE, 'The draft is not current');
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

    ...(creates
      ? {
          async createDraft({ session, server, title, comment, folder, migrations: given, proposed }) {
            const acting = actor(session, draftsSupported);
            if (!acting.ok) return acting;
            if (server !== servers.first) return refusal(RefusalReason.NOT_FOUND, 'This server has no drafts');
            const checked = fault === 'checksFirstMigrationOnly' ? given.slice(0, 1) : given;
            const names = checked.flatMap(({ migration, files }) => [migration.name, ...files.map((file) => file.name)]);
            if (fault !== 'createsDraftOutsideFolder' && (folder !== FOLDER || !names.every(isPlain))) return refusal(RefusalReason.OTHER, 'A draft is written to the migrations folder');
            if (fault !== 'createsDraftWithUnnamedFile' && (new Set(names).size !== names.length || checked.some(({ migration, files }) => files.some((file) => !(fault === 'fileNamedByAnyMigration' ? checked.map((each) => each.migration) : [migration]).some(({ content }) => content.includes(file.name)))))) return refusal(RefusalReason.OTHER, 'Each file of a draft is named once, and by its migration');
            const touched = checked.flatMap(({ migration }) => isReadable(migration) ?? []);
            if (touched.length === 0 || touched.length !== checked.length) return refusal(RefusalReason.OTHER, 'Each migration of a draft holds at least one change set');
            const held = fault === 'draftHoldsFirstMigrationOnly' ? given.slice(0, 1) : given;
            const id = next('draft');
            const level = nextLevel('default');
            const preparedAt = now();
            const added = held.map(({ migration }, index) => ({ namespace: 'default', level: levelOf(level, index), name: numbered(levelOf(level, index), migration.name) }));
            const draft: StoredDraft = { id, title, comment, migrations: added, changeTypes: [ChangeType.MIGRATIONS], link: `https://changes.example.com/drafts/${id}`, state: DraftState.DRAFT, author: acting.value, preparedAt, ...(proposed && fault !== 'draftNeverProposed' && { state: DraftState.PROPOSED, proposer: acting.value, proposedAt: preparedAt }) };
            drafts.push(draft);
            made.set(id, { names: held.map(({ migration }) => migration.name), base: (present[servers.first] as StoredChange[]).length });
            touching.set(id, fault === 'touchesOfFirstMigrationOnly' ? touched.slice(0, 1) : touched);
            return answer(draftFor(draft, session));
          },

          async updateDraft({ session, server, draft: id }) {
            const acting = actor(session, draftsSupported);
            if (!acting.ok) return acting;
            const draft = findDraft(server, id);
            if (!draft) return refusal(RefusalReason.NOT_FOUND, 'No such draft');
            const origin = made.get(id);
            const currency = currencyOf(draft);
            const allowed = currency === DraftCurrency.BEHIND || (currency === DraftCurrency.CURRENT && fault === 'updatesCurrentDraft') || (currency === DraftCurrency.OVERTAKEN && fault === 'updatesOvertakenDraft');
            if (!origin || !allowed) return refusal(RefusalReason.WRONG_STATE, 'Only a draft that is behind can be updated');
            const level = fault === 'updateKeepsNumber' ? (draft.migrations[0] as Migration).level : nextLevel('default');
            made.set(id, { ...origin, base: (present[servers.first] as StoredChange[]).length });
            const { proposer, proposedAt, ...rest } = draft;
            const kept = fault === 'updateWithdrawsProposal' ? { ...rest, state: DraftState.DRAFT } : draft;
            const renumbered = origin.names.map((name, index) => {
              const at = fault === 'updateRenumbersFirstMigrationOnly' && index > 0 ? (draft.migrations[index] as Migration).level : levelOf(level, index);
              return { namespace: 'default', level: at, name: numbered(at, name) };
            });
            return answer(draftFor(replaceDraft({ ...kept, migrations: renumbered }), session));
          },

          async listUndeployed({ session, server, deployed }) {
            const refused = reader(session, Access.READ_CHANGES);
            if (refused) return refused;
            if (!Object.values(servers).includes(server)) return refusal(RefusalReason.NOT_FOUND, 'No such server');
            const reached = new Map<string, number>();
            for (const { namespace, level } of fault === 'undeployedIgnoresDeployed' ? [] : deployed) reached.set(namespace, fault === 'undeployedReadsLastEntry' ? level : Math.max(level, reached.get(namespace) ?? level));
            const listed = newestFirst(present[server] ?? []).flatMap((change) => change.migrations.map((migration, index) => ({ ...migration, touched: fault === 'undeployedWithoutTouches' ? unreadable : (touchedOf(change.id, change.migrations)[index] as Touched) })));
            return answer(listed.filter(({ namespace, level }) => level > (reached.get(namespace) ?? Number.NEGATIVE_INFINITY)));
          },
        }
      : {}),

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

  function read(id: string, arrival: Arrival) {
    touching.set(
      id,
      arrival.migrations.map(({ name, content }) => touchedBy(name, content)),
    );
    return id;
  }

  return {
    driver,
    servers,
    ...(creates && { folder: FOLDER }),

    async reset() {
      sessions = new Map();
      attempts = new Map();
      homes = new Map();
      due = new Set();
      renewed = 0;
      drafts = [];
      releases = [];
      squashed = new Set();
      made = new Map();
      touching = new Map();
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
      return read(id, arrival);
    },

    async changeArrives(arrival) {
      const id = next('change');
      (present[servers.first] as StoredChange[]).push({ ...arrived(arrival), id, link: `https://changes.example.com/changes/${id}`, since: now() });
      return read(id, arrival);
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
