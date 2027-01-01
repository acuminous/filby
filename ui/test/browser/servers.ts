import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import { type Server, createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import path from 'node:path';

import { Filby } from '@filby/framework';
import { Client } from 'pg';

const REPOSITORY = path.resolve(import.meta.dirname, '..', '..', '..');
const EXAMPLE = path.join(REPOSITORY, 'examples', 'holiday-park');
const MIGRATIONS = [path.join(REPOSITORY, 'examples', 'migrations'), path.join(import.meta.dirname, 'migrations')];
const DATABASE_SERVER = { port: 5433, user: 'fby_example', password: 'fby_example', database: 'fby_example' };
const STOP_TIMEOUT = 10000;

export default async function start() {
  const database = databaseName();
  const stops: (() => Promise<unknown>)[] = [];
  const stop = async () => {
    for (const each of stops.reverse()) await each();
  };
  try {
    const receiver = await startReceiver();
    stops.push(() => close(receiver));
    await recreate(database);
    stops.push(() => drop(database));
    await migrate(database);
    await breakThermometer(database);
    const port = await freePort();
    const example = await startExample({ PORT: String(port), PGPORT: String(DATABASE_SERVER.port), PGDATABASE: database, WEBHOOK_URL: `http://127.0.0.1:${portOf(receiver)}` });
    stops.push(() => end(example));
    process.env.FILBY_EXAMPLE_URL = `http://127.0.0.1:${port}`;
  } catch (err) {
    await stop();
    throw err;
  }
  return stop;
}

function databaseName() {
  try {
    process.loadEnvFile(path.join(REPOSITORY, '.env'));
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err;
  }
  const database = `${process.env.PGDATABASE || DATABASE_SERVER.database}_browser`;
  if (!/^[a-z][a-z0-9_]*$/.test(database)) throw new Error(`The database name '${database}' must contain only lower case letters, digits and underscores`);
  return database;
}

async function recreate(database: string) {
  await administer(async (client) => {
    await client.query(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`);
    await client.query(`CREATE DATABASE ${database}`);
  });
}

async function migrate(database: string) {
  const filby = new Filby({ database: { ...DATABASE_SERVER, database }, migrations: MIGRATIONS, notifications: { listen: false } } as never);
  try {
    await filby.init();
  } finally {
    await filby.stop();
  }
}

async function breakThermometer(database: string) {
  await administer((client) => client.query("UPDATE pool_v1 SET temperature = 'NaN' WHERE code = 'LAGOON'"), database);
}

async function drop(database: string) {
  await administer((client) => client.query(`DROP DATABASE IF EXISTS ${database} WITH (FORCE)`));
}

async function administer(fn: (client: Client) => Promise<unknown>, database = DATABASE_SERVER.database) {
  const client = new Client({ ...DATABASE_SERVER, database });
  await client.connect().catch((err) => {
    throw new Error(`The browser tests need the fby_example PostgreSQL server on port ${DATABASE_SERVER.port}, and it cannot be reached: ${err.code ?? err.message}`);
  });
  try {
    await fn(client);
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
  const port = portOf(probe);
  await close(probe);
  return port;
}

async function listen(server: Server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
}

function portOf(server: Server) {
  return (server.address() as AddressInfo).port;
}

function close(server: Server) {
  server.closeAllConnections();
  return new Promise((resolve) => server.close(resolve));
}

function startExample(env: Record<string, string>) {
  const example = spawn(process.execPath, ['--require', 'ts-node/register', 'index.ts'], { cwd: EXAMPLE, env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] });
  const output: string[] = [];
  return new Promise<ChildProcess>((resolve, reject) => {
    const failed = (reason: string) => reject(new Error(`The holiday park example ${reason}\n${output.join('')}`));
    example.stderr.on('data', (chunk) => output.push(String(chunk)));
    example.stdout.on('data', (chunk) => {
      output.push(String(chunk));
      if (output.join('').includes('Server is listening')) resolve(example);
    });
    example.once('error', (err) => failed(`could not be started: ${err.message}`));
    example.once('exit', (code) => failed(`stopped with code ${code} before it was listening`));
  });
}

async function end(example: ChildProcess) {
  if (example.exitCode !== null || example.signalCode !== null) return;
  const timer = setTimeout(() => example.kill('SIGKILL'), STOP_TIMEOUT);
  example.kill('SIGTERM');
  await once(example, 'exit');
  clearTimeout(timer);
}
