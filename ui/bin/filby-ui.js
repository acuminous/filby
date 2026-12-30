#!/usr/bin/env node
import { once } from 'node:events';

import { serve } from '@hono/node-server';
import { AbortError, SystemEvent, createSystem } from 'cotillion';

import { configure, usage } from '../lib/config.js';
import { createUi } from '../lib/index.js';
import { fullName } from '../lib/servers.js';

const STOP_TIMEOUT = 10000;

function reason(err) {
  return err.message || (err.errors ?? []).map((each) => each.message).join(', ') || String(err);
}

async function create() {
  try {
    const { options, port, host } = await configure(process.argv.slice(2), process.env);
    return { options, port, host, ui: createUi(options) };
  } catch (err) {
    process.stderr.write(`${err.message}\n${usage()}\n`);
    process.exitCode = 1;
    return undefined;
  }
}

function address(host, port) {
  if (host === undefined) return `localhost:${port}`;
  return host.includes(':') ? `[${host}]:${port}` : `${host}:${port}`;
}

async function start({ options, port, host, ui }) {
  let server;
  let closing;
  const close = () => {
    closing ??= ui.close();
    return closing;
  };

  const sessionStore = {
    name: 'sessionStore',
    async start() {
      await ui.ready().catch((err) => {
        throw new Error(`The session store could not be prepared: ${reason(err)}`);
      });
    },
    stop: close,
  };

  const httpServer = {
    name: 'httpServer',
    async start() {
      server = serve({ fetch: ui.fetch, port, hostname: host });
      await once(server, 'listening').catch((err) => {
        throw new Error(`filby-ui cannot listen on ${address(host, port)}: ${reason(err)}`);
      });
      console.log(`filby-ui listening on http://${address(host, server.address().port)}${options.basePath ?? ''}, serving ${options.spaces.flatMap(({ name, environments }) => environments.map((environment) => fullName(name, environment.name))).join(', ')}`);
    },
    stop: () => new Promise((resolve, reject) => server.close((err) => (err ? reject(err) : resolve()))),
  };

  const system = createSystem([sessionStore, httpServer], { timeouts: { stop: STOP_TIMEOUT } });
  system.on(SystemEvent.StopFailed, ({ error }) => process.stderr.write(`filby-ui did not stop cleanly: ${reason(error)}\n`));
  system.exitOn('SIGTERM', 'SIGINT');
  try {
    await system.start();
  } catch (err) {
    if (err instanceof AbortError) return;
    process.stderr.write(`${reason(err)}\n`);
    process.exitCode = 1;
    await close().catch(() => undefined);
  }
}

const created = await create();
if (created) await start(created);
