import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const REQUIRED = ['FILBY_API_HOST', 'FILBY_API_PORT'];

export async function configure(env) {
  const port = Number(env.PORT || 4000);
  if (env.FILBY_UI_CONFIG) return { options: await load(env.FILBY_UI_CONFIG), port };
  const missing = REQUIRED.filter((name) => !env[name]);
  if (missing.length) return { missing };
  const address = `${env.FILBY_API_HOST}:${env.FILBY_API_PORT}`;
  const migrations = env.FILBY_MIGRATIONS_URL && { migrationsUrl: env.FILBY_MIGRATIONS_URL };
  const server = { name: env.FILBY_SERVER_NAME || address, url: `${env.FILBY_API_PROTOCOL || 'http'}://${address}`, apiPath: env.FILBY_API_PATH ?? '/api', adminPath: env.FILBY_ADMIN_PATH ?? '/admin', ...migrations };
  return { options: { servers: [server] }, port };
}

export function usage() {
  return [
    'filby-ui serves a read-only UI for one or more Filby applications.',
    'For one application, set FILBY_API_HOST and FILBY_API_PORT to its host and port, FILBY_API_PROTOCOL to http or https (default http), FILBY_API_PATH to the path it mounts filby.fetchProjections under (default /api), FILBY_ADMIN_PATH to the path it mounts filby.fetchAdmin under (default /admin), FILBY_SERVER_NAME to the name shown in the menu (default the host and port) and FILBY_MIGRATIONS_URL to the web address of the folder that holds its migration files, so that each change set links to its file (default no links).',
    'For several, set FILBY_UI_CONFIG to the path of a JavaScript or JSON module whose default export is the options for createUi.',
    'Set PORT to the port the UI should listen on (default 4000).',
    'For example: FILBY_API_HOST=localhost FILBY_API_PORT=3000 npx @filby/ui',
  ].join(' ');
}

async function load(file) {
  const url = pathToFileURL(resolve(file)).href;
  const module = file.endsWith('.json') ? await import(url, { with: { type: 'json' } }) : await import(url);
  return module.default;
}
