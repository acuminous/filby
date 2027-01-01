import path from 'node:path';

import marv from 'marv/api/promise.js';

import { FILBY_MIGRATIONS, marvFilbyDriver } from './marv-filby-driver.js';
import { sql } from '../database/sql.js';

const MIGRATION_LOCK_KEY = 102105108098121;

function listMigrationDirectories(config, directories = new Map()) {
  for (const entry of config.migrations || ['migrations']) {
    const { path: directory, url } = typeof entry === 'string' ? { path: entry } : entry;
    const resolved = path.resolve(directory);
    directories.set(resolved, directories.get(resolved) ?? url);
  }
  return [...directories].map(([directory, url]) => ({ directory, url }));
}

async function scanMigrations(config) {
  const directories = listMigrationDirectories(config, new Map([[FILBY_MIGRATIONS, undefined]]));
  const migrations = await Promise.all(directories.map(async ({ directory, url }) => {
    const scanned = await marv.scan(directory, { filter: /\.(ya?ml|json|sql)$/ });
    return scanned.map((migration) => ({ ...migration, directory, url })).sort((a, b) => a.level - b.level);
  }));
  return migrations.flat();
}

function locateMigrations(migrations) {
  const urls = new Map();
  for (const { filename, url } of migrations) {
    urls.set(filename, urls.has(filename) ? null : fileUrl(url, filename));
  }
  return urls;
}

function indexMigrationFiles(migrations) {
  const files = new Map();
  for (const { namespace = 'default', level, filename, url } of migrations) {
    const key = fileKey(namespace, level);
    files.set(key, files.has(key) ? null : { name: filename, url: fileUrl(url, filename) });
  }
  return (namespace, level) => files.get(fileKey(namespace, level)) ?? null;
}

function fileKey(namespace, level) {
  return `${level}/${namespace}`;
}

function fileUrl(url, filename) {
  return url ? `${url.replace(/\/+$/, '')}/${encodeURIComponent(filename)}` : null;
}

async function runMigrations(client, migrations, config) {
  try {
    await client.query(sql.migrations.lock, [MIGRATION_LOCK_KEY]);
    await marv.migrate(migrations, marvFilbyDriver(config), { checksums: 'error' });
  } finally {
    await client.query(sql.migrations.unlock, [MIGRATION_LOCK_KEY]).catch(noop);
    await client.query(sql.notifications.wake).catch(noop);
  }
}

async function checkMigrations(client, migrations) {
  const { rows: [{ recorded }] } = await client.query(sql.migrations.checkRecorded);
  const { rows: applied } = recorded ? await client.query(sql.migrations.listApplied) : { rows: [] };
  const pending = migrations.filter(audited).find((migration) => {
    const namespace = migration.namespace ?? 'default';
    return !applied.some((row) => row.namespace === namespace && row.level === migration.level);
  });
  if (pending) throw new Error(`Migration '${pending.filename}' in namespace '${pending.namespace ?? 'default'}' has not been applied`);
}

function audited({ directives }) {
  return !/^false$/i.test(directives?.audit) && !/^true$/i.test(directives?.skip);
}

function noop() {}

export { MIGRATION_LOCK_KEY, listMigrationDirectories, scanMigrations, locateMigrations, indexMigrationFiles, runMigrations, checkMigrations };
