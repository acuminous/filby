import { projectionArguments, parameterHint } from '../../naming.js';
import { MissingFunctionError, RelationError } from '../../errors.js';
import { HttpError, PROJECTION_PATH, findProjection, decode, getValue, getInteger, getTimestamp, json } from '../handler.js';
import { getChangeSetInForce } from '../../change-sets/get-change-set-in-force.js';
import { toChangeSet } from '../../mappers.js';
import { sql } from '../../database/sql.js';
import { getColumns, csv } from './csv.js';
import { notInForce } from './change-set.js';
import { canonicalQuery } from './canonical-query.js';

const POSITIVE_INTEGER = /^[1-9]\d*$/;
const SINGLE = ['fby_change_set_id', 'fby_at', 'fby_page', 'fby_page_size', 'fby_format'];
const RESERVED = [...SINGLE, 'fby_include', 'fby_exclude'];
const FORMATS = ['json', 'csv'];

const routes = [
  [PROJECTION_PATH, getProjection],
];

async function getProjection(filby, [, encoded, version], url, loadDocuments) {
  const name = decode(encoded, 'projection');
  return filby.withTransaction(async (tx) => {
    const projection = await findProjection(tx, name, Number(version));
    const declaration = await getDeclaration(tx, projection);
    refuseRepeats(url, declaration);
    if (!url.searchParams.has('fby_change_set_id')) return redirectToChangeSetInForce(tx, url, projection);
    if (url.searchParams.has('fby_at')) throw new HttpError(400, "Query parameter 'fby_at' cannot be combined with 'fby_change_set_id'");
    const changeSet = await findChangeSet(tx, getInteger(url, 'fby_change_set_id'));
    const parameters = getParameters(url, projection, declaration);
    const { page, size } = getPaging(url, declaration);
    const format = getFormat(url);
    const relations = getRelations(url);
    const columns = format === 'csv' && declaration.root_entity_id ? await getColumns(tx, projection, changeSet.id, relations).catch(refuse) : undefined;
    const load = (pageOffset, pageSize) => loadDocuments(tx, projection, changeSet.id, { parameters, pageOffset, pageSize, ...relations }).catch(refuse);
    const { documents, total } = await loadPage(load, page, size);
    const headers = {
      ETag: `"${changeSet.entityTag}"`,
      'Last-Modified': changeSet.lastModified.toUTCString(),
      'Cache-Control': 'max-age=31536000, immutable',
      'X-Total-Count': String(total),
      ...links(url, page, size, documents.length, total),
    };
    return format === 'csv' ? csv(documents, headers, columns) : json(200, documents, headers);
  });
}

async function redirectToChangeSetInForce(tx, url, projection) {
  const at = getTimestamp(url, 'fby_at');
  const changeSet = await getChangeSetInForce(tx, { projection, at });
  if (!changeSet) throw new HttpError(404, notInForce(projection, at));
  const target = new URL(url);
  target.searchParams.delete('fby_at');
  target.searchParams.set('fby_change_set_id', changeSet.id);
  return new Response(null, { status: 307, headers: { Location: `${target.pathname}?${canonicalQuery(target.searchParams)}`, 'Cache-Control': 'no-cache' } });
}

async function findChangeSet(tx, changeSetId) {
  const { rows } = await tx.query(sql.changeSets.get, [changeSetId]);
  if (!rows.length) throw new HttpError(400, `Change set ${changeSetId} does not exist`);
  return toChangeSet(rows[0]);
}

async function getDeclaration(tx, projection) {
  const { rows: [declaration] } = await tx.query(sql.projections.getPaging, [projection.id]);
  const { rows: parameters } = await tx.query(sql.projections.listParameters, [projection.id]);
  return { ...declaration, parameters };
}

function refuseRepeats(url, declaration) {
  const declared = declaration.parameters.flatMap(projectionArguments).filter(({ array }) => !array);
  for (const name of [...SINGLE, ...declared.map(({ name }) => name)]) getValue(url, name);
}

function getParameters(url, projection, declaration) {
  const declared = declaration.parameters.flatMap(projectionArguments);
  for (const key of new Set(url.searchParams.keys())) {
    if (RESERVED.includes(key)) continue;
    if (!declared.some(({ name }) => name === key)) throw new HttpError(400, `Projection '${projection.key}' has no parameter '${key}'${parameterHint(declared.map(({ name }) => name))}`);
  }
  return Object.fromEntries(declared.filter(({ name }) => url.searchParams.has(name)).map(({ name, array }) => [name, array ? url.searchParams.getAll(name) : getValue(url, name)]));
}

function getRelations(url) {
  if (url.searchParams.has('fby_include') && url.searchParams.has('fby_exclude')) throw new HttpError(400, "Query parameter 'fby_include' cannot be combined with 'fby_exclude'");
  const [include, exclude] = ['fby_include', 'fby_exclude'].map((name) => {
    if (!url.searchParams.has(name)) return undefined;
    const values = url.searchParams.getAll(name);
    if (values.includes('')) throw new HttpError(400, `Query parameter '${name}' must not be empty`);
    return values;
  });
  return { include, exclude };
}

function refuse(err) {
  if (err instanceof RelationError) throw new HttpError(400, err.message);
  if (err instanceof MissingFunctionError) throw new HttpError(500, err.message);
  throw err;
}

function getPaging(url, declaration) {
  const page = getPositiveInteger(url, 'fby_page') ?? 1;
  const pageSize = getPositiveInteger(url, 'fby_page_size');
  const size = declaration.page_size ? Math.min(pageSize ?? declaration.page_size, declaration.page_max) : pageSize;
  return { page, size };
}

function getFormat(url) {
  const format = getValue(url, 'fby_format') ?? 'json';
  if (!FORMATS.includes(format)) throw new HttpError(400, "Query parameter 'fby_format' must be 'json' or 'csv'");
  return format;
}

async function loadPage(load, page, size) {
  if (size !== undefined) return load((page - 1) * size, size);
  if (page === 1) return load(0, undefined);
  const { total } = await load(0, 1);
  return { documents: [], total };
}

function links(url, page, size, count, total) {
  const entries = [];
  if (page > 1) entries.push(link(url, page - 1, 'prev'));
  if (size !== undefined && (page - 1) * size + count < total) entries.push(link(url, page + 1, 'next'));
  return entries.length ? { Link: entries.join(', ') } : {};
}

function link(url, page, rel) {
  const target = new URL(url);
  target.searchParams.set('fby_page', page);
  return `<${target.pathname}?${canonicalQuery(target.searchParams)}>; rel="${rel}"`;
}

function getPositiveInteger(url, name) {
  const value = getValue(url, name);
  if (value === null) return undefined;
  if (!POSITIVE_INTEGER.test(value)) throw new HttpError(400, `Query parameter '${name}' must be a positive integer`);
  return Number(value);
}

export { routes, findChangeSet, getPaging, getFormat, links };
