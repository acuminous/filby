import { Access, ChangeListing, DraftState, interfaceVersion, RefusalReason, ReleaseState, SignInMethod, SignInStatus } from '../src/index.js';
import type { Arrival, Capabilities, Change, Draft, Driver, Fixture, FixtureUser, Hints, Migration, Page, PageRequest, Refusal, Release, Result, SignInStep, User } from '../src/index.js';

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
  | 'totalCountsThePage'
  | 'originOfAnotherLevel'
  | 'originIgnoresNamespace'
  | 'listsOldestFirst'
  | 'hidesDraftsOfOtherAuthors'
  | 'authorApprovesDraft'
  | 'proposerCannotApproveDraft'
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
  | 'nothingEverWaits'
  | 'saysItReadsPackageVersions'
  | 'hidesThatItReadsPackageVersions'
  | 'onePackageVersionForEveryChange'
  | 'packageVersionForAnyChange'
  | 'packageVersionForAnyServer';

export type StubOptions = {
  signIn?: SignInMethod;
  anonymous?: Access[];
  hints?: boolean;
  drafts?: boolean;
  releases?: boolean;
  packageVersions?: boolean;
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
  const { signIn = SignInMethod.PASSWORD, anonymous = [], hints = true, drafts: draftsSupported = true, releases: releasesSupported = true, packageVersions = true, fault } = options;

  let sequence = 0;
  let sessions = new Map<string, User>();
  let attempts = new Set<string>();
  let drafts: StoredDraft[] = [];
  let releases: StoredRelease[] = [];
  let present: Record<string, StoredChange[]> = { [servers.first]: [], [servers.second]: [] };

  const next = (prefix: string) => `${prefix}-${++sequence}`;
  const now = () => new Date(Date.UTC(2026, 0, 1) + ++sequence * 1000).toISOString();
  const migrations = (added: Arrival['migrations']): Migration[] => added.map(({ namespace, level, name }) => ({ namespace, level, name, link: `https://changes.example.com/migrations/${name}` }));
  const permitted: Record<string, Access[]> = {
    [servers.first]: draftsSupported ? [Access.READ_CHANGES, Access.READ_DRAFTS, Access.PROPOSE_DRAFT, Access.APPROVE_DRAFT, Access.WITHDRAW_DRAFT] : [Access.READ_CHANGES],
    [servers.second]: releasesSupported ? [Access.READ_CHANGES, Access.PROPOSE_RELEASE, Access.APPROVE_RELEASE, Access.WITHDRAW_RELEASE] : [Access.READ_CHANGES],
  };
  const version: string = fault === 'incompatibleInterfaceVersion' ? '99.0.0' : fault === 'invalidInterfaceVersion' ? 'latest' : interfaceVersion;
  const newestFirst = <Item>(items: Item[]) => (fault === 'listsOldestFirst' ? [...items] : [...items].reverse());

  function user(session: string | undefined) {
    return session === undefined ? undefined : sessions.get(session);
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
    const start = fault === 'ignoresPageNumber' ? 0 : (request.number - 1) * size;
    const listed = items.slice(start, start + size);
    return { items: listed, total: fault === 'totalCountsThePage' ? listed.length : items.length };
  }

  function available(server: string): StoredChange[] {
    if (server !== servers.second) return [];
    const held = new Set((present[servers.second] as StoredChange[]).map((change) => change.id));
    const offered = (present[servers.first] as StoredChange[]).filter((change) => !held.has(change.id));
    if (fault !== 'offeredChangeNamesRelease') return offered;
    return offered.map((change) => ({ ...change, release: { proposer: change.author, approver: change.author, approvedAt: change.since } }));
  }

  function publicChange({ approvedAt, packageVersion, ...change }: StoredChange): Change {
    return change;
  }

  function hinted<Item extends StoredDraft | StoredRelease>(item: Item, author: User, session: string | undefined): Item & { hints?: Hints } {
    const current = user(session);
    if (!hints || !current) return item;
    return { ...item, hints: { mayApprove: item.state === DraftState.PROPOSED && (fault === 'hintsEveryoneMayApprove' || current.id !== author.id) } };
  }

  const draftFor = (draft: StoredDraft, session: string | undefined): Draft => hinted(draft, draft.author, session);
  const releaseFor = (release: StoredRelease, session: string | undefined): Release => hinted(release, release.proposer, session);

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

  function signedIn(person: User): SignInStep {
    const session = next('session');
    sessions.set(session, publicUser(person));
    return { status: SignInStatus.SIGNED_IN, session, user: publicUser(person) };
  }

  const driver: Driver = {
    interfaceVersion: version,

    async capabilities(): Promise<Capabilities> {
      const stated = fault === 'hidesThatItReadsPackageVersions' ? false : packageVersions || fault === 'saysItReadsPackageVersions';
      return { name: fault === 'namelessDriver' ? ' ' : 'Stub', signIn, ...(stated && { packageVersions: true }) };
    },

    async signIn(request) {
      if (request.method !== signIn) return refusal(RefusalReason.OTHER, `This driver signs in by ${signIn}`);
      if (request.method === SignInMethod.PASSWORD) {
        const person = Object.values(people).find((each) => each.name === request.userName);
        if (!person || (person.password !== request.password && fault !== 'acceptsAnyPassword')) return refusal(RefusalReason.CREDENTIALS_REJECTED, 'The user name or password is wrong');
        return answer(signedIn(person));
      }
      const attempt = next('attempt');
      attempts.add(attempt);
      if (request.method === SignInMethod.DEVICE) return answer({ status: SignInStatus.AWAITING_CODE, attempt, code: 'ABCD-1234', link: 'https://changes.example.com/device', expiresAt: now(), retryAfterSeconds: 5 });
      return answer({ status: SignInStatus.AWAITING_RETURN, attempt, link: `https://changes.example.com/authorise?return=${encodeURIComponent(request.returnTo)}` });
    },

    async continueSignIn(request) {
      if (!attempts.has(request.attempt)) return refusal(RefusalReason.NOT_FOUND, 'That sign-in was never started or has expired');
      if (signIn === SignInMethod.DEVICE) return answer({ status: SignInStatus.AWAITING_CODE, attempt: request.attempt, code: 'ABCD-1234', link: 'https://changes.example.com/device', expiresAt: now(), retryAfterSeconds: 5 });
      const person = Object.values(people).find((each) => each.id === request.returned?.user);
      if (!person) return refusal(RefusalReason.CREDENTIALS_REJECTED, 'The sign-in was not completed');
      attempts.delete(request.attempt);
      return answer(signedIn(person));
    },

    async signOut({ session }) {
      if (fault !== 'signOutKeepsSession') sessions.delete(session);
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
      if (!current) return fault === 'waitingAnswersNobody' ? answer({ toPropose: false, toApprove: false }) : refusal(RefusalReason.NOT_SIGNED_IN, 'Sign in to see what is waiting for you');
      if (fault === 'nothingEverWaits') return answer({ toPropose: false, toApprove: false });
      if (server === servers.first) {
        return answer({
          toPropose: drafts.some((draft) => draft.state === DraftState.DRAFT),
          toApprove: drafts.some((draft) => draft.state === DraftState.PROPOSED && draft.author.id !== current.id),
        });
      }
      const proposed = releases.find((release) => release.server === server && release.state === ReleaseState.PROPOSED);
      return answer({ toPropose: !proposed && available(server).length > 0, toApprove: proposed !== undefined && proposed.proposer.id !== current.id });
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
      if (draft.state !== DraftState.PROPOSED) return refusal(RefusalReason.WRONG_STATE, 'The draft has not been proposed');
      const judged = fault === 'proposerCannotApproveDraft' ? draft.proposer : draft.author;
      if (fault !== 'authorApprovesDraft' && judged?.id === acting.value.id) return refusal(RefusalReason.AUTHOR_CANNOT_APPROVE, 'The author of a draft cannot approve it');
      const approvedAt = now();
      const { state, proposer, proposedAt, preparedAt, ...rest } = draft;
      const author = fault === 'originNamesProposerAsAuthor' && proposer ? proposer : draft.author;
      const change: StoredChange = { ...rest, id: next('change'), author, approver: acting.value, approvedAt, since: approvedAt, ...(fault === 'draftChangeNamesRelease' ? { release: { proposer: acting.value, approver: acting.value, approvedAt } } : {}) };
      drafts = drafts.filter((each) => each.id !== id);
      (present[servers.first] as StoredChange[]).push(change);
      return answer(publicChange(change));
    },

    async withdrawDraft({ session, server, draft: id }) {
      const acting = actor(session, draftsSupported);
      if (!acting.ok) return acting;
      const draft = findDraft(server, id);
      if (!draft) return refusal(RefusalReason.NOT_FOUND, 'No such draft');
      if (draft.state !== DraftState.PROPOSED) return refusal(RefusalReason.WRONG_STATE, 'The draft has not been proposed');
      const { proposer, proposedAt, ...rest } = draft;
      const withdrawn: StoredDraft = { ...rest, state: DraftState.DRAFT };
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

    ...(packageVersions && {
      async getPackageVersion({ session, server, change: id }: { session?: string; server: string; change: string }) {
        const refused = reader(session, Access.READ_CHANGES);
        if (refused) return refused;
        if (!Object.values(servers).includes(server) && fault !== 'packageVersionForAnyServer') return refusal(RefusalReason.NOT_FOUND, 'No such server');
        const change = (present[servers.first] as StoredChange[]).find((each) => each.id === id);
        if (fault === 'packageVersionForAnyChange') return answer({ version: change?.packageVersion ?? '0.0.0' });
        if (change?.packageVersion === undefined) return refusal(RefusalReason.NOT_FOUND, 'No such change');
        return answer({ version: fault === 'onePackageVersionForEveryChange' ? '0.0.0' : change.packageVersion });
      },
    }),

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
      if (fault !== 'manyProposedReleases' && releases.some((release) => release.server === server && release.state === ReleaseState.PROPOSED)) return refusal(RefusalReason.PROPOSAL_OPEN, 'Another release to this server is awaiting approval');
      const waiting = available(server);
      const chosen = waiting.findIndex((change) => change.id === upTo);
      if (chosen < 0) return refusal(RefusalReason.NOT_FOUND, 'That change is not available to this server');
      const carried = fault === 'releaseCarriesOnlyChosen' ? waiting.slice(chosen, chosen + 1) : waiting.slice(0, chosen + 1);
      const id = next('release');
      const release: StoredRelease = { id, server, state: ReleaseState.PROPOSED, changes: [...carried].reverse().map(publicChange), link: `https://changes.example.com/releases/${id}`, proposer: acting.value, proposedAt: now() };
      releases.push(release);
      return answer(releaseFor(release, session));
    },

    async approveRelease({ session, server, release: id }) {
      const acting = actor(session, releasesSupported);
      if (!acting.ok) return acting;
      const release = findRelease(server, id);
      if (!release) return refusal(RefusalReason.NOT_FOUND, 'No such release');
      if (release.state !== ReleaseState.PROPOSED) return refusal(RefusalReason.WRONG_STATE, 'The release is not awaiting approval');
      if (fault !== 'proposerApprovesRelease' && release.proposer.id === acting.value.id) return refusal(RefusalReason.AUTHOR_CANNOT_APPROVE, 'The user who proposed a release cannot approve it');
      const approvedAt = now();
      if (fault !== 'approvingLeavesChangesAvailable') (present[server] as StoredChange[]).push(...[...release.changes].reverse().map((change) => ({ ...change, since: approvedAt, ...(fault === 'forgetsWhoReleased' ? {} : { release: { proposer: release.proposer, approver: fault === 'releaseNamesProposerAsApprover' ? release.proposer : acting.value, approvedAt } }) })));
      return answer(releaseFor(replaceRelease({ ...release, state: ReleaseState.APPROVED, approver: acting.value, approvedAt }), session));
    },

    async withdrawRelease({ session, server, release: id }) {
      const acting = actor(session, releasesSupported);
      if (!acting.ok) return acting;
      const release = findRelease(server, id);
      if (!release) return refusal(RefusalReason.NOT_FOUND, 'No such release');
      if (release.state !== ReleaseState.PROPOSED) return refusal(RefusalReason.WRONG_STATE, 'The release is not awaiting approval');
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
      attempts = new Set();
      drafts = [];
      releases = [];
      present = { [servers.first]: [], [servers.second]: [] };
    },

    async signIn(who) {
      const step = signedIn(people[who]);
      if (step.status !== SignInStatus.SIGNED_IN) throw new Error('The stub could not sign in');
      return step.session;
    },

    ...(signIn === SignInMethod.PASSWORD ? { password: (who: FixtureUser) => ({ userName: people[who].name, password: people[who].password }) } : {}),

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
  };
}
