import { homedir } from 'node:os';
import { refusalOf, stampedCommits } from './addresses.js';
import { accessToken } from './tokens.js';

const API = 'https://api.github.com';
const KEPT = ['development', 'staging'];
const PAUSE = 1000;
const LASTING = 30 * 60;
const ATTEMPTS = 5;
const COMMIT = 'mutation($input: CreateCommitOnBranchInput!) { createCommitOnBranch(input: $input) { commit { oid } } }';
const usage = 'Usage: FILBY_GITHUB_USER_ONE=<token file> FILBY_GITHUB_USER_TWO=<token file> npm run seed -- <owner/name> [--drafts]';
const trailers = ['Authored-by: Derick Example <12345+derick-example@users.noreply.github.com>', 'Approved-by: Alan Example <23456+alan-example@users.noreply.github.com>'];
const samples = [
  { person: 'one', key: 'winter-breaks', title: 'Winter breaks', body: 'Adds the prices of winter breaks.' },
  { person: 'two', key: 'pet-fees', title: 'Pet fees', body: 'Adds the fee for bringing a pet.' },
];

const [repository, ...rest] = process.argv.slice(2);
const drafts = rest.includes('--drafts');
const files = { one: process.env.FILBY_GITHUB_USER_ONE, two: process.env.FILBY_GITHUB_USER_TWO };

if (!repository || !/^[\w.-]+\/[\w.-]+$/.test(repository) || !files.one || !files.two || rest.some((each) => each !== '--drafts')) {
  console.error(usage);
  process.exit(1);
}

const tokens = { one: await accessToken(files.one.replace(/^~/, homedir()), undefined, LASTING), two: await accessToken(files.two.replace(/^~/, homedir()), undefined, LASTING) };
const repo = `/repos/${repository}`;

function fail(message) {
  console.error(message);
  process.exit(1);
}

function pause(milliseconds) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

async function call(person, method, path, sent) {
  const response = await fetch(`${API}${path}`, { method, headers: { Authorization: `Bearer ${tokens[person]}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'filby-github-driver', ...(sent && { 'Content-Type': 'application/json' }) }, ...(sent && { body: JSON.stringify(sent) }) });
  const text = await response.text();
  if (method !== 'GET') await pause(PAUSE);
  return { status: response.status, body: text === '' ? null : JSON.parse(text) };
}

async function must(person, method, path, sent, expected) {
  const { status, body } = await call(person, method, path, sent);
  if (status !== expected) fail(`GitHub answered ${status} to ${method} ${path.replace(repo, '')}: ${body?.message ?? ''}`);
  return body;
}

async function every(path) {
  const found = [];
  for (let number = 1; ; number += 1) {
    const body = await must('one', 'GET', `${path}${path.includes('?') ? '&' : '?'}per_page=100&page=${number}`, undefined, 200);
    found.push(...body);
    if (body.length < 100) return found;
  }
}

async function head(name) {
  return (await must('one', 'GET', `${repo}/git/ref/heads/${name}`, undefined, 200)).object.sha;
}

async function branch(person, name, sha) {
  await must(person, 'POST', `${repo}/git/refs`, { ref: `refs/heads/${name}`, sha }, 201);
}

async function commit(person, name, message, changed) {
  const [headline = '', ...body] = message.split('\n\n');
  const additions = Object.entries(changed).map(([path, contents]) => ({ path, contents: Buffer.from(contents).toString('base64') }));
  const input = { branch: { repositoryNameWithOwner: repository, branchName: name }, expectedHeadOid: await head(name), message: { headline, body: body.join('\n\n') }, fileChanges: { additions } };
  const answered = await must(person, 'POST', '/graphql', { query: COMMIT, variables: { input } }, 200);
  if (!answered.data?.createCommitOnBranch?.commit?.oid) fail(`GitHub did not commit to ${name}: ${JSON.stringify(answered.errors).slice(0, 300)}`);
}

async function open(person, sent) {
  return (await must(person, 'POST', `${repo}/pulls`, sent, 201)).number;
}

async function approve(person, number) {
  await must(person, 'POST', `${repo}/pulls/${number}/reviews`, { event: 'APPROVE' }, 200);
}

async function merge(person, number, sent) {
  for (let attempt = 1; ; attempt += 1) {
    const { status, body } = await call(person, 'PUT', `${repo}/pulls/${number}/merge`, sent);
    if (status === 200) return;
    if (attempt === ATTEMPTS) fail(`GitHub answered ${status} when merging pull request #${number}: ${body?.message ?? ''}`);
    await pause(PAUSE * attempt);
  }
}

async function remove(name) {
  await must('one', 'DELETE', `${repo}/git/refs/heads/${name}`, undefined, 204);
}

async function changes() {
  return (await every(`${repo}/commits?sha=development`)).map(({ sha, commit: { message } }) => ({ sha, title: message.split('\n')[0] }));
}

function titled(found, title) {
  return found.find((each) => each.title === title || each.title.startsWith(`${title} (#`));
}

async function highest() {
  const names = (await must('one', 'GET', `${repo}/contents/migrations?ref=development`, undefined, 200)).map(({ name }) => name);
  return Math.max(0, ...names.map((name) => Number.parseInt(name, 10)).filter(Number.isFinite));
}

function migration(level, name) {
  return `migrations/${String(level).padStart(4, '0')}.${name}.yaml`;
}

async function raised() {
  const { content } = await must('one', 'GET', `${repo}/contents/package.json?ref=development`, undefined, 200);
  const held = JSON.parse(Buffer.from(content, 'base64').toString('utf8'));
  const [major = '1', minor = '0'] = String(held.version).split('.');
  return `${JSON.stringify({ ...held, version: `${major}.${Number(minor) + 1}.0` }, null, 2)}\n`;
}

async function change({ key, title, body, author, approver, merger, commits, message }) {
  if (titled(await changes(), title)) return console.log(`  ${title} is already on development`);
  const name = `seed-${key}`;
  await branch(author, name, await head('development'));
  for (const each of await commits()) await commit(each.person, name, each.message, each.changed);
  const number = await open(author, { title, body, head: name, base: 'development' });
  await approve(approver, number);
  await merge(merger, number, { merge_method: 'squash', ...message });
  await remove(name);
  return console.log(`  added ${title} to development through pull request #${number}`);
}

async function release(upTo) {
  const { ahead_by: ahead } = await must('one', 'GET', `${repo}/compare/staging...${upTo}`, undefined, 200);
  if (ahead === 0) return console.log('  staging already has the first release');
  const name = 'seed-release';
  await branch('one', name, upTo);
  const number = await open('one', { title: 'Release to staging', body: '', head: name, base: 'staging' });
  await approve('two', number);
  await merge('one', number, { merge_method: 'merge', commit_title: `Release to staging (#${number})`, commit_message: '' });
  await remove(name);
  return console.log(`  released to staging through pull request #${number}`);
}

async function sample({ person, key, title, body }, level, opened) {
  if (opened.some((each) => each.title === title)) return console.log(`  ${title} is already open`);
  const name = `sample-${key}`;
  await branch(person, name, await head('development'));
  await commit(person, name, title, { [migration(level, key)]: `- description: ${title}\n` });
  const number = await open(person, { title, body, head: name, base: 'development', draft: true });
  return console.log(`  opened the draft pull request #${number} "${title}"`);
}

async function addresses(unseeded, changed) {
  for (const each of await stampedCommits({ repository, token: tokens.one, logins })) {
    const refusal = refusalOf(repository, each);
    if (refusal && !(unseeded && each.exposed === 0)) fail(changed ? refusal.replace('Nothing was changed. ', '') : refusal);
  }
}

const found = await must('one', 'GET', repo, undefined, 200);
const branches = (await every(`${repo}/branches`)).map(({ name }) => name);
const missing = KEPT.filter((name) => !branches.includes(name));
if (missing.length > 0) fail(`${repository} has no branch named ${missing.join(' or ')}, so it is not a recordings repository. Nothing was changed`);
const logins = [(await must('one', 'GET', '/user', undefined, 200)).login, (await must('two', 'GET', '/user', undefined, 200)).login];
if (logins[0] === logins[1]) fail('The two token files belong to the same user, and the repository needs two');
await addresses(found.private === true, false);

console.log(`Seeding ${repository}:`);
await change({
  key: 'parks',
  title: 'Parks',
  body: 'Adds the parks.',
  author: 'one',
  approver: 'two',
  merger: 'one',
  commits: async () => [{ person: 'one', message: 'Add the parks', changed: { [migration((await highest()) + 1, 'parks')]: '- description: Parks\n' } }],
  message: { commit_title: 'Parks', commit_message: ['Adds the parks.', trailers.join('\n')].join('\n\n') },
});
await change({
  key: 'version',
  title: 'Raise the version',
  body: 'Raises the version of the package.',
  author: 'two',
  approver: 'one',
  merger: 'two',
  commits: async () => [{ person: 'two', message: 'Raise the version\n\nThe package has a new version.', changed: { 'package.json': await raised() } }],
  message: {},
});
await release(titled(await changes(), 'Raise the version').sha);
await change({
  key: 'lodges',
  title: 'Lodges',
  body: 'Adds the lodges and their prices.',
  author: 'one',
  approver: 'two',
  merger: 'two',
  commits: async () => {
    const level = (await highest()) + 1;
    return [
      { person: 'one', message: 'Add the lodges', changed: { [migration(level, 'lodges')]: '- description: Lodges\n' } },
      { person: 'two', message: 'Price the lodges', changed: { [migration(level + 1, 'lodge-prices')]: '- description: Lodge prices\n' } },
      { person: 'one', message: 'Name the lodges', changed: { [migration(level, 'lodges')]: '- description: The lodges\n' } },
    ];
  },
  message: {},
});

if (drafts) {
  const opened = await every(`${repo}/pulls?state=open`);
  const level = (await highest()) + 1;
  for (const [index, each] of samples.entries()) await sample(each, level + index, opened);
}

await addresses(false, true);
console.log('Every commit that GitHub made for the two accounts carries a GitHub noreply address.');
