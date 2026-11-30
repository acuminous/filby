import { access, constants } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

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
  try {
    await access(location, constants.R_OK);
    const url = pathToFileURL(location).href;
    const module = file.endsWith('.json') ? await import(url, { with: { type: 'json' } }) : await import(url);
    return module.default;
  } catch (err) {
    throw new Error(`Cannot read config '${file}': ${err.message}`);
  }
}
