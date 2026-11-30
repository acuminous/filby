import type { Part } from '../address';
import type { EntityChangeSet, EntityDeclaration, EntitySummary } from '../types';
import { adminUrl, getJson, getPage } from './http';

export function listEntities(server: string) {
  return getJson<EntitySummary[]>(adminUrl(server, '/entities'));
}

export function getEntity(server: string, name: string, version: number) {
  return getJson<EntityDeclaration>(adminUrl(server, entityRoute(name, version)));
}

export function getEntityChangeSets(server: string, name: string, version: number, query = new URLSearchParams()) {
  return getJson<EntityChangeSet[]>(adminUrl(server, `${entityRoute(name, version)}/change-sets${query.size ? `?${query}` : ''}`));
}

export function getRecords(url: string) {
  return getPage(url);
}

export function recordsUrl(server: string, name: string, version: number, part: Part, changeSetId: number, query: URLSearchParams) {
  return adminUrl(server, recordsRoute(name, version, part, changeSetId, query));
}

export function recordsRoute(name: string, version: number, part: Part, changeSetId: number, query: URLSearchParams) {
  return `${entityRoute(name, version)}/${part}?${new URLSearchParams([['fby_change_set_id', String(changeSetId)], ...query])}`;
}

function entityRoute(name: string, version: number) {
  return `/entities/${encodeURIComponent(name)}/v${version}`;
}
