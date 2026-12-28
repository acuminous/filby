import type { Approval, Change, ChangeRelease, Migration, Origin, User } from '@filby/driver-interface';
import { ChangeType } from '@filby/driver-interface';
import type { GitHub } from './github.js';
import { AT_ONCE, mapLimited, unexpected } from './github.js';
import type { ApiCommit, ApiFile, Carried, History, Labels } from './history.js';
import { refPath } from './history.js';
import { fromTrailer, isLink, parseMessage, pullNumber } from './message.js';
import type { Account, Commit, Configuration, Server, Session } from './types.js';

export type ApiPull = {
  number: number;
  node_id: string;
  html_url: string;
  state: string;
  title: string;
  body: string | null;
  draft: boolean;
  created_at: string;
  updated_at: string;
  merged_at: string | null;
  merge_commit_sha: string | null;
  user: Account | null;
  head: { ref: string; sha: string; repo: { full_name: string } | null };
  base: { ref: string; sha: string };
  merged_by?: Account | null;
};

type ApiReview = {
  id: number;
  user: Account | null;
  state: string;
  submitted_at?: string;
};

type Core = Pick<Change, 'id' | 'title' | 'comment' | 'migrations' | 'changeTypes' | 'link' | 'author' | 'approver' | 'approvedAt'> & { authoredAt: string };

const migrationFile = /^(\d+)[^/]*\.(ya?ml|json|sql)$/;
const decisive = ['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'];
const SETTLED_AFTER = 600_000;

export type Standing = { id: number; user: Account; submitted_at: string };

export type Changes = ReturnType<typeof createChanges>;

export function compact<Item extends object>(item: Item): Item {
  return Object.fromEntries(Object.entries(item).filter(([, value]) => value !== undefined)) as Item;
}

export function levelOf(name: string): number | undefined {
  const [, level] = name.match(migrationFile) ?? [];
  return level === undefined ? undefined : Number.parseInt(level, 10);
}

export function createChanges(configuration: Configuration, github: GitHub, history: History) {
  const { repo } = history;
  const { repository, folders, addresses } = configuration;

  function person(session: Session, account: Account): Promise<User> {
    return github.once(session, `user ${account.login}`, async () => {
      const reply = await github.get<{ name?: string | null }>(session, `/users/${encodeURIComponent(account.login)}`, false);
      const name = reply.status === 200 && typeof reply.body?.name === 'string' && reply.body.name.trim() !== '' ? reply.body.name.trim() : account.login;
      return { id: String(account.id), name, link: account.html_url };
    });
  }

  async function committer(session: Session, commit: Commit): Promise<User> {
    return commit.account ? person(session, commit.account) : { id: commit.gitAuthor.email, name: commit.gitAuthor.name };
  }

  function placed(filename: string) {
    const order = folders.findIndex(({ path }) => filename.startsWith(`${path}/`));
    const folder = folders[order];
    return folder && { order, folder, name: filename.slice(folder.path.length + 1) };
  }

  function classify(files: ApiFile[], blobs: string): { migrations: Migration[]; changeTypes: ChangeType[] } {
    const found: { order: number; migration: Migration }[] = [];
    let code = false;
    let edited = false;
    let touched = false;
    const held = (filename: string) => {
      const place = placed(filename);
      if (place && levelOf(place.name) !== undefined) edited = true;
      else if (place && filename !== configuration.packageFile) touched = true;
      return place;
    };
    for (const file of files) {
      if (file.previous_filename !== undefined && !held(file.previous_filename)) code = true;
      const place = placed(file.filename);
      const level = place && levelOf(place.name);
      if (!place) code = true;
      else if (file.status === 'added' && level !== undefined) found.push({ order: place.order, migration: { namespace: place.folder.namespace, level, name: place.name, link: `${blobs}/${refPath(file.filename)}` } });
      else held(file.filename);
    }
    const migrations = found.sort((a, b) => a.order - b.order || a.migration.level - b.migration.level).map(({ migration }) => migration);
    const other = edited || (migrations.length === 0 && (touched || !code));
    return { migrations, changeTypes: [...(migrations.length > 0 ? [ChangeType.MIGRATIONS] : []), ...(code ? [ChangeType.CODE] : []), ...(other ? [ChangeType.OTHER] : [])] };
  }

  async function standing(session: Session, number: number, revalidate = true): Promise<Standing[]> {
    const reply = await github.all<ApiReview>(session, `${repo}/pulls/${number}/reviews?per_page=100`, revalidate);
    if (reply.status !== 200) return [];
    const latest = new Map<number, Standing & { state: string }>();
    for (const review of reply.body) {
      const { id, user, submitted_at, state } = review;
      if (user && submitted_at !== undefined && decisive.includes(state)) latest.set(user.id, { id, user, submitted_at, state });
    }
    return [...latest.values()].filter(({ state }) => state === 'APPROVED').sort((a, b) => Date.parse(a.submitted_at) - Date.parse(b.submitted_at));
  }

  async function approvals(session: Session, number: number, revalidate = true): Promise<Approval[]> {
    return Promise.all((await standing(session, number, revalidate)).map(async ({ user, submitted_at }) => ({ approver: await person(session, user), approvedAt: submitted_at })));
  }

  async function pullsWith(session: Session, sha: string): Promise<ApiPull[]> {
    const reply = await github.all<ApiPull>(session, `${repo}/commits/${sha}/pulls?per_page=100`, false);
    return reply.status === 200 ? reply.body.filter((pull) => pull.merged_at !== null) : [];
  }

  async function mergedPull(session: Session, sha: string): Promise<ApiPull | undefined> {
    return (await pullsWith(session, sha)).find((pull) => pull.merge_commit_sha === sha);
  }

  async function filesOf(session: Session, sha: string): Promise<ApiFile[]> {
    const files: ApiFile[] = [];
    for (let path: string | undefined = `${repo}/commits/${sha}`; path !== undefined; ) {
      const reply: Awaited<ReturnType<typeof github.get<ApiCommit>>> = await github.get<ApiCommit>(session, path, false);
      if (reply.status !== 200) throw unexpected(reply, `the commit ${sha}`);
      files.push(...(reply.body.files ?? []));
      path = reply.next;
    }
    return files;
  }

  function core(session: Session, sha: string): Promise<Core> {
    return github.once(session, `change ${sha}`, async () => {
      const commit = await history.load(session, sha);
      if (!commit) throw new Error(`GitHub did not return the commit ${sha}`);
      const { title, comment, authored, approved, draft } = parseMessage(commit.message);
      const described = { id: sha, title, comment, ...classify(await filesOf(session, sha), `${addresses.site}/${repository}/blob/${sha}`), authoredAt: commit.authoredAt };
      if (authored !== undefined) {
        const approver = approved === undefined ? undefined : fromTrailer(approved, addresses);
        const number = pullNumber(draft, repository, addresses);
        const approval = approver && number !== undefined ? (await approvals(session, number, false)).find((each) => each.approver.id === approver.id) : undefined;
        return compact({ ...described, link: isLink(draft) ? draft : commit.link, author: fromTrailer(authored, addresses), approver, approvedAt: approval?.approvedAt });
      }
      const pull = await mergedPull(session, sha);
      if (!pull) return { ...described, link: commit.link, author: await committer(session, commit) };
      const [approval] = await approvals(session, pull.number, false);
      return compact({ ...described, link: pull.html_url, author: pull.user ? await person(session, pull.user) : await committer(session, commit), approver: approval?.approver, approvedAt: approval?.approvedAt });
    });
  }

  async function releasePull(session: Session, sha: string, branch: string | undefined): Promise<ApiPull | undefined> {
    const direct = await mergedPull(session, sha);
    if (direct || branch === undefined) return direct;
    const reply = await github.get<ApiPull[]>(session, `${repo}/pulls?state=closed&base=${encodeURIComponent(branch)}&sort=updated&direction=desc&per_page=100`);
    return reply.status === 200 ? reply.body.find((pull) => pull.merged_at !== null && pull.merge_commit_sha === sha) : undefined;
  }

  async function released(session: Session, merge: Commit, branch?: string): Promise<ChangeRelease> {
    const key = `released ${merge.sha}`;
    const { release, settled } = await github.once(session, key, async () => {
      const merger = await committer(session, merge);
      const pull = await releasePull(session, merge.sha, branch);
      if (!pull) return { release: { proposer: merger, proposedAt: merge.authoredAt, approvals: [], merger }, settled: configuration.now() - Date.parse(merge.committedAt) > SETTLED_AFTER };
      return { release: { proposer: pull.user ? await person(session, pull.user) : merger, proposedAt: pull.created_at, approvals: await approvals(session, pull.number, false), merger }, settled: true };
    });
    if (!settled) session.memo.delete(key);
    return release;
  }

  async function change(session: Session, { commit, merge, into }: Carried): Promise<Change> {
    const { authoredAt, ...described } = await core(session, commit.sha);
    return compact({ ...described, since: merge ? merge.committedAt : commit.committedAt, release: merge && (await released(session, merge, into)) });
  }

  async function listed(session: Session, found: AsyncGenerator<Carried>): Promise<Change[]> {
    const all: Carried[] = [];
    for await (const each of found) all.push(each);
    return mapLimited(all, AT_ONCE, (each) => change(session, each));
  }

  async function isChange(session: Session, commit: Commit, newest: Commit): Promise<boolean> {
    if (session.known.has(commit.sha)) return Date.parse(commit.committedAt) <= Date.parse(newest.committedAt);
    if (!(await history.within(session, commit.sha, newest))) return false;
    return !(await pullsWith(session, commit.sha)).some((pull) => pull.base.ref === history.first.branch && pull.merge_commit_sha !== commit.sha);
  }

  async function version(session: Session, sha: string): Promise<string | undefined> {
    return github.once(session, `version ${sha}`, async () => {
      const reply = await github.get<{ content?: string; encoding?: string }>(session, `${repo}/contents/${refPath(configuration.packageFile)}?ref=${sha}`, false);
      if (reply.status === 404) return undefined;
      if (reply.status !== 200) throw unexpected(reply, `${configuration.packageFile} at ${sha}`);
      if (reply.body.encoding !== 'base64' || typeof reply.body.content !== 'string') return undefined;
      try {
        const { version: found } = JSON.parse(Buffer.from(reply.body.content, 'base64').toString('utf8'));
        return typeof found === 'string' && found !== '' ? found : undefined;
      } catch {
        return undefined;
      }
    });
  }

  async function adding(session: Session, top: string, path: string): Promise<Commit | undefined> {
    return github.once(session, `added ${top} ${path}`, async () => {
      const reply = await github.all<ApiCommit>(session, `${repo}/commits?sha=${top}&path=${encodeURIComponent(path)}&per_page=100`, false);
      const oldest = reply.status === 200 ? reply.body.at(-1) : undefined;
      if (!oldest) return undefined;
      const merged = (await pullsWith(session, oldest.sha)).find((pull) => pull.base.ref === history.first.branch && pull.merge_commit_sha !== null)?.merge_commit_sha;
      return history.load(session, merged ?? oldest.sha);
    });
  }

  async function carrier(session: Session, labels: Labels | undefined, added: Commit): Promise<Commit | undefined> {
    if (!labels) return undefined;
    return github.once(session, `carrier ${labels.server.id} ${labels.base.sha} ${added.sha}`, async () => {
      for await (const { commit, merge } of history.carried(session, labels, added)) return commit.sha === added.sha ? merge : undefined;
      return undefined;
    });
  }

  async function origin(session: Session, server: Server, namespace: string, level: number): Promise<Origin | undefined> {
    const folder = folders.find((each) => each.namespace === namespace);
    const from = await history.start(session, server);
    if (!folder || !from) return undefined;
    const top = from.sha;
    const entries = await github.once(session, `folder ${top} ${folder.path}`, async () => {
      const reply = await github.get<{ name: string; path: string; type: string }[]>(session, `${repo}/contents/${refPath(folder.path)}?ref=${top}`, false);
      if (reply.status === 404) return [];
      if (reply.status !== 200 || !Array.isArray(reply.body)) throw unexpected(reply, `the folder ${folder.path}`);
      return reply.body;
    });
    const file = entries.find(({ name, type }) => type === 'file' && levelOf(name) === level);
    if (!file) return undefined;
    const added = await adding(session, top, file.path);
    if (!added) return undefined;
    const { migrations, author, authoredAt, approver, approvedAt, link } = await core(session, added.sha);
    const migration = migrations.find((each) => each.namespace === namespace && each.level === level) ?? { namespace, level, name: file.name, link: `${addresses.site}/${repository}/blob/${added.sha}/${refPath(file.path)}` };
    const merge = await carrier(session, server.upstream === undefined ? undefined : { server, base: from }, added);
    return compact({ migration, author, authoredAt, approver, approvedAt, release: merge && (await released(session, merge, server.branch)), link });
  }

  return { person, standing, approvals, classify, change, listed, isChange, version, origin };
}
