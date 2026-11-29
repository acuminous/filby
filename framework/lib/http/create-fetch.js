import { handle, json } from './handler.js';
import { document } from './openapi.js';

const INFO = { title: 'Filby', version: '1.0.0' };

export function createFetch({ resources, schemas }) {
  const routes = resources.flatMap((resource) => resource.routes.map(([pattern, load]) => ({ pattern, load, cacheControl: resource.cacheControl })));
  const paths = Object.assign({}, ...resources.map((resource) => resource.paths));
  const components = Object.assign({ ...schemas }, ...resources.map((resource) => resource.schemas));

  return async (filby, request, { basePath = '', info = INFO } = {}, instance) => handle(request, basePath, (pathname, base) => {
    if (pathname === '/openapi.json') return async () => respond(document(base, info, paths, components), 'no-cache');
    const route = routes.find(({ pattern }) => pattern.test(pathname));
    return route && (async (url) => respond(await route.load(filby, pathname.match(route.pattern), instance, url), route.cacheControl));
  });
}

function respond(result, cacheControl) {
  if (!(result instanceof Response)) return json(200, result, { 'Cache-Control': cacheControl });
  result.headers.set('Cache-Control', cacheControl);
  return result;
}
