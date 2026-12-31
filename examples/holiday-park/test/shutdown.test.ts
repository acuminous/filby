import { strictEqual as eq, match } from 'node:assert';
import { ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import { AddressInfo, Socket, connect, createServer } from 'node:net';
import path from 'node:path';
import { describe, it, before, after, afterEach } from 'node:test';

import { limited, stopwatch } from './stopwatch';
import { startWebhookReceiver } from './webhooks';

describe('Stopping', () => {

  let receiver: Awaited<ReturnType<typeof startWebhookReceiver>>;
  let service: ChildProcess;
  let socket: Socket;
  let exit: Promise<[number | null, NodeJS.Signals | null]>;
  let output: string;

  before(async () => {
    receiver = await startWebhookReceiver();
  });

  afterEach(() => {
    socket?.destroy();
    service?.kill('SIGKILL');
  });

  after(async () => {
    await receiver.stop();
  });

  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    it(`should stop on ${signal}, even with a connection left open`, () =>
      limited(60000, progress, async () => {
        const port = await start();
        socket = await open(port);
        const response = await fetch(`http://127.0.0.1:${port}/health`);
        eq(response.status, 200);
        await response.arrayBuffer();

        service.kill(signal);
        const [code] = await exit;

        eq(code, 0, output);
        match(output, /Server has stopped/);
        await refused(port);
      }));
  }

  it('should exit at once on a second signal while a request holds it open', () =>
    limited(60000, progress, async () => {
      const port = await start();
      socket = await open(port);
      socket.write('GET /health HTTP/1.1\r\n');
      await new Promise((resolve) => setTimeout(resolve, 100));

      service.kill('SIGTERM');
      await said(/Stopping/);
      service.kill('SIGTERM');
      const [code] = await exit;

      eq(code, 1, output);
    }));

  async function start() {
    const port = await freePort();
    output = '';
    service = spawn(process.execPath, ['--require', 'ts-node/register', 'index.ts'], {
      cwd: path.resolve(__dirname, '..'),
      env: { ...process.env, PORT: String(port), WEBHOOK_URL: receiver.url },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    service.stdout?.on('data', (chunk) => (output += chunk));
    service.stderr?.on('data', (chunk) => (output += chunk));
    exit = once(service, 'exit') as typeof exit;
    await said(new RegExp(`listening on port ${port}\\b`));
    return port;
  }

  function progress() {
    return `The service ${service.exitCode === null && service.signalCode === null ? 'is still running' : `exited with ${service.exitCode ?? service.signalCode}`} and has said:\n${output}`;
  }

  async function said(pattern: RegExp) {
    const watch = stopwatch(30000);
    try {
      while (!pattern.test(output)) {
        if (service.exitCode !== null) throw new Error(`The service exited with ${service.exitCode}\n${output}`);
        if (watch.expired()) throw new Error(`The service did not say ${pattern}\n${output}`);
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    } finally {
      watch.stop();
    }
  }

  async function freePort() {
    const server = createServer();
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as AddressInfo;
    await new Promise((resolve) => server.close(resolve));
    return port;
  }

  async function open(port: number) {
    const connection = connect(port, '127.0.0.1');
    await once(connection, 'connect');
    return connection;
  }

  async function refused(port: number) {
    const connection = connect(port, '127.0.0.1');
    const [error] = await Promise.race([once(connection, 'error'), once(connection, 'connect')]);
    connection.destroy();
    eq(error?.code, 'ECONNREFUSED', `Something still accepts connections on port ${port}`);
  }
});
