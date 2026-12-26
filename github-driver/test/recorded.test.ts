import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { before, describe, it } from 'node:test';
import type { Driver, DriverServer } from '@filby/driver-interface';
import { Access, ChangeListing, DraftState, RefusalReason, ReleaseState, SignInMethod, SignInStatus } from '@filby/driver-interface';
import nock from 'nock';
import { createDriver } from '../src/index.js';
import { accepted, page, refused } from './support.js';

type Recorded = { path: string; status: number; etag?: string; link?: string; body: unknown };

const recorded: Recorded[] = JSON.parse(readFileSync(new URL('../../test/recordings/spike.json', import.meta.url), 'utf8'));
const servers: DriverServer[] = [
  { id: 'first', name: 'First', source: { branch: 'development' } },
  { id: 'second', name: 'Second', source: { branch: 'staging' }, upstream: 'first' },
];
const unrecorded: string[] = [];
const site = 'https://github.com/example/recordings';
const user = { id: '1001', name: 'User 1', link: 'https://github.com/user-1' };
const [seven, five, four, manifest, parks, seed] = ['af58f6fed7f7961ef26b9dc27ca4e68a1868e932', 'f9eb6ae5305f054a5af2b4453e9e94916f4d004d', '986d80e6309dfc12812413747ecab9c8fb06b8a4', '2cecdcb2c3cc6457e2b663fa81bfa2bfbf07816a', '95b94b52812b010ab04488f0cdd48d731de180eb', 'f4d46aa097b4ea48e0aca81da709da08f3c2d64d'] as [string, string, string, string, string, string];

describe('The driver, replaying answers recorded from a repository on GitHub', () => {
  let driver: Driver;
  let session: string;

  before(async () => {
    nock.disableNetConnect();
    nock('https://github.com').post('/login/device/code').reply(200, { device_code: 'replayed', user_code: 'REPL-AYED', verification_uri: 'https://github.com/login/device', expires_in: 899, interval: 5 });
    nock('https://github.com').post('/login/oauth/access_token').reply(200, { access_token: 'replayed-token', token_type: 'bearer', scope: '' });
    nock('https://api.github.com')
      .persist()
      .get(/.*/)
      .reply((uri) => {
        const found = recorded.find(({ path }) => path === uri);
        if (!found) unrecorded.push(uri);
        if (!found) return [404, { message: 'Not Found', status: '404' }];
        return [found.status, found.body as nock.Body, { ...(found.etag && { ETag: found.etag }), ...(found.link && { Link: found.link }) }];
      });
    driver = createDriver({ repository: 'example/recordings', clientId: 'Iv23xxxxxxxxxxxxxxxx' }, servers);
    const started = accepted(await driver.signIn({ method: SignInMethod.DEVICE }));
    if (started.status !== SignInStatus.AWAITING_CODE) assert.fail('Expected a code to enter');
    const finished = accepted(await driver.continueSignIn({ attempt: started.attempt }));
    if (finished.status !== SignInStatus.SIGNED_IN) assert.fail('Expected to be signed in');
    session = finished.session;
  });

  const changes = async (server: string, listing: ChangeListing) => accepted(await driver.listChanges({ session, server, listing, page }));

  it('signs in as the user GitHub names', async () => {
    assert.deepEqual(accepted(await driver.whoAmI({ session })), user);
    assert.deepEqual(await driver.access({ session, server: 'first' }), [Access.READ_CHANGES, Access.READ_DRAFTS]);
  });

  it('reads the first branch as six changes, whether pushed, squashed with trailers or squashed by GitHub', async () => {
    const { items, more } = await changes('first', ChangeListing.PRESENT);
    assert.equal(more, false);
    assert.deepEqual(
      items.map(({ id, title, comment, changeTypes, link, since }) => ({ id, title, comment, changeTypes, link, since })),
      [
        { id: seven, title: 'Seven (#9)', comment: '* Add seven\n\n* Note\n\n---------\n\nCo-authored-by: user-3 <someone@example.com>', changeTypes: ['MIGRATIONS'], link: `${site}/pull/9`, since: '2026-12-26T17:07:52Z' },
        { id: five, title: 'Five', comment: 'Body.', changeTypes: ['MIGRATIONS'], link: `${site}/commit/${five}`, since: '2026-12-26T13:12:11Z' },
        { id: four, title: 'q6-one (#4)', comment: '* Manifest for q6-one\n\n* Add 0004.one.yaml', changeTypes: ['MIGRATIONS'], link: `${site}/pull/4`, since: '2026-12-26T12:53:24Z' },
        { id: manifest, title: 'Add manifest (#2)', comment: 'Body line', changeTypes: [], link: `${site}/pull/2`, since: '2026-12-26T12:53:05Z' },
        { id: parks, title: 'Parks', comment: 'Adds the parks.', changeTypes: ['MIGRATIONS'], link: `${site}/pull/1`, since: '2026-12-26T12:51:27Z' },
        { id: seed, title: 'Seed the migrations', comment: '', changeTypes: ['MIGRATIONS', 'CODE'], link: `${site}/commit/${seed}`, since: '2026-12-26T12:50:56Z' },
      ],
    );
    assert.deepEqual(
      items.map(({ migrations }) => migrations.map(({ name }) => name)),
      [['0007.note.yaml', '0007.seven.yaml'], ['0005.five.yaml', '0005.note.yaml'], ['0004.one.yaml'], [], ['0002.parks.yaml'], ['0000.define-schema.yaml', '0001.initial-vat-rates.yaml']],
    );
    assert.equal(items[4]?.migrations[0]?.link, `${site}/blob/${parks}/migrations/0002.parks.yaml`);
  });

  it('takes the author and the approver from trailers, then from the pull request, then from the commit', async () => {
    const { items } = await changes('first', ChangeListing.PRESENT);
    assert.deepEqual(
      items.map(({ author, approver }) => ({ author, approver })),
      [
        { author: { id: '1002', name: 'user-2', link: 'https://github.com/user-2' }, approver: { id: '1003', name: 'user-3', link: 'https://github.com/user-3' } },
        { author: { id: '1@users.noreply.github.com', name: 'One' }, approver: { id: '2@users.noreply.github.com', name: 'Two' } },
        { author: user, approver: undefined },
        { author: user, approver: undefined },
        { author: { id: '12345', name: 'Derick Example', link: 'https://github.com/derick' }, approver: { id: '23456', name: 'Alan Example', link: 'https://github.com/alan' } },
        { author: user, approver: undefined },
      ],
    );
  });

  it('reads the second branch as the changes a merge commit carried and the change the branch started from', async () => {
    const { items, more } = await changes('second', ChangeListing.PRESENT);
    assert.equal(more, false);
    const carried = { proposer: user, proposedAt: '2026-12-26T12:53:44Z', approvals: [], merger: user };
    assert.deepEqual(
      items.map(({ id, since, release }) => ({ id, since, release })),
      [
        { id: manifest, since: '2026-12-26T12:53:47Z', release: carried },
        { id: parks, since: '2026-12-26T12:53:47Z', release: carried },
        { id: seed, since: '2026-12-26T12:50:56Z', release: undefined },
      ],
    );
  });

  it('offers the second server the changes that only the first branch has', async () => {
    const { items, more } = await changes('second', ChangeListing.AVAILABLE);
    assert.equal(more, false);
    assert.deepEqual(
      items.map(({ id, release }) => ({ id, release })),
      [
        { id: seven, release: undefined },
        { id: five, release: undefined },
        { id: four, release: undefined },
      ],
    );
  });

  it('reads the open pull requests against the first branch as drafts that their author may not approve', async () => {
    const { items, more } = accepted(await driver.listDrafts({ session, server: 'first', page }));
    assert.equal(more, false);
    assert.deepEqual(
      items.map(({ id, title, comment, state, author, proposer, preparedAt, proposedAt, changeTypes, hints, link }) => ({ id, title, comment, state, author, proposer, preparedAt, proposedAt, changeTypes, hints, link })),
      [
        { id: '5', title: 'q6-two', comment: '', state: DraftState.PROPOSED, author: user, proposer: user, preparedAt: '2026-12-26T12:53:22Z', proposedAt: '2026-12-26T12:53:22Z', changeTypes: ['MIGRATIONS'], hints: { mayApprove: false }, link: `${site}/pull/5` },
        { id: '3', title: 'q2-own', comment: '', state: DraftState.PROPOSED, author: user, proposer: user, preparedAt: '2026-12-26T12:53:10Z', proposedAt: '2026-12-26T12:53:10Z', changeTypes: ['MIGRATIONS'], hints: { mayApprove: false }, link: `${site}/pull/3` },
      ],
    );
    assert.deepEqual(items[0]?.migrations, [{ namespace: 'default', level: 4, name: '0004.two.yaml', link: `${site}/blob/c69fa4e087249696d3218782d5ca76b0790cf311/migrations/0004.two.yaml` }]);
  });

  it('reads the merged pull request against the second branch as a release', async () => {
    const { items, more } = accepted(await driver.listReleases({ session, server: 'second', page }));
    assert.equal(more, false);
    const [release] = items;
    assert.deepEqual(
      { ...release, changes: release?.changes.map(({ id }) => id) },
      { id: '6', server: 'second', state: ReleaseState.MERGED, changes: [manifest, parks], link: `${site}/pull/6`, proposer: user, proposedAt: '2026-12-26T12:53:44Z', approvals: [], merger: user, mergedAt: '2026-12-26T12:53:48Z', hints: { mayApprove: false } },
    );
  });

  it('reads the package version of a change from package.json at its commit', async () => {
    for (const change of [five, seed]) assert.deepEqual(accepted(await driver.getPackageVersion({ session, server: 'second', change })), { version: '1.0.0' });
  });

  it('finds the origin of a migration on each server that has it', async () => {
    const onFirst = accepted(await driver.getOrigin({ session, server: 'first', namespace: 'default', level: 2 }));
    assert.deepEqual(onFirst, {
      migration: { namespace: 'default', level: 2, name: '0002.parks.yaml', link: `${site}/blob/${parks}/migrations/0002.parks.yaml` },
      author: { id: '12345', name: 'Derick Example', link: 'https://github.com/derick' },
      authoredAt: '2026-12-26T12:51:27Z',
      approver: { id: '23456', name: 'Alan Example', link: 'https://github.com/alan' },
      link: `${site}/pull/1`,
    });
    const onSecond = accepted(await driver.getOrigin({ session, server: 'second', namespace: 'default', level: 2 }));
    assert.deepEqual(onSecond, { ...onFirst, release: { proposer: user, proposedAt: '2026-12-26T12:53:44Z', approvals: [], merger: user } });
    refused(await driver.getOrigin({ session, server: 'second', namespace: 'default', level: 4 }), RefusalReason.NOT_FOUND);
    assert.deepEqual(accepted(await driver.getOrigin({ session, server: 'first', namespace: 'default', level: 4 })).author, user);
  });

  it('asked for nothing that was not recorded', () => {
    assert.deepEqual(unrecorded, []);
  });
});
