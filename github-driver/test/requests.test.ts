import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import type { Result } from '@filby/driver-interface';
import { ChangeListing, RefusalReason } from '@filby/driver-interface';
import { accepted, createWorld, page, refused } from './support.js';

const world = createWorld();
const { github } = world;

let session: string;

function change(number: number): string {
  return github.commit('development', { author: 'ada', message: `Change ${number}`, changes: { [`migrations/000${number}.change.yaml`]: `- ${number}`, 'package.json': `{ "version": "1.0.${number}" }` } });
}

async function everything(as = session) {
  const { driver } = world;
  const present = accepted(await driver.listChanges({ session: as, server: 'development', listing: ChangeListing.PRESENT, page }));
  const reads: unknown[] = [
    present,
    accepted(await driver.listChanges({ session: as, server: 'staging', listing: ChangeListing.PRESENT, page })),
    accepted(await driver.listChanges({ session: as, server: 'staging', listing: ChangeListing.AVAILABLE, page })),
    accepted(await driver.listDrafts({ session: as, server: 'development', page })),
    accepted(await driver.listReleases({ session: as, server: 'staging', page })),
    accepted(await driver.waiting({ session: as, server: 'staging' })),
    await driver.access({ session: as, server: 'staging' }),
    accepted(await driver.getOrigin({ session: as, server: 'staging', namespace: 'default', level: 2 })),
  ];
  for (const { id } of present.items) reads.push(accepted(await driver.getPackageVersion({ session: as, server: 'development', change: id })));
  return reads;
}

describe('The requests the driver makes to GitHub', () => {
  beforeEach(async () => {
    github.reset();
    world.clock.now = Date.parse('2026-12-01T09:00:00Z');
    world.restart();
    session = await world.signIn('ada');
    const one = change(1);
    github.branch('staging', one);
    const two = change(2);
    change(3);
    const release = github.open({ base: 'staging', user: 'ada', title: 'Release to staging', head: two });
    github.review(release, 'ben', 'APPROVED');
    github.accept(release, { by: 'ada', method: 'merge', message: 'Release to staging' });
    const draft = github.open({ base: 'development', user: 'ben', title: 'Parks', changes: { 'migrations/0004.parks.yaml': '- parks' } });
    github.review(draft, 'ada', 'APPROVED');
    github.open({ base: 'staging', user: 'ben', title: 'Release to staging', head: 'development' });
  });

  it('are all conditional and all answered as not modified when nothing has changed since the last reading', async () => {
    const first = await everything();
    github.forget();
    const second = await everything();
    assert.deepEqual(second, first);
    const made = github.requests();
    assert.deepEqual(made.filter(({ status }) => status !== 304).map(({ path, conditional }) => ({ path, conditional })), []);
    assert.deepEqual([...new Set(made.map(({ status }) => status))], [304]);
    assert.ok(made.every(({ conditional }) => conditional));
    assert.equal(github.made(/\/commits\/[0-9a-f]{40}/), 0);
    assert.equal(github.made(/\/contents\//), 0);
    assert.equal(github.made(/\/users\//), 0);
  });

  it('send the entity tag that GitHub gave with the answer they hold', async () => {
    const read = () => world.driver.listChanges({ session, server: 'development', listing: ChangeListing.PRESENT, page });
    await read();
    github.forget();
    await read();
    assert.deepEqual(
      github.requests().map(({ path, status, conditional }) => ({ path, status, conditional })),
      [{ path: '/repos/example/reference-data/commits?sha=development&per_page=100', status: 304, conditional: true }],
    );
  });

  it('read only what is new when a change arrives', async () => {
    await everything();
    const four = change(4);
    github.forget();
    const [present] = await everything();
    assert.equal((present as { items: { id: string }[] }).items[0]?.id, four);
    assert.equal(github.made(/\/commits\/[0-9a-f]{40}$/), 1);
    assert.equal(github.made(/\/commits\/[0-9a-f]{40}\/pulls/), 1);
    assert.equal(github.made(/\/contents\/package\.json/), 1);
    assert.equal(github.made(/\/commits\?sha=[0-9a-f]{40}/), 0);
  });

  it('ask once when the same thing is read twice at the same moment', async () => {
    github.forget();
    const read = () => world.driver.listChanges({ session, server: 'development', listing: ChangeListing.PRESENT, page });
    const [one, two] = await Promise.all([read(), read()]);
    assert.deepEqual(one, two);
    const paths = github.requests().map(({ path }) => path);
    assert.deepEqual([...new Set(paths)].length, paths.length);
  });

  it('are made for each user with their own token, and nothing one user read is given to another', async () => {
    await everything();
    const inRepository = (paths: Iterable<string>) => [...new Set(paths)].filter((path) => path.startsWith('/repos/')).sort();
    const adaPaths = inRepository(github.requests().map(({ path }) => path));
    const [{ access: adaToken } = { access: '' }] = github.tokens('ada');
    github.forget();
    const other = await world.signIn('ben');
    github.forget();
    await everything(other);
    const made = github.requests();
    const [{ access: benToken } = { access: '' }] = github.tokens('ben');
    assert.deepEqual([...new Set(made.map(({ token }) => token))], [benToken]);
    assert.notEqual(benToken, adaToken);
    const firstAnswers = new Map<string, number>();
    for (const { path, status } of made) if (!firstAnswers.has(path)) firstAnswers.set(path, status);
    assert.deepEqual([...new Set(firstAnswers.values())], [200]);
    assert.deepEqual(inRepository(firstAnswers.keys()), adaPaths);
    github.setAccess('ben', 'none');
    world.clock.now += 31_000;
    refused(await world.driver.listChanges({ session: other, server: 'development', listing: ChangeListing.PRESENT, page }), RefusalReason.NOT_PERMITTED);
    refused(await world.driver.getPackageVersion({ session: other, server: 'development', change: github.head('development') as string }), RefusalReason.NOT_PERMITTED);
  });

  it('ask whether the user can read the repository again after half a minute', async () => {
    const read = () => world.driver.access({ session, server: 'development' });
    await read();
    github.forget();
    await read();
    world.clock.now += 29_000;
    await read();
    assert.equal(github.made(/\/repos\/example\/reference-data$/), 0);
    world.clock.now += 2_000;
    await read();
    assert.equal(github.made(/\/repos\/example\/reference-data$/, 304), 1);
  });

  it('fail with the time the limit resets when GitHub limits them', async () => {
    github.limit(true);
    await assert.rejects(world.driver.listChanges({ session, server: 'development', listing: ChangeListing.PRESENT, page }), /GitHub is limiting requests until 2026-11-01T10:00:00\.000Z/);
    github.limit(false);
    accepted(await world.driver.listChanges({ session, server: 'development', listing: ChangeListing.PRESENT, page }));
  });

  it('fail when GitHub fails, and work again when it recovers', async () => {
    github.fail(502);
    await assert.rejects(world.driver.listChanges({ session, server: 'development', listing: ChangeListing.PRESENT, page }), /GitHub answered 502/);
    await assert.rejects(world.driver.access({ session, server: 'development' }), /GitHub answered 502/);
    github.fail(undefined);
    assert.equal(accepted(await world.driver.listChanges({ session, server: 'development', listing: ChangeListing.PRESENT, page })).items.length, 3);
  });
});

describe('What the driver does not do yet', () => {
  beforeEach(async () => {
    github.reset();
    world.restart();
    session = await world.signIn('ada');
    change(1);
  });

  it('is refused for a signed-in user, with a link to the repository', async () => {
    const { driver } = world;
    const draft = { session, server: 'development', draft: '1' };
    const release = { session, server: 'staging', release: '1' };
    const attempts: Promise<Result<unknown>>[] = [driver.proposeDraft(draft), driver.approveDraft(draft), driver.mergeDraft(draft), driver.withdrawDraft(draft), driver.proposeRelease({ session, server: 'staging', upTo: 'a change' }), driver.approveRelease(release), driver.mergeRelease(release), driver.withdrawRelease(release)];
    for (const attempt of attempts) {
      const refusal = refused(await attempt, RefusalReason.OTHER);
      assert.match(refusal.message, /^This version of the GitHub driver cannot (propose|approve|merge|withdraw) a (draft|release)\. Use GitHub itself$/);
      assert.equal(refusal.link, 'https://github.com/example/reference-data');
    }
  });

  it('is refused as not signed in without a session, and as not found for a server the driver was not given', async () => {
    refused(await world.driver.proposeDraft({ server: 'development', draft: '1' }), RefusalReason.NOT_SIGNED_IN);
    refused(await world.driver.mergeRelease({ server: 'staging', release: '1' }), RefusalReason.NOT_SIGNED_IN);
    refused(await world.driver.approveRelease({ session, server: 'elsewhere', release: '1' }), RefusalReason.NOT_FOUND);
  });

  it('is never in the access of a user, and nothing waits for them', async () => {
    github.open({ base: 'development', user: 'ben', title: 'Parks', changes: { 'src/index.js': '//' } });
    assert.deepEqual(await world.driver.access({ session, server: 'development' }), ['READ_CHANGES', 'READ_DRAFTS']);
    assert.deepEqual(await world.driver.access({ session, server: 'staging' }), ['READ_CHANGES']);
    assert.deepEqual(await world.driver.access({ session, server: 'elsewhere' }), []);
    assert.deepEqual(await world.driver.access({ server: 'development' }), []);
    assert.deepEqual(accepted(await world.driver.waiting({ session, server: 'development' })), { toPropose: false, toApprove: false, toMerge: false });
    assert.deepEqual(accepted(await world.driver.waiting({ session, server: 'staging' })), { toPropose: false, toApprove: false, toMerge: false });
    refused(await world.driver.waiting({ session, server: 'elsewhere' }), RefusalReason.NOT_FOUND);
    refused(await world.driver.waiting({ server: 'staging' }), RefusalReason.NOT_SIGNED_IN);
  });
});
