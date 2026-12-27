import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import type { Driver } from '@filby/driver-interface';
import { ChangeListing, RefusalReason, SignInMethod, SignInStatus } from '@filby/driver-interface';
import { CLIENT_SECRET } from './fake-github.js';
import { accepted, createWorld, page, refused } from './support.js';

const world = createWorld();
const { github } = world;
const EIGHT_HOURS = 8 * 3_600_000;

const changes = (driver: Driver, session: string) => driver.listChanges({ session, server: 'development', listing: ChangeListing.PRESENT, page });

async function start(driver: Driver) {
  const step = accepted(await driver.signIn({ method: SignInMethod.DEVICE }));
  if (step.status !== SignInStatus.AWAITING_CODE) assert.fail('Expected a code to enter');
  return step;
}

let keys: string[] = [];

function watch() {
  keys = [];
  const { set } = world.store;
  world.store.set = (key, record) => {
    if (!keys.includes(key)) keys.push(key);
    return set(key, record);
  };
}

async function remaining() {
  const held = await Promise.all(keys.map(async (key) => ((await world.store.get(key)) ? [key] : [])));
  return held.flat();
}

async function stored(prefix: string) {
  const [key] = (await remaining()).filter((each) => each.startsWith(prefix));
  if (key === undefined) assert.fail(`Expected the store to hold a record whose key starts with ${prefix}`);
  const record = await world.store.get(key);
  if (!record) assert.fail(`Expected the store to hold ${key}`);
  return record;
}

describe('Two instances of the driver that share a session store', () => {
  let first: Driver;
  let second: Driver;

  beforeEach(() => {
    github.reset();
    world.clock.now = Date.parse('2026-12-01T09:00:00Z');
    first = world.restart();
    watch();
    first = world.another();
    second = world.another();
    world.driver = first;
    github.commit('development', { author: 'ada', message: 'First', changes: { 'migrations/0001.first.yaml': '- first' } });
  });

  it('each honour a session that the other started, with the user and the tokens it holds', async () => {
    const session = await world.signIn('ada');
    assert.deepEqual(accepted(await second.whoAmI({ session })), { id: '1001', name: 'Ada Example', link: 'https://github.com/ada-example' });
    github.forget();
    assert.equal(accepted(await changes(second, session)).items.length, 1);
    const [held] = github.tokens('ada');
    assert.deepEqual([...new Set(github.requests().map(({ token }) => token))], [held?.access]);
  });

  it('keep a session through a restart of the instance that started it', async () => {
    const session = await world.signIn('ada');
    const restarted = world.another();
    assert.equal(accepted(await changes(restarted, session)).items.length, 1);
  });

  it('each refuse a session once the user has signed out on the other, even one it has used', async () => {
    const session = await world.signIn('ada');
    accepted(await changes(second, session));
    await first.signOut({ session });
    github.forget();
    refused(await changes(second, session), RefusalReason.NOT_SIGNED_IN);
    refused(await second.whoAmI({ session }), RefusalReason.NOT_SIGNED_IN);
    assert.deepEqual(await second.access({ session, server: 'development' }), []);
    assert.deepEqual(github.requests(), []);
    assert.deepEqual(await remaining(), []);
  });

  it('finish on one a sign-in that the other started', async () => {
    const step = await start(first);
    assert.equal(accepted(await second.continueSignIn({ attempt: step.attempt })).status, SignInStatus.AWAITING_CODE);
    github.enterCode(step.code, 'ada');
    const finished = accepted(await second.continueSignIn({ attempt: step.attempt }));
    if (finished.status !== SignInStatus.SIGNED_IN) assert.fail('Expected Ada to be signed in');
    assert.equal(accepted(await changes(first, finished.session)).items.length, 1);
    refused(await first.continueSignIn({ attempt: step.attempt }), RefusalReason.NOT_FOUND);
    assert.deepEqual(await remaining(), [`session:${finished.session}`]);
  });

  it('ask GitHub once when both continue the same sign-in at the same moment, and both answer', async () => {
    const step = await start(first);
    github.forget();
    const answers = await Promise.all([first.continueSignIn({ attempt: step.attempt }), second.continueSignIn({ attempt: step.attempt })]);
    assert.equal(github.made(/access_token/), 1);
    for (const each of answers) assert.equal(accepted(each).status, SignInStatus.AWAITING_CODE);
  });

  it('sign the user in once when both continue a sign-in whose code has been entered', async () => {
    const step = await start(first);
    github.enterCode(step.code, 'ada');
    const answers = await Promise.all([first.continueSignIn({ attempt: step.attempt }), second.continueSignIn({ attempt: step.attempt })]);
    assert.deepEqual(answers.map((each) => (each.ok ? each.value.status : each.refusal.reason)).sort(), [RefusalReason.NOT_FOUND, SignInStatus.SIGNED_IN]);
    assert.equal(github.tokens('ada').length, 1);
  });

  it('both ask less often once GitHub has told either to slow down', async () => {
    const step = await start(first);
    github.slowDown(step.code);
    accepted(await first.continueSignIn({ attempt: step.attempt }));
    const next = accepted(await second.continueSignIn({ attempt: step.attempt }));
    if (next.status !== SignInStatus.AWAITING_CODE) assert.fail('Expected to be awaiting the code still');
    assert.equal(next.retryAfterSeconds, 10);
  });

  it('keep a pending sign-in for a minute after its code expires, so that a late request is told the code expired, and a session until its refresh token does', async () => {
    const step = await start(first);
    assert.equal((await stored('attempt:')).expiresAt, new Date(Date.parse(step.expiresAt) + 60_000).toISOString());
    world.clock.now = Date.parse(step.expiresAt);
    github.forget();
    refused(await second.continueSignIn({ attempt: step.attempt }), RefusalReason.CREDENTIALS_REJECTED);
    assert.deepEqual(github.requests(), []);
    assert.deepEqual(await remaining(), []);
    world.clock.now = Date.parse('2026-12-01T09:00:00Z');
  });

  it('keep a session until its refresh token expires', async () => {
    const step = await start(first);
    github.enterCode(step.code, 'ada');
    accepted(await first.continueSignIn({ attempt: step.attempt }));
    assert.equal((await stored('session:')).expiresAt, new Date(world.clock.now + 15_724_800_000).toISOString());
  });

  it('exchange a refresh token once when both find the access token expired at the same moment, and both carry on with the new one', async () => {
    const session = await world.signIn('ada');
    accepted(await changes(second, session));
    const [before] = github.tokens('ada');
    world.clock.now += EIGHT_HOURS;
    github.forget();
    const answers = await Promise.all([changes(first, session), changes(second, session)]);
    for (const each of answers) assert.equal(accepted(each).items.length, 1);
    assert.equal(github.made(/access_token refresh_token/), 1);
    assert.equal(github.made(/./, 401), 0);
    const [after] = github.tokens('ada');
    assert.notEqual(after?.refresh, before?.refresh);
    assert.deepEqual([...new Set(github.requests().filter(({ method }) => method === 'GET').map(({ token }) => token))], [after?.access]);
    assert.equal((await stored('session:')).expiresAt, new Date(world.clock.now + 15_724_800_000).toISOString());
    github.forget();
    for (const each of [first, second]) accepted(await changes(each, session));
    assert.equal(github.made(/access_token refresh_token/), 0);
  });

  it('exchange a refresh token once when GitHub rejects the access token of both early', async () => {
    const session = await world.signIn('ada');
    accepted(await changes(second, session));
    github.revoke('ada', 'access');
    github.forget();
    const answers = await Promise.all([changes(first, session), changes(second, session)]);
    for (const each of answers) accepted(each);
    assert.equal(github.made(/access_token refresh_token/), 1);
  });

  it('use the tokens that the other exchanged a while ago, without an exchange of its own', async () => {
    const session = await world.signIn('ada');
    accepted(await changes(second, session));
    world.clock.now += EIGHT_HOURS;
    accepted(await changes(first, session));
    github.forget();
    accepted(await changes(second, session));
    assert.equal(github.made(/access_token refresh_token/), 0);
    assert.equal(github.made(/./, 401), 0);
  });

  it('both end the session when GitHub will not refresh the token, after one exchange', async () => {
    const session = await world.signIn('ada');
    accepted(await changes(second, session));
    github.revoke('ada', 'both');
    github.forget();
    const answers = await Promise.all([changes(first, session), changes(second, session)]);
    for (const each of answers) refused(each, RefusalReason.NOT_SIGNED_IN);
    assert.equal(github.made(/access_token refresh_token/), 1);
    assert.deepEqual(await remaining(), []);
  });

  it('carry on when the instance that held the session failed before it had exchanged the token', async () => {
    const session = await world.signIn('ada');
    world.clock.now += EIGHT_HOURS;
    let release = () => {};
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    let entered = () => {};
    const holding = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const failing = world.store.exclusively(`session:${session}`, async () => {
      entered();
      await released;
      throw new Error('The instance stopped');
    });
    await holding;
    const answer = changes(second, session);
    release();
    await assert.rejects(failing, /The instance stopped/);
    assert.equal(accepted(await answer).items.length, 1);
    assert.equal(github.made(/access_token refresh_token/), 1);
  });

  it('revoke the tokens at GitHub when the user signs out on an instance that has not seen the session, given a client secret', async () => {
    world.restart(undefined, undefined, CLIENT_SECRET);
    watch();
    const session = await world.signIn('ada');
    github.forget();
    await world.another().signOut({ session });
    assert.deepEqual(github.tokens('ada'), []);
    assert.equal(github.made(/^\/applications\//), 1);
    refused(await world.driver.whoAmI({ session }), RefusalReason.NOT_SIGNED_IN);
    assert.deepEqual(await remaining(), []);
  });

  it('keep tokens out of the keys of the store and out of the session and attempt ids', async () => {
    const step = await start(first);
    const attemptKeys = [...keys];
    github.enterCode(step.code, 'ada');
    accepted(await first.continueSignIn({ attempt: step.attempt }));
    for (const { access, refresh } of github.tokens('ada')) for (const key of [...keys, ...attemptKeys]) assert.ok(!key.includes(access) && !key.includes(refresh));
    for (const key of attemptKeys) assert.doesNotMatch(key, /device/);
  });
});
