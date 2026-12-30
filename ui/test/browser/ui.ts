import { once } from 'node:events';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { createFilbyDriver } from '@filby/in-memory-driver';
import { serve } from '@hono/node-server';
import { test as base } from '@playwright/test';

import { createUi } from '../../lib/index.js';
import { CONFIG, DRIVER, ENVIRONMENTS } from './support/holidayPark.js';

const ENVIRONMENT_IDS = ENVIRONMENTS.map(({ id }) => id);

export type Drafting = { timezone?: string; lockTimezone?: boolean };

export type FilbyUi = { address: string; draft: (change: Drafting) => Promise<void> };

function options(drafting: Drafting) {
  const { $schema, ...config } = CONFIG;
  const spaces = config.spaces.map((space: { environments: object[] }) => ({ ...space, environments: space.environments.map((environment) => ({ ...environment, url: process.env.FILBY_EXAMPLE_URL })) }));
  return { ...config, drafting: { ...config.drafting, ...drafting }, spaces, drivers: { [DRIVER]: { factory: createFilbyDriver, options: config.drivers[DRIVER] } } };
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

async function start(drafting: Drafting) {
  const ui = withoutDriverWarning(() => createUi(options(drafting)));
  await ui.ready();
  return ui;
}

export const test = base.extend<{ filbyUi: FilbyUi }>({
  // biome-ignore lint/correctness/noEmptyPattern: Playwright reads a fixture's dependencies from this pattern, and this one has none
  filbyUi: async ({}, use) => {
    let drafting: Drafting = {};
    let ui = await start(drafting);
    const server = serve({ fetch: (request) => ui.fetch(request), port: 0, hostname: 'localhost' }) as Server;
    await once(server, 'listening');
    const draft = async (change: Drafting) => {
      drafting = { ...drafting, ...change };
      const replaced = ui;
      ui = await start(drafting);
      await replaced.close();
    };
    await use({ address: `http://localhost:${(server.address() as AddressInfo).port}`, draft });
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await ui.close();
  },
  baseURL: async ({ filbyUi }, use) => {
    await use(filbyUi.address);
  },
  context: async ({ context }, use) => {
    await context.addInitScript((ids) => {
      if (location.origin === 'null') return;
      for (const id of ids) localStorage.setItem(`filby-ui:tour:${id}`, 'offered');
    }, ENVIRONMENT_IDS);
    const errors: Error[] = [];
    context.on('weberror', (thrown) => errors.push(thrown.error()));
    await use(context);
    if (errors.length > 0) throw new Error(`The page threw ${errors.length === 1 ? 'an uncaught error' : `${errors.length} uncaught errors`}\n${errors.map((error) => error.stack || error.message).join('\n')}`);
  },
});
