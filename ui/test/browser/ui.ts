import { once } from 'node:events';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

import { type Controller, createControlledDriver } from '@filby/in-memory-driver';
import { serve } from '@hono/node-server';
import { test as base } from '@playwright/test';

import { createUi } from '../../lib/index.js';
import { CONFIG, DRIVER, ENVIRONMENTS } from './support/holidayPark.js';

const ENVIRONMENT_IDS = ENVIRONMENTS.map(({ id }) => id);
const AUTHOR = 'sarah';
const NAMESPACE = 'default';
const PACKAGE_VERSION = '1.0.0';

export type Drafting = { timezone?: string; lockTimezone?: boolean };

export type Merged = { name: string; title: string; content: string };

export type FilbyUi = { address: string; draft: (change: Drafting) => Promise<void>; merge: (environment: string, merged: Merged) => void; refuseDrafts: () => void };

type Servers = { id: string; upstream?: string; source: { branch?: string } }[];

function options(drafting: Drafting, control: (controller: Controller) => void) {
  const { $schema, ...config } = CONFIG;
  const spaces = config.spaces.map((space: { environments: object[] }) => ({ ...space, environments: space.environments.map((environment) => ({ ...environment, url: process.env.FILBY_EXAMPLE_URL })) }));
  const factory = ({ options: { seed, ...configuration }, servers }: { options: typeof config.drivers[typeof DRIVER]; servers: Servers }) => {
    const { driver, controller } = createControlledDriver({ ...configuration, servers: servers.map(({ id, upstream, source }) => ({ name: id, ...(upstream !== undefined && { upstream }), ...(source.branch !== undefined && { branch: source.branch }) })) }, seed);
    control(controller);
    return driver;
  };
  return { ...config, drafting: { ...config.drafting, ...drafting }, spaces, drivers: { [DRIVER]: { factory, options: config.drivers[DRIVER] } } };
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
  const controllers: Controller[] = [];
  const ui = withoutDriverWarning(() => createUi(options(drafting, (controller) => controllers.push(controller))));
  await ui.ready();
  const [controller] = controllers;
  if (!controller) throw new Error('Filby UI did not make the in-memory driver');
  return { ui, controller };
}

export const test = base.extend<{ filbyUi: FilbyUi }>({
  // biome-ignore lint/correctness/noEmptyPattern: Playwright reads a fixture's dependencies from this pattern, and this one has none
  filbyUi: async ({}, use) => {
    let drafting: Drafting = {};
    let started = await start(drafting);
    const server = serve({ fetch: (request) => started.ui.fetch(request), port: 0, hostname: 'localhost' }) as Server;
    await once(server, 'listening');
    const draft = async (change: Drafting) => {
      drafting = { ...drafting, ...change };
      const replaced = started;
      started = await start(drafting);
      await replaced.ui.close();
    };
    const merge = (environment: string, { name, title, content }: Merged) => {
      started.controller.changeArrives(environment, { author: AUTHOR, title, comment: '', migrations: [{ namespace: NAMESPACE, level: Number.parseInt(name, 10), name, content }], changeTypes: ['MIGRATIONS'], packageVersion: PACKAGE_VERSION });
    };
    const refuseDrafts = () => started.controller.fail('createDraft');
    await use({ address: `http://localhost:${(server.address() as AddressInfo).port}`, draft, merge, refuseDrafts });
    server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
    await started.ui.close();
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
