import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { ChangeListing, SignInMethod } from '@filby/driver-interface';
import { CLIENT_SECRET } from './fake-github.js';
import { accepted, createWorld, page, type World } from './support.js';

const SLOW = /GitHub did not answer a request to \S+ within 0\.05s$/;

describe('A request that GitHub does not answer', () => {
  const world: World = createWorld({ requestTimeout: '50ms' });
  const changes = (session: string) => world.driver.listChanges({ session, server: 'development', listing: ChangeListing.PRESENT, page });

  beforeEach(() => {
    world.github.reset();
    world.clock.now = Date.parse('2026-12-01T09:00:00Z');
    world.restart({ requestTimeout: '50ms' });
  });

  it('is given up after the request timeout, when reading and when signing in', async () => {
    const session = await world.signIn('ada');
    const release = world.github.stall();
    try {
      await assert.rejects(changes(session), SLOW);
      await assert.rejects(world.driver.signIn({ method: SignInMethod.DEVICE }), SLOW);
    } finally {
      release();
    }
    accepted(await changes(session));
  });

  it('leaves the user signed in when it was the renewal of their token', async () => {
    const session = await world.signIn('ada');
    world.clock.now += 9 * 3_600_000;
    const release = world.github.stall();
    await assert.rejects(changes(session), /GitHub did not answer a request to \/login\/oauth\/access_token within 0\.05s$/);
    release();
    assert.ok(await world.store.get(`session:${session}`));
    accepted(await changes(session));
  });

  it('does not stop the user from signing out when it was the revoking of their token', async () => {
    world.restart({ requestTimeout: '50ms' }, undefined, CLIENT_SECRET);
    const session = await world.signIn('ada');
    const release = world.github.stall();
    await world.driver.signOut({ session });
    release();
    assert.equal(await world.store.get(`session:${session}`), undefined);
  });
});
