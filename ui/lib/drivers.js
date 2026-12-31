import { interfaceVersion, isCompatible } from '@filby/driver-interface';

import { toId } from './servers.js';

const DRAFTING = ['createDraft', 'listUndeployed'];

export function createDrivers(servers, supplied = {}, stores = undefined) {
  const sourced = servers.filter((server) => server.source !== undefined).map((server) => ({ server, ...parse(server) }));

  const names = [...new Set(sourced.map(({ driver }) => driver))];
  for (const name of Object.keys(supplied)) if (!names.includes(name)) throw new Error(`The drivers option holds '${name}', which no space names in its source`);
  const drivers = names.map((name) => ({ id: toId(name), name, served: sourced.filter(({ driver }) => driver === name) }));
  for (const [index, driver] of drivers.entries()) {
    const earlier = drivers.slice(0, index).find(({ id }) => id === driver.id);
    if (earlier) throw new Error(`Drivers '${earlier.name}' and '${driver.name}' have the same id '${driver.id}'`);
  }

  const list = drivers.map(({ id, name, served }) => ({ id, name, driver: build(name, supplied[name], served, stores?.for(`driver/${id}`)) }));
  for (const { server, driver: name } of sourced.filter(({ server }) => server.drafts !== undefined)) {
    const { driver } = list.find((each) => each.name === name);
    if (DRAFTING.some((operation) => typeof driver[operation] !== 'function')) throw new Error(`The space '${server.space}' has drafts, and the driver '${name}' cannot create them`);
  }
  const placed = new Map(sourced.map(({ server, driver }) => [server.id, { driver: list.find(({ name }) => name === driver), upstream: server.upstream }]));
  return { list, of: (server) => placed.get(server.id) };
}

export function isFactory(entry) {
  return typeof entry === 'function' || (isObject(entry) && !isDriver(entry) && typeof entry.factory === 'function');
}

export function isDriver(entry) {
  return isObject(entry) && typeof entry.interfaceVersion === 'string' && typeof entry.capabilities === 'function';
}

function parse({ source }) {
  const { driver, ...rest } = source;
  return { driver, source: rest };
}

function build(name, entry, served, sessionStore) {
  if (entry === undefined) throw new Error(`Space '${served[0].server.space}' names the driver '${name}', which was not supplied in the drivers option`);
  if (!isDriver(entry) && !isFactory(entry)) throw new Error(`The driver '${name}' was given options and no factory`);
  const driver = isDriver(entry) ? entry : create(name, entry, served, sessionStore);
  if (!isCompatible(driver.interfaceVersion, interfaceVersion)) throw new Error(`The driver '${name}' was built against version ${driver.interfaceVersion} of @filby/driver-interface, which is not compatible with version ${interfaceVersion} that Filby UI uses`);
  return driver;
}

function create(name, entry, served, sessionStore) {
  const { factory, options = {} } = typeof entry === 'function' ? { factory: entry } : entry;
  const servers = served.map(({ server, source }) => ({ id: server.id, name: server.name, source, ...(server.upstream && { upstream: server.upstream }) }));
  const driver = factory({ options, servers, ...(sessionStore && { sessionStore }) });
  if (!isDriver(driver)) throw new Error(`The factory of the driver '${name}' did not return a driver`);
  return driver;
}

function isObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
