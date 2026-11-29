import { getRequestListener } from '@hono/node-server';

import { configure } from './config.js';
import { createUi, isDataRoute } from './create-ui.js';

export function devServers(env) {
  return {
    name: 'filby-ui-servers',
    apply: 'serve',
    async configureServer(server) {
      const { options = { servers: [] } } = await configure(env);
      const listener = getRequestListener(createUi({ ...options, basePath: '' }).fetch, { overrideGlobalObjects: false });
      server.middlewares.use((request, response, next) => (isDataRoute(new URL(request.url, 'http://localhost').pathname) ? listener(request, response) : next()));
    },
    transformIndexHtml() {
      return [{ tag: 'base', attrs: { href: '/' }, injectTo: 'head-prepend' }];
    },
  };
}
