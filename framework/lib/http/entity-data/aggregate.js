import { escapeIdentifier } from 'pg';

import { json } from '../handler.js';
import { STRING } from '../openapi.js';
import { getFormat } from '../projections/documents.js';
import { csv } from '../projections/csv.js';
import { fieldReader } from '../../database/type-parsers.js';
import { ENTITY_PARAMETERS, NOT_FINITE, loadEntity, fieldsAt, fieldValue, predicates, where, keyOrder } from './entity.js';
import { pageParameters, pageResponses, getPageRequest, keyColumns, cursorPredicates, cursorValues, upTo, keyOf, toPage, countPage, pageHeaders } from './pages.js';

const FORMAT_PARAMETER = { name: 'fby_format', in: 'query', schema: { type: 'string', enum: ['json', 'csv'], default: 'json' } };

const routes = [
  [/^\/entities\/([^/]+)\/v(\d+)\/aggregate$/, getAggregate],
];

function paths({ entityPaging }) {
  return {
    '/entities/{name}/v{version}/aggregate': {
      get: {
        operationId: 'getEntityAggregate',
        summary: 'Entity aggregate',
        description: `The records of the entity as they stand at the change set, ordered by key. Each record has the fields the entity has at that change set. ${NOT_FINITE}`,
        parameters: [...ENTITY_PARAMETERS, ...pageParameters(entityPaging), FORMAT_PARAMETER],
        responses: responses(),
      },
    },
  };
}

const schemas = {};

function responses() {
  const all = pageResponses('The records of the entity at the change set', { type: 'object' });
  all[200].content['text/csv'] = { schema: STRING };
  return all;
}

async function getAggregate(_, match, { entityPaging, withSnapshot }, url) {
  return withSnapshot(async (tx) => {
    const entity = await loadEntity(tx, match);
    const request = await getPageRequest(tx, url, entity, entityPaging, [FORMAT_PARAMETER.name]);
    const format = getFormat(url);
    const fields = fieldsAt(entity, request.changeSetId);
    const filters = request.filters.map(({ value }) => value);
    const matching = predicates('a', request.filters, 1);
    const total = await countPage(tx, `SELECT COUNT(*) AS total FROM ${entity.aggregate}($1) a${where(matching)}`, [request.changeSetId, ...filters], request);
    const page = toPage(await readPage(fieldReader(tx), entity, fields, request), request);
    const records = page.rows.map((row) => Object.fromEntries(fields.map((field) => [field, fieldValue(entity, field, row[field])])));
    const headers = pageHeaders(url, entity, page, total);
    return format === 'csv' ? csv(records, headers, fields.map((name) => ({ name, path: [name] }))) : json(200, records, headers);
  });
}

async function readPage(reader, entity, fields, request) {
  const filters = request.filters.map(({ value }) => value);
  const matching = [...predicates('a', request.filters, 1), ...cursorPredicates('a', entity, request, 1 + filters.length)];
  const bounds = [request.changeSetId, ...filters, ...cursorValues(request)];
  const values = [...bounds, request.size + 1];
  const columns = [...fields.map((field) => `a.${escapeIdentifier(field)}`), ...keyColumns('a', entity)].join(', ');
  const source = `${entity.aggregate}($1) a${where(matching)}`;
  const limit = `LIMIT $${values.length}`;
  const inKeyOrder = `SELECT ${columns} FROM ${source} ORDER BY ${keyOrder('a', entity, request.before ? 'DESC' : 'ASC')} ${limit}`;
  if (request.before) return (await reader.query(inKeyOrder, values)).rows;

  const inFunctionOrder = `SELECT ${columns} FROM (SELECT a.* FROM ${source} ${limit}) a ORDER BY ${keyOrder('a', entity)}`;
  const { rows } = await reader.query(inFunctionOrder, values);
  if (rows.length === 0) return rows;

  const throughLast = `SELECT COUNT(*) AS found FROM ${entity.aggregate}($1) a${where([...matching, upTo('a', entity, bounds.length)])}`;
  const { rows: [{ found }] } = await reader.query(throughLast, [...bounds, ...keyOf(entity, rows.at(-1))]);
  return Number(found) === rows.length ? rows : (await reader.query(inKeyOrder, values)).rows;
}

export { routes, paths, schemas };
