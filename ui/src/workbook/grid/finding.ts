import type { CellEdit, Sheet } from '../sheet';
import { type Column, formatList, readList, spelled } from '../values';

export type Query = { text: string; columns: readonly number[]; matchCase: boolean };

export type Found = { codes: readonly number[]; width: number };

export type Match = { position: number; column: number };

export type Replaced = { cells: number; written: number; columns: readonly number[] };

type Searched = Pick<Sheet, 'columns' | 'cells'>;

const PACE = 256;

export const NOTHING: Found = { codes: [], width: 1 };

export function matcher(text: string, matchCase: boolean, every = false) {
  return new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), (every ? 'g' : '') + (matchCase ? '' : 'i'));
}

export function* searching(sheet: Searched, rows: readonly number[], { text, columns, matchCase }: Query): Generator<undefined, Found> {
  const width = sheet.columns.length;
  const codes: number[] = [];
  if (text === '') return { codes, width };
  const sought = matcher(text, matchCase);
  const looked = [...new Set(columns)].filter((column) => column >= 0 && column < width).sort((one, other) => one - other);
  const lists = sheet.columns.map(({ list }) => list);
  for (let position = 0; position < rows.length; position++) {
    const cells = sheet.cells(rows[position] as number);
    for (const at of looked) {
      const cell = cells[at];
      if (cell !== null && cell !== undefined && (lists[at] ? readList(cell).some((item) => item !== null && sought.test(item)) : sought.test(cell))) codes.push(position * width + at);
    }
    if (position % PACE === PACE - 1) yield;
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

function replaced(column: Column, held: string, sought: RegExp, replacement: string) {
  if (!column.list) return held.replace(sought, () => replacement);
  return formatList(readList(held).map((item) => (item === null ? null : item.replace(sought, () => replacement))));
}

export function replace(sheet: Sheet, rows: readonly number[], found: Found, indexes: Iterable<number>, { text, matchCase }: Pick<Query, 'text' | 'matchCase'>, replacement: string): Replaced {
  const sought = matcher(text, matchCase, true);
  const edits: CellEdit[] = [];
  for (const index of indexes) {
    const match = matchAt(found, index);
    const row = match ? rows[match.position] : undefined;
    const declared = match ? sheet.columns[match.column] : undefined;
    if (!match || row === undefined || !declared) continue;
    const held = sheet.value(row, match.column) ?? '';
    edits.push({ row, column: match.column, value: spelled(declared, replaced(declared, held, sought, replacement)) });
  }
  const change = sheet.edit(edits);
  return { cells: edits.length, written: edits.length - change.refused.length, columns: [...new Set(change.cells.map(({ column }) => column))] };
}
