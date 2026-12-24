import assert from 'node:assert/strict';
import semver from 'semver';
import { isCompatible } from './compatibility.js';
import type { Access, Arrival, Capabilities, Case, Change, Draft, Fixture, FixtureUser, Need, Page, PageRequest, Refusal, RefusalReason, Release, Result, User } from './index.js';
import { interfaceVersion } from './version.js';

const signInMethods = ['password', 'device', 'redirect'];
const draftActions: Access[] = ['PROPOSE_DRAFT', 'APPROVE_DRAFT', 'WITHDRAW_DRAFT'];
const releaseActions: Access[] = ['PROPOSE_RELEASE', 'APPROVE_RELEASE', 'WITHDRAW_RELEASE'];
const actions: Access[] = [...draftActions, ...releaseActions];
const accesses: Access[] = ['READ_CHANGES', 'READ_DRAFTS', ...actions];

const readDrafts: Need = { server: 'first', access: 'READ_DRAFTS' };
const proposeDraft: Need = { server: 'first', access: 'PROPOSE_DRAFT' };
const approveDraft: Need = { server: 'first', access: 'APPROVE_DRAFT' };
const withdrawDraft: Need = { server: 'first', access: 'WITHDRAW_DRAFT' };
const proposeRelease: Need = { server: 'second', access: 'PROPOSE_RELEASE' };
const approveRelease: Need = { server: 'second', access: 'APPROVE_RELEASE' };
const withdrawRelease: Need = { server: 'second', access: 'WITHDRAW_RELEASE' };

function always() {
  return true;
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
  if (!result.ok) assert.notEqual(result.refusal.reason, 'notPermitted', `Expected a user with ${access} not to be refused as not permitted: ${result.refusal.message}`);
}

function isLink(link: string | undefined) {
  if (link === undefined) return;
  assert.doesNotThrow(() => new URL(link), `Expected ${link} to be an absolute URL`);
}

function isDate(date: string | undefined) {
  if (date === undefined) assert.fail('Expected a date and time');
  assert.ok(!Number.isNaN(Date.parse(date)), `Expected ${date} to be an ISO 8601 date and time`);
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
  assert.equal(actual.changesOtherThanMigrations, expected.changesOtherThanMigrations);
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
  let total: number | undefined;
  let more = true;
  while (more) {
    const page = accepted(await read({ number, size }));
    assert.ok(page.items.length <= size, `Expected at most ${size} items in a page but was given ${page.items.length}`);
    assert.ok(Number.isInteger(page.total) && page.total >= 0, `Expected the total to be a whole number but was given ${page.total}`);
    if (total !== undefined) assert.equal(page.total, total);
    total = page.total;
    items.push(...page.items);
    number += 1;
    more = page.items.length > 0 && items.length < total;
  }
  assert.equal(items.length, total);
  return items;
}

async function pagesOf(expected: string[], read: (page: PageRequest) => Promise<Page<{ id: string }>>) {
  const pages = [await read({ number: 1, size: 2 }), await read({ number: 2, size: 2 }), await read({ number: 3, size: 2 }), await read({ number: 1, size: 3 }), await read({ number: 1, size: 5 })];
  assert.deepEqual(
    pages.map((page) => ids(page.items)),
    [expected.slice(0, 2), expected.slice(2), [], expected, expected],
  );
  assert.deepEqual(
    pages.map((page) => page.total),
    [3, 3, 3, 3, 3],
  );
}

function isAccess(list: Access[]) {
  assert.ok(Array.isArray(list), 'Expected access to be a list');
  for (const each of list) assert.ok(accesses.includes(each), `Expected ${each} to be one of ${accesses.join(', ')}`);
  assert.deepEqual([...new Set(list)], list);
}

function arrival(author: FixtureUser, name: string, extra: Partial<Arrival> = {}): Arrival {
  return { author, title: `Title of ${name}`, comment: `Comment on ${name}`, migrations: [{ namespace: 'default', level: Number.parseInt(name, 10), name: `${name}.yaml` }], changesOtherThanMigrations: false, ...extra };
}

async function start(fixture: Fixture) {
  await fixture.reset();
  const { driver, servers } = fixture;
  const one = await fixture.signIn('one');
  const two = await fixture.signIn('two');
  const userOne = accepted(await driver.whoAmI({ session: one }));
  const userTwo = accepted(await driver.whoAmI({ session: two }));
  const drafts = (session: string | undefined = one) => everything((page) => driver.listDrafts({ session, server: servers.first, page }));
  const changes = (server: string, listing: 'available' | 'present', session: string | undefined = one) => everything((page) => driver.listChanges({ session, server, listing, page }));
  const releases = (session: string | undefined = one) => everything((page) => driver.listReleases({ session, server: servers.second, page }));
  return { driver, first: servers.first, second: servers.second, one, two, userOne, userTwo, drafts, changes, releases };
}

async function threeChanges(fixture: Fixture) {
  const oldest = await fixture.changeArrives(arrival('one', '001-oldest'));
  const middle = await fixture.changeArrives(arrival('two', '002-middle'));
  const newest = await fixture.changeArrives(arrival('one', '003-newest'));
  return { oldest, middle, newest };
}

function mayApprove(item: Draft | Release, expected: boolean) {
  if (item.hints?.mayApprove === undefined) return;
  assert.equal(item.hints.mayApprove, expected);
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
    name: 'The driver gives its name and its sign-in method',
    applies: always,
    needs: [],
    async run(fixture) {
      const capabilities = await fixture.driver.capabilities();
      assert.equal(typeof capabilities.name, 'string');
      assert.notEqual(capabilities.name.trim(), '');
      assert.ok(signInMethods.includes(capabilities.signIn), `Expected the sign-in method to be one of ${signInMethods.join(', ')}`);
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
      refused(await driver.whoAmI({}), 'notSignedIn');
      refused(await driver.whoAmI({ session: 'a session the driver never issued' }), 'notSignedIn');
    },
  },
  {
    name: 'Signing out ends one session and leaves the others',
    applies: always,
    needs: [],
    async run(fixture) {
      const { driver, one, two, userTwo } = await start(fixture);
      await driver.signOut({ session: one });
      refused(await driver.whoAmI({ session: one }), 'notSignedIn');
      isUser(accepted(await driver.whoAmI({ session: two })), userTwo);
      await driver.signOut({ session: one });
    },
  },
  {
    name: 'A user name and password sign a user in',
    applies: (capabilities) => capabilities.signIn === 'password',
    needs: [],
    async run(fixture) {
      const { driver, userOne } = await start(fixture);
      assert.ok(fixture.password, 'A fixture for a driver that signs in with a password must supply password()');
      const step = accepted(await driver.signIn({ method: 'password', ...fixture.password('one') }));
      if (step.status !== 'signedIn') assert.fail(`Expected to be signed in but the status was ${step.status}`);
      isUser(step.user, userOne);
      isUser(accepted(await driver.whoAmI({ session: step.session })), userOne);
    },
  },
  {
    name: 'A wrong password is refused',
    applies: (capabilities) => capabilities.signIn === 'password',
    needs: [],
    async run(fixture) {
      const { driver } = await start(fixture);
      assert.ok(fixture.password, 'A fixture for a driver that signs in with a password must supply password()');
      const { userName, password } = fixture.password('one');
      refused(await driver.signIn({ method: 'password', userName, password: `not ${password}` }), 'credentialsRejected');
    },
  },
  {
    name: 'A device sign-in starts with a code and a link, and waits',
    applies: (capabilities) => capabilities.signIn === 'device',
    needs: [],
    async run(fixture) {
      const { driver } = await start(fixture);
      const step = accepted(await driver.signIn({ method: 'device' }));
      if (step.status !== 'awaitingCode') assert.fail(`Expected to be awaiting a code but the status was ${step.status}`);
      assert.notEqual(step.attempt, '');
      assert.notEqual(step.code, '');
      assert.doesNotThrow(() => new URL(step.link));
      isDate(step.expiresAt);
      assert.ok(step.retryAfterSeconds > 0);
      const next = accepted(await driver.continueSignIn({ attempt: step.attempt }));
      if (next.status !== 'awaitingCode') assert.fail(`Expected to be awaiting a code still but the status was ${next.status}`);
      assert.equal(next.attempt, step.attempt);
    },
  },
  {
    name: 'A redirect sign-in starts with a link to follow',
    applies: (capabilities) => capabilities.signIn === 'redirect',
    needs: [],
    async run(fixture) {
      const { driver } = await start(fixture);
      const step = accepted(await driver.signIn({ method: 'redirect', returnTo: 'https://filby.example.com/signed-in' }));
      if (step.status !== 'awaitingReturn') assert.fail(`Expected to be awaiting a return but the status was ${step.status}`);
      assert.notEqual(step.attempt, '');
      assert.doesNotThrow(() => new URL(step.link));
    },
  },
  {
    name: 'A sign-in that was never started cannot be continued',
    applies: (capabilities) => capabilities.signIn !== 'password',
    needs: [],
    async run(fixture) {
      const { driver } = await start(fixture);
      refused(await driver.continueSignIn({ attempt: 'an attempt the driver never started' }), 'notFound');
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
        assert.ok(onFirst.includes('READ_CHANGES'), 'Expected a fixture user to have READ_CHANGES on the first server');
        assert.ok(onSecond.includes('READ_CHANGES'), 'Expected a fixture user to have READ_CHANGES on the second server');
      }
    },
  },
  {
    name: 'Access without a signed-in user never includes proposing, approving or withdrawing',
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

      if ((await driver.access({ server: first })).includes('READ_CHANGES')) {
        assert.deepEqual(ids(accepted(await driver.listChanges({ server: first, listing: 'present', page })).items), [newer, older]);
        assert.equal(accepted(await driver.getOrigin({ server: first, namespace: 'default', level: 2 })).migration.level, 2);
      } else {
        refused(await driver.listChanges({ server: first, listing: 'present', page }), 'notSignedIn');
        refused(await driver.getOrigin({ server: first, namespace: 'default', level: 2 }), 'notSignedIn');
      }

      if ((await driver.access({ server: second })).includes('READ_CHANGES')) {
        assert.deepEqual(ids(accepted(await driver.listChanges({ server: second, listing: 'available', page })).items), [newer, older]);
        assert.deepEqual(accepted(await driver.listChanges({ server: second, listing: 'present', page })).items, []);
        assert.deepEqual(accepted(await driver.listReleases({ server: second, page })).items, []);
      } else {
        refused(await driver.listChanges({ server: second, listing: 'available', page }), 'notSignedIn');
        refused(await driver.listChanges({ server: second, listing: 'present', page }), 'notSignedIn');
        refused(await driver.listReleases({ server: second, page }), 'notSignedIn');
      }

      refused(await driver.waiting({ server: first }), 'notSignedIn');
      refused(await driver.waiting({ server: second }), 'notSignedIn');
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
      if ((await driver.access({ server: first })).includes('READ_DRAFTS')) {
        assert.deepEqual(ids(accepted(await driver.listDrafts({ server: first, page })).items), [draft]);
        assert.equal(accepted(await driver.getDraft({ server: first, draft })).id, draft);
      } else {
        refused(await driver.listDrafts({ server: first, page }), 'notSignedIn');
        refused(await driver.getDraft({ server: first, draft }), 'notSignedIn');
      }
    },
  },
  {
    name: 'No draft is proposed, approved or withdrawn without a signed-in user',
    applies: always,
    needs: [readDrafts, proposeDraft],
    async run(fixture) {
      const { driver, first, one, drafts } = await start(fixture);
      const waiting = await fixture.draftArrives(arrival('one', '001-waiting'));
      const proposed = await fixture.draftArrives(arrival('one', '002-proposed'));
      accepted(await driver.proposeDraft({ session: one, server: first, draft: proposed }));
      refused(await driver.proposeDraft({ server: first, draft: waiting }), 'notSignedIn');
      refused(await driver.approveDraft({ server: first, draft: proposed }), 'notSignedIn');
      refused(await driver.withdrawDraft({ server: first, draft: proposed }), 'notSignedIn');
      assert.deepEqual(
        (await drafts()).map((draft) => draft.state),
        ['proposed', 'draft'],
      );
    },
  },
  {
    name: 'No release is proposed, approved or withdrawn without a signed-in user',
    applies: always,
    needs: [proposeRelease],
    async run(fixture) {
      const { driver, second, one, releases } = await start(fixture);
      const change = await fixture.changeArrives(arrival('one', '001-change'));
      refused(await driver.proposeRelease({ server: second, upTo: change }), 'notSignedIn');
      assert.deepEqual(await releases(), []);
      const release = accepted(await driver.proposeRelease({ session: one, server: second, upTo: change }));
      refused(await driver.approveRelease({ server: second, release: release.id }), 'notSignedIn');
      refused(await driver.withdrawRelease({ server: second, release: release.id }), 'notSignedIn');
      assert.deepEqual(
        (await releases()).map((each) => each.state),
        ['proposed'],
      );
    },
  },
  {
    name: 'An operation that access gives a user is never refused as not permitted',
    applies: always,
    needs: [],
    async run(fixture) {
      const { driver, first, second, two } = await start(fixture);
      const onFirst = await driver.access({ session: two, server: first });
      const onSecond = await driver.access({ session: two, server: second });

      if (draftActions.some((each) => onFirst.includes(each))) {
        const draft = await fixture.draftArrives(arrival('one', '001-draft'));
        if (onFirst.includes('PROPOSE_DRAFT')) permitted(await driver.proposeDraft({ session: two, server: first, draft }), 'PROPOSE_DRAFT');
        if (onFirst.includes('WITHDRAW_DRAFT')) permitted(await driver.withdrawDraft({ session: two, server: first, draft }), 'WITHDRAW_DRAFT');
        if (onFirst.includes('APPROVE_DRAFT')) permitted(await driver.approveDraft({ session: two, server: first, draft }), 'APPROVE_DRAFT');
      }

      if (releaseActions.some((each) => onSecond.includes(each))) {
        const change = await fixture.changeArrives(arrival('one', '002-change'));
        const proposed = onSecond.includes('PROPOSE_RELEASE') ? await driver.proposeRelease({ session: two, server: second, upTo: change }) : undefined;
        if (proposed) permitted(proposed, 'PROPOSE_RELEASE');
        const release = proposed?.ok ? proposed.value.id : 'a release the driver never held';
        if (onSecond.includes('WITHDRAW_RELEASE')) permitted(await driver.withdrawRelease({ session: two, server: second, release }), 'WITHDRAW_RELEASE');
        if (onSecond.includes('APPROVE_RELEASE')) permitted(await driver.approveRelease({ session: two, server: second, release }), 'APPROVE_RELEASE');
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
        changesOtherThanMigrations: true,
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
        assert.equal(draft.state, 'draft');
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
      const expected = arrival('one', 'code', { migrations: [], changesOtherThanMigrations: true });
      const id = await fixture.draftArrives(expected);
      const draft = only(await drafts());
      assert.equal(draft.id, id);
      describes(draft, expected);
    },
  },
  {
    name: 'Changes are read a page at a time, by page number, with a total',
    applies: always,
    needs: [],
    async run(fixture) {
      const { driver, first, one } = await start(fixture);
      const expected = [await fixture.changeArrives(arrival('one', '001-a')), await fixture.changeArrives(arrival('one', '002-b')), await fixture.changeArrives(arrival('one', '003-c'))].reverse();
      await pagesOf(expected, async (page) => accepted(await driver.listChanges({ session: one, server: first, listing: 'present', page })));
    },
  },
  {
    name: 'Drafts are read a page at a time, by page number, with a total',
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
      refused(await driver.getDraft({ session: one, server: first, draft: 'a draft the driver never held' }), 'notFound');
    },
  },
  {
    name: 'A change that arrives on the first server is available to the second',
    applies: always,
    needs: [],
    async run(fixture) {
      const { first, second, userTwo, changes, releases } = await start(fixture);
      const expected = arrival('two', '001-change', { changesOtherThanMigrations: true });
      const id = await fixture.changeArrives(expected);
      for (const listed of [await changes(first, 'present'), await changes(second, 'available')]) {
        assert.deepEqual(ids(listed), [id]);
        const change = only(listed);
        describes(change, expected);
        isUser(change.author, userTwo);
        isDate(change.since);
      }
      assert.deepEqual(await changes(first, 'available'), []);
      assert.deepEqual(await changes(second, 'present'), []);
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
      assert.deepEqual(ids(await changes(first, 'present')), [newest, middle, oldest]);
      assert.deepEqual(ids(await changes(second, 'available')), [newest, middle, oldest]);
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
      refused(await driver.getOrigin({ session: one, server: first, namespace: 'default', level: 999 }), 'notFound');
    },
  },
  {
    name: 'The origin of a migration from an approved draft names who authored and who approved it',
    applies: always,
    needs: [readDrafts, proposeDraft, approveDraft],
    async run(fixture) {
      const { driver, first, one, two, userOne, userTwo } = await start(fixture);
      const draft = await fixture.draftArrives(arrival('one', '001-approved'));
      accepted(await driver.proposeDraft({ session: two, server: first, draft }));
      accepted(await driver.approveDraft({ session: two, server: first, draft }));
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
      const [newer, older, ...rest] = await changes(first, 'present');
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

      refused(await driver.getOrigin({ session: one, server: first, namespace: 'a namespace the driver never held', level: 1 }), 'notFound');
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
        assert.equal(draft.state, 'proposed');
        isUser(draft.author, userOne);
        isUser(draft.proposer, userTwo);
        isDate(draft.proposedAt);
      }
      refused(await driver.proposeDraft({ session: two, server: first, draft: id }), 'wrongState');
    },
  },
  {
    name: "A user who proposes someone else's draft can approve it",
    applies: always,
    needs: [readDrafts, proposeDraft, approveDraft],
    async run(fixture) {
      const { driver, first, second, one, two, userOne, userTwo, drafts, changes } = await start(fixture);
      const expected = arrival('one', '001-draft');
      const id = await fixture.draftArrives(expected);
      accepted(await driver.proposeDraft({ session: two, server: first, draft: id }));
      const change = accepted(await driver.approveDraft({ session: two, server: first, draft: id }));
      describes(change, expected);
      isUser(change.author, userOne);
      isUser(change.approver, userTwo);
      isDate(change.since);
      assert.deepEqual(await drafts(), []);
      refused(await driver.getDraft({ session: one, server: first, draft: id }), 'notFound');
      assert.deepEqual(await changes(first, 'present'), [change]);
      assert.deepEqual(ids(await changes(second, 'available')), [change.id]);
    },
  },
  {
    name: 'The author of a draft cannot approve it, whoever proposed it',
    applies: always,
    needs: [readDrafts, proposeDraft, approveDraft],
    async run(fixture) {
      const { driver, first, one, two, drafts, changes } = await start(fixture);
      const own = await fixture.draftArrives(arrival('one', '001-proposed-by-author'));
      const other = await fixture.draftArrives(arrival('one', '002-proposed-by-other'));
      accepted(await driver.proposeDraft({ session: one, server: first, draft: own }));
      accepted(await driver.proposeDraft({ session: two, server: first, draft: other }));
      refused(await driver.approveDraft({ session: one, server: first, draft: own }), 'authorCannotApprove');
      refused(await driver.approveDraft({ session: one, server: first, draft: other }), 'authorCannotApprove');
      assert.deepEqual(
        (await drafts()).map((draft) => draft.state),
        ['proposed', 'proposed'],
      );
      assert.deepEqual(await changes(first, 'present'), []);
      accepted(await driver.approveDraft({ session: two, server: first, draft: own }));
      accepted(await driver.approveDraft({ session: two, server: first, draft: other }));
    },
  },
  {
    name: 'A draft that has not been proposed cannot be approved or withdrawn',
    applies: always,
    needs: [readDrafts, approveDraft, withdrawDraft],
    async run(fixture) {
      const { driver, first, two, drafts } = await start(fixture);
      const id = await fixture.draftArrives(arrival('one', '001-draft'));
      refused(await driver.approveDraft({ session: two, server: first, draft: id }), 'wrongState');
      refused(await driver.withdrawDraft({ session: two, server: first, draft: id }), 'wrongState');
      assert.deepEqual(
        (await drafts()).map((draft) => draft.state),
        ['draft'],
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
        assert.equal(draft.state, 'draft');
        assert.equal(draft.proposer, undefined);
        assert.equal(draft.proposedAt, undefined);
        isUser(draft.author, userOne);
      }
      refused(await driver.approveDraft({ session: two, server: first, draft: id }), 'wrongState');
      assert.equal(accepted(await driver.proposeDraft({ session: one, server: first, draft: id })).state, 'proposed');
    },
  },
  {
    name: 'A hint about approving a draft agrees with who authored it',
    applies: always,
    needs: [readDrafts, proposeDraft],
    async run(fixture) {
      const { driver, first, one, two, drafts } = await start(fixture);
      const id = await fixture.draftArrives(arrival('one', '001-draft'));
      accepted(await driver.proposeDraft({ session: two, server: first, draft: id }));
      mayApprove(only(await drafts(one)), false);
      mayApprove(only(await drafts(two)), true);
      mayApprove(accepted(await driver.getDraft({ session: one, server: first, draft: id })), false);
      mayApprove(accepted(await driver.getDraft({ session: two, server: first, draft: id })), true);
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
      assert.equal(release.state, 'proposed');
      assert.deepEqual(ids(release.changes), [middle, oldest]);
      isUser(release.proposer, userOne);
      isDate(release.proposedAt);
      isLink(release.link);
      assert.equal(release.approver, undefined);
      assert.equal(release.approvedAt, undefined);
      assert.deepEqual((await releases()).map(plain), [plain(release)]);
      assert.deepEqual(ids(await changes(second, 'available')), [newest, middle, oldest]);
      assert.deepEqual(await changes(second, 'present'), []);
    },
  },
  {
    name: 'A release carries only the changes the server lacks',
    applies: always,
    needs: [proposeRelease, approveRelease],
    async run(fixture) {
      const { driver, second, one, two } = await start(fixture);
      const { oldest, middle, newest } = await threeChanges(fixture);
      const earlier = accepted(await driver.proposeRelease({ session: one, server: second, upTo: oldest }));
      accepted(await driver.approveRelease({ session: two, server: second, release: earlier.id }));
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
      refused(await driver.proposeRelease({ session: one, server: second, upTo: newest }), 'proposalOpen');
      refused(await driver.proposeRelease({ session: two, server: second, upTo: newest }), 'proposalOpen');
      assert.deepEqual((await releases()).map(plain), [plain(release)]);
    },
  },
  {
    name: 'The user who proposes a release cannot approve it',
    applies: always,
    needs: [proposeRelease, approveRelease],
    async run(fixture) {
      const { driver, second, one, changes, releases } = await start(fixture);
      const { newest } = await threeChanges(fixture);
      const release = accepted(await driver.proposeRelease({ session: one, server: second, upTo: newest }));
      refused(await driver.approveRelease({ session: one, server: second, release: release.id }), 'authorCannotApprove');
      assert.deepEqual((await releases()).map(plain), [plain(release)]);
      assert.deepEqual(await changes(second, 'present'), []);
    },
  },
  {
    name: 'Another user can approve a proposed release, and its changes are then on the server',
    applies: always,
    needs: [proposeRelease, approveRelease, withdrawRelease],
    async run(fixture) {
      const { driver, second, one, two, userOne, userTwo, changes, releases } = await start(fixture);
      const { oldest, middle, newest } = await threeChanges(fixture);
      const proposed = accepted(await driver.proposeRelease({ session: one, server: second, upTo: middle }));
      const approved = accepted(await driver.approveRelease({ session: two, server: second, release: proposed.id }));
      assert.equal(approved.id, proposed.id);
      assert.equal(approved.state, 'approved');
      assert.deepEqual(ids(approved.changes), [middle, oldest]);
      isUser(approved.proposer, userOne);
      isUser(approved.approver, userTwo);
      isDate(approved.approvedAt);
      assert.deepEqual((await releases()).map(plain), [plain(approved)]);
      assert.deepEqual(ids(await changes(second, 'present')), [middle, oldest]);
      assert.deepEqual(ids(await changes(second, 'available')), [newest]);
      refused(await driver.approveRelease({ session: two, server: second, release: proposed.id }), 'wrongState');
      refused(await driver.withdrawRelease({ session: one, server: second, release: proposed.id }), 'wrongState');
      const next = accepted(await driver.proposeRelease({ session: two, server: second, upTo: newest }));
      assert.deepEqual(ids(await releases()), [next.id, approved.id]);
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
      assert.equal(withdrawn.state, 'withdrawn');
      assert.equal(withdrawn.approver, undefined);
      assert.deepEqual(await changes(second, 'present'), []);
      assert.deepEqual(ids(await changes(second, 'available')), [newest, middle, oldest]);
      refused(await driver.approveRelease({ session: two, server: second, release: proposed.id }), 'wrongState');
      refused(await driver.withdrawRelease({ session: one, server: second, release: proposed.id }), 'wrongState');
      const next = accepted(await driver.proposeRelease({ session: two, server: second, upTo: newest }));
      assert.deepEqual(ids(next.changes), [newest, middle, oldest]);
      assert.deepEqual(
        (await releases()).map((release) => [release.id, release.state]),
        [
          [next.id, 'proposed'],
          [proposed.id, 'withdrawn'],
        ],
      );
    },
  },
  {
    name: 'Releases can be listed by state',
    applies: always,
    needs: [proposeRelease, approveRelease, withdrawRelease],
    async run(fixture) {
      const { driver, second, one, two } = await start(fixture);
      const { oldest, middle, newest } = await threeChanges(fixture);
      const approved = accepted(await driver.proposeRelease({ session: one, server: second, upTo: oldest }));
      accepted(await driver.approveRelease({ session: two, server: second, release: approved.id }));
      const withdrawn = accepted(await driver.proposeRelease({ session: one, server: second, upTo: middle }));
      accepted(await driver.withdrawRelease({ session: one, server: second, release: withdrawn.id }));
      const proposed = accepted(await driver.proposeRelease({ session: one, server: second, upTo: newest }));
      const listed = (state: Release['state']) => everything((page) => driver.listReleases({ session: one, server: second, state, page }));
      assert.deepEqual(ids(await listed('approved')), [approved.id]);
      assert.deepEqual(ids(await listed('withdrawn')), [withdrawn.id]);
      assert.deepEqual(ids(await listed('proposed')), [proposed.id]);
    },
  },
  {
    name: 'Only an available change can be chosen for a release',
    applies: always,
    needs: [proposeRelease, approveRelease, withdrawRelease],
    async run(fixture) {
      const { driver, first, second, one, two, releases } = await start(fixture);
      const { oldest, newest } = await threeChanges(fixture);
      refused(await driver.proposeRelease({ session: one, server: second, upTo: 'a change the driver never held' }), 'notFound');
      refused(await driver.proposeRelease({ session: one, server: first, upTo: newest }));
      const release = accepted(await driver.proposeRelease({ session: one, server: second, upTo: oldest }));
      accepted(await driver.approveRelease({ session: two, server: second, release: release.id }));
      refused(await driver.proposeRelease({ session: one, server: second, upTo: oldest }), 'notFound');
      assert.deepEqual(ids(await releases()), [release.id]);
      refused(await driver.approveRelease({ session: two, server: second, release: 'a release the driver never held' }), 'notFound');
      refused(await driver.withdrawRelease({ session: two, server: second, release: 'a release the driver never held' }), 'notFound');
    },
  },
  {
    name: 'A hint about approving a release agrees with who proposed it',
    applies: always,
    needs: [proposeRelease],
    async run(fixture) {
      const { driver, second, one, two, releases } = await start(fixture);
      const { newest } = await threeChanges(fixture);
      accepted(await driver.proposeRelease({ session: one, server: second, upTo: newest }));
      mayApprove(only(await releases(one)), false);
      mayApprove(only(await releases(two)), true);
    },
  },
  {
    name: 'Nothing waits for anyone on a server with no drafts and no available changes',
    applies: always,
    needs: [],
    async run(fixture) {
      const { driver, first, second, one } = await start(fixture);
      assert.deepEqual(accepted(await driver.waiting({ session: one, server: first })), { toPropose: false, toApprove: false });
      assert.deepEqual(accepted(await driver.waiting({ session: one, server: second })), { toPropose: false, toApprove: false });
    },
  },
  {
    name: 'A draft waits to be proposed, then to be approved by a user who did not author it',
    applies: always,
    needs: [readDrafts, proposeDraft, approveDraft],
    async run(fixture) {
      const { driver, first, one, two } = await start(fixture);
      const waiting = async (session: string) => accepted(await driver.waiting({ session, server: first }));
      const id = await fixture.draftArrives(arrival('one', '001-draft'));
      assert.deepEqual(await waiting(one), { toPropose: true, toApprove: false });
      assert.deepEqual(await waiting(two), { toPropose: true, toApprove: false });
      accepted(await driver.proposeDraft({ session: one, server: first, draft: id }));
      assert.deepEqual(await waiting(one), { toPropose: false, toApprove: false });
      assert.deepEqual(await waiting(two), { toPropose: false, toApprove: true });
      accepted(await driver.approveDraft({ session: two, server: first, draft: id }));
      assert.deepEqual(await waiting(one), { toPropose: false, toApprove: false });
      assert.deepEqual(await waiting(two), { toPropose: false, toApprove: false });
    },
  },
  {
    name: 'An available change waits to be proposed, then to be approved by a user who did not propose it',
    applies: always,
    needs: [proposeRelease, approveRelease],
    async run(fixture) {
      const { driver, first, second, one, two } = await start(fixture);
      const waiting = async (session: string) => accepted(await driver.waiting({ session, server: second }));
      const { newest } = await threeChanges(fixture);
      assert.deepEqual(await waiting(one), { toPropose: true, toApprove: false });
      assert.deepEqual(await waiting(two), { toPropose: true, toApprove: false });
      assert.deepEqual(accepted(await driver.waiting({ session: one, server: first })), { toPropose: false, toApprove: false });
      const release = accepted(await driver.proposeRelease({ session: one, server: second, upTo: newest }));
      assert.deepEqual(await waiting(one), { toPropose: false, toApprove: false });
      assert.deepEqual(await waiting(two), { toPropose: false, toApprove: true });
      accepted(await driver.approveRelease({ session: two, server: second, release: release.id }));
      assert.deepEqual(await waiting(one), { toPropose: false, toApprove: false });
      assert.deepEqual(await waiting(two), { toPropose: false, toApprove: false });
    },
  },
];

export async function unmetNeeds(each: Case, fixture: Fixture): Promise<Need[]> {
  if (each.needs.length === 0) return [];
  await fixture.reset();
  const held: Record<Need['server'], Access[][]> = { first: [], second: [] };
  for (const user of ['one', 'two'] as const) {
    const session = await fixture.signIn(user);
    held.first.push(await fixture.driver.access({ session, server: fixture.servers.first }));
    held.second.push(await fixture.driver.access({ session, server: fixture.servers.second }));
  }
  return each.needs.filter((need) => !held[need.server].every((list) => list.includes(need.access)));
}

export function casesFor(capabilities: Capabilities): Case[] {
  return cases.filter((each) => each.applies(capabilities));
}
