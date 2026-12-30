import { basePath } from '../base';
import { type TimeFormat, timeFormat } from '../times';
import type { HookTimings, ReleaseTimings, Server, WorkbookSettings } from '../types';
import { getJson } from './http';

export async function getServers(): Promise<Server[]> {
  const { servers, hooks, releases, workbook, timeFormat: format } = await getJson<{ servers: Server[]; hooks?: HookTimings; releases?: ReleaseTimings; workbook?: WorkbookSettings; timeFormat?: TimeFormat }>(`${basePath()}/config.json`);
  timeFormat.value = format === 'precise' ? 'precise' : 'relative';
  return servers.map(({ id, name, space, environment, apiUrl, tour, driver, upstream }) => ({ id, name, space, environment, ...(apiUrl && { apiUrl }), ...(tour && { tour }), ...(driver && { driver }), ...(upstream && { upstream }), ...(hooks && { hooks }), ...(driver && releases && { releases }), ...(driver && !upstream && workbook && { workbook }) }));
}
