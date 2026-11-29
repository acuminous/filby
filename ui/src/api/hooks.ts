import type { HookDeclaration, HookStatus } from '../types';
import { adminUrl, getJson } from './http';

export function listHooks(server: string) {
  return getJson<HookDeclaration[]>(adminUrl(server, '/hooks'));
}

export function getHook(server: string, name: string) {
  return getJson<HookDeclaration>(adminUrl(server, `/hooks/${encodeURIComponent(name)}`));
}

export function getHookStatus(server: string, name: string) {
  return getJson<HookStatus>(adminUrl(server, `/hooks/${encodeURIComponent(name)}/status`));
}

export async function getStatus(server: string) {
  const { hooks } = await getJson<{ hooks: HookStatus[] }>(adminUrl(server, '/status'));
  return hooks;
}
