import type { Change, Migration } from '@filby/driver-interface';

export type Applied = { namespace: string; level: number; applied: string };

export type Level = { namespace?: string; text: string };

export type ChangeStatus = 'AWAITING' | 'DEPLOYED' | 'MERGED' | 'PARTIAL';

export type ChangeType = 'Migrations only' | 'Code only' | 'Migrations and code';

export type ChangeMigration = Migration & { applied: boolean };

export type Row = { change: Change; type: ChangeType | undefined; levels: Level[]; migrations: ChangeMigration[]; status: ChangeStatus; at: string };

export type Summary = { rows: Row[]; branch: Level[]; server: Level[] | undefined; pending: number | undefined; atLeast: boolean };

export const READING = { size: 10, pages: 3 };

export const STATUS_LABELS: Record<ChangeStatus, string> = { AWAITING: 'Awaiting deployment', DEPLOYED: 'Deployed', MERGED: 'Merged', PARTIAL: 'Partially deployed' };

const OWN_NAMESPACE = 'filby';

type Place = { namespace: string; level: number };

export function wanted(changes: Change[], reported: Applied[] | undefined): boolean {
  return !tailOf(changes, reported)?.closed;
}

export function summarise(changes: Change[], reported: Applied[] | undefined, ended = true): Summary {
  const applied = reported && own(reported);
  const tail = tailOf(changes, reported);
  const added = changes.flatMap(({ migrations }) => migrations);
  const met = new Set(added.map(({ namespace }) => namespace));
  const older = tail && !ended ? (applied ?? []).filter(({ namespace }) => !met.has(namespace)) : [];
  const named = new Set([...added, ...(applied ?? [])].map(({ namespace }) => namespace)).size > 1;
  const times = new Map((applied ?? []).map((each) => [key(each), each.applied]));
  const rows = (tail ? changes.slice(0, tail.last + 1) : changes).map((change) => toRow(change, times, named));
  const pending = applied && rows.filter(({ status }) => status === 'AWAITING' || status === 'PARTIAL').length;
  return { rows, branch: highest([...added, ...older], named), server: applied && highest(applied, named), pending, atLeast: Boolean(applied) && !tail && !ended };
}

function tailOf(changes: Change[], reported: Applied[] | undefined) {
  if (!reported) return undefined;
  const applied = new Set(own(reported).map(key));
  const first = changes.findIndex(({ migrations }) => migrations.length > 0 && migrations.every((migration) => applied.has(key(migration))));
  if (first < 0) return undefined;
  const release = changes[first]?.release;
  let last = first;
  while (release && sameRelease(changes[last + 1]?.release, release)) last++;
  return { last, closed: !release || last + 1 < changes.length };
}

function sameRelease(one: Change['release'], other: Change['release']) {
  return Boolean(one && other) && one?.proposer.id === other?.proposer.id && one?.approver.id === other?.approver.id && one?.approvedAt === other?.approvedAt;
}

function own(reported: Applied[]) {
  return reported.filter(({ namespace }) => namespace !== OWN_NAMESPACE);
}

function toRow(change: Change, times: Map<string, string>, named: boolean): Row {
  const migrations = change.migrations.map((migration) => ({ ...migration, applied: times.has(key(migration)) }));
  const status = statusOf(migrations);
  const at = status === 'DEPLOYED' ? latest(migrations.map((migration) => times.get(key(migration)) as string)) : change.since;
  return { change, type: typeOf(change), levels: added(change.migrations, named), migrations, status, at };
}

function statusOf(migrations: ChangeMigration[]): ChangeStatus {
  if (migrations.length === 0) return 'MERGED';
  if (migrations.every(({ applied }) => applied)) return 'DEPLOYED';
  return migrations.some(({ applied }) => applied) ? 'PARTIAL' : 'AWAITING';
}

function typeOf({ migrations, changesOtherThanMigrations }: Change): ChangeType | undefined {
  if (migrations.length === 0) return changesOtherThanMigrations ? 'Code only' : undefined;
  return changesOtherThanMigrations ? 'Migrations and code' : 'Migrations only';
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
