import type { Approval, Change, Draft, DraftCurrency, Hints, Migration, User, Waiting } from '@filby/driver-interface';

import { compareVersions, isSemantic } from './versions';

export type Applied = { namespace: string; level: number; applied: string; file?: { name: string } | null };

export type Level = { namespace?: string; text: string };

export type ChangeStatus = 'AWAITING' | 'DEPLOYED' | 'MERGED' | 'PARTIAL';

export type ArrivingStatus = 'DRAFT' | 'AVAILABLE' | 'PROPOSED' | 'APPROVED' | 'BLOCKED_BY_PROPOSAL' | 'BLOCKED_BY_DEPLOYMENT' | 'BLOCKED_BY_PARTIAL';

export type Proposal = { id: string; state: 'PROPOSED' | 'APPROVED'; proposer: User; proposedAt: string; approvals: Approval[]; changes: string[]; hints?: Hints };

export type Unlinked = { id: string; name?: string; link?: string };

export type Arriving = { drafts: Draft[]; available: Change[]; proposal?: Proposal };

export type Standing = { partial: boolean; awaiting: boolean };

export type Unanswered = 'silent' | 'failed';

export type Marker = Unanswered | 'amber' | 'unlinked' | 'blue';

export type Subject = Pick<Change, 'id' | 'title' | 'comment' | 'migrations' | 'changeTypes' | 'link' | 'author' | 'approver' | 'approvedAt' | 'release'>;

export type ChangeMigration = Migration & { applied: boolean };

export type Packages = { versions: ReadonlyMap<string, string | null>; running: string | undefined };

export type RowNotice = 'UNDEPLOYED' | 'UNCERTAIN' | 'VERSION';

export type Row = { key: string; change: Subject; levels: Level[]; version?: string; migrations: ChangeMigration[]; status: ChangeStatus | ArrivingStatus | undefined; at: string; merged?: string; proposer?: User; approvals?: Approval[]; currency?: DraftCurrency; notices: RowNotice[] };

export type Summary = { rows: Row[]; branch: Level[]; version?: string; server: Level[] | undefined; pending: number | undefined; exact: boolean; settled: boolean; more: boolean };

export const CURRENCY_LABELS: Record<Exclude<DraftCurrency, 'CURRENT'>, string> = { BEHIND: 'Behind', OVERTAKEN: 'Overtaken' };

export const STATUS_LABELS: Record<ChangeStatus | ArrivingStatus, string> = {
  AWAITING: 'Awaiting deployment',
  DEPLOYED: 'Deployed',
  MERGED: 'Merged',
  PARTIAL: 'Partially deployed',
  DRAFT: 'Draft',
  AVAILABLE: 'Available',
  PROPOSED: 'Awaiting approval',
  APPROVED: 'Awaiting merge',
  BLOCKED_BY_PROPOSAL: 'Blocked by proposal',
  BLOCKED_BY_DEPLOYMENT: 'Blocked by deployment',
  BLOCKED_BY_PARTIAL: 'Blocked by partially deployed release',
};

const OWN_NAMESPACE = 'filby';
const PRESENT: string[] = ['AWAITING', 'DEPLOYED', 'MERGED', 'PARTIAL'];

type Place = { namespace: string; level: number };

type Code = 'NONE' | 'UNKNOWN' | 'AWAITING' | 'DEPLOYED';

export function summarise(changes: Change[], reported: Applied[] | undefined, ended = true, packages?: Packages): Summary {
  const applied = reported && own(reported);
  const included = proven(changes, applied, ended, packages);
  const tail = tailOf(changes, reported, included);
  const added = changes.flatMap(({ migrations }) => migrations);
  const named = new Set([...added, ...(applied ?? [])].map(({ namespace }) => namespace)).size > 1;
  const times = new Map((applied ?? []).map((each) => [key(each), each.applied]));
  const rows = (tail ? changes.slice(0, tail.last + 1) : changes).map((change, index) => toRow(change, times, named, packages, codeOf(change, included[index])));
  const pending = applied && rows.filter(({ status }) => status === 'AWAITING' || status === 'PARTIAL').length;
  const version = versionOf(changes[0], packages);
  const settled = ended || tail !== undefined;
  const running = packages?.running;
  const unread = running !== undefined && isSemantic(running) && rows.some(({ change }, index) => codeOf(change, included[index]) === 'UNKNOWN');
  return { rows, branch: highest(added, named), ...(version !== undefined && { version }), server: applied && highest(applied, named), pending, exact: settled && !unread, settled, more: !ended && !tail?.closed };
}

export function arrive({ drafts, available, proposal }: Arriving, summary: Summary, upstream: Applied[] | undefined, packages?: Packages): Row[] {
  const held = new Set(summary.rows.map(({ change }) => change.id));
  const fresh = [...drafts, ...available].filter(({ id }) => !held.has(id));
  const named = summary.branch.some(({ namespace }) => namespace !== undefined) || new Set([...fresh, ...summary.rows.map(({ change }) => change)].flatMap(({ migrations }) => migrations).map(({ namespace }) => namespace)).size > 1;
  const describe = (subject: Subject) => ({ change: subject, levels: added(subject.migrations, named), migrations: subject.migrations.map((migration) => ({ ...migration, applied: false })) });
  const there = upstream && new Set(upstream.map(key));
  const carried = new Set(proposal?.changes);
  const blocked = blockOf(summary, proposal);
  const drafted = fresh.filter(isDraft).map((draft): Row => {
    const { approver, approvedAt, currency, ...subject } = draft;
    const proposed = draft.state !== 'DRAFT' && draft.proposedAt !== undefined;
    const approved = proposed && draft.state === 'APPROVED';
    const approvals = approved && approver && approvedAt ? [{ approver, approvedAt }] : [];
    return { key: `draft/${draft.id}`, ...describe(subject), status: approved ? 'APPROVED' : proposed ? 'PROPOSED' : 'DRAFT', at: (proposed && draft.proposedAt) || draft.preparedAt, ...(proposed && draft.proposer && { proposer: draft.proposer }), ...(approved && { approvals }), ...(currency && { currency }), notices: [] };
  });
  const offers = fresh.filter((each): each is Change => !isDraft(each));
  const newest = summary.rows[0]?.change;
  const chain = newest ? [...offers, newest as Change] : offers;
  const upstreamRuns = proven(chain, upstream, true, packages);
  const offered = offers.map((change, index): Row => {
    const behind = there !== undefined && change.migrations.some((migration) => !there.has(key(migration)));
    const code = codeOf(change, upstreamRuns[index]);
    const version = versionOf(change, packages);
    const uncertain = code === 'UNKNOWN' && reached(packages?.running, version) === true && version === versionOf(chain[index + 1], packages);
    const described = { ...describe(change), ...versioned(change, packages, undeployed(behind, code === 'AWAITING', uncertain)) };
    if (proposal && carried.has(change.id)) return { key: `available/${change.id}`, ...described, status: proposal.state === 'APPROVED' ? 'APPROVED' : 'PROPOSED', at: proposal.proposedAt, proposer: proposal.proposer, approvals: proposal.approvals };
    return { key: `available/${change.id}`, ...described, status: blocked, at: change.since };
  });
  return [...drafted, ...offered];
}

export function isArriving(status: ChangeStatus | ArrivingStatus): status is ArrivingStatus {
  return !PRESENT.includes(status);
}

export function standingOf({ rows, server, settled }: Summary): Standing | undefined {
  if (!server) return undefined;
  const standing = { partial: rows.some(({ status }) => status === 'PARTIAL'), awaiting: rows.some(({ status }) => status === 'AWAITING') };
  return settled || standing.partial || standing.awaiting ? standing : undefined;
}

export function markerOf(standing: Standing | undefined, waiting: Waiting | undefined, upstream: boolean, unanswered?: Unanswered, unlinked = false): Marker | undefined {
  if (unanswered) return unanswered;
  if (standing?.partial) return 'amber';
  if (unlinked) return 'unlinked';
  if (waiting?.toApprove || waiting?.toMerge) return 'blue';
  return waiting?.toPropose && !(upstream && standing?.awaiting) ? 'blue' : undefined;
}

function isDraft(subject: Draft | Change): subject is Draft {
  return 'preparedAt' in subject;
}

function blockOf(summary: Summary, proposal: Proposal | undefined): ArrivingStatus | undefined {
  const standing = standingOf(summary);
  if (standing?.partial) return 'BLOCKED_BY_PARTIAL';
  if (proposal) return 'BLOCKED_BY_PROPOSAL';
  if (!standing) return undefined;
  return standing.awaiting ? 'BLOCKED_BY_DEPLOYMENT' : 'AVAILABLE';
}

function tailOf(changes: Change[], reported: Applied[] | undefined, compared: (boolean | undefined)[]) {
  if (!reported) return undefined;
  const applied = new Set(own(reported).map(key));
  const migrated = changes.findIndex(({ migrations }) => migrations.length > 0 && migrations.every((migration) => applied.has(key(migration))));
  const run = compared.some((each) => each !== undefined) ? compared.indexOf(true) : 0;
  if (migrated < 0 || run < 0) return undefined;
  const first = Math.max(migrated, run);
  const release = changes[first]?.release;
  let last = first;
  while (release && sameRelease(changes[last + 1]?.release, release)) last++;
  return { last, closed: !release || last + 1 < changes.length };
}

function sameRelease(one: Change['release'], other: Change['release']) {
  return Boolean(one && other) && one?.proposer.id === other?.proposer.id && one?.proposedAt === other?.proposedAt && one?.merger.id === other?.merger.id && approvalsOf(one) === approvalsOf(other);
}

function approvalsOf(release: Change['release']) {
  return (release?.approvals ?? []).map(({ approver, approvedAt }) => `${approver.id} ${approvedAt}`).join('/');
}

function own(reported: Applied[]) {
  return reported.filter(({ namespace }) => namespace !== OWN_NAMESPACE);
}

function toRow(change: Change, times: Map<string, string>, named: boolean, packages: Packages | undefined, code: Code): Row {
  const migrations = change.migrations.map((migration) => ({ ...migration, applied: times.has(key(migration)) }));
  const status = statusOf(migrations, code);
  const at = status === 'DEPLOYED' && migrations.length > 0 ? latest(migrations.map((migration) => times.get(key(migration)) as string)) : change.since;
  return { key: `present/${change.id}`, change, levels: added(change.migrations, named), ...versioned(change, packages, []), migrations, status, at, merged: change.since };
}

function statusOf(migrations: ChangeMigration[], code: Code): ChangeStatus {
  if (migrations.length === 0) return code === 'AWAITING' || code === 'DEPLOYED' ? code : 'MERGED';
  if (migrations.every(({ applied }) => applied)) return code === 'AWAITING' ? 'AWAITING' : 'DEPLOYED';
  return migrations.some(({ applied }) => applied) ? 'PARTIAL' : 'AWAITING';
}

function codeOf(change: Subject, running: boolean | undefined): Code {
  if (!change.changeTypes.includes('CODE')) return 'NONE';
  if (running === undefined) return 'UNKNOWN';
  return running ? 'DEPLOYED' : 'AWAITING';
}

function proven(changes: Change[], applied: Applied[] | undefined, ended: boolean, packages: Packages | undefined) {
  const there = new Set((applied ?? []).map(key));
  const run = changes.map((change) => reached(packages?.running, versionOf(change, packages)));
  const migrated = changes.findIndex(({ migrations }, index) => run[index] && migrations.length > 0 && migrations.every((migration) => there.has(key(migration))));
  return changes.map((_, index) => (migrated >= 0 && index >= migrated && run[index] ? true : includes(changes, index, ended, packages)));
}

function includes(changes: Change[], index: number, ended: boolean, packages: Packages | undefined) {
  const version = versionOf(changes[index], packages);
  const running = packages?.running;
  if (!reached(running, version) || compareVersions(version as string, running as string) < 0) return reached(running, version);
  if (index + 1 === changes.length) return ended || undefined;
  const before = versionOf(changes[index + 1], packages);
  return before !== undefined && compareVersions(before, version as string) !== 0 ? true : undefined;
}

function reached(running: string | undefined, version: string | undefined) {
  if (running === undefined || version === undefined || !isSemantic(running) || !isSemantic(version)) return undefined;
  return compareVersions(version, running) <= 0;
}

function versionOf(change: Subject | undefined, packages: Packages | undefined) {
  return (change && packages?.versions.get(change.id)) ?? undefined;
}

function versioned(change: Subject, packages: Packages | undefined, notices: RowNotice[]): { version?: string; notices: RowNotice[] } {
  const version = packages?.versions.get(change.id);
  if (version === null) return { notices: [...notices, 'VERSION'] };
  return { ...(version !== undefined && change.changeTypes.includes('CODE') && { version }), notices };
}

function undeployed(migrations: boolean, code: boolean, uncertain: boolean): RowNotice[] {
  if (migrations || code) return ['UNDEPLOYED'];
  return uncertain ? ['UNCERTAIN'] : [];
}

function highest(places: Place[], named: boolean): Level[] {
  return byNamespace(places).map(([namespace, levels]) => ({ ...(named && { namespace }), text: String(levels.at(-1)) }));
}

function added(places: Place[], named: boolean): Level[] {
  return byNamespace(places).map(([namespace, levels]) => ({ ...(named && { namespace }), text: runs(levels) }));
}

function byNamespace(places: Place[]): [string, number[]][] {
  const found = new Map<string, Set<number>>();
  for (const { namespace, level } of places) found.set(namespace, (found.get(namespace) ?? new Set()).add(level));
  return [...found].sort(([a], [b]) => a.localeCompare(b)).map(([namespace, levels]) => [namespace, [...levels].sort((a, b) => a - b)]);
}

function runs(levels: number[]): string {
  const found: [number, number][] = [];
  for (const level of levels) {
    const last = found.at(-1);
    if (last && level === last[1] + 1) last[1] = level;
    else found.push([level, level]);
  }
  return found.map(([first, last]) => (first === last ? String(first) : `${first}–${last}`)).join(', ');
}

function latest(times: string[]): string {
  return times.reduce((newest, time) => (Date.parse(time) > Date.parse(newest) ? time : newest));
}

function key({ namespace, level }: Place) {
  return `${level}/${namespace}`;
}
