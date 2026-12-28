import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import type { SessionStore } from '@filby/driver-interface';
import { ChangeListing, createMemorySessionStore, RefusalReason, SignInMethod, SignInStatus } from '@filby/driver-interface';
import { createFilbyDriver } from '../src/index.js';
import { CLIENT_ID, CLIENT_SECRET } from './fake-github.js';
import { accepted, createWorld, page, refused, servers } from './support.js';

const world = createWorld();
const { github } = world;

async function start() {
  const step = accepted(await world.driver.signIn({ method: SignInMethod.DEVICE }));
  if (step.status !== SignInStatus.AWAITING_CODE) assert.fail('Expected a code to enter');
  return step;
}

function alone(inner: SessionStore): SessionStore {
  let locked = false;
  const free = <Value>(asked: string, act: () => Promise<Value>): Promise<Value> => (locked ? Promise.reject(new Error(`The session store was asked to ${asked} while it held a lock, which a store with one connection cannot answer`)) : act());
  return {
    get: (key) => free('get', () => inner.get(key)),
    set: (key, record) => free('set', () => inner.set(key, record)),
    delete: (key) => free('delete', () => inner.delete(key)),
    deleteLapsed: (cutOffs) => free('delete lapsed records', () => inner.deleteLapsed(cutOffs)),
    exclusively: (key, work) =>
      free('lock', () =>
        inner.exclusively(key, async (held) => {
          locked = true;
          try {
            return await work(held);
          } finally {
            locked = false;
          }
        }),
      ),
  };
}

describe('Signing in to GitHub with a code', () => {
  beforeEach(() => {
    github.reset();
    world.clock.now = Date.parse('2026-12-01T09:00:00Z');
    world.restart();
  });

  it('gives the code, where to enter it, when it expires and how often to ask', async () => {
    const step = await start();
    assert.match(step.code, /^WDJB-\d{4}$/);
    assert.equal(step.link, 'https://github.com/login/device');
    assert.equal(step.expiresAt, '2026-12-01T09:14:59.000Z');
    assert.equal(step.retryAfterSeconds, 5);
    assert.doesNotMatch(step.attempt, /device/);
  });

  it('signs the user in once the code is entered, as the user GitHub names', async () => {
    const step = await start();
    assert.equal(accepted(await world.driver.continueSignIn({ attempt: step.attempt })).status, SignInStatus.AWAITING_CODE);
    github.enterCode(step.code, 'ada');
    const finished = accepted(await world.driver.continueSignIn({ attempt: step.attempt }));
    if (finished.status !== SignInStatus.SIGNED_IN) assert.fail('Expected Ada to be signed in');
    assert.deepEqual(finished.user, { id: '1001', name: 'Ada Example', link: 'https://github.com/ada-example' });
    assert.deepEqual(accepted(await world.driver.whoAmI({ session: finished.session })), finished.user);
    for (const { access, refresh } of github.tokens('ada')) assert.ok(!finished.session.includes(access) && !finished.session.includes(refresh));
    refused(await world.driver.continueSignIn({ attempt: step.attempt }), RefusalReason.NOT_FOUND);
  });

  it('names a user who has no name on GitHub by their login', async () => {
    const session = await world.signIn('cy');
    assert.deepEqual(accepted(await world.driver.whoAmI({ session })), { id: '1003', name: 'cy-example', link: 'https://github.com/cy-example' });
  });

  it('asks less often when GitHub says to slow down', async () => {
    const step = await start();
    github.slowDown(step.code);
    const slowed = accepted(await world.driver.continueSignIn({ attempt: step.attempt }));
    if (slowed.status !== SignInStatus.AWAITING_CODE) assert.fail('Expected to be awaiting the code still');
    assert.equal(slowed.retryAfterSeconds, 10);
    assert.equal(slowed.attempt, step.attempt);
  });

  it('asks GitHub once when the same sign-in is continued twice at the same moment', async () => {
    const step = await start();
    github.forget();
    await Promise.all([world.driver.continueSignIn({ attempt: step.attempt }), world.driver.continueSignIn({ attempt: step.attempt })]);
    assert.equal(github.made(/access_token/), 1);
  });

  it('refuses a code that the user declined', async () => {
    const step = await start();
    github.denyCode(step.code);
    refused(await world.driver.continueSignIn({ attempt: step.attempt }), RefusalReason.CREDENTIALS_REJECTED);
    refused(await world.driver.continueSignIn({ attempt: step.attempt }), RefusalReason.NOT_FOUND);
  });

  it('refuses a code that GitHub says has expired', async () => {
    const step = await start();
    github.expireCode(step.code);
    refused(await world.driver.continueSignIn({ attempt: step.attempt }), RefusalReason.CREDENTIALS_REJECTED);
  });

  it('refuses a code after its expiry time without asking GitHub', async () => {
    const step = await start();
    github.forget();
    world.clock.now += 15 * 60_000;
    refused(await world.driver.continueSignIn({ attempt: step.attempt }), RefusalReason.CREDENTIALS_REJECTED);
    assert.deepEqual(github.requests(), []);
  });

  it('asks the session store for nothing else while it holds the lock of a sign-in or of a renewal', async () => {
    world.store = alone(createMemorySessionStore());
    world.driver = world.another();
    github.commit('development', { author: 'ada', message: 'First', changes: { 'migrations/0001.first.yaml': '- first' } });
    const session = await world.signIn('ada');
    assert.deepEqual(accepted(await world.driver.whoAmI({ session })), { id: '1001', name: 'Ada Example', link: 'https://github.com/ada-example' });
    world.clock.now += 8 * 3_600_000;
    assert.equal(accepted(await world.driver.listChanges({ session, server: 'development', listing: ChangeListing.PRESENT, page })).items.length, 1);
    assert.equal(github.made(/access_token refresh_token/), 1);
  });

  it('reports the failure, ends the sign-in and revokes the token GitHub granted when it cannot read who signed in', async () => {
    world.restart(undefined, undefined, CLIENT_SECRET);
    const step = await start();
    github.enterCode(step.code, 'ada');
    github.answerNext(/^GET \/user$/, [500, { message: 'Server Error' }], 2);
    await assert.rejects(world.driver.continueSignIn({ attempt: step.attempt }), /^Error: GitHub answered 500 when asked who signed in$/);
    assert.deepEqual(github.tokens('ada'), []);
    assert.equal(github.requests().at(-1)?.method, 'DELETE');
    assert.equal(await world.store.get(`attempt:${step.attempt}`), undefined);
    refused(await world.driver.continueSignIn({ attempt: step.attempt }), RefusalReason.NOT_FOUND);
  });

  it('reports the failure and revokes the token GitHub granted when the session cannot be saved', async () => {
    world.restart(undefined, undefined, CLIENT_SECRET);
    const { set } = world.store;
    world.store.set = (key, record) => (key.startsWith('session:') ? Promise.reject(new Error('The session store is not working')) : set(key, record));
    const step = await start();
    github.enterCode(step.code, 'ada');
    await assert.rejects(world.driver.continueSignIn({ attempt: step.attempt }), /^Error: The session store is not working$/);
    assert.deepEqual(github.tokens('ada'), []);
    refused(await world.driver.continueSignIn({ attempt: step.attempt }), RefusalReason.NOT_FOUND);
  });

  it('reports the failure of a sign-in whose token it cannot revoke, having no client secret or no answer from GitHub', async () => {
    const step = await start();
    github.enterCode(step.code, 'ada');
    github.answerNext(/^GET \/user$/, [500, { message: 'Server Error' }], 2);
    await assert.rejects(world.driver.continueSignIn({ attempt: step.attempt }), /GitHub answered 500 when asked who signed in/);
    assert.equal(github.tokens('ada').length, 1);
    assert.ok(github.requests().every(({ method }) => method !== 'DELETE'));
    world.restart(undefined, undefined, CLIENT_SECRET);
    const again = await start();
    github.enterCode(again.code, 'ben');
    github.answerNext(/^GET \/user$/, [500, { message: 'Server Error' }], 2);
    github.answerNext(/^DELETE \/applications\//, [500, { message: 'Server Error' }]);
    await assert.rejects(world.driver.continueSignIn({ attempt: again.attempt }), /GitHub answered 500 when asked who signed in/);
  });

  it('refuses any other sign-in method', async () => {
    refused(await world.driver.signIn({ method: SignInMethod.PASSWORD, userName: 'ada', password: 'secret' }), RefusalReason.OTHER);
    refused(await world.driver.signIn({ method: SignInMethod.REDIRECT, returnTo: 'https://filby.example.com/signed-in' }), RefusalReason.OTHER);
  });

  it('fails when GitHub does not know the client id', async () => {
    world.restart({ clientId: 'Iv23yyyyyyyyyyyyyyyy' });
    await assert.rejects(world.driver.signIn({ method: SignInMethod.DEVICE }), /GitHub did not start the sign-in: The client_id/);
  });

  it('fails when GitHub is not working', async () => {
    github.fail(503);
    await assert.rejects(world.driver.signIn({ method: SignInMethod.DEVICE }), /GitHub answered 503 to a sign-in request/);
  });
});

describe('A session with GitHub', () => {
  beforeEach(() => {
    github.reset();
    world.clock.now = Date.parse('2026-12-01T09:00:00Z');
    world.restart();
    github.commit('development', { author: 'ada', message: 'First', changes: { 'migrations/0001.first.yaml': '- first' } });
  });

  const changes = (session: string) => world.driver.listChanges({ session, server: 'development', listing: ChangeListing.PRESENT, page });

  it('refreshes the token a minute before it expires, and uses the new one', async () => {
    const session = await world.signIn('ada');
    const [before] = github.tokens('ada');
    world.clock.now += 8 * 3_600_000 - 61_000;
    accepted(await changes(session));
    assert.deepEqual(github.tokens('ada'), [before]);
    world.clock.now += 2_000;
    github.forget();
    accepted(await changes(session));
    const [after] = github.tokens('ada');
    assert.notEqual(after?.access, before?.access);
    assert.notEqual(after?.refresh, before?.refresh);
    assert.equal(github.made(/access_token refresh_token/), 1);
    assert.deepEqual([...new Set(github.requests().filter(({ method }) => method === 'GET').map(({ token }) => token))], [after?.access]);
  });

  it('refreshes once when several requests find the token expired together', async () => {
    const session = await world.signIn('ada');
    world.clock.now += 8 * 3_600_000;
    github.forget();
    const answers = await Promise.all([changes(session), world.driver.listDrafts({ session, server: 'development', page }), world.driver.access({ session, server: 'staging' })]);
    assert.equal(github.made(/access_token refresh_token/), 1);
    assert.equal(github.made(/./, 401), 0);
    assert.ok(answers[0].ok && answers[1].ok);
  });

  it('refreshes once and tries again when GitHub rejects the token early', async () => {
    const session = await world.signIn('ada');
    github.revoke('ada', 'access');
    github.forget();
    const answers = await Promise.all([changes(session), world.driver.listDrafts({ session, server: 'development', page })]);
    assert.ok(answers[0].ok && answers[1].ok);
    assert.equal(github.made(/access_token refresh_token/), 1);
  });

  it('ends when GitHub will not refresh the token', async () => {
    const session = await world.signIn('ada');
    const other = await world.signIn('ben');
    github.revoke('ada', 'both');
    refused(await changes(session), RefusalReason.NOT_SIGNED_IN);
    refused(await world.driver.whoAmI({ session }), RefusalReason.NOT_SIGNED_IN);
    assert.deepEqual(await world.driver.access({ session, server: 'development' }), []);
    accepted(await changes(other));
  });

  it('stays, and fails the request, when GitHub answers a renewal with neither a token nor a refusal of the refresh token', async () => {
    const session = await world.signIn('ada');
    const renewal = /^POST \/login\/oauth\/access_token refresh_token$/;
    world.clock.now += 8 * 3_600_000;
    github.answerNext(renewal, [200, { error: 'incorrect_client_credentials', error_description: 'The client_id and/or client_secret passed are incorrect.' }]);
    await assert.rejects(changes(session), /^Error: GitHub did not renew the session: The client_id and\/or client_secret passed are incorrect\.$/);
    github.answerNext(renewal, [200, {}]);
    await assert.rejects(changes(session), /^Error: GitHub did not renew the session: it gave no token$/);
    github.answerNext(renewal, [503, { message: 'Service Unavailable' }]);
    await assert.rejects(changes(session), /^Error: GitHub answered 503 to a sign-in request$/);
    assert.ok(await world.store.get(`session:${session}`));
    accepted(await world.driver.whoAmI({ session }));
    assert.equal(accepted(await changes(session)).items.length, 1);
    assert.equal(github.made(/access_token refresh_token/, 200), 3);
  });

  it('ends without asking GitHub once the refresh token has expired', async () => {
    const session = await world.signIn('ada');
    world.clock.now += 15_724_800_000;
    github.forget();
    refused(await changes(session), RefusalReason.NOT_SIGNED_IN);
    assert.deepEqual(github.requests(), []);
  });

  it('ends when the user signs out', async () => {
    const session = await world.signIn('ada');
    await world.driver.signOut({ session });
    refused(await changes(session), RefusalReason.NOT_SIGNED_IN);
    await world.driver.signOut({ session });
  });

  describe('signing out', () => {
    const revocations = () => github.requests().filter(({ method, path }) => method === 'DELETE' && path === `/applications/${CLIENT_ID}/token`);

    it('asks nothing of GitHub when the driver has no client secret, so the tokens stay valid there', async () => {
      const session = await world.signIn('ada');
      github.forget();
      await world.driver.signOut({ session });
      assert.deepEqual(github.requests(), []);
      assert.equal(github.tokens('ada').length, 1);
    });

    it('revokes the access token and its refresh token at GitHub when the driver has a client secret', async () => {
      world.restart(undefined, undefined, CLIENT_SECRET);
      const session = await world.signIn('ada');
      const [held] = github.tokens('ada');
      github.forget();
      await world.driver.signOut({ session });
      assert.deepEqual(github.requests().map(({ method, path, status, body }) => ({ method, path, status, body })), [{ method: 'DELETE', path: `/applications/${CLIENT_ID}/token`, status: 204, body: { access_token: held?.access } }]);
      assert.deepEqual(github.tokens('ada'), []);
      refused(await changes(session), RefusalReason.NOT_SIGNED_IN);
      await world.driver.signOut({ session });
      assert.equal(revocations().length, 1);
    });

    it('revokes the tokens of that session only', async () => {
      world.restart(undefined, undefined, CLIENT_SECRET);
      const [first, second] = [await world.signIn('ada'), await world.signIn('ada')];
      await world.driver.signOut({ session: first });
      assert.equal(github.tokens('ada').length, 1);
      accepted(await changes(second));
    });

    it('renews an expired access token first, so that the refresh token it holds is revoked too', async () => {
      world.restart(undefined, undefined, CLIENT_SECRET);
      const session = await world.signIn('ada');
      world.clock.now += 9 * 3_600_000;
      github.forget();
      await world.driver.signOut({ session });
      assert.deepEqual(github.requests().map(({ method, status }) => [method, status]), [['POST', 200], ['DELETE', 204]]);
      assert.deepEqual(github.tokens('ada'), []);
    });

    it('signs the user out when GitHub fails, will not renew the token or refuses to revoke', async () => {
      world.restart(undefined, undefined, CLIENT_SECRET);
      const failed = await world.signIn('ada');
      github.fail(500);
      await world.driver.signOut({ session: failed });
      github.fail(undefined);
      assert.equal(revocations().at(-1)?.status, 500);
      refused(await changes(failed), RefusalReason.NOT_SIGNED_IN);
      world.restart(undefined, undefined, CLIENT_SECRET);
      const lapsed = await world.signIn('ada');
      github.revoke('ada', 'both');
      world.clock.now += 9 * 3_600_000;
      await world.driver.signOut({ session: lapsed });
      refused(await changes(lapsed), RefusalReason.NOT_SIGNED_IN);
      world.restart(undefined, undefined, 'not-the-secret');
      const refusedByGitHub = await world.signIn('ben');
      await world.driver.signOut({ session: refusedByGitHub });
      assert.equal(revocations().at(-1)?.status, 401);
      refused(await changes(refusedByGitHub), RefusalReason.NOT_SIGNED_IN);
    });

    it('takes the client secret from FILBY_GITHUB_CLIENT_SECRET when Filby UI creates the driver, and treats an empty one as none', async () => {
      const signOutWith = async (value: string) => {
        process.env.FILBY_GITHUB_CLIENT_SECRET = value;
        try {
          const driver = createFilbyDriver({ options: { repository: github.repository, clientId: CLIENT_ID }, servers });
          const started = accepted(await driver.signIn({ method: SignInMethod.DEVICE }));
          if (started.status !== SignInStatus.AWAITING_CODE) assert.fail('Expected a code to enter');
          github.enterCode(started.code, 'cy');
          const finished = accepted(await driver.continueSignIn({ attempt: started.attempt }));
          if (finished.status !== SignInStatus.SIGNED_IN) assert.fail('Expected Cy to be signed in');
          github.forget();
          await driver.signOut({ session: finished.session });
          return revocations().map(({ status }) => status);
        } finally {
          delete process.env.FILBY_GITHUB_CLIENT_SECRET;
        }
      };
      assert.deepEqual(await signOutWith(' '), []);
      assert.deepEqual(await signOutWith(CLIENT_SECRET), [204]);
    });
  });

  it('keeps tokens and the client secret out of everything it answers and every error it throws', async () => {
    world.restart(undefined, undefined, CLIENT_SECRET);
    const session = await world.signIn('ada');
    const held = [...github.tokens('ada').flatMap(({ access, refresh }) => [access, refresh]), CLIENT_SECRET];
    const answers = JSON.stringify([await changes(session), await world.driver.whoAmI({ session }), await world.driver.getOrigin({ session, server: 'development', namespace: 'default', level: 1 })]);
    github.fail(500);
    const error = await changes(session).then(
      () => assert.fail('Expected the driver to fail'),
      (thrown: Error) => `${thrown.message} ${thrown.stack} ${JSON.stringify(thrown)}`,
    );
    for (const token of held) assert.ok(!answers.includes(token) && !error.includes(token));
    assert.equal(held.length, 3);
  });
});
