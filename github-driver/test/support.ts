import assert from 'node:assert/strict';
import type { Arrival, Driver, DriverServer, Fixture, FixtureUser, Refusal, Result, SessionStore } from '@filby/driver-interface';
import { ChangeType, createMemorySessionStore, SignInMethod, SignInStatus } from '@filby/driver-interface';
import type { FactoryOptions } from '../src/index.js';
import { createDriver } from '../src/index.js';
import type { FakeAddresses, FakeGitHub } from './fake-github.js';
import { CLIENT_ID, createFakeGitHub } from './fake-github.js';

export const servers: DriverServer[] = [
  { id: 'development', name: 'Development', source: { branch: 'development' } },
  { id: 'staging', name: 'Staging', source: { branch: 'staging' }, upstream: 'development' },
];

export const pipeline: DriverServer[] = [...servers, { id: 'production', name: 'Production', source: { branch: 'production' }, upstream: 'staging' }];

export const page = { number: 1, size: 10 };

export type World = {
  github: FakeGitHub;
  driver: Driver;
  clock: { now: number };
  store: SessionStore;
  another(): Driver;
  restart(options?: Partial<FactoryOptions>, given?: DriverServer[], clientSecret?: string): Driver;
  signIn(user: string): Promise<string>;
};

export function createWorld(options: Partial<FactoryOptions> = {}, given: DriverServer[] = servers, addresses?: FakeAddresses): World {
  const github = createFakeGitHub(undefined, addresses);
  github.addUser('ada', { login: 'ada-example', id: 1001, name: 'Ada Example' });
  github.addUser('ben', { login: 'ben-example', id: 1002, name: 'Ben Example' });
  github.addUser('cy', { login: 'cy-example', id: 1003, name: null });
  const clock = { now: Date.parse('2026-12-01T09:00:00Z') };
  let secret: string | undefined;
  const create = (extra: Partial<FactoryOptions> = options, to: DriverServer[] = given, clientSecret: string | undefined = secret) => createDriver({ repository: github.repository, clientId: CLIENT_ID, ...extra }, to, { now: () => clock.now, sessionStore: world.store, ...(clientSecret !== undefined && { clientSecret }) });
  const world: World = {
    github,
    clock,
    store: createMemorySessionStore(),
    driver: undefined as never,
    another: () => create(),
    restart(extra, to, clientSecret) {
      secret = clientSecret;
      world.store = createMemorySessionStore();
      world.driver = create(extra, to, clientSecret);
      return world.driver;
    },
    async signIn(user) {
      const started = accepted(await world.driver.signIn({ method: SignInMethod.DEVICE }));
      if (started.status !== SignInStatus.AWAITING_CODE) assert.fail('Expected a code to enter');
      github.enterCode(started.code, user);
      const finished = accepted(await world.driver.continueSignIn({ attempt: started.attempt }));
      if (finished.status !== SignInStatus.SIGNED_IN) assert.fail(`Expected ${user} to be signed in`);
      return finished.session;
    },
  };
  world.driver = create();
  return world;
}

export const folders: Record<string, string> = { default: 'migrations', prices: 'prices/migrations' };

export function fileOf({ namespace, name }: Arrival['migrations'][number]): string {
  return `${folders[namespace]}/${name}`;
}

export function changesOf({ title, migrations, changeTypes, packageVersion }: Arrival, existing?: string): Record<string, string> {
  const files = migrations.map((migration) => [fileOf(migration), `- ${title}`]);
  const code = changeTypes.includes(ChangeType.CODE) ? [['src/index.js', `// ${title}`]] : [];
  if (changeTypes.includes(ChangeType.MIGRATION_EDITS) && existing === undefined) throw new Error('An arrival that edits migrations needs an earlier change that added one');
  const edits = changeTypes.includes(ChangeType.MIGRATION_EDITS) ? [[existing, `- ${title}`]] : [];
  return Object.fromEntries([...files, ...code, ...edits, ['migrations/application.json', JSON.stringify({ version: packageVersion })]]);
}

export function createFixture(): Fixture {
  const world = createWorld({ migrations: Object.entries(folders).map(([namespace, folder]) => ({ folder, namespace })), packageFile: 'migrations/application.json' });
  const users: Record<FixtureUser, string> = { one: 'ada', two: 'ben' };
  let other: Driver | undefined;
  let existing: string | undefined;
  return {
    get driver() {
      return world.driver;
    },
    servers: { first: 'development', second: 'staging' },
    async reset() {
      world.github.reset();
      world.restart();
      other = undefined;
      existing = undefined;
    },
    otherInstance() {
      other ??= world.another();
      return other;
    },
    async accessExpires() {
      world.clock.now += 8 * 3_600_000;
    },
    renewals: async () => world.github.made(/access_token refresh_token/),
    signIn: (user: FixtureUser) => world.signIn(users[user]),
    async draftArrives(arrival: Arrival) {
      return String(world.github.open({ base: 'development', user: users[arrival.author], title: arrival.title, body: arrival.comment, draft: true, changes: changesOf(arrival, existing) }));
    },
    async changeArrives(arrival: Arrival) {
      const changes = changesOf(arrival, existing);
      existing = arrival.migrations.map(fileOf).at(-1) ?? existing;
      return world.github.commit('development', { author: users[arrival.author], message: `${arrival.title}\n\n${arrival.comment}`, changes });
    },
    async releaseMergesUnlinked(release: string) {
      const { title, number } = world.github.pull(Number(release));
      world.github.accept(number, { by: users.one, method: 'squash', message: `${title} (#${number})` });
    },
  };
}

export function accepted<Value>(result: Result<Value>): Value {
  if (!result.ok) assert.fail(`Expected an answer but was refused with ${result.refusal.reason}: ${result.refusal.message}`);
  return result.value;
}

export function refused<Value>(result: Result<Value>, reason: Refusal['reason']): Refusal {
  if (result.ok) assert.fail(`Expected a refusal with ${reason} but was given an answer`);
  assert.equal(result.refusal.reason, reason);
  assert.notEqual(result.refusal.message, '');
  return result.refusal;
}

export function ids(items: { id: string }[]): string[] {
  return items.map((item) => item.id);
}
