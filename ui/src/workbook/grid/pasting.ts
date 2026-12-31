import type { Change, Sheet } from '../sheet';
import { type Cell, spelled } from '../values';
import { spanOf } from './landing';
import { type Kind, type Point, type Rect, type Selected, cellAt } from './selection';

export type Pasted = { change: Change; rows: readonly number[]; first: number; last: number; cells: number; written: number };

export function columnsIn(kind: Kind, visible: readonly number[], span: Rect, count: number) {
  const whole = kind === 'rows' || kind === 'all';
  const first = whole ? 0 : (visible[span.left] ?? 0);
  const last = whole ? count - 1 : (visible[span.right] ?? -1);
  return Array.from({ length: Math.max(0, last - first + 1) }, (_, index) => first + index);
}

export function copied(sheet: Pick<Sheet, 'cells'>, rows: readonly number[], columns: readonly number[]): Cell[][] {
  return rows.map((row) => {
    const cells = sheet.cells(row);
    return columns.map((column) => cells[column] ?? null);
  });
}

export function targetOf(block: readonly (readonly string[])[], visible: readonly number[], { kind, span }: { kind: Kind; span: Rect }, count: number): { columns: number[]; cells: number; top: number; bottom: number; whole: boolean } | undefined {
  const first = visible[span.left];
  if (first === undefined) return undefined;
  if (block.length === 1 && block[0]?.length === 1 && (span.bottom > span.top || span.right > span.left)) {
    const columns = columnsIn(kind, visible, span, count);
    return { columns, cells: (span.bottom - span.top + 1) * (span.right - span.left + 1), top: span.top, bottom: span.bottom, whole: kind === 'columns' || kind === 'all' };
  }
  const width = block.reduce((widest, line) => Math.max(widest, line.length), 1);
  const cells = block.reduce((sum, line) => sum + line.length, 0);
  return { columns: Array.from({ length: Math.max(0, Math.min(count, first + width) - first) }, (_, index) => first + index), cells, top: span.top, bottom: span.top + block.length - 1, whole: false };
}

export function paste(sheet: Sheet, block: readonly (readonly string[])[], shown: readonly number[], visible: readonly number[], { kind, span }: { kind: Kind; span: Rect }): Pasted | undefined {
  const first = visible[span.left];
  if (first === undefined) return undefined;
  const spelt = (column: number, text: string) => {
    const declared = sheet.columns[column];
    return declared ? spelled(declared, text) : text;
  };
  const only = block.length === 1 && block[0]?.length === 1 ? block[0][0] : undefined;
  if (only !== undefined && (span.bottom > span.top || span.right > span.left)) {
    const rows = shown.slice(span.top, span.bottom + 1);
    const columns = columnsIn(kind, visible, span, sheet.columns.length);
    const edits = rows.flatMap((row) => columns.map((column) => ({ row, column, value: spelt(column, only) })));
    const change = sheet.edit(edits, 'pasted');
    return { change, rows, first: columns[0] ?? first, last: columns.at(-1) ?? first, cells: edits.length, written: edits.length - change.refused.length };
  }
  const rows = shown.slice(span.top, span.top + block.length);
  let cells = 0;
  let beyond = 0;
  let width = 1;
  const lines = block.map((line) => {
    cells += line.length;
    beyond += Math.max(0, first + line.length - sheet.columns.length);
    width = Math.max(width, line.length);
    return line.map((text, across) => spelt(first + across, text));
  });
  const change = sheet.paste({ rows, column: first }, lines);
  return { change, rows: [...rows, ...change.added], first, last: Math.min(sheet.columns.length, first + width) - 1, cells, written: cells - beyond - change.refused.length };
}

export function landed(after: readonly number[], visible: readonly number[], { rows, first, last }: Pick<Pasted, 'rows' | 'first' | 'last'>, from: Point): Selected {
  const span = spanOf(after, new Set(rows));
  const left = visible.findIndex((column) => column >= first);
  const right = visible.findLastIndex((column) => column <= last);
  if (!span || left === -1 || right < left) return cellAt(from);
  return cellAt({ row: span.top, column: left }, cellAt({ row: span.bottom, column: right }));
}

export function moved(selected: Selected, before: readonly number[], after: readonly number[]): Selected {
  const at = (position: number) => Math.max(0, after.indexOf(before[position] ?? -1));
  return { kind: selected.kind, anchor: { row: selected.anchor.row, column: at(selected.anchor.column) }, focus: { row: selected.focus.row, column: at(selected.focus.column) } };
}

export function hiddenOutside(sheet: Pick<Sheet, 'columns'>, hidden: readonly string[], first: number, last: number) {
  const covered = new Set(sheet.columns.slice(first, last + 1).map(({ name }) => name));
  const kept = hidden.filter((name) => !covered.has(name));
  return kept.length === hidden.length ? hidden : kept;
}
