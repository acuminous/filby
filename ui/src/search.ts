import { type Lists, latest, usedBy } from './model';
import { changeSetsPath, entityPath, enumPath, hookPath } from './routes';
import type { EntityDeclaration } from './types';

export type Result = { label: string; detail?: string; mono?: boolean; href: string };

export type Group = { title: string; results: Result[] };

export const MINIMUM_LENGTH = 2;

export function search(server: string, lists: Lists | undefined, entities: EntityDeclaration[] | undefined, text: string): Group[] {
  const term = text.trim().toLowerCase();
  if (term.length < MINIMUM_LENGTH) return [];
  const matches = (value: string) => value.toLowerCase().includes(term);
  const named = <T extends { name: string }>(items: T[] = []) => items.filter(({ name }) => matches(name));
  const groups: Group[] = [
    { title: 'Projections', results: named(latest(lists?.projections ?? [])).map(({ name, version }) => ({ label: name, detail: `v${version}`, href: changeSetsPath(server, name, version) })) },
    { title: 'Entities', results: named(latest(lists?.entities ?? [])).map(({ name, version }) => ({ label: name, detail: `v${version}`, href: entityPath(server, name, version) })) },
    { title: 'Enums', results: (lists?.enums ?? []).filter(({ name, declaredName = name }) => matches(name) || matches(declaredName)).map(({ name, declaredName = name }) => ({ label: declaredName, detail: declaredName === name ? undefined : name, href: enumPath(server, name) })) },
    { title: 'Hooks', results: named(lists?.hooks).map(({ name, event }) => ({ label: name, detail: event, mono: true, href: hookPath(server, name) })) },
    { title: 'Fields', results: (entities ?? []).flatMap((entity) => named(entity.fields).map(({ name }) => ({ label: name, detail: `${entity.name} · served by ${usedBy(entity).join(', ') || 'no projection'}`, mono: true, href: entityPath(server, entity.name, entity.version, 'design') }))) },
    { title: 'Enum values', results: (lists?.enums ?? []).flatMap(({ name, declaredName = name, values }) => values.filter(({ value }) => matches(value)).map(({ value }) => ({ label: value, detail: declaredName, href: enumPath(server, name) }))) },
  ];
  return groups.filter(({ results }) => results.length > 0);
}
