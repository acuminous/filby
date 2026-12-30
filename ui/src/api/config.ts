import { basePath } from '../base';
import { type TimeFormat, timeFormat } from '../times';
import type { HookTimings, ReleaseTimings, Server, WorkbookSettings } from '../types';
import { getJson } from './http';

type Described = Server & { drafts?: { migrations: string } };

export async function getServers(): Promise<Server[]> {
  const { servers, hooks, releases, drafting, timeFormat: format } = await getJson<{ servers: Described[]; hooks?: HookTimings; releases?: ReleaseTimings; drafting?: Omit<WorkbookSettings, 'migrations'>; timeFormat?: TimeFormat }>(`${basePath()}/config.json`);
  timeFormat.value = format === 'precise' ? 'precise' : 'relative';
  return servers.map(({ id, name, space, environment, apiUrl, tour, driver, upstream, drafts }) => ({ id, name, space, environment, ...(apiUrl && { apiUrl }), ...(tour && { tour }), ...(driver && { driver }), ...(upstream && { upstream }), ...(hooks && { hooks }), ...(driver && releases && { releases }), ...(driver && drafts && drafting && { workbook: { ...drafting, migrations: drafts.migrations } }) }));
}
