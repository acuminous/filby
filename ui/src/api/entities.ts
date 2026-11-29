import type { EntityDeclaration, EntitySummary } from '../types';
import { adminUrl, getJson } from './http';

export function listEntities(server: string) {
  return getJson<EntitySummary[]>(adminUrl(server, '/entities'));
}

export function getEntity(server: string, name: string, version: number) {
  return getJson<EntityDeclaration>(adminUrl(server, `/entities/${encodeURIComponent(name)}/v${version}`));
}
