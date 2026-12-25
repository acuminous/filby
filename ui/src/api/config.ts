import { basePath } from '../base';
import type { ReleaseTimings, Server } from '../types';
import { getJson } from './http';

export async function getServers(): Promise<Server[]> {
  const { servers, releases } = await getJson<{ servers: Server[]; releases?: ReleaseTimings }>(`${basePath()}/config.json`);
  return servers.map(({ id, name, apiUrl, tour, driver, upstream }) => ({ id, name, ...(apiUrl && { apiUrl }), ...(tour && { tour }), ...(driver && { driver }), ...(upstream && { upstream }), ...(driver && releases && { releases }) }));
}
