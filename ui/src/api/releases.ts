import type { Access, Change, Draft, Refusal, Waiting } from '@filby/driver-interface';

import { basePath } from '../base';
import type { Applied, Proposal, Unlinked } from '../releases';
import type { Applied as Deployed, Undeployed } from '../workbook/undeployed';
import type { ChangeSetFiles } from '../workbook/write';
import type { Answer } from './drivers';
import { ApiError, adminUrl, get, getJson, getPage, post } from './http';

export type { Access, Change, Draft, Refusal, Waiting };

export type Branches = { branch: string; upstream?: string };

export type Paged<Item> = { items: Item[]; more: boolean };

const APPLIED_PAGE_SIZE = 1000;
const ACTION_TIMEOUT = 30000;

export function getAccess(server: string) {
  return getJson<Access[]>(serverUrl(server, '/access'));
}

export function getBranches(server: string) {
  return getJson<Answer<Branches>>(serverUrl(server, '/branches'));
}

export function getChanges(server: string, page: number, size: number) {
  return getJson<Answer<Paged<Change>>>(serverUrl(server, `/changes?page=${page}&size=${size}`));
}

export function getNewestChanges(server: string) {
  return getJson<Answer<Paged<Change>>>(serverUrl(server, '/changes'));
}

export function getPackageVersions(server: string, changes: string[], timeout: number) {
  return getJson<Answer<{ items?: { id: string; version: string | null }[] }>>(serverUrl(server, `/package-versions?${changes.map((id) => `change=${encodeURIComponent(id)}`).join('&')}`), AbortSignal.timeout?.(timeout));
}

export function getDrafts(server: string, page: number, size: number) {
  return getJson<Answer<Paged<Draft>>>(serverUrl(server, `/drafts?page=${page}&size=${size}`));
}

export function getAvailable(server: string, page: number, size: number) {
  return getJson<Answer<Paged<Change>>>(serverUrl(server, `/available?page=${page}&size=${size}`));
}

export function getProposal(server: string) {
  return getJson<Answer<{ proposal?: Proposal }>>(serverUrl(server, '/proposal'));
}

export function getUnlinked(server: string) {
  return getJson<Answer<{ unlinked?: Unlinked }>>(serverUrl(server, '/unlinked'));
}

export function getWaiting(server: string) {
  return getJson<Answer<Waiting>>(serverUrl(server, '/waiting'));
}

export type Origin = { author: { name: string }; approver?: { name: string }; link?: string };

export async function getOrigin(server: string, file: string, timeout: number): Promise<Origin | undefined> {
  const [added, ...others] = (await getApplied(server, timeout)).filter((applied) => applied.file?.name === file);
  if (!added || others.length > 0) return undefined;
  const answer = await getJson<Answer<Origin>>(serverUrl(server, `/origin?${new URLSearchParams({ namespace: added.namespace, level: String(added.level) })}`));
  return answer.ok ? answer.value : undefined;
}

export function getUndeployed(server: string, deployed: Deployed[]) {
  const query = new URLSearchParams(deployed.map(({ namespace, level }) => ['deployed', `${namespace}@${level}`]));
  return getJson<Answer<{ items: Undeployed[] }>>(serverUrl(server, `/undeployed${query.size ? `?${query}` : ''}`));
}

export async function createDraft(server: string, draft: ChangeSetFiles & { proposed: boolean }): Promise<Answer<{ id: string; state: Draft['state'] }>> {
  const answer = await (await post(serverUrl(server, '/create-draft'), draft)).json().catch(() => undefined);
  if ((answer?.ok === true && typeof answer.value?.id === 'string') || (answer?.ok === false && typeof answer.refusal?.message === 'string')) return answer;
  throw new MalformedError(0, 'The answer could not be read');
}

export async function act(server: string, verb: 'update' | 'propose' | 'approve' | 'merge' | 'withdraw', target: { draft: string } | { upTo: string } | { release: string }): Promise<Answer<unknown>> {
  const control = new AbortController();
  const sent = post(serverUrl(server, `/${verb}-${'draft' in target ? 'draft' : 'release'}`), target, control.signal).then((response) => response.json().catch(() => undefined));
  sent.catch(() => {});
  let timer: ReturnType<typeof setTimeout> | undefined;
  const unanswered = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      control.abort();
      reject(new UnansweredError(0, `No answer within ${ACTION_TIMEOUT / 1000} seconds`));
    }, ACTION_TIMEOUT);
  });
  try {
    const answer = await Promise.race([sent, unanswered]);
    if (answer?.ok === true || (answer?.ok === false && typeof answer.refusal?.message === 'string')) return answer;
    throw new MalformedError(0, 'The answer could not be read');
  } finally {
    clearTimeout(timer);
  }
}

export class MalformedError extends ApiError {}

export class UnansweredError extends ApiError {}

export async function getApplied(server: string, timeout: number): Promise<Applied[]> {
  const applied: Applied[] = [];
  for (let number = 1; ; number++) {
    const page = await getPage(adminUrl(server, `/migrations?fby_page=${number}&fby_page_size=${APPLIED_PAGE_SIZE}`), AbortSignal.timeout?.(timeout));
    applied.push(...parse(page.body));
    if (!page.next) return applied;
  }
}

export async function getVersions(server: string, timeout: number): Promise<(string | null)[] | undefined> {
  const response = await get(adminUrl(server, '/instances'), AbortSignal.timeout?.(timeout)).catch((err) => {
    if (err instanceof ApiError && err.status === 404) return undefined;
    throw err;
  });
  if (!response) return undefined;
  const instances = await response.json().catch(() => undefined);
  if (!Array.isArray(instances)) throw new MalformedError(0, 'The server did not list its instances');
  return instances.map((instance) => {
    const version = instance?.version;
    if (version !== null && typeof version !== 'string') throw new MalformedError(0, 'The server did not list its instances');
    return version;
  });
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
