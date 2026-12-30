import type { Selection } from '../sheet';

export type Point = { row: number; column: number };

export type Kind = 'cells' | 'rows' | 'columns' | 'all';

export type Selected = { kind: Kind; anchor: Point; focus: Point };

export type Bounds = { rows: number; columns: number };

export type Rect = { top: number; bottom: number; left: number; right: number };

export type Move =
  | { type: 'step'; rows: number; columns: number; extend: boolean }
  | { type: 'edge'; rows: number; columns: number; extend: boolean }
  | { type: 'home'; sheet: boolean; extend: boolean }
  | { type: 'end'; sheet: boolean; extend: boolean }
  | { type: 'page'; direction: 1 | -1; extend: boolean }
  | { type: 'all' };

export type Pressed = Pick<KeyboardEvent, 'key' | 'shiftKey' | 'metaKey' | 'ctrlKey' | 'altKey'>;

const ORIGIN: Point = { row: 0, column: 0 };

const ARROWS: Record<string, [number, number]> = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] };

export const START: Selected = { kind: 'cells', anchor: ORIGIN, focus: ORIGIN };

export const EVERYTHING: Selected = { kind: 'all', anchor: ORIGIN, focus: ORIGIN };

export function isMac(platform: string) {
  return /mac|iphone|ipad/i.test(platform);
}

export function cellAt(point: Point, from?: Selected): Selected {
  return { kind: 'cells', anchor: from ? from.anchor : point, focus: point };
}

export function rowsAt(row: number, from?: Selected): Selected {
  return { kind: 'rows', anchor: { row: from ? from.anchor.row : row, column: 0 }, focus: { row, column: 0 } };
}

export function columnsAt(column: number, from?: Selected): Selected {
  return { kind: 'columns', anchor: { row: 0, column: from ? from.anchor.column : column }, focus: { row: 0, column } };
}

function within(point: Point, { rows, columns }: Bounds): Point {
  return { row: Math.max(0, Math.min(rows - 1, point.row)), column: Math.max(0, Math.min(columns - 1, point.column)) };
}

export function clamped(selected: Selected, bounds: Bounds): Selected {
  return { kind: selected.kind, anchor: within(selected.anchor, bounds), focus: within(selected.focus, bounds) };
}

export function rangeOf({ kind, anchor, focus }: Selected, { rows, columns }: Bounds): Rect {
  const down = kind === 'columns' || kind === 'all';
  const across = kind === 'rows' || kind === 'all';
  return {
    top: down ? 0 : Math.min(anchor.row, focus.row),
    bottom: down ? rows - 1 : Math.min(rows - 1, Math.max(anchor.row, focus.row)),
    left: across ? 0 : Math.min(anchor.column, focus.column),
    right: across ? columns - 1 : Math.min(columns - 1, Math.max(anchor.column, focus.column)),
  };
}

export function holds({ top, bottom, left, right }: Rect, row: number, column: number) {
  return row >= top && row <= bottom && column >= left && column <= right;
}

export function moveFor(event: Pressed, mac: boolean): Move | undefined {
  const mod = mac ? event.metaKey : event.ctrlKey;
  if (event.altKey || (mac ? event.ctrlKey : event.metaKey)) return undefined;
  const extend = event.shiftKey;
  const arrow = ARROWS[event.key];
  if (arrow) return { type: mod ? 'edge' : 'step', rows: arrow[0], columns: arrow[1], extend };
  if (event.key === 'Home') return { type: 'home', sheet: mod, extend };
  if (event.key === 'End') return { type: 'end', sheet: mod, extend };
  if (mod) return event.key.toLowerCase() === 'a' && !extend ? { type: 'all' } : undefined;
  if (event.key === 'Tab') return { type: 'step', rows: 0, columns: extend ? -1 : 1, extend: false };
  if (event.key === 'Enter') return { type: 'step', rows: extend ? -1 : 1, columns: 0, extend: false };
  if (event.key === 'PageDown') return { type: 'page', direction: 1, extend };
  if (event.key === 'PageUp') return { type: 'page', direction: -1, extend };
  return undefined;
}

function target(focus: Point, move: Exclude<Move, { type: 'all' }>, { rows, columns }: Bounds, page: (row: number, direction: 1 | -1) => number): Point {
  if (move.type === 'step') return { row: focus.row + move.rows, column: focus.column + move.columns };
  if (move.type === 'edge') return { row: move.rows === 0 ? focus.row : move.rows > 0 ? rows - 1 : 0, column: move.columns === 0 ? focus.column : move.columns > 0 ? columns - 1 : 0 };
  if (move.type === 'home') return { row: move.sheet ? 0 : focus.row, column: 0 };
  if (move.type === 'end') return { row: move.sheet ? rows - 1 : focus.row, column: columns - 1 };
  return { row: page(focus.row, move.direction), column: focus.column };
}

export function moved(selected: Selected, move: Move, bounds: Bounds, page: (row: number, direction: 1 | -1) => number): Selected {
  if (move.type === 'all') return EVERYTHING;
  const { kind, anchor, focus } = clamped(selected, bounds);
  const to = within(target(focus, move, bounds, page), bounds);
  if (!move.extend) return cellAt(to);
  if (kind === 'all') return selected;
  if (kind === 'rows') return { kind, anchor, focus: { row: to.row, column: focus.column } };
  if (kind === 'columns') return { kind, anchor, focus: { row: focus.row, column: to.column } };
  return { kind, anchor, focus: to };
}

export function toSheet(selected: Selected, rows: readonly number[], columns: readonly number[], everyRow: boolean): Selection {
  const { top, bottom, left, right } = rangeOf(selected, { rows: rows.length, columns: columns.length });
  const down = selected.kind === 'columns' || selected.kind === 'all';
  const across = selected.kind === 'rows' || selected.kind === 'all';
  return { rows: down && everyRow ? 'all' : rows.slice(top, bottom + 1), columns: across ? 'all' : columns.slice(left, right + 1) };
}
