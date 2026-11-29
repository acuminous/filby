import type { DeltaEntry, Document, EntityField } from './types';

export type Change = { kind: 'new' | 'updated' | 'again' | 'deleted'; record: Document; old: Document };

export function carriedAt(fields: EntityField[], changeSetId: number) {
  return fields.filter(({ since }) => since === null || since <= changeSetId);
}

// A record set again with the values it had has nothing that changed, so it shows what it repeated. The key says which record it is, and is repeated only when the entity has nothing else.
export function changeOf({ action, record, previous }: DeltaEntry, fields: EntityField[]): Change {
  if (action === 'DELETE') return { kind: 'deleted', record: previous ?? record, old: {} };
  if (!previous) return { kind: 'new', record, old: {} };
  const before = (shown: EntityField[]) => Object.fromEntries(shown.map(({ name }) => [name, previous[name] ?? null]));
  const changed = fields.filter(({ name }) => !same(record[name], previous[name]));
  if (changed.length > 0) return { kind: 'updated', record, old: before(changed) };
  const outside = fields.filter(({ key }) => !key);
  return { kind: 'again', record, old: before(outside.length > 0 ? outside : fields) };
}

function same(a: unknown, b: unknown) {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}
