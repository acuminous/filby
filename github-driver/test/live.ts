import type { Live, Person } from './tape.js';

type Answer<Body> = { status: number; body: Body };

export type LiveGitHub = ReturnType<typeof createLiveGitHub>;

const API = 'https://api.github.com';
const PAUSE = 1000;
const ATTEMPTS = 10;
const COMMIT = 'mutation($input: CreateCommitOnBranchInput!) { createCommitOnBranch(input: $input) { commit { oid } } }';

function pause(milliseconds: number) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

export function createLiveGitHub(live: Live) {
  const repo = `/repos/${live.repository}`;

  async function call<Body>(person: Person, method: string, path: string, sent?: unknown, attempt = 1): Promise<Answer<Body>> {
    const response = await live.fetch(`${API}${path}`, { method, headers: { Authorization: `Bearer ${live.tokens[person]}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'filby-github-driver', ...(sent !== undefined && { 'Content-Type': 'application/json' }) }, ...(sent !== undefined && { body: JSON.stringify(sent) }) });
    const text = await response.text();
    const wait = Number(response.headers.get('retry-after'));
    if ((response.status === 403 || response.status === 429) && wait > 0 && attempt <= 3) {
      await pause((wait + 5) * 1000);
      return call(person, method, path, sent, attempt + 1);
    }
    if (method !== 'GET') await pause(PAUSE);
    return { status: response.status, body: (text === '' ? null : JSON.parse(text)) as Body };
  }

  async function must<Body>(person: Person, method: string, path: string, sent: unknown, expected: number): Promise<Body> {
    const { status, body } = await call<Body>(person, method, path, sent);
    if (status !== expected) throw new Error(`GitHub answered ${status} to ${method} ${path.replace(repo, '')}: ${JSON.stringify(body).slice(0, 300)}`);
    return body;
  }

  function identity(person: Person) {
    const { login, id } = live.people[person];
    return { name: login, email: `${id}+${login}@users.noreply.github.com` };
  }

  async function head(branch: string): Promise<string | undefined> {
    const { status, body } = await call<{ object?: { sha: string } }>('one', 'GET', `${repo}/git/ref/heads/${branch}`);
    return status === 200 ? body.object?.sha : undefined;
  }

  async function root(person: Person, message: string, files: Record<string, string>): Promise<string> {
    const tree = await must<{ sha: string }>(person, 'POST', `${repo}/git/trees`, { tree: Object.entries(files).map(([path, content]) => ({ path, mode: '100644', type: 'blob', content })) }, 201);
    const commit = await must<{ sha: string }>(person, 'POST', `${repo}/git/commits`, { message, tree: tree.sha, parents: [], author: identity(person) }, 201);
    return commit.sha;
  }

  async function branch(person: Person, name: string, sha: string) {
    await must(person, 'POST', `${repo}/git/refs`, { ref: `refs/heads/${name}`, sha }, 201);
  }

  async function commit(person: Person, name: string, message: string, files: Record<string, string>): Promise<string> {
    const at = await head(name);
    if (at === undefined) {
      const sha = await root(person, message, files);
      await branch(person, name, sha);
      return sha;
    }
    const [headline = '', ...rest] = message.split('\n\n');
    const additions = Object.entries(files).map(([path, contents]) => ({ path, contents: Buffer.from(contents).toString('base64') }));
    const input = { branch: { repositoryNameWithOwner: live.repository, branchName: name }, expectedHeadOid: at, message: { headline, body: rest.join('\n\n') }, fileChanges: { additions } };
    const answered = await must<{ data?: { createCommitOnBranch?: { commit?: { oid?: string } } }; errors?: unknown }>(person, 'POST', '/graphql', { query: COMMIT, variables: { input } }, 200);
    const sha = answered.data?.createCommitOnBranch?.commit?.oid;
    if (!sha) throw new Error(`GitHub did not commit to ${name}: ${JSON.stringify(answered.errors).slice(0, 300)}`);
    return sha;
  }

  async function open(person: Person, sent: { title: string; body: string; head: string; base: string; draft: boolean }): Promise<number> {
    return (await must<{ number: number }>(person, 'POST', `${repo}/pulls`, sent, 201)).number;
  }

  async function settled(number: number, sha: string) {
    for (let attempt = 1; attempt <= ATTEMPTS; attempt += 1) {
      const { body } = await call<{ head?: { sha: string } }>('one', 'GET', `${repo}/pulls/${number}`);
      if (body.head?.sha === sha) return;
      await pause(PAUSE);
    }
    throw new Error(`GitHub did not show ${sha} as the head of pull request ${number}`);
  }

  async function remove(name: string) {
    await call('one', 'DELETE', `${repo}/git/refs/heads/${name}`);
  }

  async function close(number: number) {
    await call('one', 'PATCH', `${repo}/pulls/${number}`, { state: 'closed' });
  }

  async function branches(prefix: string): Promise<string[]> {
    const { status, body } = await call<{ ref: string }[]>('one', 'GET', `${repo}/git/matching-refs/heads/${prefix}?per_page=100`);
    return status === 200 ? body.map(({ ref }) => ref.replace('refs/heads/', '')) : [];
  }

  async function folder(path: string, ref: string): Promise<string[]> {
    const { status, body } = await call<{ name: string }[]>('one', 'GET', `${repo}/contents/${path}?ref=${ref}`);
    return status === 200 ? body.map(({ name }) => name) : [];
  }

  async function squash(person: Person, number: number, title: string, method: 'squash' | 'rebase' = 'squash') {
    await must(person, 'PUT', `${repo}/pulls/${number}/merge`, method === 'squash' ? { merge_method: method, commit_title: title } : { merge_method: method }, 200);
  }

  async function opened(prefix: string): Promise<number[]> {
    const { status, body } = await call<{ number: number; head: { ref: string } }[]>('one', 'GET', `${repo}/pulls?state=open&per_page=100`);
    return status === 200 ? body.filter(({ head: { ref } }) => ref.startsWith(prefix)).map(({ number }) => number) : [];
  }

  return { head, root, branch, commit, open, settled, remove, close, branches, folder, squash, opened };
}
