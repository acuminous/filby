import type { EntityDeclaration, EntityField, EnumDeclaration } from '../types';

export type Cell = string | null;

export type Kind = 'text' | 'number' | 'boolean' | 'json';

export type Column = { field: EntityField; name: string; key: boolean; kind: Kind; list: boolean; allowed: ReadonlySet<string> | null };

export type Failure = { kind: 'duplicate' | 'nullKey' | 'enum' | 'json' | 'check'; message: string };

const NUMBER = /^(smallint|integer|bigint|int[248]?|numeric|decimal|real|double precision|float[48]?)\b/i;
const BOOLEAN = /^bool(ean)?$/i;
const JSON_TYPE = /^jsonb?$/i;
const DECIMAL = /^([+-]?)(\d*)(?:\.(\d*))?$/;
const TRUE = new Set(['true', 't', 'yes', 'y', 'on', '1']);
const FALSE = new Set(['false', 'f', 'no', 'n', 'off', '0']);

export function columnsOf(entity: Pick<EntityDeclaration, 'fields'>, enums: EnumDeclaration[]): Column[] {
  const ordered = [...entity.fields.filter(({ key }) => key), ...entity.fields.filter(({ key }) => !key)];
  return ordered.map((field) => {
    const list = field.type.endsWith('[]');
    const type = list ? field.type.slice(0, -2) : field.type;
    const enumeration = enums.find(({ name }) => name === type);
    return { field, name: field.name, key: field.key, kind: kindOf(type), list, allowed: enumeration ? new Set(enumeration.values.map(({ value }) => value)) : null };
  });
}

function kindOf(type: string): Kind {
  if (JSON_TYPE.test(type)) return 'json';
  if (NUMBER.test(type)) return 'number';
  if (BOOLEAN.test(type)) return 'boolean';
  return 'text';
}

export function toCell(column: Column, value: unknown): Cell {
  if (value === null || value === undefined) return null;
  if (column.kind === 'json' && !column.list) return JSON.stringify(value);
  if (Array.isArray(value)) return value.map(itemText).join(', ') || null;
  return itemText(value) || null;
}

function itemText(value: unknown) {
  return value !== null && typeof value === 'object' ? JSON.stringify(value) : String(value);
}

export function splitList(text: string) {
  return text
    .split(',')
    .map((item) => item.trim())
    .filter((item) => item !== '');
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
  if (column.list) return splitList(text).join(', ') || null;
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
  if (column.list) return text;
  if (column.kind === 'json') return canonicalJson(text);
  if (column.kind === 'number') return canonicalNumber(text);
  if (column.kind === 'boolean') return canonicalBoolean(text);
  return text;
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
    const unlisted = (column.list ? splitList(value) : [value]).find((item) => !allowed.has(item));
    return unlisted === undefined ? undefined : { kind: 'enum', message: `"${unlisted}" is not one of ${[...allowed].join(', ')}` };
  }
  if (column.kind !== 'json' || column.list) return undefined;
  const read = parseJson(value);
  return 'error' in read ? { kind: 'json', message: read.error } : undefined;
}

function lastItem(text: string) {
  return text.slice(text.lastIndexOf(',') + 1).trim();
}

export function choicesFor(column: Column, text: string): { options: string[]; picked: number } | undefined {
  if (!column.allowed) return undefined;
  const every = [...column.allowed];
  const typed = (column.list ? lastItem(text) : text.trim()).toLowerCase();
  const exact = every.findIndex((option) => option.toLowerCase() === typed);
  if (exact !== -1) return { options: every, picked: exact };
  const narrowed = typed === '' ? [] : every.filter((option) => option.toLowerCase().startsWith(typed));
  return narrowed.length > 0 ? { options: narrowed, picked: 0 } : { options: every, picked: -1 };
}

export function completed(column: Column, text: string, option: string) {
  if (!column.list) return option;
  const before = splitList(text.slice(0, text.lastIndexOf(',') + 1));
  return [...before, option].join(', ');
}

export function spelled(column: Column, text: string) {
  const { allowed } = column;
  if (!allowed) return text;
  const declared = (item: string) => [...allowed].find((option) => option.toLowerCase() === item.trim().toLowerCase());
  if (!column.list) return declared(text) ?? text;
  return splitList(text)
    .map((item) => declared(item) ?? item)
    .join(', ');
}

export function compareCells(column: Column, a: string, b: string) {
  if (column.kind === 'number' && !column.list) {
    const difference = Number(a) - Number(b);
    if (!Number.isNaN(difference) && difference !== 0) return difference;
  }
  return a < b ? -1 : a > b ? 1 : 0;
}
