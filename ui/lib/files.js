import { readFile } from 'node:fs/promises';
import { extname, join, resolve, sep } from 'node:path';

import { FRAMING } from './headers.js';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

export function createFiles(dist, basePath) {
  const root = resolve(dist);
  const index = join(root, 'index.html');
  const base = `<base href="${escapeAttribute(basePath)}/">`;

  return async (pathname) => {
    const file = locate(root, pathname);
    const body = file && file !== index ? await readFile(file).catch(() => undefined) : undefined;
    if (body) return respond(body, extname(file), pathname.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache');
    if (pathname.startsWith('/assets/')) return missing(pathname);
    const page = await readFile(index, 'utf8');
    return respond(page.replace(/<head[^>]*>/i, (head) => `${head}${base}`), '.html', 'no-cache');
  };
}

function locate(root, pathname) {
  try {
    const file = resolve(root, `.${decodeURIComponent(pathname)}`);
    return file.startsWith(`${root}${sep}`) ? file : undefined;
  } catch {
    return undefined;
  }
}

function respond(body, extension, cacheControl) {
  return new Response(body, { headers: { 'Content-Type': TYPES[extension] ?? 'application/octet-stream', 'Cache-Control': cacheControl, ...FRAMING } });
}

function missing(pathname) {
  return new Response(JSON.stringify({ error: `No file at ${pathname}` }), { status: 404, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-cache', ...FRAMING } });
}

function escapeAttribute(text) {
  return text.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
}
