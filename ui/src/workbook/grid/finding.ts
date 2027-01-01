import type { CellEdit, Sheet } from '../sheet';
import { type Cell, type Column, formatList, readList, spelled } from '../values';

export type Kind = 'text' | 'regex';

export type Query = { text: string; columns: readonly number[]; matchCase: boolean; kind?: Kind };

export type Sought = Pick<Query, 'text' | 'matchCase' | 'kind'>;

export type Found = { codes: readonly number[]; width: number; abandoned?: true };

export type Match = { position: number; column: number };

export type Replaced = { cells: number; written: number; columns: readonly number[] };

export type Target = { row: number; column: number };

export type Searched = { columns: readonly Pick<Column, 'list'>[]; cells(row: number): readonly Cell[] };

const PACE = 256;

export const NOTHING: Found = { codes: [], width: 1 };

const REFERENCE = /\$(?:([$&`'])|(\d\d?)|<([^>]*)>)/g;

function matcher({ text, matchCase, kind }: Sought) {
  const flags = matchCase ? 'g' : 'gi';
  if (kind !== 'regex') return new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), flags);
  try {
    return new RegExp(text, flags);
  } catch {
    return undefined;
  }
}

export function readable({ text, kind }: Pick<Query, 'text' | 'kind'>) {
  return matcher({ text, kind, matchCase: true }) !== undefined;
}

function holds(sought: RegExp, text: string) {
  sought.lastIndex = 0;
  for (let match = sought.exec(text); match; match = sought.exec(text)) {
    if (match[0] !== '') return true;
    sought.lastIndex++;
  }
  return false;
}

export function* searching(sheet: Searched, rows: readonly number[], query: Query): Generator<undefined, Found> {
  const { columns } = query;
  const width = sheet.columns.length;
  const codes: number[] = [];
  const sought = query.text === '' ? undefined : matcher(query);
  if (!sought) return { codes, width };
  const looked = [...new Set(columns)].filter((column) => column >= 0 && column < width).sort((one, other) => one - other);
  const lists = sheet.columns.map(({ list }) => list);
  const pace = query.kind === 'regex' ? 1 : PACE;
  for (let position = 0; position < rows.length; position++) {
    const cells = sheet.cells(rows[position] as number);
    for (const at of looked) {
      const cell = cells[at];
      if (cell !== null && cell !== undefined && (lists[at] ? readList(cell).some((item) => item !== null && holds(sought, item)) : holds(sought, cell))) codes.push(position * width + at);
    }
    if (position % pace === pace - 1) yield;
  }
  return { codes, width };
}

export function search(sheet: Searched, rows: readonly number[], query: Query): Found {
  const run = searching(sheet, rows, query);
  for (;;) {
    const step = run.next();
    if (step.done) return step.value;
  }
}

function firstFrom({ codes }: Found, code: number) {
  let low = 0;
  let high = codes.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((codes[middle] as number) < code) low = middle + 1;
    else high = middle;
  }
  return low;
}

export function matchAt({ codes, width }: Found, index: number): Match | undefined {
  const code = codes[index];
  return code === undefined ? undefined : { position: Math.floor(code / width), column: code % width };
}

export function indexOf(found: Found, { position, column }: Match) {
  const code = position * found.width + column;
  const at = firstFrom(found, code);
  return found.codes[at] === code ? at : -1;
}

export function beside(found: Found, { position, column }: Match, direction: 1 | -1) {
  const count = found.codes.length;
  if (count === 0) return -1;
  const code = position * found.width + column;
  const at = firstFrom(found, code);
  if (direction === -1) return (at - 1 + count) % count;
  return (found.codes[at] === code ? at + 1 : at) % count;
}

export function columnsOf({ codes, width }: Found): ReadonlySet<number> {
  const columns = new Set<number>();
  for (const code of codes) columns.add(code % width);
  return columns;
}

export function foundIn(found: Found, start: number, end: number): ReadonlySet<number> {
  const lit = new Set<number>();
  const last = end * found.width;
  for (let at = firstFrom(found, start * found.width); at < found.codes.length && (found.codes[at] as number) < last; at++) lit.add(found.codes[at] as number);
  return lit;
}

type Swap = (match: string, ...rest: unknown[]) => string;

function referring(replacement: string): Swap {
  return (match, ...rest) => {
    if (match === '') return '';
    const named = typeof rest.at(-1) === 'object' ? (rest.pop() as Record<string, string | undefined>) : undefined;
    const whole = rest.pop() as string;
    const offset = rest.pop() as number;
    const captured = rest as (string | undefined)[];
    const capture = (number: number) => (number >= 1 && number <= captured.length ? (captured[number - 1] ?? '') : undefined);
    return replacement.replace(REFERENCE, (written: string, sign?: string, digits?: string, name?: string) => {
      if (sign === '$') return '$';
      if (sign === '&') return match;
      if (sign === '`') return whole.slice(0, offset);
      if (sign === "'") return whole.slice(offset + match.length);
      if (digits === undefined) return named ? (named[name as string] ?? '') : written;
      const [first = '', second = ''] = digits;
      return capture(Number(digits)) ?? (second && capture(Number(first)) !== undefined ? capture(Number(first)) + second : written);
    });
  };
}

function replaced(column: Pick<Column, 'list'>, held: string, sought: RegExp, swap: Swap) {
  if (!column.list) return held.replace(sought, swap);
  return formatList(readList(held).map((item) => (item === null ? null : item.replace(sought, swap))));
}

export function targetsOf(sheet: Pick<Sheet, 'columns'>, rows: readonly number[], found: Found, indexes: Iterable<number>): Target[] {
  const targets: Target[] = [];
  for (const index of indexes) {
    const match = matchAt(found, index);
    const row = match ? rows[match.position] : undefined;
    if (match && row !== undefined && sheet.columns[match.column]) targets.push({ row, column: match.column });
  }
  return targets;
}

export function rewritten(sheet: Searched, targets: readonly Target[], query: Sought, replacement: string): string[] | undefined {
  const sought = matcher(query);
  if (!sought) return undefined;
  const swap = query.kind === 'regex' ? referring(replacement) : () => replacement;
  return targets.map(({ row, column }) => replaced(sheet.columns[column] as Pick<Column, 'list'>, sheet.cells(row)[column] ?? '', sought, swap));
}

export function put(sheet: Sheet, targets: readonly Target[], values: readonly string[]): Replaced {
  const edits: CellEdit[] = targets.map(({ row, column }, index) => ({ row, column, value: spelled(sheet.columns[column] as Column, values[index] ?? '') }));
  const change = sheet.edit(edits);
  return { cells: edits.length, written: edits.length - change.refused.length, columns: [...new Set(change.cells.map(({ column }) => column))] };
}

export function replace(sheet: Sheet, rows: readonly number[], found: Found, indexes: Iterable<number>, query: Sought, replacement: string): Replaced {
  const targets = targetsOf(sheet, rows, found, indexes);
  const values = rewritten(sheet, targets, query, replacement);
  return values ? put(sheet, targets, values) : { cells: 0, written: 0, columns: [] };
}
