import type { GitHub } from './github.js';
import { unexpected } from './github.js';
import type { Account, Commit, Configuration, Line, Segment, Server, Session } from './types.js';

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
};

type ApiComparison = {
  merge_base_commit?: { sha: string } | null;
};

type Head = { state: 'found'; sha: string } | { state: 'missing' } | { state: 'empty' };

const MERGE_BASE_SEARCH = 1000;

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
    session.commits.set(commit.sha, commit);
    return commit;
  }

  async function load(session: Session, sha: string): Promise<Commit | undefined> {
    const held = session.commits.get(sha);
    if (held) return held;
    await github.once(session, `commits ${sha}`, async () => {
      const reply = await github.get<ApiCommit[]>(session, `${repo}/commits?sha=${sha}&per_page=100`, false);
      if (reply.status === 200) for (const item of reply.body) keep(session, item);
      else if (reply.status !== 404 && reply.status !== 422) throw unexpected(reply, `the commit ${sha}`);
    });
    return session.commits.get(sha);
  }

  async function head(session: Session, branch: string): Promise<Head> {
    const reply = await github.get<ApiCommit[]>(session, `${repo}/commits?sha=${encodeURIComponent(branch)}&per_page=30`);
    if (reply.status === 409) return { state: 'empty' };
    if (reply.status === 404) return { state: 'missing' };
    const [newest] = reply.status === 200 ? reply.body : [];
    if (!newest) throw unexpected(reply, `the branch ${branch}`);
    for (const item of reply.body) keep(session, item);
    return { state: 'found', sha: newest.sha };
  }

  async function line(session: Session, branch: string): Promise<Line | undefined> {
    const at = await head(session, branch);
    if (at.state === 'missing') return undefined;
    if (at.state === 'empty') return { shas: [], index: new Map() };
    const previous = session.lines.get(branch);
    if (previous?.shas[0] === at.sha) return previous;
    const walked: string[] = [];
    let rest: string[] = [];
    for (let sha: string | undefined = at.sha; sha !== undefined; ) {
      const met = previous?.index.get(sha);
      if (previous && met !== undefined) {
        rest = previous.shas.slice(met);
        break;
      }
      const commit = await load(session, sha);
      if (!commit) throw new Error(`GitHub did not return the commit ${sha} of the branch ${branch}`);
      walked.push(sha);
      sha = commit.parents[0];
    }
    const shas = [...walked, ...rest];
    const built = { shas, index: new Map(shas.map((sha, position) => [sha, position])) };
    session.lines.set(branch, built);
    return built;
  }

  async function root(session: Session): Promise<Line> {
    const found = await line(session, first.branch);
    if (!found) throw new Error(`The branch ${first.branch} was not found in ${configuration.repository}`);
    return found;
  }

  async function mergeBase(session: Session, from: string, ref: string, revalidate: boolean): Promise<string | undefined> {
    const reply = await github.get<ApiComparison>(session, `${repo}/compare/${from}...${refPath(ref)}?per_page=1`, revalidate);
    if (reply.status === 404) return undefined;
    if (reply.status !== 200) throw unexpected(reply, `how ${ref} compares with ${first.branch}`);
    return reply.body.merge_base_commit?.sha;
  }

  async function reach(session: Session, changes: Line, ref: string, isSha: boolean): Promise<number> {
    const newest = changes.shas[0];
    if (newest === undefined) return 0;
    const direct = changes.index.get(ref);
    if (direct !== undefined) return direct;
    let sha = isSha ? await github.once(session, `base ${ref}`, () => mergeBase(session, newest, ref, false)) : await mergeBase(session, newest, ref, true);
    for (let steps = 0; sha !== undefined && steps < MERGE_BASE_SEARCH; steps += 1) {
      const found = changes.index.get(sha);
      if (found !== undefined) return found;
      sha = (await load(session, sha))?.parents[0];
    }
    return changes.shas.length;
  }

  function position(session: Session, changes: Line, server: Server): Promise<number> {
    return server.upstream === undefined ? Promise.resolve(0) : reach(session, changes, server.branch, false);
  }

  function segments(session: Session, changes: Line, server: Server): Promise<Segment[]> {
    if (server.upstream === undefined) return Promise.resolve([]);
    return head(session, server.branch).then((at) => {
      if (at.state !== 'found') return [];
      return github.once(session, `segments ${server.branch} ${at.sha} ${changes.shas[0]}`, async () => {
        const list: Segment[] = [];
        for (let sha: string | undefined = at.sha; sha !== undefined; ) {
          const commit = await load(session, sha);
          if (!commit) break;
          const shared = changes.index.get(commit.sha);
          if (shared !== undefined) {
            list.push({ top: shared });
            break;
          }
          const [next, second] = commit.parents;
          if (second !== undefined) list.push({ top: await reach(session, changes, second, true), merge: commit });
          sha = next;
        }
        return list;
      });
    });
  }

  function carrier(list: Segment[], index: number): Commit | undefined {
    let found: Commit | undefined;
    for (const segment of list) {
      if (segment.top > index) break;
      found = segment.merge;
    }
    return found;
  }

  return { repo, first, load, root, reach, position, segments, carrier };
}
