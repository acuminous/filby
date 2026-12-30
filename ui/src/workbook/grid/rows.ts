import type { Cell } from '../values';

export const HEAD = 28;
export const LINE = 20;
export const SPARE = 8;
export const OVERSCAN = 8;

const LINE_FEED = 10;
const LINE_SEPARATOR = 0x2028;
const PARAGRAPH_SEPARATOR = 0x2029;

export type Tops = Float64Array;

export type Drawn = { start: number; end: number };

export function linesIn(text: Cell | undefined) {
  if (text === null || text === undefined) return 1;
  let lines = 1;
  for (let at = 0; at < text.length; at++) {
    const code = text.charCodeAt(at);
    if (code === LINE_FEED || code === LINE_SEPARATOR || code === PARAGRAPH_SEPARATOR) lines++;
  }
  return lines;
}

export function linesOf(cells: readonly Cell[], columns: readonly number[]) {
  let most = 1;
  for (const column of columns) {
    const lines = linesIn(cells[column]);
    if (lines > most) most = lines;
  }
  return most;
}

export function heightOf(lines: number) {
  return lines * LINE + SPARE;
}

export class RowLines {
  #held = new Map<number, number>();

  forget(rows?: Iterable<number>) {
    if (!rows) this.#held.clear();
    else for (const row of rows) this.#held.delete(row);
  }

  resized(cells: Iterable<{ row: number; column: number }>, inCell: (row: number, column: number) => number, inRow: (row: number) => number) {
    let resized = false;
    for (const { row, column } of cells) {
      const held = this.#held.get(row);
      if (held === undefined) continue;
      const lines = inCell(row, column);
      if (lines === held) continue;
      const now = lines > held ? lines : inRow(row);
      if (now === held) continue;
      this.#held.set(row, now);
      resized = true;
    }
    return resized;
  }

  tops(rows: readonly number[], count: (row: number) => number): Tops {
    const tops = new Float64Array(rows.length + 1);
    for (let position = 0; position < rows.length; position++) {
      const row = rows[position] as number;
      let lines = this.#held.get(row);
      if (lines === undefined) {
        lines = count(row);
        this.#held.set(row, lines);
      }
      tops[position + 1] = (tops[position] as number) + heightOf(lines);
    }
    return tops;
  }
}

export function totalOf(tops: Tops) {
  return tops[tops.length - 1] ?? 0;
}

export function rowAt(tops: Tops, y: number) {
  let low = 0;
  let high = tops.length - 2;
  while (low < high) {
    const middle = (low + high + 1) >> 1;
    if ((tops[middle] as number) <= y) low = middle;
    else high = middle - 1;
  }
  return Math.max(0, low);
}

export function drawnAt(tops: Tops, top: number, height: number, spare = OVERSCAN): Drawn {
  const count = tops.length - 1;
  if (count === 0) return { start: 0, end: 0 };
  return { start: Math.max(0, rowAt(tops, top) - spare), end: Math.min(count, rowAt(tops, top + Math.max(0, height)) + 1 + spare) };
}

export function pageFrom(tops: Tops, row: number, direction: 1 | -1, height: number) {
  const last = tops.length - 2;
  if (last < 0) return 0;
  const from = Math.max(0, Math.min(last, row));
  const landed = rowAt(tops, (tops[from] as number) + direction * height);
  if (direction === 1) return Math.min(last, Math.max(from + 1, landed));
  return Math.max(0, Math.min(from - 1, landed));
}
