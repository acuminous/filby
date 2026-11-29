import type { EnumDeclaration } from '../types';
import { adminUrl, getJson } from './http';

export function listEnums(server: string) {
  return getJson<EnumDeclaration[]>(adminUrl(server, '/enums'));
}
