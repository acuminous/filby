import type { ChangeSet, Document, OpenApi, Page, ProjectionChangeSet, ProjectionDeclaration, ProjectionSummary } from '../types';
import { adminUrl, apiUrl, get, getJson, parseLink } from './http';

export function listProjections(server: string) {
  return getJson<ProjectionSummary[]>(adminUrl(server, '/projections'));
}

export function getOpenApi(server: string) {
  return getJson<OpenApi>(openApiUrl(server));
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

export async function getDocuments(server: string, name: string, version: number, changeSetId: number, query: URLSearchParams): Promise<Page> {
  const response = await get(documentsUrl(server, name, version, changeSetId, query));
  const documents: Document[] = await response.json();
  const total = Number(response.headers.get('X-Total-Count') ?? documents.length);
  return { documents, total, ...parseLink(response.headers.get('Link')) };
}

export function documentsUrl(server: string, name: string, version: number, changeSetId: number, query: URLSearchParams) {
  const params = new URLSearchParams(query);
  params.set('fby_change_set_id', String(changeSetId));
  return `${currentDocumentsUrl(server, name, version)}?${params}`;
}

export function currentDocumentsUrl(server: string, name: string, version: number) {
  return apiUrl(server, `/projections/${encodeURIComponent(name)}/v${version}`);
}
