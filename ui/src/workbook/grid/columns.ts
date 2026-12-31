import type { Cell, Column } from '../values';
import { HEAD, type Tops } from './rows';

export const WIDTH = 168;
export const STAMP_WIDTH = 240;
export const NARROWEST = 48;
export const WIDEST = 640;
export const MARKER = 44;

const DIGIT = 7;
const ROOM = 20;
const NEAR = 1;
const SAMPLE = 16;

export type Shape = { marker: number; widths: readonly number[]; lefts: readonly number[]; frozen: number; edge: number; total: number };

export type Across = { left: number; width: number };

export type Box = { left: number; top: number; width: number; height: number };

export function widthFor(column: Pick<Column, 'zoned' | 'list'> | undefined) {
  return column?.zoned && !column.list ? STAMP_WIDTH : WIDTH;
}

export function markerWidth(rows: number) {
  return Math.max(MARKER, String(rows).length * DIGIT + 14);
}

export function shapeOf(widths: readonly number[], frozen: number, rows: number): Shape {
  const marker = markerWidth(rows);
  const lefts: number[] = [];
  let left = marker;
  let edge = marker;
  widths.forEach((width, column) => {
    lefts.push(left);
    left += width;
    if (column < frozen) edge = left;
  });
  return { marker, widths, lefts, frozen: Math.min(frozen, widths.length), edge, total: left };
}

function span(shape: Shape, column: number) {
  const left = shape.lefts[column] ?? 0;
  return { left, right: left + (shape.widths[column] ?? 0) };
}

export function offScreen(shape: Shape, { left, width }: Across) {
  const start = left + shape.edge;
  const end = left + width;
  const found = { left: 0, right: 0 };
  for (let column = shape.frozen; column < shape.widths.length; column++) {
    const at = span(shape, column);
    if (at.right <= start + NEAR) found.left++;
    else if (at.left >= end - NEAR) found.right++;
  }
  return found;
}

export function turned(shape: Shape, { left }: Across, direction: 1 | -1) {
  const start = left + shape.edge;
  let found: number | undefined;
  for (let column = shape.frozen; column < shape.widths.length; column++) {
    const at = span(shape, column).left;
    if (direction === 1 && at > start + NEAR) return at - shape.edge;
    if (direction === -1 && at < start - NEAR) found = at - shape.edge;
  }
  return found;
}

export function revealed(shape: Shape, column: number, { left, width }: Across) {
  if (column < shape.frozen || column >= shape.widths.length) return left;
  const at = span(shape, column);
  if (at.left < left + shape.edge) return at.left - shape.edge;
  if (at.right > left + width) return Math.min(at.left - shape.edge, at.right - width);
  return left;
}

export function boxOf(shape: Shape, tops: Tops, row: number, column: number): Box {
  const at = span(shape, column);
  const top = tops[row] ?? 0;
  return { left: at.left, top: HEAD + top, width: at.right - at.left, height: (tops[row + 1] ?? top) - top };
}

export function widestLine(texts: Iterable<Cell>, measure: (text: string) => number, least = 0) {
  const advances = new Map<number, number>();
  const likeliest: { line: string; guess: number }[] = [];
  const consider = (line: string) => {
    let guess = 0;
    for (let at = 0; at < line.length; at++) {
      const code = line.charCodeAt(at);
      let advance = advances.get(code);
      if (advance === undefined) {
        advance = measure(line[at] as string);
        advances.set(code, advance);
      }
      guess += advance;
    }
    if (likeliest.length === SAMPLE && guess <= (likeliest[0]?.guess ?? 0)) return;
    const at = likeliest.findIndex((held) => held.guess >= guess);
    likeliest.splice(at === -1 ? likeliest.length : at, 0, { line, guess });
    if (likeliest.length > SAMPLE) likeliest.shift();
  };
  for (const text of texts) {
    if (text === null) continue;
    if (text.includes('\n')) for (const line of text.split('\n')) consider(line);
    else consider(text);
  }
  return likeliest.reduce((widest, { line }) => Math.max(widest, measure(line)), least);
}

export function fitted(widest: number) {
  return Math.max(NARROWEST, Math.min(WIDEST, Math.ceil(widest) + ROOM));
}
