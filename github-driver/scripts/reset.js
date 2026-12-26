import { homedir } from 'node:os';
import { confirmNoreply } from './addresses.js';
import { accessToken } from './tokens.js';

const API = 'https://api.github.com';
const KEPT = ['development', 'staging'];
const PAUSE = 1000;
const usage = 'Usage: FILBY_GITHUB_USER_ONE=<token file> FILBY_GITHUB_USER_TWO=<token file> npm run reset -- <owner/name> [--proceed]';

const [repository, ...rest] = process.argv.slice(2);
const proceed = rest.includes('--proceed');
const file = process.env.FILBY_GITHUB_USER_ONE;
const other = process.env.FILBY_GITHUB_USER_TWO;

if (!repository || !/^[\w.-]+\/[\w.-]+$/.test(repository) || !file || !other || rest.some((each) => each !== '--proceed')) {
  console.error(usage);
  process.exit(1);
}

const token = await accessToken(file.replace(/^~/, homedir()));
const second = await accessToken(other.replace(/^~/, homedir()));

async function call(method, path, body) {
  const response = await fetch(`${API}${path}`, { method, headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'filby-github-driver', ...(body && { 'Content-Type': 'application/json' }) }, ...(body && { body: JSON.stringify(body) }) });
  const text = await response.text();
  if (method !== 'GET') await new Promise((resolve) => setTimeout(resolve, PAUSE));
  return { status: response.status, body: text === '' ? null : JSON.parse(text) };
}

async function every(path) {
  const found = [];
  for (let number = 1; ; number += 1) {
    const { status, body } = await call('GET', `${path}${path.includes('?') ? '&' : '?'}per_page=100&page=${number}`);
    if (status !== 200) throw new Error(`GitHub answered ${status} to ${path}: ${body?.message ?? ''}`);
    found.push(...body);
    if (body.length < 100) return found;
  }
}

function fail(message) {
  console.error(message);
  process.exit(1);
}

const repo = `/repos/${repository}`;
const found = await call('GET', repo);
if (found.status !== 200) fail(`GitHub answered ${found.status} for ${repository}. Check the name, and that the GitHub App is installed on it`);
if (found.body.permissions?.push !== true) fail(`The user of ${file} cannot write to ${repository}`);

const branches = (await every(`${repo}/branches`)).map(({ name }) => name);
const missing = KEPT.filter((name) => !branches.includes(name));
if (missing.length > 0) fail(`${repository} has no branch named ${missing.join(' or ')}, so it is not a recordings repository. Nothing was changed`);

const logins = [];
for (const each of [token, second]) {
  const response = await fetch(`${API}/user`, { headers: { Authorization: `Bearer ${each}`, Accept: 'application/vnd.github+json', 'User-Agent': 'filby-github-driver' } });
  if (response.status !== 200) fail(`GitHub answered ${response.status} when asked who a token belongs to`);
  logins.push((await response.json()).login);
}
try {
  await confirmNoreply({ repository, token, logins });
} catch (error) {
  fail(error.message);
}

const pulls = await every(`${repo}/pulls?state=open`);
const others = branches.filter((name) => !KEPT.includes(name));
const rules = await Promise.all(KEPT.map(async (name) => ({ name, rule: (await call('GET', `${repo}/rules/branches/${name}`)).body?.find?.(({ type }) => type === 'pull_request')?.parameters })));

console.log(`The known state of ${repository} is the branches ${KEPT.join(' and ')}, as they are, with no other branch and no open pull request.`);
for (const { name, rule } of rules) console.log(rule ? `  ${name} requires ${rule.required_approving_review_count} approving review, ${rule.require_last_push_approval ? 'from someone other than the last pusher' : 'from anyone'}, and allows ${(rule.allowed_merge_methods ?? ['every merge method']).join(', ')}` : `  ${name} has no rule that requires a pull request, which the recording of the ruled branches needs`);
if (pulls.length + others.length === 0) {
  console.log('It is already in that state. There is nothing to do.');
  process.exit(0);
}
console.log(proceed ? 'Doing this:' : 'This would be done:');
for (const { number, title, base } of pulls) console.log(`  close pull request #${number} "${title}" against ${base.ref}`);
for (const name of others) console.log(`  delete the branch ${name}`);
if (!proceed) {
  console.log('Nothing was changed. Run the command again with --proceed to do it.');
  process.exit(0);
}

for (const { number } of pulls) {
  const { status, body } = await call('PATCH', `${repo}/pulls/${number}`, { state: 'closed' });
  if (status !== 200) fail(`GitHub answered ${status} when closing pull request #${number}: ${body?.message ?? ''}`);
}
for (const name of others) {
  const { status, body } = await call('DELETE', `${repo}/git/refs/heads/${name.split('/').map(encodeURIComponent).join('/')}`);
  if (status !== 204) fail(`GitHub answered ${status} when deleting the branch ${name}: ${body?.message ?? ''}`);
}
console.log(`Closed ${pulls.length} pull requests and deleted ${others.length} branches.`);
