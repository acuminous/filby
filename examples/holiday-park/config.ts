import path from 'node:path';

import { Config } from '@filby/framework';

export type ApplicationConfig = {
  server: {
    port: number;
  };
  filby: Config;
  webhooks: Record<string, string>;
};

const config: ApplicationConfig = {
  server: {
    port: 3000,
  },
  filby: {
    database: {
      port: Number(process.env.PGPORT ?? 5433),
      user: 'fby_example',
      password: 'fby_example',
    },
    migrations: [
      {
        path: path.resolve(__dirname, '..', 'migrations'),
        url: 'https://github.com/acuminous/filby/blob/main/examples/migrations',
      },
    ],
    notifications: {
      interval: '5s',
      initialDelay: '1s',
      maxAttempts: 20,
      maxRescheduleDelay: '30s',
      handlerTimeout: '10s',
      listen: false,
    },
  },
  webhooks: {
    'httpbin/add-projection': 'https://httpbin.org/status/200',
    'httpbin/add-change-set/parks-minimal-v1': 'https://httpbin.org/status/200',
    'httpbin/add-change-set/*': 'https://httpbin.org/status/200',
  },
};

export default config;
