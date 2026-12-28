import { randomUUID } from 'node:crypto';
import type { Driver, Page, PageRequest, Result, SignInStep, User, Waiting } from '@filby/driver-interface';
import { Access, ChangeListing, interfaceVersion, RefusalReason, SignInMethod, SignInStatus } from '@filby/driver-interface';
import { createActions } from './actions.js';
import { createChanges } from './changes.js';
import type { TokenAnswer } from './github.js';
import { AT_ONCE, createGitHub, mapLimited, SignedOut } from './github.js';
import { createHistory } from './history.js';
import { createPulls } from './pulls.js';
import type { HeldSessionRecord } from '@filby/driver-interface';
import type { Refused } from './results.js';
import { answer, refuse } from './results.js';
import type { Attempt } from './sessions.js';
import { attemptIn, attemptKey, attemptRecord, heldIn, sessionKey, sessionRecord } from './sessions.js';
import type { Account, Configuration, Server, Session, Tokens } from './types.js';

const NAME = 'GitHub';
const DEFAULT_INTERVAL = 5;
const IDLE_FOR = 3_600_000;
const SWEEP_EVERY = 60_000;

type Granted = { granted: Tokens };

const reads = [Access.READ_CHANGES, Access.READ_DRAFTS];
const draftActions = [Access.PROPOSE_DRAFT, Access.APPROVE_DRAFT, Access.MERGE_DRAFT, Access.WITHDRAW_DRAFT];
const releaseActions = [Access.PROPOSE_RELEASE, Access.APPROVE_RELEASE, Access.MERGE_RELEASE, Access.WITHDRAW_RELEASE];

async function paged<Found, Item>(found: AsyncIterable<Found>, { number, size }: PageRequest, describe: (each: Found) => Promise<Item>): Promise<Result<Page<Item>>> {
  if (!Number.isInteger(number) || number < 1) return refuse(RefusalReason.OTHER, 'A page number must be a whole number above zero');
  if (!Number.isInteger(size) || size < 1) return refuse(RefusalReason.OTHER, 'A page size must be a whole number above zero');
  const from = (number - 1) * size;
  const taken: Found[] = [];
  let passed = 0;
  let more = false;
  for await (const each of found) {
    if (passed >= from + size) {
      more = true;
      break;
    }
    if (passed >= from) taken.push(each);
    passed += 1;
  }
  return answer({ items: await mapLimited(taken, AT_ONCE, describe), more });
}

async function* nothing(): AsyncGenerator<never> {}

export function createOperations(configuration: Configuration): Driver {
  const { repository, servers, now, sessionStore } = configuration;
  const github = createGitHub(configuration);
  const history = createHistory(configuration, github);
  const changes = createChanges(configuration, github, history);
  const pulls = createPulls(configuration, github, history, changes);
  const actions = createActions(configuration, github, history, changes, pulls);
  const sessions = new Map<string, Session>();
  const polling = new Map<string, Promise<Result<SignInStep>>>();
  let swept = now();
  const repositoryLink = `${configuration.addresses.site}/${repository}`;

  async function sessionOf(id: string | undefined): Promise<Session | undefined> {
    if (id === undefined) return undefined;
    if (now() - swept >= SWEEP_EVERY) sweep();
    const record = await sessionStore.get(sessionKey(id));
    const known = sessions.get(id);
    if (!record || known?.ended) {
      if (known) known.ended = true;
      sessions.delete(id);
      return undefined;
    }
    const { user, tokens } = heldIn(record);
    const session: Session = known ?? { id, user, tokens, ended: false, seenAt: now(), cache: new Map(), inflight: new Map(), memo: new Map(), commits: new Map(), known: new Set() };
    session.user = user;
    session.seenAt = now();
    if (!session.refreshing) session.tokens = tokens;
    sessions.set(id, session);
    return session;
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
      const session = await sessionOf(request.session);
      if (!session) return signedOut(purpose);
      if (!(await github.permissions(session)).pull) return refuse(RefusalReason.NOT_PERMITTED, `${session.user.name} cannot read ${repository} on ${NAME}, or the GitHub App is not installed on it`, repositoryLink);
      return read(session, server);
    });
  }

  function acting<Value>(request: { session?: string; server: string }, purpose: string, act: (session: Session, server: Server) => Promise<Result<Value>>): Promise<Result<Value>> {
    return guarded(purpose, async () => {
      const session = await sessionOf(request.session);
      if (!session) return signedOut(purpose);
      const server = serverOf(request.server);
      if (!server) return missing(request.server);
      if (!(await github.permissions(session)).push) return refuse(RefusalReason.NOT_PERMITTED, `${session.user.name} does not have write access to ${repository} on ${NAME}`, repositoryLink);
      return act(session, server);
    });
  }

  async function draftsWaiting(session: Session, server: Server): Promise<Waiting> {
    const waiting = { toPropose: false, toApprove: false, toMerge: false };
    const reviews = pulls.reviews(session, server.branch);
    for await (const found of pulls.drafts(session, server)) {
      if (found.draft) waiting.toPropose = true;
      else {
        const { mayApprove, mayMerge } = await pulls.draftHints(session, found, await reviews(found.number));
        waiting.toApprove ||= mayApprove;
        waiting.toMerge ||= mayMerge;
      }
      if (waiting.toPropose && waiting.toApprove && waiting.toMerge) break;
    }
    return waiting;
  }

  async function releaseWaiting(session: Session, server: Server): Promise<Waiting> {
    const open = await pulls.openRelease(session, server);
    if (open) {
      const held = await pulls.review(session, open.number);
      const { mayApprove, mayMerge } = await pulls.releaseHints(session, open, held);
      return { toPropose: false, toApprove: mayApprove && !held.approved, toMerge: mayMerge };
    }
    for await (const _ of history.available(session, server)) return { toPropose: true, toApprove: false, toMerge: false };
    return { toPropose: false, toApprove: false, toMerge: false };
  }

  function sweep() {
    swept = now();
    for (const [id, session] of sessions) if (session.ended || now() - session.seenAt >= IDLE_FOR || (session.tokens.refreshExpiresAt !== undefined && now() >= session.tokens.refreshExpiresAt)) sessions.delete(id);
  }

  function awaiting(id: string, attempt: Attempt): Result<SignInStep> {
    return answer({ status: SignInStatus.AWAITING_CODE, attempt: id, code: attempt.code, link: attempt.link, expiresAt: new Date(attempt.expiresAt).toISOString(), retryAfterSeconds: attempt.interval });
  }

  async function begin(tokens: Tokens): Promise<Result<SignInStep>> {
    const reply = await github.fetchUser(tokens);
    const account = reply.body as (Account & { name?: string | null }) | undefined;
    if (reply.status !== 200 || !account) throw new Error(`GitHub answered ${reply.status} when asked who signed in`);
    const user: User = { id: String(account.id), name: typeof account.name === 'string' && account.name.trim() !== '' ? account.name.trim() : account.login, link: account.html_url };
    const session: Session = { id: randomUUID(), user, tokens, ended: false, seenAt: now(), cache: new Map(), inflight: new Map(), memo: new Map(), commits: new Map(), known: new Set() };
    session.memo.set(`user ${account.login}`, Promise.resolve(user));
    await sessionStore.set(sessionKey(session.id), sessionRecord({ user, tokens }));
    sessions.set(session.id, session);
    return answer({ status: SignInStatus.SIGNED_IN, session: session.id, user });
  }

  async function complete(tokens: Tokens): Promise<Result<SignInStep>> {
    try {
      return await begin(tokens);
    } catch (error) {
      await github.revokeToken(tokens.accessToken).catch(() => undefined);
      throw error;
    }
  }

  async function poll(id: string, held: HeldSessionRecord): Promise<Result<SignInStep> | Error | Granted> {
    const attempt = attemptIn(held.record);
    if (now() >= attempt.expiresAt) {
      await held.delete();
      return expired();
    }
    const outcome: TokenAnswer = await github.pollDevice(attempt.deviceCode);
    if (outcome.access_token !== undefined) {
      await held.delete();
      return { granted: github.toTokens(outcome) };
    }
    if (outcome.error === 'authorization_pending') return awaiting(id, attempt);
    if (outcome.error === 'slow_down') {
      const slowed = { ...attempt, interval: outcome.interval ?? attempt.interval + DEFAULT_INTERVAL };
      await held.set(attemptRecord(slowed));
      return awaiting(id, slowed);
    }
    await held.delete();
    if (outcome.error === 'expired_token') return expired();
    if (outcome.error === 'access_denied') return refuse(RefusalReason.CREDENTIALS_REJECTED, `The sign-in was cancelled on ${NAME}`);
    return new Error(`GitHub did not complete the sign-in: ${outcome.error_description ?? outcome.error ?? 'it gave no token'}`);
  }

  function expired(): Refused {
    return refuse(RefusalReason.CREDENTIALS_REJECTED, 'The code has expired. Sign in again for a new one');
  }

  async function advance(id: string): Promise<Result<SignInStep>> {
    const outcome = await sessionStore.exclusively(attemptKey(id), (held) => poll(id, held));
    if (!outcome.held) return outcome.record ? awaiting(id, attemptIn(outcome.record)) : refuse(RefusalReason.NOT_FOUND, 'That sign-in was never started, or has finished. Sign in again');
    if (outcome.value instanceof Error) throw outcome.value;
    return 'granted' in outcome.value ? complete(outcome.value.granted) : outcome.value;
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
      await sessionStore.set(attemptKey(id), attemptRecord(attempt));
      return awaiting(id, attempt);
    },

    async continueSignIn({ attempt: id }) {
      const running = polling.get(id);
      if (running) return running;
      const advancing = advance(id).finally(() => polling.delete(id));
      polling.set(id, advancing);
      return advancing;
    },

    async signOut({ session }) {
      const found = await sessionOf(session);
      if (!found) return;
      sessions.delete(session);
      await github.revoke(found).catch(() => undefined);
      found.ended = true;
      await sessionStore.delete(sessionKey(session));
    },

    async whoAmI({ session }) {
      const found = await sessionOf(session);
      return found ? answer({ ...found.user }) : refuse(RefusalReason.NOT_SIGNED_IN, 'Nobody is signed in');
    },

    async branch({ server }) {
      const found = serverOf(server);
      return found ? answer({ name: found.branch }) : missing(server);
    },

    async access({ session: id, server: serverId }) {
      const session = await sessionOf(id);
      const server = serverOf(serverId);
      if (!session || !server) return [];
      try {
        const { pull, push } = await github.permissions(session);
        if (!pull) return [];
        const first = server.upstream === undefined;
        return [...(first ? reads : [Access.READ_CHANGES]), ...(push ? (first ? draftActions : releaseActions) : [])];
      } catch (error) {
        if (error instanceof SignedOut) return [];
        throw error;
      }
    },

    async waiting(request) {
      const purpose = 'see what is waiting for you';
      if (!(await sessionOf(request.session))) return signedOut(purpose);
      return reading(request, purpose, async (session, server) => {
        if (!(await github.permissions(session)).push) return answer({ toPropose: false, toApprove: false, toMerge: false });
        return answer(server.upstream === undefined ? await draftsWaiting(session, server) : await releaseWaiting(session, server));
      });
    },

    listDrafts(request) {
      return reading(request, 'read the drafts', async (session, server) => {
        const reviews = pulls.reviews(session, server.branch);
        return paged(pulls.drafts(session, server), request.page, (found) => pulls.draft(session, found, reviews));
      });
    },
    getDraft(request) {
      return reading(request, 'read the draft', async (session, server) => {
        const found = await pulls.openDraft(session, server, request.draft);
        return found ? answer(await pulls.draft(session, found)) : refuse(RefusalReason.NOT_FOUND, `There is no open pull request ${request.draft} against ${server.branch}`);
      });
    },

    proposeDraft: (request) => acting(request, 'propose a draft', (session, server) => actions.proposeDraft(session, server, request.draft)),
    approveDraft: (request) => acting(request, 'approve a draft', (session, server) => actions.approveDraft(session, server, request.draft)),
    mergeDraft: (request) => acting(request, 'merge a draft', (session, server) => actions.mergeDraft(session, server, request.draft)),
    withdrawDraft: (request) => acting(request, 'withdraw a draft', (session, server) => actions.withdrawDraft(session, server, request.draft)),

    listChanges(request) {
      return reading(request, 'read the changes', async (session, server) => {
        const listed = request.listing === ChangeListing.AVAILABLE ? history.available(session, server) : history.present(session, server);
        return paged(listed, request.page, (each) => changes.change(session, each));
      });
    },
    getPackageVersion(request) {
      return reading(request, 'read the package version', async (session, server) => {
        const absent = refuse(RefusalReason.NOT_FOUND, `There is no change ${request.change} on ${server.branch} or available to it`);
        if (!/^[0-9a-f]{40}$/.test(request.change)) return absent;
        const newest = await history.start(session, history.upstreamOf(server) ?? server);
        const commit = await history.load(session, request.change);
        if (!newest || !commit || !(await changes.isChange(session, commit, newest))) return absent;
        const version = await changes.version(session, request.change);
        return version === undefined ? refuse(RefusalReason.OTHER, `${configuration.packageFile} gives no version at this change`) : answer({ version });
      });
    },
    listReleases(request) {
      return reading(request, 'read the releases', async (session, server) => {
        const upstream = history.upstreamOf(server);
        if (!upstream) return paged(nothing(), request.page, async () => undefined as never);
        const labels = await history.labels(session, upstream);
        await history.head(session, server.branch);
        const reviews = pulls.reviews(session, server.branch);
        return paged(pulls.releases(session, server, request.state, reviews), request.page, (found) => pulls.release(session, server, labels, found, reviews));
      });
    },
    proposeRelease: (request) => acting(request, 'propose a release', (session, server) => actions.proposeRelease(session, server, request.upTo)),
    approveRelease: (request) => acting(request, 'approve a release', (session, server) => actions.approveRelease(session, server, request.release)),
    mergeRelease: (request) => acting(request, 'merge a release', (session, server) => actions.mergeRelease(session, server, request.release)),
    withdrawRelease: (request) => acting(request, 'withdraw a release', (session, server) => actions.withdrawRelease(session, server, request.release)),

    getOrigin(request) {
      return reading(request, 'read where a migration came from', async (session, server) => {
        const origin = await changes.origin(session, server, request.namespace, request.level);
        return origin ? answer(origin) : refuse(RefusalReason.NOT_FOUND, `No change on ${server.branch} adds the migration ${request.level} in the namespace ${request.namespace}`);
      });
    },
  };
}
