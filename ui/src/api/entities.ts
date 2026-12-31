import type { Part } from '../address';
import type { Document, EntityChangeSet, EntityDeclaration, EntitySummary, ProjectionPaging } from '../types';
import type { Answer, Rows } from '../workbook/check';
import { adminUrl, getJson, getPage, parseJson, parseRows, post } from './http';

type OpenApi = { paths?: Record<string, { get?: { parameters?: { name: string; schema?: { default?: number; maximum?: number } }[] } }> };

const AGGREGATE = '/entities/{name}/v{version}/aggregate';

export function listEntities(server: string) {
  return getJson<EntitySummary[]>(adminUrl(server, '/entities'));
}

export function getEntity(server: string, name: string, version: number) {
  return getJson<EntityDeclaration>(adminUrl(server, entityRoute(name, version)));
}

export function getEntityChangeSets(server: string, name: string, version: number, query = new URLSearchParams(), signal?: AbortSignal) {
  return getJson<EntityChangeSet[]>(adminUrl(server, `${entityRoute(name, version)}/change-sets${query.size ? `?${query}` : ''}`), signal);
}

export async function getEntityPaging(server: string): Promise<ProjectionPaging | undefined> {
  const schema = await getPageSizeSchema(server);
  return schema?.default === undefined || schema.maximum === undefined ? undefined : { pageSize: schema.default, pageMax: schema.maximum };
}

export async function getPageMax(server: string) {
  return (await getPageSizeSchema(server))?.maximum;
}

async function getPageSizeSchema(server: string) {
  const { paths } = await getJson<OpenApi>(adminUrl(server, '/openapi.json'));
  return paths?.[AGGREGATE]?.get?.parameters?.find(({ name }) => name === 'fby_page_size')?.schema;
}

export async function getAggregatePage(server: string, name: string, version: number, changeSetId: number, page: number, size: number, signal?: AbortSignal) {
  const query = new URLSearchParams({ fby_page: String(page), fby_page_size: String(size) });
  const { body, total } = await getPage(recordsUrl(server, name, version, 'aggregate', changeSetId, query), signal);
  return { records: parseRows<Document>(body), total };
}

export async function preprocessRows(server: string, name: string, version: number, rows: Rows) {
  const response = await post(adminUrl(server, `${entityRoute(name, version)}/preprocess`), rows);
  return parseJson<Answer>(await response.text());
}

export function getRecords(url: string) {
  return getPage(url);
}

export function recordsUrl(server: string, name: string, version: number, part: Part, changeSetId: number, query: URLSearchParams) {
  return adminUrl(server, `${entityRoute(name, version)}/${part}?${new URLSearchParams([['fby_change_set_id', String(changeSetId)], ...query])}`);
}

function entityRoute(name: string, version: number) {
  return `/entities/${encodeURIComponent(name)}/v${version}`;
}
