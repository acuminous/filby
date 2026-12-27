import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import { ChangeListing, RefusalReason, SignInMethod, SignInStatus } from '@filby/driver-interface';
import { addressesFor } from '../src/addresses.js';
import { fromTrailer, toTrailer } from '../src/message.js';
import { CLIENT_ID, CLIENT_SECRET } from './fake-github.js';
import { accepted, createWorld, page, refused, servers } from './support.js';

const site = 'https://github.example.com';
const world = createWorld({ host: 'github.example.com' }, servers, { site, api: `${site}/api/v3`, graphql: `${site}/api/graphql` });
const { github } = world;
const repository = `${site}/${github.repository}`;
const ada = { id: '1001', name: 'Ada Example', link: `${site}/ada-example` };
const ben = { id: '1002', name: 'Ben Example', link: `${site}/ben-example` };
const asked: string[] = [];
const fetched = globalThis.fetch;

globalThis.fetch = (input, init) => {
  asked.push(String(input instanceof Request ? input.url : input));
  return fetched(input, init);
};

function linksIn(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(linksIn);
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([key, held]) => (key === 'link' && typeof held === 'string' ? [held] : linksIn(held)));
}

describe('A driver that is given a host', () => {
  beforeEach(() => {
    github.reset();
    world.restart();
    asked.length = 0;
    github.commit('development', { author: 'ada', message: 'Seed', changes: { 'migrations/0001.seed.yaml': '- seed' } });
    github.branch('staging', 'development');
  });

  it('signs in at the host, and asks its REST API and its GraphQL API at the addresses of GitHub Enterprise Server', async () => {
    const started = accepted(await world.driver.signIn({ method: SignInMethod.DEVICE }));
    if (started.status !== SignInStatus.AWAITING_CODE) assert.fail('Expected a code to enter');
    assert.equal(started.link, `${site}/login/device`);
    github.enterCode(started.code, 'ben');
    const finished = accepted(await world.driver.continueSignIn({ attempt: started.attempt }));
    if (finished.status !== SignInStatus.SIGNED_IN) assert.fail('Expected Ben to be signed in');
    assert.deepEqual(finished.user, ben);

    const draft = String(github.open({ base: 'development', user: 'ben', title: 'Parks', draft: true, changes: { 'migrations/0002.parks.yaml': '- parks' } }));
    accepted(await world.driver.proposeDraft({ session: finished.session, server: 'development', draft }));
    world.clock.now += 8 * 60 * 60 * 1000;
    accepted(await world.driver.whoAmI({ session: finished.session }));
    accepted(await world.driver.listDrafts({ session: finished.session, server: 'development', page }));

    assert.deepEqual(asked.slice(0, 3), [`${site}/login/device/code`, `${site}/login/oauth/access_token`, `${site}/api/v3/user`]);
    assert.equal(asked.filter((url) => url === `${site}/login/oauth/access_token`).length, 2);
    assert.ok(asked.includes(`${site}/api/graphql`));
    assert.ok(asked.includes(`${site}/api/v3/repos/${github.repository}`));
    assert.deepEqual(
      asked.filter((url) => !url.startsWith(`${site}/login/`) && !url.startsWith(`${site}/api/v3/`) && url !== `${site}/api/graphql`),
      [],
    );
  });

  it('revokes the tokens of a user who signs out at the REST API of the host', async () => {
    world.restart({ host: 'github.example.com' }, servers, CLIENT_SECRET);
    const session = await world.signIn('ben');
    github.forget();
    await world.driver.signOut({ session });
    assert.deepEqual(github.requests().map(({ method, path, status }) => [method, path, status]), [['DELETE', `/applications/${CLIENT_ID}/token`, 204]]);
    assert.deepEqual(github.tokens('ben'), []);
  });

  it('follows the next page of a list at the host', async () => {
    const session = await world.signIn('ada');
    const changes = Object.fromEntries(Array.from({ length: 101 }, (_, index) => [`migrations/${String(index + 2).padStart(4, '0')}.change.yaml`, '- change']));
    const draft = String(github.open({ base: 'development', user: 'ben', title: 'Many', draft: true, changes }));
    assert.equal(accepted(await world.driver.getDraft({ session, server: 'development', draft })).migrations.length, 101);
  });

  it('gives every link at the host, and reads back the people it wrote on a merged draft', async () => {
    const sessions = { ada: await world.signIn('ada'), ben: await world.signIn('ben') };
    const draft = String(github.open({ base: 'development', user: 'ben', title: 'Parks', body: 'Adds two parks', draft: true, changes: { 'migrations/0002.parks.yaml': '- parks' } }));
    const orphan = github.open({ base: 'development', user: 'ben', title: 'Prices', draft: true, changes: { 'migrations/0003.prices.yaml': '- prices' } });
    github.pull(orphan).ghost = true;
    const drafts = accepted(await world.driver.listDrafts({ session: sessions.ada, server: 'development', page })).items;
    accepted(await world.driver.proposeDraft({ session: sessions.ben, server: 'development', draft }));
    accepted(await world.driver.approveDraft({ session: sessions.ada, server: 'development', draft }));
    const merged = accepted(await world.driver.mergeDraft({ session: sessions.ada, server: 'development', draft }));

    const message = github.written().find(({ path }) => path.endsWith('/merge'))?.body?.commit_message;
    assert.equal(message, `Adds two parks\n\nAuthored-by: Ben Example <1002+ben-example@users.noreply.github.example.com>\nApproved-by: Ada Example <1001+ada-example@users.noreply.github.example.com>\nDraft: ${repository}/pull/${draft}`);
    world.restart();
    const again = await world.signIn('ada');
    const [change] = accepted(await world.driver.listChanges({ session: again, server: 'staging', listing: ChangeListing.AVAILABLE, page })).items;
    assert.equal(change?.id, merged.id);
    assert.deepEqual(change?.author, ben);
    assert.deepEqual(change?.approver, ada);
    assert.equal(change?.link, `${repository}/pull/${draft}`);
    assert.equal(change?.migrations[0]?.link, `${repository}/blob/${merged.id}/migrations/0002.parks.yaml`);

    github.refuseBranches(true);
    const unmade = refused(await world.driver.proposeRelease({ session: again, server: 'staging', upTo: merged.id }), RefusalReason.NOT_PERMITTED);
    assert.equal(unmade.link, `${repository}/commit/${merged.id}`);
    github.refuseBranches(false);
    const release = accepted(await world.driver.proposeRelease({ session: again, server: 'staging', upTo: merged.id }));
    const origin = accepted(await world.driver.getOrigin({ session: again, server: 'development', namespace: 'default', level: 2 }));
    github.setAccess('ben', 'none');
    const refusal = refused(await world.driver.listChanges({ session: await world.signIn('ben'), server: 'development', listing: ChangeListing.PRESENT, page }), RefusalReason.NOT_PERMITTED);
    assert.equal(refusal.link, repository);
    const links = linksIn([drafts, merged, change, unmade, release, origin, refusal]);
    assert.ok(links.includes(`${site}/ghost`));
    assert.ok(links.length > 10);
    assert.deepEqual(
      links.filter((link) => !link.startsWith(`${site}/`)),
      [],
    );
  });
});

describe('The addresses of a host', () => {
  it('are those of GitHub.com when no host is given', () => {
    assert.deepEqual(addressesFor('github.com'), { site: 'https://github.com', rest: 'https://api.github.com', graphql: 'https://api.github.com/graphql', deviceCode: 'https://github.com/login/device/code', token: 'https://github.com/login/oauth/access_token', noreply: 'users.noreply.github.com' });
  });

  it('put the APIs of GitHub Enterprise Server under /api on the host', () => {
    assert.deepEqual(addressesFor('github.example.com'), { site: 'https://github.example.com', rest: 'https://github.example.com/api/v3', graphql: 'https://github.example.com/api/graphql', deviceCode: 'https://github.example.com/login/device/code', token: 'https://github.example.com/login/oauth/access_token', noreply: 'users.noreply.github.example.com' });
  });

  it('put the APIs of GitHub Enterprise Cloud with data residency on the api subdomain of the host', () => {
    assert.deepEqual(addressesFor('octocorp.ghe.com'), { site: 'https://octocorp.ghe.com', rest: 'https://api.octocorp.ghe.com', graphql: 'https://api.octocorp.ghe.com/graphql', deviceCode: 'https://octocorp.ghe.com/login/device/code', token: 'https://octocorp.ghe.com/login/oauth/access_token', noreply: 'users.noreply.octocorp.ghe.com' });
  });

  it('read a person from the line written for the same host, and not from a line written for another', () => {
    const account = { id: 1001, login: 'ada-example' };
    for (const host of ['github.com', 'github.example.com', 'octocorp.ghe.com']) {
      const addresses = addressesFor(host);
      const [, value = ''] = toTrailer('Authored-by', 'Ada Example', account, addresses).split(': ');
      assert.deepEqual(fromTrailer(value, addresses), { id: '1001', name: 'Ada Example', link: `https://${host}/ada-example` });
    }
    const [, elsewhere = ''] = toTrailer('Authored-by', 'Ada Example', account, addressesFor('github.com')).split(': ');
    assert.deepEqual(fromTrailer(elsewhere, addressesFor('github.example.com')), { id: '1001+ada-example@users.noreply.github.com', name: 'Ada Example' });
  });
});
