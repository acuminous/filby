import { getInteger, json } from '../handler.js';
import { STRING, INTEGER, CACHE_CONTROL, response } from '../openapi.js';
import { findChangeSet, getPaging, getFormat, links } from '../projections/documents.js';
import { csv } from '../projections/csv.js';
import { KEY_PARAMETER, entityErrors, getFilters } from './entity.js';

const PAGING = { page_size: 100, page_max: 1000 };
const OWN_PARAMETERS = ['fby_change_set_id', 'fby_page', 'fby_page_size', 'fby_format'];

const PAGE_PARAMETERS = [
  { name: 'fby_change_set_id', in: 'query', required: true, schema: INTEGER },
  KEY_PARAMETER,
  { name: 'fby_page', in: 'query', schema: { type: 'integer', minimum: 1 } },
  { name: 'fby_page_size', in: 'query', schema: { type: 'integer', minimum: 1, default: PAGING.page_size, maximum: PAGING.page_max } },
  { name: 'fby_format', in: 'query', schema: { type: 'string', enum: ['json', 'csv'], default: 'json' } },
];

const PAGE_HEADERS = {
  'Cache-Control': CACHE_CONTROL,
  'X-Total-Count': { description: 'The number of entries that matched the key filters, whatever the page', schema: INTEGER },
  Link: { description: 'The next and previous pages, where they exist', schema: STRING },
};

function pageResponses(description, items) {
  const page = response(description, { type: 'array', items }, PAGE_HEADERS);
  page.content['text/csv'] = { schema: STRING };
  return { 200: page, ...entityErrors('A missing or malformed query parameter, a change set that does not exist') };
}

async function getPageRequest(tx, url, entity) {
  const { id: changeSetId } = await findChangeSet(tx, getInteger(url, 'fby_change_set_id'));
  const filters = getFilters(url, entity, OWN_PARAMETERS);
  const { page, size } = getPaging(url, PAGING);
  const format = getFormat(url);
  return { changeSetId, filters, page, size, format };
}

async function loadPage(tx, text, values, { page, size }) {
  const query = async (offset, limit) => (await tx.query(`${text} LIMIT $${values.length + 1} OFFSET $${values.length + 2}`, [...values, limit, offset])).rows;
  const rows = await query((page - 1) * size, size);
  const [first] = rows.length === 0 && page > 1 ? await query(0, 1) : rows;
  return { rows, total: Number(first?.fby_total ?? 0) };
}

function respond(url, { page, size, format }, entries, total, columns) {
  const headers = { 'X-Total-Count': String(total), ...links(url, page, size, entries.length, total) };
  return format === 'csv' ? csv(entries, headers, columns) : json(200, entries, headers);
}

export { PAGE_PARAMETERS, pageResponses, getPageRequest, loadPage, respond };
