import { type Signal, useSignal } from '@preact/signals';
import type { ComponentChildren } from 'preact';
import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { ArrowUp, Check, CircleAlert, LogIn, Server as ServerIcon, TriangleAlert } from 'lucide-preact';

import { ApiError } from '../../api/http';
import type { Answer as Listed } from '../../api/drivers';
import { getUser } from '../../api/drivers';
import { type Access, type Branches, type Change, type Draft, MalformedError, type Paged, type Refusal, UnansweredError, act, getAccess, getApplied, getAvailable, getBranches, getChanges, getDrafts, getProposal, getUnlinked, getVersions } from '../../api/releases';
import { Paging } from '../../components/Paging';
import { Refresh } from '../../components/Refresh';
import { Empty, ErrorMessage, Loading } from '../../components/Status';
import { Trail } from '../../components/Trail';
import { Moment } from '../../components/Time';
import { plural } from '../../format';
import { toApiError } from '../../hooks';
import { useListing } from '../../listing';
import { nudge, publish, withdraw } from '../../markers';
import { type Versions, mergeVersions, readPackageVersions, unreadVersions } from '../../packageVersions';
import { noteApplied, useServers } from '../../model';
import { useRefreshing } from '../../refreshing';
import { type Applied, type Arriving, type Packages, type Row, CURRENCY_LABELS, STATUS_LABELS, type Summary, type Unlinked, arrive, isArriving, standingOf, summarise } from '../../releases';
import { useServer } from '../../server';
import { requestSignIn, setUser, useDrivers } from '../../session';
import { lowestVersion, versionRange } from '../../versions';
import { SIGN_IN_TEXT } from '../../signInText';
import type { ReleaseTimings, Server } from '../../types';
import { type Action, type Verb, actionsOf, carriedBy } from './actions';
import { BranchLine, ChangeFiles, ChangeHeading, ChangeNotices, Levels, PackageVersion, UnlinkedRelease, noticesOf } from './Change';
import { Confirm, VERBS } from './Confirm';
import { VersionError } from './VersionError';

const PAGE_SIZE = 5;
const VERSIONS_AT_ONCE = 4;
const LISTING_PAGES_MAX = 100;
const WEB_ADDRESS = /^https?:\/\//i;
const RESTARTING = [0, 502, 503, 504];
const UNSEEN = ['NOT_SIGNED_IN', 'NOT_PERMITTED'];

type Coming = Arriving & { ended: boolean; unlinked?: Unlinked };

type Held = { changes: Change[]; ended: boolean; coming: Coming; versions: Versions };

type Failure = { error: ApiError; since: number; ended: boolean };

type Branch = { status: 'unread' } | { status: 'read'; trouble?: ApiError; failure?: Failure } | { status: 'signed-out' } | { status: 'refused'; refusal: Refusal } | { status: 'error'; error: ApiError };

type Version = { status: 'read' | 'error' | 'unversioned'; range: string | undefined; lowest: string | undefined };

type Silent = { status: 'silent'; error: ApiError; applied?: Applied[] };

type Answer = { status: 'answered'; applied: Applied[]; version: Version } | Silent;

type Reading = { branches: Branches | undefined; branch: Branch; access: Access[]; confirmed: Applied[] | undefined; upstream: Applied[] | undefined; upstreamVersion: Version | undefined; version: Version | undefined; server: { status: 'answered'; at: number } | { status: 'silent'; since: number; error: ApiError } | { status: 'failed'; error: ApiError } };

type Source = { server: string; driver: string; upstream: string | undefined; signedIn: boolean; held: Signal<Held | undefined>; asking: Set<string>; moved: { count: number }; timings: ReleaseTimings };

type Asking = { action: Action; opener: HTMLElement; listed?: Listing; versions: Versions; error?: string; busy: boolean; spent?: boolean };

type Tint = { key: string; verb: Verb; carries: string[] };

type Listing = { coming: Arriving; summary: Summary; upstream: Applied[] | undefined };

type Ask = (action: Action, opener: HTMLElement) => void;

const NO_ACTIONS = new Map<string, Action[]>();

const NOTHING: Held = { changes: [], ended: false, coming: { drafts: [], available: [], ended: true }, versions: new Map() };
const UNREAD: Version = { status: 'error', range: undefined, lowest: undefined };

export function Releases() {
  const server = useServer();
  const [session] = useDrivers([server], server.id);
  const servers = useServers();
  const upstream = servers.status === 'ready' ? servers.data.find(({ id }) => id === server.upstream) : undefined;
  const from = upstream?.environment;
  const pipeline = servers.status === 'ready' ? firstOf(server, servers.data) : undefined;
  const first = pipeline?.environment;
  if (!server.driver || !server.releases || !session) return <ErrorMessage error={new ApiError(404, `No screen for ${location.pathname}`)} />;
  if (session.state.status === 'loading') return <Frame server={server} />;
  if (session.state.status === 'error') return <Frame server={server} error={session.state.error} />;
  const user = session.state.user?.id;
  return <Page key={`${server.id}/${user ?? ''}`} server={server} from={from} first={first} timings={server.releases} driver={session.id} system={session.state.capabilities.name} user={user} />;
}

function Page({ server, from, first, timings, driver, system, user }: { server: Server; from: string | undefined; first: string | undefined; timings: ReleaseTimings; driver: string; system: string; user: string | undefined }) {
  const held = useSignal<Held | undefined>(undefined);
  const trouble = useSignal<ApiError | undefined>(undefined);
  const asked = useSignal<Asking | undefined>(undefined);
  const settling = useSignal(false);
  const asking = useRef(new Set<string>()).current;
  const moved = useRef({ count: 0 }).current;
  const source = { server: server.id, driver, upstream: server.upstream, signedIn: user !== undefined, held, asking, moved, timings };
  const packagesOf = (running: Version | undefined): Packages | undefined => (held.value ? { versions: held.value.versions, running: running?.lowest } : undefined);
  const delayOf = (reading: Reading) => ({ answered: retrying(reading.branch) ? timings.retryInterval : timings.refreshInterval || undefined, silent: timings.retryInterval, failed: undefined })[reading.server.status];
  const { data, busy, now, seconds, refresh } = useRefreshing((previous, asked, wanted) => read(source, previous, asked, wanted), `${server.id}/${user ?? ''}`, delayOf);
  const standing = data?.branch.status === 'read' && held.value ? standingOf(summarise(held.value.changes, data.confirmed, held.value.ended, packagesOf(data.version))) : undefined;
  const stale = data && failureOf(data.branch);
  const unanswered = data === undefined ? undefined : data.server.status !== 'answered' ? data.server.status : stale ? (stale.ended ? 'failed' : 'silent') : undefined;
  const unlinked = data?.branch.status === 'read' ? held.value?.coming.unlinked : undefined;
  useEffect(() => {
    if (data) publish(server.id, standing, true, unanswered, unlinked !== undefined);
  }, [data?.branch]);
  useEffect(() => {
    if (data) publish(server.id, standing, false, unanswered, unlinked !== undefined);
  }, [standing === undefined, standing?.partial, standing?.awaiting, unanswered, unlinked !== undefined]);
  useEffect(() => () => withdraw(server.id), []);
  const live = useRef(true);
  useEffect(
    () => () => {
      live.current = false;
    },
    [],
  );
  useEffect(() => {
    if (!busy) settling.value = false;
  }, [busy]);
  const tabled = data !== undefined && data.server.status === 'answered' && failureOf(data.branch) === undefined;
  useEffect(() => {
    if (!tabled) asked.value = undefined;
  }, [tabled]);
  if (!data) return <Frame server={server} />;
  const { branches, branch, confirmed, version, upstreamVersion } = data;
  const waiting = data.server.status === 'silent' ? data.server : undefined;
  const silent = waiting !== undefined;
  const failed = data.server.status === 'failed' ? data.server : undefined;
  const troubled = silent || data.version?.status === 'error';
  const unversioned = !failed && data.version?.status === 'unversioned';
  const failure = failureOf(branch);
  const button = <Refresh busy={busy} seconds={seconds} onClick={refresh} />;
  const listed = branch.status === 'read' && held.value !== undefined;
  const summary = summarise(listed ? (held.value?.changes ?? []) : [], confirmed, !listed || Boolean(held.value?.ended), packagesOf(version));
  const coming = listed ? held.value?.coming : undefined;
  const arriving = coming ? arrive(coming, summary, data.upstream, packagesOf(upstreamVersion)) : [];
  const unread = [...(upstreamVersion?.status === 'error' && from ? [from] : []), ...(version?.status === 'error' && !failed ? [server.environment] : [])];
  const rows = coming && !coming.ended ? arriving : [...arriving, ...summary.rows];
  const more = coming && !coming.ended ? true : summary.more;
  const actions = coming && user !== undefined ? actionsOf(arriving, coming, data.access, user) : NO_ACTIONS;
  const packagesFor = (versions: Versions): Packages => ({ versions: mergeVersions(held.value?.versions ?? NOTHING.versions, versions), running: upstreamVersion?.lowest });
  const rowsOf = ({ action, listed, versions }: Asking) => listed && carriedBy(arrive(listed.coming, listed.summary, listed.upstream, packagesFor(versions)), action.target);
  const carried = async ({ target }: Action, wanted: () => boolean): Promise<Listing> => {
    const every = 'draft' in target ? undefined : sorted(await readEvery(listingOf(source), wanted));
    const { coming: current } = held.value ?? NOTHING;
    const listed = { coming: every ? { ...every, proposal: current.proposal } : current, summary, upstream: data.upstream };
    if (carriedBy(arrive(listed.coming, listed.summary, listed.upstream), target).length === 0) throw new ApiError(0, 'The changes could not be read');
    return listed;
  };
  const ask: Ask = async (chosen, opener) => {
    const action = { ...chosen };
    const open = () => (live.current && asked.value?.action === action ? asked.value : undefined);
    asked.value = { action, opener, versions: NOTHING.versions, busy: false };
    const answer = await carried(action, () => open() !== undefined).then(
      (listed) => ({ listed }),
      (err) => ({ error: toApiError(err).message }),
    );
    const current = open();
    if (!current) return;
    asked.value = { ...current, ...answer };
    if (!('listed' in answer) || 'draft' in action.target) return;
    const wanted = unreadVersions(
      (rowsOf({ ...current, ...answer }) ?? []).map(({ change }) => change.id),
      held.value?.versions ?? NOTHING.versions,
    ).filter((id) => !asking.has(id));
    for (let first = 0; first < wanted.length && open(); first += VERSIONS_AT_ONCE) {
      await readPackageVersions(server.id, wanted.slice(first, first + VERSIONS_AT_ONCE), NOTHING.versions, timings.retryInterval, (id, version) => {
        const shown = open();
        if (shown) asked.value = { ...shown, versions: mergeVersions(shown.versions, new Map([[id, version]])) };
      });
    }
  };
  const dismiss = () => {
    const mistaken = asked.value?.error !== undefined;
    asked.value = undefined;
    if (!mistaken) return;
    moved.count += 1;
    nudge();
    refresh();
  };
  const confirm = async () => {
    const before = asked.value;
    if (!before || before.busy) return;
    const { error: _, ...sent } = before;
    asked.value = { ...sent, busy: true };
    const failure = await acted(server.id, before.action);
    moved.count += 1;
    const current = asked.value?.action === before.action ? asked.value : undefined;
    if (failure && current) asked.value = { ...current, error: failure.message, busy: false, spent: failure.unanswered };
    if (failure && !current) trouble.value = new ApiError(0, failure.message);
    if (failure) return;
    if (current && held.value) held.value = { ...held.value, versions: mergeVersions(held.value.versions, current.versions) };
    if (current) asked.value = undefined;
    settling.value = true;
    nudge();
    refresh();
  };
  const dialogue = asked.value;
  const listing = dialogue && rowsOf(dialogue);
  const older = async () => {
    trouble.value = undefined;
    const before = moved.count;
    try {
      const further = await readFurther(source, held.value ?? NOTHING);
      if (moved.count !== before) return;
      held.value = { ...further, versions: held.value?.versions ?? further.versions };
      readVersions(source);
    } catch (err) {
      trouble.value = toApiError(err);
    }
  };
  return (
    <>
      <Trail server={server} page="Releases" />
      <header class="page-header">
        <div>
          <h1>Releases</h1>
        </div>
        <div class="aside">{button}</div>
        <VersionError servers={unread} />
      </header>
      <section class={failed || unversioned ? 'server-bar failed' : troubled ? 'server-bar troubled' : 'server-bar'} aria-label="Server">
        <ServerIcon size={14} aria-hidden="true" />
        <span class="who">{server.environment}</span>
        {!failed && !unversioned && summary.server && <Levels levels={summary.server} />}
        {!failed && !unversioned && version?.range && <PackageVersion version={version.range} />}
        {failed ? (
          <span class="pending" role="alert">
            <CircleAlert size={14} aria-hidden="true" />
            {errorOf(failed.error)}
          </span>
        ) : waiting ? (
          <span class="pending silent">
            <TriangleAlert size={14} aria-hidden="true" />
            {troubleOf(waiting.error)}
          </span>
        ) : unversioned ? (
          <span class="pending" role="alert">
            <CircleAlert size={14} aria-hidden="true" />
            No package version
          </span>
        ) : listed && <Pending summary={summary} />}
      </section>
      <p class={failure ? (failure.ended ? 'branches failed' : 'branches troubled') : 'branches'}>
        <BranchLine branches={branches} />
        {listed && <Levels levels={summary.branch} />}
        {listed && summary.version !== undefined && <PackageVersion version={summary.version} />}
        {failure && (
          <span class="pending" role={failure.ended ? 'alert' : undefined}>
            {failure.ended ? <CircleAlert size={14} aria-hidden="true" /> : <TriangleAlert size={14} aria-hidden="true" />}
            {errorOf(failure.error)}
          </span>
        )}
      </p>
      {branch.status === 'signed-out' && <SignedOut driver={driver} system={system} />}
      {branch.status === 'refused' && <Refused refusal={branch.refusal} />}
      {branch.status === 'error' && <ErrorMessage error={branch.error} />}
      {listed && rows.length === 0 && <Empty>No changes</Empty>}
      {listed && rows.length > 0 && unlinked && (
        <section class="unlinked-bar" aria-label="Release warning">
          <TriangleAlert size={14} aria-hidden="true" />
          <p>
            <UnlinkedRelease release={unlinked} branch={branches?.branch} />
          </p>
        </section>
      )}
      {listed && rows.length > 0 && <Changes rows={rows} more={more} known={confirmed !== undefined && !unversioned} standing={!unversioned} now={now} user={user} from={from} first={first} actions={actions} settling={settling.value || !tabled} onAsk={ask} onMore={older} />}
      {trouble.value && <ErrorMessage error={trouble.value} />}
      {branch.status === 'read' && branch.trouble && <ErrorMessage error={branch.trouble} />}
      {dialogue && (
        <Confirm
          face={dialogue.action.face}
          server={server.environment}
          opener={dialogue.opener}
          ready={listing !== undefined}
          busy={dialogue.busy}
          spent={dialogue.spent === true}
          error={dialogue.error}
          onConfirm={confirm}
          onCancel={dismiss}
          line={
            <>
              <BranchLine branches={branches} />
              {!unversioned && summary.server && <Levels levels={summary.server} />}
              {!unversioned && version?.range && <PackageVersion version={version.range} />}
            </>
          }
          notes={dialogue.action.verb !== 'withdraw' && <VersionError servers={unread} />}
        >
          {listing?.map((row) => (
            <Carried key={row.key} row={row} from={dialogue.action.verb === 'withdraw' ? undefined : from} noted={dialogue.action.verb !== 'withdraw'} />
          ))}
        </Confirm>
      )}
    </>
  );
}

function Frame({ server, error, aside }: { server: Server; error?: ApiError; aside?: ComponentChildren }) {
  return (
    <>
      <Trail server={server} page="Releases" />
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

function Changes({ rows, more, known, standing, now, user, from, first, actions, settling, onAsk, onMore }: { rows: Row[]; more: boolean; known: boolean; standing: boolean; now: number; user: string | undefined; from: string | undefined; first: string | undefined; actions: Map<string, Action[]>; settling: boolean; onAsk: Ask; onMore: () => Promise<void> }) {
  const { page, size, turn, resize } = useListing(PAGE_SIZE);
  const fetching = useSignal(false);
  const tinted = useSignal<Tint | undefined>(undefined);
  const untint = (key: string, verb: Verb) => {
    if (tinted.value?.key === key && tinted.value.verb === verb) tinted.value = undefined;
  };
  const pages = Math.max(1, Math.ceil(rows.length / size));
  const shown = Math.min(page, pages);
  const mounted = useRef(true);
  useEffect(
    () => () => {
      mounted.current = false;
    },
    [],
  );
  const go = async (to: number) => {
    if (to > pages && more) {
      fetching.value = true;
      await onMore();
      fetching.value = false;
    }
    if (mounted.current) turn(to);
  };
  const filled = useRef(-1);
  useEffect(() => {
    if (!more || fetching.value || rows.length >= shown * size || filled.current === rows.length) return;
    filled.current = rows.length;
    fetching.value = true;
    void onMore().finally(() => {
      fetching.value = false;
    });
  }, [more, rows.length, shown, size]);
  return (
    <>
      <div class="panel scrolls">
        <table class={`index releases${standing ? '' : ' plain'}`}>
          <thead>
            <tr>
              <th>Change</th>
              <th>Author</th>
              {standing && <th>Status</th>}
            </tr>
          </thead>
          <tbody>
            {rows.slice((shown - 1) * size, shown * size).map((row) => (
              <ChangeRow key={row.key} row={row} known={known} standing={standing} now={now} user={user} from={from} first={first} actions={actions.get(row.key) ?? []} settling={settling} chosen={tinted.value?.carries.includes(row.key) === true} onAsk={onAsk} onTint={(verb, carries) => (tinted.value = { key: row.key, verb, carries })} onUntint={(verb) => untint(row.key, verb)} />
            ))}
          </tbody>
        </table>
      </div>
      <Paging paging={null} page={shown} size={size} total={rows.length} prev={shown > 1} next={!fetching.value && (shown < pages || more)} more={more} onPage={go} onSize={resize} />
    </>
  );
}

function ChangeRow({ row, known, standing, now, user, from, first, actions, settling, chosen, onAsk, onTint, onUntint }: { row: Row; known: boolean; standing: boolean; now: number; user: string | undefined; from: string | undefined; first: string | undefined; actions: Action[]; settling: boolean; chosen: boolean; onAsk: Ask; onTint: (verb: Verb, carries: string[]) => void; onUntint: (verb: Verb) => void }) {
  const { change, status, at, currency } = row;
  const mark = currency && currency !== 'CURRENT' && (
    <div class="currency">
      <span class={`badge badge-sm badge-soft ${currency === 'BEHIND' ? 'badge-warning' : 'badge-error'}`}>{CURRENCY_LABELS[currency]}</span>
    </div>
  );
  const warned = noticesOf(row, from).length > 0;
  const classes = [warned && 'warned', chosen && 'chosen'].filter(Boolean).join(' ');
  const acts = actions.length > 0 && (
    <div class="acts">
      {actions.map((action) => (
        <ActButton key={action.verb} action={action} disabled={settling} onAsk={onAsk} onTint={onTint} onUntint={onUntint} />
      ))}
    </div>
  );
  return (
    <>
      <tr class={classes || undefined}>
        <td class="change">
          <ChangeHeading row={row} />
          {change.comment && <div class="detail comment">{change.comment}</div>}
          <ChangeFiles row={row} known={known} />
        </td>
        <td class="author">
          <div class="who">{change.author.name}</div>
          {change.approver && (
            <div class="detail step">
              <span class="lead">{first ? `Approved on ${first} by ${change.approver.name}` : `Approved by ${change.approver.name}`}</span>
              {change.approvedAt && ' '}
              {change.approvedAt && <Moment iso={change.approvedAt} now={now} />}
            </div>
          )}
          {!standing && mark}
          {!standing && acts}
        </td>
        {standing && (
          <td class="standing">
            {status && (known || isArriving(status)) && (
              <>
                <div>
                  {STATUS_LABELS[status]}
                  {status === 'PARTIAL' && <span class="unapplied" aria-hidden="true" />}
                </div>
                {mark}
                <When row={row} at={at} now={now} user={user} />
              </>
            )}
            {acts}
          </td>
        )}
      </tr>
      {warned && (
        <tr class={chosen ? 'notices chosen' : 'notices'}>
          <td colSpan={standing ? 3 : 2}>
            <ChangeNotices row={row} from={from} />
          </td>
        </tr>
      )}
    </>
  );
}

function ActButton({ action, disabled, onAsk, onTint, onUntint }: { action: Action; disabled: boolean; onAsk: Ask; onTint: (verb: Verb, carries: string[]) => void; onUntint: (verb: Verb) => void }) {
  const { label, Icon } = VERBS[action.face];
  const tint = () => onTint(action.verb, action.carries);
  const clear = () => onUntint(action.verb);
  const left = useRef(clear);
  left.current = clear;
  useLayoutEffect(() => () => left.current(), []);
  const open = (opener: HTMLElement) => {
    clear();
    onAsk(action, opener);
  };
  return (
    <button type="button" class="btn btn-sm btn-primary" disabled={disabled} onClick={(event) => open(event.currentTarget)} onMouseEnter={tint} onMouseLeave={clear} onFocus={(event) => event.currentTarget.matches(':focus-visible') && tint()} onBlur={clear}>
      <Icon size={14} aria-hidden="true" />
      {label}
    </button>
  );
}

function Carried({ row, from, noted }: { row: Row; from: string | undefined; noted: boolean }) {
  return (
    <li>
      <div class="change">
        <ChangeHeading row={row} />
        <ChangeFiles row={row} known={false} />
      </div>
      {noted && <ChangeNotices row={row} from={from} />}
    </li>
  );
}

function When({ row: { change, status, proposer, approvals, migrations, merged }, at, now, user }: { row: Row; at: string; now: number; user: string | undefined }) {
  const arriving = status !== undefined && isArriving(status);
  const applied = status === 'DEPLOYED' && migrations.length > 0;
  const release = arriving || !merged ? undefined : change.release;
  if (release && merged) {
    return (
      <>
        <Step lead={`Proposed by ${release.proposer.name}`} at={release.proposedAt} now={now} />
        {release.approvals.map(({ approver, approvedAt }) => (
          <Step key={approver.id} lead={`Approved by ${approver.name}`} at={approvedAt} now={now} />
        ))}
        <Step lead={`Merged by ${release.merger.name}`} at={merged} now={now} />
        {applied && <Step lead="Deployed" at={at} now={now} />}
      </>
    );
  }
  if (arriving && status !== 'DRAFT' && status !== 'PROPOSED' && status !== 'APPROVED') return null;
  const named = (who: { id: string; name: string } | undefined) => (who && who.id === user ? 'you' : who?.name);
  const lead = arriving ? leadOf(status, named(proposer)) : status === 'DEPLOYED' && !applied ? 'Merged' : undefined;
  return (
    <>
      <Step lead={lead} at={at} now={now} />
      {arriving && approvals?.map(({ approver, approvedAt }) => <Step key={approver.id} lead={`Approved by ${named(approver)}`} at={approvedAt} now={now} />)}
    </>
  );
}

function Step({ lead, at, now }: { lead: string | undefined; at: string; now: number }) {
  return (
    <div class="detail step">
      {lead && <span class="lead">{lead}</span>}
      {lead && ' '}
      <Moment iso={at} now={now} />
    </div>
  );
}

function firstOf(server: Server, servers: Server[]): Server | undefined {
  const upstream = servers.find(({ id }) => id === server.upstream);
  return upstream ? firstOf(upstream, servers) : server;
}

function leadOf(status: Row['status'], proposer: string | undefined) {
  if (status === 'DRAFT') return 'Prepared';
  return proposer ? `Proposed by ${proposer}` : 'Proposed';
}

async function read(source: Source, previous: Reading | undefined, asked: boolean, wanted: () => boolean): Promise<Reading> {
  const { refreshInterval } = source.timings;
  const fresh = previous?.server.status === 'answered' && (!refreshInterval || Date.now() - previous.server.at < refreshInterval);
  if (!asked && fresh && retrying(previous.branch)) return { ...previous, ...(await readDriver(source, previous, asked, wanted)) };
  const answer = await readServer(source.server, source.timings.retryInterval);
  if (answer.status === 'answered') noteApplied(source.server, answer.applied);
  if (answer.status === 'answered') return { ...(await readDriver(source, previous, asked, wanted)), confirmed: answer.applied, version: answer.version.status === 'error' ? { ...answer.version, range: previous?.version?.range, lowest: previous?.version?.lowest } : answer.version, server: { status: 'answered', at: Date.now() } };
  if (previous?.server.status === 'failed') return { ...previous, server: { status: 'failed', error: answer.error } };
  const kept = previous && previous.branch.status !== 'unread' ? previous : undefined;
  const since = !asked && previous?.server.status === 'silent' ? previous.server.since : Date.now();
  if (Date.now() - since >= source.timings.retryTimeout) return { branches: kept?.branches, branch: kept?.branch ?? { status: 'unread' }, access: kept?.access ?? [], confirmed: kept?.confirmed, upstream: kept?.upstream, upstreamVersion: kept?.upstreamVersion, version: kept?.version, server: { status: 'failed', error: answer.error } };
  const again = kept && (asked ? failureOf(kept.branch) !== undefined : retrying(kept.branch));
  const driven = kept && !again ? kept : await readDriver(source, previous, asked, wanted);
  return { ...(kept ?? { confirmed: answer.applied, version: undefined }), ...driven, server: { status: 'silent', since, error: answer.error } };
}

async function readDriver(source: Source, previous: Reading | undefined, asked: boolean, wanted: () => boolean) {
  const { server, driver, signedIn, timings } = source;
  const [branches, branch, upstream, access, user] = await Promise.all([readBranches(server), readBranch(source, signedIn, timings.pageSize, wanted, { before: failureOf(previous?.branch), asked }), readUpstream(source), signedIn ? getAccess(server).catch(() => previous?.access ?? []) : [], signedIn ? getUser(driver).catch(() => undefined) : undefined]);
  if (user === null && wanted()) setUser(driver, null);
  return { branches, branch, upstream: upstream.applied, upstreamVersion: upstream.version, access };
}

async function readUpstream({ upstream, timings }: Source): Promise<{ applied: Applied[] | undefined; version: Version | undefined }> {
  if (upstream === undefined) return { applied: undefined, version: undefined };
  const [answer, version] = await Promise.all([readApplied(upstream, timings.retryInterval), readVersion(upstream, timings.retryInterval)]);
  return { applied: answer.status === 'answered' ? answer.applied : undefined, version: version?.status === 'silent' ? UNREAD : version };
}

async function readServer(server: string, timeout: number): Promise<Answer> {
  const [applied, version] = await Promise.all([readApplied(server, timeout), readVersion(server, timeout)]);
  if (applied.status !== 'answered') return applied;
  if (version.status === 'silent') return { ...version, applied: applied.applied };
  return { ...applied, version };
}

async function readApplied(server: string, timeout: number): Promise<{ status: 'answered'; applied: Applied[] } | Silent> {
  try {
    return { status: 'answered', applied: await getApplied(server, timeout) };
  } catch (err) {
    return { status: 'silent', error: toApiError(err) };
  }
}

async function readVersion(server: string, timeout: number): Promise<Version | Silent> {
  try {
    const versions = (await getVersions(server, timeout)) ?? [];
    return { status: versions.includes(null) ? 'unversioned' : 'read', range: versionRange(versions), lowest: lowestVersion(versions) };
  } catch (err) {
    const error = toApiError(err);
    return isSilence(error) ? { status: 'silent', error } : UNREAD;
  }
}

function failureOf(branch: Branch | undefined) {
  return branch?.status === 'read' ? branch.failure : undefined;
}

function retrying(branch: Branch) {
  const failure = failureOf(branch);
  return failure !== undefined && !failure.ended;
}

function isSilence(error: ApiError) {
  return !(error instanceof MalformedError) && RESTARTING.includes(error.status);
}

function troubleOf(error: ApiError) {
  return isSilence(error) && error.status !== 503 ? 'Not responding' : errorOf(error);
}

function errorOf(error: ApiError) {
  return `${error.status ? `Error ${error.status}` : 'Error'} ${error.message}`;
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

async function readBranch(source: Source, signedIn: boolean, size: number, wanted: () => boolean, { before, asked }: { before: Failure | undefined; asked: boolean }): Promise<Branch> {
  const { server, held, moved, timings } = source;
  const hold = (value: Held | undefined) => {
    if (!wanted()) return;
    moved.count += 1;
    held.value = value;
  };
  const unread = (branch: Branch) => {
    hold(undefined);
    return branch;
  };
  try {
    if (!signedIn && !(await getAccess(server)).includes('READ_CHANGES')) return unread({ status: 'signed-out' });
    const before = held.value;
    const [present, coming] = await Promise.all([before?.changes.length ? readNewer(server, size, before) : readOlder(server, size, { ...NOTHING, versions: before?.versions ?? NOTHING.versions }), readComing(source, before?.coming).catch(toApiError)]);
    const failed = coming instanceof ApiError;
    hold({ ...present, coming: failed ? (before?.coming ?? NOTHING.coming) : coming, versions: held.value?.versions ?? present.versions });
    readVersions(source);
    return failed ? { status: 'read', trouble: coming } : { status: 'read' };
  } catch (err) {
    if (!(err instanceof RefusedError) && held.value) {
      const since = before && (before.ended || !asked) ? before.since : Date.now();
      return { status: 'read', failure: { error: toApiError(err), since, ended: Date.now() - since >= timings.retryTimeout } };
    }
    if (!(err instanceof RefusedError)) return unread({ status: 'error', error: toApiError(err) });
    return unread(err.refusal.reason === 'NOT_SIGNED_IN' && !signedIn ? { status: 'signed-out' } : { status: 'refused', refusal: err.refusal });
  }
}

async function readVersions({ server, held, asking, timings }: Source) {
  const listed = held.value;
  if (!listed) return;
  const wanted = unreadVersions(
    [...listed.coming.available, ...listed.changes].map(({ id }) => id),
    listed.versions,
  ).filter((id) => !asking.has(id));
  if (wanted.length === 0) return;
  for (const id of wanted) asking.add(id);
  await readPackageVersions(server, wanted, new Map(), timings.retryInterval, (id, version) => {
    asking.delete(id);
    if (held.value) held.value = { ...held.value, versions: mergeVersions(held.value.versions, new Map([[id, version]])) };
  });
}

async function readPage(server: string, number: number, size: number) {
  const answer = await getChanges(server, number, size);
  if (!answer.ok) throw new RefusedError(answer.refusal);
  return answer.value;
}

async function readNewer(server: string, size: number, held: Held): Promise<Held> {
  const known = new Set(held.changes.map(({ id }) => id));
  const arrived: Change[] = [];
  for (let number = 1; ; number++) {
    const { items, more } = await readPage(server, number, size);
    const met = items.findIndex(({ id }) => known.has(id));
    arrived.push(...unheld(arrived, met < 0 ? items : items.slice(0, met)));
    if (met >= 0) return { ...held, changes: [...arrived, ...held.changes] };
    if (!more) return { ...held, changes: arrived, ended: true };
  }
}

async function readOlder(server: string, size: number, held: Held): Promise<Held> {
  for (let number = Math.floor(held.changes.length / size) + 1; ; number++) {
    const { items, more } = await readPage(server, number, size);
    const older = unheld(held.changes, items);
    const ended = !more;
    if (older.length > 0 || ended) return { ...held, changes: [...held.changes, ...older], ended };
  }
}

async function readFurther(source: Source, held: Held): Promise<Held> {
  const { server, timings } = source;
  if (held.coming.ended) return readOlder(server, timings.pageSize, held);
  const { drafts, available, proposal } = held.coming;
  const further = await readListed(listingOf(source), Math.floor((drafts.length + available.length) / timings.pageSize) + 1, [...drafts, ...available]);
  return { ...held, coming: { ...sorted(further.items), proposal, unlinked: held.coming.unlinked, ended: further.ended } };
}

async function acted(server: string, { verb, target }: Action) {
  try {
    const answer = await act(server, verb, target);
    return answer.ok ? undefined : { message: answer.refusal.message, unanswered: false };
  } catch (err) {
    return { message: toApiError(err).message, unanswered: err instanceof UnansweredError || !(err instanceof ApiError) };
  }
}

async function readEvery(list: (page: number) => Promise<Listed<Paged<Draft | Change>>>, wanted: () => boolean) {
  const items: (Draft | Change)[] = [];
  for (let number = 1; wanted(); number++) {
    if (number > LISTING_PAGES_MAX) throw new ApiError(0, 'The changes could not all be read');
    const answer = await list(number);
    if (!answer.ok) throw new RefusedError(answer.refusal);
    items.push(...unheld(items, answer.value.items));
    if (!answer.value.more) break;
  }
  return items;
}

async function readComing(source: Source, before: Coming | undefined): Promise<Coming> {
  const { server, upstream, timings } = source;
  const count = (before?.drafts.length ?? 0) + (before?.available.length ?? 0);
  const pages = before?.ended ? Math.floor(count / timings.pageSize) + 1 : Math.max(1, Math.ceil(count / timings.pageSize));
  const [proposal, unlinked, { items, ended }] = await Promise.all([upstream === undefined ? undefined : readProposal(server), upstream === undefined ? undefined : readUnlinked(server, before?.unlinked), readListed(listingOf(source), 1, [], pages)]);
  return { ...sorted(items), proposal, unlinked, ended };
}

async function readProposal(server: string) {
  const answer = await getProposal(server);
  if (!answer.ok && !UNSEEN.includes(answer.refusal.reason)) throw new RefusedError(answer.refusal);
  return answer.ok ? answer.value.proposal : undefined;
}

async function readUnlinked(server: string, kept: Unlinked | undefined) {
  try {
    const answer = await getUnlinked(server);
    return answer.ok ? answer.value.unlinked : undefined;
  } catch {
    return kept;
  }
}

function listingOf({ server, upstream, timings }: Source): (page: number) => Promise<Listed<Paged<Draft | Change>>> {
  return (page) => (upstream === undefined ? getDrafts(server, page, timings.pageSize) : getAvailable(server, page, timings.pageSize));
}

async function readListed(list: (page: number) => Promise<Listed<Paged<Draft | Change>>>, first: number, held: (Draft | Change)[], last = first) {
  const items = [...held];
  for (let number = first; number <= last; number++) {
    const answer = await list(number);
    if (!answer.ok && (number > 1 || !UNSEEN.includes(answer.refusal.reason))) throw new RefusedError(answer.refusal);
    if (!answer.ok) return { items: [], ended: true };
    items.push(...unheld(items, answer.value.items));
    if (!answer.value.more) return { items, ended: true };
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
