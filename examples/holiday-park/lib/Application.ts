import { Context, Hono } from 'hono';
import { cors } from 'hono/cors';
import { swaggerUI } from '@hono/swagger-ui';

import { Filby } from '@filby/framework';
import pkg from '../package.json';
import { ApplicationConfig } from '../config';

const info = { title: pkg.title, version: pkg.version, description: pkg.description };
const EXPOSED = ['X-Total-Count', 'Link'];

export default class Application {

  #config: ApplicationConfig;
  #filby: Filby;
  #app = new Hono();

  constructor({ config }: { config: ApplicationConfig }) {
    this.#config = config;
    this.#filby = new Filby(config.filby);
    this.#app.use('/api/*', cors({ origin: '*', allowMethods: ['GET'], exposeHeaders: EXPOSED }));
    this.#app.use('/admin/*', cors({ origin: '*', allowMethods: ['GET', 'POST'], exposeHeaders: EXPOSED }));
    this.#app.get('/health', (c) => this.#getHealth(c));
    this.#app.get('/documentation', swaggerUI({ url: '/api/openapi.json' }));
    this.#app.all('/api/*', (c) => this.#filby.fetchProjections(c.req.raw, { basePath: '/api', info }));
    this.#app.all('/admin/*', (c) => this.#filby.fetchAdmin(c.req.raw, { basePath: '/admin', info }));
  }

  get app() {
    return this.#app;
  }

  async start() {
    await this.#filby.init();
    this.#reportFailingWebhooks();
    this.#registerWebhooks();
    await this.#filby.startNotifications();
  }

  async stop() {
    await this.#filby.stopNotifications();
    await this.#filby.stop();
  }

  async #getHealth(c: Context) {
    try {
      const status = await this.#filby.getNotificationStatus();
      return c.json(status, status.started && status.failuresSinceLastSuccess === 0 ? 200 : 503);
    } catch {
      return c.json({ error: 'Notification status unavailable' }, 503);
    }
  }

  #reportFailingWebhooks() {
    this.#filby.subscribe(Filby.HOOK_MAX_ATTEMPTS_EXHAUSTED, ({ error, notification }) => {
      console.error(`Notification '${notification.hook.name}' for event '${notification.hook.event}' failed after ${notification.attempts} attempts and will no longer be retried`, error);
    });
  }

  #registerWebhooks() {
    for (const [event, url] of Object.entries(this.#config.webhooks)) {
      this.#filby.subscribe(event, async (notification, { signal }) => {
        const api = `/api/projections/${encodeURIComponent(notification.projection.name)}/v${notification.projection.version}`;
        const response = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...notification, api }), signal });
        if (!response.ok) throw new Error(`POST ${url} responded with ${response.status}`);
      });
    }
  }
}
