import assert from 'node:assert/strict';
import { beforeEach, describe, it } from 'node:test';
import type { Change, Page } from '@filby/driver-interface';
import { ChangeListing, ChangeType, RefusalReason } from '@filby/driver-interface';
import { accepted, createWorld, ids, page, refused } from './support.js';

const world = createWorld({ migrations: [{ folder: 'migrations' }, { folder: 'prices/migrations', namespace: 'prices' }] });
const { github } = world;
const repository = `https://github.com/${github.repository}`;
const ada = { id: '1001', name: 'Ada Example', link: 'https://github.com/ada-example' };
const ben = { id: '1002', name: 'Ben Example', link: 'https://github.com/ben-example' };

let session: string;

async function present(given = page): Promise<Page<Change>> {
  return accepted(await world.driver.listChanges({ session, server: 'development', listing: ChangeListing.PRESENT, page: given }));
}

describe('The changes on the first server', () => {
  beforeEach(async () => {
    github.reset();
    world.restart();
    session = await world.signIn('ada');
  });

  it('are the commits on the first-parent line of its branch, so a merged pull request is one change', async () => {
    const direct = github.commit('development', { author: 'ada', message: 'Seed the migrations', changes: { 'migrations/0001.seed.yaml': '- seed' } });
    const number = github.open({ base: 'development', user: 'ben', title: 'Parks', changes: { 'migrations/0002.parks.yaml': '- parks' } });
    const side = github.push(number, { author: 'ben', message: 'More parks', changes: { 'migrations/0003.more-parks.yaml': '- more' } });
    const merged = github.accept(number, { by: 'ada', method: 'merge', message: 'Merge pull request #1\n\nParks' });
    const squashed = github.accept(github.open({ base: 'development', user: 'ada', title: 'Prices', changes: { 'src/prices.js': '// prices' } }), { by: 'ada', method: 'squash', message: 'Prices (#2)' });
    const { items, more } = await present();
    assert.equal(more, false);
    assert.deepEqual(ids(items), [squashed, merged, direct]);
    assert.ok(!ids(items).includes(side));
    assert.deepEqual(
      items[1]?.migrations.map(({ name }) => name),
      ['0002.parks.yaml', '0003.more-parks.yaml'],
    );
  });

  it('have a title from the first line of the commit message and a comment from the rest', async () => {
    github.commit('development', { author: 'ada', message: 'Parks\n\nAdds the parks.\n\nOpening dates follow.', changes: { 'migrations/0001.parks.yaml': '- parks' } });
    github.commit('development', { author: 'ada', message: 'Only a title', changes: { 'src/index.js': '//' } });
    const { items } = await present();
    assert.deepEqual(
      items.map(({ title, comment }) => ({ title, comment })),
      [
        { title: 'Only a title', comment: '' },
        { title: 'Parks', comment: 'Adds the parks.\n\nOpening dates follow.' },
      ],
    );
  });

  it('say whether they add migrations, change anything outside the migrations folders, edit what the migrations folders already hold, or several of these', async () => {
    const changed = async (changes: Record<string, string | null>) => {
      const id = github.commit('development', { author: 'ada', message: 'A change', changes });
      const found = (await present()).items.find((each) => each.id === id);
      return { types: found?.changeTypes, migrations: found?.migrations.map(({ namespace, level, name }) => `${namespace} ${level} ${name}`) };
    };
    assert.deepEqual(await changed({ 'migrations/0001.parks.yaml': '- parks' }), { types: [ChangeType.MIGRATIONS], migrations: ['default 1 0001.parks.yaml'] });
    assert.deepEqual(await changed({ 'src/index.js': '//', 'package.json': '{ "version": "1.0.1" }' }), { types: [ChangeType.CODE], migrations: [] });
    assert.deepEqual(await changed({ 'prices/migrations/0001.prices.sql': 'select 1', 'migrations/0012.b.yml': '- b', 'migrations/0011.a.json': '[]', 'README.md': '# Read me' }), { types: [ChangeType.MIGRATIONS, ChangeType.CODE], migrations: ['default 11 0011.a.json', 'default 12 0012.b.yml', 'prices 1 0001.prices.sql'] });
    assert.deepEqual(await changed({ 'migrations/0001.parks.yaml': '- parks again' }), { types: [ChangeType.MIGRATION_EDITS], migrations: [] });
    assert.deepEqual(await changed({ 'migrations/0011.a.json': null }), { types: [ChangeType.MIGRATION_EDITS], migrations: [] });
    assert.deepEqual(await changed({ 'migrations/0012.b.yml': null, 'migrations/0012.c.yml': '- b' }), { types: [ChangeType.MIGRATION_EDITS], migrations: [] });
    assert.deepEqual(await changed({ 'prices/migrations/0001.prices.sql': null, 'src/0001.prices.sql': 'select 1' }), { types: [ChangeType.CODE, ChangeType.MIGRATION_EDITS], migrations: [] });
    assert.deepEqual(await changed({ 'src/0001.prices.sql': null, 'src/prices.sql': 'select 1' }), { types: [ChangeType.CODE], migrations: [] });
    assert.deepEqual(await changed({ 'src/prices.sql': null, 'prices/migrations/0002.prices.sql': 'select 1' }), { types: [ChangeType.CODE, ChangeType.MIGRATION_EDITS], migrations: [] });
    assert.deepEqual(await changed({ 'migrations/0001.parks.yaml': '- parks once more', 'migrations/0013.lodges.yaml': '- lodges', 'src/index.js': '// lodges' }), { types: [ChangeType.MIGRATIONS, ChangeType.CODE, ChangeType.MIGRATION_EDITS], migrations: ['default 13 0013.lodges.yaml'] });
  });

  it('say that they edit migrations when all they touch in a migrations folder is a file that is not a migration, and not when they add a migration with it', async () => {
    const changed = async (changes: Record<string, string | null>) => {
      const id = github.commit('development', { author: 'ada', message: 'A change', changes });
      return (await present()).items.find((each) => each.id === id)?.changeTypes;
    };
    assert.deepEqual(await changed({ 'migrations/manifest.json': '{}', 'migrations/data/0002.parks.csv': 'a,b', 'migrations/data/0003.nested.yaml': '- nested', 'migrations/notes.yaml': '- notes' }), [ChangeType.MIGRATION_EDITS]);
    assert.deepEqual(await changed({ 'migrations/data/0002.parks.csv': 'a,b,c', 'src/index.js': '//' }), [ChangeType.CODE, ChangeType.MIGRATION_EDITS]);
    assert.deepEqual(await changed({ 'migrations/data/0002.parks.csv': null, 'migrations/0004.parks.yaml': '- parks' }), [ChangeType.MIGRATIONS]);
  });

  it('have no change type when they change no file, or only the package file where it is kept in a migrations folder', async () => {
    world.restart({ packageFile: 'migrations/application.json' });
    session = await world.signIn('ada');
    const types = async (changes: Record<string, string | null>) => {
      const id = github.commit('development', { author: 'ada', message: 'A change', changes });
      return (await present()).items.find((each) => each.id === id)?.changeTypes;
    };
    assert.deepEqual(await types({}), []);
    assert.deepEqual(await types({ 'migrations/application.json': '{ "version": "1.0.0" }' }), []);
    assert.deepEqual(await types({ 'migrations/application.json': '{ "version": "1.0.1" }' }), []);
    assert.deepEqual(await types({ 'migrations/application.json': '{ "version": "1.0.2" }', 'src/index.js': '//' }), [ChangeType.CODE]);
  });

  it('link each change to its commit and each migration to the file as the change left it', async () => {
    const id = github.commit('development', { author: 'ada', message: 'Parks', changes: { 'migrations/0001.parks and lodges.yaml': '- parks' } });
    const [change] = (await present()).items;
    assert.equal(change?.link, `${repository}/commit/${id}`);
    assert.equal(change?.migrations[0]?.link, `${repository}/blob/${id}/migrations/0001.parks%20and%20lodges.yaml`);
    assert.equal(change?.since, '2026-11-01T09:01:00Z');
    assert.equal(change?.release, undefined);
  });

  it('link a migration whose name holds a character that would end the path of an address', async () => {
    const id = github.commit('development', { author: 'ada', message: 'Parks', changes: { 'migrations/0001.parks #1?.yaml': '- parks' } });
    assert.equal((await present()).items[0]?.migrations[0]?.link, `${repository}/blob/${id}/migrations/0001.parks%20%231%3F.yaml`);
    assert.equal(accepted(await world.driver.getOrigin({ session, server: 'development', namespace: 'default', level: 1 })).migration.link, `${repository}/blob/${id}/migrations/0001.parks%20%231%3F.yaml`);
  });

  it('take the author and the approver from the trailers of the commit message, and leave the trailers out of the comment', async () => {
    const number = github.open({ base: 'development', user: 'ben', title: 'Parks', changes: { 'migrations/0001.parks.yaml': '- parks' } });
    github.review(number, 'ada', 'APPROVED');
    const message = `Parks\n\nAdds the parks.\n\nAuthored-by: Ben Example <1002+ben-example@users.noreply.github.com>\nApproved-by: Ada Example <1001+ada-example@users.noreply.github.com>\nDraft: ${repository}/pull/${number}`;
    github.accept(number, { by: 'cy', method: 'squash', message });
    github.forget();
    const [change] = (await present()).items;
    assert.deepEqual(change?.author, ben);
    assert.deepEqual(change?.approver, ada);
    assert.equal(change?.approvedAt, '2026-11-01T09:03:00Z');
    assert.equal(change?.comment, 'Adds the parks.');
    assert.equal(change?.link, `${repository}/pull/${number}`);
    assert.equal(github.made(/\/commits\/[0-9a-f]{40}\/pulls/), 0);
  });

  it('read trailers for people who are not GitHub users, and keep the trailers they do not read', async () => {
    github.commit('development', { author: 'cy', message: 'Parks\n\nAuthored-by: Derick Example <derick@example.com>\nCo-authored-by: Erin Example <erin@example.com>\nApproved-by: Alan Example', changes: { 'src/index.js': '//' } });
    const [change] = (await present()).items;
    assert.deepEqual(change?.author, { id: 'derick@example.com', name: 'Derick Example' });
    assert.deepEqual(change?.approver, { id: 'Alan Example', name: 'Alan Example' });
    assert.equal(change?.approvedAt, undefined);
    assert.equal(change?.comment, 'Co-authored-by: Erin Example <erin@example.com>');
  });

  it('take the author and the approver from the merged pull request when the message has no trailers', async () => {
    const number = github.open({ base: 'development', user: 'ben', title: 'Parks', changes: { 'migrations/0001.parks.yaml': '- parks' } });
    github.review(number, 'cy', 'COMMENTED');
    github.review(number, 'ada', 'CHANGES_REQUESTED');
    github.review(number, 'ada', 'APPROVED');
    github.accept(number, { by: 'ada', method: 'squash', message: 'Parks (#1)\n\nAdds the parks.' });
    const [change] = (await present()).items;
    assert.deepEqual(change?.author, ben);
    assert.deepEqual(change?.approver, ada);
    assert.equal(change?.approvedAt, '2026-11-01T09:05:00Z');
    assert.equal(change?.link, `${repository}/pull/${number}`);
  });

  it('leave the approver out when the pull request was merged without an approval that stands', async () => {
    const number = github.open({ base: 'development', user: 'ben', title: 'Parks', changes: { 'src/index.js': '//' } });
    github.review(number, 'ada', 'APPROVED');
    github.review(number, 'ada', 'DISMISSED');
    github.accept(number, { by: 'ben', method: 'squash', message: 'Parks (#1)' });
    const [change] = (await present()).items;
    assert.deepEqual(change?.author, ben);
    assert.equal(change?.approver, undefined);
    assert.equal(change?.approvedAt, undefined);
  });

  it('take the author from the commit when there are no trailers and no pull request', async () => {
    github.commit('development', { author: 'cy', message: 'Pushed by Cy', changes: { 'src/index.js': '// cy' } });
    github.commit('development', { author: '', message: 'Pushed by a stranger', changes: { 'src/index.js': '// stranger' }, gitAuthor: { name: 'Stranger Example', email: 'stranger@example.com' } });
    const { items } = await present();
    assert.deepEqual(
      items.map(({ author, approver }) => ({ author, approver })),
      [
        { author: { id: 'stranger@example.com', name: 'Stranger Example' }, approver: undefined },
        { author: { id: '1003', name: 'cy-example', link: 'https://github.com/cy-example' }, approver: undefined },
      ],
    );
  });

  it('are read a page at a time from a branch longer than one page of commits, reading the detail of the page asked for alone', async () => {
    const shas: string[] = [];
    for (let number = 1; number <= 230; number += 1) shas.unshift(github.commit('development', { author: 'ada', message: `Change ${number}`, changes: { 'src/index.js': `// ${number}` } }));
    github.forget();
    const third = await present({ number: 3, size: 100 });
    assert.equal(third.more, false);
    assert.deepEqual(ids(third.items), shas.slice(200));
    assert.equal(github.made(/\/commits\?sha=/), 3);
    assert.equal(github.made(/\/commits\/[0-9a-f]{40}$/), 30);
    assert.ok(github.busiest() > 1 && github.busiest() <= 8, `Expected at most 8 requests at once but there were ${github.busiest()}`);
    const second = await present({ number: 2, size: 7 });
    assert.deepEqual(ids(second.items), shas.slice(7, 14));
    assert.equal(second.more, true);
    assert.deepEqual(await present({ number: 4, size: 100 }), { items: [], more: false });
  });

  it('read one page of commits for the first page of a long branch, and one more for each hundred changes further back', async () => {
    const shas: string[] = [];
    for (let number = 1; number <= 450; number += 1) shas.unshift(github.commit('development', { author: 'ada', message: `Change ${number}`, changes: { 'src/index.js': `// ${number}` } }));
    github.forget();
    const first = await present({ number: 1, size: 20 });
    assert.deepEqual(ids(first.items), shas.slice(0, 20));
    assert.equal(first.more, true);
    const read = () => github.requests().filter(({ path, status }) => /\/commits\?/.test(path) && status === 200).map(({ path }) => path);
    assert.deepEqual(read(), ['/repos/example/reference-data/commits?sha=development&per_page=100']);
    await present({ number: 4, size: 20 });
    assert.equal(read().length, 1);
    await present({ number: 5, size: 20 });
    assert.deepEqual(read().slice(1), [`/repos/example/reference-data/commits?sha=${shas[100]}&per_page=100`]);
    await present({ number: 9, size: 20 });
    assert.equal(read().length, 2);
    await present({ number: 10, size: 20 });
    assert.equal(read().length, 3);
    assert.equal(github.made(/\/compare\//), 0);
    github.forget();
    const other = await world.signIn('ben');
    await world.driver.listChanges({ session: other, server: 'development', listing: ChangeListing.PRESENT, page: { number: 1, size: 20 } });
    assert.equal(github.made(/\/commits\?sha=/), 1);
  });

  it('are none in a repository that has no commits', async () => {
    assert.deepEqual(await present(), { items: [], more: false });
    assert.deepEqual(accepted(await world.driver.listChanges({ session, server: 'staging', listing: ChangeListing.AVAILABLE, page })), { items: [], more: false });
  });

  it('cannot be read when the branch does not exist', async () => {
    github.commit('main', { author: 'ada', message: 'Elsewhere', changes: { 'src/index.js': '//' } });
    await assert.rejects(present(), /The branch development was not found in example\/reference-data/);
  });

  it('are refused to a user who cannot read the repository', async () => {
    github.commit('development', { author: 'ada', message: 'First', changes: { 'src/index.js': '//' } });
    github.setAccess('ben', 'none');
    const other = await world.signIn('ben');
    const refusal = refused(await world.driver.listChanges({ session: other, server: 'development', listing: ChangeListing.PRESENT, page }), RefusalReason.NOT_PERMITTED);
    assert.equal(refusal.link, repository);
    assert.deepEqual(await world.driver.access({ session: other, server: 'development' }), []);
    refused(await world.driver.listDrafts({ session: other, server: 'development', page }), RefusalReason.NOT_PERMITTED);
  });

  it('are read by a user who can read the repository and not write to it', async () => {
    github.commit('development', { author: 'ada', message: 'First', changes: { 'src/index.js': '//' } });
    github.setAccess('ben', 'read');
    const other = await world.signIn('ben');
    assert.deepEqual(await world.driver.access({ session: other, server: 'development' }), ['READ_CHANGES', 'READ_DRAFTS']);
    assert.deepEqual(await world.driver.access({ session: other, server: 'staging' }), ['READ_CHANGES']);
    assert.equal(accepted(await world.driver.listChanges({ session: other, server: 'development', listing: ChangeListing.PRESENT, page })).items.length, 1);
  });

  it('are refused for a page that is not a whole number above zero', async () => {
    for (const given of [{ number: 0, size: 10 }, { number: 1, size: 0 }, { number: 1.5, size: 10 }]) refused(await world.driver.listChanges({ session, server: 'development', listing: ChangeListing.PRESENT, page: given }), RefusalReason.OTHER);
  });
});

describe('The package version of a change', () => {
  beforeEach(async () => {
    github.reset();
    world.restart();
    session = await world.signIn('ada');
  });

  const version = (change: string, server = 'development') => world.driver.getPackageVersion({ session, server, change });

  it('is the version in package.json at the commit of the change', async () => {
    const first = github.commit('development', { author: 'ada', message: 'First', changes: { 'package.json': '{ "name": "reference-data", "version": "1.4.2" }' } });
    const second = github.commit('development', { author: 'ada', message: 'Second', changes: { 'migrations/0001.parks.yaml': '- parks' } });
    const third = github.commit('development', { author: 'ada', message: 'Third', changes: { 'package.json': '{ "name": "reference-data", "version": "1.5.0-rc.1" }' } });
    assert.deepEqual(accepted(await version(first)), { version: '1.4.2' });
    assert.deepEqual(accepted(await version(second)), { version: '1.4.2' });
    assert.deepEqual(accepted(await version(third)), { version: '1.5.0-rc.1' });
    github.forget();
    assert.deepEqual(accepted(await version(first)), { version: '1.4.2' });
    assert.equal(github.made(/\/contents\//), 0);
  });

  it('is read from the file the options name', async () => {
    world.restart({ packageFile: 'services/api/package.json' });
    session = await world.signIn('ada');
    const change = github.commit('development', { author: 'ada', message: 'First', changes: { 'package.json': '{ "version": "9.9.9" }', 'services/api/package.json': '{ "version": "2.0.0" }' } });
    assert.deepEqual(accepted(await version(change)), { version: '2.0.0' });
  });

  it('is refused when the file is missing, is not JSON or gives no version', async () => {
    const missing = github.commit('development', { author: 'ada', message: 'First', changes: { 'src/index.js': '//' } });
    const broken = github.commit('development', { author: 'ada', message: 'Second', changes: { 'package.json': '{ "version": ' } });
    const empty = github.commit('development', { author: 'ada', message: 'Third', changes: { 'package.json': '{ "name": "reference-data" }' } });
    for (const change of [missing, broken, empty]) assert.match(refused(await version(change), RefusalReason.OTHER).message, /package\.json gives no version at this change/);
  });

  it('is refused for a commit that is not a change on the branch', async () => {
    github.commit('development', { author: 'ada', message: 'First', changes: { 'package.json': '{ "version": "1.0.0" }' } });
    const number = github.open({ base: 'development', user: 'ben', title: 'Parks', changes: { 'src/index.js': '//' } });
    const side = github.push(number, { author: 'ben', message: 'More', changes: { 'src/more.js': '//' } });
    github.accept(number, { by: 'ada', method: 'merge', message: 'Merge' });
    refused(await version(side), RefusalReason.NOT_FOUND);
    refused(await version('0'.repeat(40)), RefusalReason.NOT_FOUND);
  });
});

describe('The origin of a migration on the first server', () => {
  beforeEach(async () => {
    github.reset();
    world.restart();
    session = await world.signIn('ada');
  });

  const origin = (level: number, namespace = 'default') => world.driver.getOrigin({ session, server: 'development', namespace, level });

  it('is the change that added the file, with the author and the approver of that change', async () => {
    github.commit('development', { author: 'cy', message: 'Seed', changes: { 'migrations/0001.seed.yaml': '- seed', 'prices/migrations/0001.prices.yaml': '- prices' } });
    const number = github.open({ base: 'development', user: 'ben', title: 'Parks', changes: { 'migrations/0002.parks.yaml': '- parks' } });
    github.review(number, 'ada', 'APPROVED');
    const change = github.accept(number, { by: 'ada', method: 'squash', message: 'Parks (#1)' });
    github.commit('development', { author: 'cy', message: 'Correct the parks', changes: { 'migrations/0002.parks.yaml': '- parks, corrected' } });
    assert.deepEqual(accepted(await origin(2)), {
      migration: { namespace: 'default', level: 2, name: '0002.parks.yaml', link: `${repository}/blob/${change}/migrations/0002.parks.yaml` },
      author: ben,
      authoredAt: '2026-11-01T09:05:00Z',
      approver: ada,
      approvedAt: '2026-11-01T09:04:00Z',
      link: `${repository}/pull/${number}`,
    });
    assert.equal(accepted(await origin(1, 'prices')).migration.name, '0001.prices.yaml');
    assert.equal(accepted(await origin(1)).migration.name, '0001.seed.yaml');
  });

  it('is the merged pull request when the file was added by a commit inside it', async () => {
    github.commit('development', { author: 'cy', message: 'Seed', changes: { 'migrations/0001.seed.yaml': '- seed' } });
    const number = github.open({ base: 'development', user: 'ben', title: 'Parks', changes: { 'src/index.js': '//' } });
    github.push(number, { author: 'cy', message: 'Add the parks', changes: { 'migrations/0002.parks.yaml': '- parks' } });
    github.review(number, 'ada', 'APPROVED');
    const merged = github.accept(number, { by: 'ada', method: 'merge', message: 'Merge pull request #1' });
    const found = accepted(await origin(2));
    assert.deepEqual(found.author, ben);
    assert.deepEqual(found.approver, ada);
    assert.equal(found.migration.link, `${repository}/blob/${merged}/migrations/0002.parks.yaml`);
    assert.equal(found.link, `${repository}/pull/${number}`);
  });

  it('is not found for a level, a namespace or a file that the branch does not have', async () => {
    github.commit('development', { author: 'ada', message: 'Seed', changes: { 'migrations/0001.seed.yaml': '- seed', 'migrations/0002.notes.txt': 'notes' } });
    refused(await origin(999), RefusalReason.NOT_FOUND);
    refused(await origin(2), RefusalReason.NOT_FOUND);
    refused(await origin(1, 'filby'), RefusalReason.NOT_FOUND);
    refused(await origin(1, 'prices'), RefusalReason.NOT_FOUND);
  });
});
