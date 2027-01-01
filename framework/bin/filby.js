#!/usr/bin/env node
import { once } from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import marv from 'marv/api/promise.js';

import { Filby, UNRECORDED } from '../lib/Filby.js';
import { checkMigration } from '../lib/migrations/render-migration.js';
import { createCatalogue, listFaults } from '../lib/migrations/references.js';
import { listMigrationDirectories } from '../lib/migrations/run-migrations.js';
import { validateConfig } from '../lib/validate-config.js';

const USAGE = [
  'Usage: filby <validate|preview> [--config <file>]',
  '       filby migrate --config <file>',
  '       filby export --config <file> --projection <name@version> --out <file>',
].join('\n');

const REMOVED_OPTIONS = { 'csv-row-limit': 'csv.rowLimit', 'csv-byte-limit': 'csv.byteLimit' };

const commands = {
  validate: (args) => check(args, validate),
  preview: (args) => check(args, preview),
  migrate: migrateCommand,
  export: exportCommand,
};

class UsageError extends Error {}

async function main() {
  const [command, ...args] = process.argv.slice(2);
  if (!Object.hasOwn(commands, command)) {
    process.stderr.write(`${USAGE}\n`);
    process.exitCode = 1;
    return;
  }
  try {
    process.exitCode = (await commands[command](args)) ? 0 : 1;
  } catch (err) {
    process.stderr.write(err instanceof UsageError ? `${err.message}\n${USAGE}\n` : `${err.message}\n`);
    process.exitCode = 1;
  }
}

async function check(args, command) {
  const config = readConfig(args);
  const directories = listMigrationDirectories(config).map(({ directory }) => directory);
  return command(await scan(directories, config));
}

function readConfig(args) {
  const removed = Object.keys(REMOVED_OPTIONS).find((name) => args.some((arg) => arg === `--${name}` || arg.startsWith(`--${name}=`)));
  if (removed) throw new UsageError(`Option '--${removed}' is not accepted. Set '${REMOVED_OPTIONS[removed]}' in a configuration file and pass it with --config <file>`);
  const { positionals: [directory], values: { config: configFile } } = parseOptions(args, { allowPositionals: true, options: { config: { type: 'string' } } });
  if (directory !== undefined) throw new UsageError(`Directory '${directory}' is not accepted. Without --config, ./migrations is read. To read other directories, list them under 'migrations' in a configuration file and pass it with --config <file>`);
  const config = configFile === undefined ? {} : readJson(configFile, 'config');
  validateConfig(config);
  return config;
}

async function migrateCommand(args) {
  const { config: configFile } = requiredOptions(args, ['config']);
  const filby = new Filby(readJson(configFile, 'config'));
  try {
    await filby.init({ [UNRECORDED]: true });
  } finally {
    await filby.stop();
  }
  return true;
}

async function exportCommand(args) {
  const { config: configFile, projection: reference, out } = requiredOptions(args, ['config', 'projection', 'out']);
  const [, name, digits] = reference.match(/^(.+)@(\d+)$/) ?? [];
  if (!name) throw new UsageError(`Projection '${reference}' must be given as name@version`);
  const filby = new Filby(readJson(configFile, 'config'));
  try {
    await filby.init({ [UNRECORDED]: true });
    const version = Number(digits);
    const projection = await filby.getProjection(name, version);
    if (!projection) throw new Error(`Projection '${name} v${version}' does not exist`);
    const bundle = await filby.export(projection);
    fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
    fs.writeFileSync(out, `${JSON.stringify(bundle, null, 2)}\n`);
  } finally {
    await filby.stop();
  }
  return true;
}

function parseOptions(args, config) {
  try {
    return parseArgs({ args, ...config });
  } catch (err) {
    throw new UsageError(err.message);
  }
}

function requiredOptions(args, names) {
  const { values } = parseOptions(args, { options: Object.fromEntries(names.map((name) => [name, { type: 'string' }])) });
  const missing = names.find((name) => values[name] === undefined);
  if (missing) throw new UsageError(`Missing option '--${missing}'`);
  return values;
}

function readJson(file, description) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    throw new Error(`Cannot read ${description} '${file}': ${err.message}`);
  }
}

async function scan(directories, options) {
  const catalogue = createCatalogue({ whole: true });
  const scanned = [];
  for (const directory of directories) {
    scanned.push(...await scanDirectory(directory));
  }
  const namespaces = [...new Set(scanned.map(({ namespace }) => namespace))];
  const results = new Map(scanned.filter(({ error }) => error).map((failure) => [failure, failure]));
  const migrations = scanned.filter(({ error }) => !error).sort((a, b) => namespaces.indexOf(a.namespace) - namespaces.indexOf(b.namespace) || a.level - b.level);
  for (const migration of migrations) results.set(migration, tryRenderMigration(migration, options, catalogue));
  for (const { filename, message } of listFaults(catalogue)) {
    const result = [...results.values()].find((candidate) => candidate.filename === filename);
    if (result) Object.assign(result, { error: result.error ?? message });
  }
  return scanned.map((entry) => results.get(entry));
}

async function scanDirectory(directory) {
  try {
    const scanned = await marv.scan(directory, { filter: /\.(ya?ml|json|sql)$/ });
    return scanned
      .sort((a, b) => a.level - b.level)
      .map((migration) => ({ ...migration, namespace: migration.namespace ?? 'default', directory, filename: label(path.join(directory, migration.filename)) }));
  } catch (err) {
    return [{ error: describe(label(directory), err) }];
  }
}

function tryRenderMigration(migration, options, catalogue) {
  try {
    return { filename: migration.filename, statements: checkMigration(migration, options, catalogue) };
  } catch (err) {
    return { filename: migration.filename, error: describe(migration.filename, err) };
  }
}

function label(fullPath) {
  return path.relative(process.cwd(), fullPath);
}

function describe(filename, err) {
  return err.message.startsWith(`${filename}: `) ? err.message : `${filename}: ${err.message}`;
}

function validate(results) {
  const errors = results.filter((result) => result.error);
  for (const result of errors) process.stderr.write(`${result.error}\n`);
  return errors.length === 0;
}

async function preview(results) {
  if (!validate(results)) return false;
  for (const result of results) {
    await print(`-- ${result.filename}\n`);
    for (const statement of result.statements) await print(statement);
    await print('\n');
  }
  return true;
}

async function print(text) {
  if (!process.stdout.write(text)) await once(process.stdout, 'drain');
}

main();
