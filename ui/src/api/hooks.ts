import type { HookDeclaration, HookStatus, Polling, Status } from '../types';
import { adminUrl, getJson } from './http';

export function listHooks(server: string) {
  return getJson<HookDeclaration[]>(adminUrl(server, '/hooks'));
}

export function getHook(server: string, name: string) {
  return getJson<HookDeclaration>(adminUrl(server, `/hooks/${encodeURIComponent(name)}`));
}

export async function getStatus(server: string): Promise<Status> {
  const { hooks, notifications } = await getJson<{ hooks: HookStatus[]; notifications: { instance: Polling } }>(adminUrl(server, '/status'));
  return { hooks, polling: notifications.instance, readAt: Date.now() };
}
