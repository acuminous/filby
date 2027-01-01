import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createServer } from 'node:http';
import path from 'node:path';

import { Client } from 'pg';

import '../../scripts/load-env.js';

const UI = path.resolve(import.meta.dirname, '..');
const EXAMPLE = path.resolve(UI, '..', 'examples', 'holiday-park');
const DATABASE_SERVER = { port: 5433, user: 'fby_example', password: 'fby_example', database: 'fby_example' };
const STOP_TIMEOUT = 10000;
const DELIVERY_TIMEOUT = 30000;
const DELIVERY_INTERVAL = 250;

const database = `${process.env.PGDATABASE || DATABASE_SERVER.database}_tour`;
if (!/^[a-z][a-z0-9_]*$/.test(database)) throw new Error(`The database name '${database}' must contain only lower case letters, digits and underscores`);

const stops = [];
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => stop().then(() => process.exit(1)));

try {
  const receiver = await startReceiver();
  stops.push(() => close(receiver));
  await administer(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`, `CREATE DATABASE ${database}`);
  stops.push(() => administer(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`));
  const port = await freePort();
  const example = await startExample({ PORT: String(port), PGPORT: String(DATABASE_SERVER.port), PGDATABASE: database, WEBHOOK_URL: `http://127.0.0.1:${receiver.address().port}` });
  stops.push(() => end(example));
  await delivered(`http://127.0.0.1:${port}`);
  process.exitCode = await record(`http://127.0.0.1:${port}`);
} finally {
  await stop();
}

async function stop() {
  for (const each of stops.splice(0).reverse()) await each();
}

async function administer(...statements) {
  const client = new Client(DATABASE_SERVER);
  await client.connect();
  try {
    for (const statement of statements) await client.query(statement);
  } finally {
    await client.end();
  }
}

async function startReceiver() {
  const receiver = createServer((request, response) => {
    request.resume();
    request.on('end', () => response.writeHead(200).end());
  });
  await listen(receiver);
  return receiver;
}

async function freePort() {
  const probe = createServer();
  await listen(probe);
  const { port } = probe.address();
  await close(probe);
  return port;
}

async function listen(server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
}

function close(server) {
  server.closeAllConnections();
  return new Promise((resolve) => server.close(resolve));
}

function startExample(env) {
  const example = spawn(process.execPath, ['--require', 'ts-node/register', 'index.ts'], { cwd: EXAMPLE, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  const output = [];
  return new Promise((resolve, reject) => {
    const failed = (reason) => reject(new Error(`The holiday park example ${reason}\n${output.join('')}`));
    example.stderr.on('data', (chunk) => output.push(String(chunk)));
    example.stdout.on('data', (chunk) => {
      output.push(String(chunk));
      if (output.join('').includes('Server is listening')) resolve(example);
    });
    example.once('error', (err) => failed(`could not be started: ${err.message}`));
    example.once('exit', (code) => failed(`stopped with code ${code} before it was listening`));
  });
}

async function end(example) {
  if (example.exitCode !== null || example.signalCode !== null) return;
  const timer = setTimeout(() => example.kill('SIGKILL'), STOP_TIMEOUT);
  example.kill('SIGTERM');
  await once(example, 'exit');
  clearTimeout(timer);
}

async function delivered(source) {
  const deadline = Date.now() + DELIVERY_TIMEOUT;
  while (Date.now() < deadline) {
    const { hooks, notifications } = await (await fetch(`${source}/admin/status`)).json();
    const pending = hooks.flatMap(({ deliveries }) => deliveries).some((delivery) => delivery.pending.length > 0);
    if (notifications.instance.poller === 'idle' && notifications.instance.lastSuccessfulPollAt !== null && !pending) return;
    await new Promise((resolve) => setTimeout(resolve, DELIVERY_INTERVAL));
  }
  throw new Error(`The holiday park example had not delivered its notifications after ${DELIVERY_TIMEOUT}ms`);
}

async function record(source) {
  const test = spawn('npm', ['test', '--', 'holidayParkTour'], { cwd: UI, env: { ...process.env, FILBY_UI_RECORD: source }, stdio: 'inherit' });
  const [code] = await once(test, 'exit');
  return code ?? 1;
}
