import { createContext } from 'preact';
import { useContext } from 'preact/hooks';

import type { Server } from './types';

export const ServerContext = createContext<Server | undefined>(undefined);

export function useServer() {
  const server = useContext(ServerContext);
  if (!server) throw new Error('A screen was rendered outside a server');
  return server;
}

export function apiRequest({ apiUrl = '' }: Server, route: string) {
  return `${apiUrl}${route}`;
}

export function adminRequest({ adminUrl = '' }: Server, route: string) {
  return `${adminUrl}${route}`;
}
