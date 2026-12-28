import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';

const PUBLIC = new URL('../public/', import.meta.url);
const FILES = { '/': ['index.html', 'text/html; charset=utf-8'], '/control.js': ['control.js', 'text/javascript; charset=utf-8'], '/control.css': ['control.css', 'text/css; charset=utf-8'] };
const MAX_BODY = 65536;

export function createControl(sandbox) {
  const routes = [
    ['POST', /^\/api\/scenario$/, (body) => sandbox.loadScenario(body.name)],
    ['POST', /^\/api\/reset$/, () => sandbox.reset()],
    ['POST', /^\/api\/driver\/changes$/, (body) => sandbox.changeArrives(body)],
    ['POST', /^\/api\/driver\/drafts$/, (body) => sandbox.draftArrives(body)],
    ['POST', /^\/api\/driver\/actions$/, (body) => sandbox.act(body)],
    ['POST', /^\/api\/driver\/faults$/, (body) => sandbox.fault(body)],
    ['POST', /^\/api\/servers\/([^/]+)\/applied$/, (body, id) => sandbox.apply(id, body)],
    ['POST', /^\/api\/servers\/([^/]+)\/versions$/, (body, id) => sandbox.setVersions(id, body)],
    ['POST', /^\/api\/servers\/([^/]+)\/hooks$/, (body, id) => sandbox.setHook(id, body)],
    ['POST', /^\/api\/servers\/([^/]+)\/mode$/, (body, id) => sandbox.setMode(id, body)],
  ];
  let queue = Promise.resolve();

  async function respond(request) {
    const target = URL.parse(request.url, 'http://localhost');
    if (!target) return json(400, { error: `The sandbox cannot read the request target ${request.url}` });
    const { pathname } = target;
    if (pathname === '/api/state') return request.method === 'GET' ? json(200, { state: await sandbox.state() }) : notAllowed(request, 'GET');
    const route = routes.find(([, pattern]) => pattern.test(pathname));
    if (route) return request.method === route[0] ? change(request, route, pathname) : notAllowed(request, route[0]);
    if (pathname.startsWith('/api/')) return json(404, { error: `The sandbox has nothing at ${pathname}` });
    if (request.method !== 'GET') return notAllowed(request, 'GET');
    const [file, type] = Object.hasOwn(FILES, pathname) ? FILES[pathname] : [];
    if (!file) return json(404, { error: `The sandbox has nothing at ${pathname}` });
    return { status: 200, headers: { 'Content-Type': type, 'Cache-Control': 'no-cache' }, body: await readFile(fileURLToPath(new URL(file, PUBLIC))) };
  }

  async function change(request, [, pattern, act], pathname) {
    if ((request.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase() !== 'application/json') return json(415, { error: 'The body of this request must be JSON, with the content type application/json' });
    const body = await parse(request);
    if (!body) return json(400, { error: 'The body of this request must be a JSON object' });
    const [, encoded] = pathname.match(pattern);
    const id = decode(encoded);
    if (encoded && id === undefined) return json(400, { error: `The sandbox cannot read the server id ${encoded}` });
    const turn = queue.then(async () => ({ ...(await act(body, id)), state: await sandbox.state() }));
    queue = turn.catch(() => {});
    return turn.then(
      (answer) => json(200, answer),
      (err) => json(400, { error: err.message }),
    );
  }

  return createServer(async (request, response) => {
    const { status, headers, body } = await respond(request).catch((err) => json(500, { error: err.message }));
    response.writeHead(status, headers);
    response.end(body);
  });
}

async function parse(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY) return undefined;
    chunks.push(chunk);
  }
  try {
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
    return typeof body === 'object' && body !== null && !Array.isArray(body) ? body : undefined;
  } catch {
    return undefined;
  }
}

function decode(encoded) {
  try {
    return encoded && decodeURIComponent(encoded);
  } catch {
    return undefined;
  }
}

function notAllowed(request, method) {
  return json(405, { error: `Method ${request.method} is not allowed` }, { Allow: method });
}

function json(status, body, headers) {
  return { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...headers }, body: JSON.stringify(body) };
}
