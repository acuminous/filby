import type { Level } from './structure';
import type { Document } from './types';

export type Column = { label: string; path: string[]; type: string };

export type Shape = { columns: Column[]; nests: { name: string; path: string[]; shape: Shape }[] };

type Carried = (item: { since: number | null }) => boolean;

// Filby leaves a field, nest or lookup out of the documents at change set ids below its since, and so does the table.
export function shapeOf(level: Level, changeSetId: number): Shape {
  const carried: Carried = ({ since }) => since === null || since <= changeSetId;
  const { fields, nests } = reach(level, carried);
  const prefixed = level.fields.some(carried) || level.levels.filter((child) => child.kind === 'lookup' && carried(child)).length > 1;
  return {
    columns: fields.map(({ path, type }) => ({ label: (prefixed || path.length === 1 ? path : path.slice(1)).join('.'), path, type })),
    nests: nests.map(({ path, level: nest }) => ({ name: path.join('.'), path, shape: shapeOf(nest, changeSetId) })),
  };
}

function reach(level: Level, carried: Carried, path: string[] = []): { fields: { path: string[]; type: string }[]; nests: { path: string[]; level: Level }[] } {
  const children = level.levels.filter(carried);
  const lookups = children.filter(({ kind }) => kind === 'lookup').map((lookup) => reach(lookup, carried, [...path, lookup.name ?? '']));
  return {
    fields: [...level.fields.filter(carried).map(({ name, type }) => ({ path: [...path, name], type })), ...lookups.flatMap((lookup) => lookup.fields)],
    nests: [...children.filter(({ kind }) => kind === 'nest').map((nest) => ({ path: [...path, nest.name ?? ''], level: nest })), ...lookups.flatMap((lookup) => lookup.nests)],
  };
}

export function inferShape(rows: Document[]): Shape {
  const names = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  return { columns: names.map((name) => ({ label: name, path: [name], type: '' })), nests: [] };
}

export function read(row: Document, path: string[]) {
  return path.reduce<unknown>((value, property) => (value as Document | null | undefined)?.[property], row);
}

export function rowsOf(value: unknown) {
  return Array.isArray(value) ? (value as Document[]) : [];
}
