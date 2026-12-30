import type { Change, Sheet } from '../sheet';
import { type Point, type Selected, cellAt, rowsAt } from './selection';

export function spanOf(list: readonly number[], rows: ReadonlySet<number>) {
  let top = -1;
  let bottom = -1;
  let missing = rows.size;
  for (let position = 0; position < list.length && missing > 0; position++) {
    if (!rows.has(list[position] as number)) continue;
    if (top === -1) top = position;
    bottom = position;
    missing--;
  }
  return top === -1 ? undefined : { top, bottom };
}

export function landing(sheet: Pick<Sheet, 'has'>, change: Change, before: readonly number[], after: readonly number[], visible: readonly number[], from: Point): Selected | undefined {
  if (change.rows.size === 0) return undefined;
  const acted = new Set(change.added);
  for (const { row } of change.cells) acted.add(row);
  for (const row of change.rows) if (!sheet.has(row)) acted.add(row);
  const rows = acted.size > 0 ? acted : change.rows;
  const span = spanOf(after, rows);
  if (!span) return cellAt({ row: Math.max(0, Math.min(after.length - 1, spanOf(before, rows)?.top ?? from.row)), column: from.column });
  let left = visible.length;
  let right = -1;
  if (change.added.length === 0) {
    const shown = new Map(visible.map((column, position) => [column, position]));
    for (const { column } of change.cells) {
      const position = shown.get(column);
      if (position === undefined) continue;
      if (position < left) left = position;
      if (position > right) right = position;
    }
  }
  if (right === -1) return rowsAt(span.top, rowsAt(span.bottom));
  return cellAt({ row: span.top, column: left }, cellAt({ row: span.bottom, column: right }));
}
