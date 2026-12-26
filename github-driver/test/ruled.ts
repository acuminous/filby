import assert from 'node:assert/strict';
import type { Change, Draft, Driver, DriverServer, Release, Result, User } from '@filby/driver-interface';
import { Access, ChangeListing, DraftState, RefusalReason, ReleaseState, SignInMethod, SignInStatus } from '@filby/driver-interface';
import { createDriver } from '../src/index.js';
import type { LiveGitHub } from './live.js';
import { createLiveGitHub } from './live.js';
import { accepted, ids, refused } from './support.js';
import type { Live, Person, Transport } from './tape.js';
import { CLIENT_ID, REPOSITORY, record, replay } from './tape.js';

export type World = {
  driver: Driver;
  one: string;
  two: string;
  userOne: User;
  userTwo: User;
  site: string;
  signIn(): Promise<void>;
  arrives(make: (github: LiveGitHub, prefix: string) => Promise<string>): Promise<string>;
  unrecorded(): string[];
  finish(keep?: boolean): Promise<void>;
};

type Step = { name: string; run(world: World): Promise<void> };

const NAME = 'The branches that a ruleset protects';
const servers: DriverServer[] = [
  { id: 'first', name: 'First', source: { branch: 'development' } },
  { id: 'second', name: 'Second', source: { branch: 'staging' }, upstream: 'first' },
];
const derick: User = { id: '12345', name: 'Derick Example', link: 'https://github.com/derick-example' };
const alan: User = { id: '23456', name: 'Alan Example', link: 'https://github.com/alan-example' };
const whole = { number: 1, size: 100 };
const held: { level: number; a: string; b: string; c: string; seeded: Change[]; change?: Change; withdrawn?: Release; squashed?: Release; merged?: Release } = { level: 0, a: '', b: '', c: '', seeded: [] };

function verify(check: () => void) {
  check();
}

function file(level: number, name: string): string {
  return `migrations/${String(level).padStart(4, '0')}.${name}.yaml`;
}

function drafted(result: Result<Change | Draft>): Draft {
  const value = accepted(result);
  if (!('state' in value)) assert.fail('Expected a draft and was given a change');
  return value;
}

async function every<Item>(read: (page: { number: number; size: number }) => Promise<Result<{ items: Item[]; more: boolean }>>): Promise<Item[]> {
  const found: Item[] = [];
  for (let number = 1; ; number += 1) {
    const { items, more } = accepted(await read({ ...whole, number }));
    found.push(...items);
    if (!more) return found;
  }
}

function changes({ driver, one }: World, server: string, listing: ChangeListing): Promise<Change[]> {
  return every((page) => driver.listChanges({ session: one, server, listing, page }));
}

function numberIn(title: string): string {
  return title.match(/ \(#(\d+)\)$/)?.[1] ?? assert.fail(`Expected ${title} to end with the number of a pull request`);
}

function newestFirst(items: Change[]) {
  const times = items.map(({ since }) => Date.parse(since));
  assert.deepEqual(
    times,
    times.toSorted((a, b) => b - a),
  );
}

function userOf({ login, id }: { login: string; id: number }): User {
  return { id: String(id), name: login, link: `https://github.com/${login}` };
}

export const ruledTape = new URL('../../test/recordings/ruled.json', import.meta.url);

export function createWorld(live?: Live): World {
  const tape: Transport = live ? record(ruledTape.pathname, NAME, live) : replay(ruledTape.pathname, NAME);
  const github = live && createLiveGitHub(live);
  const prefix = live ? `rec-${live.run}-ruled-` : 'rec-ruled-';
  const driver = createDriver({ repository: live?.repository ?? REPOSITORY, clientId: CLIENT_ID }, servers, live ? {} : { now: () => tape.recordedAt });
  const sessions: Partial<Record<Person, string>> = {};

  async function signIn(person: Person): Promise<string> {
    const started = accepted(await driver.signIn({ method: SignInMethod.DEVICE }));
    if (started.status !== SignInStatus.AWAITING_CODE) assert.fail('Expected a code to enter');
    tape.expect(person);
    const finished = accepted(await driver.continueSignIn({ attempt: started.attempt }));
    if (finished.status !== SignInStatus.SIGNED_IN) assert.fail(`Expected ${person} to be signed in`);
    sessions[person] = finished.session;
    return finished.session;
  }

  return {
    driver,
    get one() {
      return sessions.one ?? assert.fail('Nobody has signed in');
    },
    get two() {
      return sessions.two ?? assert.fail('Nobody has signed in');
    },
    async signIn() {
      await signIn('one');
      await signIn('two');
    },
    userOne: userOf(live?.people.one ?? { login: 'user-1', id: 1001 }),
    userTwo: userOf(live?.people.two ?? { login: 'user-2', id: 1002 }),
    site: `https://github.com/${live?.repository ?? REPOSITORY}`,
    arrives(make) {
      tape.mark();
      return tape.returns(async () => {
        if (!github) throw new Error('A replay holds what arrived');
        return make(github, prefix);
      });
    },
    unrecorded: () => tape.unrecorded(),
    async finish(keep) {
      if (github) {
        for (const number of await github.opened(prefix)) await github.close(number);
        for (const each of [...(await github.branches(prefix)), ...(await github.branches('filby-release-staging-'))]) await github.remove(each);
      }
      await tape.finish(keep);
    },
  };
}

export const steps: Step[] = [
  {
    name: 'signs each user in as the account GitHub names, with every action that write access gives',
    async run(world) {
      const { driver } = world;
      await world.signIn();
      const users = [accepted(await driver.whoAmI({ session: world.one })), accepted(await driver.whoAmI({ session: world.two }))];
      const access = [await driver.access({ session: world.one, server: 'first' }), await driver.access({ session: world.two, server: 'second' })];
      verify(() => {
        assert.deepEqual(users, [world.userOne, world.userTwo]);
        assert.deepEqual(access, [
          [Access.READ_CHANGES, Access.READ_DRAFTS, Access.PROPOSE_DRAFT, Access.APPROVE_DRAFT, Access.MERGE_DRAFT, Access.WITHDRAW_DRAFT],
          [Access.READ_CHANGES, Access.PROPOSE_RELEASE, Access.APPROVE_RELEASE, Access.MERGE_RELEASE, Access.WITHDRAW_RELEASE],
        ]);
      });
    },
  },
  {
    name: 'reads the first branch as changes, whether pushed, squashed with trailers or squashed by GitHub',
    async run(world) {
      const items = await changes(world, 'first', ChangeListing.PRESENT);
      const at = items.findIndex(({ title }) => title === 'Parks');
      held.seeded = items.slice(Math.max(at - 2, 0));
      const [lodges, version, parks, ...pushed] = held.seeded as [Change, Change, Change, ...Change[]];
      verify(() => {
        assert.ok(at >= 2, 'Expected the changes that npm run seed adds to be on the first branch');
        assert.ok(pushed.length > 0);
        const address = `${world.userTwo.id}+${world.userTwo.name}@users.noreply.github.com`;
        assert.deepEqual(
          [lodges, version, parks].map(({ title, comment, changeTypes, link, author, approver }) => ({ title, comment, changeTypes, link, author, approver })),
          [
            { title: `Lodges (#${numberIn(lodges.title)})`, comment: `* Add the lodges\n\n* Price the lodges\n\n* Name the lodges\n\n---------\n\nCo-authored-by: ${world.userTwo.name} <${address}>`, changeTypes: ['MIGRATIONS'], link: `${world.site}/pull/${numberIn(lodges.title)}`, author: world.userOne, approver: world.userTwo },
            { title: `Raise the version (#${numberIn(version.title)})`, comment: 'The package has a new version.', changeTypes: ['CODE'], link: `${world.site}/pull/${numberIn(version.title)}`, author: world.userTwo, approver: world.userOne },
            { title: 'Parks', comment: 'Adds the parks.', changeTypes: ['MIGRATIONS'], link: `${world.site}/commit/${parks.id}`, author: derick, approver: alan },
          ],
        );
        const [{ level } = { level: 0 }] = parks.migrations;
        assert.deepEqual(
          [lodges, version, parks].map(({ id, migrations }) => migrations.map((each) => ({ ...each, link: each.link?.replace(id, 'id') }))),
          [
            [
              { namespace: 'default', level: level + 1, name: file(level + 1, 'lodges').replace('migrations/', ''), link: `${world.site}/blob/id/${file(level + 1, 'lodges')}` },
              { namespace: 'default', level: level + 2, name: file(level + 2, 'lodge-prices').replace('migrations/', ''), link: `${world.site}/blob/id/${file(level + 2, 'lodge-prices')}` },
            ],
            [],
            [{ namespace: 'default', level, name: file(level, 'parks').replace('migrations/', ''), link: `${world.site}/blob/id/${file(level, 'parks')}` }],
          ],
        );
        for (const { id, link, approver, release } of pushed) assert.deepEqual({ link, approver, release }, { link: `${world.site}/commit/${id}`, approver: undefined, release: undefined });
        newestFirst(held.seeded);
      });
    },
  },
  {
    name: 'reads the second branch as the changes a merge commit carried and the change the branch started from',
    async run(world) {
      const { driver, one } = world;
      const [, raised, added, ...pushed] = held.seeded as [Change, Change, Change, ...Change[]];
      const items = await changes(world, 'second', ChangeListing.PRESENT);
      const [version, parks, ...started] = items.slice(Math.max(items.findIndex(({ id }) => id === raised.id), 0)) as [Change, Change, ...Change[]];
      const first = (await every((page) => driver.listReleases({ session: one, server: 'second', state: ReleaseState.MERGED, page }))).at(-1) as Release;
      const versions = [accepted(await driver.getPackageVersion({ session: one, server: 'second', change: raised.id })), accepted(await driver.getPackageVersion({ session: one, server: 'second', change: added.id }))];
      const [migration] = added.migrations;
      const origin = accepted(await driver.getOrigin({ session: one, server: 'second', namespace: 'default', level: migration?.level ?? 0 }));
      verify(() => {
        const carried = { proposer: world.userOne, proposedAt: first.proposedAt, approvals: first.approvals, merger: world.userOne };
        assert.deepEqual(
          first.approvals.map(({ approver }) => approver),
          [world.userTwo],
        );
        assert.deepEqual(
          [version, parks, ...started].map(({ id, release }) => ({ id, release })),
          [{ id: raised.id, release: carried }, { id: added.id, release: carried }, ...pushed.map(({ id }) => ({ id, release: undefined }))],
        );
        assert.equal(version.since, parks.since);
        assert.ok(Date.parse(parks.since) > Date.parse(added.since));
        assert.deepEqual(
          started.map(({ since }) => since),
          pushed.map(({ since }) => since),
        );
        assert.deepEqual(
          { ...first, changes: ids(first.changes) },
          { id: first.id, server: 'second', state: ReleaseState.MERGED, changes: [raised.id, added.id], name: `#${first.id}`, link: `${world.site}/pull/${first.id}`, proposer: world.userOne, proposedAt: first.proposedAt, approvals: first.approvals, merger: world.userOne, mergedAt: first.mergedAt, hints: { mayApprove: false, mayMerge: false } },
        );
        assert.match(String(first.id), /^\d+$/);
        const [major, minor] = (versions[1]?.version ?? '').split('.');
        assert.deepEqual(versions[0], { version: `${major}.${Number(minor) + 1}.0` });
        assert.deepEqual(origin, { migration, author: derick, authoredAt: added.since, approver: alan, link: `${world.site}/commit/${added.id}`, release: carried });
      });
    },
  },
  {
    name: 'lists pull requests that arrive as drafts, newest first',
    async run(world) {
      const { driver, one } = world;
      held.level = Number(await world.arrives(async (github) => String(Math.max(...(await github.folder('migrations', 'development')).map((name) => Number.parseInt(name, 10)).filter(Number.isFinite)) + 1)));
      const arrive = (key: string, title: string, comment: string, files: Record<string, string>) =>
        world.arrives(async (github, prefix) => {
          await github.branch('one', `${prefix}${key}`, (await github.head('development')) as string);
          await github.commit('one', `${prefix}${key}`, title, files);
          return String(await github.open('one', { title, body: comment, head: `${prefix}${key}`, base: 'development', draft: true }));
        });
      held.a = await arrive('a', `Recorded ${held.level}`, 'Arrived as a draft.', { [file(held.level, 'recorded')]: '- recorded\n' });
      held.b = await arrive('b', `Pushed ${held.level}`, 'Its last commit is by another user.', { [file(held.level + 1, 'pushed')]: '- pushed\n' });
      held.c = await arrive('c', `Conflicting ${held.level}`, 'Adds the same file as another draft.', { [file(held.level, 'recorded')]: '- conflicting\n' });
      const drafts = accepted(await driver.listDrafts({ session: one, server: 'first', page: whole })).items;
      verify(() => {
        assert.deepEqual(
          drafts.map(({ id, state, author, proposer, hints }) => ({ id, state, author, proposer, hints })),
          [held.c, held.b, held.a].map((id) => ({ id, state: DraftState.DRAFT, author: world.userOne, proposer: undefined, hints: { mayApprove: false, mayMerge: false } })),
        );
        assert.deepEqual(drafts[2]?.migrations, [{ namespace: 'default', level: held.level, name: file(held.level, 'recorded').replace('migrations/', ''), link: drafts[2]?.migrations[0]?.link }]);
      });
    },
  },
  {
    name: 'proposes a draft, and refuses its author an approval in the words GitHub used',
    async run(world) {
      const { driver, one, two } = world;
      const proposed = accepted(await driver.proposeDraft({ session: one, server: 'first', draft: held.a }));
      const own = refused(await driver.approveDraft({ session: one, server: 'first', draft: held.a }), RefusalReason.NOT_PERMITTED);
      const seen = accepted(await driver.getDraft({ session: two, server: 'first', draft: held.a }));
      const waiting = [accepted(await driver.waiting({ session: one, server: 'first' })), accepted(await driver.waiting({ session: two, server: 'first' }))];
      verify(() => {
        assert.equal(proposed.state, DraftState.PROPOSED);
        assert.deepEqual(proposed.proposer, world.userOne);
        assert.equal(own.message, 'GitHub would not approve the draft: Review Can not approve your own pull request');
        assert.equal(own.link, `${world.site}/pull/${held.a}`);
        assert.deepEqual(seen.hints, { mayApprove: true, mayMerge: false });
        assert.deepEqual(waiting, [
          { toPropose: true, toApprove: false, toMerge: false },
          { toPropose: true, toApprove: true, toMerge: false },
        ]);
      });
    },
  },
  {
    name: 'approves a draft as another user, and merges it by squashing it with who authored and approved it',
    async run(world) {
      const { driver, one, two } = world;
      const approved = drafted(await driver.approveDraft({ session: two, server: 'first', draft: held.a }));
      const waiting = accepted(await driver.waiting({ session: one, server: 'first' }));
      held.change = accepted(await driver.mergeDraft({ session: one, server: 'first', draft: held.a }));
      const [newest] = await changes(world, 'first', ChangeListing.PRESENT);
      const origin = accepted(await driver.getOrigin({ session: two, server: 'first', namespace: 'default', level: held.level }));
      const gone = refused(await driver.getDraft({ session: one, server: 'first', draft: held.a }), RefusalReason.NOT_FOUND);
      verify(() => {
        assert.equal(approved.state, DraftState.APPROVED);
        assert.deepEqual(approved.approver, world.userTwo);
        assert.deepEqual(approved.hints, { mayApprove: false, mayMerge: true });
        assert.equal(waiting.toMerge, true);
        assert.deepEqual(newest, held.change);
        assert.equal(held.change?.title, `Recorded ${held.level}`);
        assert.equal(held.change?.comment, 'Arrived as a draft.');
        assert.deepEqual(held.change?.author, world.userOne);
        assert.deepEqual(held.change?.approver, world.userTwo);
        assert.equal(held.change?.link, `${world.site}/pull/${held.a}`);
        assert.deepEqual([origin.author, origin.approver, origin.link], [world.userOne, world.userTwo, `${world.site}/pull/${held.a}`]);
        assert.notEqual(gone.message, '');
      });
    },
  },
  {
    name: 'leaves a draft proposed when GitHub accepts an approval from the last user to push and does not count it',
    async run(world) {
      const { driver, one, two } = world;
      accepted(await driver.proposeDraft({ session: one, server: 'first', draft: held.b }));
      await world.arrives(async (github, prefix) => {
        const sha = await github.commit('two', `${prefix}b`, 'A correction', { [file(held.level + 1, 'pushed')]: '- pushed and corrected\n' });
        await github.settled(Number(held.b), sha);
        return sha;
      });
      const hinted = accepted(await driver.getDraft({ session: two, server: 'first', draft: held.b }));
      const answered = drafted(await driver.approveDraft({ session: two, server: 'first', draft: held.b }));
      const merge = refused(await driver.mergeDraft({ session: one, server: 'first', draft: held.b }), RefusalReason.WRONG_STATE);
      const withdrawn = accepted(await driver.withdrawDraft({ session: one, server: 'first', draft: held.b }));
      verify(() => {
        assert.deepEqual(hinted.hints, { mayApprove: false, mayMerge: false });
        assert.equal(answered.state, DraftState.PROPOSED);
        assert.equal(answered.approver, undefined);
        assert.equal(merge.message, 'The draft has not been approved');
        assert.equal(withdrawn.state, DraftState.DRAFT);
        assert.equal(withdrawn.proposer, undefined);
      });
    },
  },
  {
    name: 'attempts the merge of an approved draft that conflicts, reports what GitHub refused, and withdraws the draft with its approval',
    async run(world) {
      const { driver, one, two } = world;
      accepted(await driver.proposeDraft({ session: one, server: 'first', draft: held.c }));
      const approved = drafted(await driver.approveDraft({ session: two, server: 'first', draft: held.c }));
      const conflict = refused(await driver.mergeDraft({ session: one, server: 'first', draft: held.c }), RefusalReason.WRONG_STATE);
      const withdrawn = accepted(await driver.withdrawDraft({ session: one, server: 'first', draft: held.c }));
      const again = accepted(await driver.proposeDraft({ session: one, server: 'first', draft: held.c }));
      const seen = accepted(await driver.getDraft({ session: two, server: 'first', draft: held.c }));
      verify(() => {
        assert.equal(approved.state, DraftState.APPROVED);
        assert.equal(conflict.message, 'GitHub would not merge the draft: Pull Request has merge conflicts');
        assert.equal(conflict.link, `${world.site}/pull/${held.c}`);
        assert.equal(withdrawn.state, DraftState.DRAFT);
        assert.equal(again.state, DraftState.PROPOSED);
        assert.equal(again.approver, undefined);
        assert.deepEqual(seen.hints, { mayApprove: true, mayMerge: false });
      });
    },
  },
  {
    name: 'proposes a release up to a change, refuses a second, and withdraws it',
    async run(world) {
      const { driver, one, two } = world;
      const upTo = held.change?.id as string;
      const available = await changes(world, 'second', ChangeListing.AVAILABLE);
      const proposed = accepted(await driver.proposeRelease({ session: one, server: 'second', upTo }));
      const second = refused(await driver.proposeRelease({ session: two, server: 'second', upTo }), RefusalReason.PROPOSAL_OPEN);
      held.withdrawn = accepted(await driver.withdrawRelease({ session: two, server: 'second', release: proposed.id }));
      const again = refused(await driver.withdrawRelease({ session: two, server: 'second', release: proposed.id }), RefusalReason.WRONG_STATE);
      verify(() => {
        assert.equal(available[0]?.id, upTo);
        assert.equal(proposed.state, ReleaseState.PROPOSED);
        assert.equal(proposed.name, `#${proposed.id}`);
        assert.deepEqual(ids(proposed.changes), ids(available));
        assert.deepEqual(proposed.proposer, world.userOne);
        assert.deepEqual(proposed.hints, { mayApprove: false, mayMerge: false });
        assert.equal(second.link, proposed.link);
        assert.equal(held.withdrawn?.state, ReleaseState.WITHDRAWN);
        assert.notEqual(again.message, '');
      });
    },
  },
  {
    name: 'marks a release that was squashed on GitHub as unlinked, and still offers its changes',
    async run(world) {
      const { driver, one, two } = world;
      const upTo = held.change?.id as string;
      const proposed = accepted(await driver.proposeRelease({ session: one, server: 'second', upTo }));
      const own = refused(await driver.approveRelease({ session: one, server: 'second', release: proposed.id }), RefusalReason.NOT_PERMITTED);
      const approved = accepted(await driver.approveRelease({ session: two, server: 'second', release: proposed.id }));
      await world.arrives(async (github) => {
        await github.squash('two', Number(proposed.id), `Release to staging (#${proposed.id})`);
        return proposed.id;
      });
      const [newest] = accepted(await driver.listReleases({ session: one, server: 'second', state: ReleaseState.MERGED, page: { number: 1, size: 1 } })).items;
      held.squashed = newest;
      const available = await changes(world, 'second', ChangeListing.AVAILABLE);
      const present = await changes(world, 'second', ChangeListing.PRESENT);
      const waiting = accepted(await driver.waiting({ session: one, server: 'second' }));
      verify(() => {
        assert.equal(own.message, 'GitHub would not approve the release: Review Can not approve your own pull request');
        assert.equal(approved.state, ReleaseState.APPROVED);
        assert.deepEqual(approved.hints, { mayApprove: false, mayMerge: true });
        assert.equal(newest?.id, proposed.id);
        assert.equal(newest?.state, ReleaseState.MERGED);
        assert.equal(newest?.unlinked, true);
        assert.equal(newest?.name, `#${proposed.id}`);
        assert.deepEqual(newest?.changes, []);
        assert.deepEqual(newest?.merger, world.userTwo);
        assert.equal(available[0]?.id, upTo);
        assert.ok(!ids(present).includes(upTo));
        assert.deepEqual(waiting, { toPropose: true, toApprove: false, toMerge: false });
      });
    },
  },
  {
    name: 'merges a later release with a merge commit, which links the squashed release and puts the changes on the server',
    async run(world) {
      const { driver, one, two } = world;
      const upTo = held.change?.id as string;
      const offered = ids(await changes(world, 'second', ChangeListing.AVAILABLE));
      const proposed = accepted(await driver.proposeRelease({ session: one, server: 'second', upTo }));
      accepted(await driver.approveRelease({ session: two, server: 'second', release: proposed.id }));
      held.merged = accepted(await driver.mergeRelease({ session: one, server: 'second', release: proposed.id }));
      const releases = accepted(await driver.listReleases({ session: two, server: 'second', page: { number: 1, size: 3 } })).items;
      const present = await changes(world, 'second', ChangeListing.PRESENT);
      const available = await changes(world, 'second', ChangeListing.AVAILABLE);
      const origin = accepted(await driver.getOrigin({ session: two, server: 'second', namespace: 'default', level: held.level }));
      const waiting = accepted(await driver.waiting({ session: one, server: 'second' }));
      verify(() => {
        const merged = held.merged as Release;
        assert.equal(merged.state, ReleaseState.MERGED);
        assert.equal(merged.unlinked, undefined);
        assert.deepEqual(ids(merged.changes), offered);
        assert.deepEqual([merged.proposer, merged.approvals.map(({ approver }) => approver), merged.merger], [world.userOne, [world.userTwo], world.userOne]);
        assert.deepEqual(
          releases.map(({ id, state, unlinked }) => ({ id, state, unlinked })),
          [
            { id: merged.id, state: ReleaseState.MERGED, unlinked: undefined },
            { id: held.squashed?.id, state: ReleaseState.MERGED, unlinked: undefined },
            { id: held.withdrawn?.id, state: ReleaseState.WITHDRAWN, unlinked: undefined },
          ],
        );
        assert.deepEqual(ids(present).slice(0, offered.length), offered);
        const carried = { proposer: world.userOne, proposedAt: merged.proposedAt, approvals: merged.approvals, merger: world.userOne };
        for (const each of present.slice(0, offered.length)) assert.deepEqual(each.release, carried);
        assert.deepEqual(available, []);
        assert.deepEqual(origin.release, carried);
        assert.deepEqual(waiting, { toPropose: false, toApprove: false, toMerge: false });
      });
    },
  },
];
