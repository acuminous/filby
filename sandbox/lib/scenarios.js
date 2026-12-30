import { readFile, readdir } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const SCENARIOS = fileURLToPath(new URL('../scenarios', import.meta.url));

const NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const AGO = /^-(\d+)([smhd])$/;
const RELATIVE = /^-\d+[a-z]*$/i;
const UNITS = { s: 1000, m: 60_000, h: 3_600_000, d: 86_400_000 };
const KEYS = ['description', 'extends', 'servers', 'users', 'access', 'changes', 'drafts', 'releases', 'state', 'faults', 'ui'];
const LISTS = ['changes', 'drafts', 'releases'];
const DRAFT_ACCESS = ['READ_CHANGES', 'READ_DRAFTS', 'CREATE_DRAFT', 'UPDATE_DRAFT', 'PROPOSE_DRAFT', 'APPROVE_DRAFT', 'MERGE_DRAFT', 'WITHDRAW_DRAFT'];
const RELEASE_ACCESS = ['READ_CHANGES', 'PROPOSE_RELEASE', 'APPROVE_RELEASE', 'MERGE_RELEASE', 'WITHDRAW_RELEASE'];

export async function listScenarios(directory = SCENARIOS) {
  const names = (await readdir(directory)).filter((file) => file.endsWith('.json')).map((file) => file.slice(0, -'.json'.length));
  return Promise.all(
    names.sort().map(async (name) => {
      const { description = '' } = await read(directory, name).catch((err) => ({ description: err.message }));
      return { name, description };
    }),
  );
}

export async function loadScenario(name, { directory = SCENARIOS, now = new Date() } = {}) {
  const merged = await merge(directory, name, []);
  const fail = (problem) => {
    throw new Error(`The scenario '${name}' ${problem}`);
  };
  const servers = toServers(merged.servers, fail);
  const users = merged.users;
  if (!Array.isArray(users) || users.length === 0) fail('names no users');
  const timed = dated({ changes: merged.changes ?? [], drafts: merged.drafts ?? [], releases: merged.releases ?? [], state: merged.state ?? {} }, now.getTime(), fail);
  for (const id of Object.keys(timed.state)) if (!servers.some((server) => server.id === id)) fail(`gives a state for '${id}', which is not the id of one of its servers`);
  return {
    name,
    description: merged.description ?? '',
    servers,
    users,
    access: merged.access ?? everything(servers, users),
    seed: { changes: timed.changes, drafts: timed.drafts, releases: timed.releases },
    state: timed.state,
    faults: toFaults(merged.faults ?? {}, fail),
    ui: merged.ui ?? {},
  };
}

export function toId(name) {
  return name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

async function merge(directory, name, seen) {
  if (seen.includes(name)) throw new Error(`The scenario '${seen[0]}' extends itself, through ${[...seen.slice(1), name].map((each) => `'${each}'`).join(' and ')}`);
  const scenario = await read(directory, name);
  for (const key of Object.keys(scenario)) if (!KEYS.includes(key)) throw new Error(`The scenario '${name}' holds '${key}', which is not one of ${KEYS.join(', ')}`);
  if (scenario.extends === undefined) return scenario;
  const base = await merge(directory, scenario.extends, [...seen, name]);
  const lists = Object.fromEntries(LISTS.map((key) => [key, [...(base[key] ?? []), ...(scenario[key] ?? [])]]));
  const ids = new Set([...Object.keys(base.state ?? {}), ...Object.keys(scenario.state ?? {})]);
  const state = Object.fromEntries([...ids].map((id) => [id, { ...base.state?.[id], ...scenario.state?.[id] }]));
  return { ...base, ...scenario, ...lists, state };
}

async function read(directory, name) {
  if (typeof name !== 'string' || !NAME.test(name)) throw new Error(`A scenario is named in lower case letters, digits and hyphens, and '${String(name)}' is not`);
  const text = await readFile(join(directory, `${name}.json`), 'utf8').catch(() => {
    throw new Error(`There is no scenario named '${name}'`);
  });
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new Error(`The scenario '${name}' is not valid JSON: ${err.message}`);
  }
}

function toServers(servers, fail) {
  if (!Array.isArray(servers) || servers.length === 0) fail('names no servers');
  const listed = servers.map(({ name, branch, from, url } = {}) => {
    if (typeof name !== 'string' || !toId(name)) fail('has a server with no name');
    return { id: toId(name), name, ...(branch !== undefined && { branch }), ...(from !== undefined && { from }), ...(url !== undefined && { url }) };
  });
  return listed.map(({ from, ...server }, index) => {
    const upstream = listed.find((each) => each.name === from);
    if (from !== undefined && !upstream) fail(`has the server '${server.name}' receiving releases from '${from}', which is not one of its servers`);
    if (upstream !== listed[index - 1]) fail(`has the server '${server.name}' ${from === undefined ? 'receiving no releases' : `receiving releases from '${from}'`}, and each server after the first receives its releases from the one before it`);
    return upstream ? { ...server, upstream: upstream.id } : server;
  });
}

function toFaults(faults, fail) {
  return Object.entries(faults).map(([operation, { kind, message, milliseconds } = {}]) => {
    if (kind !== 'FAIL' && kind !== 'SLOW') fail(`gives '${operation}' a fault of ${String(kind)}, which is not one of FAIL, SLOW`);
    return { operation, kind, message, milliseconds };
  });
}

function everything(servers, users) {
  const held = Object.fromEntries(servers.map(({ id, upstream }) => [id, upstream === undefined ? DRAFT_ACCESS : RELEASE_ACCESS]));
  return {
    nobody: Object.fromEntries(servers.map(({ id }) => [id, ['READ_CHANGES']])),
    users: Object.fromEntries(users.map(({ userName }) => [userName, held])),
  };
}

function dated(value, now, fail) {
  if (typeof value === 'string') {
    const [, amount, unit] = value.match(AGO) ?? [];
    if (amount === undefined && RELATIVE.test(value)) fail(`gives the time '${value}', which is not a number of seconds, minutes, hours or days, such as -90s, -90m, -90h or -90d`);
    return amount === undefined ? value : new Date(now - Number(amount) * UNITS[unit]).toISOString();
  }
  if (Array.isArray(value)) return value.map((each) => dated(each, now, fail));
  if (typeof value === 'object' && value !== null) return Object.fromEntries(Object.entries(value).map(([key, each]) => [key, dated(each, now, fail)]));
  return value;
}
