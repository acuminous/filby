import type { Fixture, FixtureUser } from '@filby/driver-interface';
import { SignInMethod, SignInStatus } from '@filby/driver-interface';
import { createControlled } from './controlled.js';
import type { Configuration, Options } from './types.js';

export type Roles = {
  users: Record<FixtureUser, string>;
  servers: { first: string; second: string };
};


export function createFixture(configuration: Configuration, roles: Roles, options?: Options): Fixture {
  const { driver, controller, store } = createControlled(configuration, {}, options);
  const { users, servers } = roles;

  for (const userName of [users.one, users.two]) if (store.password(userName) === undefined) throw new Error(`The fixture names ${userName}, who is not a user`);
  if (users.one === users.two) throw new Error('The fixture needs two different users');
  for (const server of [servers.first, servers.second]) if (!store.hasServer(server)) throw new Error(`The fixture names ${server}, which is not a server`);
  if (store.upstream(servers.first) !== undefined) throw new Error('The first server of the fixture must have no upstream');
  if (store.upstream(servers.second) !== servers.first) throw new Error('The second server of the fixture must have the first as its upstream');

  function password(user: FixtureUser) {
    return { userName: users[user], password: store.password(users[user]) as string };
  }

  return {
    driver,
    servers: { first: servers.first, second: servers.second },
    folder: configuration.migrations?.[0]?.folder ?? 'migrations',

    async reset() {
      controller.reset();
    },

    async signIn(user) {
      const result = await driver.signIn({ method: SignInMethod.PASSWORD, ...password(user) });
      if (!result.ok || result.value.status !== SignInStatus.SIGNED_IN) throw new Error(`The fixture could not sign in ${users[user]}`);
      return result.value.session;
    },

    password,

    async draftArrives({ author, ...arrival }) {
      return controller.draftArrives(servers.first, { ...arrival, author: users[author] });
    },

    async changeArrives({ author, ...arrival }) {
      return controller.changeArrives(servers.first, { ...arrival, author: users[author] });
    },

    async releaseMergesUnlinked(release) {
      const proposer = store.releases.find((each) => each.server === servers.second && each.id === release)?.proposer.id ?? users.one;
      const result = await controller.as(proposer).squashRelease(servers.second, release);
      if (!result.ok) throw new Error(`The fixture could not merge the release ${release}: ${result.refusal.message}`);
    },
  };
}
