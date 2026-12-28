#!/usr/bin/env node
import { serve } from '@hono/node-server';

import { configure, usage } from '../lib/config.js';
import { createUi } from '../lib/index.js';
import { fullName } from '../lib/servers.js';

function reason(err) {
  return err.message || (err.errors ?? []).map((each) => each.message).join(', ') || String(err);
}

async function create() {
  try {
    const { options, port } = await configure(process.argv.slice(2), process.env);
    return { options, port, ui: createUi(options) };
  } catch (err) {
    process.stderr.write(`${err.message}\n${usage()}\n`);
    process.exitCode = 1;
    return undefined;
  }
}

async function start({ options, port, ui }) {
  try {
    await ui.ready();
  } catch (err) {
    process.stderr.write(`The session store could not be prepared: ${reason(err)}\n`);
    process.exitCode = 1;
    await ui.close().catch(() => undefined);
    return;
  }
  serve({ fetch: ui.fetch, port }, (info) => {
    console.log(`filby-ui listening on http://localhost:${info.port}${options.basePath ?? ''}, serving ${options.servers.map(fullName).join(', ')}`);
  });
}

const created = await create();
if (created) await start(created);
