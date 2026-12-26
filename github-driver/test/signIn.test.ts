import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { ChangeListing, RefusalReason, SignInMethod, SignInStatus } from '@filby/driver-interface';
import { accepted, createWorld, page, refused } from './support.js';

const world = createWorld();
const { github } = world;

async function start() {
  const step = accepted(await world.driver.signIn({ method: SignInMethod.DEVICE }));
  if (step.status !== SignInStatus.AWAITING_CODE) assert.fail('Expected a code to enter');
  return step;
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

  it('keeps tokens out of everything it answers and every error it throws', async () => {
    const session = await world.signIn('ada');
    const held = github.tokens('ada').flatMap(({ access, refresh }) => [access, refresh]);
    const answers = JSON.stringify([await changes(session), await world.driver.whoAmI({ session }), await world.driver.getOrigin({ session, server: 'development', namespace: 'default', level: 1 })]);
    github.fail(500);
    const error = await changes(session).then(
      () => assert.fail('Expected the driver to fail'),
      (thrown: Error) => `${thrown.message} ${thrown.stack} ${JSON.stringify(thrown)}`,
    );
    for (const token of held) assert.ok(!answers.includes(token) && !error.includes(token));
    assert.equal(held.length, 2);
  });
});
