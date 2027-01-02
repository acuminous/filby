import { isRefused, kindOf, listable, readType } from '../../lib/field-types.js';
import type { EntityDeclaration, EntityField, EnumDeclaration } from '../types';
import { comparableStamp, compareStamps, enteredStamp, isStamp, shownStamp } from './stamps';

export type Cell = string | null;

export type Kind = 'text' | 'number' | 'boolean' | 'json';

export type Column = { field: EntityField; name: string; label: string; key: boolean; kind: Kind; list: boolean; zoned: boolean; dated: boolean; allowed: ReadonlySet<string> | null };

export type Line = { message: string; check?: string };

export type Failure = Line & { kind: 'duplicate' | 'nullKey' | 'enum' | 'json' | 'check' | 'stored'; lines?: readonly Line[] };

const DATED = new Set(['date', 'timestamp', 'timestamp without time zone', 'timestamp with time zone', 'timestamptz']);
const NOT_FINITE = /^(?:nan|[+-]?inf(?:inity)?)$/i;
const INFINITE = /^[+-]?infinity$/i;

const DECIMAL = /^([+-]?)(\d*)(?:\.(\d*))?$/;
const TRUE = new Set(['true', 't', 'yes', 'y', 'on', '1']);
const FALSE = new Set(['false', 'f', 'no', 'n', 'off', '0']);

export function columnsOf(entity: Pick<EntityDeclaration, 'fields'>, enums: EnumDeclaration[]): Column[] {
  const ordered = [...entity.fields.filter(({ key }) => key), ...entity.fields.filter(({ key }) => !key)];
  return ordered.map((field) => {
    const type = readType(field.type);
    const enumeration = enums.find(({ name }) => name === type.name);
    return { field, name: field.name, label: field.declaredName ?? field.name, key: field.key, kind: (enumeration ? undefined : (kindOf(type.name) as Kind | undefined)) ?? 'text', list: type.dimensions > 0, zoned: isStamp(type.name), dated: DATED.has(type.name), allowed: enumeration ? new Set(enumeration.values.map(({ value }) => value)) : null };
  });
}

export function unhandledFields({ fields }: Pick<EntityDeclaration, 'fields'>, enums: EnumDeclaration[], textTypes: readonly string[] = []): EntityField[] {
  const given = new Set(textTypes.map((type) => readType(type).name));
  return fields.filter(({ type }) => {
    const { name, dimensions } = readType(type);
    if (dimensions > 1) return true;
    if (enums.some((enumeration) => enumeration.name === name)) return false;
    if (isRefused(name)) return true;
    if (kindOf(name) !== undefined) return dimensions > 0 && !listable(name);
    return !given.has(name);
  });
}

export function toCell(column: Column, value: unknown): Cell {
  if (value === null || value === undefined) return null;
  if (column.kind === 'json' && !column.list) return JSON.stringify(value);
  const items = column.list && typeof value === 'string' ? parseList(value) : undefined;
  if (items) return formatList(items);
  if (Array.isArray(value)) return formatList(value.map((item) => (item === null || item === undefined ? null : column.kind === 'json' ? JSON.stringify(item) : itemText(item))));
  if (column.list) return formatList([itemText(value)]);
  return itemText(value) || null;
}

function itemText(value: unknown) {
  return value !== null && typeof value === 'object' ? JSON.stringify(value) : String(value);
}

export type Item = string | null;

const PLAIN_LIST = /^\{[^\s"\\{},]+(?:,[^\s"\\{},]+)*\}$/;
const QUOTED_ITEM = /^$|[\s"\\{},]|^null$/i;
const SPACE = /\s/;

export function formatList(items: readonly Item[]) {
  return `{${items.map((item) => (item === null ? 'NULL' : QUOTED_ITEM.test(item) ? `"${item.replace(/(["\\])/g, '\\$1')}"` : item)).join(',')}}`;
}

export function parseList(text: string): Item[] | undefined {
  if (PLAIN_LIST.test(text)) return text.slice(1, -1).split(',').map((item) => (item.toUpperCase() === 'NULL' ? null : item));
  const body = text.trim();
  if (!body.startsWith('{') || !body.endsWith('}')) return undefined;
  const end = body.length - 1;
  const items: Item[] = [];
  let at = 1;
  const skip = () => {
    while (at < end && SPACE.test(body.charAt(at))) at++;
  };
  skip();
  if (at === end) return items;
  for (;;) {
    let item = '';
    if (body.charAt(at) === '"') {
      for (at++; at < end && body.charAt(at) !== '"'; at++) {
        if (body.charAt(at) === '\\') at++;
        if (at === end) return undefined;
        item += body.charAt(at);
      }
      if (at === end) return undefined;
      at++;
      items.push(item);
      skip();
    } else {
      for (; at < end && body.charAt(at) !== ','; at++) {
        const character = body.charAt(at);
        if (character === '"' || character === '{' || character === '}') return undefined;
        if (character === '\\' && ++at === end) return undefined;
        item += body.charAt(at);
      }
      const bare = item.trim();
      if (bare === '') return undefined;
      items.push(bare.toUpperCase() === 'NULL' ? null : bare);
    }
    if (at === end) return items;
    if (body.charAt(at) !== ',') return undefined;
    at++;
    skip();
    if (at === end) return undefined;
  }
}

export function readList(text: string): Item[] {
  return parseList(text) ?? [text];
}

const SHOWN_HELD = 4096;
const shown = new Map<string, string>();

export function shownItem(item: Item) {
  return item === null ? 'NULL' : item === '' ? '""' : item;
}

export function shownList(text: string) {
  const held = shown.get(text);
  if (held !== undefined) return held;
  const made = readList(text).map(shownItem).join(' · ');
  if (shown.size >= SHOWN_HELD) shown.clear();
  shown.set(text, made);
  return made;
}

export function parseJson(text: string): { value: unknown } | { error: string } {
  try {
    return { value: JSON.parse(text) };
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }
}

export function formatJson(text: string) {
  const read = parseJson(text);
  return 'value' in read ? JSON.stringify(read.value, null, 2) : text;
}

export function normalise(column: Column, text: string | null): Cell {
  if (text === null || text === '') return null;
  if (column.list) return formatList(readList(text));
  if (column.kind !== 'json') return text;
  const read = parseJson(text);
  return 'value' in read ? JSON.stringify(read.value) : text;
}

export function same(column: Column, a: Cell, b: Cell) {
  if (a === b) return true;
  if (a === null || b === null) return false;
  return comparable(column, a) === comparable(column, b);
}

export function comparable(column: Column, text: string) {
  if (column.list) return column.kind === 'text' && !column.zoned ? text : formatList(readList(text).map((item) => (item === null ? null : comparableItem(column, item))));
  return comparableItem(column, text);
}

function comparableItem(column: Column, text: string) {
  if (column.kind === 'json') return canonicalJson(text);
  if (column.kind === 'number') return canonicalNumber(text);
  if (column.kind === 'boolean') return canonicalBoolean(text);
  return column.zoned ? comparableStamp(text) : text;
}

function canonicalJson(text: string) {
  const read = parseJson(text);
  return 'value' in read ? JSON.stringify(sorted(read.value)) : text;
}

function sorted(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sorted);
  if (value === null || typeof value !== 'object') return value;
  return Object.fromEntries(
    Object.entries(value)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, item]) => [key, sorted(item)]),
  );
}

function canonicalNumber(text: string) {
  const [, sign = '', whole = '', fraction = ''] = DECIMAL.exec(text.trim()) ?? [];
  if (whole === '' && fraction === '') return text;
  const digits = whole.replace(/^0+/, '') || '0';
  const decimals = fraction.replace(/0+$/, '');
  const number = decimals ? `${digits}.${decimals}` : digits;
  return sign === '-' && number !== '0' ? `-${number}` : number;
}

function canonicalBoolean(text: string) {
  const word = text.trim().toLowerCase();
  if (TRUE.has(word)) return 'true';
  if (FALSE.has(word)) return 'false';
  return text;
}

export function failureOf(column: Column, value: Cell): Failure | undefined {
  if (value === null) return undefined;
  if (column.allowed) {
    const { allowed } = column;
    const unlisted = (column.list ? readList(value) : [value]).find((item) => item !== null && !allowed.has(item));
    return unlisted === undefined || unlisted === null ? undefined : { kind: 'enum', message: invalid(column, value, `one of ${[...allowed].join(', ')}`) };
  }
  if (column.kind !== 'json') return undefined;
  for (const item of column.list ? readList(value) : [value]) {
    const read = item === null ? undefined : parseJson(item);
    if (read && 'error' in read) return { kind: 'json', message: invalid(column, value, 'valid JSON') };
  }
  return undefined;
}

export function storedFailure(column: Column, value: Cell): Failure | undefined {
  const unbounded = column.dated ? INFINITE : column.kind === 'number' && !column.allowed ? NOT_FINITE : undefined;
  if (!unbounded || value === null) return undefined;
  const found = (column.list ? readList(value) : [value]).some((item) => item !== null && unbounded.test(item.trim()));
  return found ? { kind: 'stored', message: invalid(column, value, !column.dated ? 'a valid number' : readType(column.field.type).name === 'date' ? 'a valid date' : 'a valid date and time') } : undefined;
}

function invalid(column: Column, value: string, rest: string) {
  return `${column.label} '${value}' ${column.list ? 'has a value that is not' : 'is not'} ${rest}.`;
}

export function choicesFor(column: Column, text: string): { options: string[]; picked: number } | undefined {
  if (!column.allowed || column.list) return undefined;
  const every = [...column.allowed];
  const typed = text.trim().toLowerCase();
  const exact = every.findIndex((option) => option.toLowerCase() === typed);
  if (exact !== -1) return { options: every, picked: exact };
  const narrowed = typed === '' ? [] : every.filter((option) => option.toLowerCase().startsWith(typed));
  return narrowed.length > 0 ? { options: narrowed, picked: 0 } : { options: every, picked: -1 };
}

export function spelled(column: Column, text: string) {
  const { allowed } = column;
  if (!allowed) return text;
  const declared = (item: string) => [...allowed].find((option) => option.toLowerCase() === item.trim().toLowerCase());
  if (!column.list || text === '') return declared(text) ?? text;
  return formatList(readList(text).map((item) => (item === null ? null : (declared(item) ?? item))));
}

export function compareCells(column: Column, a: string, b: string) {
  if (column.zoned && !column.list) return compareStamps(a, b);
  if (column.kind === 'number' && !column.list) {
    const difference = Number(a) - Number(b);
    if (!Number.isNaN(difference) && difference !== 0) return difference;
  }
  return a < b ? -1 : a > b ? 1 : 0;
}

export function shownCell(column: Column, cell: Cell, zone: string): Cell {
  if (!column.zoned || cell === null) return cell;
  return column.list ? formatList(readList(cell).map((item) => (item === null ? null : shownStamp(item, zone)))) : shownStamp(cell, zone);
}

export function enteredCell(column: Column, cell: Cell, zone: string): { value: Cell } | { refused: string } {
  if (!column.zoned || cell === null) return { value: cell };
  const refusal = (rest: string) => ({ refused: invalid(column, cell.trim(), rest) });
  if (!column.list) {
    const entered = enteredStamp(cell, zone);
    return 'refused' in entered ? refusal(entered.refused) : entered;
  }
  const items: Item[] = [];
  for (const item of readList(cell)) {
    const entered = item === null ? { value: null } : enteredStamp(item, zone);
    if ('refused' in entered) return refusal(entered.refused);
    items.push(entered.value);
  }
  return { value: formatList(items) };
}
