import { escapeIdentifier } from 'pg';

import { json } from '../handler.js';
import { STRING } from '../openapi.js';
import { getFormat } from '../projections/documents.js';
import { csv } from '../projections/csv.js';
import { fieldReader } from '../../database/type-parsers.js';
import { ENTITY_PARAMETERS, loadEntity, fieldsAt, fieldValue, predicates, where, keyOrder } from './entity.js';
import { pageParameters, pageResponses, getPageRequest, keyColumns,cursorPredicates, cursorValues, toPage, countPage, pageHeaders } from './pages.js';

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
        description: 'The records of the entity as they stand at the change set, ordered by key. Each record has the fields the entity has at that change set',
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
    const values = [request.changeSetId, ...filters, ...cursorValues(request), request.size + 1];
    const columns = [...fields.map((field) => `a.${escapeIdentifier(field)}`), ...keyColumns('a', entity)].join(', ');
    const source = `${entity.aggregate}($1) a${where([...matching, ...cursorPredicates('a', entity, request, 1 + filters.length)])}`;
    const limit = `LIMIT $${values.length}`;
    const inFunctionOrder = `SELECT a.* FROM ${source} ${limit}`;
    const text = request.before
      ? `SELECT ${columns} FROM ${source} ORDER BY ${keyOrder('a', entity, 'DESC')} ${limit}`
      : `SELECT ${columns} FROM (${inFunctionOrder}) a ORDER BY ${keyOrder('a', entity)}`;
    const page = toPage((await fieldReader(tx).query(text, values)).rows, request);
    const records = page.rows.map((row) => Object.fromEntries(fields.map((field) => [field, fieldValue(entity, field, row[field])])));
    const headers = pageHeaders(url, entity, page, total);
    return format === 'csv' ? csv(records, headers, fields.map((name) => ({ name, path: [name] }))) : json(200, records, headers);
  });
}

export { routes, paths, schemas };
