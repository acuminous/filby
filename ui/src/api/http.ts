import { idleSeconds } from '../activity';
import { basePath } from '../base';
import type { Page } from '../types';

export class ApiError extends Error {
  status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export type Unservable = { path: (string | number)[]; value: string };

export class UnservableError extends ApiError {
  path: (string | number)[];
  value: string;

  constructor(status: number, message: string, { path, value }: Unservable) {
    super(status, message);
    this.path = path;
    this.value = value;
  }
}

export function adminUrl(server: string, path: string) {
  return `${basePath()}/servers/${encodeURIComponent(server)}/admin${path}`;
}

export function apiUrl(server: string, path: string) {
  return `${basePath()}/servers/${encodeURIComponent(server)}/api${path}`;
}

export async function get(url: string, signal?: AbortSignal) {
  const response = await fetch(url, { headers: { Accept: 'application/json', 'X-Filby-UI-Idle': String(idleSeconds()) }, ...(signal && { signal }) });
  if (response.ok) return response;
  throw await failure(response);
}

export async function post(url: string, body: unknown = {}, signal?: AbortSignal) {
  const response = await fetch(url, { method: 'POST', headers: { Accept: 'application/json', 'Content-Type': 'application/json', 'X-Filby-UI-Idle': String(idleSeconds()) }, body: JSON.stringify(body), ...(signal && { signal }) });
  if (response.ok) return response;
  throw await failure(response);
}

export async function getJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const response = await get(url, signal);
  return response.json();
}

export async function getPage(url: string, signal?: AbortSignal): Promise<Page> {
  const response = await get(url, signal);
  const links = parseLink(response.headers.get('Link'));
  return { body: await response.text(), total: Number(response.headers.get('X-Total-Count')), prev: 'prev' in links, next: 'next' in links };
}

export function parseJson<T>(body: string): T {
  try {
    return JSON.parse(body);
  } catch {
    throw new ApiError(0, 'The response is not JSON');
  }
}

export function parseRows<T>(body: string): T[] {
  const rows = parseJson<T[]>(body);
  if (!Array.isArray(rows)) throw new ApiError(0, 'The response is not a list');
  return rows;
}

export function parseLink(header: string | null): Record<string, string> {
  if (!header) return {};
  return Object.fromEntries(
    header.split(',').flatMap((entry) => {
      const match = entry.match(/<([^>]*)>\s*;\s*rel="([^"]*)"/);
      return match ? [[match[2] as string, match[1] as string]] : [];
    }),
  );
}

async function failure(response: Response) {
  const body = await response.json().catch(() => undefined);
  const message = typeof body?.error === 'string' ? body.error : response.statusText || `Request failed with status ${response.status}`;
  return Array.isArray(body?.path) && typeof body.value === 'string' ? new UnservableError(response.status, message, body) : new ApiError(response.status, message);
}
