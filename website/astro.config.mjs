import { defineConfig } from 'astro/config';

import { ORIGIN } from './src/site.js';

export default defineConfig({
  site: ORIGIN,
  trailingSlash: 'always',
  build: { format: 'directory' },
  devToolbar: { enabled: false },
});
