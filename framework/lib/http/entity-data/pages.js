import { escapeIdentifier } from 'pg';

import { HttpError, getValue, getInteger } from '../handler.js';
import { STRING, INTEGER, CACHE_CONTROL, response, unservableResponse } from '../openapi.js';
import { findChangeSet, getPaging } from '../projections/documents.js';
import { canonicalQuery } from '../projections/canonical-query.js';
import { KEY_PARAMETER, entityErrors, getFilters } from './entity.js';

const PAGING = { page_size: 100, page_max: 1000 };
const CURSORS = ['fby_after', 'fby_before'];
const OWN_PARAMETERS = ['fby_change_set_id', ...CURSORS, 'fby_page_size'];

function pagingOf(pageMax = PAGING.page_max) {
  return { page_size: Math.min(PAGING.page_size, pageMax), page_max: pageMax };
}

function pageParameters({ page_size, page_max }) {
  return [
    { name: 'fby_change_set_id', in: 'query', required: true, schema: INTEGER },
    KEY_PARAMETER,
    { name: 'fby_after', in: 'query', description: 'The key the page starts after, as the next link gives it: a JSON array with the value of each key field as a string, in the order of the key', schema: STRING },
    { name: 'fby_before', in: 'query', description: 'The key the page ends before, as the prev link gives it, in the form of fby_after. It cannot be combined with fby_after', schema: STRING },
    { name: 'fby_page_size', in: 'query', schema: { type: 'integer', minimum: 1, default: page_size, maximum: page_max } },
  ];
}

const PAGE_HEADERS = {
  'Cache-Control': CACHE_CONTROL,
  'X-Total-Count': { description: 'The number of entries that matched the key filters. It is sent with the first page only, which is the page asked for with neither fby_after nor fby_before', schema: INTEGER },
  Link: { description: 'The next and previous pages, where they exist. The last page has no next link', schema: STRING },
};

function pageResponses(description, items) {
  return { 200: response(description, { type: 'array', items }, PAGE_HEADERS), ...entityErrors('A missing or malformed query parameter, a page asked for by number, a change set that does not exist'), 500: unservableResponse('A stored timestamp beyond the range of a JSON date') };
}

async function getPageRequest(tx, url, entity, paging, own = []) {
  const { id: changeSetId } = await findChangeSet(tx, getInteger(url, 'fby_change_set_id'));
  if (url.searchParams.has('fby_page')) throw new HttpError(400, "Query parameter 'fby_page' is not supported. Follow the Link header to the next page");
  const filters = getFilters(url, entity, [...OWN_PARAMETERS, ...own]);
  const { size } = getPaging(url, paging);
  const [after, before] = CURSORS.map((name) => getKey(url, name, entity));
  if (after && before) throw new HttpError(400, "Query parameter 'fby_after' cannot be combined with 'fby_before'");
  return { changeSetId, filters, size, after, before };
}

function getKey(url, name, entity) {
  const value = getValue(url, name);
  if (value === null) return undefined;
  const key = parse(value);
  if (Array.isArray(key) && key.length === entity.key.length && key.every((part) => typeof part === 'string')) return key;
  throw new HttpError(400, `Query parameter '${name}' must be a JSON array of ${entity.key.length} strings, one for each key field of entity '${entity.label}'`);
}

function parse(value) {
  try {
    return JSON.parse(value);
  } catch {
    return undefined;
  }
}

function keyColumns(alias, entity) {
  return entity.key.map((field, index) => `${alias}.${escapeIdentifier(field)}::text AS fby_key_${index}`);
}

function keyRow(alias, entity) {
  return `(${entity.key.map((field) => `${alias}.${escapeIdentifier(field)}`).join(', ')})`;
}

function placeholders(count, offset) {
  return `(${Array.from({ length: count }, (_, index) => `$${offset + index + 1}`).join(', ')})`;
}

function cursorOf({ after, before }) {
  if (after) return { operator: '>', key: after };
  return before ? { operator: '<', key: before } : undefined;
}

function cursorPredicates(alias, entity, request, offset) {
  const cursor = cursorOf(request);
  return cursor ? [`${keyRow(alias, entity)} ${cursor.operator} ${placeholders(entity.key.length, offset)}`] : [];
}

function cursorValues(request) {
  return cursorOf(request)?.key ?? [];
}

function upTo(alias, entity, offset) {
  return `${keyRow(alias, entity)} <= ${placeholders(entity.key.length, offset)}`;
}

function between(alias, entity, offset) {
  return [`${keyRow(alias, entity)} >= ${placeholders(entity.key.length, offset)}`, upTo(alias, entity, offset + entity.key.length)];
}

function keyOf(entity, row) {
  return entity.key.map((_, index) => row[`fby_key_${index}`]);
}

function toPage(read, { size, after, before }) {
  const more = read.length > size;
  const kept = read.slice(0, size);
  const rows = before ? kept.reverse() : kept;
  return { rows, prev: rows.length > 0 && (before ? more : after !== undefined), next: rows.length > 0 && (before ? true : more) };
}

async function countPage(tx, text, values, request) {
  if (cursorOf(request)) return undefined;
  const { rows: [{ total }] } = await tx.query(text, values);
  return Number(total);
}

function pageHeaders(url, entity, { rows, prev, next }, total) {
  const entries = [
    ...(prev ? [link(url, 'fby_before', keyOf(entity, rows[0]), 'prev')] : []),
    ...(next ? [link(url, 'fby_after', keyOf(entity, rows.at(-1)), 'next')] : []),
  ];
  return { ...(total !== undefined && { 'X-Total-Count': String(total) }), ...(entries.length && { Link: entries.join(', ') }) };
}

function link(url, name, key, rel) {
  const target = new URL(url);
  for (const cursor of CURSORS) target.searchParams.delete(cursor);
  target.searchParams.set(name, JSON.stringify(key));
  return `<${target.pathname}?${canonicalQuery(target.searchParams)}>; rel="${rel}"`;
}

export { pagingOf, pageParameters, pageResponses, getPageRequest, keyColumns, cursorPredicates, cursorValues, upTo, between, keyOf, toPage, countPage, pageHeaders };
