import { plural } from '../../format';
import type { Sheet } from '../sheet';
import type { Rect } from './selection';

export type Hidden = { columns: number; rows: number };

type Listed = Pick<Sheet, 'rows' | 'changedRows' | 'status' | 'version'>;

export type Refused = { did: 'pasted' | 'filled' | 'cleared' | 'cut'; cells: number; hidden: Hidden };

const held = new WeakMap<Sheet, readonly string[]>();
const veiled = new WeakMap<Sheet, boolean>();
const lists = new WeakMap<Listed, { from: readonly number[]; version: number; rows: readonly number[] }>();

export function hiddenOf(sheet: Sheet): readonly string[] {
  return held.get(sheet) ?? [];
}

export function keepHidden(sheet: Sheet, hidden: readonly string[]) {
  held.set(sheet, hidden);
}

export function veiledOf(sheet: Sheet) {
  return veiled.get(sheet) ?? false;
}

export function keepVeiled(sheet: Sheet, on: boolean) {
  veiled.set(sheet, on);
}

export function listed(sheet: Listed, changedOnly: boolean, veiled: boolean): readonly number[] {
  const from = changedOnly ? sheet.changedRows() : sheet.rows;
  if (!veiled) return from;
  const kept = lists.get(sheet);
  if (kept?.from === from && kept.version === sheet.version) return kept.rows;
  const left = from.filter((row) => sheet.status(row) !== 'deleted');
  const rows = left.length === from.length ? from : left;
  lists.set(sheet, { from, version: sheet.version, rows });
  return rows;
}

export function deletedIn(sheet: Pick<Sheet, 'status'>, rows: readonly number[]) {
  return rows.filter((row) => sheet.status(row) === 'deleted');
}

export function hiddenRows(every: readonly number[], shown: readonly number[], { top, bottom }: Pick<Rect, 'top' | 'bottom'>, whole: boolean) {
  if (every.length === shown.length) return 0;
  if (whole) return every.length - shown.length;
  const last = Math.min(bottom, shown.length - 1);
  if (last <= top) return 0;
  return every.indexOf(shown[last] as number) - every.indexOf(shown[top] as number) - (last - top);
}

export function beneath(sheet: Pick<Sheet, 'status'>, before: readonly number[], after: readonly number[], position: number) {
  for (let at = position; at < before.length; at++) {
    if (sheet.status(before[at] as number) !== 'deleted') return Math.max(0, after.indexOf(before[at] as number));
  }
  return Math.max(0, after.length - 1);
}

export function shownOf(sheet: Pick<Sheet, 'columns'>, hidden: readonly string[]) {
  return sheet.columns.flatMap(({ name }, index) => (hidden.includes(name) ? [] : [index]));
}

export function onScreen(visible: readonly number[], span: Rect) {
  return visible.slice(span.left, span.right + 1);
}

export function hiddenAmong(columns: readonly number[], visible: readonly number[]) {
  const shown = new Set(visible);
  return columns.filter((column) => !shown.has(column)).length;
}

export function crosses(hidden: Hidden) {
  return hidden.columns > 0 || hidden.rows > 0;
}

export function refusal({ did, cells, hidden }: Refused) {
  const crossed = [...(hidden.columns > 0 ? [plural(hidden.columns, 'hidden column')] : []), ...(hidden.rows > 0 ? [plural(hidden.rows, 'hidden row')] : [])];
  return [`0 of ${cells.toLocaleString()} ${cells === 1 ? 'cell' : 'cells'} ${did}`, ...crossed].join(' · ');
}
