import type { Failed, Sheet } from '../sheet';

export type At = { row: number | undefined; column: number | undefined; whole: boolean };

export function indexAt(failures: readonly Failed[], { row, column, whole }: At) {
  if (row === undefined) return -1;
  const cell = whole || column === undefined ? -1 : failures.findIndex((failed) => failed.row === row && failed.column === column);
  return cell === -1 ? failures.findIndex((failed) => failed.row === row && failed.column === undefined) : cell;
}

export function beside(sheet: Pick<Sheet, 'rows' | 'positionOf'>, failures: readonly Failed[], at: At, direction: 1 | -1): Failed | undefined {
  const count = failures.length;
  const on = indexAt(failures, at);
  if (on !== -1) return failures[(on + direction + count) % count];
  const [first, last] = [new Map<number, number>(), new Map<number, number>()];
  for (const [index, { row }] of failures.entries()) {
    if (!first.has(row)) first.set(row, index);
    last.set(row, index);
  }
  const [from, to] = at.row === undefined ? [undefined, undefined] : [first.get(at.row), last.get(at.row)];
  if (from !== undefined && to !== undefined) {
    const column = at.column ?? -1;
    const here = failures.slice(from, to + 1);
    const next = direction === 1 ? here.find((failed) => failed.column === undefined || failed.column > column) : here.findLast((failed) => failed.column !== undefined && failed.column < column);
    if (next) return next;
  }
  const { rows } = sheet;
  const start = at.row === undefined ? -1 : sheet.positionOf(at.row);
  if (start !== -1) {
    for (let position = start + direction; position >= 0 && position < rows.length; position += direction) {
      const found = (direction === 1 ? first : last).get(rows[position] as number);
      if (found !== undefined) return failures[found];
    }
  }
  return direction === 1 ? failures[0] : failures[count - 1];
}

export function hiddenWithout(sheet: Pick<Sheet, 'columns'>, hidden: readonly string[], failures: readonly Failed[]) {
  const failing = new Set(failures.map(({ column }) => (column === undefined ? undefined : sheet.columns[column]?.name)));
  const kept = hidden.filter((name) => !failing.has(name));
  return kept.length === hidden.length ? hidden : kept;
}
