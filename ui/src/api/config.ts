import { basePath } from '../base';
import type { Server } from '../types';
import { getJson } from './http';

export async function getServers(): Promise<Server[]> {
  const { servers } = await getJson<{ servers: Server[] }>(`${basePath()}/config.json`);
  return servers.map(({ id, name, apiUrl, tour, driver, upstream }) => ({ id, name, ...(apiUrl && { apiUrl }), ...(tour && { tour }), ...(driver && { driver }), ...(upstream && { upstream }) }));
}
