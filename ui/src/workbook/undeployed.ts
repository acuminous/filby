import type { Reference } from '../types';

export type Touch = { operation: 'ADD_CHANGE_SET'; description: string; effective: string; entities: Reference[] } | { operation: 'ALTER_ENTITY' | 'DROP_ENTITY'; entities: Reference[] };

export type Undeployed = { namespace: string; level: number; name: string; link?: string; touched: { known: true; operations: Touch[] } | { known: false } };

export type Counting = { name: string; link?: string; entities: Reference[] | undefined };

export type Applied = { namespace: string; level: number };

export function highestApplied(applied: readonly Applied[]): Applied[] {
  const reached = new Map<string, number>();
  for (const { namespace, level } of applied) reached.set(namespace, Math.max(level, reached.get(namespace) ?? level));
  return [...reached].map(([namespace, level]) => ({ namespace, level }));
}

export function countingAgainst(undeployed: readonly Undeployed[], entities: readonly Reference[], effective: Date): Counting[] {
  const written = (touched: Reference) => entities.some(({ name, version }) => name === touched.name && version === touched.version);
  return undeployed.flatMap(({ name, link, touched }): Counting[] => {
    const described = { name, ...(link !== undefined && { link }) };
    if (!touched.known) return [{ ...described, entities: undefined }];
    const counting = touched.operations.filter((operation) => operation.operation !== 'ADD_CHANGE_SET' || Date.parse(operation.effective) <= effective.getTime()).flatMap((operation) => operation.entities.filter(written));
    const found = counting.filter((entity, index) => counting.findIndex((other) => other.name === entity.name && other.version === entity.version) === index);
    return found.length > 0 ? [{ ...described, entities: found }] : [];
  });
}
