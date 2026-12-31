import type { ChangeSet, ProjectionChangeSet, ProjectionDeclaration, ProjectionSummary } from '../types';
import { canonical } from '../address';
import { KINDS, type Kind, type Offered } from '../choice';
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

type OpenApi = { paths?: Record<string, { get?: { parameters?: { name: string; schema?: { items?: { enum?: string[] } } }[] } }> };

export async function getOffered(server: string, name: string, version: number): Promise<Offered> {
  const { paths } = await getJson<OpenApi>(apiUrl(server, '/openapi.json'));
  const parameters = paths?.[projectionRoute(name, version)]?.get?.parameters ?? [];
  const names = (kind: Kind) => parameters.find((parameter) => parameter.name === `fby_${kind}`)?.schema?.items?.enum ?? [];
  return Object.fromEntries(KINDS.map((kind) => [kind, names(kind)])) as Offered;
}

export function getDocuments(url: string) {
  return getPage(url);
}

export function documentsUrl(server: string, name: string, version: number, changeSetId: number, query: URLSearchParams) {
  return apiUrl(server, documentsRoute(name, version, changeSetId, query));
}

export function documentsRoute(name: string, version: number, changeSetId: number, query: URLSearchParams) {
  return `${projectionRoute(name, version)}?${canonical(new URLSearchParams([['fby_change_set_id', String(changeSetId)], ...query]))}`;
}

function projectionRoute(name: string, version: number) {
  return `/projections/${encodeURIComponent(name)}/v${version}`;
}
