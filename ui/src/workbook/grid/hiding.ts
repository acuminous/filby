import { plural } from '../../format';
import type { Sheet } from '../sheet';
import type { Rect } from './selection';

export type Hidden = { columns: number };

export type Refused = { did: 'pasted' | 'filled' | 'cleared' | 'cut'; cells: number; hidden: Hidden };

const held = new WeakMap<Sheet, readonly string[]>();

export function hiddenOf(sheet: Sheet): readonly string[] {
  return held.get(sheet) ?? [];
}

export function keepHidden(sheet: Sheet, hidden: readonly string[]) {
  held.set(sheet, hidden);
}

export function shownOf(sheet: Pick<Sheet, 'columns'>, hidden: readonly string[]) {
  return sheet.columns.flatMap(({ name }, index) => (hidden.includes(name) ? [] : [index]));
}

export function onScreen(visible: readonly number[], span: Rect) {
  return visible.slice(span.left, span.right + 1);
}

export function hiddenAmong(columns: readonly number[], visible: readonly number[]): Hidden {
  const shown = new Set(visible);
  return { columns: columns.filter((column) => !shown.has(column)).length };
}

export function crosses(hidden: Hidden) {
  return hidden.columns > 0;
}

export function refusal({ did, cells, hidden }: Refused) {
  return `0 of ${cells.toLocaleString()} ${cells === 1 ? 'cell' : 'cells'} ${did} · ${plural(hidden.columns, 'hidden column')}`;
}
