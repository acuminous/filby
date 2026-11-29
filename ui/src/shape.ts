import type { Level } from './structure';
import type { Document } from './types';

export type Column = { label: string; path: string[]; type: string };

export type Shape = { columns: Column[]; nests: { name: string; shape: Shape }[] };

// Filby leaves a field, nest or lookup out of the documents at change set ids below its since, and so does the table.
export function shapeOf(level: Level, changeSetId: number): Shape {
  const carried = ({ since }: { since: number | null }) => since === null || since <= changeSetId;
  const fields = level.fields.filter(carried);
  const lookups = level.levels.filter((child) => child.kind === 'lookup' && carried(child));
  const prefixed = fields.length > 0 || lookups.length > 1;
  return {
    columns: [
      ...fields.map(({ name, type }) => ({ label: name, path: [name], type })),
      ...lookups.flatMap(({ name: lookup = '', fields: looked }) => looked.filter(carried).map(({ name, type }) => ({ label: prefixed ? `${lookup}.${name}` : name, path: [lookup, name], type }))),
    ],
    nests: level.levels.filter((child) => child.kind === 'nest' && carried(child)).map((nest) => ({ name: nest.name ?? '', shape: shapeOf(nest, changeSetId) })),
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
