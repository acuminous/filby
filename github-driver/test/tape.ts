import assert from 'node:assert/strict';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import nock from 'nock';

export type Person = 'one' | 'two';

export type Exchange = {
  user?: Person;
  method: string;
  path: string;
  sent?: unknown;
  status: number;
  link?: string;
  body: unknown;
};

export type Step = {
  write?: Exchange;
  reads: Exchange[];
};

export type Tape = {
  name: string;
  recordedAt: string;
  returned: string[];
  steps: Step[];
};

export type Transport = {
  recordedAt: number;
  expect(person: Person): void;
  mark(): void;
  returns(value: () => Promise<string>): Promise<string>;
  unrecorded(): string[];
  finish(keep?: boolean): Promise<void>;
};

export type Live = {
  repository: string;
  run: string;
  tokens: Record<Person, string>;
  people: Record<Person, { login: string; id: number }>;
  fetch: typeof fetch;
  forbidden: string[];
};

const API = 'https://api.github.com';
const SITE = 'https://github.com';
const PAUSE = 1000;
const placeholder = { repository: 'example/recordings', owner: 'example', name: 'recordings' };
const kept = new Set([
  ...['sha', 'parents', 'commit', 'message', 'author', 'committer', 'name', 'email', 'date', 'html_url', 'login', 'id', 'node_id', 'type', 'files', 'filename', 'status', 'number', 'state', 'title', 'body', 'draft', 'created_at', 'updated_at', 'closed_at', 'merged_at', 'merge_commit_sha'],
  ...['user', 'head', 'base', 'ref', 'repo', 'full_name', 'merged_by', 'merged', 'merge_base_commit', 'ahead_by', 'behind_by', 'total_commits', 'commits', 'path', 'content', 'encoding', 'permissions', 'pull', 'push', 'admin', 'event', 'actor', 'submitted_at', 'documentation_url', 'errors', 'object'],
  ...['parameters', 'required_approving_review_count', 'require_last_push_approval', 'allowed_merge_methods', 'data', 'repository', 'pullRequests', 'pullRequest', 'nodes', 'reviewDecision', 'viewerDidAuthor', 'viewerLatestReview', 'isDraft', 'markPullRequestReadyForReview', 'convertPullRequestToDraft'],
]);
const account = new Set(['login', 'id', 'html_url', 'type', 'name']);

export const CLIENT_ID = 'Iv23xxxxxxxxxxxxxxxx';
export const REPOSITORY = placeholder.repository;

function isRead({ method, path, sent }: Pick<Exchange, 'method' | 'path' | 'sent'>): boolean {
  if (method === 'GET') return true;
  return method === 'POST' && path === '/graphql' && /^query /.test(String((sent as { query?: unknown } | undefined)?.query));
}

function keyOf({ user, method, path, sent }: Pick<Exchange, 'user' | 'method' | 'path' | 'sent'>): string {
  return `${user} ${method} ${path} ${sent === undefined ? '' : JSON.stringify(sent)}`;
}

function described({ user, method, path }: Pick<Exchange, 'user' | 'method' | 'path'>): string {
  return `${method} ${path} as ${user}`;
}

function pending() {
  return { error: 'authorization_pending', error_description: 'The authorization request is still pending.' };
}

function device() {
  return { device_code: 'recorded', user_code: 'RECO-RDED', verification_uri: 'https://github.com/login/device', expires_in: 899, interval: 5 };
}

export function replay(file: string, name: string): Transport {
  const tape: Tape = JSON.parse(readFileSync(file, 'utf8'));
  assert.equal(tape.name, name, `Expected ${file} to hold the recording of '${name}'`);
  const returned = [...tape.returned];
  const unrecorded: string[] = [];
  const people = new Map<string, Person>();
  let expected: Person | undefined;
  let issued = 0;
  let at = 0;

  function advance(matches: (step: Step) => boolean, what: string): Step | undefined {
    const next = tape.steps[at + 1];
    if (!next || !matches(next)) {
      unrecorded.push(`${what}, where the recording has ${next?.write ? described(next.write) : next ? 'an arrival' : 'nothing more'}`);
      return undefined;
    }
    at += 1;
    return next;
  }

  function answerOf(exchange: Exchange | undefined, asked: string): [number, nock.Body, Record<string, string>?] {
    if (!exchange) {
      unrecorded.push(asked);
      return [599, { message: `The recording holds no answer to ${asked}` }];
    }
    return [exchange.status, (exchange.body ?? '') as nock.Body, exchange.link ? { Link: exchange.link } : {}];
  }

  function api(method: string, path: string, authorization: string | undefined, sent: unknown) {
    const user = people.get(authorization?.replace(/^Bearer /, '') ?? '');
    const asked = { user, method, path, ...(sent !== undefined && { sent }) };
    if (!isRead(asked)) {
      const step = advance(({ write }) => write !== undefined && keyOf(write) === keyOf(asked), `${described(asked)} with ${JSON.stringify(sent)}`);
      return answerOf(step?.write, described(asked));
    }
    for (let index = at; index >= 0; index -= 1) {
      const found = tape.steps[index]?.reads.findLast((each) => keyOf(each) === keyOf(asked));
      if (found) return answerOf(found, described(asked));
    }
    return answerOf(undefined, described(asked));
  }

  nock.cleanAll();
  nock.disableNetConnect();
  for (const method of ['get', 'post', 'put', 'patch', 'delete'] as const) {
    nock(API)
      .persist()
      [method](/.*/)
      .reply(function (uri, body) {
        return api(method.toUpperCase(), uri, this.req.headers.authorization as string | undefined, method === 'get' || body === '' ? undefined : body);
      });
  }
  nock(SITE)
    .persist()
    .post('/login/device/code')
    .reply(200, device)
    .post('/login/oauth/access_token')
    .reply(200, () => {
      if (!expected) return pending();
      issued += 1;
      const token = `replayed-${expected}-${issued}`;
      people.set(token, expected);
      expected = undefined;
      return { access_token: token, token_type: 'bearer', scope: '' };
    });

  return {
    recordedAt: Date.parse(tape.recordedAt),
    expect(person) {
      expected = person;
    },
    mark() {
      advance(({ write }) => write === undefined, 'an arrival');
    },
    async returns() {
      const value = returned.shift();
      if (value === undefined) unrecorded.push('an arrival that returns an identifier');
      return value ?? '';
    },
    unrecorded: () => unrecorded,
    async finish() {},
  };
}

function scrubber(live: Live, exchanges: Exchange[]) {
  const people = new Map<string, { id: number; names: Set<string> }>();
  const nodes = new Map<string, string>();
  const reviews = new Map<number, number>();
  const [owner = '', name = ''] = live.repository.split('/');

  function note(value: unknown) {
    if (Array.isArray(value)) value.forEach(note);
    else if (value && typeof value === 'object') {
      const held = value as Record<string, unknown>;
      if (typeof held.login === 'string' && typeof held.id === 'number' && held.type === 'User' && held.login !== 'web-flow' && !people.has(held.login)) people.set(held.login, { id: held.id, names: new Set() });
      if (typeof held.login === 'string' && typeof held.name === 'string') people.get(held.login)?.names.add(held.name);
      if (typeof held.node_id === 'string' && typeof held.number === 'number') nodes.set(held.node_id, `PR_${held.number}`);
      if (typeof held.id === 'number' && typeof held.submitted_at === 'string' && !reviews.has(held.id)) reviews.set(held.id, reviews.size + 1);
      Object.values(held).forEach(note);
    }
  }

  function text(value: string): string {
    let scrubbed = value.replaceAll(live.repository, placeholder.repository).replaceAll(/repositories\/\d+/g, 'repositories/1000').replaceAll(`rec-${live.run}-`, 'rec-');
    for (const [index, [login, { id, names }]] of [...people].entries()) {
      const stand = { login: `user-${index + 1}`, id: 1001 + index, name: `User ${index + 1}` };
      scrubbed = scrubbed.replaceAll(`${id}+${login}`, `${stand.id}+${stand.login}`).replaceAll(login, stand.login);
      for (const each of names) scrubbed = scrubbed.replaceAll(each, stand.name);
    }
    for (const [node, stand] of nodes) scrubbed = scrubbed.replaceAll(node, stand);
    for (const [review, stand] of reviews) scrubbed = scrubbed.replaceAll(`reviews/${review}/`, `reviews/${stand}/`).replaceAll(`#pullrequestreview-${review}`, `#pullrequestreview-${stand}`);
    return scrubbed
      .replaceAll(owner, placeholder.owner)
      .replaceAll(name, placeholder.name)
      .replaceAll(/(#issuecomment-|#discussion_r)\d+/g, '$10')
      .replaceAll(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, (address) => (/@(users\.noreply\.github\.com|github\.com|example\.com)$/.test(address) ? address : 'someone@example.com'));
  }

  function content(encoded: string): string {
    const lines = Buffer.from(text(Buffer.from(encoded, 'base64').toString('utf8'))).toString('base64').match(/.{1,60}/g) ?? [];
    return lines.map((line) => `${line}\n`).join('');
  }

  function body(value: unknown, key?: string): unknown {
    if (Array.isArray(value)) return value.map((each) => body(each));
    if (value && typeof value === 'object') {
      const held = value as Record<string, unknown>;
      const person = typeof held.login === 'string' ? [...people.keys()].indexOf(held.login) : -1;
      const stranger = typeof held.name === 'string' && typeof held.email === 'string' && text(held.email) === 'someone@example.com';
      const entries = Object.entries(held).filter(([each]) => (typeof held.login === 'string' ? account.has(each) : kept.has(each)));
      return Object.fromEntries(
        entries.map(([each, inner]) => {
          if (each === 'id' && typeof held.login === 'string') return [each, person < 0 ? 2000 : 1001 + person];
          if (each === 'id' && typeof inner === 'number' && reviews.has(inner)) return [each, reviews.get(inner)];
          if (each === 'name' && stranger) return [each, 'Someone'];
          if (each === 'content' && held.encoding === 'base64' && typeof inner === 'string') return [each, content(inner)];
          return [each, body(inner, each)];
        }),
      );
    }
    if (typeof value === 'string') return key === 'node_id' && !nodes.has(value) ? 'node' : text(value);
    return key === 'id' ? 0 : value;
  }

  function sent(value: unknown): unknown {
    return value === undefined ? undefined : JSON.parse(text(JSON.stringify(value)));
  }

  for (const { login, id } of [live.people.one, live.people.two]) people.set(login, { id, names: new Set() });
  for (const each of exchanges) note(each.body);
  return ({ user, method, path, sent: asked, status, link, body: answered }: Exchange): Exchange => ({ ...(user && { user }), method, path: text(path), ...(asked !== undefined && { sent: sent(asked) }), status, ...(link && { link: text(link) }), body: body(answered) });
}

function pause(milliseconds: number) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

export function record(file: string, name: string, live: Live): Transport {
  const steps: Step[] = [{ reads: [] }];
  const returned: string[] = [];
  const recordedAt = new Date().toISOString();
  const users = new Map<string, Person>(Object.entries(live.tokens).map(([person, token]) => [token, person as Person]));
  const original = globalThis.fetch;
  let expected: Person | undefined;

  function json(value: unknown) {
    return new Response(JSON.stringify(value), { status: 200, headers: { 'Content-Type': 'application/json' } });
  }

  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    if (url === `${SITE}/login/device/code`) return json(device());
    if (url === `${SITE}/login/oauth/access_token`) {
      const person = expected;
      expected = undefined;
      return json(person ? { access_token: live.tokens[person], token_type: 'bearer', scope: '' } : pending());
    }
    if (!url.startsWith(API)) throw new Error(`The recording does not expect a request to ${url}`);
    const { 'If-None-Match': _, ...headers } = init.headers as Record<string, string>;
    const method = init.method ?? 'GET';
    const response = await live.fetch(url, { ...init, headers });
    const answered = await response.text();
    const user = users.get(headers.Authorization?.replace(/^Bearer /, '') ?? '');
    const link = response.headers.get('link');
    const exchange: Exchange = { ...(user && { user }), method, path: url.slice(API.length), ...(typeof init.body === 'string' && { sent: JSON.parse(init.body) }), status: response.status, ...(link && { link }), body: answered === '' ? null : JSON.parse(answered) };
    if (isRead(exchange)) steps.at(-1)?.reads.push(exchange);
    else {
      steps.push({ write: exchange, reads: [] });
      await pause(PAUSE);
    }
    return new Response(response.status === 204 ? null : answered, { status: response.status, headers: response.headers });
  };

  return {
    recordedAt: Date.parse(recordedAt),
    expect(person) {
      expected = person;
    },
    mark() {
      steps.push({ reads: [] });
    },
    async returns(value) {
      const found = await value();
      returned.push(found);
      return found;
    },
    unrecorded: () => [],
    async finish(keep = true) {
      globalThis.fetch = original;
      if (!keep) return;
      const scrub = scrubber(live, steps.flatMap(({ write, reads }) => [...(write ? [write] : []), ...reads]));
      const tape: Tape = { name, recordedAt, returned, steps: steps.map(({ write, reads }) => ({ ...(write && { write: scrub(write) }), reads: reads.map(scrub) })) };
      const written = `${JSON.stringify(tape, null, 1)}\n`;
      for (const secret of [...Object.values(live.tokens), ...live.forbidden, `rec-${live.run}-`]) if (secret !== '' && written.toLowerCase().includes(secret.toLowerCase())) throw new Error(`The recording of '${name}' holds something it must not, so it was not written`);
      if (/gh[a-z]_[A-Za-z0-9]{20,}/.test(written) || /Iv[0-9A-Za-z]{18}/.test(written.replaceAll(CLIENT_ID, ''))) throw new Error(`The recording of '${name}' holds a token or a client id, so it was not written`);
      if (!existsSync(dirname(file))) mkdirSync(dirname(file), { recursive: true });
      writeFileSync(file, written);
    },
  };
}
