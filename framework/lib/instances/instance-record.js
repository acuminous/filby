import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import pipsqueak from 'pipsqueak';

import { sql } from '../database/sql.js';

const NAME = 'filby-instance';
const REFRESH_INTERVAL = '1m';
const STOP_TIMEOUT = '5s';
const STALE_AFTER = '3 minutes';

class InstanceRecord {

  #id = randomUUID();
  #config;
  #withTransaction;
  #onReaped;
  #version;
  #started = null;
  #scheduler;
  #stopped = false;

  constructor({ config, withTransaction, onReaped }) {
    this.#config = config;
    this.#withTransaction = withTransaction;
    this.#onReaped = onReaped;
  }

  async start() {
    if (this.#stopped) return;
    this.#scheduler ??= pipsqueak.promiseApi({ name: NAME, factory: () => this.#write(), interval: REFRESH_INTERVAL, delay: REFRESH_INTERVAL, timeout: STOP_TIMEOUT }).on('error', noop).start();
    await new Promise((resolve) => {
      this.#scheduler.once('end', resolve);
      this.#scheduler.poke(NAME);
    });
  }

  async stop() {
    this.#stopped = true;
    await this.#scheduler?.stop().catch(noop);
    if (this.#started) await this.#withTransaction((tx) => tx.query(sql.instances.delete, [this.#id])).catch(noop);
  }

  async #write() {
    this.#version ??= readVersion(this.#config);
    const version = await this.#version;
    const reaped = await this.#withTransaction(async (tx) => {
      const { rows: [{ started }] } = await tx.query(sql.instances.refresh, [this.#id, version, this.#started]);
      this.#started = started;
      const { rows } = await tx.query(sql.instances.deleteStale, [STALE_AFTER]);
      return rows;
    });
    for (const { id, version: reapedVersion, started, refreshed } of reaped) this.#onReaped({ id, version: reapedVersion, started, refreshed });
  }
}

async function readVersion(config) {
  if (config.version !== undefined) return config.version;
  try {
    const { version } = JSON.parse(await fs.readFile(path.resolve('package.json'), 'utf8'));
    return typeof version === 'string' ? version : null;
  } catch {
    return null;
  }
}

function noop() {}

export { InstanceRecord };
