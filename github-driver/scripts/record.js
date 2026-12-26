import { readFileSync, writeFileSync } from 'node:fs';
import { createFilbyDriver } from '../dist/index.js';

const [repository, first, second, output] = process.argv.slice(2);
const tokenFile = process.env.FILBY_GITHUB_TOKEN_FILE;

if (!repository || !first || !second || !output || !tokenFile) {
  console.error('Usage: FILBY_GITHUB_TOKEN_FILE=<json file with an access_token> node scripts/record.js <owner/name> <first branch> <second branch> <output file>');
  process.exit(1);
}

const API = 'https://api.github.com';
const placeholder = { repository: 'example/recordings', owner: 'example', clientId: 'Iv23xxxxxxxxxxxxxxxx' };
const kept = new Set(['sha', 'parents', 'commit', 'message', 'author', 'committer', 'name', 'email', 'date', 'html_url', 'login', 'id', 'type', 'files', 'filename', 'status', 'number', 'state', 'title', 'body', 'draft', 'created_at', 'updated_at', 'closed_at', 'merged_at', 'merge_commit_sha', 'user', 'head', 'base', 'ref', 'repo', 'full_name', 'merged_by', 'merge_base_commit', 'ahead_by', 'behind_by', 'total_commits', 'commits', 'path', 'content', 'encoding', 'permissions', 'pull', 'push', 'admin', 'event', 'actor', 'submitted_at', 'documentation_url']);
const account = new Set(['login', 'id', 'html_url', 'type', 'name']);
const { access_token: accessToken } = JSON.parse(readFileSync(tokenFile, 'utf8'));
const realFetch = globalThis.fetch;
const recorded = [];
const people = new Map();

function json(body) {
  return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
}

globalThis.fetch = async (url, init) => {
  if (String(url).endsWith('/login/device/code')) return json({ device_code: 'recording', user_code: 'RECO-RDED', verification_uri: 'https://github.com/login/device', expires_in: 899, interval: 5 });
  if (String(url).endsWith('/login/oauth/access_token')) return json({ access_token: accessToken, token_type: 'bearer', scope: '' });
  const { 'If-None-Match': _, ...headers } = init.headers;
  const response = await realFetch(url, { ...init, headers });
  const path = String(url).slice(API.length);
  const text = await response.text();
  if (!recorded.some((each) => each.path === path)) recorded.push({ path, status: response.status, link: response.headers.get('link'), body: text === '' ? null : JSON.parse(text) });
  return new Response(text, { status: response.status, headers: response.headers });
};

function note(value) {
  if (Array.isArray(value)) value.forEach(note);
  else if (value && typeof value === 'object') {
    if (typeof value.login === 'string' && typeof value.id === 'number' && value.type === 'User' && value.login !== 'web-flow' && !people.has(value.login)) people.set(value.login, { id: value.id, names: new Set() });
    if (typeof value.login === 'string' && typeof value.name === 'string') people.get(value.login)?.names.add(value.name);
    Object.values(value).forEach(note);
  }
}

function noteNames(value) {
  if (Array.isArray(value)) value.forEach(noteNames);
  else if (value && typeof value === 'object') {
    for (const [login, person] of people) if (typeof value.name === 'string' && typeof value.email === 'string' && value.email.includes(`${person.id}+${login}@`)) person.names.add(value.name);
    Object.values(value).forEach(noteNames);
  }
}

function scrubText(text) {
  let scrubbed = text.replaceAll(repository, placeholder.repository).replaceAll(/repositories\/\d+/g, 'repositories/1000');
  for (const [index, [login, { id, names }]] of [...people].entries()) {
    const stand = { login: `user-${index + 1}`, id: 1001 + index, name: `User ${index + 1}` };
    scrubbed = scrubbed.replaceAll(`${id}+${login}`, `${stand.id}+${stand.login}`).replaceAll(login, stand.login);
    for (const name of names) scrubbed = scrubbed.replaceAll(name, stand.name);
  }
  const [owner, name] = repository.split('/');
  return scrubbed
    .replaceAll(owner, placeholder.owner)
    .replaceAll(name, placeholder.repository.split('/')[1])
    .replaceAll(/(#pullrequestreview-|#issuecomment-|#discussion_r)\d+/g, '$10')
    .replaceAll(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, (address) => (/@(users\.noreply\.github\.com|github\.com|example\.com)$/.test(address) ? address : 'someone@example.com'));
}

function scrubContent(content) {
  const lines = Buffer.from(scrubText(Buffer.from(content, 'base64').toString('utf8'))).toString('base64').match(/.{1,60}/g) ?? [];
  return lines.map((line) => `${line}\n`).join('');
}

function scrub(value, key) {
  if (Array.isArray(value)) return value.map((each) => scrub(each));
  if (value && typeof value === 'object') {
    const person = typeof value.login === 'string' ? [...people.keys()].indexOf(value.login) : -1;
    const stranger = typeof value.name === 'string' && typeof value.email === 'string' && scrubText(value.email) === 'someone@example.com';
    const entries = Object.entries(value).filter(([name]) => (typeof value.login === 'string' ? account.has(name) : kept.has(name)));
    return Object.fromEntries(
      entries.map(([name, each]) => {
        if (name === 'id' && typeof value.login === 'string') return [name, person < 0 ? 2000 : 1001 + person];
        if (name === 'name' && stranger) return [name, 'Someone'];
        if (name === 'content' && value.encoding === 'base64' && typeof each === 'string') return [name, scrubContent(each)];
        return [name, scrub(each, name)];
      }),
    );
  }
  if (typeof value === 'string') return scrubText(value);
  return key === 'id' ? 0 : value;
}

const servers = [
  { id: 'first', name: 'First', source: { branch: first } },
  { id: 'second', name: 'Second', source: { branch: second }, upstream: 'first' },
];
const driver = createFilbyDriver({ options: { repository, clientId: placeholder.clientId }, servers });
const { value: started } = await driver.signIn({ method: 'DEVICE' });
const { value: signedIn } = await driver.continueSignIn({ attempt: started.attempt });
const { session } = signedIn;
const page = { number: 1, size: 10 };
const changes = [];
for (const [server, listing] of [['first', 'PRESENT'], ['second', 'PRESENT'], ['second', 'AVAILABLE']]) {
  const result = await driver.listChanges({ session, server, listing, page });
  if (!result.ok) throw new Error(`Could not list the ${listing} changes of the ${server} server: ${result.refusal.message}`);
  changes.push(...result.value.items);
}
await driver.access({ session, server: 'first' });
await driver.listDrafts({ session, server: 'first', page });
await driver.listReleases({ session, server: 'second', page });
for (const change of changes) {
  await driver.getPackageVersion({ session, server: 'second', change: change.id });
  for (const { namespace, level } of change.migrations) for (const server of ['first', 'second']) await driver.getOrigin({ session, server, namespace, level });
}

for (const { body } of recorded) note(body);
for (const { body } of recorded) noteNames(body);
const scrubbed = recorded.map(({ path, status, link, body }, index) => ({ path: scrubText(path), status, ...(status === 200 && { etag: `W/"recorded-${index + 1}"` }), ...(link && { link: scrubText(link) }), body: scrub(body) }));
const written = JSON.stringify(scrubbed, null, 2);
if (written.includes(accessToken)) throw new Error('The recording holds the token, so it was not written');
writeFileSync(output, `${written}\n`);
console.log(`Recorded ${scrubbed.length} requests to ${output}, with ${people.size} people replaced`);
