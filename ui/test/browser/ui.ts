import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';

import { createFilbyDriver } from '@filby/in-memory-driver';
import { serve } from '@hono/node-server';
import { test as base } from '@playwright/test';

import { createUi } from '../../lib/index.js';
import { fullName, toId } from '../../lib/servers.js';

const DRIVER = '@filby/in-memory-driver';
const CONFIG = JSON.parse(readFileSync(path.resolve(import.meta.dirname, '..', '..', '..', 'examples', 'holiday-park', 'filby-ui.json'), 'utf8'));
const SERVER_IDS: string[] = CONFIG.servers.map((server: { name: string; environment: string }) => toId(fullName(server)));

function options() {
  const { $schema, ...config } = CONFIG;
  const servers = config.servers.map((server: object) => ({ ...server, url: process.env.FILBY_EXAMPLE_URL }));
  return { ...config, servers, drivers: { [DRIVER]: { factory: createFilbyDriver, options: config.drivers[DRIVER] } } };
}

function withoutDriverWarning<T>(fn: () => T) {
  const warn = console.warn;
  console.warn = (...args) => {
    if (!String(args[0]).startsWith('The in-memory driver')) warn(...args);
  };
  try {
    return fn();
  } finally {
    console.warn = warn;
  }
}

export const test = base.extend({
  // biome-ignore lint/correctness/noEmptyPattern: Playwright reads a fixture's dependencies from this pattern, and this one has none
  baseURL: async ({}, use) => {
    const ui = withoutDriverWarning(() => createUi(options()));
    await ui.ready();
    const server = serve({ fetch: ui.fetch, port: 0, hostname: 'localhost' }) as Server;
    await once(server, 'listening');
    await use(`http://localhost:${(server.address() as AddressInfo).port}`);
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await ui.close();
  },
  context: async ({ context }, use) => {
    await context.addInitScript((ids) => {
      if (location.origin === 'null') return;
      for (const id of ids) localStorage.setItem(`filby-ui:tour:${id}`, 'offered');
    }, SERVER_IDS);
    const errors: Error[] = [];
    context.on('weberror', (thrown) => errors.push(thrown.error()));
    await use(context);
    if (errors.length > 0) throw new Error(`The page threw ${errors.length === 1 ? 'an uncaught error' : `${errors.length} uncaught errors`}\n${errors.map((error) => error.stack || error.message).join('\n')}`);
  },
});
