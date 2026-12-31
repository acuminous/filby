import { randomUUID } from 'node:crypto';
import type { Change, Deployed, Draft, DraftFile, DraftMigration, Driver, Hints, Page, PageRequest, Refusal, Release, Result, Touch, Touched, User } from '@filby/driver-interface';
import { Access, ChangeListing, ChangeType, DraftCurrency, DraftState, interfaceVersion, RefusalReason, ReleaseState, SignInMethod, SignInStatus, TouchOperation } from '@filby/driver-interface';
import { getTouchedEntities } from '@filby/framework';
import type { Made, Present, Store, StoredDraft, StoredRelease } from './store.js';
import { compact, render } from './store.js';
import type { Configuration, ServerAccess } from './types.js';

type Refused = { ok: false; refusal: Refusal };

const members: Access[] = Object.values(Access);

const purposes: Record<Access, string> = {
  [Access.READ_CHANGES]: 'read the changes on',
  [Access.READ_DRAFTS]: 'read the drafts for',
  [Access.CREATE_DRAFT]: 'create a draft for',
  [Access.UPDATE_DRAFT]: 'update a draft for',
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

function read(name: string, content: string): Touched {
  const touched = getTouchedEntities(name, content);
  if (!touched.known) return touched;
  return { known: true, operations: touched.operations.map((each): Touch => (each.operation === TouchOperation.ADD_CHANGE_SET ? { ...each, effective: each.effective.toISOString() } : each)) };
}

function touchedBy(name: string, content: string | undefined): Touched {
  if (content === undefined) return { known: false };
  try {
    return read(name, content);
  } catch {
    return { known: false };
  }
}

function countsAgainst(arrived: Touched, own: Touch[]) {
  if (!arrived.known) return true;
  const sharing = (operation: Touch) => own.filter((each) => each.entities.some((entity) => operation.entities.some((other) => other.name === entity.name && other.version === entity.version)));
  return arrived.operations.some((operation) => sharing(operation).some((each) => !('effective' in operation) || !('effective' in each) || Date.parse(operation.effective) <= Date.parse(each.effective)));
}

export function currencyOf(store: Store, draft: StoredDraft): DraftCurrency | undefined {
  const { made } = draft;
  if (!made) return undefined;
  const own = draft.migrations.flatMap((migration) => {
    const touched = touchedBy(migration.name, draft.contents?.[migration.name]);
    return touched.known ? touched.operations : [];
  });
  const since = store.present(draft.server).slice(made.base).flatMap(({ change }) => change.migrations.map((each) => ({ namespace: each.namespace, touched: touchedBy(each.name, change.contents?.[each.name]) })));
  if (since.some(({ touched }) => countsAgainst(touched, own))) return DraftCurrency.OVERTAKEN;
  return since.some(({ namespace }) => namespace === made.namespace) ? DraftCurrency.BEHIND : DraftCurrency.CURRENT;
}

export function describeDraft(draft: StoredDraft, currency?: DraftCurrency): Draft {
  const { id, title, comment, migrations, changeTypes, link, author, preparedAt, proposer, proposedAt, approver, approvedAt } = draft;
  const state = approver ? DraftState.APPROVED : proposer ? DraftState.PROPOSED : DraftState.DRAFT;
  return compact({ id, title, comment, migrations, changeTypes, link, state, currency, author, preparedAt, proposer, proposedAt, approver, approvedAt });
}

function isFile(value: unknown): value is DraftFile {
  return typeof value === 'object' && value !== null && typeof (value as DraftFile).name === 'string' && typeof (value as DraftFile).content === 'string';
}

function isMigration(value: unknown): value is DraftMigration {
  return typeof value === 'object' && value !== null && isFile((value as DraftMigration).migration) && Array.isArray((value as DraftMigration).files) && (value as DraftMigration).files.every(isFile);
}

function isPlain(name: string) {
  return name.trim() !== '' && name !== '.' && name !== '..' && !/[\\/]/.test(name);
}

function isDeployed(value: unknown): value is Deployed[] {
  return Array.isArray(value) && value.every((each) => typeof each === 'object' && each !== null && typeof each.namespace === 'string' && Number.isInteger(each.level));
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
    const described = describeDraft(draft, currencyOf(store, draft));
    return { ...described, ...hints(user, draft.server, { member: Access.APPROVE_DRAFT, open: described.state === DraftState.PROPOSED && draft.author.id !== user?.id }, { member: Access.MERGE_DRAFT, open: described.state === DraftState.APPROVED && !notCurrent(draft) }) };
  }

  function notCurrent(draft: StoredDraft): Refused | undefined {
    const currency = currencyOf(store, draft);
    if (currency === DraftCurrency.BEHIND) return refuse(RefusalReason.WRONG_STATE, `The draft is behind ${store.branch(draft.server)}, and must be updated first`);
    if (currency === DraftCurrency.OVERTAKEN) return refuse(RefusalReason.WRONG_STATE, `The draft has been overtaken by a migration on ${store.branch(draft.server)}`);
    return undefined;
  }

  function invalid({ title, comment, folder, migrations, proposed }: Record<string, unknown>): string | undefined {
    if (typeof title !== 'string' || title.trim() === '') return 'A draft needs a title';
    if (typeof comment !== 'string') return 'The comment of a draft must be text';
    if (typeof proposed !== 'boolean') return 'A draft is created as proposed or not';
    if (!Array.isArray(migrations) || migrations.length === 0 || !migrations.every(isMigration)) return 'A draft needs a list of at least one migration, each with its files, and a name and content for each';
    if (typeof folder !== 'string' || store.namespace(folder) === undefined) return `${String(folder)} is not a migrations folder of ${name}`;
    const names = migrations.flatMap(({ migration, files }) => [migration.name, ...files.map((file) => file.name)]);
    const outside = names.find((each) => !isPlain(each));
    if (outside !== undefined) return `The file name '${outside}' is not the name of a file in ${folder}`;
    const twice = names.find((each, index) => names.indexOf(each) !== index);
    if (twice !== undefined) return `More than one file is named ${twice}`;
    for (const { migration, files } of migrations) {
      const unnamed = files.find((file) => !migration.content.includes(file.name));
      if (unnamed) return `${migration.name} does not name the file ${unnamed.name}`;
    }
    return undefined;
  }

  function drafted(made: Made, level: number): Result<{ migrations: StoredDraft['migrations']; contents: Record<string, string> }> {
    const { migrations, contents } = render(made, level);
    for (const [index, migration] of migrations.entries()) {
      const given = made.migrations[index]?.migration.name;
      try {
        const touched = read(migration.name, contents[migration.name] as string);
        if (!touched.known) return refuse(RefusalReason.OTHER, `Filby cannot tell what ${given} touches`);
        if (!touched.operations.some((each) => each.operation === TouchOperation.ADD_CHANGE_SET)) return refuse(RefusalReason.OTHER, `${given} holds no change set`);
      } catch (err) {
        return refuse(RefusalReason.OTHER, `The migration cannot be read: ${(err as Error).message}`);
      }
    }
    return { ok: true, value: { migrations, contents } };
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
      return { name, signIn: SignInMethod.PASSWORD, mergesOnApproval: false, createsDrafts: true };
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
        const drafts = store.drafts.filter((draft) => draft.server === server && currencyOf(store, draft) !== DraftCurrency.OVERTAKEN);
        return answer({
          toPropose: access.includes(Access.PROPOSE_DRAFT) && drafts.some((draft) => !draft.proposer),
          toApprove: access.includes(Access.APPROVE_DRAFT) && drafts.some((draft) => draft.proposer && !draft.approver && draft.author.id !== user.id),
          toMerge: access.includes(Access.MERGE_DRAFT) && drafts.some((draft) => draft.approver && !notCurrent(draft)),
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
      const { preparedAt, proposer, proposedAt, server: _, made, ...draft } = found.value;
      if (!draft.approver) return refuse(RefusalReason.WRONG_STATE, 'The draft has not been approved');
      const stale = notCurrent(found.value);
      if (stale) return stale;
      const files = made && render(made, draft.migrations[0]?.level ?? 0).files;
      const present: Present = { change: compact({ ...draft, authoredAt: preparedAt, files }), since: store.now() };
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

    async createDraft(request) {
      const { session, server, title, comment, folder, migrations, proposed } = request;
      const acting = actor(session, server, Access.CREATE_DRAFT);
      if (!acting.ok) return acting;
      const proposing = proposed ? actor(session, server, Access.PROPOSE_DRAFT) : acting;
      if (!proposing.ok) return proposing;
      const reason = invalid(request);
      if (reason !== undefined) return refuse(RefusalReason.OTHER, reason);
      const made: Made = { folder, namespace: store.namespace(folder) as string, migrations: migrations.map(({ migration, files }) => ({ migration: { ...migration }, files: files.map((file) => ({ ...file })) })), base: store.present(server).length };
      const written = drafted(made, store.nextLevel(server, made.namespace));
      if (!written.ok) return written;
      const preparedAt = store.now();
      const proposal = proposed ? { proposer: acting.value, proposedAt: preparedAt } : {};
      const draft: StoredDraft = { id: store.nextId('draft'), server, title, comment, ...written.value, changeTypes: [ChangeType.MIGRATIONS], packageVersion: store.present(server).at(-1)?.change.packageVersion ?? '0.0.0', author: acting.value, preparedAt, ...proposal, made };
      store.drafts.push(draft);
      return answer(toDraft(draft, acting.value));
    },

    async updateDraft({ session, server, draft: id }) {
      const acting = actor(session, server, Access.UPDATE_DRAFT);
      if (!acting.ok) return acting;
      const found = findDraft(server, id);
      if (!found.ok) return found;
      const draft = found.value;
      const { made } = draft;
      const currency = currencyOf(store, draft);
      if (!made) return refuse(RefusalReason.WRONG_STATE, `The draft was not made by ${name}, so it cannot be updated`);
      if (currency === DraftCurrency.CURRENT) return refuse(RefusalReason.WRONG_STATE, `The draft is not behind ${store.branch(server)}`);
      if (currency !== DraftCurrency.BEHIND) return notCurrent(draft) as Refused;
      const written = drafted(made, store.nextLevel(server, made.namespace));
      if (!written.ok) return written;
      Object.assign(draft, written.value);
      made.base = store.present(server).length;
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

    async listUndeployed({ session, server, deployed }) {
      const reading = reader(session, server, Access.READ_CHANGES);
      if (!reading.ok) return reading;
      if (!isDeployed(deployed)) return refuse(RefusalReason.OTHER, 'The deployed migrations must be a list, each with a namespace and a level');
      const reached = new Map<string, number>();
      for (const { namespace, level } of deployed) reached.set(namespace, Math.max(level, reached.get(namespace) ?? level));
      const merged = newestFirst(store.present(server)).flatMap(({ change }) => change.migrations.map((migration) => ({ ...migration, touched: touchedBy(migration.name, change.contents?.[migration.name]) })));
      return answer(merged.filter(({ namespace, level }) => level > (reached.get(namespace) ?? Number.NEGATIVE_INFINITY)));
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
