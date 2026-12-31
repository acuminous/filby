import assert from 'node:assert/strict';
import semver from 'semver';
import { isCompatible } from './compatibility.js';
import type { Arrival, Capabilities, Case, Change, ChangeRelease, Deployed, Draft, DraftFile, DraftMigration, Driver, Fixture, FixtureExtra, FixtureUser, Need, Page, PageRequest, Refusal, Release, Result, Touched, UndeployedMigration, User } from './interface.js';
import { Access, ChangeListing, ChangeType, DraftCurrency, DraftState, RefusalReason, ReleaseState, SignInMethod, SignInStatus, TouchOperation } from './interface.js';
import { interfaceVersion } from './version.js';

const signInMethods: string[] = Object.values(SignInMethod);
const draftActions: Access[] = [Access.PROPOSE_DRAFT, Access.APPROVE_DRAFT, Access.MERGE_DRAFT, Access.WITHDRAW_DRAFT];
const releaseActions: Access[] = [Access.PROPOSE_RELEASE, Access.APPROVE_RELEASE, Access.MERGE_RELEASE, Access.WITHDRAW_RELEASE];
const merges: Access[] = [Access.MERGE_DRAFT, Access.MERGE_RELEASE];
const actions: Access[] = [...draftActions, ...releaseActions];
const accesses: Access[] = Object.values(Access);
const DATE_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

const readDrafts: Need = { server: 'first', access: Access.READ_DRAFTS };
const proposeDraft: Need = { server: 'first', access: Access.PROPOSE_DRAFT };
const approveDraft: Need = { server: 'first', access: Access.APPROVE_DRAFT };
const mergeDraft: Need = { server: 'first', access: Access.MERGE_DRAFT };
const withdrawDraft: Need = { server: 'first', access: Access.WITHDRAW_DRAFT };
const proposeRelease: Need = { server: 'second', access: Access.PROPOSE_RELEASE };
const approveRelease: Need = { server: 'second', access: Access.APPROVE_RELEASE };
const mergeRelease: Need = { server: 'second', access: Access.MERGE_RELEASE };
const withdrawRelease: Need = { server: 'second', access: Access.WITHDRAW_RELEASE };
const createDraft: Need = { server: 'first', access: Access.CREATE_DRAFT };
const updateDraft: Need = { server: 'first', access: Access.UPDATE_DRAFT };

const FEBRUARY = '2027-02-01T00:00:00Z';
const MARCH = '2027-03-01T00:00:00Z';
const APRIL = '2027-04-01T00:00:00Z';
const MAY = '2027-05-01T00:00:00Z';

function always() {
  return true;
}

function mergingOnApproval(capabilities: Capabilities) {
  return capabilities.mergesOnApproval;
}

function mergingSeparately(capabilities: Capabilities) {
  return !capabilities.mergesOnApproval;
}

function creatingDrafts(capabilities: Capabilities) {
  return capabilities.createsDrafts === true;
}

function accepted<Value>(result: Result<Value>): Value {
  if (!result.ok) assert.fail(`Expected an answer but was refused with ${result.refusal.reason}: ${result.refusal.message}`);
  return result.value;
}

function refused<Value>(result: Result<Value>, reason?: RefusalReason): Refusal {
  if (result.ok) assert.fail(`Expected a refusal${reason ? ` with ${reason}` : ''} but was given an answer`);
  assert.equal(typeof result.refusal.message, 'string');
  assert.notEqual(result.refusal.message, '');
  isLink(result.refusal.link);
  if (reason) assert.equal(result.refusal.reason, reason);
  return result.refusal;
}

function permitted<Value>(result: Result<Value>, access: Access) {
  if (!result.ok) assert.notEqual(result.refusal.reason, RefusalReason.NOT_PERMITTED, `Expected a user with ${access} not to be refused as not permitted: ${result.refusal.message}`);
}

function isLink(link: string | undefined) {
  if (link === undefined) return;
  assert.doesNotThrow(() => new URL(link), `Expected ${link} to be an absolute URL`);
}

function isDate(date: string | undefined) {
  if (date === undefined) assert.fail('Expected a date and time');
  const written = String(date).slice(0, 19);
  assert.ok(typeof date === 'string' && DATE_TIME.test(date) && !Number.isNaN(Date.parse(date)) && new Date(`${written}Z`).toISOString().slice(0, 19) === written, `Expected ${date} to be an ISO 8601 date and time, such as 2026-12-01T09:30:00Z`);
}

function isUser(user: User | undefined, expected: User) {
  assert.equal(user?.id, expected.id);
  assert.equal(user?.name, expected.name);
  isLink(user?.link);
}

function describes(actual: Draft | Change, expected: Arrival) {
  assert.equal(actual.title, expected.title);
  assert.equal(actual.comment, expected.comment);
  assert.deepEqual(
    actual.migrations.map(({ namespace, level, name }) => ({ namespace, level, name })),
    expected.migrations,
  );
  assert.deepEqual([...actual.changeTypes].sort(), [...expected.changeTypes].sort());
  assert.equal(actual.changeTypes.includes(ChangeType.MIGRATIONS), actual.migrations.length > 0, 'Expected MIGRATIONS among the change types exactly when the change adds migrations');
  assert.ok(actual.changeTypes.length > 0, 'Expected the change to have at least one change type');
  isLink(actual.link);
  for (const migration of actual.migrations) isLink(migration.link);
}

function plain<Item extends { hints?: unknown }>(item: Item | undefined) {
  if (item === undefined) return undefined;
  const { hints, ...rest } = item;
  return rest;
}

function only<Item>(items: Item[]): Item {
  assert.equal(items.length, 1, `Expected one item but was given ${items.length}`);
  return items[0] as Item;
}

function ids(items: { id: string }[]) {
  return items.map((item) => item.id);
}

async function everything<Item>(read: (page: PageRequest) => Promise<Result<Page<Item>>>, size = 2): Promise<Item[]> {
  const items: Item[] = [];
  let number = 1;
  let more = true;
  while (more) {
    const page = accepted(await read({ number, size }));
    assert.ok(page.items.length <= size, `Expected at most ${size} items in a page but was given ${page.items.length}`);
    assert.equal(typeof page.more, 'boolean', `Expected more to be true or false but was given ${page.more}`);
    assert.ok(page.items.length > 0 || !page.more, 'Expected a page that says there are more items to have items');
    assert.ok(number < 50, `Expected the listing to end but page ${number} said there were more`);
    items.push(...page.items);
    number += 1;
    more = page.more;
  }
  return items;
}

async function pagesOf(expected: string[], read: (page: PageRequest) => Promise<Page<{ id: string }>>) {
  const pages = [await read({ number: 1, size: 2 }), await read({ number: 2, size: 2 }), await read({ number: 3, size: 2 }), await read({ number: 1, size: 3 }), await read({ number: 1, size: 5 })];
  assert.deepEqual(
    pages.map((page) => ids(page.items)),
    [expected.slice(0, 2), expected.slice(2), [], expected, expected],
  );
  assert.deepEqual(
    pages.map((page) => page.more),
    [true, false, false, false, false],
  );
}

function isAccess(list: Access[]) {
  assert.ok(Array.isArray(list), 'Expected access to be a list');
  for (const each of list) assert.ok(accesses.includes(each), `Expected ${each} to be one of ${accesses.join(', ')}`);
  assert.deepEqual([...new Set(list)], list);
}

function arrival(author: FixtureUser, name: string, extra: Partial<Arrival> = {}): Arrival {
  return { author, title: `Title of ${name}`, comment: `Comment on ${name}`, migrations: [{ namespace: 'default', level: Number.parseInt(name, 10), name: `${name}.yaml` }], changeTypes: [ChangeType.MIGRATIONS], packageVersion: '1.0.0', ...extra };
}

async function start(fixture: Fixture) {
  await fixture.reset();
  const { driver, servers } = fixture;
  const one = await fixture.signIn('one');
  const two = await fixture.signIn('two');
  const userOne = accepted(await driver.whoAmI({ session: one }));
  const userTwo = accepted(await driver.whoAmI({ session: two }));
  const drafts = (session: string | undefined = one) => everything((page) => driver.listDrafts({ session, server: servers.first, page }));
  const changes = (server: string, listing: ChangeListing, session: string | undefined = one) => everything((page) => driver.listChanges({ session, server, listing, page }));
  const releases = (session: string | undefined = one) => everything((page) => driver.listReleases({ session, server: servers.second, page }));
  const { mergesOnApproval } = await driver.capabilities();
  return { driver, first: servers.first, second: servers.second, one, two, userOne, userTwo, drafts, changes, releases, mergesOnApproval };
}

async function threeChanges(fixture: Fixture) {
  const oldest = await fixture.changeArrives(arrival('one', '001-oldest'));
  const middle = await fixture.changeArrives(arrival('two', '002-middle'));
  const newest = await fixture.changeArrives(arrival('one', '003-newest'));
  return { oldest, middle, newest };
}

async function approveAndMergeDraft(driver: Driver, { approver, merger }: { approver: string; merger: string }, server: string, draft: string): Promise<Change> {
  const approved = accepted(await driver.approveDraft({ session: approver, server, draft }));
  if (!('state' in approved)) return approved;
  assert.equal(approved.state, DraftState.APPROVED);
  return accepted(await driver.mergeDraft({ session: merger, server, draft }));
}

async function approveAndMergeRelease(driver: Driver, { approver, merger }: { approver: string; merger: string }, server: string, release: string): Promise<Release> {
  const approved = accepted(await driver.approveRelease({ session: approver, server, release }));
  if (approved.state === ReleaseState.MERGED) return approved;
  assert.equal(approved.state, ReleaseState.APPROVED);
  return accepted(await driver.mergeRelease({ session: merger, server, release }));
}

function releasedBy(release: ChangeRelease | undefined, { proposer, approver, merger }: { proposer: User; approver: User; merger: User }) {
  isUser(release?.proposer, proposer);
  isDate(release?.proposedAt);
  const approval = only(release?.approvals ?? []);
  isUser(approval.approver, approver);
  isDate(approval.approvedAt);
  isUser(release?.merger, merger);
}

async function mergeUnlinked(fixture: Fixture, release: string) {
  assert.ok(fixture.releaseMergesUnlinked, 'A fixture for a driver that reports an unlinked release must supply releaseMergesUnlinked()');
  await fixture.releaseMergesUnlinked(release);
}

async function agrees<Value>(attempts: { hint: boolean | undefined; act: () => Promise<Result<Value>> }[]): Promise<Value | undefined> {
  for (const { act } of attempts.filter(({ hint }) => hint === false)) refused(await act());
  const allowed = attempts.find(({ hint }) => hint === true);
  return allowed ? accepted(await allowed.act()) : undefined;
}

function another(fixture: Fixture): Driver {
  assert.ok(fixture.otherInstance, 'A fixture for a driver that shares sessions between instances must supply otherInstance()');
  return fixture.otherInstance();
}

type Requested = { title: string; comment: string; migrations: DraftMigration[]; proposed: boolean };

type Expected = { operation: TouchOperation; entities: string[]; effective?: string };

function numbered(level: number, name: string) {
  return `${String(level).padStart(4, '0')}.${name}`;
}

function changeSet(entity: string, effective: string, file?: string) {
  const rows = file === undefined ? { action: 'SET', data: [{ id: 1 }] } : { source: `./${file}` };
  return { operation: TouchOperation.ADD_CHANGE_SET, description: `${entity} from ${effective}`, effective, frames: [{ entity, version: 1, ...rows }] };
}

function alteration(entity: string) {
  return { operation: TouchOperation.ALTER_ENTITY, name: entity, version: 1, add: [{ name: 'note', type: 'TEXT' }] };
}

function removal(entity: string) {
  return { operation: TouchOperation.DROP_ENTITY, name: entity, version: 1 };
}

function migrating(author: FixtureUser, level: number, name: string, operations: object[]): Arrival {
  const file = numbered(level, `${name}.yaml`);
  return { author, title: `Title of ${name}`, comment: `Comment on ${name}`, migrations: [{ namespace: 'default', level, name: file, content: JSON.stringify(operations) }], changeTypes: [ChangeType.MIGRATIONS], packageVersion: '1.0.0' };
}

function requested(name: string, entity: string, effective: string, extra: Partial<Requested> = {}): Requested {
  const file = `${name}.${entity.toLowerCase()}.csv`;
  return { title: `Title of ${name}`, comment: `Comment on ${name}`, migrations: [{ migration: { name: `${name}.yaml`, content: JSON.stringify([changeSet(entity, effective, file)]) }, files: [{ name: file, content: 'fby_action,id\nSET,1\n' }] }], proposed: false, ...extra };
}

function expiring(name: string, entity: string, effective: string, until: string, extra: Partial<Requested> = {}): Requested {
  const [change, expiry] = [requested(name, entity, effective), requested(`${name}-expiry`, entity, until)];
  return { ...change, migrations: [...change.migrations, ...expiry.migrations], ...extra };
}

function adds(draft: Draft | Change, level: number, ...names: string[]) {
  assert.deepEqual(
    draft.migrations.map(({ namespace, level, name }) => ({ namespace, level, name })),
    names.map((name, index) => ({ namespace: 'default', level: level + index, name: numbered(level + index, name) })),
  );
}

function touches(touched: Touched, expected: Expected[]) {
  if (!touched.known) assert.fail('Expected the driver to know what the migration touches');
  assert.deepEqual(
    touched.operations.map((each) => ({ operation: each.operation, entities: each.entities.map(({ name, version }) => `${name}@${version}`), ...('effective' in each && { effective: new Date(each.effective).toISOString() }) })),
    expected.map(({ operation, entities, effective }) => ({ operation, entities, ...(effective !== undefined && { effective: new Date(effective).toISOString() }) })),
  );
  for (const each of touched.operations) if ('effective' in each) isDate(each.effective);
}

async function startCreating(fixture: Fixture) {
  const started = await start(fixture);
  const { driver, first, one } = started;
  const { createDraft, updateDraft, listUndeployed } = driver;
  const folder = fixture.folder;
  if (!createDraft || !updateDraft || !listUndeployed) assert.fail('A driver that creates drafts must have createDraft, updateDraft and listUndeployed');
  if (folder === undefined) assert.fail('A fixture for a driver that creates drafts must supply folder');
  const creating = (session: string | undefined, request: Requested, into = folder) => createDraft.call(driver, { ...(session !== undefined && { session }), server: first, folder: into, ...request });
  const create = async (session: string, request: Requested) => accepted(await creating(session, request));
  const updating = (session: string | undefined, draft: string) => updateDraft.call(driver, { ...(session !== undefined && { session }), server: first, draft });
  const undeployed = (deployed: Deployed[], server = first) => listUndeployed.call(driver, { session: one, server, deployed });
  const undeployedToVisitors = () => listUndeployed.call(driver, { server: first, deployed: [] });
  const read = async (draft: string) => accepted(await driver.getDraft({ session: one, server: first, draft }));
  const currency = async (draft: string) => (await read(draft)).currency;
  return { ...started, creating, create, updating, undeployed, undeployedToVisitors, read, currency };
}

function described(migrations: UndeployedMigration[]) {
  for (const migration of migrations) isLink(migration.link);
  return migrations.map(({ namespace, level, name }) => ({ namespace, level, name }));
}

export const cases: Case[] = [
  {
    name: 'The driver states the version of the interface it was built against',
    applies: always,
    needs: [],
    async run(fixture) {
      const version = fixture.driver.interfaceVersion;
      assert.equal(typeof version, 'string');
      assert.equal(semver.valid(version), version, `Expected ${version} to be a semantic version`);
      assert.ok(isCompatible(version, interfaceVersion), `Expected ${version} to be compatible with ${interfaceVersion}, the version of these cases`);
    },
  },
  {
    name: 'The driver gives its name, its sign-in method and whether it merges on approval',
    applies: always,
    needs: [],
    async run(fixture) {
      const capabilities = await fixture.driver.capabilities();
      assert.equal(typeof capabilities.name, 'string');
      assert.notEqual(capabilities.name.trim(), '');
      assert.ok(signInMethods.includes(capabilities.signIn), `Expected the sign-in method to be one of ${signInMethods.join(', ')}`);
      assert.equal(typeof capabilities.mergesOnApproval, 'boolean');
      assert.deepEqual(await fixture.driver.capabilities(), capabilities);
    },
  },
  {
    name: 'A signed-in user is the current user',
    applies: always,
    needs: [],
    async run(fixture) {
      const { userOne, userTwo } = await start(fixture);
      for (const user of [userOne, userTwo]) {
        assert.equal(typeof user.id, 'string');
        assert.notEqual(user.id, '');
        assert.equal(typeof user.name, 'string');
        assert.notEqual(user.name, '');
        isLink(user.link);
      }
      assert.notEqual(userOne.id, userTwo.id);
    },
  },
  {
    name: 'Nobody is the current user without a session',
    applies: always,
    needs: [],
    async run(fixture) {
      const { driver } = await start(fixture);
      refused(await driver.whoAmI({}), RefusalReason.NOT_SIGNED_IN);
      refused(await driver.whoAmI({ session: 'a session the driver never issued' }), RefusalReason.NOT_SIGNED_IN);
    },
  },
  {
    name: 'Signing out ends one session and leaves the others',
    applies: always,
    needs: [],
    async run(fixture) {
      const { driver, one, two, userTwo } = await start(fixture);
      await driver.signOut({ session: one });
      refused(await driver.whoAmI({ session: one }), RefusalReason.NOT_SIGNED_IN);
      isUser(accepted(await driver.whoAmI({ session: two })), userTwo);
      await driver.signOut({ session: one });
    },
  },
  {
    name: 'A user name and password sign a user in',
    applies: (capabilities) => capabilities.signIn === SignInMethod.PASSWORD,
    needs: [],
    async run(fixture) {
      const { driver, userOne } = await start(fixture);
      assert.ok(fixture.password, 'A fixture for a driver that signs in with a password must supply password()');
      const step = accepted(await driver.signIn({ method: SignInMethod.PASSWORD, ...fixture.password('one') }));
      if (step.status !== SignInStatus.SIGNED_IN) assert.fail(`Expected to be signed in but the status was ${step.status}`);
      isUser(step.user, userOne);
      isUser(accepted(await driver.whoAmI({ session: step.session })), userOne);
    },
  },
  {
    name: 'A wrong password is refused',
    applies: (capabilities) => capabilities.signIn === SignInMethod.PASSWORD,
    needs: [],
    async run(fixture) {
      const { driver } = await start(fixture);
      assert.ok(fixture.password, 'A fixture for a driver that signs in with a password must supply password()');
      const { userName, password } = fixture.password('one');
      refused(await driver.signIn({ method: SignInMethod.PASSWORD, userName, password: `not ${password}` }), RefusalReason.CREDENTIALS_REJECTED);
    },
  },
  {
    name: 'A device sign-in starts with a code and a link, and waits',
    applies: (capabilities) => capabilities.signIn === SignInMethod.DEVICE,
    needs: [],
    async run(fixture) {
      const { driver } = await start(fixture);
      const step = accepted(await driver.signIn({ method: SignInMethod.DEVICE }));
      if (step.status !== SignInStatus.AWAITING_CODE) assert.fail(`Expected to be awaiting a code but the status was ${step.status}`);
      assert.notEqual(step.attempt, '');
      assert.notEqual(step.code, '');
      assert.doesNotThrow(() => new URL(step.link));
      isDate(step.expiresAt);
      assert.ok(step.retryAfterSeconds > 0);
      const next = accepted(await driver.continueSignIn({ attempt: step.attempt }));
      if (next.status !== SignInStatus.AWAITING_CODE) assert.fail(`Expected to be awaiting a code still but the status was ${next.status}`);
      assert.equal(next.attempt, step.attempt);
    },
  },
  {
    name: 'A redirect sign-in starts with a link to follow',
    applies: (capabilities) => capabilities.signIn === SignInMethod.REDIRECT,
    needs: [],
    async run(fixture) {
      const { driver } = await start(fixture);
      const step = accepted(await driver.signIn({ method: SignInMethod.REDIRECT, returnTo: 'https://filby.example.com/signed-in' }));
      if (step.status !== SignInStatus.AWAITING_RETURN) assert.fail(`Expected to be awaiting a return but the status was ${step.status}`);
      assert.notEqual(step.attempt, '');
      assert.doesNotThrow(() => new URL(step.link));
    },
  },
  {
    name: 'A sign-in that was never started cannot be continued',
    applies: (capabilities) => capabilities.signIn !== SignInMethod.PASSWORD,
    needs: [],
    async run(fixture) {
      const { driver } = await start(fixture);
      refused(await driver.continueSignIn({ attempt: 'an attempt the driver never started' }), RefusalReason.NOT_FOUND);
    },
  },
  {
    name: 'Each server names its branch',
    applies: always,
    needs: [],
    async run(fixture) {
      await fixture.reset();
      const { driver, servers } = fixture;
      for (const server of [servers.first, servers.second]) {
        const branch = accepted(await driver.branch({ server }));
        assert.equal(typeof branch.name, 'string');
        assert.notEqual(branch.name.trim(), '');
        assert.deepEqual(accepted(await driver.branch({ server })), branch);
      }
    },
  },
  {
    name: 'A server the driver was not given has no branch',
    applies: always,
    needs: [],
    async run(fixture) {
      await fixture.reset();
      refused(await fixture.driver.branch({ server: 'a server the driver was never given' }), RefusalReason.NOT_FOUND);
    },
  },
  {
    name: 'Access for a signed-in user is a list of distinct members that includes reading changes',
    applies: always,
    needs: [],
    async run(fixture) {
      const { driver, first, second, one, two } = await start(fixture);
      for (const session of [one, two]) {
        const onFirst = await driver.access({ session, server: first });
        const onSecond = await driver.access({ session, server: second });
        isAccess(onFirst);
        isAccess(onSecond);
        assert.ok(onFirst.includes(Access.READ_CHANGES), 'Expected a fixture user to have READ_CHANGES on the first server');
        assert.ok(onSecond.includes(Access.READ_CHANGES), 'Expected a fixture user to have READ_CHANGES on the second server');
      }
    },
  },
  {
    name: 'Access without a signed-in user never includes proposing, approving, merging or withdrawing',
    applies: always,
    needs: [],
    async run(fixture) {
      const { driver, first, second } = await start(fixture);
      for (const server of [first, second]) {
        const access = await driver.access({ server });
        isAccess(access);
        for (const each of actions) assert.ok(!access.includes(each), `Expected nobody to have ${each}`);
        assert.deepEqual(await driver.access({ session: 'a session the driver never issued', server }), access);
      }
    },
  },
  {
    name: 'Without a signed-in user, the driver reads changes where its access says so and refuses otherwise',
    applies: always,
    needs: [],
    async run(fixture) {
      const { driver, first, second } = await start(fixture);
      const older = await fixture.changeArrives(arrival('one', '001-older'));
      const newer = await fixture.changeArrives(arrival('one', '002-newer'));
      const page = { number: 1, size: 10 };

      if ((await driver.access({ server: first })).includes(Access.READ_CHANGES)) {
        assert.deepEqual(ids(accepted(await driver.listChanges({ server: first, listing: ChangeListing.PRESENT, page })).items), [newer, older]);
        assert.equal(accepted(await driver.getOrigin({ server: first, namespace: 'default', level: 2 })).migration.level, 2);
      } else {
        refused(await driver.listChanges({ server: first, listing: ChangeListing.PRESENT, page }), RefusalReason.NOT_SIGNED_IN);
        refused(await driver.getOrigin({ server: first, namespace: 'default', level: 2 }), RefusalReason.NOT_SIGNED_IN);
      }

      if ((await driver.access({ server: second })).includes(Access.READ_CHANGES)) {
        assert.deepEqual(ids(accepted(await driver.listChanges({ server: second, listing: ChangeListing.AVAILABLE, page })).items), [newer, older]);
        assert.deepEqual(accepted(await driver.listChanges({ server: second, listing: ChangeListing.PRESENT, page })).items, []);
        assert.deepEqual(accepted(await driver.listReleases({ server: second, page })).items, []);
      } else {
        refused(await driver.listChanges({ server: second, listing: ChangeListing.AVAILABLE, page }), RefusalReason.NOT_SIGNED_IN);
        refused(await driver.listChanges({ server: second, listing: ChangeListing.PRESENT, page }), RefusalReason.NOT_SIGNED_IN);
        refused(await driver.listReleases({ server: second, page }), RefusalReason.NOT_SIGNED_IN);
      }

      refused(await driver.waiting({ server: first }), RefusalReason.NOT_SIGNED_IN);
      refused(await driver.waiting({ server: second }), RefusalReason.NOT_SIGNED_IN);
    },
  },
  {
    name: 'Without a signed-in user, the driver reads drafts where its access says so and refuses otherwise',
    applies: always,
    needs: [readDrafts],
    async run(fixture) {
      const { driver, first } = await start(fixture);
      const draft = await fixture.draftArrives(arrival('one', '001-draft'));
      const page = { number: 1, size: 10 };
      if ((await driver.access({ server: first })).includes(Access.READ_DRAFTS)) {
        assert.deepEqual(ids(accepted(await driver.listDrafts({ server: first, page })).items), [draft]);
        assert.equal(accepted(await driver.getDraft({ server: first, draft })).id, draft);
      } else {
        refused(await driver.listDrafts({ server: first, page }), RefusalReason.NOT_SIGNED_IN);
        refused(await driver.getDraft({ server: first, draft }), RefusalReason.NOT_SIGNED_IN);
      }
    },
  },
  {
    name: 'No draft is proposed, approved, merged or withdrawn without a signed-in user',
    applies: always,
    needs: [readDrafts, proposeDraft],
    async run(fixture) {
      const { driver, first, one, drafts } = await start(fixture);
      const waiting = await fixture.draftArrives(arrival('one', '001-waiting'));
      const proposed = await fixture.draftArrives(arrival('one', '002-proposed'));
      accepted(await driver.proposeDraft({ session: one, server: first, draft: proposed }));
      refused(await driver.proposeDraft({ server: first, draft: waiting }), RefusalReason.NOT_SIGNED_IN);
      refused(await driver.approveDraft({ server: first, draft: proposed }), RefusalReason.NOT_SIGNED_IN);
      refused(await driver.mergeDraft({ server: first, draft: proposed }), RefusalReason.NOT_SIGNED_IN);
      refused(await driver.withdrawDraft({ server: first, draft: proposed }), RefusalReason.NOT_SIGNED_IN);
      assert.deepEqual(
        (await drafts()).map((draft) => draft.state),
        [DraftState.PROPOSED, DraftState.DRAFT],
      );
    },
  },
  {
    name: 'No release is proposed, approved, merged or withdrawn without a signed-in user',
    applies: always,
    needs: [proposeRelease],
    async run(fixture) {
      const { driver, second, one, releases } = await start(fixture);
      const change = await fixture.changeArrives(arrival('one', '001-change'));
      refused(await driver.proposeRelease({ server: second, upTo: change }), RefusalReason.NOT_SIGNED_IN);
      assert.deepEqual(await releases(), []);
      const release = accepted(await driver.proposeRelease({ session: one, server: second, upTo: change }));
      refused(await driver.approveRelease({ server: second, release: release.id }), RefusalReason.NOT_SIGNED_IN);
      refused(await driver.mergeRelease({ server: second, release: release.id }), RefusalReason.NOT_SIGNED_IN);
      refused(await driver.withdrawRelease({ server: second, release: release.id }), RefusalReason.NOT_SIGNED_IN);
      assert.deepEqual(
        (await releases()).map((each) => each.state),
        [ReleaseState.PROPOSED],
      );
    },
  },
  {
    name: 'An operation that access gives a user is never refused as not permitted',
    applies: always,
    needs: [],
    async run(fixture) {
      const { driver, first, second, one, two } = await start(fixture);
      const onFirst = await driver.access({ session: two, server: first });
      const onSecond = await driver.access({ session: two, server: second });
      const others = { first: await driver.access({ session: one, server: first }), second: await driver.access({ session: one, server: second }) };

      if (draftActions.some((each) => onFirst.includes(each))) {
        const draft = await fixture.draftArrives(arrival('one', '001-draft'));
        if (onFirst.includes(Access.PROPOSE_DRAFT)) permitted(await driver.proposeDraft({ session: two, server: first, draft }), Access.PROPOSE_DRAFT);
        if (onFirst.includes(Access.WITHDRAW_DRAFT)) permitted(await driver.withdrawDraft({ session: two, server: first, draft }), Access.WITHDRAW_DRAFT);
        if (others.first.includes(Access.PROPOSE_DRAFT)) await driver.proposeDraft({ session: one, server: first, draft });
        if (onFirst.includes(Access.APPROVE_DRAFT)) permitted(await driver.approveDraft({ session: two, server: first, draft }), Access.APPROVE_DRAFT);
        if (onFirst.includes(Access.MERGE_DRAFT)) permitted(await driver.mergeDraft({ session: two, server: first, draft }), Access.MERGE_DRAFT);
      }

      if (releaseActions.some((each) => onSecond.includes(each))) {
        const change = await fixture.changeArrives(arrival('one', '002-change'));
        const proposed = onSecond.includes(Access.PROPOSE_RELEASE) ? await driver.proposeRelease({ session: two, server: second, upTo: change }) : undefined;
        if (proposed) permitted(proposed, Access.PROPOSE_RELEASE);
        const own = proposed?.ok ? proposed.value.id : 'a release the driver never held';
        if (onSecond.includes(Access.WITHDRAW_RELEASE)) permitted(await driver.withdrawRelease({ session: two, server: second, release: own }), Access.WITHDRAW_RELEASE);
        const other = others.second.includes(Access.PROPOSE_RELEASE) ? await driver.proposeRelease({ session: one, server: second, upTo: change }) : undefined;
        const release = other?.ok ? other.value.id : 'a release the driver never held';
        if (onSecond.includes(Access.APPROVE_RELEASE)) permitted(await driver.approveRelease({ session: two, server: second, release }), Access.APPROVE_RELEASE);
        if (onSecond.includes(Access.MERGE_RELEASE)) permitted(await driver.mergeRelease({ session: two, server: second, release }), Access.MERGE_RELEASE);
      }
    },
  },
  {
    name: 'The first server lists every open draft, whoever authored it, newest first',
    applies: always,
    needs: [readDrafts],
    async run(fixture) {
      const { userOne, userTwo, drafts } = await start(fixture);
      const older = arrival('one', '001-older');
      const newer = arrival('two', '002-newer', {
        migrations: [
          { namespace: 'default', level: 2, name: '002-newer.yaml' },
          { namespace: 'default', level: 3, name: '003-newer.yaml' },
        ],
        changeTypes: [ChangeType.MIGRATIONS, ChangeType.CODE],
      });
      const olderId = await fixture.draftArrives(older);
      const newerId = await fixture.draftArrives(newer);
      const [first, second, ...rest] = await drafts();
      assert.deepEqual(rest, []);
      assert.ok(first && second);
      assert.deepEqual(ids([first, second]), [newerId, olderId]);
      describes(first, newer);
      describes(second, older);
      isUser(first.author, userTwo);
      isUser(second.author, userOne);
      for (const draft of [first, second]) {
        assert.equal(draft.state, DraftState.DRAFT);
        assert.equal(draft.proposer, undefined);
        assert.equal(draft.proposedAt, undefined);
        isDate(draft.preparedAt);
      }
    },
  },
  {
    name: 'A draft with no migrations is listed',
    applies: always,
    needs: [readDrafts],
    async run(fixture) {
      const { drafts } = await start(fixture);
      const expected = arrival('one', 'code', { migrations: [], changeTypes: [ChangeType.CODE] });
      const id = await fixture.draftArrives(expected);
      const draft = only(await drafts());
      assert.equal(draft.id, id);
      describes(draft, expected);
    },
  },
  {
    name: 'A change has the package version it arrived with, on the server that has it and on the server it is available to',
    applies: always,
    needs: [],
    async run(fixture) {
      const { driver, first, second, one, two } = await start(fixture);
      const read = driver.getPackageVersion.bind(driver);
      const older = await fixture.changeArrives(arrival('one', '001-older', { packageVersion: '1.4.2' }));
      const newer = await fixture.changeArrives(arrival('two', '002-newer', { packageVersion: '1.5.0-rc.1', changeTypes: [ChangeType.MIGRATIONS, ChangeType.CODE] }));
      for (const server of [first, second]) {
        for (const session of [one, two]) {
          assert.deepEqual(accepted(await read({ session, server, change: older })), { version: '1.4.2' });
          assert.deepEqual(accepted(await read({ session, server, change: newer })), { version: '1.5.0-rc.1' });
        }
      }
    },
  },
  {
    name: 'A change that a server neither has nor is offered has no package version',
    applies: always,
    needs: [],
    async run(fixture) {
      const { driver, first, second, one } = await start(fixture);
      const read = driver.getPackageVersion.bind(driver);
      const change = await fixture.changeArrives(arrival('one', '001-change', { packageVersion: '1.4.2' }));
      for (const server of [first, second]) refused(await read({ session: one, server, change: 'a change the driver was never given' }), RefusalReason.NOT_FOUND);
      refused(await read({ session: one, server: 'a server the driver was never given', change }), RefusalReason.NOT_FOUND);
    },
  },
  {
    name: 'Without a signed-in user, the driver reads a package version where its access says it reads changes and refuses otherwise',
    applies: always,
    needs: [],
    async run(fixture) {
      const { driver, first, second } = await start(fixture);
      const read = driver.getPackageVersion.bind(driver);
      const change = await fixture.changeArrives(arrival('one', '001-change', { packageVersion: '1.4.2' }));
      for (const server of [first, second]) {
        if ((await driver.access({ server })).includes(Access.READ_CHANGES)) assert.deepEqual(accepted(await read({ server, change })), { version: '1.4.2' });
        else refused(await read({ server, change }), RefusalReason.NOT_SIGNED_IN);
      }
    },
  },
  {
    name: 'Changes are read a page at a time, by page number, each saying whether there are more',
    applies: always,
    needs: [],
    async run(fixture) {
      const { driver, first, one } = await start(fixture);
      const expected = [await fixture.changeArrives(arrival('one', '001-a')), await fixture.changeArrives(arrival('one', '002-b')), await fixture.changeArrives(arrival('one', '003-c'))].reverse();
      await pagesOf(expected, async (page) => accepted(await driver.listChanges({ session: one, server: first, listing: ChangeListing.PRESENT, page })));
    },
  },
  {
    name: 'Drafts are read a page at a time, by page number, each saying whether there are more',
    applies: always,
    needs: [readDrafts],
    async run(fixture) {
      const { driver, first, one } = await start(fixture);
      const expected = [await fixture.draftArrives(arrival('one', '001-a')), await fixture.draftArrives(arrival('one', '002-b')), await fixture.draftArrives(arrival('one', '003-c'))].reverse();
      await pagesOf(expected, async (page) => accepted(await driver.listDrafts({ session: one, server: first, page })));
    },
  },
  {
    name: 'A draft is read by its identifier',
    applies: always,
    needs: [readDrafts],
    async run(fixture) {
      const { driver, first, one, drafts } = await start(fixture);
      const id = await fixture.draftArrives(arrival('two', '001-draft'));
      const draft = accepted(await driver.getDraft({ session: one, server: first, draft: id }));
      assert.deepEqual(plain(draft), plain(only(await drafts())));
      refused(await driver.getDraft({ session: one, server: first, draft: 'a draft the driver never held' }), RefusalReason.NOT_FOUND);
    },
  },
  {
    name: 'A change that arrives on the first server is available to the second',
    applies: always,
    needs: [],
    async run(fixture) {
      const { first, second, userTwo, changes, releases } = await start(fixture);
      const expected = arrival('two', '001-change', { changeTypes: [ChangeType.MIGRATIONS, ChangeType.CODE] });
      const id = await fixture.changeArrives(expected);
      for (const listed of [await changes(first, ChangeListing.PRESENT), await changes(second, ChangeListing.AVAILABLE)]) {
        assert.deepEqual(ids(listed), [id]);
        const change = only(listed);
        describes(change, expected);
        isUser(change.author, userTwo);
        isDate(change.since);
      }
      assert.deepEqual(await changes(first, ChangeListing.AVAILABLE), []);
      assert.deepEqual(await changes(second, ChangeListing.PRESENT), []);
      assert.deepEqual(await releases(), []);
    },
  },
  {
    name: 'Changes are listed newest first',
    applies: always,
    needs: [],
    async run(fixture) {
      const { first, second, changes } = await start(fixture);
      const { oldest, middle, newest } = await threeChanges(fixture);
      assert.deepEqual(ids(await changes(first, ChangeListing.PRESENT)), [newest, middle, oldest]);
      assert.deepEqual(ids(await changes(second, ChangeListing.AVAILABLE)), [newest, middle, oldest]);
    },
  },
  {
    name: 'The origin of a migration that arrived names who authored it',
    applies: always,
    needs: [],
    async run(fixture) {
      const { driver, first, one, userTwo } = await start(fixture);
      await fixture.changeArrives(arrival('two', '001-arrived'));
      const arrived = accepted(await driver.getOrigin({ session: one, server: first, namespace: 'default', level: 1 }));
      assert.deepEqual({ namespace: arrived.migration.namespace, level: arrived.migration.level, name: arrived.migration.name }, { namespace: 'default', level: 1, name: '001-arrived.yaml' });
      isLink(arrived.migration.link);
      isLink(arrived.link);
      isUser(arrived.author, userTwo);
      isDate(arrived.authoredAt);
      refused(await driver.getOrigin({ session: one, server: first, namespace: 'default', level: 999 }), RefusalReason.NOT_FOUND);
    },
  },
  {
    name: 'The origin of a migration from an approved draft names who authored and who approved it',
    applies: always,
    needs: [readDrafts, proposeDraft, approveDraft, mergeDraft],
    async run(fixture) {
      const { driver, first, one, two, userOne, userTwo } = await start(fixture);
      const draft = await fixture.draftArrives(arrival('one', '001-approved'));
      accepted(await driver.proposeDraft({ session: two, server: first, draft }));
      await approveAndMergeDraft(driver, { approver: two, merger: one }, first, draft);
      const approved = accepted(await driver.getOrigin({ session: one, server: first, namespace: 'default', level: 1 }));
      assert.deepEqual({ namespace: approved.migration.namespace, level: approved.migration.level, name: approved.migration.name }, { namespace: 'default', level: 1, name: '001-approved.yaml' });
      isUser(approved.author, userOne);
      isDate(approved.authoredAt);
      isUser(approved.approver, userTwo);
      isDate(approved.approvedAt);
    },
  },
  {
    name: 'Migrations that share a level in different namespaces are kept apart',
    applies: always,
    needs: [],
    async run(fixture) {
      const { driver, first, one, userOne, userTwo, changes } = await start(fixture);
      const parks = arrival('one', '001-parks', { migrations: [{ namespace: 'default', level: 1, name: '001-parks.yaml' }] });
      const prices = arrival('two', '001-prices', { migrations: [{ namespace: 'prices', level: 1, name: '001-prices.yaml' }] });
      await fixture.changeArrives(parks);
      await fixture.changeArrives(prices);
      const [newer, older, ...rest] = await changes(first, ChangeListing.PRESENT);
      assert.deepEqual(rest, []);
      if (!newer || !older) assert.fail('Expected two changes on the first server');
      describes(newer, prices);
      describes(older, parks);

      const inDefault = accepted(await driver.getOrigin({ session: one, server: first, namespace: 'default', level: 1 }));
      assert.deepEqual({ namespace: inDefault.migration.namespace, level: inDefault.migration.level, name: inDefault.migration.name }, parks.migrations[0]);
      isUser(inDefault.author, userOne);

      const inPrices = accepted(await driver.getOrigin({ session: one, server: first, namespace: 'prices', level: 1 }));
      assert.deepEqual({ namespace: inPrices.migration.namespace, level: inPrices.migration.level, name: inPrices.migration.name }, prices.migrations[0]);
      isUser(inPrices.author, userTwo);

      refused(await driver.getOrigin({ session: one, server: first, namespace: 'a namespace the driver never held', level: 1 }), RefusalReason.NOT_FOUND);
    },
  },
  {
    name: 'Proposing a draft records who proposed it and when',
    applies: always,
    needs: [readDrafts, proposeDraft],
    async run(fixture) {
      const { driver, first, two, userOne, userTwo, drafts } = await start(fixture);
      const id = await fixture.draftArrives(arrival('one', '001-draft'));
      const proposed = accepted(await driver.proposeDraft({ session: two, server: first, draft: id }));
      for (const draft of [proposed, only(await drafts(two))]) {
        assert.equal(draft.id, id);
        assert.equal(draft.state, DraftState.PROPOSED);
        isUser(draft.author, userOne);
        isUser(draft.proposer, userTwo);
        isDate(draft.proposedAt);
      }
      refused(await driver.proposeDraft({ session: two, server: first, draft: id }), RefusalReason.WRONG_STATE);
    },
  },
  {
    name: 'A draft that is approved and merged becomes a change on the first server, and is available to the second',
    applies: always,
    needs: [readDrafts, proposeDraft, approveDraft, mergeDraft],
    async run(fixture) {
      const { driver, first, second, one, two, userOne, userTwo, drafts, changes } = await start(fixture);
      const expected = arrival('one', '001-draft');
      const id = await fixture.draftArrives(expected);
      accepted(await driver.proposeDraft({ session: one, server: first, draft: id }));
      const change = await approveAndMergeDraft(driver, { approver: two, merger: one }, first, id);
      describes(change, expected);
      isUser(change.author, userOne);
      isUser(change.approver, userTwo);
      isDate(change.approvedAt);
      isDate(change.since);
      assert.deepEqual(await drafts(), []);
      refused(await driver.getDraft({ session: one, server: first, draft: id }), RefusalReason.NOT_FOUND);
      assert.deepEqual(await changes(first, ChangeListing.PRESENT), [change]);
      assert.deepEqual(ids(await changes(second, ChangeListing.AVAILABLE)), [change.id]);
    },
  },
  {
    name: 'A draft that has not been proposed cannot be approved or withdrawn',
    applies: always,
    needs: [readDrafts, approveDraft, withdrawDraft],
    async run(fixture) {
      const { driver, first, two, drafts } = await start(fixture);
      const id = await fixture.draftArrives(arrival('one', '001-draft'));
      refused(await driver.approveDraft({ session: two, server: first, draft: id }), RefusalReason.WRONG_STATE);
      refused(await driver.withdrawDraft({ session: two, server: first, draft: id }), RefusalReason.WRONG_STATE);
      assert.deepEqual(
        (await drafts()).map((draft) => draft.state),
        [DraftState.DRAFT],
      );
    },
  },
  {
    name: 'Withdrawing a proposed draft returns it to draft',
    applies: always,
    needs: [readDrafts, proposeDraft, approveDraft, withdrawDraft],
    async run(fixture) {
      const { driver, first, one, two, userOne, drafts } = await start(fixture);
      const id = await fixture.draftArrives(arrival('one', '001-draft'));
      accepted(await driver.proposeDraft({ session: two, server: first, draft: id }));
      const withdrawn = accepted(await driver.withdrawDraft({ session: two, server: first, draft: id }));
      for (const draft of [withdrawn, only(await drafts())]) {
        assert.equal(draft.id, id);
        assert.equal(draft.state, DraftState.DRAFT);
        assert.equal(draft.proposer, undefined);
        assert.equal(draft.proposedAt, undefined);
        isUser(draft.author, userOne);
      }
      refused(await driver.approveDraft({ session: two, server: first, draft: id }), RefusalReason.WRONG_STATE);
      assert.equal(accepted(await driver.proposeDraft({ session: one, server: first, draft: id })).state, DraftState.PROPOSED);
    },
  },
  {
    name: 'A hint about approving a draft agrees with what the driver lets the user do',
    applies: always,
    needs: [readDrafts, proposeDraft, approveDraft],
    async run(fixture) {
      const { driver, first, one, two, drafts } = await start(fixture);
      const id = await fixture.draftArrives(arrival('one', '001-draft'));
      accepted(await driver.proposeDraft({ session: one, server: first, draft: id }));
      const attempts = [];
      for (const session of [one, two]) {
        const hint = accepted(await driver.getDraft({ session, server: first, draft: id })).hints?.mayApprove;
        assert.equal(only(await drafts(session)).hints?.mayApprove, hint);
        attempts.push({ hint, act: () => driver.approveDraft({ session, server: first, draft: id }) });
      }
      await agrees(attempts);
    },
  },
  {
    name: 'An approved draft is not a change until it is merged',
    applies: mergingSeparately,
    needs: [readDrafts, proposeDraft, approveDraft, mergeDraft],
    async run(fixture) {
      const { driver, first, second, one, two, userOne, userTwo, drafts, changes } = await start(fixture);
      const expected = arrival('one', '001-draft');
      const id = await fixture.draftArrives(expected);
      accepted(await driver.proposeDraft({ session: one, server: first, draft: id }));
      const approved = accepted(await driver.approveDraft({ session: two, server: first, draft: id }));
      if (!('state' in approved)) assert.fail('Expected the draft, approved and not merged, but was given a change');
      for (const draft of [approved, only(await drafts(two))]) {
        assert.equal(draft.id, id);
        assert.equal(draft.state, DraftState.APPROVED);
        isUser(draft.author, userOne);
        isUser(draft.proposer, userOne);
        isUser(draft.approver, userTwo);
        isDate(draft.approvedAt);
      }
      assert.deepEqual(await changes(first, ChangeListing.PRESENT), []);
      refused(await driver.proposeDraft({ session: one, server: first, draft: id }), RefusalReason.WRONG_STATE);
      const change = accepted(await driver.mergeDraft({ session: one, server: first, draft: id }));
      describes(change, expected);
      isUser(change.author, userOne);
      isUser(change.approver, userTwo);
      assert.equal(change.approvedAt, approved.approvedAt);
      isDate(change.since);
      assert.deepEqual(await drafts(), []);
      refused(await driver.mergeDraft({ session: one, server: first, draft: id }), RefusalReason.NOT_FOUND);
      assert.deepEqual(await changes(first, ChangeListing.PRESENT), [change]);
      assert.deepEqual(ids(await changes(second, ChangeListing.AVAILABLE)), [change.id]);
    },
  },
  {
    name: 'A draft that has not been approved cannot be merged',
    applies: mergingSeparately,
    needs: [readDrafts, proposeDraft, mergeDraft],
    async run(fixture) {
      const { driver, first, one, two, drafts, changes } = await start(fixture);
      const id = await fixture.draftArrives(arrival('one', '001-draft'));
      refused(await driver.mergeDraft({ session: two, server: first, draft: id }), RefusalReason.WRONG_STATE);
      accepted(await driver.proposeDraft({ session: one, server: first, draft: id }));
      refused(await driver.mergeDraft({ session: two, server: first, draft: id }), RefusalReason.WRONG_STATE);
      assert.equal(only(await drafts()).state, DraftState.PROPOSED);
      assert.deepEqual(await changes(first, ChangeListing.PRESENT), []);
    },
  },
  {
    name: 'Withdrawing an approved draft returns it to draft',
    applies: mergingSeparately,
    needs: [readDrafts, proposeDraft, approveDraft, mergeDraft, withdrawDraft],
    async run(fixture) {
      const { driver, first, one, two, drafts } = await start(fixture);
      const id = await fixture.draftArrives(arrival('one', '001-draft'));
      accepted(await driver.proposeDraft({ session: one, server: first, draft: id }));
      accepted(await driver.approveDraft({ session: two, server: first, draft: id }));
      const withdrawn = accepted(await driver.withdrawDraft({ session: one, server: first, draft: id }));
      for (const draft of [withdrawn, only(await drafts())]) {
        assert.equal(draft.state, DraftState.DRAFT);
        assert.equal(draft.proposer, undefined);
        assert.equal(draft.approver, undefined);
        assert.equal(draft.approvedAt, undefined);
      }
      refused(await driver.mergeDraft({ session: one, server: first, draft: id }), RefusalReason.WRONG_STATE);
    },
  },
  {
    name: 'A hint about merging a draft agrees with what the driver lets the user do',
    applies: mergingSeparately,
    needs: [readDrafts, proposeDraft, approveDraft, mergeDraft],
    async run(fixture) {
      const { driver, first, one, two } = await start(fixture);
      const id = await fixture.draftArrives(arrival('one', '001-draft'));
      accepted(await driver.proposeDraft({ session: one, server: first, draft: id }));
      const attempts = async () => {
        const found = [];
        for (const session of [one, two]) found.push({ hint: accepted(await driver.getDraft({ session, server: first, draft: id })).hints?.mayMerge, act: () => driver.mergeDraft({ session, server: first, draft: id }) });
        return found;
      };
      if (await agrees(await attempts())) return;
      accepted(await driver.approveDraft({ session: two, server: first, draft: id }));
      await agrees(await attempts());
    },
  },
  {
    name: 'A driver that merges on approval answers an approval of a draft with the change',
    applies: mergingOnApproval,
    needs: [readDrafts, proposeDraft, approveDraft],
    async run(fixture) {
      const { driver, first, one, two, userTwo, drafts, changes } = await start(fixture);
      const id = await fixture.draftArrives(arrival('one', '001-draft'));
      accepted(await driver.proposeDraft({ session: one, server: first, draft: id }));
      const change = accepted(await driver.approveDraft({ session: two, server: first, draft: id }));
      if ('state' in change) assert.fail(`Expected a change but was given the draft in the state ${change.state}`);
      isUser(change.approver, userTwo);
      assert.deepEqual(await drafts(), []);
      assert.deepEqual(await changes(first, ChangeListing.PRESENT), [change]);
    },
  },
  {
    name: 'A proposed release carries the chosen change and every available change before it',
    applies: always,
    needs: [proposeRelease],
    async run(fixture) {
      const { driver, second, one, userOne, changes, releases } = await start(fixture);
      const { oldest, middle, newest } = await threeChanges(fixture);
      const release = accepted(await driver.proposeRelease({ session: one, server: second, upTo: middle }));
      assert.equal(release.server, second);
      assert.equal(release.state, ReleaseState.PROPOSED);
      assert.deepEqual(ids(release.changes), [middle, oldest]);
      isUser(release.proposer, userOne);
      isDate(release.proposedAt);
      isLink(release.link);
      assert.deepEqual(release.approvals, []);
      assert.equal(release.merger, undefined);
      assert.equal(release.mergedAt, undefined);
      assert.deepEqual((await releases()).map(plain), [plain(release)]);
      assert.deepEqual(ids(await changes(second, ChangeListing.AVAILABLE)), [newest, middle, oldest]);
      assert.deepEqual(await changes(second, ChangeListing.PRESENT), []);
    },
  },
  {
    name: 'A release carries only the changes the server lacks',
    applies: always,
    needs: [proposeRelease, approveRelease, mergeRelease],
    async run(fixture) {
      const { driver, second, one, two } = await start(fixture);
      const { oldest, middle, newest } = await threeChanges(fixture);
      const earlier = accepted(await driver.proposeRelease({ session: one, server: second, upTo: oldest }));
      await approveAndMergeRelease(driver, { approver: two, merger: one }, second, earlier.id);
      const later = accepted(await driver.proposeRelease({ session: one, server: second, upTo: newest }));
      assert.deepEqual(ids(later.changes), [newest, middle]);
    },
  },
  {
    name: 'A server has at most one proposed release at a time',
    applies: always,
    needs: [proposeRelease],
    async run(fixture) {
      const { driver, second, one, two, releases } = await start(fixture);
      const { oldest, newest } = await threeChanges(fixture);
      const release = accepted(await driver.proposeRelease({ session: one, server: second, upTo: oldest }));
      refused(await driver.proposeRelease({ session: one, server: second, upTo: newest }), RefusalReason.PROPOSAL_OPEN);
      refused(await driver.proposeRelease({ session: two, server: second, upTo: newest }), RefusalReason.PROPOSAL_OPEN);
      assert.deepEqual((await releases()).map(plain), [plain(release)]);
    },
  },
  {
    name: 'A release that is approved and merged puts its changes on the server',
    applies: always,
    needs: [proposeRelease, approveRelease, mergeRelease, withdrawRelease],
    async run(fixture) {
      const { driver, second, one, two, userOne, userTwo, changes, releases, mergesOnApproval } = await start(fixture);
      const { oldest, middle, newest } = await threeChanges(fixture);
      const proposed = accepted(await driver.proposeRelease({ session: one, server: second, upTo: middle }));
      const merged = await approveAndMergeRelease(driver, { approver: two, merger: one }, second, proposed.id);
      assert.equal(merged.id, proposed.id);
      assert.equal(merged.state, ReleaseState.MERGED);
      assert.deepEqual(ids(merged.changes), [middle, oldest]);
      isUser(merged.proposer, userOne);
      const approval = only(merged.approvals);
      isUser(approval.approver, userTwo);
      isDate(approval.approvedAt);
      isUser(merged.merger, mergesOnApproval ? userTwo : userOne);
      isDate(merged.mergedAt);
      assert.deepEqual((await releases()).map(plain), [plain(merged)]);
      assert.deepEqual(ids(await changes(second, ChangeListing.PRESENT)), [middle, oldest]);
      assert.deepEqual(ids(await changes(second, ChangeListing.AVAILABLE)), [newest]);
      refused(await driver.approveRelease({ session: two, server: second, release: proposed.id }), RefusalReason.WRONG_STATE);
      refused(await driver.withdrawRelease({ session: one, server: second, release: proposed.id }), RefusalReason.WRONG_STATE);
      refused(await driver.mergeRelease({ session: one, server: second, release: proposed.id }));
      const next = accepted(await driver.proposeRelease({ session: two, server: second, upTo: newest }));
      assert.deepEqual(ids(await releases()), [next.id, merged.id]);
    },
  },
  {
    name: 'An approved release is not on the server until it is merged',
    applies: mergingSeparately,
    needs: [proposeRelease, approveRelease, mergeRelease],
    async run(fixture) {
      const { driver, second, one, two, userOne, userTwo, changes, releases } = await start(fixture);
      const { oldest, middle, newest } = await threeChanges(fixture);
      const proposed = accepted(await driver.proposeRelease({ session: one, server: second, upTo: middle }));
      const approved = accepted(await driver.approveRelease({ session: two, server: second, release: proposed.id }));
      assert.equal(approved.id, proposed.id);
      assert.equal(approved.state, ReleaseState.APPROVED);
      const approval = only(approved.approvals);
      isUser(approval.approver, userTwo);
      isDate(approval.approvedAt);
      assert.equal(approved.merger, undefined);
      assert.equal(approved.mergedAt, undefined);
      assert.deepEqual((await releases()).map(plain), [plain(approved)]);
      assert.deepEqual(ids(accepted(await driver.listReleases({ session: one, server: second, state: ReleaseState.APPROVED, page: { number: 1, size: 5 } })).items), [proposed.id]);
      assert.deepEqual(await changes(second, ChangeListing.PRESENT), []);
      assert.deepEqual(ids(await changes(second, ChangeListing.AVAILABLE)), [newest, middle, oldest]);
      refused(await driver.proposeRelease({ session: two, server: second, upTo: newest }), RefusalReason.PROPOSAL_OPEN);
      const merged = accepted(await driver.mergeRelease({ session: one, server: second, release: proposed.id }));
      assert.equal(merged.state, ReleaseState.MERGED);
      assert.deepEqual(merged.approvals, approved.approvals);
      isUser(merged.merger, userOne);
      isDate(merged.mergedAt);
      assert.deepEqual(ids(await changes(second, ChangeListing.PRESENT)), [middle, oldest]);
      assert.deepEqual(ids(await changes(second, ChangeListing.AVAILABLE)), [newest]);
      for (const change of await changes(second, ChangeListing.PRESENT)) releasedBy(change.release, { proposer: userOne, approver: userTwo, merger: userOne });
      refused(await driver.mergeRelease({ session: one, server: second, release: proposed.id }), RefusalReason.WRONG_STATE);
    },
  },
  {
    name: 'A release that has not been approved cannot be merged',
    applies: mergingSeparately,
    needs: [proposeRelease, mergeRelease],
    async run(fixture) {
      const { driver, second, one, two, changes, releases } = await start(fixture);
      const { newest } = await threeChanges(fixture);
      const proposed = accepted(await driver.proposeRelease({ session: one, server: second, upTo: newest }));
      refused(await driver.mergeRelease({ session: two, server: second, release: proposed.id }), RefusalReason.WRONG_STATE);
      refused(await driver.mergeRelease({ session: two, server: second, release: 'a release the driver never held' }), RefusalReason.NOT_FOUND);
      assert.equal(only(await releases()).state, ReleaseState.PROPOSED);
      assert.deepEqual(await changes(second, ChangeListing.PRESENT), []);
    },
  },
  {
    name: 'Withdrawing an approved release closes it',
    applies: mergingSeparately,
    needs: [proposeRelease, approveRelease, mergeRelease, withdrawRelease],
    async run(fixture) {
      const { driver, second, one, two, changes } = await start(fixture);
      const { oldest, middle, newest } = await threeChanges(fixture);
      const proposed = accepted(await driver.proposeRelease({ session: one, server: second, upTo: middle }));
      accepted(await driver.approveRelease({ session: two, server: second, release: proposed.id }));
      const withdrawn = accepted(await driver.withdrawRelease({ session: one, server: second, release: proposed.id }));
      assert.equal(withdrawn.state, ReleaseState.WITHDRAWN);
      assert.deepEqual(await changes(second, ChangeListing.PRESENT), []);
      refused(await driver.mergeRelease({ session: one, server: second, release: proposed.id }), RefusalReason.WRONG_STATE);
      const next = accepted(await driver.proposeRelease({ session: two, server: second, upTo: newest }));
      assert.deepEqual(ids(next.changes), [newest, middle, oldest]);
    },
  },
  {
    name: 'A hint about merging a release agrees with what the driver lets the user do',
    applies: mergingSeparately,
    needs: [proposeRelease, approveRelease, mergeRelease],
    async run(fixture) {
      const { driver, second, one, two, releases } = await start(fixture);
      const { newest } = await threeChanges(fixture);
      const { id } = accepted(await driver.proposeRelease({ session: one, server: second, upTo: newest }));
      const attempts = async () => {
        const found = [];
        for (const session of [one, two]) found.push({ hint: only(await releases(session)).hints?.mayMerge, act: () => driver.mergeRelease({ session, server: second, release: id }) });
        return found;
      };
      if (await agrees(await attempts())) return;
      accepted(await driver.approveRelease({ session: two, server: second, release: id }));
      await agrees(await attempts());
    },
  },
  {
    name: 'A driver that merges on approval answers an approval of a release with the merged release',
    applies: mergingOnApproval,
    needs: [proposeRelease, approveRelease],
    async run(fixture) {
      const { driver, second, one, two, userTwo, changes } = await start(fixture);
      const { oldest, middle } = await threeChanges(fixture);
      const proposed = accepted(await driver.proposeRelease({ session: one, server: second, upTo: middle }));
      const merged = accepted(await driver.approveRelease({ session: two, server: second, release: proposed.id }));
      assert.equal(merged.state, ReleaseState.MERGED);
      isUser(merged.merger, userTwo);
      isDate(merged.mergedAt);
      assert.deepEqual(ids(await changes(second, ChangeListing.PRESENT)), [middle, oldest]);
      assert.deepEqual(accepted(await driver.listReleases({ session: one, server: second, state: ReleaseState.APPROVED, page: { number: 1, size: 5 } })).items, []);
    },
  },
  {
    name: 'A change that a release carried names who proposed, approved and merged the release',
    applies: always,
    needs: [proposeRelease, approveRelease, mergeRelease],
    async run(fixture) {
      const { driver, first, second, one, two, userOne, userTwo, changes, mergesOnApproval } = await start(fixture);
      const { oldest, middle, newest } = await threeChanges(fixture);
      const release = accepted(await driver.proposeRelease({ session: one, server: second, upTo: middle }));
      await approveAndMergeRelease(driver, { approver: two, merger: one }, second, release.id);
      const [newer, older, ...rest] = await changes(second, ChangeListing.PRESENT);
      assert.deepEqual(rest, []);
      if (!newer || !older) assert.fail('Expected two changes on the second server');
      assert.deepEqual(ids([newer, older]), [middle, oldest]);
      for (const change of [newer, older]) {
        releasedBy(change.release, { proposer: userOne, approver: userTwo, merger: mergesOnApproval ? userTwo : userOne });
        assert.equal(change.approver, undefined);
      }
      isUser(newer.author, userTwo);
      isUser(older.author, userOne);
      assert.deepEqual(ids(await changes(second, ChangeListing.AVAILABLE)), [newest]);
      for (const change of await changes(first, ChangeListing.PRESENT)) assert.equal(change.release, undefined);
    },
  },
  {
    name: 'A change that the first server offers names no release, as an available change or in a release',
    applies: always,
    needs: [proposeRelease, approveRelease, mergeRelease],
    async run(fixture) {
      const { driver, second, one, two, changes, releases } = await start(fixture);
      const { oldest, middle, newest } = await threeChanges(fixture);
      const none = (listed: Change[]) => {
        for (const change of listed) assert.equal(change.release, undefined);
      };
      assert.deepEqual(ids(await changes(second, ChangeListing.AVAILABLE)), [newest, middle, oldest]);
      none(await changes(second, ChangeListing.AVAILABLE));
      const proposed = accepted(await driver.proposeRelease({ session: one, server: second, upTo: middle }));
      assert.deepEqual(ids(proposed.changes), [middle, oldest]);
      none(proposed.changes);
      none(only(await releases()).changes);
      const merged = await approveAndMergeRelease(driver, { approver: two, merger: one }, second, proposed.id);
      none(merged.changes);
      none(only(await releases()).changes);
      assert.deepEqual(ids(await changes(second, ChangeListing.AVAILABLE)), [newest]);
      none(await changes(second, ChangeListing.AVAILABLE));
    },
  },
  {
    name: 'The origin of a migration that a release carried names who proposed, approved and merged the release',
    applies: always,
    needs: [proposeRelease, approveRelease, mergeRelease],
    async run(fixture) {
      const { driver, first, second, one, two, userOne, userTwo, mergesOnApproval } = await start(fixture);
      const change = await fixture.changeArrives(arrival('two', '001-released'));
      const release = accepted(await driver.proposeRelease({ session: one, server: second, upTo: change }));
      refused(await driver.getOrigin({ session: one, server: second, namespace: 'default', level: 1 }), RefusalReason.NOT_FOUND);
      await approveAndMergeRelease(driver, { approver: two, merger: one }, second, release.id);
      const onSecond = accepted(await driver.getOrigin({ session: one, server: second, namespace: 'default', level: 1 }));
      assert.equal(onSecond.migration.name, '001-released.yaml');
      isUser(onSecond.author, userTwo);
      assert.equal(onSecond.approver, undefined);
      releasedBy(onSecond.release, { proposer: userOne, approver: userTwo, merger: mergesOnApproval ? userTwo : userOne });
      const onFirst = accepted(await driver.getOrigin({ session: one, server: first, namespace: 'default', level: 1 }));
      isUser(onFirst.author, userTwo);
      assert.equal(onFirst.release, undefined);
    },
  },
  {
    name: 'A change that came from an approved draft names no release on the first server',
    applies: always,
    needs: [readDrafts, proposeDraft, approveDraft, mergeDraft],
    async run(fixture) {
      const { driver, first, one, two, userOne, userTwo, changes } = await start(fixture);
      const draft = await fixture.draftArrives(arrival('one', '001-draft'));
      accepted(await driver.proposeDraft({ session: one, server: first, draft }));
      const approved = await approveAndMergeDraft(driver, { approver: two, merger: one }, first, draft);
      for (const change of [approved, only(await changes(first, ChangeListing.PRESENT))]) {
        assert.equal(change.release, undefined);
        isUser(change.author, userOne);
        isUser(change.approver, userTwo);
      isDate(change.approvedAt);
      }
    },
  },
  {
    name: 'A change that a release carried keeps its author and the approver of its draft',
    applies: always,
    needs: [readDrafts, proposeDraft, approveDraft, mergeDraft, proposeRelease, approveRelease, mergeRelease],
    async run(fixture) {
      const { driver, first, second, one, two, userOne, userTwo, changes, mergesOnApproval } = await start(fixture);
      const draft = await fixture.draftArrives(arrival('one', '001-draft'));
      accepted(await driver.proposeDraft({ session: one, server: first, draft }));
      const approved = await approveAndMergeDraft(driver, { approver: two, merger: one }, first, draft);
      const release = accepted(await driver.proposeRelease({ session: two, server: second, upTo: approved.id }));
      await approveAndMergeRelease(driver, { approver: one, merger: two }, second, release.id);
      const change = only(await changes(second, ChangeListing.PRESENT));
      assert.equal(change.id, approved.id);
      isUser(change.author, userOne);
      isUser(change.approver, userTwo);
      isDate(change.approvedAt);
      releasedBy(change.release, { proposer: userTwo, approver: userOne, merger: mergesOnApproval ? userOne : userTwo });
      assert.equal(only(await changes(first, ChangeListing.PRESENT)).release, undefined);
    },
  },
  {
    name: 'Withdrawing a proposed release closes it',
    applies: always,
    needs: [proposeRelease, approveRelease, withdrawRelease],
    async run(fixture) {
      const { driver, second, one, two, changes, releases } = await start(fixture);
      const { oldest, middle, newest } = await threeChanges(fixture);
      const proposed = accepted(await driver.proposeRelease({ session: one, server: second, upTo: middle }));
      const withdrawn = accepted(await driver.withdrawRelease({ session: one, server: second, release: proposed.id }));
      assert.equal(withdrawn.id, proposed.id);
      assert.equal(withdrawn.state, ReleaseState.WITHDRAWN);
      assert.deepEqual(withdrawn.approvals, []);
      assert.deepEqual(await changes(second, ChangeListing.PRESENT), []);
      assert.deepEqual(ids(await changes(second, ChangeListing.AVAILABLE)), [newest, middle, oldest]);
      refused(await driver.approveRelease({ session: two, server: second, release: proposed.id }), RefusalReason.WRONG_STATE);
      refused(await driver.withdrawRelease({ session: one, server: second, release: proposed.id }), RefusalReason.WRONG_STATE);
      const next = accepted(await driver.proposeRelease({ session: two, server: second, upTo: newest }));
      assert.deepEqual(ids(next.changes), [newest, middle, oldest]);
      assert.deepEqual(
        (await releases()).map((release) => [release.id, release.state]),
        [
          [next.id, ReleaseState.PROPOSED],
          [proposed.id, ReleaseState.WITHDRAWN],
        ],
      );
    },
  },
  {
    name: 'Releases can be listed by state',
    applies: always,
    needs: [proposeRelease, approveRelease, mergeRelease, withdrawRelease],
    async run(fixture) {
      const { driver, second, one, two } = await start(fixture);
      const { oldest, middle, newest } = await threeChanges(fixture);
      const merged = accepted(await driver.proposeRelease({ session: one, server: second, upTo: oldest }));
      await approveAndMergeRelease(driver, { approver: two, merger: one }, second, merged.id);
      const withdrawn = accepted(await driver.proposeRelease({ session: one, server: second, upTo: middle }));
      accepted(await driver.withdrawRelease({ session: one, server: second, release: withdrawn.id }));
      const proposed = accepted(await driver.proposeRelease({ session: one, server: second, upTo: newest }));
      const listed = (state: ReleaseState) => everything((page) => driver.listReleases({ session: one, server: second, state, page }));
      assert.deepEqual(ids(await listed(ReleaseState.MERGED)), [merged.id]);
      assert.deepEqual(ids(await listed(ReleaseState.APPROVED)), []);
      assert.deepEqual(ids(await listed(ReleaseState.WITHDRAWN)), [withdrawn.id]);
      assert.deepEqual(ids(await listed(ReleaseState.PROPOSED)), [proposed.id]);
    },
  },
  {
    name: 'Only an available change can be chosen for a release',
    applies: always,
    needs: [proposeRelease, approveRelease, mergeRelease, withdrawRelease],
    async run(fixture) {
      const { driver, first, second, one, two, releases } = await start(fixture);
      const { oldest, newest } = await threeChanges(fixture);
      refused(await driver.proposeRelease({ session: one, server: second, upTo: 'a change the driver never held' }), RefusalReason.NOT_FOUND);
      refused(await driver.proposeRelease({ session: one, server: first, upTo: newest }));
      const release = accepted(await driver.proposeRelease({ session: one, server: second, upTo: oldest }));
      await approveAndMergeRelease(driver, { approver: two, merger: one }, second, release.id);
      refused(await driver.proposeRelease({ session: one, server: second, upTo: oldest }), RefusalReason.NOT_FOUND);
      assert.deepEqual(ids(await releases()), [release.id]);
      refused(await driver.approveRelease({ session: two, server: second, release: 'a release the driver never held' }), RefusalReason.NOT_FOUND);
      refused(await driver.withdrawRelease({ session: two, server: second, release: 'a release the driver never held' }), RefusalReason.NOT_FOUND);
    },
  },
  {
    name: 'A hint about approving a release agrees with what the driver lets the user do',
    applies: always,
    needs: [proposeRelease, approveRelease],
    async run(fixture) {
      const { driver, second, one, two, releases } = await start(fixture);
      const { newest } = await threeChanges(fixture);
      const { id } = accepted(await driver.proposeRelease({ session: one, server: second, upTo: newest }));
      const attempts = [];
      for (const session of [one, two]) attempts.push({ hint: only(await releases(session)).hints?.mayApprove, act: () => driver.approveRelease({ session, server: second, release: id }) });
      await agrees(attempts);
    },
  },
  {
    name: 'Nothing waits for anyone on a server with no drafts and no available changes',
    applies: always,
    needs: [],
    async run(fixture) {
      const { driver, first, second, one } = await start(fixture);
      assert.deepEqual(accepted(await driver.waiting({ session: one, server: first })), { toPropose: false, toApprove: false, toMerge: false });
      assert.deepEqual(accepted(await driver.waiting({ session: one, server: second })), { toPropose: false, toApprove: false, toMerge: false });
    },
  },
  {
    name: 'A draft waits to be proposed, then to be approved, and no longer once it is merged',
    applies: always,
    needs: [readDrafts, proposeDraft, approveDraft, mergeDraft],
    async run(fixture) {
      const { driver, first, one, two } = await start(fixture);
      const waiting = async (session: string) => accepted(await driver.waiting({ session, server: first }));
      const id = await fixture.draftArrives(arrival('one', '001-draft'));
      assert.deepEqual(await waiting(one), { toPropose: true, toApprove: false, toMerge: false });
      assert.deepEqual(await waiting(two), { toPropose: true, toApprove: false, toMerge: false });
      accepted(await driver.proposeDraft({ session: one, server: first, draft: id }));
      assert.equal((await waiting(one)).toPropose, false);
      assert.deepEqual(await waiting(two), { toPropose: false, toApprove: true, toMerge: false });
      await approveAndMergeDraft(driver, { approver: two, merger: one }, first, id);
      assert.deepEqual(await waiting(one), { toPropose: false, toApprove: false, toMerge: false });
      assert.deepEqual(await waiting(two), { toPropose: false, toApprove: false, toMerge: false });
    },
  },
  {
    name: 'An available change waits to be proposed, then to be approved, and no longer once it is merged',
    applies: always,
    needs: [proposeRelease, approveRelease, mergeRelease],
    async run(fixture) {
      const { driver, first, second, one, two } = await start(fixture);
      const waiting = async (session: string) => accepted(await driver.waiting({ session, server: second }));
      const { newest } = await threeChanges(fixture);
      assert.deepEqual(await waiting(one), { toPropose: true, toApprove: false, toMerge: false });
      assert.deepEqual(await waiting(two), { toPropose: true, toApprove: false, toMerge: false });
      assert.deepEqual(accepted(await driver.waiting({ session: one, server: first })), { toPropose: false, toApprove: false, toMerge: false });
      const release = accepted(await driver.proposeRelease({ session: one, server: second, upTo: newest }));
      assert.equal((await waiting(one)).toPropose, false);
      assert.deepEqual(await waiting(two), { toPropose: false, toApprove: true, toMerge: false });
      await approveAndMergeRelease(driver, { approver: two, merger: one }, second, release.id);
      assert.deepEqual(await waiting(one), { toPropose: false, toApprove: false, toMerge: false });
      assert.deepEqual(await waiting(two), { toPropose: false, toApprove: false, toMerge: false });
    },
  },
  {
    name: 'An approved draft waits to be merged, and no longer once it is merged',
    applies: mergingSeparately,
    needs: [readDrafts, proposeDraft, approveDraft, mergeDraft],
    async run(fixture) {
      const { driver, first, one, two } = await start(fixture);
      const waiting = async (session: string) => accepted(await driver.waiting({ session, server: first }));
      const id = await fixture.draftArrives(arrival('one', '001-draft'));
      accepted(await driver.proposeDraft({ session: one, server: first, draft: id }));
      for (const session of [one, two]) assert.equal((await waiting(session)).toMerge, false);
      accepted(await driver.approveDraft({ session: two, server: first, draft: id }));
      for (const session of [one, two]) {
        const { hints } = accepted(await driver.getDraft({ session, server: first, draft: id }));
        if (typeof hints?.mayMerge === 'boolean') assert.equal((await waiting(session)).toMerge, hints.mayMerge);
      }
      assert.equal((await waiting(one)).toMerge, true);
      accepted(await driver.mergeDraft({ session: one, server: first, draft: id }));
      for (const session of [one, two]) assert.equal((await waiting(session)).toMerge, false);
    },
  },
  {
    name: 'An approved release waits to be merged, and no longer once it is merged',
    applies: mergingSeparately,
    needs: [proposeRelease, approveRelease, mergeRelease],
    async run(fixture) {
      const { driver, second, one, two } = await start(fixture);
      const waiting = async (session: string) => accepted(await driver.waiting({ session, server: second }));
      const { newest } = await threeChanges(fixture);
      const release = accepted(await driver.proposeRelease({ session: one, server: second, upTo: newest }));
      for (const session of [one, two]) assert.equal((await waiting(session)).toMerge, false);
      accepted(await driver.approveRelease({ session: two, server: second, release: release.id }));
      for (const session of [one, two]) {
        const [listed] = accepted(await driver.listReleases({ session, server: second, state: ReleaseState.APPROVED, page: { number: 1, size: 1 } })).items;
        if (typeof listed?.hints?.mayMerge === 'boolean') assert.equal((await waiting(session)).toMerge, listed.hints.mayMerge);
      }
      assert.equal((await waiting(one)).toMerge, true);
      accepted(await driver.mergeRelease({ session: one, server: second, release: release.id }));
      for (const session of [one, two]) assert.equal((await waiting(session)).toMerge, false);
    },
  },
  {
    name: 'A driver that merges on approval never has a draft waiting to be merged',
    applies: mergingOnApproval,
    needs: [readDrafts, proposeDraft, approveDraft],
    async run(fixture) {
      const { driver, first, one, two } = await start(fixture);
      const nothing = async () => {
        for (const session of [one, two]) assert.equal(accepted(await driver.waiting({ session, server: first })).toMerge, false);
      };
      const id = await fixture.draftArrives(arrival('one', '001-draft'));
      await nothing();
      accepted(await driver.proposeDraft({ session: one, server: first, draft: id }));
      await nothing();
      accepted(await driver.approveDraft({ session: two, server: first, draft: id }));
      await nothing();
    },
  },
  {
    name: 'A driver that merges on approval never has a release waiting to be merged',
    applies: mergingOnApproval,
    needs: [proposeRelease, approveRelease],
    async run(fixture) {
      const { driver, second, one, two } = await start(fixture);
      const nothing = async () => {
        for (const session of [one, two]) assert.equal(accepted(await driver.waiting({ session, server: second })).toMerge, false);
      };
      const { newest } = await threeChanges(fixture);
      await nothing();
      const release = accepted(await driver.proposeRelease({ session: one, server: second, upTo: newest }));
      await nothing();
      accepted(await driver.approveRelease({ session: two, server: second, release: release.id }));
      await nothing();
    },
  },
  {
    name: 'Nothing waits to be proposed while an approved release waits to be merged',
    applies: mergingSeparately,
    needs: [proposeRelease, approveRelease, mergeRelease],
    async run(fixture) {
      const { driver, second, one, two } = await start(fixture);
      const { middle } = await threeChanges(fixture);
      const release = accepted(await driver.proposeRelease({ session: one, server: second, upTo: middle }));
      accepted(await driver.approveRelease({ session: two, server: second, release: release.id }));
      for (const session of [one, two]) assert.equal(accepted(await driver.waiting({ session, server: second })).toPropose, false);
      accepted(await driver.mergeRelease({ session: one, server: second, release: release.id }));
      for (const session of [one, two]) assert.equal(accepted(await driver.waiting({ session, server: second })).toPropose, true);
    },
  },
  {
    name: 'Only a merged release is unlinked, and never one that the driver merged',
    applies: always,
    needs: [proposeRelease, approveRelease, mergeRelease],
    async run(fixture) {
      const { driver, second, one, two, releases } = await start(fixture);
      const { middle } = await threeChanges(fixture);
      const proposed = accepted(await driver.proposeRelease({ session: one, server: second, upTo: middle }));
      assert.notEqual(proposed.unlinked, true);
      assert.notEqual(only(await releases()).unlinked, true);
      const approved = accepted(await driver.approveRelease({ session: two, server: second, release: proposed.id }));
      assert.notEqual(approved.unlinked, true);
      assert.notEqual(only(await releases()).unlinked, true);
      const merged = approved.state === ReleaseState.MERGED ? approved : accepted(await driver.mergeRelease({ session: one, server: second, release: proposed.id }));
      assert.notEqual(merged.unlinked, true);
      assert.notEqual(only(await releases()).unlinked, true);
    },
  },
  {
    name: 'A release that is merged without a link to its changes is unlinked, and its changes stay available',
    applies: always,
    needs: [proposeRelease],
    extras: ['releaseMergesUnlinked'],
    async run(fixture) {
      const { driver, second, one, two, changes, releases } = await start(fixture);
      const { oldest, middle, newest } = await threeChanges(fixture);
      const proposed = accepted(await driver.proposeRelease({ session: one, server: second, upTo: middle }));
      await mergeUnlinked(fixture, proposed.id);
      const release = only(await releases());
      assert.equal(release.id, proposed.id);
      assert.equal(release.state, ReleaseState.MERGED);
      assert.equal(release.unlinked, true);
      isLink(release.link);
      assert.deepEqual(ids(accepted(await driver.listReleases({ session: one, server: second, state: ReleaseState.MERGED, page: { number: 1, size: 1 } })).items), [proposed.id]);
      assert.deepEqual(await changes(second, ChangeListing.PRESENT), []);
      assert.deepEqual(ids(await changes(second, ChangeListing.AVAILABLE)), [newest, middle, oldest]);
      for (const session of [one, two]) assert.equal(accepted(await driver.waiting({ session, server: second })).toPropose, true);
    },
  },
  {
    name: 'A later release that the driver merges carries the changes of an unlinked release, which is then linked',
    applies: always,
    needs: [proposeRelease, approveRelease, mergeRelease],
    extras: ['releaseMergesUnlinked'],
    async run(fixture) {
      const { driver, second, one, two, userOne, userTwo, changes, releases, mergesOnApproval } = await start(fixture);
      const { oldest, middle, newest } = await threeChanges(fixture);
      const earlier = accepted(await driver.proposeRelease({ session: one, server: second, upTo: middle }));
      await mergeUnlinked(fixture, earlier.id);
      const proposed = accepted(await driver.proposeRelease({ session: one, server: second, upTo: newest }));
      assert.deepEqual(ids(proposed.changes), [newest, middle, oldest]);
      assert.deepEqual(
        (await releases()).map(({ id, unlinked }) => ({ id, unlinked: unlinked === true })),
        [
          { id: proposed.id, unlinked: false },
          { id: earlier.id, unlinked: true },
        ],
      );
      const later = await approveAndMergeRelease(driver, { approver: two, merger: one }, second, proposed.id);
      assert.equal(later.state, ReleaseState.MERGED);
      assert.deepEqual(
        (await releases()).map(({ id, state, unlinked }) => ({ id, state, unlinked: unlinked === true })),
        [
          { id: proposed.id, state: ReleaseState.MERGED, unlinked: false },
          { id: earlier.id, state: ReleaseState.MERGED, unlinked: false },
        ],
      );
      const present = await changes(second, ChangeListing.PRESENT);
      assert.deepEqual(ids(present), [newest, middle, oldest]);
      assert.deepEqual(await changes(second, ChangeListing.AVAILABLE), []);
      for (const change of present) releasedBy(change.release, { proposer: userOne, approver: userTwo, merger: mergesOnApproval ? userTwo : userOne });
    },
  },
  {
    name: 'A session that one instance starts is honoured by another instance that shares its session store',
    applies: always,
    needs: [],
    extras: ['otherInstance'],
    async run(fixture) {
      const { driver, first, one, two, userOne, userTwo } = await start(fixture);
      const other = another(fixture);
      isUser(accepted(await other.whoAmI({ session: one })), userOne);
      isUser(accepted(await other.whoAmI({ session: two })), userTwo);
      assert.deepEqual(await other.access({ session: one, server: first }), await driver.access({ session: one, server: first }));
      accepted(await other.listChanges({ session: one, server: first, listing: ChangeListing.PRESENT, page: { number: 1, size: 2 } }));
    },
  },
  {
    name: 'Signing out on one instance ends the session on another instance that shares its session store',
    applies: always,
    needs: [],
    extras: ['otherInstance'],
    async run(fixture) {
      const { driver, one, two, userOne } = await start(fixture);
      const other = another(fixture);
      isUser(accepted(await other.whoAmI({ session: one })), userOne);
      await driver.signOut({ session: one });
      refused(await other.whoAmI({ session: one }), RefusalReason.NOT_SIGNED_IN);
      await other.signOut({ session: two });
      refused(await driver.whoAmI({ session: two }), RefusalReason.NOT_SIGNED_IN);
    },
  },
  {
    name: 'A device sign-in that one instance starts is continued by another instance that shares its session store',
    applies: (capabilities) => capabilities.signIn === SignInMethod.DEVICE,
    needs: [],
    extras: ['otherInstance'],
    async run(fixture) {
      await fixture.reset();
      const step = accepted(await fixture.driver.signIn({ method: SignInMethod.DEVICE }));
      if (step.status !== SignInStatus.AWAITING_CODE) assert.fail(`Expected to be awaiting a code but the status was ${step.status}`);
      const next = accepted(await another(fixture).continueSignIn({ attempt: step.attempt }));
      if (next.status !== SignInStatus.AWAITING_CODE) assert.fail(`Expected to be awaiting a code still but the status was ${next.status}`);
      assert.equal(next.attempt, step.attempt);
      assert.equal(next.code, step.code);
    },
  },
  {
    name: 'Two instances that find access due for renewal at the same moment ask for one renewal, and both carry on',
    applies: always,
    needs: [],
    extras: ['otherInstance', 'accessExpires', 'renewals'],
    async run(fixture) {
      const { driver, first, one } = await start(fixture);
      const other = another(fixture);
      assert.ok(fixture.accessExpires && fixture.renewals, 'A fixture for a driver that renews access must supply accessExpires() and renewals()');
      const page = { number: 1, size: 2 };
      accepted(await driver.listChanges({ session: one, server: first, listing: ChangeListing.PRESENT, page }));
      const before = await fixture.renewals();
      await fixture.accessExpires();
      const answers = await Promise.all([driver, other].map((each) => each.listChanges({ session: one, server: first, listing: ChangeListing.PRESENT, page })));
      for (const each of answers) accepted(each);
      assert.equal((await fixture.renewals()) - before, 1);
      accepted(await driver.listChanges({ session: one, server: first, listing: ChangeListing.PRESENT, page }));
      accepted(await other.listChanges({ session: one, server: first, listing: ChangeListing.PRESENT, page }));
      assert.equal((await fixture.renewals()) - before, 1);
    },
  },
  {
    name: 'An approved draft cannot be approved again',
    applies: mergingSeparately,
    needs: [readDrafts, proposeDraft, approveDraft],
    async run(fixture) {
      const { driver, first, one, two, userTwo, drafts } = await start(fixture);
      const id = await fixture.draftArrives(arrival('one', '001-draft'));
      accepted(await driver.proposeDraft({ session: one, server: first, draft: id }));
      const approved = accepted(await driver.approveDraft({ session: two, server: first, draft: id }));
      if (!('state' in approved)) assert.fail('Expected the draft, approved and not merged, but was given a change');
      refused(await driver.approveDraft({ session: two, server: first, draft: id }), RefusalReason.WRONG_STATE);
      refused(await driver.approveDraft({ session: one, server: first, draft: id }), RefusalReason.WRONG_STATE);
      const draft = only(await drafts());
      assert.equal(draft.state, DraftState.APPROVED);
      isUser(draft.approver, userTwo);
      assert.equal(draft.approvedAt, approved.approvedAt);
    },
  },
  {
    name: 'A user who has approved a release cannot approve it again',
    applies: mergingSeparately,
    needs: [proposeRelease, approveRelease],
    async run(fixture) {
      const { driver, second, one, two, userTwo, releases } = await start(fixture);
      const { newest } = await threeChanges(fixture);
      const proposed = accepted(await driver.proposeRelease({ session: one, server: second, upTo: newest }));
      const approved = accepted(await driver.approveRelease({ session: two, server: second, release: proposed.id }));
      refused(await driver.approveRelease({ session: two, server: second, release: proposed.id }), RefusalReason.WRONG_STATE);
      const release = only(await releases());
      assert.equal(release.state, ReleaseState.APPROVED);
      assert.deepEqual(release.approvals, approved.approvals);
      isUser(only(release.approvals).approver, userTwo);
    },
  },
  {
    name: 'Releases are read a page at a time, by page number, each saying whether there are more',
    applies: always,
    needs: [proposeRelease, withdrawRelease],
    async run(fixture) {
      const { driver, second, one } = await start(fixture);
      const { oldest, middle, newest } = await threeChanges(fixture);
      const expected: string[] = [];
      for (const upTo of [oldest, middle]) {
        const { id } = accepted(await driver.proposeRelease({ session: one, server: second, upTo }));
        accepted(await driver.withdrawRelease({ session: one, server: second, release: id }));
        expected.unshift(id);
      }
      expected.unshift(accepted(await driver.proposeRelease({ session: one, server: second, upTo: newest })).id);
      await pagesOf(expected, async (page) => accepted(await driver.listReleases({ session: one, server: second, page })));
    },
  },
  {
    name: 'Available changes are read a page at a time, by page number, each saying whether there are more',
    applies: always,
    needs: [],
    async run(fixture) {
      const { driver, second, one } = await start(fixture);
      const { oldest, middle, newest } = await threeChanges(fixture);
      await pagesOf([newest, middle, oldest], async (page) => accepted(await driver.listChanges({ session: one, server: second, listing: ChangeListing.AVAILABLE, page })));
    },
  },
  {
    name: 'A change that only edits a migration an earlier change added has the type OTHER, and adds no migration',
    applies: always,
    needs: [],
    async run(fixture) {
      const { first, second, changes } = await start(fixture);
      const added = arrival('one', '001-added');
      const edited = arrival('two', 'edited', { migrations: [], changeTypes: [ChangeType.OTHER] });
      const older = await fixture.changeArrives(added);
      const newer = await fixture.changeArrives(edited);
      for (const [server, listing] of [
        [first, ChangeListing.PRESENT],
        [second, ChangeListing.AVAILABLE],
      ] as const) {
        const [newest, oldest, ...rest] = await changes(server, listing);
        assert.deepEqual(rest, []);
        assert.ok(newest && oldest);
        assert.deepEqual(ids([newest, oldest]), [newer, older]);
        describes(newest, edited);
        describes(oldest, added);
      }
    },
  },
  {
    name: 'A driver that creates drafts gives nobody the access to create or update one without signing in',
    applies: creatingDrafts,
    needs: [],
    async run(fixture) {
      const { driver, first, second } = await start(fixture);
      for (const operation of [driver.createDraft, driver.updateDraft, driver.listUndeployed]) assert.equal(typeof operation, 'function', 'Expected a driver that creates drafts to have createDraft, updateDraft and listUndeployed');
      assert.equal(typeof fixture.folder, 'string', 'A fixture for a driver that creates drafts must supply folder');
      for (const server of [first, second]) {
        const access = await driver.access({ server });
        for (const each of [Access.CREATE_DRAFT, Access.UPDATE_DRAFT]) assert.ok(!access.includes(each), `Expected nobody to have ${each}`);
      }
    },
  },
  {
    name: 'A draft made in the UI takes the next number on the branch, and its migration is named after it',
    applies: creatingDrafts,
    needs: [readDrafts, createDraft],
    async run(fixture) {
      const { create, read, drafts, userTwo, two } = await startCreating(fixture);
      await fixture.changeArrives(migrating('one', 1, 'parks', [changeSet('Park', FEBRUARY)]));
      await fixture.changeArrives(migrating('one', 2, 'amenities', [changeSet('Amenity', FEBRUARY)]));
      const request = requested('park-prices', 'Price', MARCH);
      const created = await create(two, request);
      for (const draft of [created, await read(created.id), only(await drafts())]) {
        assert.equal(draft.id, created.id);
        assert.equal(draft.title, request.title);
        assert.equal(draft.comment, request.comment);
        adds(draft, 3, 'park-prices.yaml');
        assert.deepEqual(draft.changeTypes, [ChangeType.MIGRATIONS]);
        assert.equal(draft.state, DraftState.DRAFT);
        assert.equal(draft.currency, DraftCurrency.CURRENT);
        assert.equal(draft.proposer, undefined);
        assert.equal(draft.proposedAt, undefined);
        isUser(draft.author, userTwo);
        isDate(draft.preparedAt);
        isLink(draft.link);
      }
    },
  },
  {
    name: 'The first migration on a branch is number 1',
    applies: creatingDrafts,
    needs: [readDrafts, createDraft],
    async run(fixture) {
      const { create, one } = await startCreating(fixture);
      await fixture.changeArrives(arrival('one', 'code', { migrations: [], changeTypes: [ChangeType.CODE] }));
      adds(await create(one, requested('park-prices', 'Price', MARCH)), 1, 'park-prices.yaml');
    },
  },
  {
    name: 'A draft made in the UI as proposed is awaiting approval, as if its author had created it and then proposed it',
    applies: creatingDrafts,
    needs: [readDrafts, createDraft, proposeDraft],
    async run(fixture) {
      const { driver, first, create, read, one, userOne } = await startCreating(fixture);
      const created = await create(one, requested('park-prices', 'Price', MARCH, { proposed: true }));
      const later = await create(one, requested('park-names', 'Park', MARCH));
      const proposed = accepted(await driver.proposeDraft({ session: one, server: first, draft: later.id }));
      for (const draft of [created, await read(created.id), proposed]) {
        assert.equal(draft.state, DraftState.PROPOSED);
        assert.equal(draft.currency, DraftCurrency.CURRENT);
        isUser(draft.author, userOne);
        isUser(draft.proposer, userOne);
        isDate(draft.proposedAt);
        assert.equal(draft.approver, undefined);
      }
      refused(await driver.proposeDraft({ session: one, server: first, draft: created.id }), RefusalReason.WRONG_STATE);
    },
  },
  {
    name: 'No draft is created or updated without a signed-in user',
    applies: creatingDrafts,
    needs: [readDrafts, createDraft],
    async run(fixture) {
      const { creating, create, updating, read, drafts, one } = await startCreating(fixture);
      refused(await creating(undefined, requested('park-prices', 'Price', MARCH)), RefusalReason.NOT_SIGNED_IN);
      refused(await creating('a session the driver never issued', requested('park-prices', 'Price', MARCH)), RefusalReason.NOT_SIGNED_IN);
      assert.deepEqual(await drafts(), []);
      const draft = await create(one, requested('park-prices', 'Price', MARCH));
      await fixture.changeArrives(migrating('two', 1, 'parks', [changeSet('Park', FEBRUARY)]));
      refused(await updating(undefined, draft.id), RefusalReason.NOT_SIGNED_IN);
      adds(await read(draft.id), 1, 'park-prices.yaml');
    },
  },
  {
    name: 'A draft with no change set is not created',
    applies: creatingDrafts,
    needs: [readDrafts, createDraft],
    async run(fixture) {
      const { creating, drafts, one } = await startCreating(fixture);
      const request = requested('park-prices', 'Price', MARCH);
      for (const content of [JSON.stringify([removal('Price')]), JSON.stringify([alteration('Price')]), '[]', '']) refused(await creating(one, { ...request, migrations: [{ migration: { name: 'park-prices.yaml', content }, files: [] }] }), RefusalReason.OTHER);
      refused(await creating(one, { ...request, migrations: [{ migration: { name: 'park-prices.sql', content: 'SELECT 1;' }, files: [] }] }), RefusalReason.OTHER);
      refused(await creating(one, { ...request, migrations: [] }), RefusalReason.OTHER);
      assert.deepEqual(await drafts(), []);
    },
  },
  {
    name: 'A draft whose files would be written outside the migrations folder is not created',
    applies: creatingDrafts,
    needs: [readDrafts, createDraft],
    async run(fixture) {
      const { creating, drafts, one } = await startCreating(fixture);
      const request = requested('park-prices', 'Price', MARCH);
      const [{ migration, files }] = request.migrations as [DraftMigration];
      const [file] = files as [DraftFile];
      for (const name of ['../park-prices.yaml', 'elsewhere/park-prices.yaml', '/park-prices.yaml', 'elsewhere\\park-prices.yaml', '']) refused(await creating(one, { ...request, migrations: [{ migration: { ...migration, name }, files }] }), RefusalReason.OTHER);
      for (const name of [`../${file.name}`, `csv/${file.name}`]) refused(await creating(one, { ...request, migrations: [{ migration: { name: 'park-prices.yaml', content: JSON.stringify([changeSet('Price', MARCH, name)]) }, files: [{ ...file, name }] }] }), RefusalReason.OTHER);
      refused(await creating(one, request, `${fixture.folder}-that-the-driver-was-never-given`), RefusalReason.OTHER);
      assert.deepEqual(await drafts(), []);
    },
  },
  {
    name: 'A draft with a file that its migration does not name, or with two files of one name, is not created',
    applies: creatingDrafts,
    needs: [readDrafts, createDraft],
    async run(fixture) {
      const { creating, drafts, one } = await startCreating(fixture);
      const request = requested('park-prices', 'Price', MARCH);
      const [{ migration, files }] = request.migrations as [DraftMigration];
      const [file] = files as [DraftFile];
      refused(await creating(one, { ...request, migrations: [{ migration, files: [file, { name: 'park-prices.park.csv', content: file.content }] }] }), RefusalReason.OTHER);
      refused(await creating(one, { ...request, migrations: [{ migration, files: [file, file] }] }), RefusalReason.OTHER);
      assert.deepEqual(await drafts(), []);
    },
  },
  {
    name: 'Two drafts made in the UI take the same number, and the second is behind once the first is merged',
    applies: creatingDrafts,
    needs: [readDrafts, createDraft, proposeDraft, approveDraft, mergeDraft],
    async run(fixture) {
      const { driver, first, create, read, one, two } = await startCreating(fixture);
      const prices = await create(one, requested('park-prices', 'Price', MARCH, { proposed: true }));
      const names = await create(two, requested('park-names', 'Park', MARCH));
      adds(prices, 1, 'park-prices.yaml');
      adds(names, 1, 'park-names.yaml');
      assert.notEqual(prices.id, names.id);
      adds(await approveAndMergeDraft(driver, { approver: two, merger: one }, first, prices.id), 1, 'park-prices.yaml');
      const waiting = await read(names.id);
      assert.equal(waiting.currency, DraftCurrency.BEHIND);
      adds(waiting, 1, 'park-names.yaml');
    },
  },
  {
    name: 'Updating a draft that is behind gives it the next number and leaves the rest of it as it was',
    applies: creatingDrafts,
    needs: [readDrafts, createDraft, updateDraft, proposeDraft, approveDraft, mergeDraft],
    async run(fixture) {
      const { driver, first, create, updating, read, drafts, one, two, userOne, userTwo } = await startCreating(fixture);
      await fixture.changeArrives(migrating('one', 1, 'amenities', [changeSet('Amenity', FEBRUARY)]));
      const request = requested('park-prices', 'Price', MARCH, { proposed: true });
      const created = await create(one, request);
      await fixture.changeArrives(migrating('two', 2, 'parks', [changeSet('Park', FEBRUARY)]));
      await fixture.changeArrives(migrating('two', 3, 'beaches', [changeSet('Beach', FEBRUARY)]));
      assert.equal((await read(created.id)).currency, DraftCurrency.BEHIND);
      const updated = accepted(await updating(two, created.id));
      for (const draft of [updated, await read(created.id), only(await drafts())]) {
        assert.equal(draft.id, created.id);
        assert.equal(draft.title, request.title);
        assert.equal(draft.comment, request.comment);
        adds(draft, 4, 'park-prices.yaml');
        assert.equal(draft.currency, DraftCurrency.CURRENT);
        assert.equal(draft.state, DraftState.PROPOSED);
        isUser(draft.author, userOne);
        isUser(draft.proposer, userOne);
      }
      const change = await approveAndMergeDraft(driver, { approver: two, merger: one }, first, created.id);
      adds(change, 4, 'park-prices.yaml');
      isUser(change.author, userOne);
      isUser(change.approver, userTwo);
    },
  },
  {
    name: 'A draft stays current while nothing that arrives adds a migration to its namespace',
    applies: creatingDrafts,
    needs: [readDrafts, createDraft],
    async run(fixture) {
      const { create, currency, one } = await startCreating(fixture);
      const draft = await create(one, requested('park-prices', 'Price', MARCH));
      await fixture.changeArrives(arrival('two', 'code', { migrations: [], changeTypes: [ChangeType.CODE] }));
      await fixture.changeArrives({ ...arrival('two', 'elsewhere'), migrations: [{ namespace: 'elsewhere', level: 1, name: '0001.elsewhere.yaml', content: JSON.stringify([changeSet('Park', FEBRUARY)]) }] });
      assert.equal(await currency(draft.id), DraftCurrency.CURRENT);
    },
  },
  {
    name: 'A draft is only behind when the change set that arrived is for another entity, or takes effect after its own',
    applies: creatingDrafts,
    needs: [readDrafts, createDraft],
    async run(fixture) {
      const { create, currency, one } = await startCreating(fixture);
      const draft = await create(one, requested('park-prices', 'Price', MARCH));
      await fixture.changeArrives(migrating('two', 1, 'parks', [changeSet('Park', FEBRUARY)]));
      assert.equal(await currency(draft.id), DraftCurrency.BEHIND);
      await fixture.changeArrives(migrating('two', 2, 'later-prices', [changeSet('Price', APRIL)]));
      assert.equal(await currency(draft.id), DraftCurrency.BEHIND);
    },
  },
  {
    name: 'A draft is overtaken by a change set for one of its entities that takes effect on or before its own',
    applies: creatingDrafts,
    needs: [readDrafts, createDraft, proposeDraft, approveDraft, mergeDraft],
    async run(fixture) {
      const earlier = await startCreating(fixture);
      const march = await earlier.create(earlier.one, requested('march-prices', 'Price', MARCH));
      const february = await earlier.create(earlier.two, requested('february-prices', 'Price', FEBRUARY, { proposed: true }));
      await approveAndMergeDraft(earlier.driver, { approver: earlier.one, merger: earlier.two }, earlier.first, february.id);
      assert.equal(await earlier.currency(march.id), DraftCurrency.OVERTAKEN);

      const same = await startCreating(fixture);
      const draft = await same.create(same.one, requested('march-prices', 'Price', MARCH));
      await fixture.changeArrives(migrating('two', 1, 'prices', [changeSet('Park', APRIL), changeSet('Price', MARCH)]));
      assert.equal(await same.currency(draft.id), DraftCurrency.OVERTAKEN);
    },
  },
  {
    name: 'A draft is overtaken by an ALTER_ENTITY or a DROP_ENTITY for one of its entities, and only behind after one for another entity',
    applies: creatingDrafts,
    needs: [readDrafts, createDraft],
    async run(fixture) {
      for (const operation of [alteration, removal]) {
        const { create, currency, one } = await startCreating(fixture);
        const draft = await create(one, requested('park-prices', 'Price', MARCH));
        await fixture.changeArrives(migrating('two', 1, 'parks', [operation('Park')]));
        assert.equal(await currency(draft.id), DraftCurrency.BEHIND);
        await fixture.changeArrives(migrating('two', 2, 'prices', [operation('Price')]));
        assert.equal(await currency(draft.id), DraftCurrency.OVERTAKEN);
      }
    },
  },
  {
    name: 'A draft is overtaken by a migration that cannot be read for what it touches',
    applies: creatingDrafts,
    needs: [readDrafts, createDraft],
    async run(fixture) {
      const { create, currency, one } = await startCreating(fixture);
      const draft = await create(one, requested('park-prices', 'Price', MARCH));
      await fixture.changeArrives({ ...arrival('two', 'indexes'), migrations: [{ namespace: 'default', level: 1, name: '0001.indexes.sql', content: 'CREATE INDEX park_name ON park (name);' }] });
      assert.equal(await currency(draft.id), DraftCurrency.OVERTAKEN);
    },
  },
  {
    name: 'Only a draft that is behind can be updated',
    applies: creatingDrafts,
    needs: [readDrafts, createDraft, updateDraft],
    async run(fixture) {
      const { create, updating, read, one, two } = await startCreating(fixture);
      const arrived = await fixture.draftArrives(arrival('one', '007-arrived'));
      const current = await create(one, requested('park-names', 'Park', MARCH));
      refused(await updating(two, current.id), RefusalReason.WRONG_STATE);
      refused(await updating(two, arrived), RefusalReason.WRONG_STATE);
      refused(await updating(two, 'a draft the driver never held'), RefusalReason.NOT_FOUND);
      assert.equal((await read(arrived)).currency, undefined);

      const overtaken = await create(one, requested('park-prices', 'Price', MARCH));
      await fixture.changeArrives(migrating('two', 1, 'prices', [changeSet('Price', FEBRUARY)]));
      assert.equal((await read(overtaken.id)).currency, DraftCurrency.OVERTAKEN);
      refused(await updating(two, overtaken.id), RefusalReason.WRONG_STATE);
      const kept = await read(overtaken.id);
      assert.equal(kept.currency, DraftCurrency.OVERTAKEN);
      adds(kept, 1, 'park-prices.yaml');
    },
  },
  {
    name: 'A draft that is behind or overtaken cannot be merged',
    applies: creatingDrafts,
    needs: [readDrafts, createDraft, proposeDraft, approveDraft, mergeDraft],
    async run(fixture) {
      const { driver, first, create, currency, changes, one, two, mergesOnApproval } = await startCreating(fixture);
      const behind = await create(one, requested('park-names', 'Park', MARCH, { proposed: true }));
      const overtaken = await create(one, requested('park-prices', 'Price', MARCH, { proposed: true }));
      const arrived = await fixture.changeArrives(migrating('two', 1, 'prices', [changeSet('Price', FEBRUARY)]));
      assert.equal(await currency(behind.id), DraftCurrency.BEHIND);
      assert.equal(await currency(overtaken.id), DraftCurrency.OVERTAKEN);
      for (const draft of [behind.id, overtaken.id]) {
        const approved = await driver.approveDraft({ session: two, server: first, draft });
        if (mergesOnApproval) refused(approved, RefusalReason.WRONG_STATE);
        else refused(await driver.mergeDraft({ session: one, server: first, draft }), RefusalReason.WRONG_STATE);
      }
      assert.deepEqual(ids(await changes(first, ChangeListing.PRESENT)), [arrived]);
    },
  },
  {
    name: 'Migrations that are merged and not deployed are listed newest first, with what each touches',
    applies: creatingDrafts,
    needs: [],
    async run(fixture) {
      const { undeployed, second } = await startCreating(fixture);
      await fixture.changeArrives(migrating('one', 1, 'parks', [changeSet('Park', FEBRUARY), changeSet('Amenity', MARCH)]));
      await fixture.changeArrives(arrival('one', 'code', { migrations: [], changeTypes: [ChangeType.CODE] }));
      await fixture.changeArrives(migrating('two', 2, 'entities', [alteration('Park'), removal('Beach')]));
      await fixture.changeArrives({ ...arrival('two', 'indexes'), migrations: [{ namespace: 'default', level: 3, name: '0003.indexes.sql', content: 'CREATE INDEX park_name ON park (name);' }] });
      await fixture.changeArrives({ ...arrival('one', 'elsewhere'), migrations: [{ namespace: 'elsewhere', level: 1, name: '0001.elsewhere.yaml', content: JSON.stringify([changeSet('Price', APRIL)]) }] });
      const parks = { namespace: 'default', level: 1, name: '0001.parks.yaml' };
      const entities = { namespace: 'default', level: 2, name: '0002.entities.yaml' };
      const indexes = { namespace: 'default', level: 3, name: '0003.indexes.sql' };
      const elsewhere = { namespace: 'elsewhere', level: 1, name: '0001.elsewhere.yaml' };

      const [newest, sql, altered, oldest, ...rest] = accepted(await undeployed([]));
      assert.deepEqual(rest, []);
      assert.ok(newest && sql && altered && oldest);
      assert.deepEqual(described([newest, sql, altered, oldest]), [elsewhere, indexes, entities, parks]);
      touches(newest.touched, [{ operation: TouchOperation.ADD_CHANGE_SET, entities: ['Price@1'], effective: APRIL }]);
      assert.deepEqual(sql.touched, { known: false });
      touches(altered.touched, [
        { operation: TouchOperation.ALTER_ENTITY, entities: ['Park@1'] },
        { operation: TouchOperation.DROP_ENTITY, entities: ['Beach@1'] },
      ]);
      touches(oldest.touched, [
        { operation: TouchOperation.ADD_CHANGE_SET, entities: ['Park@1'], effective: FEBRUARY },
        { operation: TouchOperation.ADD_CHANGE_SET, entities: ['Amenity@1'], effective: MARCH },
      ]);

      assert.deepEqual(described(accepted(await undeployed([{ namespace: 'default', level: 1 }]))), [elsewhere, indexes, entities]);
      assert.deepEqual(described(accepted(await undeployed([{ namespace: 'default', level: 2 }, { namespace: 'elsewhere', level: 1 }]))), [indexes]);
      assert.deepEqual(described(accepted(await undeployed([{ namespace: 'default', level: 2 }, { namespace: 'elsewhere', level: 1 }, { namespace: 'default', level: 1 }]))), [indexes]);
      assert.deepEqual(accepted(await undeployed([{ namespace: 'default', level: 3 }, { namespace: 'elsewhere', level: 1 }])), []);
      assert.deepEqual(accepted(await undeployed([], second)), []);
      refused(await undeployed([], 'a server the driver was never given'), RefusalReason.NOT_FOUND);
    },
  },
  {
    name: 'A merged draft made in the UI is listed as not deployed, with what it touches',
    applies: creatingDrafts,
    needs: [readDrafts, createDraft, proposeDraft, approveDraft, mergeDraft],
    async run(fixture) {
      const { driver, first, create, undeployed, one, two } = await startCreating(fixture);
      const draft = await create(one, requested('park-prices', 'Price', MARCH, { proposed: true }));
      assert.deepEqual(accepted(await undeployed([])), []);
      await approveAndMergeDraft(driver, { approver: two, merger: one }, first, draft.id);
      const migration = only(accepted(await undeployed([])));
      assert.deepEqual(described([migration]), [{ namespace: 'default', level: 1, name: '0001.park-prices.yaml' }]);
      touches(migration.touched, [{ operation: TouchOperation.ADD_CHANGE_SET, entities: ['Price@1'], effective: MARCH }]);
      assert.deepEqual(accepted(await undeployed([{ namespace: 'default', level: 1 }])), []);
    },
  },
  {
    name: 'Without a signed-in user, the driver lists undeployed migrations where its access says it reads changes and refuses otherwise',
    applies: creatingDrafts,
    needs: [],
    async run(fixture) {
      const { driver, first, undeployedToVisitors } = await startCreating(fixture);
      await fixture.changeArrives(migrating('one', 1, 'parks', [changeSet('Park', FEBRUARY)]));
      if ((await driver.access({ server: first })).includes(Access.READ_CHANGES)) assert.equal(accepted(await undeployedToVisitors()).length, 1);
      else refused(await undeployedToVisitors(), RefusalReason.NOT_SIGNED_IN);
    },
  },
  {
    name: 'A draft of two migrations gives them consecutive numbers, in the order it was given them',
    applies: creatingDrafts,
    needs: [readDrafts, createDraft],
    async run(fixture) {
      const { create, read, drafts, one, two } = await startCreating(fixture);
      await fixture.changeArrives(migrating('one', 1, 'parks', [changeSet('Park', FEBRUARY)]));
      const request = expiring('summer-prices', 'Price', MARCH, APRIL);
      const created = await create(one, request);
      for (const draft of [created, await read(created.id), only(await drafts())]) {
        assert.equal(draft.id, created.id);
        adds(draft, 2, 'summer-prices.yaml', 'summer-prices-expiry.yaml');
        assert.deepEqual(draft.changeTypes, [ChangeType.MIGRATIONS]);
        assert.equal(draft.currency, DraftCurrency.CURRENT);
      }
      adds(await create(two, { ...request, migrations: request.migrations.toReversed() }), 2, 'summer-prices-expiry.yaml', 'summer-prices.yaml');
    },
  },
  {
    name: 'A merged draft of two migrations is one change that adds both, and each is listed as not deployed with what it touches',
    applies: creatingDrafts,
    needs: [readDrafts, createDraft, proposeDraft, approveDraft, mergeDraft],
    async run(fixture) {
      const { driver, first, create, undeployed, changes, one, two } = await startCreating(fixture);
      const draft = await create(one, expiring('summer-prices', 'Price', MARCH, APRIL, { proposed: true }));
      const change = await approveAndMergeDraft(driver, { approver: two, merger: one }, first, draft.id);
      adds(change, 1, 'summer-prices.yaml', 'summer-prices-expiry.yaml');
      assert.deepEqual(ids(await changes(first, ChangeListing.PRESENT)), [change.id]);
      const [starts, expires, ...rest] = accepted(await undeployed([])).sort((a, b) => a.level - b.level);
      assert.deepEqual(rest, []);
      assert.ok(starts && expires);
      assert.deepEqual(described([starts, expires]), [
        { namespace: 'default', level: 1, name: '0001.summer-prices.yaml' },
        { namespace: 'default', level: 2, name: '0002.summer-prices-expiry.yaml' },
      ]);
      touches(starts.touched, [{ operation: TouchOperation.ADD_CHANGE_SET, entities: ['Price@1'], effective: MARCH }]);
      touches(expires.touched, [{ operation: TouchOperation.ADD_CHANGE_SET, entities: ['Price@1'], effective: APRIL }]);
      assert.deepEqual(described(accepted(await undeployed([{ namespace: 'default', level: 1 }]))), [{ namespace: 'default', level: 2, name: '0002.summer-prices-expiry.yaml' }]);
    },
  },
  {
    name: 'Updating a draft of two migrations that is behind gives both the next numbers, and keeps their order',
    applies: creatingDrafts,
    needs: [readDrafts, createDraft, updateDraft],
    async run(fixture) {
      const { create, updating, read, one, two } = await startCreating(fixture);
      const created = await create(one, expiring('summer-prices', 'Price', MARCH, APRIL));
      adds(created, 1, 'summer-prices.yaml', 'summer-prices-expiry.yaml');
      await fixture.changeArrives(migrating('two', 1, 'parks', [changeSet('Park', FEBRUARY)]));
      await fixture.changeArrives(migrating('two', 2, 'beaches', [changeSet('Beach', FEBRUARY)]));
      assert.equal((await read(created.id)).currency, DraftCurrency.BEHIND);
      const updated = accepted(await updating(two, created.id));
      for (const draft of [updated, await read(created.id)]) {
        assert.equal(draft.id, created.id);
        adds(draft, 3, 'summer-prices.yaml', 'summer-prices-expiry.yaml');
        assert.equal(draft.currency, DraftCurrency.CURRENT);
      }
    },
  },
  {
    name: 'A draft of two migrations is overtaken by a change set that counts against either of them',
    applies: creatingDrafts,
    needs: [readDrafts, createDraft],
    async run(fixture) {
      const { create, currency, one } = await startCreating(fixture);
      const draft = await create(one, expiring('spring-prices', 'Price', FEBRUARY, APRIL));
      await fixture.changeArrives(migrating('two', 1, 'summer-prices', [changeSet('Price', MAY)]));
      assert.equal(await currency(draft.id), DraftCurrency.BEHIND);
      await fixture.changeArrives(migrating('two', 2, 'march-prices', [changeSet('Price', MARCH)]));
      assert.equal(await currency(draft.id), DraftCurrency.OVERTAKEN);
    },
  },
  {
    name: 'A draft of two migrations is not created when either of them would be refused alone',
    applies: creatingDrafts,
    needs: [readDrafts, createDraft],
    async run(fixture) {
      const { creating, drafts, one } = await startCreating(fixture);
      const request = expiring('summer-prices', 'Price', MARCH, APRIL);
      const [change, expiry] = request.migrations as [DraftMigration, DraftMigration];
      const [file] = change.files as [DraftFile];
      for (const content of [JSON.stringify([removal('Price')]), '']) refused(await creating(one, { ...request, migrations: [change, { migration: { ...expiry.migration, content }, files: [] }] }), RefusalReason.OTHER);
      refused(await creating(one, { ...request, migrations: [change, { ...expiry, migration: { ...expiry.migration, name: '../summer-prices-expiry.yaml' } }] }), RefusalReason.OTHER);
      refused(await creating(one, { ...request, migrations: [change, { ...expiry, migration: { ...expiry.migration, name: change.migration.name } }] }), RefusalReason.OTHER);
      refused(await creating(one, { ...request, migrations: [change, { migration: { ...expiry.migration, content: JSON.stringify([changeSet('Price', APRIL, file.name)]) }, files: [file] }] }), RefusalReason.OTHER);
      refused(await creating(one, { ...request, migrations: [change, { ...expiry, files: [...expiry.files, { name: 'summer-prices-expiry.park.csv', content: file.content }] }] }), RefusalReason.OTHER);
      refused(await creating(one, { ...request, migrations: [{ ...change, files: [...change.files, ...expiry.files] }, { ...expiry, files: [] }] }), RefusalReason.OTHER);
      assert.deepEqual(await drafts(), []);
    },
  },
];

export function missingExtras(each: Case, fixture: Fixture): FixtureExtra[] {
  return (each.extras ?? []).filter((extra) => typeof fixture[extra] !== 'function');
}

export async function unmetNeeds(each: Case, fixture: Fixture): Promise<Need[]> {
  if (each.needs.length === 0) return [];
  await fixture.reset();
  const { mergesOnApproval } = await fixture.driver.capabilities();
  const held: Record<Need['server'], Access[][]> = { first: [], second: [] };
  for (const user of ['one', 'two'] as const) {
    const session = await fixture.signIn(user);
    held.first.push(await fixture.driver.access({ session, server: fixture.servers.first }));
    held.second.push(await fixture.driver.access({ session, server: fixture.servers.second }));
  }
  return each.needs.filter((need) => !(mergesOnApproval && merges.includes(need.access)) && !held[need.server].every((list) => list.includes(need.access)));
}

export function casesFor(capabilities: Capabilities): Case[] {
  return cases.filter((each) => each.applies(capabilities));
}
