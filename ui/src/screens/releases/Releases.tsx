import { ArrowRight, ArrowUpRight, Check, Database, GitBranch, LogIn, RefreshCw, Server as ServerIcon } from 'lucide-preact';

import { ApiError } from '../../api/http';
import { type Branches, type Change, type Refusal, getAccess, getApplied, getBranches, getChanges } from '../../api/releases';
import { MigrationFile } from '../../components/MigrationFile';
import { Empty, ErrorMessage, Loading } from '../../components/Status';
import { Trail } from '../../components/Trail';
import { formatAgo, formatDateTime, plural } from '../../format';
import { toApiError } from '../../hooks';
import { useListing } from '../../listing';
import { useRefreshing } from '../../refreshing';
import { type Applied, type Level, type Row, STATUS_LABELS, type Summary, summarise } from '../../releases';
import { useServer } from '../../server';
import { requestSignIn, useDrivers } from '../../session';
import { SIGN_IN_TEXT } from '../../signInText';
import type { Server } from '../../types';

const PAGE_SIZE = 5;
const WEB_ADDRESS = /^https?:\/\//i;
const UNANSWERED = [0, 502, 503, 504];

type Branch = { status: 'read'; changes: Change[] } | { status: 'signed-out' } | { status: 'refused'; refusal: Refusal } | { status: 'error'; error: ApiError };

type Silence = 'Not responding' | 'Migrations unavailable';

type Reading = { branches: Branches | undefined; branch: Branch; applied: Applied[] | Silence };

export function Releases() {
  const server = useServer();
  const [session] = useDrivers([server]);
  if (!server.driver || !session) return <ErrorMessage error={new ApiError(404, `No screen for ${location.pathname}`)} />;
  if (session.state.status === 'loading') return <Frame server={server} />;
  if (session.state.status === 'error') return <Frame server={server} error={session.state.error} />;
  return <Page server={server} driver={session.id} system={session.state.capabilities.name} user={session.state.user?.id} />;
}

function Page({ server, driver, system, user }: { server: Server; driver: string; system: string; user: string | undefined }) {
  const { data, busy, now, seconds, refresh } = useRefreshing(() => read(server.id, user !== undefined), `${server.id}/${user ?? ''}`);
  if (!data) return <Frame server={server} />;
  const { branches, branch, applied } = data;
  const silence = typeof applied === 'string' ? applied : undefined;
  const summary = summarise(branch.status === 'read' ? branch.changes : [], silence ? undefined : (applied as Applied[]));
  const listed = branch.status === 'read';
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
          <span>{busy ? 'Refreshing' : `Refreshes in ${seconds}s`}</span>
          <button type="button" class="btn btn-sm" disabled={busy} onClick={refresh}>
            <RefreshCw size={14} aria-hidden="true" />
            Refresh
          </button>
        </div>
      </header>
      <section class="server-bar" aria-label="Server">
        <ServerIcon size={14} aria-hidden="true" />
        <span class="who">{server.name}</span>
        {summary.server && <Levels levels={summary.server} />}
        <Pending summary={summary} listed={listed} silence={silence} />
      </section>
      {branch.status === 'signed-out' && <SignedOut driver={driver} system={system} />}
      {branch.status === 'refused' && <Refused refusal={branch.refusal} />}
      {branch.status === 'error' && <ErrorMessage error={branch.error} />}
      {listed && summary.rows.length === 0 && <Empty>No changes</Empty>}
      {listed && summary.rows.length > 0 && <Changes rows={summary.rows} now={now} />}
    </>
  );
}

function Frame({ server, error }: { server: Server; error?: ApiError }) {
  return (
    <>
      <Trail server={server} />
      <header class="page-header">
        <div>
          <h1>Releases</h1>
        </div>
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

function Pending({ summary, listed, silence }: { summary: Summary; listed: boolean; silence: Silence | undefined }) {
  if (silence) return <span class="pending">{silence}</span>;
  if (!listed || summary.pending === undefined) return null;
  if (summary.pending > 0) return <span class="pending">{plural(summary.pending, 'change')} pending</span>;
  return (
    <span class="pending">
      <Check size={14} aria-hidden="true" />
      Up to date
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

function Changes({ rows, now }: { rows: Row[]; now: number }) {
  const listing = useListing(PAGE_SIZE);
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
            {listing.paged(rows).map((row) => (
              <ChangeRow key={row.change.id} row={row} now={now} />
            ))}
          </tbody>
        </table>
      </div>
      {listing.pager(rows.length)}
    </>
  );
}

function ChangeRow({ row, now }: { row: Row; now: number }) {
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
                {status === 'PARTIAL' && !applied && <span class="unapplied" role="img" aria-label="Not applied" />}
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
        <div class={status === 'DEPLOYED' || status === 'MERGED' ? 'settled' : undefined}>
          {STATUS_LABELS[status]}
          {status === 'PARTIAL' && <span class="unapplied" aria-hidden="true" />}
        </div>
        <When row={row} at={at} now={now} />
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

async function read(server: string, signedIn: boolean): Promise<Reading> {
  const [branches, branch, applied] = await Promise.all([readBranches(server), readBranch(server, signedIn), readApplied(server)]);
  return { branches, branch, applied };
}

async function readApplied(server: string): Promise<Applied[] | Silence> {
  try {
    return await getApplied(server);
  } catch (err) {
    return UNANSWERED.includes(toApiError(err).status) ? 'Not responding' : 'Migrations unavailable';
  }
}

async function readBranches(server: string) {
  const answer = await getBranches(server).catch(() => undefined);
  return answer?.ok ? answer.value : undefined;
}

async function readBranch(server: string, signedIn: boolean): Promise<Branch> {
  try {
    if (!signedIn && !(await getAccess(server)).includes('READ_CHANGES')) return { status: 'signed-out' };
    const answer = await getChanges(server);
    if (answer.ok) return { status: 'read', changes: answer.value };
    return answer.refusal.reason === 'NOT_SIGNED_IN' && !signedIn ? { status: 'signed-out' } : { status: 'refused', refusal: answer.refusal };
  } catch (err) {
    return { status: 'error', error: toApiError(err) };
  }
}
