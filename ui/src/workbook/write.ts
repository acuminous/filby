import type { Reference } from '../types';
import { sent } from './check';
import type { Counts, Sheet } from './sheet';
import type { Cell, Column } from './values';
import { instantOf, offsetAt } from './zones';

export type Properties = { description: string; date: string; time: string; zone: string; endDate?: string; endTime?: string };

export type Rows = { set: readonly (readonly Cell[])[]; deleted: readonly (readonly Cell[])[]; emptied: readonly string[]; counts: Counts };

export type Frame = Rows & { entity: Reference; columns: readonly Column[]; reverse: Rows };

export type WrittenFile = { name: string; content: string };

export type ChangeSetFiles = { title: string; comment: string; migration: WrittenFile; files: WrittenFile[] };

export const SLUG_LENGTH = 60;

export const ENDS = 'ends';

const ACTION = 'fby_action';
const MINUTE = 60000;
const DAY = 24 * 60 * MINUTE;
const MIDNIGHT = '00:00';
const QUOTED = /[",\r\n]|^\s|\s$/;
const CALENDAR_ZONE = /\/|^UTC$/i;

export function frameOf(sheet: Sheet): Frame | undefined {
  const { entity, columns, counts } = sheet;
  const { set, deleted } = sheet.written();
  if (!entity || set.length + deleted.length === 0) return undefined;
  const named = (cells: { column: number }[]) => columns.flatMap(({ name }, column) => (cells.some((cell) => cell.column === column) ? [name] : []));
  const back = sheet.reversed();
  const reverse = { set: back.set.map(({ cells }) => cells), deleted: back.deleted.map(({ key }) => key), emptied: named(sheet.emptyInForce()), counts: { added: counts.deleted, changed: counts.changed, deleted: counts.added } };
  return { entity, columns, set: set.map(({ cells }) => cells), deleted: deleted.map(({ key }) => key), emptied: named(sheet.emptied()), counts, reverse };
}

export function reversed(frame: Frame): Frame {
  const { entity, columns, reverse, set, deleted, emptied, counts } = frame;
  return { entity, columns, ...reverse, reverse: { set, deleted, emptied, counts } };
}

export function endOf({ endDate, endTime, zone }: Pick<Properties, 'endDate' | 'endTime' | 'zone'>) {
  return endDate ? { date: endDate, time: clockOf(endTime ?? MIDNIGHT), zone } : undefined;
}

export function unwritable({ columns, set }: Pick<Frame, 'columns' | 'set'>): string[] {
  return columns.flatMap((column, index) => (column.kind === 'json' && set.some((cells) => (cells[index] ?? null) !== null) ? [column.name] : []));
}

export function slugOf(text: string, otherwise: string) {
  const slug = text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+/, '')
    .slice(0, SLUG_LENGTH)
    .replace(/-+$/, '');
  return slug || otherwise;
}

export function effectiveOf({ date, time, zone }: Pick<Properties, 'date' | 'time' | 'zone'>) {
  const clock = clockOf(time);
  const instant = instantOf(date, clock, zone);
  if (!instant) throw new Error(`${date} ${time} is not a date and time in ${zone}`);
  if (clock === MIDNIGHT && CALENDAR_ZONE.test(zone) && isOnlyMidnight(zone, date, instant.getTime())) return { instant, text: date };
  const minutes = Math.round(offsetAt(zone, instant.getTime()) / MINUTE);
  const [hours, rest] = [Math.floor(Math.abs(minutes) / 60), Math.abs(minutes) % 60];
  const local = new Date(instant.getTime() + minutes * MINUTE).toISOString().slice(0, 19);
  return { instant, text: `${local}${minutes < 0 ? '-' : '+'}${two(hours)}:${two(rest)}` };
}

function clockOf(time: string) {
  return /^(\d\d:\d\d)/.exec(time)?.[1] ?? MIDNIGHT;
}

function isOnlyMidnight(zone: string, date: string, instant: number) {
  const wall = Date.parse(`${date}T00:00:00Z`);
  const offsets = new Set([offsetAt(zone, instant - DAY), offsetAt(zone, instant + DAY)]);
  const midnights = [...offsets].map((offset) => wall - offset).filter((moment) => offsetAt(zone, moment) === wall - moment);
  return midnights.length === 1 && midnights[0] === instant;
}

export function writeChangeSet(properties: Properties, frames: readonly Frame[]): ChangeSetFiles {
  const title = properties.description.trim();
  const end = endOf(properties);
  const slug = slugOf(title, 'change-set');
  const taken = new Set<string>(end ? [ENDS] : []);
  const named = frames.map((frame) => ({ frame, part: unused(entitySlug(frame.entity), taken) }));
  const first = { description: title, when: properties, written: named.map(({ frame, part }) => ({ frame, name: `${slug}.${part}.csv` })) };
  const second = end && { description: `${title} ${ENDS}`, when: end, written: named.map(({ frame, part }) => ({ frame: reversed(frame), name: `${slug}.${part}.${ENDS}.csv` })) };
  const changeSets = [first, ...(second ? [second] : [])].map((each) => ({ ...each, ...effectiveOf(each.when) }));
  const migration = changeSets.map(({ description, text, written }) => ['- operation: ADD_CHANGE_SET', `  description: ${JSON.stringify(description)}`, `  effective: ${text}`, `  timezone: ${properties.zone}`, '  changes:', ...written.flatMap(({ frame, name }) => [`    - entity: ${JSON.stringify(`${frame.entity.name}@${frame.entity.version}`)}`, `      source: ${JSON.stringify(`./${name}`)}`]), ''].join('\n'));
  return {
    title,
    comment: [`Effective ${properties.date} ${clockOf(properties.time)}${end ? ` until ${end.date} ${end.time}` : ''} ${properties.zone}.`, ...frames.map(({ entity, counts }) => `${titleOf(entity)}: ${countsText(counts)}.`)].join(' '),
    migration: { name: `${slug}.yaml`, content: migration.join('\n') },
    files: changeSets.flatMap(({ instant, written }) => written.map(({ frame, name }) => ({ name, content: csvOf(frame, { zone: properties.zone, effective: instant }) }))),
  };
}

export function countsText({ added, changed, deleted }: Counts) {
  return [
    [added, 'added'],
    [changed, 'changed'],
    [deleted, 'deleted'],
  ]
    .filter(([count]) => count !== 0)
    .map(([count, word]) => `${count} ${word}`)
    .join(', ');
}

function csvOf({ columns, set, deleted }: Pick<Frame, 'columns' | 'set' | 'deleted'>, workbook: { zone: string; effective: Date }) {
  const blank = columns.map(() => null);
  const lines = [[ACTION, ...columns.map(({ name }) => name)], ...set.map((cells) => ['SET', ...columns.map((column, index) => sent(column, cells[index] ?? null, workbook))]), ...deleted.map((key) => ['DELETE', ...blank.map((_, index) => key[index] ?? null)])];
  return `${lines.map((line) => line.map(csvValue).join(',')).join('\n')}\n`;
}

function csvValue(value: Cell) {
  if (value === null) return '';
  return QUOTED.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

function entitySlug({ name, version }: Reference) {
  return `${slugOf(name, 'entity')}${version > 1 ? `-v${version}` : ''}`;
}

function unused(name: string, taken: Set<string>) {
  for (let copy = 1; ; copy++) {
    const candidate = copy === 1 ? name : `${name}-${copy}`;
    if (taken.has(candidate)) continue;
    taken.add(candidate);
    return candidate;
  }
}

function titleOf({ name, version }: Reference) {
  return version > 1 ? `${name} v${version}` : name;
}

function two(value: number) {
  return String(value).padStart(2, '0');
}
