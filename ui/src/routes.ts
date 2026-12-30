import { basePath } from './base';

export const KINDS = ['projections', 'entities', 'enums', 'hooks'] as const;

export type Kind = (typeof KINDS)[number];

export const LABELS: Record<Kind, string> = { projections: 'Projections', entities: 'Entities', enums: 'Enums', hooks: 'Hooks' };

export const PROJECTION_TABS = ['timeline', 'design', 'hooks'] as const;

export type ProjectionTab = (typeof PROJECTION_TABS)[number];

export const ENTITY_TABS = ['timeline', 'design'] as const;

export type EntityTab = (typeof ENTITY_TABS)[number];

export function pattern(path: string) {
  return `${basePath()}${path}`;
}

export function homePath() {
  return `${basePath()}/`;
}

export function indexPath(server: string, kind: Kind) {
  return `${basePath()}/${encodeURIComponent(server)}/${kind}`;
}

export function releasesPath(server: string) {
  return `${basePath()}/${encodeURIComponent(server)}/releases`;
}

export function workbookPath(server: string) {
  return `${basePath()}/${encodeURIComponent(server)}/workbook`;
}

export function entityPath(server: string, name: string, version: number, tab: EntityTab = 'timeline', query?: URLSearchParams) {
  return `${indexPath(server, 'entities')}/${encodeURIComponent(name)}/v${version}${tab === 'timeline' ? '' : `/${tab}`}${search(query)}`;
}

export function entityDataPath(server: string, name: string, version: number, changeSetId: number, query?: URLSearchParams) {
  return `${entityPath(server, name, version)}/change-sets/${changeSetId}${search(query)}`;
}

export function enumPath(server: string, name: string) {
  return `${indexPath(server, 'enums')}/${encodeURIComponent(name)}`;
}

export function hookPath(server: string, name: string) {
  return `${indexPath(server, 'hooks')}/${encodeURIComponent(name)}`;
}

export function changeSetsPath(server: string, name: string, version: number) {
  return `${indexPath(server, 'projections')}/${encodeURIComponent(name)}/v${version}`;
}

export function projectionPath(server: string, name: string, version: number, tab: ProjectionTab) {
  return `${changeSetsPath(server, name, version)}${tab === 'timeline' ? '' : `/${tab}`}`;
}

export function documentsPath(server: string, name: string, version: number, changeSetId: number, query?: URLSearchParams) {
  return `${changeSetsPath(server, name, version)}/change-sets/${changeSetId}${search(query)}`;
}

export function serverIn(path: string) {
  return segments(path)[0];
}

export function kindIn(path: string) {
  const [server, kind] = segments(path);
  return KINDS.find((candidate) => candidate === (server === undefined ? 'projections' : kind));
}

export function releasesIn(path: string) {
  return segments(path)[1] === 'releases';
}

export function workbookIn(path: string) {
  return segments(path)[1] === 'workbook';
}

export function parseVersion(segment: string) {
  const match = segment.match(/^v(\d+)$/);
  return match ? Number(match[1]) : undefined;
}

function search(query: URLSearchParams | undefined) {
  return query?.size ? `?${query}` : '';
}

function segments(path: string) {
  return path.slice(basePath().length).split('/').filter(Boolean);
}
