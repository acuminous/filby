import { randomUUID } from 'node:crypto';
import type { Change, Draft, Driver, Hints, Page, PageRequest, Refusal, Release, Result, User } from '@filby/driver-interface';
import { Access, ChangeListing, DraftState, interfaceVersion, RefusalReason, ReleaseState, SignInMethod, SignInStatus } from '@filby/driver-interface';
import type { Present, Store, StoredDraft, StoredRelease } from './store.js';
import { compact } from './store.js';
import type { Configuration, ServerAccess } from './types.js';

type Refused = { ok: false; refusal: Refusal };

const members: Access[] = Object.values(Access);

const purposes: Record<Access, string> = {
  [Access.READ_CHANGES]: 'read the changes on',
  [Access.READ_DRAFTS]: 'read the drafts for',
  [Access.PROPOSE_DRAFT]: 'propose a draft for',
  [Access.APPROVE_DRAFT]: 'approve a draft for',
  [Access.MERGE_DRAFT]: 'merge a draft for',
  [Access.WITHDRAW_DRAFT]: 'withdraw a draft for',
  [Access.PROPOSE_RELEASE]: 'propose a release to',
  [Access.APPROVE_RELEASE]: 'approve a release to',
  [Access.MERGE_RELEASE]: 'merge a release to',
  [Access.WITHDRAW_RELEASE]: 'withdraw a release to',
};

function refuse(reason: RefusalReason, message: string): Refused {
  return { ok: false, refusal: { reason, message } };
}

function answer<Value>(value: Value): { ok: true; value: Value } {
  return { ok: true, value: structuredClone(value) };
}

function granted(access: ServerAccess | undefined): Map<string, Access[]> {
  return new Map(Object.entries(access ?? {}));
}

function paged<Item>(items: Item[], { number, size }: PageRequest): Result<Page<Item>> {
  if (!Number.isInteger(number) || number < 1) return refuse(RefusalReason.OTHER, 'A page number must be a whole number above zero');
  if (!Number.isInteger(size) || size < 1) return refuse(RefusalReason.OTHER, 'A page size must be a whole number above zero');
  const start = (number - 1) * size;
  return answer({ items: items.slice(start, start + size), more: start + size < items.length });
}

function newestFirst<Item>(items: Item[]): Item[] {
  return [...items].reverse();
}

export function toChange({ change, since, release }: Present): Change {
  const { id, title, comment, migrations, changeTypes, link, author, approver, approvedAt } = change;
  return compact({ id, title, comment, migrations, changeTypes, link, author, approver, approvedAt: approver && approvedAt, since, release });
}

export function describeDraft(draft: StoredDraft): Draft {
  const { id, title, comment, migrations, changeTypes, link, author, preparedAt, proposer, proposedAt, approver, approvedAt } = draft;
  const state = approver ? DraftState.APPROVED : proposer ? DraftState.PROPOSED : DraftState.DRAFT;
  return compact({ id, title, comment, migrations, changeTypes, link, state, author, preparedAt, proposer, proposedAt, approver, approvedAt });
}

export function describeRelease(release: StoredRelease, unlinked: boolean): Release {
  const { id, server, state, carried, name, link, squashed, proposer, proposedAt, approvals, merger, mergedAt } = release;
  return compact({ id, server, state, changes: squashed ? [] : newestFirst(carried).map(toChange), name, link, unlinked: unlinked || undefined, proposer, proposedAt, approvals, merger, mergedAt });
}

export function createOperations(configuration: Configuration, store: Store): Driver {
  const name = configuration.name ?? 'In-Memory Stub';
  const nobody = granted(configuration.access?.nobody);
  const users = new Map(Object.entries(configuration.access?.users ?? {}).map(([userName, access]) => [userName, granted(access)]));

  function userOf(session: string | undefined): User | undefined {
    return session === undefined ? undefined : store.sessions.get(session);
  }

  function accessOf(user: User | undefined, server: string): Access[] {
    const held = [...(nobody.get(server) ?? []), ...((user && users.get(user.id)?.get(server)) ?? [])];
    return members.filter((member) => held.includes(member));
  }

  function missing(server: string): Refused {
    return refuse(RefusalReason.NOT_FOUND, `There is no server named ${server}`);
  }

  function reader(session: string | undefined, server: string, member: Access): Result<User | undefined> {
    if (!store.hasServer(server)) return missing(server);
    const user = userOf(session);
    if (accessOf(user, server).includes(member)) return { ok: true, value: user };
    if (!user) return refuse(RefusalReason.NOT_SIGNED_IN, `Sign in to ${name} to ${purposes[member]} ${server}`);
    return refuse(RefusalReason.NOT_PERMITTED, `${user.name} is not permitted to ${purposes[member]} ${server}`);
  }

  function actor(session: string | undefined, server: string, member: Access): Result<User> {
    const user = userOf(session);
    if (!user) return refuse(RefusalReason.NOT_SIGNED_IN, `Sign in to ${name} to ${purposes[member]} ${server}`);
    if (!store.hasServer(server)) return missing(server);
    if (!accessOf(user, server).includes(member)) return refuse(RefusalReason.NOT_PERMITTED, `${user.name} is not permitted to ${purposes[member]} ${server}`);
    return { ok: true, value: user };
  }

  function hints(user: User | undefined, server: string, approving: { member: Access; open: boolean }, merging: { member: Access; open: boolean }): { hints?: Hints } {
    if (!user) return {};
    const access = accessOf(user, server);
    return { hints: { mayApprove: approving.open && access.includes(approving.member), mayMerge: merging.open && access.includes(merging.member) } };
  }

  function toDraft(draft: StoredDraft, user: User | undefined): Draft {
    const described = describeDraft(draft);
    return { ...described, ...hints(user, draft.server, { member: Access.APPROVE_DRAFT, open: described.state === DraftState.PROPOSED && draft.author.id !== user?.id }, { member: Access.MERGE_DRAFT, open: described.state === DraftState.APPROVED }) };
  }

  function toRelease(release: StoredRelease, user: User | undefined): Release {
    const approvable = isOpen(release) && release.proposer.id !== user?.id && !release.approvals.some(({ approver }) => approver.id === user?.id);
    return { ...describeRelease(release, store.isUnlinked(release)), ...hints(user, release.server, { member: Access.APPROVE_RELEASE, open: approvable }, { member: Access.MERGE_RELEASE, open: release.state === ReleaseState.APPROVED }) };
  }

  function isOpen(release: StoredRelease) {
    return release.state === ReleaseState.PROPOSED || release.state === ReleaseState.APPROVED;
  }

  function findDraft(server: string, id: string): Result<StoredDraft> {
    const draft = store.drafts.find((each) => each.server === server && each.id === id);
    return draft ? { ok: true, value: draft } : refuse(RefusalReason.NOT_FOUND, `There is no draft ${id} for ${server}`);
  }

  function findRelease(server: string, id: string): Result<StoredRelease> {
    const release = store.releases.find((each) => each.server === server && each.id === id);
    if (!release) return refuse(RefusalReason.NOT_FOUND, `There is no release ${id} to ${server}`);
    return { ok: true, value: release };
  }

  return {
    interfaceVersion,

    async capabilities() {
      return { name, signIn: SignInMethod.PASSWORD, mergesOnApproval: false };
    },

    async signIn(request) {
      if (request.method !== SignInMethod.PASSWORD) return refuse(RefusalReason.OTHER, `Sign in to ${name} with a user name and a password`);
      const password = store.password(request.userName);
      if (password === undefined || password !== request.password) return refuse(RefusalReason.CREDENTIALS_REJECTED, 'The user name or the password is wrong');
      const session = randomUUID();
      const user = store.user(request.userName);
      store.sessions.set(session, user);
      return answer({ status: SignInStatus.SIGNED_IN, session, user });
    },

    async continueSignIn() {
      return refuse(RefusalReason.NOT_FOUND, `A sign-in to ${name} finishes in one step, so there is none to continue`);
    },

    async signOut({ session }) {
      store.sessions.delete(session);
    },

    async whoAmI({ session }) {
      const user = userOf(session);
      return user ? answer(user) : refuse(RefusalReason.NOT_SIGNED_IN, 'Nobody is signed in');
    },

    async branch({ server }) {
      return store.hasServer(server) ? answer({ name: store.branch(server) }) : missing(server);
    },

    async access({ session, server }) {
      return accessOf(userOf(session), server);
    },

    async waiting({ session, server }) {
      const user = userOf(session);
      if (!user) return refuse(RefusalReason.NOT_SIGNED_IN, `Sign in to ${name} to see what is waiting for you`);
      if (!store.hasServer(server)) return missing(server);
      const access = accessOf(user, server);
      if (store.upstream(server) === undefined) {
        const drafts = store.drafts.filter((draft) => draft.server === server);
        return answer({
          toPropose: access.includes(Access.PROPOSE_DRAFT) && drafts.some((draft) => !draft.proposer),
          toApprove: access.includes(Access.APPROVE_DRAFT) && drafts.some((draft) => draft.proposer && !draft.approver && draft.author.id !== user.id),
          toMerge: access.includes(Access.MERGE_DRAFT) && drafts.some((draft) => draft.approver),
        });
      }
      const open = store.open(server);
      return answer({
        toPropose: access.includes(Access.PROPOSE_RELEASE) && !open && store.available(server).length > 0,
        toApprove: access.includes(Access.APPROVE_RELEASE) && open?.state === ReleaseState.PROPOSED && open.proposer.id !== user.id,
        toMerge: access.includes(Access.MERGE_RELEASE) && open?.state === ReleaseState.APPROVED,
      });
    },

    async listDrafts({ session, server, page }) {
      const reading = reader(session, server, Access.READ_DRAFTS);
      if (!reading.ok) return reading;
      const drafts = store.drafts.filter((draft) => draft.server === server);
      return paged(
        newestFirst(drafts).map((draft) => toDraft(draft, reading.value)),
        page,
      );
    },

    async getDraft({ session, server, draft: id }) {
      const reading = reader(session, server, Access.READ_DRAFTS);
      if (!reading.ok) return reading;
      const found = findDraft(server, id);
      return found.ok ? answer(toDraft(found.value, reading.value)) : found;
    },

    async proposeDraft({ session, server, draft: id }) {
      const acting = actor(session, server, Access.PROPOSE_DRAFT);
      if (!acting.ok) return acting;
      const found = findDraft(server, id);
      if (!found.ok) return found;
      const draft = found.value;
      if (draft.proposer) return refuse(RefusalReason.WRONG_STATE, 'The draft has already been proposed');
      draft.proposer = acting.value;
      draft.proposedAt = store.now();
      return answer(toDraft(draft, acting.value));
    },

    async approveDraft({ session, server, draft: id }) {
      const acting = actor(session, server, Access.APPROVE_DRAFT);
      if (!acting.ok) return acting;
      const found = findDraft(server, id);
      if (!found.ok) return found;
      const draft = found.value;
      if (!draft.proposer) return refuse(RefusalReason.WRONG_STATE, 'The draft has not been proposed');
      if (draft.approver) return refuse(RefusalReason.WRONG_STATE, 'The draft has already been approved');
      if (draft.author.id === acting.value.id) return refuse(RefusalReason.NOT_PERMITTED, 'The author of a draft cannot approve it');
      draft.approver = acting.value;
      draft.approvedAt = store.now();
      return answer(toDraft(draft, acting.value));
    },

    async mergeDraft({ session, server, draft: id }) {
      const acting = actor(session, server, Access.MERGE_DRAFT);
      if (!acting.ok) return acting;
      const found = findDraft(server, id);
      if (!found.ok) return found;
      const { preparedAt, proposer, proposedAt, server: _, ...draft } = found.value;
      if (!draft.approver) return refuse(RefusalReason.WRONG_STATE, 'The draft has not been approved');
      const present: Present = { change: { ...draft, authoredAt: preparedAt }, since: store.now() };
      store.drafts = store.drafts.filter((each) => each !== found.value);
      store.present(server).push(present);
      return answer(toChange(present));
    },

    async withdrawDraft({ session, server, draft: id }) {
      const acting = actor(session, server, Access.WITHDRAW_DRAFT);
      if (!acting.ok) return acting;
      const found = findDraft(server, id);
      if (!found.ok) return found;
      const draft = found.value;
      if (!draft.proposer) return refuse(RefusalReason.WRONG_STATE, 'The draft has not been proposed');
      delete draft.proposer;
      delete draft.proposedAt;
      delete draft.approver;
      delete draft.approvedAt;
      return answer(toDraft(draft, acting.value));
    },

    async listChanges({ session, server, listing, page }) {
      const reading = reader(session, server, Access.READ_CHANGES);
      if (!reading.ok) return reading;
      const listed = listing === ChangeListing.AVAILABLE ? store.available(server) : store.present(server);
      return paged(newestFirst(listed).map(toChange), page);
    },

    async getPackageVersion({ session, server, change: id }) {
      const reading = reader(session, server, Access.READ_CHANGES);
      if (!reading.ok) return reading;
      const found = [...store.present(server), ...store.available(server)].find((each) => each.change.id === id);
      if (!found) return refuse(RefusalReason.NOT_FOUND, `There is no change ${id} on ${server} or available to it`);
      return answer({ version: found.change.packageVersion });
    },

    async listReleases({ session, server, state, page }) {
      const reading = reader(session, server, Access.READ_CHANGES);
      if (!reading.ok) return reading;
      const listed = store.releases.filter((release) => release.server === server && (state === undefined || release.state === state));
      return paged(
        newestFirst(listed).map((release) => toRelease(release, reading.value)),
        page,
      );
    },

    async proposeRelease({ session, server, upTo }) {
      const acting = actor(session, server, Access.PROPOSE_RELEASE);
      if (!acting.ok) return acting;
      const open = store.open(server);
      if (open) return refuse(RefusalReason.PROPOSAL_OPEN, `Another release to ${server} is awaiting ${open.state === ReleaseState.APPROVED ? 'merge' : 'approval'}`);
      const waiting = store.available(server);
      const chosen = waiting.findIndex((each) => each.change.id === upTo);
      if (chosen < 0) return refuse(RefusalReason.NOT_FOUND, `There is no change ${upTo} available to ${server}`);
      const id = store.nextId('release');
      const release: StoredRelease = { id, server, state: ReleaseState.PROPOSED, carried: waiting.slice(0, chosen + 1), name: `#${id.slice('release-'.length)}`, proposer: acting.value, proposedAt: store.now(), approvals: [] };
      store.releases.push(release);
      return answer(toRelease(release, acting.value));
    },

    async approveRelease({ session, server, release: id }) {
      const acting = actor(session, server, Access.APPROVE_RELEASE);
      if (!acting.ok) return acting;
      const found = findRelease(server, id);
      if (!found.ok) return found;
      const release = found.value;
      if (!isOpen(release)) return refuse(RefusalReason.WRONG_STATE, 'The release is not awaiting approval or merge');
      if (release.proposer.id === acting.value.id) return refuse(RefusalReason.NOT_PERMITTED, 'The user who proposed a release cannot approve it');
      if (release.approvals.some(({ approver }) => approver.id === acting.value.id)) return refuse(RefusalReason.WRONG_STATE, `${acting.value.name} has already approved the release`);
      release.approvals.push({ approver: acting.value, approvedAt: store.now() });
      release.state = ReleaseState.APPROVED;
      return answer(toRelease(release, acting.value));
    },

    async mergeRelease({ session, server, release: id }) {
      const acting = actor(session, server, Access.MERGE_RELEASE);
      if (!acting.ok) return acting;
      const found = findRelease(server, id);
      if (!found.ok) return found;
      const release = found.value;
      if (release.state !== ReleaseState.APPROVED) return refuse(RefusalReason.WRONG_STATE, 'The release has not been approved');
      const mergedAt = store.now();
      const { proposer, proposedAt, approvals } = release;
      const held = new Set(store.present(server).map((each) => each.change.id));
      store.present(server).push(...release.carried.filter((each) => !held.has(each.change.id)).map(({ change }) => ({ change, since: mergedAt, release: { proposer, proposedAt, approvals, merger: acting.value } })));
      release.state = ReleaseState.MERGED;
      release.merger = acting.value;
      release.mergedAt = mergedAt;
      return answer(toRelease(release, acting.value));
    },

    async withdrawRelease({ session, server, release: id }) {
      const acting = actor(session, server, Access.WITHDRAW_RELEASE);
      if (!acting.ok) return acting;
      const found = findRelease(server, id);
      if (!found.ok) return found;
      if (!isOpen(found.value)) return refuse(RefusalReason.WRONG_STATE, 'The release is not awaiting approval or merge');
      found.value.state = ReleaseState.WITHDRAWN;
      return answer(toRelease(found.value, acting.value));
    },

    async getOrigin({ session, server, namespace, level }) {
      const reading = reader(session, server, Access.READ_CHANGES);
      if (!reading.ok) return reading;
      for (const { change, release } of store.present(server)) {
        const migration = change.migrations.find((each) => each.namespace === namespace && each.level === level);
        if (!migration) continue;
        const { author, authoredAt, approver, approvedAt, link } = change;
        return answer(compact({ migration, author, authoredAt, approver, approvedAt, release, link }));
      }
      return refuse(RefusalReason.NOT_FOUND, `No change on ${server} adds the migration ${level} in the namespace ${namespace}`);
    },
  };
}
