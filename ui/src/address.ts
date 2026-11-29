import { keysOf } from './filters';
import type { ProjectionParameter } from './types';

export const VIEWS = ['table', 'json', 'csv'] as const;

export type View = (typeof VIEWS)[number];

const PAGING = ['fby_page', 'fby_page_size'];
// Filby rejects a declared parameter whose name begins with fby_, so the page's own parameters cannot be mistaken for a filter.
const OWN = ['fby_view', 'fby_open'];

export function viewIn(query: URLSearchParams): View {
  return VIEWS.find((view) => view === query.get('fby_view')) ?? 'table';
}

export function withView(query: URLSearchParams, view: View) {
  const next = new URLSearchParams(query);
  if (view === 'table') next.delete('fby_view');
  else next.set('fby_view', view);
  return next;
}

export function openIn(query: URLSearchParams) {
  return query.getAll('fby_open');
}

export function withOpen(query: URLSearchParams, open: string[]) {
  const next = new URLSearchParams(query);
  next.delete('fby_open');
  for (const key of open) next.append('fby_open', key);
  return next;
}

export function toggle(open: string[], key: string) {
  if (!open.includes(key)) return [...open, key];
  return open.filter((other) => other !== key && !other.startsWith(`${key}.`));
}

export function arrange(query: URLSearchParams, parameters: ProjectionParameter[]) {
  const declared = parameters.flatMap(keysOf);
  const last = [...PAGING, ...OWN];
  const others = [...new Set(query.keys())].filter((key) => !declared.includes(key) && !last.includes(key));
  return new URLSearchParams([...declared, ...others, ...last].flatMap((key) => query.getAll(key).map((value) => [key, value])));
}

// The path names the change set and the view names the format, so neither is taken from the query.
export function apiQuery(query: URLSearchParams, parameters: ProjectionParameter[]) {
  const next = arrange(query, parameters);
  for (const key of [...OWN, 'fby_change_set_id', 'fby_format']) next.delete(key);
  if (viewIn(query) === 'csv') next.set('fby_format', 'csv');
  return next;
}
