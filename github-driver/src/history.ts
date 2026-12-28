import type { GitHub } from './github.js';
import { hold, note, unexpected } from './github.js';
import type { Account, Commit, Configuration, Server, Session } from './types.js';

export type ApiCommit = {
  sha: string;
  html_url: string;
  commit: { message: string; author: { name: string; email: string; date: string }; committer: { date: string } };
  author: Account | null;
  parents: { sha: string }[];
  files?: ApiFile[];
};

export type ApiFile = {
  filename: string;
  status: string;
  previous_filename?: string;
};

type ApiComparison = {
  merge_base_commit?: ApiCommit | null;
};

type Head = { state: 'found'; sha: string } | { state: 'missing' } | { state: 'empty' };

export type Carried = { commit: Commit; merge?: Commit; into?: string };

export type Labels = { server: Server; base: Commit };

export type History = ReturnType<typeof createHistory>;

export function refPath(ref: string): string {
  return ref.split('/').map(encodeURIComponent).join('/');
}

export function createHistory(configuration: Configuration, github: GitHub) {
  const repo = `/repos/${configuration.repository}`;
  const first = configuration.servers.find(({ upstream }) => upstream === undefined) as Server;

  function keep(session: Session, item: ApiCommit): Commit {
    const commit: Commit = {
      sha: item.sha,
      parents: item.parents.map(({ sha }) => sha),
      message: item.commit.message,
      authoredAt: item.commit.author.date,
      committedAt: item.commit.committer.date,
      gitAuthor: { name: item.commit.author.name, email: item.commit.author.email },
      ...(item.author && { account: { login: item.author.login, id: item.author.id, html_url: item.author.html_url } }),
      link: item.html_url,
    };
    hold(session.commits, commit.sha, commit);
    return commit;
  }

  async function load(session: Session, sha: string): Promise<Commit | undefined> {
    const held = session.commits.get(sha);
    if (held) return held;
    const key = `commits ${sha}`;
    const found = await github.once(session, key, async () => {
      const reply = await github.get<ApiCommit[]>(session, `${repo}/commits?sha=${sha}&per_page=100`, false);
      if (reply.status === 200) return reply.body.map((item) => keep(session, item)).find((commit) => commit.sha === sha);
      if (reply.status !== 404 && reply.status !== 422) throw unexpected(reply, `the commit ${sha}`);
      return undefined;
    });
    if (!found) session.memo.delete(key);
    return found;
  }

  async function head(session: Session, branch: string): Promise<Head> {
    const reply = await github.get<ApiCommit[]>(session, `${repo}/commits?sha=${encodeURIComponent(branch)}&per_page=100`);
    if (reply.status === 409) return { state: 'empty' };
    if (reply.status === 404) return { state: 'missing' };
    const [newest] = reply.status === 200 ? reply.body : [];
    if (!newest) throw unexpected(reply, `the branch ${branch}`);
    for (const item of reply.body) keep(session, item);
    return { state: 'found', sha: newest.sha };
  }

  async function top(session: Session): Promise<string | undefined> {
    const at = await head(session, first.branch);
    if (at.state === 'missing') throw new Error(`The branch ${first.branch} was not found in ${configuration.repository}`);
    return at.state === 'found' ? at.sha : undefined;
  }

  async function compared(session: Session, from: string, ref: string, revalidate: boolean): Promise<Commit | undefined> {
    const reply = await github.get<ApiComparison>(session, `${repo}/compare/${refPath(from)}...${refPath(ref)}?per_page=1`, revalidate);
    if (reply.status === 404) return undefined;
    if (reply.status !== 200) throw unexpected(reply, `how ${ref} compares with ${from}`);
    const base = reply.body.merge_base_commit;
    return base ? (session.commits.get(base.sha) ?? keep(session, base)) : undefined;
  }

  function shared(session: Session, sha: string): Promise<Commit | undefined> {
    return github.once(session, `base ${sha}`, () => compared(session, first.branch, sha, false));
  }

  async function start(session: Session, server: Server): Promise<Commit | undefined> {
    if (server.upstream !== undefined) {
      const base = await compared(session, first.branch, server.branch, true);
      if (!base) await top(session);
      return base;
    }
    const sha = await top(session);
    return sha === undefined ? undefined : load(session, sha);
  }

  function within(session: Session, sha: string, of: Commit): Promise<boolean> {
    if (sha === of.sha) return Promise.resolve(true);
    return github.once(session, `within ${of.sha} ${sha}`, async () => (await compared(session, of.sha, sha, false))?.sha === sha);
  }

  async function* walk(session: Session, from: Commit | undefined, until: Commit[] = []): AsyncGenerator<Commit> {
    const limit = until.length > 0 ? Math.min(...until.map(({ committedAt }) => Date.parse(committedAt))) : Number.NEGATIVE_INFINITY;
    for (let commit = from; commit !== undefined; ) {
      const { sha } = commit;
      if (until.some((each) => each.sha === sha) || Date.parse(commit.committedAt) < limit) return;
      note(session.known, sha);
      yield commit;
      const [parent] = commit.parents;
      if (parent === undefined) return;
      commit = await load(session, parent);
      if (!commit) throw new Error(`GitHub did not return the commit ${parent}`);
    }
  }

  async function reached(session: Session, server: Server, sha: string): Promise<Commit[]> {
    const commit = await load(session, sha);
    const [, merged] = commit?.parents ?? [];
    const found = commit && merged !== undefined && server.upstream === first.id ? [commit, await load(session, merged)] : [await shared(session, sha)];
    return found.filter((each) => each !== undefined);
  }

  function rooted(session: Session, sha: string, base: Commit): Promise<boolean> {
    if (session.known.has(sha) || sha === base.sha) return Promise.resolve(true);
    return github.once(session, `rooted ${sha}`, async () => (await compared(session, base.sha, sha, false))?.sha === sha);
  }

  function newer(one: Commit, other: Commit): boolean {
    return Date.parse(one.committedAt) > Date.parse(other.committedAt);
  }

  function chosen(session: Session, server: Server, sha: string): Promise<Commit | undefined> {
    return server.upstream === first.id ? load(session, sha) : shared(session, sha);
  }

  async function* labelled(session: Session, { server, base }: Labels, from: Commit, until?: Commit[]): AsyncGenerator<Carried> {
    const own = await head(session, server.branch);
    let next = own.state === 'found' ? own.sha : undefined;
    let merge: Commit | undefined;
    for await (const commit of walk(session, from, until)) {
      while (next !== undefined) {
        const candidate = await load(session, next);
        if (!candidate || candidate.sha === commit.sha) {
          merge = undefined;
          next = undefined;
          break;
        }
        const [parent, merged] = candidate.parents;
        if (merged === undefined ? await rooted(session, candidate.sha, base) : (await chosen(session, server, merged))?.sha !== commit.sha) break;
        if (merged !== undefined) merge = candidate;
        next = parent;
      }
      yield { commit, ...(merge && { merge, into: server.branch }) };
    }
  }

  async function* carried(session: Session, labels: Labels | undefined, from: Commit | undefined, until?: Commit[]): AsyncGenerator<Carried> {
    if (!from) return;
    if (labels && !newer(from, labels.base)) {
      let met = false;
      for await (const each of labelled(session, labels, labels.base, until)) {
        met ||= each.commit.sha === from.sha;
        if (met) yield each;
        else if (newer(from, each.commit)) break;
      }
      if (met) return;
    }
    for await (const commit of walk(session, from, until)) yield { commit };
  }

  async function labels(session: Session, server: Server | undefined): Promise<Labels | undefined> {
    if (server?.upstream === undefined) return undefined;
    const base = await start(session, server);
    return base && { server, base };
  }

  function upstreamOf(server: Server): Server | undefined {
    return configuration.servers.find(({ id }) => id === server.upstream);
  }

  async function* available(session: Session, server: Server): AsyncGenerator<Carried> {
    const upstream = upstreamOf(server);
    if (!upstream) return;
    const held = await start(session, server);
    const from = await start(session, upstream);
    yield* carried(session, upstream.upstream !== undefined && from ? { server: upstream, base: from } : undefined, from, held ? [held] : []);
  }

  async function* present(session: Session, server: Server): AsyncGenerator<Carried> {
    const held = await start(session, server);
    yield* carried(session, server.upstream !== undefined && held ? { server, base: held } : undefined, held, []);
  }

  return { repo, first, load, head, top, start, reached, chosen, within, carried, labels, upstreamOf, available, present };
}
