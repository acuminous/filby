import { readFile, stat } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../dist/', import.meta.url));
const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.xml': 'application/xml',
  '.txt': 'text/plain; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.woff2': 'font/woff2',
};

const server = createServer(async (req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://localhost').pathname);
  const send = async (status, file) => {
    const body = await readFile(file);
    res.writeHead(status, { 'content-type': types[extname(file)] ?? 'application/octet-stream' }).end(body);
  };
  try {
    const file = join(root, normalize(path));
    if (!(await stat(file)).isDirectory()) return await send(200, file);
    if (!path.endsWith('/')) return res.writeHead(301, { location: `${path}/` }).end();
    await send(200, join(file, 'index.html'));
  } catch {
    await send(404, join(root, '404.html'));
  }
});

server.listen(Number(process.argv[2] ?? 4329), () => console.log(`http://localhost:${server.address().port}/`));
