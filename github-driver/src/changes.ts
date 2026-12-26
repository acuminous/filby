import type { Approval, Change, ChangeRelease, Migration, Origin, User } from '@filby/driver-interface';
import { ChangeType } from '@filby/driver-interface';
import type { GitHub } from './github.js';
import { AT_ONCE, mapLimited, unexpected } from './github.js';
import type { ApiCommit, ApiFile, History } from './history.js';
import { fromTrailer, isLink, parseMessage, pullNumber } from './message.js';
import type { Account, Commit, Configuration, Line, Segment, Server, Session } from './types.js';

export type ApiPull = {
  number: number;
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
  head: { sha: string; repo: { full_name: string } | null };
  base: { ref: string; sha: string };
  merged_by?: Account | null;
};

type ApiReview = {
  user: Account | null;
  state: string;
  submitted_at?: string;
};

type Core = Pick<Change, 'id' | 'title' | 'comment' | 'migrations' | 'changeTypes' | 'link' | 'author' | 'approver' | 'approvedAt'> & { authoredAt: string };

const migrationFile = /^(\d+)[^/]*\.(ya?ml|json|sql)$/;
const decisive = ['APPROVED', 'CHANGES_REQUESTED', 'DISMISSED'];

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
  const { repository, folders } = configuration;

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

  function classify(files: ApiFile[], blobs: string): { migrations: Migration[]; changeTypes: ChangeType[] } {
    const found: { order: number; migration: Migration }[] = [];
    let code = false;
    for (const file of files) {
      const order = folders.findIndex(({ path }) => file.filename.startsWith(`${path}/`));
      const folder = folders[order];
      if (!folder) {
        code = true;
        continue;
      }
      const name = file.filename.slice(folder.path.length + 1);
      const level = levelOf(name);
      if (file.status === 'added' && level !== undefined) found.push({ order, migration: { namespace: folder.namespace, level, name, link: `${blobs}/${encodeURI(file.filename)}` } });
    }
    const migrations = found.sort((a, b) => a.order - b.order || a.migration.level - b.migration.level).map(({ migration }) => migration);
    return { migrations, changeTypes: [...(migrations.length > 0 ? [ChangeType.MIGRATIONS] : []), ...(code ? [ChangeType.CODE] : [])] };
  }

  async function approvals(session: Session, number: number, revalidate = true): Promise<Approval[]> {
    const reply = await github.all<ApiReview>(session, `${repo}/pulls/${number}/reviews?per_page=100`, revalidate);
    if (reply.status !== 200) return [];
    const latest = new Map<number, ApiReview & { user: Account; submitted_at: string }>();
    for (const review of reply.body) {
      const { user, submitted_at } = review;
      if (user && submitted_at !== undefined && decisive.includes(review.state)) latest.set(user.id, { ...review, user, submitted_at });
    }
    const standing = [...latest.values()].filter(({ state }) => state === 'APPROVED').sort((a, b) => Date.parse(a.submitted_at) - Date.parse(b.submitted_at));
    return Promise.all(standing.map(async ({ user, submitted_at }) => ({ approver: await person(session, user), approvedAt: submitted_at })));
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
      const described = { id: sha, title, comment, ...classify(await filesOf(session, sha), `https://github.com/${repository}/blob/${sha}`), authoredAt: commit.authoredAt };
      if (authored !== undefined) {
        const approver = approved === undefined ? undefined : fromTrailer(approved);
        const number = pullNumber(draft, repository);
        const approval = approver && number !== undefined ? (await approvals(session, number, false)).find((each) => each.approver.id === approver.id) : undefined;
        return compact({ ...described, link: isLink(draft) ? draft : commit.link, author: fromTrailer(authored), approver, approvedAt: approval?.approvedAt });
      }
      const pull = await mergedPull(session, sha);
      if (!pull) return { ...described, link: commit.link, author: await committer(session, commit) };
      const [approval] = await approvals(session, pull.number, false);
      return compact({ ...described, link: pull.html_url, author: pull.user ? await person(session, pull.user) : await committer(session, commit), approver: approval?.approver, approvedAt: approval?.approvedAt });
    });
  }

  function released(session: Session, merge: Commit): Promise<ChangeRelease> {
    return github.once(session, `released ${merge.sha}`, async () => {
      const merger = await committer(session, merge);
      const pull = await mergedPull(session, merge.sha);
      if (!pull) return { proposer: merger, proposedAt: merge.authoredAt, approvals: [], merger };
      return { proposer: pull.user ? await person(session, pull.user) : merger, proposedAt: pull.created_at, approvals: await approvals(session, pull.number, false), merger };
    });
  }

  async function change(session: Session, line: Line, carried: Segment[], index: number): Promise<Change> {
    const sha = line.shas[index] as string;
    const { authoredAt, ...described } = await core(session, sha);
    const merge = history.carrier(carried, index);
    const commit = (await history.load(session, sha)) as Commit;
    return compact({ ...described, since: merge ? merge.committedAt : commit.committedAt, release: merge && (await released(session, merge)) });
  }

  async function listed(session: Session, line: Line, server: Server | undefined, from: number, to: number): Promise<Change[]> {
    const carried = server ? await history.segments(session, line, server) : [];
    const indexes = Array.from({ length: Math.max(to - from, 0) }, (_, offset) => from + offset);
    return mapLimited(indexes, AT_ONCE, (index) => change(session, line, carried, index));
  }

  async function version(session: Session, sha: string): Promise<string | undefined> {
    return github.once(session, `version ${sha}`, async () => {
      const reply = await github.get<{ content?: string; encoding?: string }>(session, `${repo}/contents/${encodeURI(configuration.packageFile)}?ref=${sha}`, false);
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

  async function adding(session: Session, line: Line, top: string, path: string): Promise<{ sha?: string; commit?: Commit }> {
    return github.once(session, `added ${top} ${path}`, async () => {
      const reply = await github.all<ApiCommit>(session, `${repo}/commits?sha=${top}&path=${encodeURIComponent(path)}&per_page=100`, false);
      const oldest = reply.status === 200 ? reply.body.at(-1) : undefined;
      if (!oldest) return {};
      if (line.index.has(oldest.sha)) return { sha: oldest.sha };
      const merged = (await pullsWith(session, oldest.sha)).map((pull) => pull.merge_commit_sha).find((each) => each !== null && line.index.has(each));
      if (typeof merged === 'string') return { sha: merged };
      return { commit: await history.load(session, oldest.sha) };
    });
  }

  async function origin(session: Session, line: Line, server: Server, position: number, namespace: string, level: number): Promise<Origin | undefined> {
    const folder = folders.find((each) => each.namespace === namespace);
    const top = line.shas[position];
    if (!folder || top === undefined) return undefined;
    const entries = await github.once(session, `folder ${top} ${folder.path}`, async () => {
      const reply = await github.get<{ name: string; path: string; type: string }[]>(session, `${repo}/contents/${encodeURI(folder.path)}?ref=${top}`, false);
      if (reply.status === 404) return [];
      if (reply.status !== 200 || !Array.isArray(reply.body)) throw unexpected(reply, `the folder ${folder.path}`);
      return reply.body;
    });
    const file = entries.find(({ name, type }) => type === 'file' && levelOf(name) === level);
    if (!file) return undefined;
    const added = await adding(session, line, top, file.path);
    const index = added.sha === undefined ? undefined : line.index.get(added.sha);
    if (added.sha === undefined || index === undefined) {
      if (!added.commit) return undefined;
      const migration = { namespace, level, name: file.name, link: `https://github.com/${repository}/blob/${added.commit.sha}/${encodeURI(file.path)}` };
      return { migration, author: await committer(session, added.commit), authoredAt: added.commit.authoredAt, link: added.commit.link };
    }
    const { migrations, author, authoredAt, approver, approvedAt, link } = await core(session, added.sha);
    const migration = migrations.find((each) => each.namespace === namespace && each.level === level) ?? { namespace, level, name: file.name, link: `https://github.com/${repository}/blob/${added.sha}/${encodeURI(file.path)}` };
    const merge = history.carrier(await history.segments(session, line, server), index);
    return compact({ migration, author, authoredAt, approver, approvedAt, release: merge && (await released(session, merge)), link });
  }

  return { person, approvals, classify, listed, version, origin };
}
