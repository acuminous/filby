import type { Access, Change, Refusal } from '@filby/driver-interface';

import { basePath } from '../base';
import type { Applied } from '../releases';
import type { Answer } from './drivers';
import { ApiError, adminUrl, getJson, getPage } from './http';

export type { Access, Change, Refusal };

export type Branches = { branch: string; upstream?: string };

const APPLIED_PAGE_SIZE = 1000;

export function getAccess(server: string) {
  return getJson<Access[]>(serverUrl(server, '/access'));
}

export function getBranches(server: string) {
  return getJson<Answer<Branches>>(serverUrl(server, '/branches'));
}

export function getChanges(server: string, page: number, size: number) {
  return getJson<Answer<{ items: Change[] }>>(serverUrl(server, `/changes?page=${page}&size=${size}`));
}

export class MalformedError extends ApiError {}

export async function getApplied(server: string, timeout: number): Promise<Applied[]> {
  const applied: Applied[] = [];
  for (let number = 1; ; number++) {
    const page = await getPage(adminUrl(server, `/migrations?fby_page=${number}&fby_page_size=${APPLIED_PAGE_SIZE}`), AbortSignal.timeout?.(timeout));
    applied.push(...parse(page.body));
    if (!page.next) return applied;
  }
}

function parse(body: string): Applied[] {
  try {
    const rows = JSON.parse(body);
    if (Array.isArray(rows)) return rows;
  } catch {}
  throw new MalformedError(0, 'The server did not list its applied migrations');
}

function serverUrl(server: string, path: string) {
  return `${basePath()}/servers/${encodeURIComponent(server)}${path}`;
}
