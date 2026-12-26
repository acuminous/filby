import assert from 'node:assert/strict';
import { before, describe, it } from 'node:test';
import { ChangeListing } from '@filby/driver-interface';
import { accepted, createWorld, ids, pipeline } from './support.js';

const world = createWorld();
const { github } = world;
const page = { number: 1, size: 20 };
const shas: string[] = [];

function change(): string {
  const sha = github.commit('development', { author: 'ada', message: `Change ${shas.length + 1}`, changes: { 'src/index.js': `// ${shas.length + 1}` } });
  shas.unshift(sha);
  return sha;
}

function release(base: string, head: string): string {
  const number = github.open({ base, user: 'ada', title: `Release to ${base}`, head });
  github.review(number, 'ben', 'APPROVED');
  return github.accept(number, { by: 'ada', method: 'merge', message: `Release to ${base}` });
}

async function asking<Value>(read: (session: string) => Promise<Value>): Promise<{ value: Value; lists: string[] }> {
  const session = await world.signIn('ben');
  github.forget();
  const value = await read(session);
  const lists = github
    .requests()
    .filter(({ path }) => /\/(commits|pulls)\?|\/compare\//.test(path) && !/\/commits\/[0-9a-f]{40}\/pulls/.test(path))
    .map(({ path }) => path.replace('/repos/example/reference-data', '').replace(/[0-9a-f]{40}/g, (sha) => `<${shas.indexOf(sha) < 0 ? 'merge' : `change ${shas.length - shas.indexOf(sha)}`}>`));
  return { value, lists };
}

describe('The first page of each list, on a branch of 420 changes with 150 releases and 130 drafts', () => {
  before(() => {
    github.reset();
    world.restart({}, pipeline);
    const first = change();
    github.branch('staging', first);
    github.branch('production', first);
    for (let number = 1; number <= 150; number += 1) {
      change();
      const merge = release('staging', change());
      if (number === 50 || number === 100) release('production', merge);
    }
    while (shas.length < 420) change();
    for (let number = 1; number <= 130; number += 1) github.open({ base: 'development', user: 'ben', title: `Draft ${number}`, changes: { [`src/draft-${number}.js`]: '//' } });
  });

  const numbers = (items: { id: string }[]) => ids(items).map((id) => shas.length - shas.indexOf(id));
  const descending = (from: number) => Array.from({ length: page.size }, (_, index) => from - index);
  const changes = (server: string, listing: ChangeListing, given = page) => asking(async (session) => accepted(await world.driver.listChanges({ session, server, listing, page: given })));

  it('reads one page of commits for the changes on the first server', async () => {
    const { value, lists } = await changes('development', ChangeListing.PRESENT);
    assert.deepEqual(numbers(value.items), descending(420));
    assert.equal(value.more, true);
    assert.deepEqual(lists, ['/commits?sha=development&per_page=100']);
  });

  it('reads one page of commits further back for each hundred changes', async () => {
    const { value, lists } = await changes('development', ChangeListing.PRESENT, { number: 11, size: 20 });
    assert.deepEqual(numbers(value.items), descending(220));
    assert.deepEqual(lists, ['/commits?sha=development&per_page=100', '/commits?sha=<change 320>&per_page=100', '/commits?sha=<change 220>&per_page=100']);
  });

  it('finds where a later server is with one comparison, and reads one page of its commits for the changes it has', async () => {
    const { value, lists } = await changes('staging', ChangeListing.PRESENT);
    assert.deepEqual(numbers(value.items), descending(301));
    assert.equal(value.more, true);
    assert.ok(value.items.every(({ release: carried }) => carried !== undefined));
    assert.deepEqual(lists, ['/compare/development...staging?per_page=1', '/commits?sha=staging&per_page=100']);
  });

  it('reads one comparison and one page of commits for the changes available to a later server', async () => {
    const { value, lists } = await changes('staging', ChangeListing.AVAILABLE);
    assert.deepEqual(numbers(value.items), descending(420));
    assert.equal(value.more, true);
    assert.deepEqual(lists, ['/compare/development...staging?per_page=1', '/commits?sha=development&per_page=100']);
    const last = await changes('staging', ChangeListing.AVAILABLE, { number: 6, size: 20 });
    assert.deepEqual(numbers(last.value.items), descending(320).slice(0, 19));
    assert.equal(last.value.more, false);
    assert.deepEqual(last.lists, ['/compare/development...staging?per_page=1', '/commits?sha=development&per_page=100', '/commits?sha=<change 320>&per_page=100']);
  });

  it('reads the changes of the last server with a comparison for each of its releases on the page', async () => {
    const present = await changes('production', ChangeListing.PRESENT);
    assert.deepEqual(numbers(present.value.items), descending(201));
    assert.ok(present.value.items.every(({ release: carried }) => carried !== undefined));
    assert.deepEqual(present.lists, ['/compare/development...production?per_page=1', '/commits?sha=production&per_page=100', '/compare/development...<merge>?per_page=1', '/commits?sha=<merge>&per_page=100', '/compare/development...<merge>?per_page=1']);
    const available = await changes('production', ChangeListing.AVAILABLE);
    assert.deepEqual(numbers(available.value.items), descending(301));
    assert.ok(available.value.items.every(({ release: carried }) => carried !== undefined));
    assert.deepEqual(available.lists, ['/compare/development...production?per_page=1', '/compare/development...staging?per_page=1', '/commits?sha=staging&per_page=100']);
  });

  it('reads one page of pull requests for the drafts', async () => {
    const { value, lists } = await asking(async (session) => accepted(await world.driver.listDrafts({ session, server: 'development', page })));
    assert.deepEqual(
      value.items.map(({ title }) => title),
      descending(130).map((number) => `Draft ${number}`),
    );
    assert.equal(value.more, true);
    assert.deepEqual(lists, ['/pulls?state=open&base=development&sort=created&direction=desc&per_page=100']);
    const last = await asking(async (session) => accepted(await world.driver.listDrafts({ session, server: 'development', page: { number: 7, size: 20 } })));
    assert.equal(last.value.items.length, 10);
    assert.equal(last.value.more, false);
    assert.equal(last.lists.length, 2);
  });

  it('reads one page of pull requests and one page of commits for the releases', async () => {
    const { value, lists } = await asking(async (session) => accepted(await world.driver.listReleases({ session, server: 'staging', page })));
    assert.equal(value.items.length, 20);
    assert.ok(value.items.every(({ changes: carried }) => carried.length === 2));
    assert.deepEqual(numbers(value.items[0]?.changes ?? []), [301, 300]);
    assert.equal(value.more, true);
    assert.deepEqual(lists, ['/commits?sha=staging&per_page=100', '/pulls?state=all&base=staging&sort=created&direction=desc&per_page=100']);
  });
});
