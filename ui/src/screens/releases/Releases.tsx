import { type Signal, useSignal } from '@preact/signals';
import type { ComponentChildren } from 'preact';
import { useEffect, useRef } from 'preact/hooks';
import { ArrowRight, ArrowUp, ArrowUpRight, Check, Database, GitBranch, LogIn, Package, RefreshCw, Server as ServerIcon } from 'lucide-preact';

import { ApiError } from '../../api/http';
import type { Answer as Listed } from '../../api/drivers';
import { type Access, type Branches, type Change, type Draft, MalformedError, type Refusal, act, getAccess, getApplied, getAvailable, getBranches, getChanges, getDrafts, getProposal, getVersions } from '../../api/releases';
import { MigrationFile } from '../../components/MigrationFile';
import { Notice } from '../../components/Notice';
import { Paging } from '../../components/Paging';
import { Empty, ErrorMessage, Loading } from '../../components/Status';
import { Trail } from '../../components/Trail';
import { formatAgo, formatDateTime, plural } from '../../format';
import { toApiError } from '../../hooks';
import { useListing } from '../../listing';
import { nudge, publish, withdraw } from '../../markers';
import { useServers } from '../../model';
import { useRefreshing } from '../../refreshing';
import { type Applied, type Arriving, type Level, type Row, STATUS_LABELS, type Summary, arrive, isArriving, standingOf, summarise } from '../../releases';
import { useServer } from '../../server';
import { requestSignIn, useDrivers } from '../../session';
import { versionRange } from '../../versions';
import { SIGN_IN_TEXT } from '../../signInText';
import type { ReleaseTimings, Server } from '../../types';
import { type Action, actionsOf, carriedBy } from './actions';
import { Confirm, VERBS } from './Confirm';
import { VersionError } from './VersionError';

const PAGE_SIZE = 5;
const WEB_ADDRESS = /^https?:\/\//i;
const RESTARTING = [0, 502, 503, 504];

type Coming = Arriving & { ended: boolean };

type Held = { changes: Change[]; ended: boolean; coming: Coming };

type Branch = { status: 'unread' } | { status: 'read'; trouble?: ApiError } | { status: 'signed-out' } | { status: 'refused'; refusal: Refusal } | { status: 'error'; error: ApiError };

type Version = { status: 'read' | 'error'; range: string | undefined };

type Silent = { status: 'silent'; error: ApiError; applied?: Applied[] };

type Unanswered = Silent | { status: 'failed'; error: ApiError };

type Answer = { status: 'answered'; applied: Applied[]; version: Version } | Unanswered;

type Reading = { branches: Branches | undefined; branch: Branch; access: Access[]; confirmed: Applied[] | undefined; upstream: Applied[] | undefined; version: Version | undefined; server: { status: 'answered' } | { status: 'silent'; since: number } | { status: 'failed'; error: ApiError } };

type Source = { server: string; upstream: string | undefined; signedIn: boolean; held: Signal<Held | undefined>; timings: ReleaseTimings };

type Asking = { action: Action; opener: HTMLElement; rows?: Row[]; error?: string; busy: boolean };

type Ask = (action: Action, opener: HTMLElement) => void;

type Notified = { kind: 'warning' | 'error'; text: string };

const NO_ACTIONS = new Map<string, Action[]>();

const NOTHING: Held = { changes: [], ended: false, coming: { drafts: [], available: [], ended: true } };

export function Releases() {
  const server = useServer();
  const [session] = useDrivers([server]);
  const servers = useServers();
  const from = servers.status === 'ready' ? servers.data.find(({ id }) => id === server.upstream)?.name : undefined;
  if (!server.driver || !server.releases || !session) return <ErrorMessage error={new ApiError(404, `No screen for ${location.pathname}`)} />;
  if (session.state.status === 'loading') return <Frame server={server} />;
  if (session.state.status === 'error') return <Frame server={server} error={session.state.error} />;
  const user = session.state.user?.id;
  return <Page key={`${server.id}/${user ?? ''}`} server={server} from={from} timings={server.releases} driver={session.id} system={session.state.capabilities.name} user={user} />;
}

function Page({ server, from, timings, driver, system, user }: { server: Server; from: string | undefined; timings: ReleaseTimings; driver: string; system: string; user: string | undefined }) {
  const held = useSignal<Held | undefined>(undefined);
  const trouble = useSignal<ApiError | undefined>(undefined);
  const asking = useSignal<Asking | undefined>(undefined);
  const source = { server: server.id, upstream: server.upstream, signedIn: user !== undefined, held, timings };
  const delayOf = (reading: Reading) => ({ answered: timings.refreshInterval || undefined, silent: timings.retryInterval, failed: undefined })[reading.server.status];
  const { data, busy, now, seconds, refresh } = useRefreshing((previous, asked) => read(source, previous, asked), `${server.id}/${user ?? ''}`, delayOf);
  const standing = data?.branch.status === 'read' && held.value ? standingOf(summarise(held.value.changes, data.confirmed, held.value.ended)) : undefined;
  useEffect(() => {
    if (data) publish(server.id, standing);
  }, [data?.branch]);
  useEffect(() => {
    if (data) publish(server.id, standing, false);
  }, [standing === undefined, standing?.partial, standing?.awaiting]);
  useEffect(() => () => withdraw(server.id), []);
  const live = useRef(true);
  useEffect(
    () => () => {
      live.current = false;
    },
    [],
  );
  const tabled = data !== undefined && data.server.status !== 'failed';
  useEffect(() => {
    if (!tabled) asking.value = undefined;
  }, [tabled]);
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
  const coming = listed ? held.value?.coming : undefined;
  const arriving = coming ? arrive(coming, summary, data.upstream) : [];
  const rows = coming && !coming.ended ? arriving : [...arriving, ...summary.rows];
  const more = coming && !coming.ended ? true : summary.more;
  const actions = coming && user !== undefined ? actionsOf(arriving, coming, data.access) : NO_ACTIONS;
  const carried = async ({ target }: Action, wanted: () => boolean) => {
    const every = 'draft' in target ? undefined : sorted(await readEvery(listingOf(source), timings.pageSize, wanted));
    const { coming: current } = held.value ?? NOTHING;
    const found = carriedBy(arrive(every ? { ...every, proposal: current.proposal } : current, summary, data.upstream), target);
    if (found.length === 0) throw new ApiError(0, 'The changes could not be read');
    return found;
  };
  const ask: Ask = async (action, opener) => {
    const asked: Asking = { action, opener, busy: false };
    asking.value = asked;
    const answer = await carried(action, () => live.current && asking.value === asked).then(
      (found) => ({ rows: found }),
      (err) => ({ error: toApiError(err).message }),
    );
    if (asking.value === asked) asking.value = { ...asked, ...answer };
  };
  const dismiss = () => {
    if (asking.value?.error) refresh();
    asking.value = undefined;
  };
  const confirm = async () => {
    const asked = asking.value;
    if (!asked || asked.busy) return;
    const { error: _, ...sent } = asked;
    asking.value = { ...sent, busy: true };
    const refused = await acted(server.id, asked.action);
    const open = asking.value?.action === asked.action;
    if (refused !== undefined && open) asking.value = { ...sent, error: refused };
    if (refused !== undefined && !open) trouble.value = new ApiError(0, refused);
    if (refused !== undefined) return;
    if (open) asking.value = undefined;
    nudge();
    refresh();
  };
  const older = async () => {
    trouble.value = undefined;
    try {
      held.value = await readFurther(source, held.value ?? NOTHING);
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
            <Line branches={branches} />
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
        <Running levels={summary.server} version={version} />
        {silent ? <span class="pending">Not responding</span> : listed && <Pending summary={summary} />}
      </section>
      {branch.status === 'signed-out' && <SignedOut driver={driver} system={system} />}
      {branch.status === 'refused' && <Refused refusal={branch.refusal} />}
      {branch.status === 'error' && <ErrorMessage error={branch.error} />}
      {listed && rows.length === 0 && <Empty>No changes</Empty>}
      {listed && rows.length > 0 && <Changes rows={rows} more={more} known={confirmed !== undefined} now={now} user={user} from={from} actions={actions} onAsk={ask} onMore={older} />}
      {trouble.value && <ErrorMessage error={trouble.value} />}
      {branch.status === 'read' && branch.trouble && <ErrorMessage error={branch.trouble} />}
      {asking.value && (
        <Confirm
          verb={asking.value.action.verb}
          server={server.name}
          opener={asking.value.opener}
          ready={asking.value.rows !== undefined}
          busy={asking.value.busy}
          error={asking.value.error}
          onConfirm={confirm}
          onCancel={dismiss}
          line={
            <>
              <Line branches={branches} />
              <Running levels={summary.server} version={version} />
            </>
          }
          notes={asking.value.action.verb !== 'withdraw' && version?.status === 'error' && <VersionError server={server.name} />}
        >
          {asking.value.rows?.map((row) => (
            <Carried key={row.key} row={row} notices={asking.value?.action.verb === 'withdraw' ? [] : noticesOf(row, from)} />
          ))}
        </Confirm>
      )}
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

function Line({ branches }: { branches: Branches | undefined }) {
  return (
    <>
      <GitBranch size={14} aria-hidden="true" />
      {branches?.upstream && (
        <>
          <span>{branches.upstream}</span>
          <ArrowRight size={14} role="img" aria-label="to" />
        </>
      )}
      {branches && <span>{branches.branch}</span>}
    </>
  );
}

function Running({ levels, version }: { levels: Level[] | undefined; version: Version | undefined }) {
  return (
    <>
      {levels && <Levels levels={levels} />}
      {version?.range && (
        <span class="version">
          <Package size={11} aria-hidden="true" />
          <span class="sr-only">Package version </span>
          {version.range}
        </span>
      )}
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

function Changes({ rows, more, known, now, user, from, actions, onAsk, onMore }: { rows: Row[]; more: boolean; known: boolean; now: number; user: string | undefined; from: string | undefined; actions: Map<string, Action[]>; onAsk: Ask; onMore: () => Promise<void> }) {
  const { page, size, turn, resize } = useListing(PAGE_SIZE);
  const fetching = useSignal(false);
  const tinted = useSignal<string[]>([]);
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
              <ChangeRow key={row.key} row={row} known={known} now={now} user={user} from={from} actions={actions.get(row.key) ?? []} chosen={tinted.value.includes(row.key)} onAsk={onAsk} onTint={(keys) => (tinted.value = keys)} />
            ))}
          </tbody>
        </table>
      </div>
      <Paging paging={null} page={shown} size={size} total={rows.length} prev={shown > 1} next={!fetching.value && (shown < pages || more)} more={more} onPage={go} onSize={resize} />
    </>
  );
}

function ChangeRow({ row, known, now, user, from, actions, chosen, onAsk, onTint }: { row: Row; known: boolean; now: number; user: string | undefined; from: string | undefined; actions: Action[]; chosen: boolean; onAsk: Ask; onTint: (keys: string[]) => void }) {
  const { change, type, status, at } = row;
  const notices = noticesOf(row, from);
  const classes = [notices.length > 0 && 'warned', chosen && 'chosen'].filter(Boolean).join(' ');
  return (
    <>
      <tr class={classes || undefined}>
        <td class="change">
          <Named row={row} />
          {change.comment && <div class="detail comment">{change.comment}</div>}
          <Files row={row} known={known} />
        </td>
        <td class="type">{type}</td>
        <td class="author">
          {change.author.name}
          {change.approver && <div class="detail">Approved by {change.approver.name}</div>}
        </td>
        <td class="standing">
          {status && (known || isArriving(status)) && (
            <>
              <div class={status === 'DEPLOYED' || status === 'MERGED' ? 'settled' : undefined}>
                {STATUS_LABELS[status]}
                {status === 'PARTIAL' && <span class="unapplied" aria-hidden="true" />}
              </div>
              <When row={row} at={at} now={now} user={user} />
            </>
          )}
        </td>
        <td class="acts">
          {actions.map((action) => (
            <ActButton key={action.verb} action={action} onAsk={onAsk} onTint={onTint} />
          ))}
        </td>
      </tr>
      {notices.length > 0 && (
        <tr class={chosen ? 'notices chosen' : 'notices'}>
          <td colSpan={5}>
            <Notices notices={notices} />
          </td>
        </tr>
      )}
    </>
  );
}

function ActButton({ action, onAsk, onTint }: { action: Action; onAsk: Ask; onTint: (keys: string[]) => void }) {
  const { label, Icon } = VERBS[action.verb];
  const tint = () => onTint(action.carries);
  const clear = () => onTint([]);
  const open = (opener: HTMLElement) => {
    clear();
    onAsk(action, opener);
  };
  return (
    <button type="button" class="btn btn-sm btn-primary" onClick={(event) => open(event.currentTarget)} onMouseEnter={tint} onMouseLeave={clear} onFocus={(event) => event.currentTarget.matches(':focus-visible') && tint()} onBlur={clear}>
      <Icon size={14} aria-hidden="true" />
      {label}
    </button>
  );
}

function Carried({ row, notices }: { row: Row; notices: Notified[] }) {
  return (
    <li>
      <div class="change">
        <Named row={row} />
        <Files row={row} known={false} />
      </div>
      <span class="type">{row.type}</span>
      <span class="author">{row.change.author.name}</span>
      <Notices notices={notices} />
    </li>
  );
}

function Named({ row: { change, levels } }: { row: Row }) {
  return (
    <>
      <Title title={change.title} link={change.link} />
      <Levels levels={levels} />
    </>
  );
}

function Files({ row: { migrations, status }, known }: { row: Row; known: boolean }) {
  if (migrations.length === 0) return null;
  return (
    <ul class="files">
      {migrations.map(({ namespace, level, name, link, applied }) => (
        <li key={`${namespace}/${level}`}>
          <MigrationFile migration={{ name, url: link ?? null }} />
          {known && status === 'PARTIAL' && !applied && <span class="unapplied" role="img" aria-label="Not applied" />}
        </li>
      ))}
    </ul>
  );
}

function Notices({ notices }: { notices: Notified[] }) {
  return (
    <>
      {notices.map(({ kind, text }) => (
        <Notice key={text} kind={kind}>
          {text}
        </Notice>
      ))}
    </>
  );
}

function noticesOf(row: Row, from: string | undefined): Notified[] {
  return row.warned && from ? [{ kind: 'warning', text: `This change includes migrations not yet deployed to ${from}` }] : [];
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

function When({ row: { change, status, proposer }, at, now, user }: { row: Row; at: string; now: number; user: string | undefined }) {
  const released = change.release && `Released by ${change.release.proposer.name}, approved by ${change.release.approver.name}`;
  const lead = status && isArriving(status) ? leadOf(status, proposer && proposer.id === user ? 'you' : proposer?.name) : released;
  const apart = status === 'DEPLOYED';
  return (
    <>
      {lead && apart && <div class="detail">{lead}</div>}
      <div class="detail">
        {lead && !apart && `${lead} `}
        <span class="when">
          <time dateTime={at}>{formatAgo(at, now)}</time>
          {' · '}
          {formatDateTime(at)}
        </span>
      </div>
    </>
  );
}

function leadOf(status: Row['status'], proposer: string | undefined) {
  if (status === 'DRAFT') return 'Prepared';
  if (status !== 'PROPOSED') return 'Merged';
  return proposer ? `Proposed by ${proposer}` : 'Proposed';
}

async function read(source: Source, previous: Reading | undefined, asked: boolean): Promise<Reading> {
  const answer = await readServer(source.server, source.timings.retryInterval);
  if (answer.status === 'answered') return { ...(await readDriver(source)), confirmed: answer.applied, version: answer.version.status === 'error' ? { ...answer.version, range: previous?.version?.range } : answer.version, server: { status: 'answered' } };
  const kept = previous && previous.branch.status !== 'unread' ? previous : undefined;
  if (answer.status === 'failed') return { branches: kept?.branches, branch: kept?.branch ?? { status: 'unread' }, access: kept?.access ?? [], confirmed: kept?.confirmed, upstream: kept?.upstream, version: kept?.version, server: answer };
  const since = !asked && previous?.server.status === 'silent' ? previous.server.since : Date.now();
  if (Date.now() - since >= source.timings.retryTimeout) return { branches: kept?.branches, branch: kept?.branch ?? { status: 'unread' }, access: kept?.access ?? [], confirmed: kept?.confirmed, upstream: kept?.upstream, version: kept?.version, server: { status: 'failed', error: answer.error } };
  return { ...(kept ?? { ...(await readDriver(source)), confirmed: answer.applied, version: undefined }), server: { status: 'silent', since } };
}

async function readDriver(source: Source) {
  const { server, signedIn, held, timings } = source;
  const [branches, branch, upstream, access] = await Promise.all([readBranches(server), readBranch(source, signedIn, held, timings.pageSize), readUpstream(source), signedIn ? getAccess(server).catch(() => []) : []]);
  return { branches, branch, upstream, access };
}

async function readUpstream({ upstream, timings }: Source) {
  if (upstream === undefined) return undefined;
  const answer = await readApplied(upstream, timings.retryInterval);
  return answer.status === 'answered' ? answer.applied : undefined;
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

async function readBranch(source: Source, signedIn: boolean, held: Signal<Held | undefined>, size: number): Promise<Branch> {
  const { server } = source;
  try {
    if (!signedIn && !(await getAccess(server)).includes('READ_CHANGES')) return unread(held, { status: 'signed-out' });
    const before = held.value;
    const [present, coming] = await Promise.all([before?.changes.length ? readNewer(server, size, before) : readOlder(server, size, NOTHING), readComing(source, before?.coming).catch(toApiError)]);
    const failed = coming instanceof ApiError;
    held.value = { ...present, coming: failed ? (before?.coming ?? NOTHING.coming) : coming };
    return failed ? { status: 'read', trouble: coming } : { status: 'read' };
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
    if (met >= 0) return { ...held, changes: [...arrived, ...held.changes] };
    if (items.length < size) return { ...held, changes: arrived, ended: true };
  }
}

async function readOlder(server: string, size: number, held: Held): Promise<Held> {
  for (let number = Math.floor(held.changes.length / size) + 1; ; number++) {
    const items = await readPage(server, number, size);
    const older = unheld(held.changes, items);
    const ended = items.length < size;
    if (older.length > 0 || ended) return { ...held, changes: [...held.changes, ...older], ended };
  }
}

async function readFurther(source: Source, held: Held): Promise<Held> {
  const { server, timings } = source;
  if (held.coming.ended) return readOlder(server, timings.pageSize, held);
  const { drafts, available, proposal } = held.coming;
  const further = await readListed(listingOf(source), timings.pageSize, Math.floor((drafts.length + available.length) / timings.pageSize) + 1, [...drafts, ...available]);
  return { ...held, coming: { ...sorted(further.items), proposal, ended: further.ended } };
}

async function acted(server: string, { verb, target }: Action) {
  try {
    const answer = await act(server, verb, target);
    return answer.ok ? undefined : answer.refusal.message;
  } catch (err) {
    return toApiError(err).message;
  }
}

async function readEvery(list: (page: number) => Promise<Listed<{ items: (Draft | Change)[] }>>, size: number, wanted: () => boolean) {
  const items: (Draft | Change)[] = [];
  for (let number = 1; wanted(); number++) {
    const answer = await list(number);
    if (!answer.ok) throw new RefusedError(answer.refusal);
    const fresh = unheld(items, answer.value.items);
    items.push(...fresh);
    if (fresh.length === 0 || answer.value.items.length < size) break;
  }
  return items;
}

async function readComing(source: Source, before: Coming | undefined): Promise<Coming> {
  const { server, upstream, timings } = source;
  const count = (before?.drafts.length ?? 0) + (before?.available.length ?? 0);
  const pages = before?.ended ? Math.floor(count / timings.pageSize) + 1 : Math.max(1, Math.ceil(count / timings.pageSize));
  const [proposal, { items, ended }] = await Promise.all([upstream === undefined ? undefined : readProposal(server), readListed(listingOf(source), timings.pageSize, 1, [], pages)]);
  return { ...sorted(items), proposal, ended };
}

async function readProposal(server: string) {
  const answer = await getProposal(server);
  return answer.ok ? answer.value.proposal : undefined;
}

function listingOf({ server, upstream, timings }: Source): (page: number) => Promise<Listed<{ items: (Draft | Change)[] }>> {
  return (page) => (upstream === undefined ? getDrafts(server, page, timings.pageSize) : getAvailable(server, page, timings.pageSize));
}

async function readListed(list: (page: number) => Promise<Listed<{ items: (Draft | Change)[] }>>, size: number, first: number, held: (Draft | Change)[], last = first) {
  const items = [...held];
  for (let number = first; number <= last; number++) {
    const answer = await list(number);
    if (!answer.ok && number > 1) throw new RefusedError(answer.refusal);
    if (!answer.ok) return { items: [], ended: true };
    items.push(...unheld(items, answer.value.items));
    if (answer.value.items.length < size) return { items, ended: true };
  }
  return { items, ended: false };
}

function sorted(items: (Draft | Change)[]) {
  return { drafts: items.filter((item): item is Draft => 'preparedAt' in item), available: items.filter((item): item is Change => !('preparedAt' in item)) };
}

function unheld<Item extends { id: string }>(held: Item[], items: Item[]) {
  const known = new Set(held.map(({ id }) => id));
  return items.filter(({ id }) => !known.has(id));
}
