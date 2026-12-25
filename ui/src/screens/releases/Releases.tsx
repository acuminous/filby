import { type Signal, useSignal } from '@preact/signals';
import type { ComponentChildren } from 'preact';
import { ArrowRight, ArrowUp, ArrowUpRight, Check, Database, GitBranch, LogIn, Package, RefreshCw, Server as ServerIcon } from 'lucide-preact';

import { ApiError } from '../../api/http';
import { type Branches, type Change, MalformedError, type Refusal, getAccess, getApplied, getBranches, getChanges, getVersions } from '../../api/releases';
import { MigrationFile } from '../../components/MigrationFile';
import { Paging } from '../../components/Paging';
import { Empty, ErrorMessage, Loading } from '../../components/Status';
import { Trail } from '../../components/Trail';
import { formatAgo, formatDateTime, plural } from '../../format';
import { toApiError } from '../../hooks';
import { useListing } from '../../listing';
import { useRefreshing } from '../../refreshing';
import { type Applied, type Level, type Row, STATUS_LABELS, type Summary, summarise } from '../../releases';
import { useServer } from '../../server';
import { requestSignIn, useDrivers } from '../../session';
import { versionRange } from '../../versions';
import { SIGN_IN_TEXT } from '../../signInText';
import type { ReleaseTimings, Server } from '../../types';
import { VersionError } from './VersionError';

const PAGE_SIZE = 5;
const WEB_ADDRESS = /^https?:\/\//i;
const RESTARTING = [0, 502, 503, 504];

type Held = { changes: Change[]; ended: boolean };

type Branch = { status: 'unread' } | { status: 'read' } | { status: 'signed-out' } | { status: 'refused'; refusal: Refusal } | { status: 'error'; error: ApiError };

type Version = { status: 'read' | 'error'; range: string | undefined };

type Silent = { status: 'silent'; error: ApiError; applied?: Applied[] };

type Unanswered = Silent | { status: 'failed'; error: ApiError };

type Answer = { status: 'answered'; applied: Applied[]; version: Version } | Unanswered;

type Reading = { branches: Branches | undefined; branch: Branch; confirmed: Applied[] | undefined; version: Version | undefined; server: { status: 'answered' } | { status: 'silent'; since: number } | { status: 'failed'; error: ApiError } };

type Source = { server: string; signedIn: boolean; held: Signal<Held | undefined>; timings: ReleaseTimings };

export function Releases() {
  const server = useServer();
  const [session] = useDrivers([server]);
  if (!server.driver || !server.releases || !session) return <ErrorMessage error={new ApiError(404, `No screen for ${location.pathname}`)} />;
  if (session.state.status === 'loading') return <Frame server={server} />;
  if (session.state.status === 'error') return <Frame server={server} error={session.state.error} />;
  const user = session.state.user?.id;
  return <Page key={`${server.id}/${user ?? ''}`} server={server} timings={server.releases} driver={session.id} system={session.state.capabilities.name} user={user} />;
}

function Page({ server, timings, driver, system, user }: { server: Server; timings: ReleaseTimings; driver: string; system: string; user: string | undefined }) {
  const held = useSignal<Held | undefined>(undefined);
  const trouble = useSignal<ApiError | undefined>(undefined);
  const source = { server: server.id, signedIn: user !== undefined, held, timings };
  const delayOf = (reading: Reading) => ({ answered: timings.refreshInterval || undefined, silent: timings.retryInterval, failed: undefined })[reading.server.status];
  const { data, busy, now, seconds, refresh } = useRefreshing((previous, asked) => read(source, previous, asked), `${server.id}/${user ?? ''}`, delayOf);
  if (!data) return <Frame server={server} />;
  const { branches, branch, confirmed, version } = data;
  const silent = data.server.status === 'silent';
  const button = (
    <button type="button" class="btn btn-sm" disabled={busy} onClick={refresh}>
      <RefreshCw size={14} aria-hidden="true" />
      Refresh
    </button>
  );
  if (data.server.status === 'failed') return <Frame server={server} error={data.server.error} aside={button} />;
  const listed = branch.status === 'read' && held.value !== undefined;
  const summary = summarise(listed ? (held.value?.changes ?? []) : [], confirmed, !listed || Boolean(held.value?.ended));
  const older = async () => {
    trouble.value = undefined;
    try {
      held.value = await readOlder(server.id, timings.pageSize, held.value ?? { changes: [], ended: false });
    } catch (err) {
      trouble.value = toApiError(err);
    }
  };
  return (
    <>
      <Trail server={server} />
      <header class="page-header">
        <div>
          <h1>Releases</h1>
          <p class="branches">
            <GitBranch size={14} aria-hidden="true" />
            {branches?.upstream && (
              <>
                <span>{branches.upstream}</span>
                <ArrowRight size={14} role="img" aria-label="to" />
              </>
            )}
            {branches && <span>{branches.branch}</span>}
            {listed && <Levels levels={summary.branch} />}
          </p>
        </div>
        <div class="aside refresh">
          {(busy || seconds !== undefined) && <span>{busy ? 'Refreshing' : `${silent ? 'Retrying' : 'Refreshes'} in ${seconds}s`}</span>}
          {button}
        </div>
        {version?.status === 'error' && <VersionError server={server.name} />}
      </header>
      <section class="server-bar" aria-label="Server">
        <ServerIcon size={14} aria-hidden="true" />
        <span class="who">{server.name}</span>
        {summary.server && <Levels levels={summary.server} />}
        {version?.range && (
          <span class="version">
            <Package size={11} aria-hidden="true" />
            <span class="sr-only">Package version </span>
            {version.range}
          </span>
        )}
        {silent ? <span class="pending">Not responding</span> : listed && <Pending summary={summary} />}
      </section>
      {branch.status === 'signed-out' && <SignedOut driver={driver} system={system} />}
      {branch.status === 'refused' && <Refused refusal={branch.refusal} />}
      {branch.status === 'error' && <ErrorMessage error={branch.error} />}
      {listed && summary.rows.length === 0 && <Empty>No changes</Empty>}
      {listed && summary.rows.length > 0 && <Changes rows={summary.rows} more={summary.more} known={confirmed !== undefined} now={now} onMore={older} />}
      {trouble.value && <ErrorMessage error={trouble.value} />}
    </>
  );
}

function Frame({ server, error, aside }: { server: Server; error?: ApiError; aside?: ComponentChildren }) {
  return (
    <>
      <Trail server={server} />
      <header class="page-header">
        <div>
          <h1>Releases</h1>
        </div>
        {aside && <div class="aside refresh">{aside}</div>}
      </header>
      {error ? <ErrorMessage error={error} /> : <Loading />}
    </>
  );
}

function Levels({ levels }: { levels: Level[] }) {
  return (
    <>
      {levels.map(({ namespace, text }) => (
        <span key={namespace ?? ''} class="level">
          <Database size={11} aria-hidden="true" />
          <span class="sr-only">Migration level </span>
          {namespace && `${namespace} `}
          {text}
        </span>
      ))}
    </>
  );
}

function Pending({ summary }: { summary: Summary }) {
  const { pending, exact } = summary;
  if (pending === undefined || (pending === 0 && !exact)) return null;
  if (pending === 0)
    return (
      <span class="pending">
        <Check class="tick" size={14} aria-hidden="true" />
        Up to date
      </span>
    );
  return (
    <span class="pending">
      <ArrowUp size={14} aria-hidden="true" />
      {exact ? `${plural(pending, 'change')} pending` : `${pending}+ changes pending`}
    </span>
  );
}

function SignedOut({ driver, system }: { driver: string; system: string }) {
  return (
    <div class="signed-out">
      <p>You must be signed in to {system} to see release details</p>
      <button type="button" class="btn btn-sm btn-primary" onClick={() => requestSignIn(driver)}>
        <LogIn size={16} aria-hidden="true" />
        {SIGN_IN_TEXT.signInTo(system)}
      </button>
    </div>
  );
}

function Refused({ refusal }: { refusal: Refusal }) {
  return (
    <div class="alert alert-error alert-soft" role="alert">
      <span>
        {refusal.message}
        {refusal.link && WEB_ADDRESS.test(refusal.link) && (
          <>
            {' '}
            <a class="link" href={refusal.link} target="_blank" rel="noreferrer">
              {SIGN_IN_TEXT.help}
            </a>
          </>
        )}
      </span>
    </div>
  );
}

function Changes({ rows, more, known, now, onMore }: { rows: Row[]; more: boolean; known: boolean; now: number; onMore: () => Promise<void> }) {
  const { page, size, turn, resize } = useListing(PAGE_SIZE);
  const fetching = useSignal(false);
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const shown = Math.min(page, pages);
  const go = async (to: number) => {
    if (to > pages && more) {
      fetching.value = true;
      await onMore();
      fetching.value = false;
    }
    turn(to);
  };
  return (
    <>
      <div class="panel scrolls">
        <table class="index releases">
          <thead>
            <tr>
              <th>Change</th>
              <th>Type</th>
              <th>Author</th>
              <th>Status</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.slice((shown - 1) * size, shown * size).map((row) => (
              <ChangeRow key={row.change.id} row={row} known={known} now={now} />
            ))}
          </tbody>
        </table>
      </div>
      <Paging paging={null} page={shown} size={size} total={rows.length} prev={shown > 1} next={!fetching.value && (shown < pages || more)} more={more} onPage={go} onSize={resize} />
    </>
  );
}

function ChangeRow({ row, known, now }: { row: Row; known: boolean; now: number }) {
  const { change, type, levels, migrations, status, at } = row;
  return (
    <tr>
      <td class="change">
        <Title title={change.title} link={change.link} />
        <Levels levels={levels} />
        {change.comment && <div class="detail comment">{change.comment}</div>}
        {migrations.length > 0 && (
          <ul class="files">
            {migrations.map(({ namespace, level, name, link, applied }) => (
              <li key={`${namespace}/${level}`}>
                <MigrationFile migration={{ name, url: link ?? null }} />
                {known && status === 'PARTIAL' && !applied && <span class="unapplied" role="img" aria-label="Not applied" />}
              </li>
            ))}
          </ul>
        )}
      </td>
      <td class="type">{type}</td>
      <td class="author">
        {change.author.name}
        {change.approver && <div class="detail">Approved by {change.approver.name}</div>}
      </td>
      <td class="standing">
        {known && (
          <>
        <div class={status === 'DEPLOYED' || status === 'MERGED' ? 'settled' : undefined}>
          {STATUS_LABELS[status]}
          {status === 'PARTIAL' && <span class="unapplied" aria-hidden="true" />}
        </div>
        <When row={row} at={at} now={now} />
          </>
        )}
      </td>
      <td />
    </tr>
  );
}

function Title({ title, link }: { title: string; link: string | undefined }) {
  if (!link || !WEB_ADDRESS.test(link)) return <span class="name">{title}</span>;
  return (
    <a class="name" href={link} target="_blank" rel="noreferrer">
      {title}
      <ArrowUpRight size={12} aria-hidden="true" />
    </a>
  );
}

function When({ row: { change, status }, at, now }: { row: Row; at: string; now: number }) {
  const released = change.release && `Released by ${change.release.proposer.name}, approved by ${change.release.approver.name}`;
  const apart = status === 'DEPLOYED';
  return (
    <>
      {released && apart && <div class="detail">{released}</div>}
      <div class="detail">
        {released && !apart && `${released} `}
        <span class="when">
          <time dateTime={at}>{formatAgo(at, now)}</time>
          {' · '}
          {formatDateTime(at)}
        </span>
      </div>
    </>
  );
}

async function read(source: Source, previous: Reading | undefined, asked: boolean): Promise<Reading> {
  const answer = await readServer(source.server, source.timings.retryInterval);
  if (answer.status === 'answered') return { ...(await readDriver(source)), confirmed: answer.applied, version: answer.version.status === 'error' ? { ...answer.version, range: previous?.version?.range } : answer.version, server: { status: 'answered' } };
  const kept = previous && previous.branch.status !== 'unread' ? previous : undefined;
  if (answer.status === 'failed') return { branches: kept?.branches, branch: kept?.branch ?? { status: 'unread' }, confirmed: kept?.confirmed, version: kept?.version, server: answer };
  const since = !asked && previous?.server.status === 'silent' ? previous.server.since : Date.now();
  if (Date.now() - since >= source.timings.retryTimeout) return { branches: kept?.branches, branch: kept?.branch ?? { status: 'unread' }, confirmed: kept?.confirmed, version: kept?.version, server: { status: 'failed', error: answer.error } };
  return { ...(kept ?? { ...(await readDriver(source)), confirmed: answer.applied, version: undefined }), server: { status: 'silent', since } };
}

async function readDriver({ server, signedIn, held, timings }: Source) {
  const [branches, branch] = await Promise.all([readBranches(server), readBranch(server, signedIn, held, timings.pageSize)]);
  return { branches, branch };
}

async function readServer(server: string, timeout: number): Promise<Answer> {
  const [applied, version] = await Promise.all([readApplied(server, timeout), readVersion(server, timeout)]);
  if (applied.status !== 'answered') return applied;
  if (version.status === 'silent') return { ...version, applied: applied.applied };
  return { ...applied, version };
}

async function readApplied(server: string, timeout: number): Promise<{ status: 'answered'; applied: Applied[] } | Unanswered> {
  try {
    return { status: 'answered', applied: await getApplied(server, timeout) };
  } catch (err) {
    return unanswered(err);
  }
}

async function readVersion(server: string, timeout: number): Promise<Version | Silent> {
  try {
    return { status: 'read', range: versionRange((await getVersions(server, timeout)) ?? []) };
  } catch (err) {
    const answer = unanswered(err);
    return answer.status === 'silent' ? answer : { status: 'error', range: undefined };
  }
}

function unanswered(err: unknown): Unanswered {
  const error = toApiError(err);
  return { status: !(err instanceof MalformedError) && RESTARTING.includes(error.status) ? 'silent' : 'failed', error };
}

async function readBranches(server: string) {
  const answer = await getBranches(server).catch(() => undefined);
  return answer?.ok ? answer.value : undefined;
}

class RefusedError extends Error {
  refusal: Refusal;

  constructor(refusal: Refusal) {
    super(refusal.message);
    this.refusal = refusal;
  }
}

async function readBranch(server: string, signedIn: boolean, held: Signal<Held | undefined>, size: number): Promise<Branch> {
  try {
    if (!signedIn && !(await getAccess(server)).includes('READ_CHANGES')) return unread(held, { status: 'signed-out' });
    held.value = held.value?.changes.length ? await readNewer(server, size, held.value) : await readOlder(server, size, { changes: [], ended: false });
    return { status: 'read' };
  } catch (err) {
    if (!(err instanceof RefusedError)) return unread(held, { status: 'error', error: toApiError(err) });
    return unread(held, err.refusal.reason === 'NOT_SIGNED_IN' && !signedIn ? { status: 'signed-out' } : { status: 'refused', refusal: err.refusal });
  }
}

function unread(held: Signal<Held | undefined>, branch: Branch) {
  held.value = undefined;
  return branch;
}

async function readPage(server: string, number: number, size: number) {
  const answer = await getChanges(server, number, size);
  if (!answer.ok) throw new RefusedError(answer.refusal);
  return answer.value.items;
}

async function readNewer(server: string, size: number, held: Held): Promise<Held> {
  const known = new Set(held.changes.map(({ id }) => id));
  const arrived: Change[] = [];
  for (let number = 1; ; number++) {
    const items = await readPage(server, number, size);
    const met = items.findIndex(({ id }) => known.has(id));
    arrived.push(...unheld(arrived, met < 0 ? items : items.slice(0, met)));
    if (met >= 0) return { changes: [...arrived, ...held.changes], ended: held.ended };
    if (items.length < size) return { changes: arrived, ended: true };
  }
}

async function readOlder(server: string, size: number, held: Held): Promise<Held> {
  for (let number = Math.floor(held.changes.length / size) + 1; ; number++) {
    const items = await readPage(server, number, size);
    const older = unheld(held.changes, items);
    const ended = items.length < size;
    if (older.length > 0 || ended) return { changes: [...held.changes, ...older], ended };
  }
}

function unheld(held: Change[], items: Change[]) {
  const known = new Set(held.map(({ id }) => id));
  return items.filter(({ id }) => !known.has(id));
}
