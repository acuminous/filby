import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { configure } from '../src/configure.js';
import { createGitHub, HELD_LIMIT } from '../src/github.js';
import { createHistory } from '../src/history.js';
import { heldIn } from '../src/sessions.js';
import type { Server, Session } from '../src/types.js';
import { CLIENT_ID } from './fake-github.js';
import { createWorld, servers } from './support.js';

const world = createWorld();
const { github: fake } = world;
const configuration = configure({ repository: fake.repository, clientId: CLIENT_ID }, servers, { now: () => world.clock.now, sessionStore: world.store });
const github = createGitHub(configuration);
const history = createHistory(configuration, github);
const [development] = configuration.servers as [Server];

async function sessionFor(user: string): Promise<Session> {
  const id = await world.signIn(user);
  const record = await world.store.get(`session:${id}`);
  if (!record) assert.fail('Expected the store to hold the session');
  return { id, ...heldIn(record), ended: false, seenAt: world.clock.now, cache: new Map(), inflight: new Map(), memo: new Map(), commits: new Map(), known: new Set() };
}

describe('What the driver holds for a session', () => {
  beforeEach(() => {
    fake.reset();
  });

  it('does not include that a commit was missing, so the commit is found once GitHub returns it', async () => {
    const session = await sessionFor('ada');
    fake.commit('development', { author: 'ada', message: 'First' });
    const sha = fake.commit('development', { author: 'ada', message: 'Second' });
    fake.answerNext(/\/commits\?sha=/, [422, { message: 'No commit found for SHA' }]);
    assert.equal(await history.load(session, sha), undefined);
    assert.equal((await history.load(session, sha))?.message, 'Second');
  });

  it('is limited, and a commit it no longer holds is read again', async () => {
    const session = await sessionFor('ada');
    const length = HELD_LIMIT + 150;
    for (let number = 0; number < length; number += 1) fake.commit('development', { author: 'ada', message: `Change ${number}` });
    const walked = async () => {
      let count = 0;
      for await (const _ of history.present(session, development)) count += 1;
      return count;
    };
    assert.equal(await walked(), length);
    assert.deepEqual([session.commits.size, session.known.size], [HELD_LIMIT, HELD_LIMIT]);
    assert.equal(await walked(), length);
    assert.deepEqual([session.commits.size, session.known.size], [HELD_LIMIT, HELD_LIMIT]);

    const read = (key: number) => github.once(session, `key ${key}`, async () => key);
    for (let key = 0; key <= HELD_LIMIT; key += 1) await read(key);
    assert.equal(session.memo.size, HELD_LIMIT);
    assert.equal(session.memo.has('key 0'), false);
    assert.equal(await read(0), 0);
    assert.ok(session.cache.size <= HELD_LIMIT);
  });
});
