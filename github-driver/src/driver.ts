import { randomUUID } from 'node:crypto';
import type { Driver, Page, PageRequest, Refusal, Result, SignInStep, User } from '@filby/driver-interface';
import { Access, ChangeListing, interfaceVersion, RefusalReason, SignInMethod, SignInStatus } from '@filby/driver-interface';
import { createChanges } from './changes.js';
import type { TokenAnswer } from './github.js';
import { AT_ONCE, createGitHub, mapLimited, SignedOut } from './github.js';
import { createHistory } from './history.js';
import { createPulls } from './pulls.js';
import type { Account, Configuration, Server, Session, Tokens } from './types.js';

type Refused = { ok: false; refusal: Refusal };

type Attempt = {
  deviceCode: string;
  code: string;
  link: string;
  expiresAt: number;
  interval: number;
  polling?: Promise<Result<SignInStep>>;
};

const NAME = 'GitHub';
const READABLE_FOR = 30_000;
const DEFAULT_INTERVAL = 5;

const unbuilt = {
  proposeDraft: 'propose a draft',
  approveDraft: 'approve a draft',
  mergeDraft: 'merge a draft',
  withdrawDraft: 'withdraw a draft',
  proposeRelease: 'propose a release',
  approveRelease: 'approve a release',
  mergeRelease: 'merge a release',
  withdrawRelease: 'withdraw a release',
} as const;

function refuse(reason: RefusalReason, message: string, link?: string): Refused {
  return { ok: false, refusal: { reason, message, ...(link !== undefined && { link }) } };
}

function answer<Value>(value: Value): { ok: true; value: Value } {
  return { ok: true, value };
}

function window<Item>(items: Item[], { number, size }: PageRequest): Result<{ from: number; to: number; total: number }> {
  if (!Number.isInteger(number) || number < 1) return refuse(RefusalReason.OTHER, 'A page number must be a whole number above zero');
  if (!Number.isInteger(size) || size < 1) return refuse(RefusalReason.OTHER, 'A page size must be a whole number above zero');
  const from = Math.min((number - 1) * size, items.length);
  return answer({ from, to: Math.min(from + size, items.length), total: items.length });
}

async function paged<Found, Item>(found: Found[], page: PageRequest, describe: (each: Found) => Promise<Item>): Promise<Result<Page<Item>>> {
  const within = window(found, page);
  if (!within.ok) return within;
  const { from, to, total } = within.value;
  return answer({ items: await mapLimited(found.slice(from, to), AT_ONCE, describe), total });
}

export function createOperations(configuration: Configuration): Driver {
  const { repository, servers, now } = configuration;
  const github = createGitHub(configuration);
  const history = createHistory(configuration, github);
  const changes = createChanges(configuration, github, history);
  const pulls = createPulls(configuration, github, history, changes);
  const sessions = new Map<string, Session>();
  const attempts = new Map<string, Attempt>();
  const repositoryLink = `https://github.com/${repository}`;

  function sessionOf(id: string | undefined): Session | undefined {
    const session = id === undefined ? undefined : sessions.get(id);
    if (session?.ended) sessions.delete(session.id);
    return session?.ended ? undefined : session;
  }

  function serverOf(id: string): Server | undefined {
    return servers.find((server) => server.id === id);
  }

  function missing(server: string): Refused {
    return refuse(RefusalReason.NOT_FOUND, `There is no server named ${server}`);
  }

  function signedOut(purpose: string): Refused {
    return refuse(RefusalReason.NOT_SIGNED_IN, `Sign in to ${NAME} to ${purpose}`);
  }

  function readable(session: Session): Promise<boolean> {
    if (session.readable && now() - session.readable.at < READABLE_FOR) return session.readable.value;
    const value = github.get<{ permissions?: { pull?: boolean } }>(session, `/repos/${repository}`).then((reply) => reply.status === 200 && reply.body.permissions?.pull === true);
    session.readable = { at: now(), value };
    value.catch(() => {
      if (session.readable?.value === value) session.readable = undefined;
    });
    return value;
  }

  async function guarded<Value>(purpose: string, act: () => Promise<Result<Value>>): Promise<Result<Value>> {
    try {
      return await act();
    } catch (error) {
      if (error instanceof SignedOut) return signedOut(purpose);
      throw error;
    }
  }

  function reading<Value>(request: { session?: string; server: string }, purpose: string, read: (session: Session, server: Server) => Promise<Result<Value>>): Promise<Result<Value>> {
    return guarded(purpose, async () => {
      const server = serverOf(request.server);
      if (!server) return missing(request.server);
      const session = sessionOf(request.session);
      if (!session) return signedOut(purpose);
      if (!(await readable(session))) return refuse(RefusalReason.NOT_PERMITTED, `${session.user.name} cannot read ${repository} on ${NAME}, or the GitHub App is not installed on it`, repositoryLink);
      return read(session, server);
    });
  }

  function acting(what: string) {
    return async ({ session, server }: { session?: string; server: string }): Promise<Refused> => {
      if (!sessionOf(session)) return signedOut(what);
      if (!serverOf(server)) return missing(server);
      return refuse(RefusalReason.OTHER, `This version of the GitHub driver cannot ${what}. Use ${NAME} itself`, repositoryLink);
    };
  }

  function upstreamOf(server: Server): Server | undefined {
    return servers.find(({ id }) => id === server.upstream);
  }

  function sweep() {
    for (const [id, attempt] of attempts) if (now() >= attempt.expiresAt) attempts.delete(id);
    for (const [id, session] of sessions) if (session.ended || (session.tokens.refreshExpiresAt !== undefined && now() >= session.tokens.refreshExpiresAt)) sessions.delete(id);
  }

  function awaiting(id: string, attempt: Attempt): Result<SignInStep> {
    return answer({ status: SignInStatus.AWAITING_CODE, attempt: id, code: attempt.code, link: attempt.link, expiresAt: new Date(attempt.expiresAt).toISOString(), retryAfterSeconds: attempt.interval });
  }

  async function begin(tokens: Tokens): Promise<Result<SignInStep>> {
    const reply = await github.fetchUser(tokens);
    const account = reply.body as (Account & { name?: string | null }) | undefined;
    if (reply.status !== 200 || !account) throw new Error(`GitHub answered ${reply.status} when asked who signed in`);
    const user: User = { id: String(account.id), name: typeof account.name === 'string' && account.name.trim() !== '' ? account.name.trim() : account.login, link: account.html_url };
    const session: Session = { id: randomUUID(), user, tokens, ended: false, cache: new Map(), inflight: new Map(), memo: new Map(), commits: new Map(), lines: new Map() };
    session.memo.set(`user ${account.login}`, Promise.resolve(user));
    sessions.set(session.id, session);
    return answer({ status: SignInStatus.SIGNED_IN, session: session.id, user });
  }

  async function poll(id: string, attempt: Attempt): Promise<Result<SignInStep>> {
    const outcome: TokenAnswer = await github.pollDevice(attempt.deviceCode);
    if (outcome.access_token !== undefined) {
      attempts.delete(id);
      return begin(github.toTokens(outcome));
    }
    if (outcome.error === 'authorization_pending') return awaiting(id, attempt);
    if (outcome.error === 'slow_down') {
      attempt.interval = outcome.interval ?? attempt.interval + DEFAULT_INTERVAL;
      return awaiting(id, attempt);
    }
    attempts.delete(id);
    if (outcome.error === 'expired_token') return refuse(RefusalReason.CREDENTIALS_REJECTED, 'The code has expired. Sign in again for a new one');
    if (outcome.error === 'access_denied') return refuse(RefusalReason.CREDENTIALS_REJECTED, `The sign-in was cancelled on ${NAME}`);
    throw new Error(`GitHub did not complete the sign-in: ${outcome.error_description ?? outcome.error ?? 'it gave no token'}`);
  }

  return {
    interfaceVersion,

    async capabilities() {
      return { name: NAME, signIn: SignInMethod.DEVICE, mergesOnApproval: false };
    },

    async signIn(request) {
      if (request.method !== SignInMethod.DEVICE) return refuse(RefusalReason.OTHER, `Sign in to ${NAME} with a code`);
      sweep();
      const started = await github.startDevice();
      const { device_code, user_code, verification_uri, expires_in } = started;
      if (device_code === undefined || user_code === undefined || verification_uri === undefined || expires_in === undefined) throw new Error(`GitHub did not start the sign-in: ${started.error_description ?? started.error ?? 'it gave no code'}`);
      const id = randomUUID();
      const attempt = { deviceCode: device_code, code: user_code, link: verification_uri, expiresAt: now() + expires_in * 1000, interval: started.interval ?? DEFAULT_INTERVAL };
      attempts.set(id, attempt);
      return awaiting(id, attempt);
    },

    async continueSignIn({ attempt: id }) {
      const attempt = attempts.get(id);
      if (!attempt) return refuse(RefusalReason.NOT_FOUND, 'That sign-in was never started, or has finished. Sign in again');
      if (now() >= attempt.expiresAt) {
        attempts.delete(id);
        return refuse(RefusalReason.CREDENTIALS_REJECTED, 'The code has expired. Sign in again for a new one');
      }
      attempt.polling ??= poll(id, attempt).finally(() => {
        attempt.polling = undefined;
      });
      return attempt.polling;
    },

    async signOut({ session }) {
      const found = sessions.get(session);
      if (found) found.ended = true;
      sessions.delete(session);
    },

    async whoAmI({ session }) {
      const found = sessionOf(session);
      return found ? answer({ ...found.user }) : refuse(RefusalReason.NOT_SIGNED_IN, 'Nobody is signed in');
    },

    async branch({ server }) {
      const found = serverOf(server);
      return found ? answer({ name: found.branch }) : missing(server);
    },

    async access({ session: id, server: serverId }) {
      const session = sessionOf(id);
      const server = serverOf(serverId);
      if (!session || !server) return [];
      try {
        if (!(await readable(session))) return [];
      } catch (error) {
        if (error instanceof SignedOut) return [];
        throw error;
      }
      return server.upstream === undefined ? [Access.READ_CHANGES, Access.READ_DRAFTS] : [Access.READ_CHANGES];
    },

    async waiting({ session, server }) {
      if (!sessionOf(session)) return signedOut('see what is waiting for you');
      if (!serverOf(server)) return missing(server);
      return answer({ toPropose: false, toApprove: false, toMerge: false });
    },

    listDrafts(request) {
      return reading(request, 'read the drafts', async (session, server) => paged(await pulls.drafts(session, server), request.page, (found) => pulls.draft(session, found)));
    },

    getDraft(request) {
      return reading(request, 'read the draft', async (session, server) => {
        const found = await pulls.openDraft(session, server, request.draft);
        return found ? answer(await pulls.draft(session, found)) : refuse(RefusalReason.NOT_FOUND, `There is no open pull request ${request.draft} against ${server.branch}`);
      });
    },

    proposeDraft: acting(unbuilt.proposeDraft),
    approveDraft: acting(unbuilt.approveDraft),
    mergeDraft: acting(unbuilt.mergeDraft),
    withdrawDraft: acting(unbuilt.withdrawDraft),

    listChanges(request) {
      return reading(request, 'read the changes', async (session, server) => {
        const line = await history.root(session);
        const upstream = upstreamOf(server);
        const held = await history.position(session, line, server);
        const available = request.listing === ChangeListing.AVAILABLE;
        const start = available ? (upstream ? await history.position(session, line, upstream) : held) : held;
        const end = available ? held : line.shas.length;
        const within = window(line.shas.slice(start, Math.max(start, end)), request.page);
        if (!within.ok) return within;
        const { from, to, total } = within.value;
        return answer({ items: await changes.listed(session, line, available ? upstream : server, start + from, start + to), total });
      });
    },

    getPackageVersion(request) {
      return reading(request, 'read the package version', async (session, server) => {
        const line = await history.root(session);
        const upstream = upstreamOf(server);
        const index = line.index.get(request.change);
        const newest = Math.min(await history.position(session, line, server), upstream ? await history.position(session, line, upstream) : 0);
        if (index === undefined || index < newest) return refuse(RefusalReason.NOT_FOUND, `There is no change ${request.change} on ${server.branch} or available to it`);
        const version = await changes.version(session, request.change);
        return version === undefined ? refuse(RefusalReason.OTHER, `${configuration.packageFile} gives no version at this change`) : answer({ version });
      });
    },

    listReleases(request) {
      return reading(request, 'read the releases', async (session, server) => {
        const upstream = upstreamOf(server);
        if (!upstream) return paged([], request.page, async () => undefined as never);
        const line = await history.root(session);
        return paged(await pulls.releases(session, server, request.state), request.page, (found) => pulls.release(session, line, server, upstream, found));
      });
    },

    proposeRelease: acting(unbuilt.proposeRelease),
    approveRelease: acting(unbuilt.approveRelease),
    mergeRelease: acting(unbuilt.mergeRelease),
    withdrawRelease: acting(unbuilt.withdrawRelease),

    getOrigin(request) {
      return reading(request, 'read where a migration came from', async (session, server) => {
        const line = await history.root(session);
        const origin = await changes.origin(session, line, server, await history.position(session, line, server), request.namespace, request.level);
        return origin ? answer(origin) : refuse(RefusalReason.NOT_FOUND, `No change on ${server.branch} adds the migration ${request.level} in the namespace ${request.namespace}`);
      });
    },
  };
}
