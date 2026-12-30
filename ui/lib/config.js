import { readFile } from 'node:fs/promises';
import { findPackageJSON } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

import { validateConfig } from './validate-config.js';

const DEFAULT_PORT = 4000;
const HIGHEST_PORT = 65535;

export async function configure(args, env) {
  const { values } = parseArgs({ args, options: { config: { type: 'string' }, env: { type: 'string' } } });
  if (values.config === undefined) throw new Error("Missing option '--config'");
  if (values.env !== undefined) loadEnvFile(values.env);
  return { options: await load(values.config), port: toPort(env.PORT), ...(env.HOST && { host: env.HOST }) };
}

export function usage() {
  return [
    'Usage: filby-ui --config <file> [--env <file>]',
    '',
    'Serves a UI for the Filby applications that the file lists.',
    'The file holds the configuration as JSON:',
    '',
    '  { "spaces": [{ "name": "Park DB", "environments": [{ "name": "Production", "url": "https://refdata.example.com" }] }] }',
    '',
    'A relative path is taken from the working directory.',
    'Use --env to name a file of environment variables, such as the secrets a driver or a session store reads.',
    'A variable that is already set keeps its value.',
    'Set PORT to the port the UI should listen on (default 4000).',
    'Set HOST to the address the UI should listen on (default every address of the machine).',
    'For example: npx @filby/ui --config filby-ui.json',
  ].join('\n');
}

export async function load(file) {
  const location = resolve(file);
  const config = await read(file, location);
  validateConfig(config);
  return withSessionStore(await withDrivers(config, file, location), file, location);
}

function toPort(text) {
  if (!text) return DEFAULT_PORT;
  if (!/^\d+$/.test(text) || Number(text) > HIGHEST_PORT) throw new Error(`PORT must be a whole number from 0 to ${HIGHEST_PORT}, and it is '${text}'`);
  return Number(text);
}

function loadEnvFile(file) {
  try {
    process.loadEnvFile(file);
  } catch (err) {
    throw new Error(`Cannot read env file '${file}': ${err.message}`);
  }
}

async function read(file, location) {
  const text = await readFile(location, 'utf8').catch((err) => {
    throw new Error(`Cannot read config '${file}': ${err.message}`);
  });
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new Error(`Config '${file}' is not JSON: ${err.message}`);
  }
}

async function withDrivers(config, file, location) {
  const names = [...new Set(config.spaces.flatMap((space) => space.source?.driver ?? []))];
  if (names.length === 0) return config;
  const drivers = {};
  for (const name of names) drivers[name] = { factory: await importFactory(name, file, location), options: config.drivers?.[name] ?? {} };
  return { ...config, drivers: { ...config.drivers, ...drivers } };
}

async function withSessionStore(config, file, location) {
  const store = config.sessions?.store;
  if (store === undefined) return config;
  const { createFilbySessionStore } = await importPackage(store.package, file, location, 'session store');
  if (typeof createFilbySessionStore !== 'function') throw new Error(`The package '${store.package}' does not export createFilbySessionStore, so it cannot be loaded as a session store`);
  return { ...config, sessions: { ...config.sessions, store: { factory: createFilbySessionStore, options: store.options ?? {} } } };
}

async function importFactory(name, file, location) {
  const { createFilbyDriver } = await importPackage(name, file, location);
  if (typeof createFilbyDriver !== 'function') throw new Error(`The package '${name}' does not export createFilbyDriver, so it cannot be loaded as a driver`);
  return createFilbyDriver;
}

async function importPackage(name, file, location, kind = 'driver') {
  const failures = [];
  for (const specifier of [() => entryBeside(name, location), () => name]) {
    try {
      return await import(await specifier());
    } catch (err) {
      if (!isUnresolved(err)) throw new Error(`The ${kind} '${name}' could not be loaded: ${err.message}`);
      failures.push(err);
    }
  }
  const broken = failures.find((err) => !isMissing(err, name));
  if (broken) throw new Error(`The ${kind} '${name}' could not be loaded: ${broken.message}`);
  throw new Error(`The ${kind} '${name}' is not installed. Install it beside Filby UI with 'npm install ${name}', or add it when starting with npx: npx -p @filby/ui -p ${name} filby-ui --config ${file}`);
}

async function entryBeside(name, location) {
  const manifest = findPackageJSON(name, pathToFileURL(location));
  const { exports, main = 'index.js' } = JSON.parse(await readFile(manifest, 'utf8'));
  const entry = exports === undefined ? main : imported(exports['.'] ?? exports);
  if (typeof entry !== 'string') throw Object.assign(new Error(`The package '${name}' exports nothing that can be imported`), { code: 'ERR_PACKAGE_PATH_NOT_EXPORTED' });
  return new URL(entry, pathToFileURL(manifest)).href;
}

function imported(target) {
  if (typeof target === 'string' || target === null || target === undefined) return target;
  if (Array.isArray(target)) return imported(target[0]);
  const condition = ['import', 'node', 'default'].find((key) => key in target);
  return condition && imported(target[condition]);
}

function isUnresolved(err) {
  return ['MODULE_NOT_FOUND', 'ERR_MODULE_NOT_FOUND', 'ERR_PACKAGE_PATH_NOT_EXPORTED'].includes(err.code);
}

function isMissing(err, name) {
  return err.code !== 'ERR_PACKAGE_PATH_NOT_EXPORTED' && err.message.includes(`'${name}'`);
}
