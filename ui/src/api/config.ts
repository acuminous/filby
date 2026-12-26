import { basePath } from '../base';
import { type TimeFormat, timeFormat } from '../times';
import type { ReleaseTimings, Server } from '../types';
import { getJson } from './http';

export async function getServers(): Promise<Server[]> {
  const { servers, releases, timeFormat: format } = await getJson<{ servers: Server[]; releases?: ReleaseTimings; timeFormat?: TimeFormat }>(`${basePath()}/config.json`);
  timeFormat.value = format === 'precise' ? 'precise' : 'relative';
  return servers.map(({ id, name, service, environment, apiUrl, tour, driver, upstream }) => ({ id, name, ...(environment && { service, environment }), ...(apiUrl && { apiUrl }), ...(tour && { tour }), ...(driver && { driver }), ...(upstream && { upstream }), ...(driver && releases && { releases }) }));
}
