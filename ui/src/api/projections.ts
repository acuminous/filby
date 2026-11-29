import type { ChangeSet, Page, ProjectionChangeSet, ProjectionDeclaration, ProjectionSummary } from '../types';
import { adminUrl, apiUrl, get, getJson, parseLink } from './http';

export function listProjections(server: string) {
  return getJson<ProjectionSummary[]>(adminUrl(server, '/projections'));
}

export function openApiUrl(server: string) {
  return apiUrl(server, '/openapi.json');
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

export async function getDocuments(url: string): Promise<Page> {
  const response = await get(url);
  const links = parseLink(response.headers.get('Link'));
  return { body: await response.text(), total: Number(response.headers.get('X-Total-Count')), prev: 'prev' in links, next: 'next' in links };
}

export function documentsUrl(server: string, name: string, version: number, changeSetId: number, query: URLSearchParams) {
  return `${currentDocumentsUrl(server, name, version)}?${new URLSearchParams([['fby_change_set_id', String(changeSetId)], ...query])}`;
}

export function currentDocumentsUrl(server: string, name: string, version: number) {
  return apiUrl(server, `/projections/${encodeURIComponent(name)}/v${version}`);
}
