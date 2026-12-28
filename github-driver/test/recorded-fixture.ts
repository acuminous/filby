import assert from 'node:assert/strict';
import type { Arrival, Case, Driver, DriverServer, Fixture, FixtureUser } from '@filby/driver-interface';
import { SignInMethod, SignInStatus } from '@filby/driver-interface';
import { createDriver } from '../src/index.js';
import type { LiveGitHub } from './live.js';
import { createLiveGitHub } from './live.js';
import { changesOf, fileOf, folders } from './support.js';
import type { Live, Transport } from './tape.js';
import { CLIENT_ID, REPOSITORY, record, replay } from './tape.js';

export type RecordedFixture = Fixture & {
  use(index: number, each: Case): Promise<void>;
  finish(keep?: boolean): Promise<void>;
  unrecorded(): string[];
};

const withBase = [
  'Without a signed-in user, the driver reads drafts where its access says so and refuses otherwise',
  'No draft is proposed, approved, merged or withdrawn without a signed-in user',
  'No release is proposed, approved, merged or withdrawn without a signed-in user',
  'An operation that access gives a user is never refused as not permitted',
  'The first server lists every open draft, whoever authored it, newest first',
  'A draft with no migrations is listed',
  'Drafts are read a page at a time, by page number, each saying whether there are more',
  'A draft is read by its identifier',
  'The origin of a migration from an approved draft names who authored and who approved it',
  'Proposing a draft records who proposed it and when',
  'A draft that has not been proposed cannot be approved or withdrawn',
  'Withdrawing a proposed draft returns it to draft',
  'A hint about approving a draft agrees with what the driver lets the user do',
  'Withdrawing an approved draft returns it to draft',
  'A hint about merging a draft agrees with what the driver lets the user do',
  'A release carries only the changes the server lacks',
  'A server has at most one proposed release at a time',
  'A hint about merging a release agrees with what the driver lets the user do',
  'A change that the first server offers names no release, as an available change or in a release',
  'The origin of a migration that a release carried names who proposed, approved and merged the release',
  'Releases can be listed by state',
  'Only an available change can be chosen for a release',
  'A hint about approving a release agrees with what the driver lets the user do',
  'Nothing waits for anyone on a server with no drafts and no available changes',
  'A draft waits to be proposed, then to be approved, and no longer once it is merged',
  'An available change waits to be proposed, then to be approved, and no longer once it is merged',
  'An approved draft waits to be merged, and no longer once it is merged',
  'An approved release waits to be merged, and no longer once it is merged',
  'Nothing waits to be proposed while an approved release waits to be merged',
  'Only a merged release is unlinked, and never one that the driver merged',
  'A release that was squashed on GitHub is recovered by proposing the same changes again and merging them',
  'A release that was squashed on GitHub is recovered by a later release that also carries a new change',
  'A release that was rebased on GitHub is recovered by proposing the same changes again and merging them',
];

export function tapeFile(index: number): URL {
  return new URL(`../../test/recordings/cases/${String(index + 1).padStart(2, '0')}.json`, import.meta.url);
}

export function createRecordedFixture(live?: Live): RecordedFixture {
  const github: LiveGitHub | undefined = live && createLiveGitHub(live);
  let transport: Transport | undefined;
  let driver: Driver | undefined;
  let branches = { first: '', second: '' };
  let prefix = '';
  let based = false;
  let prepared = false;
  let resets = 0;
  let drafts = 0;
  let rebases = false;
  let existing: string | undefined;

  function tape(): Transport {
    if (!transport) throw new Error('The fixture was not told which case it is recording or replaying');
    return transport;
  }

  function restart() {
    const servers: DriverServer[] = [
      { id: 'first', name: 'First', source: { branch: branches.first } },
      { id: 'second', name: 'Second', source: { branch: branches.second }, upstream: 'first' },
    ];
    const options = { repository: live?.repository ?? REPOSITORY, clientId: CLIENT_ID, migrations: Object.entries(folders).map(([namespace, folder]) => ({ folder, namespace })), packageFile: 'migrations/application.json' };
    driver = createDriver(options, servers, live ? {} : { now: () => tape().recordedAt });
  }

  async function prepare() {
    if (!github || prepared || resets > 0) return;
    prepared = true;
    if (!based) return;
    const start = await github.root('one', 'Start', { 'README.md': 'The branches of one recorded case start here.\n' });
    await github.branch('one', branches.first, start);
    await github.branch('one', branches.second, start);
  }

  async function clear() {
    if (!github || !live) return;
    for (const each of [...(await github.branches(prefix)), ...(await github.branches(`filby-release-${prefix}`))]) await github.remove(each);
  }

  return {
    get driver() {
      if (!driver) restart();
      return driver as Driver;
    },
    servers: { first: 'first', second: 'second' },
    async use(index, { name, needs }) {
      const number = String(index + 1).padStart(2, '0');
      prefix = live ? `rec-${live.run}-${number}-` : `rec-${number}-`;
      branches = { first: `${prefix}first`, second: `${prefix}second` };
      based = withBase.includes(name);
      rebases = name.includes('rebased');
      prepared = false;
      resets = needs.length > 0 ? 2 : 1;
      drafts = 0;
      existing = undefined;
      transport = live ? record(tapeFile(index).pathname, name, live) : replay(tapeFile(index).pathname, name);
      restart();
    },
    async reset() {
      tape().mark();
      resets -= 1;
      restart();
    },
    async signIn(user: FixtureUser) {
      await prepare();
      const started = await (driver as Driver).signIn({ method: SignInMethod.DEVICE });
      if (!started.ok || started.value.status !== SignInStatus.AWAITING_CODE) assert.fail('Expected a code to enter');
      tape().expect(user);
      const finished = await (driver as Driver).continueSignIn({ attempt: started.value.attempt });
      if (!finished.ok || finished.value.status !== SignInStatus.SIGNED_IN) assert.fail(`Expected ${user} to be signed in`);
      return finished.value.session;
    },
    async draftArrives(arrival: Arrival) {
      tape().mark();
      return tape().returns(async () => {
        if (!github) throw new Error('A replay holds what arrived');
        await prepare();
        drafts += 1;
        const head = `${prefix}draft-${drafts}`;
        await github.branch(arrival.author, head, (await github.head(branches.first)) as string);
        await github.commit(arrival.author, head, arrival.title, changesOf(arrival, existing));
        return String(await github.open(arrival.author, { title: arrival.title, body: arrival.comment, head, base: branches.first, draft: true }));
      });
    },
    async changeArrives(arrival: Arrival) {
      tape().mark();
      return tape().returns(async () => {
        if (!github) throw new Error('A replay holds what arrived');
        await prepare();
        const changes = changesOf(arrival, existing);
        existing = arrival.migrations.map(fileOf).at(-1) ?? existing;
        return github.commit(arrival.author, branches.first, `${arrival.title}\n\n${arrival.comment}`, changes);
      });
    },
    async releaseMergesUnlinked(release: string) {
      tape().mark();
      await tape().returns(async () => {
        if (!github) throw new Error('A replay holds what arrived');
        await github.squash('two', Number(release), `Release to ${branches.second} (#${release})`, rebases ? 'rebase' : 'squash');
        return release;
      });
    },
    async finish(keep) {
      await clear();
      await tape().finish(keep);
    },
    unrecorded: () => tape().unrecorded(),
  };
}
