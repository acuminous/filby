import { createFetch, twice } from './http.js';
import { heldIn, sessionKey, sessionRecord } from './sessions.js';
import type { Configuration, Reply, Session, Tokens } from './types.js';

const REFRESH_MARGIN = 60_000;
const PERMISSIONS_FOR = 30_000;
const EXCHANGE_ATTEMPTS = 3;
const REFUSED = 'bad_refresh_token';

export const AT_ONCE = 8;
export const HELD_LIMIT = 2000;

export class SignedOut extends Error {
  constructor() {
    super('The session has ended');
  }
}

export type TokenAnswer = {
  access_token?: string;
  refresh_token?: string;
  expires_in?: number;
  refresh_token_expires_in?: number;
  error?: string;
  error_description?: string;
  interval?: number;
};

export type DeviceAnswer = {
  device_code?: string;
  user_code?: string;
  verification_uri?: string;
  expires_in?: number;
  interval?: number;
  error?: string;
  error_description?: string;
};

export type GitHub = ReturnType<typeof createGitHub>;

export async function mapLimited<Item, Value>(items: Item[], limit: number, map: (item: Item) => Promise<Value>): Promise<Value[]> {
  const values: Value[] = new Array(items.length);
  let next = 0;
  const work = async () => {
    while (next < items.length) {
      const index = next;
      next += 1;
      values[index] = await map(items[index] as Item);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, work));
  return values;
}

export function hold<Key, Value>(held: Map<Key, Value>, key: Key, value: Value) {
  held.delete(key);
  held.set(key, value);
  if (held.size > HELD_LIMIT) held.delete(held.keys().next().value as Key);
}

export function note<Value>(noted: Set<Value>, value: Value) {
  noted.delete(value);
  noted.add(value);
  if (noted.size > HELD_LIMIT) noted.delete(noted.values().next().value as Value);
}

export function unexpected(reply: Reply<unknown>, what: string): Error {
  const message = (reply.body as { message?: unknown } | undefined)?.message;
  return new Error(`GitHub answered ${reply.status} when reading ${what}${typeof message === 'string' ? `: ${message}` : ''}`);
}

function headersFor(token: string, etag?: string): Record<string, string> {
  return { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'filby-github-driver', ...(etag && { 'If-None-Match': etag }) };
}

export type GraphAnswer<Data> = {
  data?: Data | null;
  errors?: { type?: string; message: string }[];
};

export type Permissions = {
  pull: boolean;
  push: boolean;
};

type Sent = {
  url?: string;
  method?: string;
  etag?: string;
  body?: unknown;
};

export function createGitHub({ clientId, clientSecret, repository, addresses, now, sessionStore, requestTimeout }: Pick<Configuration, 'clientId' | 'clientSecret' | 'repository' | 'addresses' | 'now' | 'sessionStore' | 'requestTimeout'>) {
  const { rest } = addresses;
  const fetch = createFetch(requestTimeout);
  const read = twice(fetch);

  async function post<Answer>(url: string, fields: Record<string, string>): Promise<Answer> {
    const response = await fetch(url, { method: 'POST', headers: { Accept: 'application/json', 'User-Agent': 'filby-github-driver' }, body: new URLSearchParams(fields) });
    const answer = await response.json().catch(() => undefined);
    if (response.status >= 500 || typeof answer !== 'object' || answer === null) throw new Error(`GitHub answered ${response.status} to a sign-in request`);
    return answer as Answer;
  }

  function nextOf(link: string | null): string | undefined {
    const next = link?.split(',').find((part) => /rel="next"/.test(part));
    const url = next?.match(/<([^>]+)>/)?.[1];
    if (url === undefined) return undefined;
    if (!url.startsWith(`${rest}/`)) throw new Error(`GitHub gave the address of a next page that is not at ${rest}`);
    return url.slice(rest.length);
  }

  function toTokens(answer: TokenAnswer): Tokens {
    return {
      accessToken: answer.access_token as string,
      ...(answer.refresh_token !== undefined && { refreshToken: answer.refresh_token }),
      ...(answer.expires_in !== undefined && { expiresAt: now() + answer.expires_in * 1000 }),
      ...(answer.refresh_token_expires_in !== undefined && { refreshExpiresAt: now() + answer.refresh_token_expires_in * 1000 }),
    };
  }

  async function swap({ refreshToken, refreshExpiresAt }: Tokens): Promise<Tokens | undefined> {
    if (refreshToken === undefined || (refreshExpiresAt !== undefined && now() >= refreshExpiresAt)) return undefined;
    const answer = await post<TokenAnswer>(addresses.token, { client_id: clientId, grant_type: 'refresh_token', refresh_token: refreshToken });
    if (answer.access_token !== undefined) return toTokens(answer);
    if (answer.error === REFUSED) return undefined;
    throw new Error(`GitHub did not renew the session: ${answer.error_description ?? answer.error ?? 'it gave no token'}`);
  }

  async function exchange(session: Session): Promise<boolean> {
    const stale = session.tokens.accessToken;
    for (let attempt = 0; attempt < EXCHANGE_ATTEMPTS; attempt += 1) {
      const outcome = await sessionStore.exclusively(sessionKey(session.id), async (held) => {
        const { user, tokens } = heldIn(held.record);
        if (tokens.accessToken !== stale) return tokens;
        const renewed = await swap(tokens);
        if (renewed) await held.set(sessionRecord({ user, tokens: renewed }));
        else await held.delete();
        return renewed;
      });
      const tokens = outcome.held ? outcome.value : outcome.record && heldIn(outcome.record).tokens;
      if (!tokens) return false;
      if (tokens.accessToken !== stale) {
        session.tokens = tokens;
        return true;
      }
    }
    throw new Error('The session could not be refreshed, because another instance of Filby UI began to refresh it and did not finish');
  }

  function renew(session: Session): Promise<boolean> {
    session.refreshing ??= exchange(session).finally(() => {
      session.refreshing = undefined;
    });
    return session.refreshing;
  }

  async function token(session: Session): Promise<string> {
    if (session.ended) throw new SignedOut();
    const { expiresAt } = session.tokens;
    if (session.refreshing || (expiresAt !== undefined && now() >= expiresAt - REFRESH_MARGIN)) {
      if (!(await renew(session))) return end(session);
    }
    return session.tokens.accessToken;
  }

  async function end(session: Session): Promise<never> {
    session.ended = true;
    await sessionStore.delete(sessionKey(session.id));
    throw new SignedOut();
  }

  function limited(response: Response): boolean {
    if (response.status === 429) return true;
    return response.status === 403 && (response.headers.get('x-ratelimit-remaining') === '0' || response.headers.has('retry-after'));
  }

  function remember(session: Session, path: string, etag: string, reply: Reply<unknown>) {
    hold(session.cache, path, { etag, reply });
  }

  async function request(session: Session, path: string, { url = `${rest}${path}`, method = 'GET', etag, body }: Sent, retry = true): Promise<Response> {
    const used = await token(session);
    const response = await (method === 'GET' ? read : fetch)(url, { method, headers: { ...headersFor(used, etag), ...(body !== undefined && { 'Content-Type': 'application/json' }) }, ...(body !== undefined && { body: JSON.stringify(body) }) });
    if (response.status === 401) {
      if (!retry) return end(session);
      if (session.tokens.accessToken === used && !(await renew(session))) return end(session);
      return request(session, path, { url, method, etag, body }, false);
    }
    if (limited(response)) {
      const reset = Number(response.headers.get('x-ratelimit-reset'));
      throw new Error(`GitHub is limiting requests${reset ? ` until ${new Date(reset * 1000).toISOString()}` : ''}`);
    }
    if (response.status >= 500) throw new Error(`GitHub answered ${response.status} to a request for ${path}`);
    return response;
  }

  async function send(session: Session, path: string, revalidate: boolean): Promise<Reply<unknown>> {
    const cached = revalidate ? session.cache.get(path) : undefined;
    const response = await request(session, path, { etag: cached?.etag });
    if (response.status === 304 && cached) return cached.reply;
    const reply = { status: response.status, body: await response.json().catch(() => undefined), next: nextOf(response.headers.get('link')) };
    const etag = response.headers.get('etag');
    if (revalidate && response.status === 200 && etag) remember(session, path, etag, reply);
    return reply;
  }

  async function write<Body>(session: Session, method: string, path: string, body?: unknown, url?: string): Promise<Reply<Body>> {
    const response = await request(session, path, { url, method, body });
    return { status: response.status, body: (await response.json().catch(() => undefined)) as Body };
  }

  async function graphql<Data>(session: Session, query: string, variables: Record<string, unknown>): Promise<GraphAnswer<Data>> {
    const reply = await write<GraphAnswer<Data>>(session, 'POST', '/graphql', { query, variables }, addresses.graphql);
    if (reply.status !== 200 || typeof reply.body !== 'object' || reply.body === null) throw unexpected(reply, 'a pull request');
    return reply.body;
  }

  function permissions(session: Session): Promise<Permissions> {
    if (session.permissions && now() - session.permissions.at < PERMISSIONS_FOR) return session.permissions.value;
    const value = get<{ permissions?: { pull?: boolean; push?: boolean } }>(session, `/repos/${repository}`).then((reply) => ({ pull: reply.status === 200 && reply.body.permissions?.pull === true, push: reply.status === 200 && reply.body.permissions?.push === true }));
    session.permissions = { at: now(), value };
    value.catch(() => {
      if (session.permissions?.value === value) session.permissions = undefined;
    });
    return value;
  }

  function get<Body>(session: Session, path: string, revalidate = true): Promise<Reply<Body>> {
    const running = session.inflight.get(path);
    if (running) return running as Promise<Reply<Body>>;
    const sending = send(session, path, revalidate).finally(() => session.inflight.delete(path));
    session.inflight.set(path, sending);
    return sending as Promise<Reply<Body>>;
  }

  async function all<Item>(session: Session, path: string, revalidate = true): Promise<Reply<Item[]>> {
    const first = await get<Item[]>(session, path, revalidate);
    if (first.status !== 200 || !Array.isArray(first.body)) return first;
    const items = [...first.body];
    for (let next = first.next; next !== undefined; ) {
      const reply = await get<Item[]>(session, next, revalidate);
      if (reply.status !== 200 || !Array.isArray(reply.body)) return reply;
      items.push(...reply.body);
      next = reply.next;
    }
    return { status: 200, body: items };
  }

  function once<Value>(session: Session, key: string, read: () => Promise<Value>): Promise<Value> {
    const held = session.memo.get(key);
    if (held) return held as Promise<Value>;
    const reading = read();
    hold(session.memo, key, reading);
    reading.catch(() => session.memo.delete(key));
    return reading;
  }

  async function fetchUser(tokens: Tokens): Promise<Reply<unknown>> {
    const response = await read(`${rest}/user`, { headers: headersFor(tokens.accessToken) });
    return { status: response.status, body: await response.json().catch(() => undefined) };
  }

  async function revoke(session: Session): Promise<void> {
    if (clientSecret !== undefined) await revokeToken(await token(session));
  }

  async function revokeToken(accessToken: string): Promise<void> {
    if (clientSecret === undefined) return;
    const headers = { Accept: 'application/vnd.github+json', 'Content-Type': 'application/json', 'User-Agent': 'filby-github-driver', Authorization: `Basic ${Buffer.from(`${clientId}:${clientSecret}`).toString('base64')}` };
    await fetch(`${rest}/applications/${clientId}/token`, { method: 'DELETE', headers, body: JSON.stringify({ access_token: accessToken }) });
  }

  return {
    revoke,
    revokeToken,
    get,
    all,
    once,
    write,
    graphql,
    permissions,
    toTokens,
    fetchUser,
    startDevice: () => post<DeviceAnswer>(addresses.deviceCode, { client_id: clientId }),
    pollDevice: (deviceCode: string) => post<TokenAnswer>(addresses.token, { client_id: clientId, device_code: deviceCode, grant_type: 'urn:ietf:params:oauth:grant-type:device_code' }),
  };
}
