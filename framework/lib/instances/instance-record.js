import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

import { sql } from '../database/sql.js';

const REFRESH_INTERVAL = 60000;
const STALE_AFTER = '3 minutes';

class InstanceRecord {

  #id = randomUUID();
  #config;
  #withTransaction;
  #version;
  #started = null;
  #timer;
  #refreshing;
  #stopped = false;

  constructor({ config, withTransaction }) {
    this.#config = config;
    this.#withTransaction = withTransaction;
  }

  async start() {
    if (this.#stopped) return;
    this.#timer ??= setInterval(() => this.#refresh(), REFRESH_INTERVAL).unref();
    await this.#refresh();
  }

  async stop() {
    this.#stopped = true;
    clearInterval(this.#timer);
    await this.#refreshing;
    if (this.#started) await this.#withTransaction((tx) => tx.query(sql.instances.delete, [this.#id])).catch(noop);
  }

  #refresh() {
    this.#refreshing ??= this.#write().catch(noop).finally(() => {
      this.#refreshing = undefined;
    });
    return this.#refreshing;
  }

  async #write() {
    this.#version ??= readVersion(this.#config);
    const version = await this.#version;
    await this.#withTransaction(async (tx) => {
      const { rows: [{ started }] } = await tx.query(sql.instances.refresh, [this.#id, version, this.#started]);
      this.#started = started;
      await tx.query(sql.instances.deleteStale, [STALE_AFTER]);
    });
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

export { InstanceRecord, STALE_AFTER };
