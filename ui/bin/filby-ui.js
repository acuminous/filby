#!/usr/bin/env node
import { serve } from '@hono/node-server';

import { configure, usage } from '../lib/config.js';
import { createUi } from '../lib/index.js';
import { fullName } from '../lib/servers.js';

try {
  const { options, port } = await configure(process.argv.slice(2), process.env);
  const ui = createUi(options);
  serve({ fetch: ui.fetch, port }, (info) => {
    console.log(`filby-ui listening on http://localhost:${info.port}${options.basePath ?? ''}, serving ${options.servers.map(fullName).join(', ')}`);
  });
} catch (err) {
  process.stderr.write(`${err.message}\n${usage()}\n`);
  process.exitCode = 1;
}
