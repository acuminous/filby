import preact from '@preact/preset-vite';
import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'vitest/config';

import { devServers } from './lib/dev.js';

const SERVER_TESTS = ['test/actionRoutes.test.ts', 'test/arrivingRoutes.test.ts', 'test/bin.test.ts', 'test/createUi.test.ts', 'test/dev.test.ts', 'test/draftLimits.test.ts', 'test/draftRoutes.test.ts', 'test/drivers.test.ts', 'test/driverLoading.test.ts', 'test/idle.test.ts', 'test/preprocessRoutes.test.ts', 'test/releaseRoutes.test.ts', 'test/sessionStores.test.ts', 'test/updateRoutes.test.ts'];

export default defineConfig({
  base: './',
  plugins: [preact(), tailwindcss(), devServers(process.env)],
  test: {
    coverage: {
      provider: 'v8',
      include: ['bin/**', 'lib/**', 'src/**'],
      reporter: ['text-summary', 'lcov'],
    },
    projects: [
      {
        extends: true,
        test: {
          name: 'client',
          environment: 'happy-dom',
          include: ['test/**/*.test.ts', 'test/**/*.test.tsx'],
          exclude: SERVER_TESTS,
          setupFiles: ['test/setup.ts'],
        },
      },
      {
        extends: true,
        test: {
          name: 'bin',
          environment: 'node',
          include: SERVER_TESTS,
        },
      },
    ],
  },
});
