#!/usr/bin/env node
import { serve } from '@hono/node-server';

import { configure, usage } from '../lib/config.js';
import { createUi } from '../lib/index.js';

const config = await configure(process.env);

if (config.missing) {
  console.error(`${usage()}\n\nMissing: ${config.missing.join(', ')}`);
  process.exit(1);
}

const { options, port } = config;
const ui = createUi(options);

serve({ fetch: ui.fetch, port }, (info) => {
  console.log(`filby-ui listening on http://localhost:${info.port}${options.basePath ?? ''}, serving ${options.servers.map(({ name }) => name).join(', ')}`);
});
