import { interfaceVersion, isCompatible } from '@filby/driver-interface';

import { fullName, toId } from './servers.js';

export function createDrivers(servers, supplied = {}, stores = undefined) {
  const sourced = servers.filter((server) => server.source !== undefined).map((server) => ({ server, ...parse(server) }));
  for (const each of sourced) each.upstream = upstreamOf(each, servers, sourced);
  for (const each of sourced) refuseCycle(each, sourced);

  const names = [...new Set(sourced.map(({ driver }) => driver))];
  for (const name of Object.keys(supplied)) if (!names.includes(name)) throw new Error(`The drivers option holds '${name}', which no server names in its source`);
  const drivers = names.map((name) => ({ id: toId(name), name, served: sourced.filter(({ driver }) => driver === name) }));
  for (const [index, driver] of drivers.entries()) {
    const earlier = drivers.slice(0, index).find(({ id }) => id === driver.id);
    if (earlier) throw new Error(`Drivers '${earlier.name}' and '${driver.name}' have the same id '${driver.id}'`);
  }

  const list = drivers.map(({ id, name, served }) => ({ id, name, driver: build(name, supplied[name], served, stores?.for(`driver/${id}`)) }));
  const placed = new Map(sourced.map(({ server, driver, upstream }) => [server.id, { driver: list.find(({ name }) => name === driver), upstream: upstream?.id }]));
  return { list, of: (server) => placed.get(server.id) };
}

export function isFactory(entry) {
  return typeof entry === 'function' || (isObject(entry) && !isDriver(entry) && typeof entry.factory === 'function');
}

export function isDriver(entry) {
  return isObject(entry) && typeof entry.interfaceVersion === 'string' && typeof entry.capabilities === 'function';
}

function parse({ source, service, upstream }) {
  const { driver, ...rest } = source;
  return { driver, source: rest, from: upstream && { name: service, environment: upstream } };
}

function upstreamOf({ server, driver, from }, servers, sourced) {
  if (from === undefined) return undefined;
  const named = fullName(from);
  const upstream = servers.find(({ service, environment }) => service === from.name && environment === from.environment);
  if (!upstream) throw new Error(`Server '${server.name}' receives releases from '${named}', which is not a server`);
  if (upstream === server) throw new Error(`Server '${server.name}' receives releases from itself`);
  const found = sourced.find((each) => each.server === upstream);
  if (!found) throw new Error(`Server '${server.name}' receives releases from '${named}', which has no source`);
  if (found.driver !== driver) throw new Error(`Server '${server.name}' receives releases from '${named}', which is on the driver '${found.driver}' and not '${driver}'`);
  return upstream;
}

function refuseCycle(start, sourced) {
  const through = [];
  for (let next = start.upstream; next !== undefined; next = sourced.find(({ server }) => server === next)?.upstream) {
    if (next === start.server) throw new Error(`Server '${start.server.name}' receives releases from itself, through ${through.map((name) => `'${name}'`).join(' and ')}`);
    if (through.includes(next.name)) return;
    through.push(next.name);
  }
}

function build(name, entry, served, sessionStore) {
  if (entry === undefined) throw new Error(`Server '${served[0].server.name}' names the driver '${name}', which was not supplied in the drivers option`);
  if (!isDriver(entry) && !isFactory(entry)) throw new Error(`The driver '${name}' was given options and no factory`);
  const driver = isDriver(entry) ? entry : create(name, entry, served, sessionStore);
  if (!isCompatible(driver.interfaceVersion, interfaceVersion)) throw new Error(`The driver '${name}' was built against version ${driver.interfaceVersion} of @filby/driver-interface, which is not compatible with version ${interfaceVersion} that Filby UI uses`);
  return driver;
}

function create(name, entry, served, sessionStore) {
  const { factory, options = {} } = typeof entry === 'function' ? { factory: entry } : entry;
  const servers = served.map(({ server, source, upstream }) => ({ id: server.id, name: server.name, source, ...(upstream && { upstream: upstream.id }) }));
  const driver = factory({ options, servers, ...(sessionStore && { sessionStore }) });
  if (!isDriver(driver)) throw new Error(`The factory of the driver '${name}' did not return a driver`);
  return driver;
}

function isObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
