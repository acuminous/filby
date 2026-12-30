import type { CellEdit, Sheet } from '../sheet';
import { type Point, type Rect, holds } from './selection';

export function stretched(rect: Rect, to: Point): Rect | undefined {
  if (to.row > rect.bottom) return { ...rect, bottom: to.row };
  if (to.row < rect.top) return { ...rect, top: to.row };
  if (to.column > rect.right) return { ...rect, right: to.column };
  if (to.column < rect.left) return { ...rect, left: to.column };
  return undefined;
}

const wrapped = (offset: number, size: number) => ((offset % size) + size) % size;

export function fillEdits(sheet: Pick<Sheet, 'cells' | 'isReadOnly'>, rows: readonly number[], columns: readonly number[], source: Rect, target: Rect): CellEdit[] {
  const height = source.bottom - source.top + 1;
  const width = source.right - source.left + 1;
  const held = Array.from({ length: height }, (_, down) => sheet.cells(rows[source.top + down] ?? Number.NaN));
  const edits: CellEdit[] = [];
  for (let position = target.top; position <= target.bottom; position++) {
    const row = rows[position];
    if (row === undefined) continue;
    const from = held[wrapped(position - source.top, height)] ?? [];
    for (let at = target.left; at <= target.right; at++) {
      if (holds(source, position, at)) continue;
      const column = columns[at];
      const origin = columns[source.left + wrapped(at - source.left, width)];
      if (column === undefined || origin === undefined || sheet.isReadOnly(row, column)) continue;
      edits.push({ row, column, value: from[origin] ?? null });
    }
  }
  return edits;
}
