import { access, constants, readFile } from 'node:fs/promises';
import { findPackageJSON } from 'node:module';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

import { isDriver, isFactory } from './drivers.js';

export async function configure(args, env) {
  const { values } = parseArgs({ args, options: { config: { type: 'string' } } });
  if (values.config === undefined) throw new Error("Missing option '--config'");
  return { options: await load(values.config), port: Number(env.PORT || 4000) };
}

export function usage() {
  return [
    'Usage: filby-ui --config <file>',
    '',
    'Serves a read-only UI for the Filby applications that the file lists.',
    'The file holds the options for createUi, as JSON or as the default export of a JavaScript module:',
    '',
    '  { "servers": [{ "name": "Production", "url": "https://refdata.example.com" }] }',
    '',
    'A relative path is taken from the working directory.',
    'Set PORT to the port the UI should listen on (default 4000).',
    'For example: npx @filby/ui --config filby-ui.json',
  ].join('\n');
}

export async function load(file) {
  const location = resolve(file);
  return withDrivers(await read(file, location), file, location);
}

async function read(file, location) {
  try {
    await access(location, constants.R_OK);
    const url = pathToFileURL(location).href;
    const module = file.endsWith('.json') ? await import(url, { with: { type: 'json' } }) : await import(url);
    return module.default;
  } catch (err) {
    throw new Error(`Cannot read config '${file}': ${err.message}`);
  }
}

async function withDrivers(options, file, location) {
  const names = [...new Set((Array.isArray(options?.servers) ? options.servers : []).map((server) => server?.source?.driver).filter((name) => typeof name === 'string' && name))];
  const given = options?.drivers ?? {};
  if (names.length === 0 || typeof given !== 'object' || Array.isArray(given)) return options;
  const drivers = { ...given };
  for (const name of names) if (!isDriver(given[name]) && !isFactory(given[name])) drivers[name] = { factory: await importFactory(name, file, location), options: given[name] ?? {} };
  return { ...options, drivers };
}

async function importFactory(name, file, location) {
  const { createFilbyDriver } = await importPackage(name, file, location);
  if (typeof createFilbyDriver !== 'function') throw new Error(`The package '${name}' does not export createFilbyDriver, so it cannot be loaded as a driver`);
  return createFilbyDriver;
}

async function importPackage(name, file, location) {
  const failures = [];
  for (const specifier of [() => entryBeside(name, location), () => name]) {
    try {
      return await import(await specifier());
    } catch (err) {
      if (!isUnresolved(err)) throw new Error(`The driver '${name}' could not be loaded: ${err.message}`);
      failures.push(err);
    }
  }
  const broken = failures.find((err) => !isMissing(err, name));
  if (broken) throw new Error(`The driver '${name}' could not be loaded: ${broken.message}`);
  throw new Error(`The driver '${name}' is not installed. Install it beside Filby UI with 'npm install ${name}', or add it when starting with npx: npx -p @filby/ui -p ${name} filby-ui --config ${file}`);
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
