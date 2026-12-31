import { strictEqual as eq, rejects } from 'node:assert';
import { once } from 'node:events';
import { connect, createServer } from 'node:net';
import { describe, it, afterEach } from 'node:test';

import TestFilby from './TestFilby.js';
import { until } from './until.js';

describe('Migration Connections', () => {

  let proxy;
  let filby;

  afterEach(async () => {
    await filby?.stop();
    await proxy?.stop();
  });

  it('should close the connections it opened when a later one fails', async () => {
    proxy = await startProxy({ refuse: 4 });
    filby = new TestFilby({ database: { user: 'fby_test', password: 'fby_test', host: '127.0.0.1', port: proxy.port } });

    await rejects(filby.init(), /Connection terminated unexpectedly/);
    eq(proxy.accepted(), 4);

    await filby.stop();
    await until(() => proxy.open() === 0, { report: () => `The proxy still held ${proxy.open()} connections` });
  });
});

async function startProxy({ refuse }) {
  const forwarded = new Set();
  const sockets = new Set();
  let accepted = 0;

  const server = createServer((downstream) => {
    sockets.add(downstream);
    downstream.on('error', () => {});
    downstream.on('close', () => sockets.delete(downstream));
    if (++accepted === refuse) return downstream.end();

    const upstream = connect(Number(process.env.PGPORT) || 5432, process.env.PGHOST || '127.0.0.1');
    forwarded.add(downstream);
    upstream.on('error', () => {});
    upstream.on('close', () => downstream.destroy());
    downstream.on('close', () => {
      forwarded.delete(downstream);
      upstream.destroy();
    });
    downstream.pipe(upstream).pipe(downstream);
  });

  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  return {
    port: server.address().port,
    accepted: () => accepted,
    open: () => forwarded.size,
    stop: async () => {
      const closed = once(server, 'close');
      server.close();
      for (const socket of sockets) socket.destroy();
      await closed;
    },
  };
}
