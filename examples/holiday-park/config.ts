import path from 'node:path';

import { Config } from '@filby/framework';

export type ApplicationConfig = {
  server: {
    port: number;
    closeTimeout: number;
  };
  filby: Config;
  webhooks: Record<string, string>;
};

const webhook = process.env.WEBHOOK_URL ?? 'https://httpbin.org/status/200';

const config: ApplicationConfig = {
  server: {
    port: Number(process.env.PORT ?? 3000),
    closeTimeout: 2000,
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
    'httpbin/add-projection': webhook,
    'httpbin/add-change-set/parks-minimal-v1': webhook,
    'httpbin/add-change-set/*': webhook,
  },
};

export default config;
