import { useMemo } from 'preact/hooks';

import { getServers } from './api/config';
import { getEntity, getEntityChangeSets, listEntities } from './api/entities';
import { listEnums } from './api/enums';
import { getStatus, listHooks } from './api/hooks';
import { getChangeLog, listProjections } from './api/projections';
import { type Resource, useResource } from './hooks';
import { shared, useShared } from './store';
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

const changeSetCounts = shared('change-set-counts', async (server): Promise<Record<string, number>> => {
  const projections = latest((await lists.get(server)).projections);
  const changeLogs = await Promise.all(projections.map(({ name, version }) => getChangeLog(server, name, version)));
  return Object.fromEntries(projections.map(({ name }, index) => [name, changeLogs[index]?.length ?? 0]));
});

export function useServers() {
  return useShared(servers, '');
}

export function useLists(server: string) {
  return useShared(lists, server);
}

export function useStatus(server: string) {
  return useShared(status, server);
}

export function useEntities(server: string) {
  return useShared(entities, server);
}

export function useChangeSetCounts(server: string) {
  return useShared(changeSetCounts, server);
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
