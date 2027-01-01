import { toProjection } from '../mappers.js';
import { sql } from '../database/sql.js';

const METHODS = ['GET', 'HEAD'];
const PROJECTION_PATH = /^\/projections\/([^/]+)\/v(\d+)$/;
const INTEGER = /^\d+$/;
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;

class HttpError extends Error {
  constructor(status, message, headers) {
    super(message);
    this.status = status;
    this.headers = headers;
  }
}

class UnservableError extends HttpError {
  constructor({ path, value }) {
    super(500, `JSON cannot hold the value ${value} at /${path.join('/')}`);
    this.detail = { path, value: String(value) };
  }
}

async function handle(request, basePath, resolve) {
  const response = await respond(request, basePath.replace(/\/+$/, ''), resolve);
  return request.method === 'HEAD' ? new Response(null, { status: response.status, headers: response.headers }) : response;
}

async function respond(request, basePath, resolve) {
  const url = new URL(request.url);
  try {
    const route = url.pathname.startsWith(basePath) ? resolve(url.pathname.slice(basePath.length), basePath) : undefined;
    if (!route) throw new HttpError(404, `No route for ${url.pathname}`);
    const methods = route.methods ?? METHODS;
    if (!methods.includes(request.method)) throw new HttpError(405, `Method ${request.method} is not allowed`, { Allow: methods.join(', ') });
    return await route(url);
  } catch (err) {
    if (err instanceof HttpError) return json(err.status, { error: err.message, ...err.detail }, { ...err.headers, 'Cache-Control': 'no-cache' });
    if (typeof err.code === 'string' && err.code.startsWith('22')) return json(400, { error: err.message }, { 'Cache-Control': 'no-cache' });
    throw err;
  }
}

function decode(name, kind) {
  try {
    return decodeURIComponent(name);
  } catch {
    throw new HttpError(400, `Malformed ${kind} name '${name}'`);
  }
}

async function findProjection(tx, name, version) {
  const { rows } = await tx.query(sql.projections.getForShare, [name, version]);
  if (rows.length) return toProjection(rows[0]);
  const { rowCount: dropped } = await tx.query(sql.projections.checkDropped, [name, version]);
  if (dropped) throw new HttpError(410, `Projection '${name} v${version}' was dropped`);
  throw new HttpError(404, `Projection '${name} v${version}' does not exist`);
}

function getValue(url, name) {
  const values = url.searchParams.getAll(name);
  if (values.length > 1) throw new HttpError(400, `Query parameter '${name}' must not be repeated`);
  return values[0] ?? null;
}

function getInteger(url, name) {
  const value = getValue(url, name);
  if (value === null) throw new HttpError(400, `Missing query parameter '${name}'`);
  if (!INTEGER.test(value)) throw new HttpError(400, `Query parameter '${name}' must be an integer`);
  return Number(value);
}

function getTimestamp(url, name) {
  const value = getValue(url, name);
  if (value === null) return undefined;
  if (!TIMESTAMP.test(value)) throw new HttpError(400, `Query parameter '${name}' must be an ISO 8601 timestamp with a time zone offset`);
  return value;
}

function isTimestamp(value) {
  return typeof value === 'string' && TIMESTAMP.test(value);
}

async function readJson(request, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request.body ?? []) {
    size += chunk.byteLength;
    if (size > limit) throw new HttpError(413, `The request body is larger than ${limit} bytes`);
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'The request body must be JSON');
  }
}

function findUnservable(value) {
  if (typeof value === 'number') return Number.isFinite(value) ? undefined : { path: [], value };
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? { path: [], value } : undefined;
  if (value === null || typeof value !== 'object') return undefined;
  for (const [key, item] of Object.entries(value)) {
    const found = findUnservable(item);
    if (found) return { path: [Array.isArray(value) ? Number(key) : key, ...found.path], value: found.value };
  }
  return undefined;
}

function stringify(body, path = []) {
  const found = findUnservable(body);
  if (found) throw new UnservableError({ path: [...path, ...found.path], value: found.value });
  return JSON.stringify(body);
}

function json(status, body, headers) {
  return new Response(stringify(body), { status, headers: { 'Content-Type': 'application/json', ...headers } });
}

export { HttpError, stringify, PROJECTION_PATH, handle, decode, findProjection, getValue, getInteger, getTimestamp, isTimestamp, readJson, json };
