import { useMemo } from 'preact/hooks';

import { getServers } from './api/config';
import { getEntity, getEntityChangeSets, listEntities } from './api/entities';
import { listEnums } from './api/enums';
import { getStatus, listHooks } from './api/hooks';
import { getChangeLog, listProjections } from './api/projections';
import { type Resource, useResource } from './hooks';
import { failed, mark, renew, revisit, shared, useShared } from './store';
import type { EntityChangeSet, EntityDeclaration, EntitySummary, EnumDeclaration, HookDeclaration, ProjectionSummary } from './types';

export type Lists = { projections: ProjectionSummary[]; entities: EntitySummary[]; enums: EnumDeclaration[]; hooks: HookDeclaration[] };

export type Latest<T> = T & { versions: number };

const servers = shared('servers', getServers);

const lists = shared('lists', async (server): Promise<Lists> => {
  const [projections, entities, enums, hooks] = await Promise.all([listProjections(server), listEntities(server), listEnums(server), listHooks(server)]);
  return { projections, entities, enums, hooks };
});

const status = shared('status', getStatus);

const entities = shared('entities', async (server) => {
  const summaries = latest((await lists.get(server)).entities);
  return Promise.all(summaries.map(({ name, version }) => getEntity(server, name, version)));
});

const everyEntity = shared('every-entity', async (server) => {
  const [{ entities: summaries }, newest] = await Promise.all([lists.get(server), entities.get(server)]);
  return Promise.all(summaries.map(({ name, version }) => newest.find((entity) => entity.name === name && entity.version === version) ?? getEntity(server, name, version)));
});

const changeSetCounts = shared('change-set-counts', async (server) => countChangeSets(server, latest((await lists.get(server)).projections)));

const everyChangeSetCount = shared('every-change-set-count', async (server) => countChangeSets(server, (await lists.get(server)).projections));

async function countChangeSets(server: string, projections: ProjectionSummary[]): Promise<Record<string, number>> {
  const changeLogs = await Promise.all(projections.map(({ name, version }) => getChangeLog(server, name, version)));
  return Object.fromEntries(projections.map((projection, index) => [versioned(projection), changeLogs[index]?.length ?? 0]));
}

export function useServers() {
  return useShared(servers, '');
}

export function useLists(server: string) {
  return useShared(lists, server);
}

export function useStatus(server: string) {
  return useShared(status, server);
}

export function revisitStatus(server: string) {
  return revisit(status, server);
}

export function renewStatus(server: string) {
  return renew(status, server);
}

export function statusFailed(server: string) {
  return failed(status, server);
}

export function noteApplied(server: string, applied: { namespace: string; level: number }[]) {
  mark(
    server,
    applied
      .map(({ namespace, level }) => `${namespace}/${level}`)
      .sort()
      .join(' '),
    [status],
  );
}

export function useEntities(server: string, everyVersion = false) {
  return useShared(everyVersion ? everyEntity : entities, server);
}

export function useChangeSetCounts(server: string, everyVersion = false) {
  return useShared(everyVersion ? everyChangeSetCount : changeSetCounts, server);
}

export function versioned({ name, version }: { name: string; version: number }) {
  return `${name} v${version}`;
}

export function useEntity(server: string, name: string, version: number) {
  const source = useMemo(() => shared(`entities/${name}/v${version}`, async (scope) => (await entities.get(scope)).find((entity) => entity.name === name && entity.version === version) ?? getEntity(scope, name, version)), [name, version]);
  return useShared(source, server);
}

export function useMatchingChangeSets(server: string, { name, version }: EntityDeclaration, changeSets: EntityChangeSet[], filters: URLSearchParams): Resource<EntityChangeSet[]> {
  const narrowed = useResource(async () => (filters.size > 0 ? getEntityChangeSets(server, name, version, filters) : changeSets), `${server}/${name}/${version}?${filters}`);
  return filters.size > 0 ? narrowed : { status: 'ready', data: changeSets };
}

export function latest<T extends { name: string; version: number }>(items: T[]): Latest<T>[] {
  const found = new Map<string, Latest<T>>();
  for (const item of items) {
    const known = found.get(item.name);
    found.set(item.name, { ...(known && known.version > item.version ? known : item), versions: (known?.versions ?? 0) + 1 });
  }
  return [...found.values()];
}

export function everyVersion<T extends { name: string; version: number }>(items: T[]): Latest<T>[] {
  const position = new Map(items.map(({ name }, index) => [name, index]).reverse() as [string, number][]);
  return [...items].sort((a, b) => (position.get(a.name) ?? 0) - (position.get(b.name) ?? 0) || b.version - a.version).map((item) => ({ ...item, versions: 1 }));
}

export function usedBy(entity: EntityDeclaration) {
  return [...new Set(entity.projections.map(({ name }) => name))];
}

export function enumOf(type: string, enums: EnumDeclaration[]) {
  return enums.find(({ name }) => type === name || type === `${name}[]`);
}

export function uses(enumeration: EnumDeclaration, entities: EntityDeclaration[]) {
  return entities.flatMap((entity) => entity.fields.filter(({ type }) => enumOf(type, [enumeration])).map((field) => ({ entity, field })));
}

export function versionsOf(items: { name: string; version: number }[], name: string) {
  return items
    .filter((item) => item.name === name)
    .map(({ version }) => version)
    .sort((a, b) => a - b);
}
