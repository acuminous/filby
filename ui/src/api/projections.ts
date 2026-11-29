import type { ChangeSet, Document, OpenApi, Page, ProjectionSummary } from '../types';
import { adminUrl, apiUrl, get, getJson, parseLink } from './http';

export function listProjections(server: string) {
  return getJson<ProjectionSummary[]>(adminUrl(server, '/projections'));
}

export function getOpenApi(server: string) {
  return getJson<OpenApi>(apiUrl(server, '/openapi.json'));
}

export function getChangeLog(server: string, name: string, version: number) {
  return getJson<ChangeSet[]>(changeLogUrl(server, name, version));
}

export function changeLogUrl(server: string, name: string, version: number) {
  return apiUrl(server, `/changelog?${new URLSearchParams({ projection: name, version: String(version) })}`);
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
  return apiUrl(server, `/projections/${encodeURIComponent(name)}/v${version}?${params}`);
}
