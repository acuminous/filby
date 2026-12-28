import { createHash, randomUUID } from 'node:crypto';
import nock from 'nock';

export type FakeUser = {
  login: string;
  id: number;
  name: string | null;
};

export type FakeRequest = {
  method: string;
  path: string;
  status: number;
  conditional: boolean;
  token?: string;
  body?: Record<string, unknown>;
};

type Tree = Map<string, string>;

type FakeFile = {
  filename: string;
  status: string;
  previous_filename?: string;
};

type FakeCommit = {
  sha: string;
  order: number;
  parents: string[];
  message: string;
  author?: FakeUser;
  gitAuthor: { name: string; email: string };
  date: string;
  files: FakeFile[];
  tree: Tree;
};

type FakeReview = {
  id: number;
  user: FakeUser;
  state: string;
  submitted_at: string;
  commit_id: string;
};

type FakeEvent = {
  id: number;
  actor: FakeUser;
  event: string;
  created_at: string;
};

type FakePull = {
  number: number;
  ghost?: boolean;
  title: string;
  body: string | null;
  draft: boolean;
  state: 'open' | 'closed';
  user: FakeUser;
  base: string;
  baseSha: string;
  baseTree: Tree;
  headRef: string;
  headSha: string;
  created_at: string;
  updated_at: string;
  closed_at: string | null;
  merged_at: string | null;
  merge_commit_sha: string | null;
  merged_by: FakeUser | null;
  pusher: FakeUser;
  conflicted: boolean;
  reviews: FakeReview[];
  events: FakeEvent[];
};

type Device = {
  deviceCode: string;
  userCode: string;
  state: 'pending' | 'entered' | 'denied' | 'expired';
  user?: string;
  slowDown: boolean;
};

type Grant = {
  user: string;
  access: string;
  refresh: string;
};

export type Answer = [number, unknown, Record<string, string>?];

type RuleParameters = {
  required_approving_review_count?: number;
  require_last_push_approval?: boolean;
  allowed_merge_methods?: string[];
};

type Sent = Record<string, unknown>;

type Changes = Record<string, string | null>;

export type CommitRequest = {
  author: string;
  message: string;
  changes?: Changes;
  gitAuthor?: { name: string; email: string };
};

export type PullRequest = {
  base: string;
  user: string;
  title: string;
  body?: string | null;
  draft?: boolean;
  changes?: Changes;
  head?: string;
};

export type FakeGitHub = ReturnType<typeof createFakeGitHub>;

export type FakeAddresses = {
  site: string;
  api: string;
  graphql: string;
};

const GITHUB: FakeAddresses = { site: 'https://github.com', api: 'https://api.github.com', graphql: 'https://api.github.com/graphql' };
const REPOSITORY_ID = 1000;
const START = Date.parse('2026-11-01T09:00:00Z');
const notFound: Answer = [404, { message: 'Not Found', documentation_url: 'https://docs.github.com/rest', status: '404' }];
const upgrade: Answer = [403, { message: 'Upgrade to GitHub Pro or make this repository public to enable this feature.', documentation_url: 'https://docs.github.com/rest/repos/rules#get-rules-for-a-branch', status: '403' }];

export const CLIENT_ID = 'Iv23xxxxxxxxxxxxxxxx';
export const CLIENT_SECRET = 'c1ientsecretc1ientsecretc1ientsecretc1ie';

export function createFakeGitHub(repository = 'example/reference-data', { site: SITE, api: API, graphql: GRAPHQL }: FakeAddresses = GITHUB) {
  const NOREPLY = `users.noreply.${new URL(SITE).hostname}`;
  const BASE = new URL(API).pathname.replace(/\/$/, '');
  const graphOnApi = GRAPHQL === `${API}/graphql`;
  const anyPath = new RegExp(`^${BASE}/`);
  const [owner = '', name = ''] = repository.split('/');
  const users = new Map<string, FakeUser>();
  const access = new Map<string, 'none' | 'read' | 'write'>();
  const rules = new Map<string, unknown[] | 'unavailable'>();
  let commits = new Map<string, FakeCommit>();
  let branches = new Map<string, string>();
  let pulls: FakePull[] = [];
  let devices: Device[] = [];
  let grants: Grant[] = [];
  let requests: FakeRequest[] = [];
  let ticks = 0;
  let sequence = 0;
  let limited = false;
  let mergeCommits = true;
  let squashes = true;
  let told: { asked: RegExp; answer: Answer; times: number }[] = [];
  let hidingMerges = false;
  let refusingBranches = false;
  let failing: number | undefined;
  let stalled: Promise<void> | undefined;
  let answering = 0;
  let busiest = 0;

  function toldFor(asked: string): Answer | undefined {
    const found = told.find((each) => each.asked.test(asked));
    if (!found) return undefined;
    found.times -= 1;
    if (found.times === 0) told = told.filter((each) => each !== found);
    return found.answer;
  }

  function tick(): string {
    ticks += 1;
    return new Date(START + ticks * 60_000).toISOString().replace('.000Z', 'Z');
  }

  function next(): number {
    sequence += 1;
    return sequence;
  }

  function userOf(key: string): FakeUser {
    const user = users.get(key);
    if (!user) throw new Error(`The fake GitHub has no user ${key}`);
    return user;
  }

  function account(user: FakeUser) {
    return { login: user.login, id: user.id, node_id: `U_${user.id}`, avatar_url: `https://avatars.githubusercontent.com/u/${user.id}?v=4`, gravatar_id: '', url: `${API}/users/${user.login}`, html_url: `${SITE}/${user.login}`, type: 'User', user_view_type: 'public', site_admin: false };
  }

  function repositorySummary() {
    return { id: REPOSITORY_ID, node_id: 'R_1000', name, full_name: repository, private: true, owner: { login: owner, id: 2000, type: 'Organization' }, html_url: `${SITE}/${repository}`, default_branch: 'development' };
  }

  function ancestors(sha: string): Set<string> {
    const seen = new Set<string>();
    const queue = [sha];
    while (queue.length > 0) {
      const each = queue.pop() as string;
      if (seen.has(each)) continue;
      seen.add(each);
      queue.push(...(commits.get(each)?.parents ?? []));
    }
    return seen;
  }

  function newestFirst(shas: Iterable<string>): FakeCommit[] {
    return [...shas].map((sha) => commits.get(sha) as FakeCommit).sort((a, b) => b.order - a.order);
  }

  function resolve(ref: string): string | undefined {
    return branches.get(ref) ?? (commits.has(ref) ? ref : undefined);
  }

  function diff(before: Tree, after: Tree): FakeFile[] {
    const files: FakeFile[] = [];
    for (const [filename, content] of after) {
      if (!before.has(filename)) files.push({ filename, status: 'added' });
      else if (before.get(filename) !== content) files.push({ filename, status: 'modified' });
    }
    for (const [previous, content] of before) {
      if (after.has(previous)) continue;
      const moved = files.find((file) => file.status === 'added' && after.get(file.filename) === content);
      if (moved) Object.assign(moved, { status: 'renamed', previous_filename: previous });
      else files.push({ filename: previous, status: 'removed' });
    }
    return files.sort((a, b) => a.filename.localeCompare(b.filename));
  }

  function apply(tree: Tree, changes: Changes = {}): Tree {
    const applied = new Map(tree);
    for (const [path, content] of Object.entries(changes)) {
      if (content === null) applied.delete(path);
      else applied.set(path, content);
    }
    return applied;
  }

  function record(parents: string[], { author, message, gitAuthor }: CommitRequest, tree: Tree): string {
    const user = author === '' ? undefined : userOf(author);
    const order = next();
    const sha = createHash('sha1').update(`${randomUUID()} ${order}`).digest('hex');
    const before = commits.get(parents[0] ?? '')?.tree ?? new Map();
    const identity = gitAuthor ?? { name: user?.name ?? user?.login ?? 'Nobody', email: user ? `${user.id}+${user.login}@${NOREPLY}` : 'nobody@example.com' };
    commits.set(sha, { sha, order, parents, message, ...(user && { author: user }), gitAuthor: identity, date: tick(), files: diff(before, tree), tree });
    return sha;
  }

  function commitJson(commit: FakeCommit, withFiles = false) {
    const link = (sha: string) => ({ sha, url: `${API}/repos/${repository}/commits/${sha}`, html_url: `${SITE}/${repository}/commit/${sha}` });
    return {
      sha: commit.sha,
      node_id: `C_${commit.sha}`,
      commit: {
        author: { ...commit.gitAuthor, date: commit.date },
        committer: { name: 'GitHub', email: 'noreply@github.com', date: commit.date },
        message: commit.message,
        tree: { sha: createHash('sha1').update(JSON.stringify([...commit.tree])).digest('hex'), url: `${API}/repos/${repository}/git/trees/tree` },
        url: `${API}/repos/${repository}/git/commits/${commit.sha}`,
        comment_count: 0,
        verification: { verified: true, reason: 'valid', signature: null, payload: null, verified_at: commit.date },
      },
      url: `${API}/repos/${repository}/commits/${commit.sha}`,
      html_url: `${SITE}/${repository}/commit/${commit.sha}`,
      comments_url: `${API}/repos/${repository}/commits/${commit.sha}/comments`,
      author: commit.author ? account(commit.author) : null,
      committer: { login: 'web-flow', id: 19864447, node_id: 'MDQ6VXNlcjE5ODY0NDQ3', html_url: `${SITE}/web-flow`, type: 'User', site_admin: false },
      parents: commit.parents.map(link),
      ...(withFiles && { stats: { total: commit.files.length, additions: commit.files.length, deletions: 0 }, files: commit.files.map((file) => fileJson(file, commit.sha)) }),
    };
  }

  function fileJson({ filename, status, previous_filename }: FakeFile, ref: string) {
    return { sha: createHash('sha1').update(filename).digest('hex'), filename, status, ...(previous_filename !== undefined && { previous_filename }), additions: 1, deletions: 0, changes: 1, blob_url: `${SITE}/${repository}/blob/${ref}/${filename}`, raw_url: `${SITE}/${repository}/raw/${ref}/${filename}`, contents_url: `${API}/repos/${repository}/contents/${filename}?ref=${ref}`, patch: '@@ -0,0 +1 @@\n+- x' };
  }

  function pullJson(pull: FakePull, single = false) {
    const side = (ref: string, sha: string) => ({ label: `${owner}:${ref}`, ref, sha, user: { login: owner, id: 2000, type: 'Organization' }, repo: repositorySummary() });
    return {
      url: `${API}/repos/${repository}/pulls/${pull.number}`,
      id: 6_000_000 + pull.number,
      node_id: `PR_${pull.number}`,
      html_url: `${SITE}/${repository}/pull/${pull.number}`,
      number: pull.number,
      state: pull.state,
      locked: false,
      title: pull.title,
      user: pull.ghost ? null : account(pull.user),
      body: pull.body,
      created_at: pull.created_at,
      updated_at: pull.updated_at,
      closed_at: pull.closed_at,
      merged_at: pull.merged_at,
      merge_commit_sha: pull.merge_commit_sha,
      assignees: [],
      requested_reviewers: [],
      labels: [],
      draft: pull.draft,
      head: side(pull.headRef, pull.headSha),
      base: side(pull.base, pull.baseSha),
      author_association: 'MEMBER',
      auto_merge: null,
      ...(single && { merged: pull.merged_at !== null, mergeable: pull.state === 'open' ? true : null, mergeable_state: pull.state === 'open' ? 'clean' : 'unknown', merged_by: pull.merged_by ? account(pull.merged_by) : null, commits: 1, changed_files: pullFiles(pull).length }),
    };
  }

  function pullFiles(pull: FakePull): FakeFile[] {
    return diff(pull.baseTree, (commits.get(pull.headSha) as FakeCommit).tree);
  }

  function pullOf(number: number): FakePull {
    const pull = pulls.find((each) => each.number === number);
    if (!pull) throw new Error(`The fake GitHub has no pull request ${number}`);
    return pull;
  }

  function paginate(items: unknown[], url: URL): Answer {
    const size = Number(url.searchParams.get('per_page') ?? 30);
    const page = Number(url.searchParams.get('page') ?? 1);
    const headers: Record<string, string> = {};
    if (page * size < items.length) {
      const following = new URL(`${API}${url.pathname.replace(`/repos/${repository}`, `/repositories/${REPOSITORY_ID}`)}${url.search}`);
      following.searchParams.set('page', String(page + 1));
      headers.Link = `<${following.href}>; rel="next"`;
    }
    return [200, items.slice((page - 1) * size, page * size), headers];
  }

  function listCommits(url: URL): Answer {
    if (branches.size === 0) return [409, { message: 'Git Repository is empty.', documentation_url: 'https://docs.github.com/rest/commits/commits#list-commits', status: '409' }];
    const from = resolve(url.searchParams.get('sha') ?? 'development');
    if (from === undefined) return notFound;
    const path = url.searchParams.get('path');
    const reachable = newestFirst(ancestors(from)).filter((commit) => path === null || commit.files.some(({ filename }) => filename === path));
    return paginate(
      reachable.map((commit) => commitJson(commit)),
      url,
    );
  }

  function compare(spec: string, url: URL): Answer {
    const [baseRef = '', headRef = ''] = decodeURIComponent(spec).split('...');
    const base = resolve(baseRef);
    const head = resolve(headRef);
    if (base === undefined || head === undefined) return notFound;
    const behind = ancestors(base);
    const ahead = ancestors(head);
    const [mergeBase] = newestFirst([...ahead].filter((sha) => behind.has(sha)));
    if (!mergeBase) return notFound;
    const only = newestFirst([...ahead].filter((sha) => !behind.has(sha))).reverse();
    const size = Number(url.searchParams.get('per_page') ?? 250);
    return [
      200,
      {
        url: `${API}/repos/${repository}/compare/${spec}`,
        html_url: `${SITE}/${repository}/compare/${spec}`,
        base_commit: commitJson(commits.get(base) as FakeCommit),
        merge_base_commit: commitJson(mergeBase),
        status: only.length === 0 ? (behind.size === ahead.size ? 'identical' : 'behind') : mergeBase.sha === base ? 'ahead' : 'diverged',
        ahead_by: only.length,
        behind_by: [...behind].filter((sha) => !ahead.has(sha)).length,
        total_commits: only.length,
        commits: only.slice(0, size).map((commit) => commitJson(commit)),
        files: [],
      },
    ];
  }

  function contents(path: string, url: URL): Answer {
    const sha = resolve(url.searchParams.get('ref') ?? 'development');
    const tree = sha === undefined ? undefined : commits.get(sha)?.tree;
    if (!tree) return notFound;
    const ref = url.searchParams.get('ref');
    const entry = (entryPath: string, type: string, size: number) => ({ name: entryPath.split('/').at(-1), path: entryPath, sha: createHash('sha1').update(entryPath).digest('hex'), size, url: `${API}/repos/${repository}/contents/${entryPath}?ref=${ref}`, html_url: `${SITE}/${repository}/blob/${ref}/${entryPath}`, type });
    const content = tree.get(path);
    if (content !== undefined) {
      const encoded = (Buffer.from(content).toString('base64').match(/.{1,60}/g) ?? []).map((line) => `${line}\n`).join('');
      return [200, { ...entry(path, 'file', content.length), content: encoded, encoding: 'base64' }];
    }
    const children = new Map<string, string>();
    for (const [each, text] of tree) {
      if (!each.startsWith(`${path}/`)) continue;
      const [child = '', ...deeper] = each.slice(path.length + 1).split('/');
      children.set(`${path}/${child}`, deeper.length > 0 ? 'dir' : `file ${text.length}`);
    }
    if (children.size === 0) return notFound;
    return [200, [...children].sort(([a], [b]) => a.localeCompare(b)).map(([each, kind]) => entry(each, kind === 'dir' ? 'dir' : 'file', kind === 'dir' ? 0 : Number(kind.slice(5))))];
  }

  function listPulls(url: URL): Answer {
    const state = url.searchParams.get('state') ?? 'open';
    const base = url.searchParams.get('base');
    const found = pulls.filter((pull) => (state === 'all' || pull.state === state) && (base === null || pull.base === base)).sort((a, b) => b.number - a.number);
    return paginate(
      found.map((pull) => pullJson(pull)),
      url,
    );
  }

  function reviewJson(pull: FakePull, review: FakeReview) {
    return { id: review.id, node_id: `PRR_${review.id}`, user: account(review.user), body: '', state: review.state, html_url: `${SITE}/${repository}/pull/${pull.number}#pullrequestreview-${review.id}`, pull_request_url: `${API}/repos/${repository}/pulls/${pull.number}`, author_association: 'MEMBER', submitted_at: review.submitted_at, commit_id: review.commit_id };
  }

  function eventJson(event: FakeEvent) {
    return { id: event.id, node_id: `E_${event.id}`, url: `${API}/repos/${repository}/issues/events/${event.id}`, actor: account(event.actor), event: event.event, commit_id: null, commit_url: null, created_at: event.created_at, performed_via_github_app: null };
  }

  function repositoryRoute(user: FakeUser, key: string, route: string, url: URL): Answer {
    const level = access.get(key) ?? 'write';
    if (level === 'none') return notFound;
    if (route === '') return [200, { ...repositorySummary(), permissions: { admin: false, maintain: false, push: level === 'write', triage: level === 'write', pull: true }, allow_squash_merge: true, allow_merge_commit: true }];
    if (route === '/commits') return listCommits(url);
    const [, sha, pullsOfCommit] = route.match(/^\/commits\/([0-9a-f]{40})(\/pulls)?$/) ?? [];
    if (sha !== undefined) {
      const commit = commits.get(sha);
      if (!commit) return [422, { message: `No commit found for SHA: ${sha}`, status: '422' }];
      if (pullsOfCommit === undefined) return [200, commitJson(commit, true)];
      return paginate(
        pulls.filter((pull) => (pull.merge_commit_sha === sha && !(hidingMerges && commit.parents.length > 1)) || pull.headSha === sha).map((pull) => pullJson(pull)),
        url,
      );
    }
    const [, spec] = route.match(/^\/compare\/(.+)$/) ?? [];
    if (spec !== undefined) return compare(spec, url);
    const [, path] = route.match(/^\/contents\/(.+)$/) ?? [];
    if (path !== undefined) return contents(decodeURIComponent(path), url);
    if (route === '/pulls') return listPulls(url);
    const [, number, part] = route.match(/^\/(?:pulls|issues)\/(\d+)(\/files|\/reviews|\/events)?$/) ?? [];
    if (number !== undefined) {
      const pull = pulls.find((each) => each.number === Number(number));
      if (!pull) return notFound;
      if (part === undefined) return [200, pullJson(pull, true)];
      if (part === '/files')
        return paginate(
          pullFiles(pull).map((file) => fileJson(file, pull.headSha)),
          url,
        );
      if (part === '/reviews')
        return paginate(
          pull.reviews.map((review) => reviewJson(pull, review)),
          url,
        );
      return paginate(pull.events.map(eventJson), url);
    }
    const [, branch] = route.match(/^\/rules\/branches\/(.+)$/) ?? [];
    if (branch !== undefined) {
      const held = rules.get(decodeURIComponent(branch)) ?? [];
      return held === 'unavailable' ? upgrade : paginate(held, url);
    }
    throw new Error(`The fake GitHub has no route for ${route}, asked by ${user.login}`);
  }

  function route(key: string, url: URL): Answer {
    const user = userOf(key);
    if (url.pathname === '/user') return [200, { ...account(user), name: user.name, email: null }];
    const [, login] = url.pathname.match(/^\/users\/([^/]+)$/) ?? [];
    if (login !== undefined) {
      const found = [...users.values()].find((each) => each.login === decodeURIComponent(login));
      return found ? [200, { ...account(found), name: found.name }] : notFound;
    }
    const prefix = [`/repos/${repository}`, `/repositories/${REPOSITORY_ID}`].find((each) => url.pathname === each || url.pathname.startsWith(`${each}/`));
    if (prefix === undefined) return notFound;
    return repositoryRoute(user, key, url.pathname.slice(prefix.length), url);
  }

  function api(uri: string, headers: Record<string, string | undefined>): Answer {
    const url = new URL(`${new URL(API).origin}${uri}`);
    const token = headers.authorization?.replace(/^Bearer /, '');
    const conditional = headers['if-none-match'] !== undefined;
    const log = (answer: Answer): Answer => {
      requests.push({ method: 'GET', path: uri, status: answer[0], conditional, ...(token !== undefined && { token }) });
      return answer;
    };
    if (failing !== undefined) return log([failing, { message: 'Server Error' }]);
    const instead = toldFor(`GET ${uri}`);
    if (instead) return log(instead);
    const grant = grants.find(({ access: held }) => held === token);
    if (!grant) return log([401, { message: 'Bad credentials', documentation_url: 'https://docs.github.com/rest', status: '401' }]);
    if (limited) return log([403, { message: 'API rate limit exceeded for user ID 1.', documentation_url: 'https://docs.github.com/rest/overview/rate-limits-for-the-rest-api' }, { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(Math.floor(START / 1000) + 3600) }]);
    const [status, body, extra = {}] = route(grant.user, url);
    if (status !== 200) return log([status, body, extra]);
    const etag = `W/"${createHash('sha256').update(`${token} ${JSON.stringify(body)}`).digest('hex')}"`;
    if (headers['if-none-match'] === etag) return log([304, '', { ETag: etag }]);
    return log([200, body, { ...extra, ETag: etag, 'x-ratelimit-remaining': '4999' }]);
  }

  function grant(user: string): Grant {
    const issued = { user, access: `access-${next()}-${user}`, refresh: `refresh-${next()}-${user}` };
    grants.push(issued);
    return issued;
  }

  function tokenJson({ access: accessToken, refresh }: Grant) {
    return { access_token: accessToken, expires_in: 28800, refresh_token: refresh, refresh_token_expires_in: 15724800, token_type: 'bearer', scope: '' };
  }

  function site(uri: string, body: string): Answer {
    const fields = new URLSearchParams(body);
    const log = (answer: Answer): Answer => {
      requests.push({ method: 'POST', path: `${uri} ${fields.get('grant_type') ?? ''}`.trim(), status: answer[0], conditional: false });
      return answer;
    };
    if (failing !== undefined) return log([failing, 'Server Error']);
    const instead = toldFor(`POST ${uri} ${fields.get('grant_type') ?? ''}`.trim());
    if (instead) return log(instead);
    if (fields.get('client_id') !== CLIENT_ID) return log([200, { error: 'incorrect_client_credentials', error_description: 'The client_id and/or client_secret passed are incorrect.', error_uri: 'https://docs.github.com/apps/managing-oauth-apps/troubleshooting-oauth-app-access-token-request-errors/#incorrect-client-credentials' }]);
    if (uri === '/login/device/code') {
      const device: Device = { deviceCode: `device-${next()}`, userCode: `WDJB-${String(next()).padStart(4, '0')}`, state: 'pending', slowDown: false };
      devices.push(device);
      return log([200, { device_code: device.deviceCode, user_code: device.userCode, verification_uri: `${SITE}/login/device`, expires_in: 899, interval: 5 }]);
    }
    if (fields.get('grant_type') === 'refresh_token') {
      const held = grants.find(({ refresh }) => refresh === fields.get('refresh_token'));
      if (!held) return log([200, { error: 'bad_refresh_token', error_description: 'The refresh token passed is incorrect or expired.', error_uri: 'https://docs.github.com/apps/managing-oauth-apps/troubleshooting-oauth-app-access-token-request-errors/#bad-verification-code' }]);
      grants = grants.filter((each) => each !== held);
      return log([200, tokenJson(grant(held.user))]);
    }
    const device = devices.find(({ deviceCode }) => deviceCode === fields.get('device_code'));
    const error = (code: string, description: string, extra: object = {}): Answer => log([200, { error: code, error_description: description, error_uri: 'https://docs.github.com/developers/apps/authorizing-oauth-apps#error-codes-for-the-device-flow', ...extra }]);
    if (!device || device.state === 'expired') return error('expired_token', 'The device_code has expired.');
    if (device.slowDown) {
      device.slowDown = false;
      return error('slow_down', 'Too many requests have been made in the same timeframe.', { interval: 10 });
    }
    if (device.state === 'denied') return error('access_denied', 'The authorization request was denied.');
    if (device.state === 'pending' || device.user === undefined) return error('authorization_pending', 'The authorization request is still pending.');
    devices = devices.filter((each) => each !== device);
    return log([200, tokenJson(grant(device.user))]);
  }

  function deviceOf(code: string): Device {
    const device = devices.find(({ userCode }) => userCode === code);
    if (!device) throw new Error(`The fake GitHub issued no code ${code}`);
    return device;
  }

  function reset() {
    commits = new Map();
    branches = new Map();
    pulls = [];
    devices = [];
    grants = [];
    requests = [];
    rules.clear();
    access.clear();
    limited = false;
    mergeCommits = true;
    squashes = true;
    told = [];
    hidingMerges = false;
    refusingBranches = false;
    failing = undefined;
    ticks = 0;
  }

  function commit(branch: string, request: CommitRequest): string {
    const parent = branches.get(branch);
    const sha = record(parent === undefined ? [] : [parent], request, apply(commits.get(parent ?? '')?.tree ?? new Map(), request.changes));
    branches.set(branch, sha);
    return sha;
  }

  function merge(branch: string, from: string, request: CommitRequest): string {
    const parent = branches.get(branch) ?? record([], { author: '', message: `Start ${branch}` }, new Map());
    const second = resolve(from);
    if (second === undefined) throw new Error(`The fake GitHub has nothing named ${from} to merge`);
    const tree = apply(new Map([...(commits.get(parent)?.tree ?? new Map()), ...(commits.get(second) as FakeCommit).tree]), request.changes);
    const sha = record([parent, second], request, tree);
    branches.set(branch, sha);
    return sha;
  }

  function open({ base, user, title, body = null, draft = false, changes, head }: PullRequest): number {
    const baseSha = branches.get(base);
    const baseTree: Tree = commits.get(baseSha ?? '')?.tree ?? new Map();
    const number = pulls.length + 1;
    const headSha = head === undefined ? record(baseSha === undefined ? [] : [baseSha], { author: user, message: title }, apply(baseTree, changes)) : (resolve(head) as string);
    const at = tick();
    pulls.push({ number, title, body, draft, state: 'open', user: userOf(user), base, baseSha: baseSha ?? '0'.repeat(40), baseTree, headRef: head !== undefined && branches.has(head) ? head : `change-${number}`, headSha, created_at: at, updated_at: at, closed_at: null, merged_at: null, merge_commit_sha: null, merged_by: null, pusher: userOf(user), conflicted: false, reviews: [], events: [] });
    return number;
  }

  function push(number: number, request: CommitRequest): string {
    const pull = pullOf(number);
    pull.headSha = record([pull.headSha], request, apply((commits.get(pull.headSha) as FakeCommit).tree, request.changes));
    if (request.author !== '') pull.pusher = userOf(request.author);
    pull.updated_at = tick();
    return pull.headSha;
  }

  function review(number: number, user: string, state: string) {
    const pull = pullOf(number);
    pull.updated_at = tick();
    pull.reviews.push({ id: next(), user: userOf(user), state, submitted_at: pull.updated_at, commit_id: pull.headSha });
  }

  function ready(number: number, user: string) {
    const pull = pullOf(number);
    pull.draft = false;
    pull.updated_at = tick();
    pull.events.push({ id: next(), actor: userOf(user), event: 'ready_for_review', created_at: pull.updated_at });
  }

  function unready(number: number, user: string) {
    const pull = pullOf(number);
    pull.draft = true;
    pull.updated_at = tick();
    pull.events.push({ id: next(), actor: userOf(user), event: 'convert_to_draft', created_at: pull.updated_at });
  }

  function ruleFor(branch: string): RuleParameters | undefined {
    const held = rules.get(branch);
    const rule = Array.isArray(held) ? (held as { type?: string; parameters?: RuleParameters }[]).find(({ type }) => type === 'pull_request') : undefined;
    return rule?.parameters;
  }

  function standing(pull: FakePull): FakeReview[] {
    const latest = new Map<number, FakeReview>();
    for (const each of pull.reviews) if (['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'].includes(each.state)) latest.set(each.user.id, each);
    return [...latest.values()];
  }

  function decision(pull: FakePull): string | null {
    const rule = ruleFor(pull.base);
    const held = standing(pull);
    if (held.some(({ state }) => state === 'CHANGES_REQUESTED')) return 'CHANGES_REQUESTED';
    const counted = held.filter(({ state, user }) => state === 'APPROVED' && !(rule?.require_last_push_approval && user.id === pull.pusher.id));
    const required = rule?.required_approving_review_count ?? 0;
    if (counted.length >= Math.max(required, 1)) return 'APPROVED';
    return required > 0 ? 'REVIEW_REQUIRED' : null;
  }

  function reviewedJson(pull: FakePull, viewer: FakeUser) {
    const own = pull.reviews.filter(({ user }) => user.id === viewer.id).at(-1);
    return { number: pull.number, reviewDecision: decision(pull), viewerDidAuthor: pull.user.id === viewer.id, viewerLatestReview: own ? { state: own.state } : null };
  }

  function graphql(user: FakeUser, key: string, { query = '', variables = {} }: { query?: string; variables?: Sent }): Answer {
    const [, operation] = query.match(/^(?:query|mutation) (\w+)/) ?? [];
    const level = access.get(key) ?? 'write';
    if (level === 'none') return [200, { data: { repository: null }, errors: [{ type: 'NOT_FOUND', path: ['repository'], message: `Could not resolve to a Repository with the name '${repository}'.` }] }];
    if (operation === 'Open') return [200, { data: { repository: { pullRequests: { nodes: pulls.filter((pull) => pull.state === 'open' && pull.base === variables.branch).sort((a, b) => b.number - a.number).slice(0, 100).map((pull) => reviewedJson(pull, user)) } } } }];
    if (operation === 'One') {
      const pull = pulls.find((each) => each.number === variables.number);
      return [200, { data: { repository: { pullRequest: pull ? reviewedJson(pull, user) : null } } }];
    }
    const pull = pulls.find((each) => `PR_${each.number}` === variables.id);
    const field = operation === 'Ready' ? 'markPullRequestReadyForReview' : 'convertPullRequestToDraft';
    if (!pull || (operation !== 'Ready' && operation !== 'Unready')) throw new Error(`The fake GitHub cannot answer the GraphQL operation ${operation}`);
    if (level !== 'write') return [200, { data: { [field]: null }, errors: [{ type: 'FORBIDDEN', path: [field], message: `${user.login} does not have the correct permissions to execute \`${field[0]?.toUpperCase()}${field.slice(1)}\`` }] }];
    if (operation === 'Ready' && pull.draft) ready(pull.number, key);
    if (operation === 'Unready' && !pull.draft) unready(pull.number, key);
    return [200, { data: { [field]: { pullRequest: { isDraft: pull.draft } } } }];
  }

  function violation(pull: FakePull, method: string): string | undefined {
    const rule = ruleFor(pull.base);
    if (!rule) return undefined;
    if (rule.allowed_merge_methods && !rule.allowed_merge_methods.includes(method)) return `Repository rule violations found\n\nThis branch does not allow the ${method} merge method.`;
    if (decision(pull) === 'APPROVED') return undefined;
    const stale = standing(pull).find(({ state, user }) => state === 'APPROVED' && user.id === pull.pusher.id);
    if (rule.require_last_push_approval && stale) return `Repository rule violations found\n\nWaiting on 1 reapproval from someone other than the last pusher.\n\nReview from ${stale.user.login} is stale because it was submitted before the most recent code changes.\n\n`;
    return 'Repository rule violations found\n\nAt least 1 approving review is required by reviewers with write access.\n\n';
  }

  function mergePull(pull: FakePull, key: string, sent: Sent): Answer {
    const method = typeof sent.merge_method === 'string' ? sent.merge_method : 'merge';
    if (pull.merged_at !== null) return [200, { sha: pull.merge_commit_sha, merged: true, message: 'Pull Request successfully merged' }];
    if (pull.state !== 'open' || pull.draft) return [405, { message: 'Pull Request is not mergeable', documentation_url: 'https://docs.github.com/rest/pulls/pulls#merge-a-pull-request', status: '405' }];
    if (sent.sha !== undefined && sent.sha !== pull.headSha) return [409, { message: 'Head branch was modified. Review and try the merge again.', documentation_url: 'https://docs.github.com/rest/pulls/pulls#merge-a-pull-request', status: '409' }];
    if (method === 'merge' && !mergeCommits) return [405, { message: 'Merge commits are not allowed on this repository.', documentation_url: 'https://docs.github.com/rest/pulls/pulls#merge-a-pull-request', status: '405' }];
    if (method === 'squash' && !squashes) return [405, { message: 'Squash merges are not allowed on this repository.', documentation_url: 'https://docs.github.com/rest/pulls/pulls#merge-a-pull-request', status: '405' }];
    const broken = violation(pull, method);
    if (broken !== undefined) return [405, { message: broken, documentation_url: 'https://docs.github.com/rest/pulls/pulls#merge-a-pull-request', status: '405' }];
    if (pull.conflicted) return [405, { message: 'Pull Request has merge conflicts', documentation_url: 'https://docs.github.com/rest/pulls/pulls#merge-a-pull-request', status: '405' }];
    const message = [sent.commit_title, sent.commit_message].filter((part) => typeof part === 'string' && part !== '').join('\n\n');
    return [200, { sha: accept(pull.number, { by: key, method: method === 'merge' ? 'merge' : 'squash', message }), merged: true, message: 'Pull Request successfully merged' }];
  }

  function openPull(key: string, sent: Sent): Answer {
    const { title, head, base, body, draft } = sent as { title: string; head: string; base: string; body?: string; draft?: boolean };
    const failed = (message: string): Answer => [422, { message: 'Validation Failed', errors: [{ resource: 'PullRequest', code: 'custom', message }], documentation_url: 'https://docs.github.com/rest/pulls/pulls#create-a-pull-request', status: '422' }];
    const headSha = branches.get(head);
    if (headSha === undefined) return [422, { message: 'Validation Failed', errors: [{ resource: 'PullRequest', field: 'head', code: 'invalid' }], status: '422' }];
    if (pulls.some((pull) => pull.state === 'open' && pull.headRef === head && pull.base === base)) return failed(`A pull request already exists for ${owner}:${head}.`);
    const baseSha = branches.get(base);
    if (baseSha !== undefined && ancestors(baseSha).has(headSha)) return failed(`No commits between ${base} and ${head}`);
    const number = open({ base, user: key, title, body: body ?? null, draft: draft === true, head });
    return [201, pullJson(pullOf(number), true)];
  }

  function writeRoute(user: FakeUser, key: string, method: string, route: string, sent: Sent): Answer {
    const level = access.get(key) ?? 'write';
    if (level === 'none') return notFound;
    const forbidden: Answer = [403, { message: 'Resource not accessible by integration', documentation_url: 'https://docs.github.com/rest', status: '403' }];
    const [, number, part, review] = route.match(/^\/pulls\/(\d+)(?:\/(merge|reviews)(?:\/(\d+)\/dismissals)?)?$/) ?? [];
    const pull = number === undefined ? undefined : pulls.find((each) => each.number === Number(number));
    if (number !== undefined && !pull) return notFound;
    if (pull && method === 'POST' && part === 'reviews') {
      if (pull.user.id === user.id) return [422, { message: 'Unprocessable Entity', errors: ['Review Can not approve your own pull request'], documentation_url: 'https://docs.github.com/rest/pulls/reviews#create-a-review-for-a-pull-request', status: '422' }];
      pull.updated_at = tick();
      const created = { id: next(), user, state: 'APPROVED', submitted_at: pull.updated_at, commit_id: pull.headSha };
      pull.reviews.push(created);
      return [200, reviewJson(pull, created)];
    }
    if (level !== 'write') return forbidden;
    if (pull && method === 'PUT' && part === 'reviews' && review !== undefined) {
      const found = pull.reviews.find(({ id }) => id === Number(review));
      if (!found) return notFound;
      found.state = 'DISMISSED';
      pull.updated_at = tick();
      return [200, reviewJson(pull, found)];
    }
    if (pull && method === 'PUT' && part === 'merge') return mergePull(pull, key, sent);
    if (pull && method === 'PATCH' && part === undefined) {
      if (sent.state === 'closed' && pull.state === 'open') close(pull.number);
      return [200, pullJson(pull, true)];
    }
    if (method === 'POST' && route === '/pulls') return openPull(key, sent);
    if (method === 'POST' && route === '/git/refs') {
      const name = String(sent.ref).replace(/^refs\/heads\//, '');
      if (refusingBranches) return [403, { message: 'Resource not accessible by integration', documentation_url: 'https://docs.github.com/rest/git/refs#create-a-reference', status: '403' }];
      if (branches.has(name)) return [422, { message: 'Reference already exists', documentation_url: 'https://docs.github.com/rest/git/refs#create-a-reference', status: '422' }];
      if (!commits.has(String(sent.sha))) return [422, { message: 'Object does not exist', documentation_url: 'https://docs.github.com/rest/git/refs#create-a-reference', status: '422' }];
      branches.set(name, String(sent.sha));
      return [201, { ref: sent.ref, node_id: `REF_${name}`, url: `${API}/repos/${repository}/git/${sent.ref}`, object: { sha: sent.sha, type: 'commit', url: `${API}/repos/${repository}/git/commits/${sent.sha}` } }];
    }
    const [, removed] = route.match(/^\/git\/refs\/heads\/(.+)$/) ?? [];
    if (method === 'DELETE' && removed !== undefined) {
      if (!branches.delete(decodeURIComponent(removed))) return [422, { message: 'Reference does not exist', documentation_url: 'https://docs.github.com/rest/git/refs#delete-a-reference', status: '422' }];
      return [204, ''];
    }
    throw new Error(`The fake GitHub has no route for ${method} ${route}, asked by ${user.login}`);
  }

  function write(method: string, uri: string, headers: Record<string, string | undefined>, sent: Sent, graph = graphOnApi && uri === '/graphql'): Answer {
    const token = headers.authorization?.replace(/^Bearer /, '');
    const log = (answer: Answer): Answer => {
      requests.push({ method, path: uri, status: answer[0], conditional: false, ...(token !== undefined && { token }), body: sent });
      return answer;
    };
    if (failing !== undefined) return log([failing, { message: 'Server Error' }]);
    const instead = toldFor(`${method} ${uri}${graph ? ` ${String(sent.query).match(/^(?:query|mutation) (\w+)/)?.[1]}` : ''}`);
    if (instead) return log(instead);
    if (method === 'DELETE' && uri === `/applications/${CLIENT_ID}/token`) {
      if (headers.authorization !== `Basic ${Buffer.from(`${CLIENT_ID}:${CLIENT_SECRET}`).toString('base64')}`) return log([401, { message: 'Bad credentials', documentation_url: 'https://docs.github.com/rest', status: '401' }]);
      const revoked = grants.find(({ access: issued }) => issued === (sent as { access_token?: string }).access_token);
      if (!revoked) return log(notFound);
      grants = grants.filter((each) => each !== revoked);
      return log([204, '']);
    }
    const held = grants.find(({ access: issued }) => issued === token);
    if (!held) return log([401, { message: 'Bad credentials', documentation_url: 'https://docs.github.com/rest', status: '401' }]);
    if (limited) return log([403, { message: 'You have exceeded a secondary rate limit.', documentation_url: 'https://docs.github.com/rest/overview/rate-limits-for-the-rest-api' }, { 'retry-after': '60' }]);
    const user = userOf(held.user);
    if (graph) return log(graphql(user, held.user, sent));
    const prefix = `/repos/${repository}`;
    if (!uri.startsWith(`${prefix}/`)) return log(notFound);
    return log(writeRoute(user, held.user, method, uri.slice(prefix.length), sent));
  }

  function close(number: number) {
    const pull = pullOf(number);
    pull.state = 'closed';
    pull.closed_at = tick();
    pull.updated_at = pull.closed_at;
  }

  function accept(number: number, { by, method, message }: { by: string; method: 'squash' | 'merge'; message: string }): string {
    const pull = pullOf(number);
    const sha = method === 'merge' ? merge(pull.base, pull.headSha, { author: by, message }) : commit(pull.base, { author: by, message, changes: Object.fromEntries(pullFiles(pull).flatMap(({ filename, status, previous_filename }) => [...(previous_filename === undefined ? [] : [[previous_filename, null]]), [filename, status === 'removed' ? null : ((commits.get(pull.headSha) as FakeCommit).tree.get(filename) as string)]])) });
    close(number);
    pull.merged_at = pull.closed_at;
    pull.merge_commit_sha = sha;
    pull.merged_by = userOf(by);
    return sha;
  }

  nock.disableNetConnect();
  nock(new URL(API).origin)
    .persist()
    .get(anyPath)
    .reply(async function (uri) {
      await stalled;
      const headers = { ...this.req.headers } as unknown as Record<string, string | undefined>;
      answering += 1;
      busiest = Math.max(busiest, answering);
      await new Promise((resolve) => setImmediate(resolve));
      answering -= 1;
      return api(uri.slice(BASE.length), headers) as [number, nock.Body, Record<string, string>?];
    });
  for (const method of ['post', 'put', 'patch', 'delete'] as const) {
    nock(new URL(API).origin)
      .persist()
      [method](anyPath)
      .reply(async function (uri, body) {
      await stalled;
        const headers = { ...this.req.headers } as unknown as Record<string, string | undefined>;
        return write(method.toUpperCase(), uri.slice(BASE.length), headers, (typeof body === 'object' && body !== null ? body : {}) as Sent) as [number, nock.Body, Record<string, string>?];
      });
  }
  if (!graphOnApi) {
    const { origin, pathname } = new URL(GRAPHQL);
    nock(origin)
      .persist()
      .post(pathname)
      .reply(async function (_uri, body) {
      await stalled;
        const headers = { ...this.req.headers } as unknown as Record<string, string | undefined>;
        return write('POST', '/graphql', headers, (typeof body === 'object' && body !== null ? body : {}) as Sent, true) as [number, nock.Body, Record<string, string>?];
      });
  }
  nock(SITE)
    .persist()
    .post(/^\/login\//)
    .reply(async (uri, body) => {
      await stalled;
      return site(uri, typeof body === 'string' ? body : new URLSearchParams(body as Record<string, string>).toString()) as [number, nock.Body, Record<string, string>?];
    });

  return {
    repository,
    reset,
    commit,
    merge,
    open,
    push,
    review,
    ready,
    close,
    accept,
    addUser(key: string, user: FakeUser) {
      users.set(key, user);
    },
    user: userOf,
    branch(branchName: string, at: string) {
      branches.set(branchName, resolve(at) as string);
    },
    head: (branchName: string) => branches.get(branchName),
    enterCode(code: string, user: string) {
      Object.assign(deviceOf(code), { state: 'entered', user });
    },
    denyCode(code: string) {
      deviceOf(code).state = 'denied';
    },
    expireCode(code: string) {
      deviceOf(code).state = 'expired';
    },
    slowDown(code: string) {
      deviceOf(code).slowDown = true;
    },
    revoke(user: string, what: 'access' | 'both') {
      grants = what === 'both' ? grants.filter((each) => each.user !== user) : grants.map((each) => (each.user === user ? { ...each, access: `revoked-${next()}` } : each));
    },
    tokens: (user: string) => grants.filter((each) => each.user === user).map(({ access: accessToken, refresh }) => ({ access: accessToken, refresh })),
    setAccess(user: string, level: 'none' | 'read' | 'write') {
      access.set(user, level);
    },
    setRules(branchName: string, held: unknown[] | 'unavailable') {
      rules.set(branchName, held);
    },
    limit(on: boolean) {
      limited = on;
    },
    conflict(number: number) {
      pullOf(number).conflicted = true;
    },
    allowMergeCommits(on: boolean) {
      mergeCommits = on;
    },
    allowSquashes(on: boolean) {
      squashes = on;
    },
    answerNext(asked: RegExp, answer: Answer, times = 1) {
      told.push({ asked, answer, times });
    },
    refuseBranches(on: boolean) {
      refusingBranches = on;
    },
    hideMerges(on: boolean) {
      hidingMerges = on;
    },
    pull: (number: number) => pullOf(number),
    written: () => requests.filter(({ method, path }) => method !== 'GET' && !path.startsWith('/login/')),
    stall() {
      stalled = new Promise(() => {});
      const awake = setInterval(() => {}, 1000);
      return () => {
        clearInterval(awake);
        stalled = undefined;
      };
    },
    fail(status: number | undefined) {
      failing = status;
    },
    requests: () => requests,
    busiest: () => busiest,
    forget() {
      requests = [];
      busiest = 0;
    },
    made: (pattern: RegExp, status?: number) => requests.filter(({ path, status: answered }) => pattern.test(path) && (status === undefined || answered === status)).length,
  };
}
