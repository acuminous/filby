#!/usr/bin/env node
import { parseArgs } from 'node:util';

import { createSandbox, listScenarios, PORTS } from '../lib/index.js';

const OPTIONS = { 'ui-port': { type: 'string' }, 'control-port': { type: 'string' }, 'stub-port': { type: 'string' }, help: { type: 'boolean', short: 'h' } };

async function usage() {
  return [
    'Usage: npm run sandbox [scenario] [-- --ui-port <port>] [--control-port <port>] [--stub-port <port>]',
    '',
    'Serves Filby UI against a stub driver and a stub for each Filby server, with a page to control them.',
    `Filby UI listens on port ${PORTS.ui}, the control page on ${PORTS.control} and the stubs on ${PORTS.stubs} onwards, one for each server.`,
    '',
    'Scenarios:',
    ...(await listScenarios()).map(({ name, description }) => `  ${name.padEnd(24)}${description}`),
  ].join('\n');
}

function port(values, key, fallback) {
  if (values[key] === undefined) return fallback;
  const number = Number(values[key]);
  if (!Number.isInteger(number) || number < 1 || number > 65535) throw new Error(`The option '--${key}' must be a port from 1 to 65535`);
  return number;
}

try {
  const { values, positionals } = parseArgs({ options: OPTIONS, allowPositionals: true });
  if (values.help) {
    console.log(await usage());
  } else {
    if (positionals.length > 1) throw new Error('Name one scenario');
    const ports = { ui: port(values, 'ui-port', PORTS.ui), control: port(values, 'control-port', PORTS.control), stubs: port(values, 'stub-port', PORTS.stubs) };
    const sandbox = createSandbox({ ...(positionals[0] !== undefined && { scenario: positionals[0] }), ports });
    await sandbox.start();
    const { scenario } = await sandbox.state();
    console.log(`Scenario          ${scenario.name}`);
    console.log(`Filby UI          ${sandbox.urls.ui}`);
    console.log(`Control page      ${sandbox.urls.control}`);
    for (const [id, url] of Object.entries(sandbox.urls.servers)) console.log(`${`Stub ${id}`.padEnd(18)}${url}`);
    for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => sandbox.stop().then(() => process.exit(0)));
  }
} catch (err) {
  process.stderr.write(`${err.message}\n\n${await usage()}\n`);
  process.exitCode = 1;
}
