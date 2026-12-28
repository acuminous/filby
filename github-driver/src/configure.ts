import type { DriverServer } from '@filby/driver-interface';
import { createMemorySessionStore } from '@filby/driver-interface';
import parseDuration from 'parse-duration';
import { addressesFor, DEFAULT_HOST } from './addresses.js';
import type { Configuration, Environment, FactoryOptions, Folder, Server } from './types.js';

const known = ['repository', 'clientId', 'host', 'migrations', 'packageFile', 'requestTimeout'];
const DEFAULT_REQUEST_TIMEOUT = '30s';
const SHORTEST_TIMEOUT = 1000;
const LONGEST_TIMEOUT = 300_000;
const secrets = /secret|token|private|password/i;

function invalid(message: string): never {
  throw new Error(`The configuration of the GitHub driver is not valid: ${message}`);
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isText(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

function toPath(value: unknown, what: string): string {
  if (!isText(value)) invalid(`${what} must be a path within the repository`);
  const path = value.trim().replace(/^\.?\/+/, '').replace(/\/+$/, '');
  if (path === '' || path === '.' || path.split('/').includes('..')) invalid(`${what} must be a path within the repository, and '${value}' is not`);
  if (/[#?]/.test(path)) invalid(`${what} must not contain '#' or '?', and '${value}' does`);
  return path;
}

function toHost(host: unknown): string {
  if (host === undefined) return DEFAULT_HOST;
  const name = isText(host) ? host.trim().toLowerCase() : '';
  if (!/^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*(:\d+)?$/.test(name)) invalid("host must be the host name of your GitHub installation, such as 'github.example.com', with no 'https://' and no path");
  return name;
}

function toTimeout(requestTimeout: unknown): number {
  const timeout = typeof requestTimeout === 'string' ? parseDuration(requestTimeout) : null;
  if (timeout === null || !Number.isInteger(timeout) || timeout < SHORTEST_TIMEOUT || timeout > LONGEST_TIMEOUT) invalid("requestTimeout must be a whole number of milliseconds from 1 second to 5 minutes, such as '30s'");
  return timeout;
}

function toFolders(migrations: unknown): Folder[] {
  if (migrations === undefined) return [{ path: 'migrations', namespace: 'default' }];
  if (typeof migrations === 'string') return [{ path: toPath(migrations, 'migrations'), namespace: 'default' }];
  if (!Array.isArray(migrations) || migrations.length === 0) invalid('migrations must be a folder, or a list of folders that each have a namespace');
  const folders = migrations.map((each) => {
    if (!isObject(each)) invalid('each entry of migrations must be an object with a folder and a namespace');
    if (each.namespace !== undefined && !isText(each.namespace)) invalid('the namespace of a migrations folder must be text');
    return { path: toPath(each.folder, 'the folder of each entry of migrations'), namespace: each.namespace === undefined ? 'default' : each.namespace.trim() };
  });
  for (const [index, folder] of folders.entries()) {
    const earlier = folders.slice(0, index);
    if (earlier.some(({ namespace }) => namespace === folder.namespace)) invalid(`two migrations folders have the namespace '${folder.namespace}'`);
    if (earlier.some(({ path }) => path === folder.path || path.startsWith(`${folder.path}/`) || folder.path.startsWith(`${path}/`))) invalid(`the migrations folder '${folder.path}' is listed twice, or is inside another`);
  }
  return folders;
}

function toServers(servers: DriverServer[]): Server[] {
  if (servers.length === 0) invalid('no server names the driver in its source');
  const placed = servers.map(({ id, name, source, upstream }) => {
    if (!isText(source.branch)) invalid(`the source of the server '${name}' must give its branch`);
    const unknown = Object.keys(source).filter((key) => key !== 'branch');
    if (unknown.length > 0) invalid(`the source of the server '${name}' holds '${unknown[0]}', which the driver does not read`);
    return { id, branch: source.branch.trim(), ...(upstream !== undefined && { upstream }) };
  });
  for (const [index, server] of placed.entries()) {
    if (placed.slice(0, index).some(({ branch }) => branch === server.branch)) invalid(`two servers have the branch '${server.branch}'`);
  }
  for (const [index, { name, upstream }] of servers.entries()) {
    if (upstream === undefined) continue;
    if (!servers.some(({ id }) => id === upstream)) invalid(`the upstream of the server '${name}' is '${upstream}', which is not a server that names the driver in its source`);
    if (servers.slice(0, index).some((each) => each.upstream === upstream)) invalid(`two servers have the upstream '${upstream}'`);
  }
  const firsts = placed.filter(({ upstream }) => upstream === undefined);
  if (firsts.length !== 1) invalid(`the servers must form one pipeline with one first server, and ${firsts.length} servers have no upstream`);
  const reached = new Set<string>();
  for (let at = firsts[0]; at !== undefined; at = placed.find(({ upstream }) => upstream === at?.id)) reached.add(at.id);
  const stray = servers.find(({ id }) => !reached.has(id));
  if (stray) invalid(`the servers must form one pipeline, and the upstreams of the server '${stray.name}' never lead to the first server`);
  return placed;
}

export function configure(options: unknown, servers: DriverServer[], environment: Environment = {}): Configuration {
  if (!isObject(options)) invalid('the options must be an object');
  for (const key of Object.keys(options)) {
    if (secrets.test(key)) invalid(`the options hold '${key}'. A secret must not be given in a configuration file. The driver reads the client secret of the GitHub App from the environment variable FILBY_GITHUB_CLIENT_SECRET`);
    if (!known.includes(key)) invalid(`the options hold '${key}', which the driver does not read`);
  }
  const { repository, clientId, host, migrations, packageFile, requestTimeout = DEFAULT_REQUEST_TIMEOUT } = options as FactoryOptions;
  if (!isText(repository) || !/^[\w.-]+\/[\w.-]+$/.test(repository.trim())) invalid("repository must name a GitHub repository as 'owner/name'");
  if (!isText(clientId)) invalid('clientId must be the client id of your GitHub App');
  return {
    repository: repository.trim(),
    clientId: clientId.trim(),
    addresses: addressesFor(toHost(host)),
    folders: toFolders(migrations),
    packageFile: packageFile === undefined ? 'package.json' : toPath(packageFile, 'packageFile'),
    servers: toServers(servers),
    now: environment.now ?? Date.now,
    ...(isText(environment.clientSecret) && { clientSecret: environment.clientSecret.trim() }),
    sessionStore: environment.sessionStore ?? createMemorySessionStore(),
    requestTimeout: toTimeout(requestTimeout),
  };
}
