import { handle, json } from './handler.js';
import { document } from './openapi.js';

const INFO = { title: 'Filby', version: '1.0.0' };

export function createFetch({ resources, schemas }) {
  const routes = resources.flatMap((resource) => resource.routes.map(([pattern, load, method]) => ({ pattern, load, method, cacheControl: resource.cacheControl })));
  const paths = (instance) => Object.assign({}, ...resources.map((resource) => (typeof resource.paths === 'function' ? resource.paths(instance) : resource.paths)));
  const components = Object.assign({ ...schemas }, ...resources.map((resource) => resource.schemas));

  return async (filby, request, { basePath = '', info = INFO } = {}, instance) => handle(request, basePath, (pathname, base) => {
    if (pathname === '/openapi.json') return async () => respond(document(base, info, paths(instance), components), 'no-cache');
    const route = routes.find(({ pattern }) => pattern.test(pathname));
    if (!route) return undefined;
    const run = async (url) => respond(await route.load(filby, pathname.match(route.pattern), instance, url, request), route.cacheControl);
    return route.method ? Object.assign(run, { methods: [route.method] }) : run;
  });
}

function respond(result, cacheControl) {
  if (!(result instanceof Response)) return json(200, result, { 'Cache-Control': cacheControl });
  result.headers.set('Cache-Control', cacheControl);
  return result;
}
