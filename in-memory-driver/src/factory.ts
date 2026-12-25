import type { DriverFactory, DriverServer } from '@filby/driver-interface';
import { createMemory } from './memory.js';
import type { Configuration, FactoryOptions, ServerConfiguration } from './types.js';

function upstreamFirst(servers: DriverServer[]): ServerConfiguration[] {
  const ordered: ServerConfiguration[] = [];
  const place = ({ id, upstream, source }: DriverServer) => {
    if (ordered.some((server) => server.name === id)) return;
    const before = servers.find((server) => server.id === upstream);
    if (before) place(before);
    ordered.push({ name: id, ...(upstream !== undefined && { upstream }), ...(source.branch !== undefined && { branch: source.branch as string }) });
  };
  servers.forEach(place);
  return ordered;
}

export const createFilbyDriver: DriverFactory<FactoryOptions> = ({ options, servers }) => {
  if (typeof options !== 'object' || options === null || Array.isArray(options)) throw new Error('The configuration of the in-memory driver is not valid: the options must be an object');
  if ('servers' in options) throw new Error('The configuration of the in-memory driver is not valid: Filby UI supplies the servers, so the options must not list them');
  const { seed, ...configuration } = options;
  return createMemory({ ...configuration, servers: upstreamFirst(servers) } as Configuration, seed).driver;
};
