import type { ChangeSet, ProjectionChangeSet, ProjectionDeclaration, ProjectionSummary } from '../types';
import { adminUrl, apiUrl, getJson, getPage } from './http';

export function listProjections(server: string) {
  return getJson<ProjectionSummary[]>(adminUrl(server, '/projections'));
}

export function getProjection(server: string, name: string, version: number) {
  return getJson<ProjectionDeclaration>(adminUrl(server, `/projections/${encodeURIComponent(name)}/v${version}`));
}

export function getChangeSets(server: string, name: string, version: number) {
  return getJson<ProjectionChangeSet[]>(adminUrl(server, `/projections/${encodeURIComponent(name)}/v${version}/change-sets`));
}

export function getChangeLog(server: string, name: string, version: number) {
  return getJson<ChangeSet[]>(apiUrl(server, `/changelog?${new URLSearchParams({ projection: name, version: String(version) })}`));
}

export function getDocuments(url: string) {
  return getPage(url);
}

export function documentsUrl(server: string, name: string, version: number, changeSetId: number, query: URLSearchParams) {
  return apiUrl(server, documentsRoute(name, version, changeSetId, query));
}

export function documentsRoute(name: string, version: number, changeSetId?: number, query = new URLSearchParams()) {
  const parameters = new URLSearchParams([...(changeSetId === undefined ? [] : [['fby_change_set_id', String(changeSetId)]]), ...query]);
  return `/projections/${encodeURIComponent(name)}/v${version}${parameters.size ? `?${parameters}` : ''}`;
}
