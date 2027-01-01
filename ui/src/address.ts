import { keysOf } from './filters';
import type { ProjectionParameter } from './types';

export const VIEWS = ['table', 'json', 'csv'] as const;

export type View = (typeof VIEWS)[number];

export const PARTS = ['delta', 'aggregate'] as const;

export type Part = (typeof PARTS)[number];

const PAGING = ['fby_page', 'fby_page_size'];
export const KEYS = ['fby_after', 'fby_before'];
const RECORDS = [...KEYS, 'fby_page_size'];
// Filby rejects a declared parameter whose name begins with fby_, so the page's own parameters cannot be mistaken for a filter.
const DOCUMENTS = ['fby_view', 'fby_open'];
const OWN = ['fby_part', ...DOCUMENTS];

export function viewIn(query: URLSearchParams): View {
  return VIEWS.find((view) => view === query.get('fby_view')) ?? 'table';
}

export function partIn(query: URLSearchParams): Part {
  return PARTS.find((part) => part === query.get('fby_part')) ?? 'aggregate';
}

export function withView(query: URLSearchParams, view: View) {
  const next = new URLSearchParams(query);
  if (view === 'table') next.delete('fby_view');
  else next.set('fby_view', view);
  return next;
}

export function withPart(query: URLSearchParams, part: Part) {
  const next = new URLSearchParams(query);
  if (part === 'aggregate') next.delete('fby_part');
  else next.set('fby_part', part);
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
  const last = [...KEYS, ...PAGING, ...OWN];
  const others = [...new Set(query.keys())].filter((key) => !declared.includes(key) && !last.includes(key));
  return new URLSearchParams([...declared, ...others, ...last].flatMap((key) => query.getAll(key).map((value) => [key, value])));
}

export function canonical(query: URLSearchParams) {
  const entries = [...query].sort(([name, value], [otherName, otherValue]) => compare(name, otherName) || compare(value, otherValue));
  return new URLSearchParams(entries.filter(([name, value], index) => name !== entries[index - 1]?.[0] || value !== entries[index - 1]?.[1]));
}

function compare(a: string, b: string) {
  if (a < b) return -1;
  return a > b ? 1 : 0;
}

// The path names the change set and the view names the format, so neither is taken from the query.
export function apiQuery(query: URLSearchParams) {
  const next = new URLSearchParams(query);
  for (const key of [...DOCUMENTS, 'fby_change_set_id', 'fby_format']) next.delete(key);
  if (viewIn(query) === 'csv') next.set('fby_format', 'csv');
  return canonical(once(next, [...PAGING, 'fby_at']));
}

function once(query: URLSearchParams, keys: string[]) {
  for (const key of keys) {
    const value = query.get(key);
    if (value !== null) query.set(key, value);
  }
  return query;
}

// An entity's change sets take its key fields and nothing else, so Filby's parameters and the page's own are left out.
export function keyQuery(query: URLSearchParams, parameters: ProjectionParameter[]) {
  return new URLSearchParams([...arrange(query, parameters)].filter(([key]) => !key.startsWith('fby_')));
}

// The view names the format, as it does for a projection's documents.
export function recordsQuery(query: URLSearchParams, parameters: ProjectionParameter[], view: View = 'table') {
  const next = new URLSearchParams([...arrange(query, parameters)].filter(([key]) => !key.startsWith('fby_') || RECORDS.includes(key)));
  if (view === 'csv') next.set('fby_format', 'csv');
  return once(next, RECORDS);
}
