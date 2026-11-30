import { escapeIdentifier } from 'pg';

import { fieldReader } from '../../database/type-parsers.js';
import { ENTITY_PARAMETERS, loadEntity, fieldsAt, fieldValue, predicates, keyOrder } from './entity.js';
import { PAGE_PARAMETERS, pageResponses, getPageRequest, loadPage, respond } from './pages.js';

const routes = [
  [/^\/entities\/([^/]+)\/v(\d+)\/aggregate$/, getAggregate],
];

const paths = {
  '/entities/{name}/v{version}/aggregate': {
    get: {
      operationId: 'getEntityAggregate',
      summary: 'Entity aggregate',
      description: 'The records of the entity as they stand at the change set, ordered by key. Each record has the fields the entity has at that change set',
      parameters: [...ENTITY_PARAMETERS, ...PAGE_PARAMETERS],
      responses: pageResponses('The records of the entity at the change set', { type: 'object' }),
    },
  },
};

const schemas = {};

async function getAggregate(filby, match, _, url) {
  return filby.withTransaction(async (tx) => {
    const entity = await loadEntity(tx, match);
    const request = await getPageRequest(tx, url, entity);
    const fields = fieldsAt(entity, request.changeSetId);
    const text = [
      `SELECT ${fields.map((field) => `a.${escapeIdentifier(field)}`).join(', ')}, COUNT(*) OVER () AS fby_total`,
      `FROM ${entity.aggregate}($1) a`,
      ...(request.filters.length ? [`WHERE ${predicates('a', request.filters, 1).join(' AND ')}`] : []),
      `ORDER BY ${keyOrder('a', entity)}`,
    ].join(' ');
    const { rows, total } = await loadPage(fieldReader(tx), text, [request.changeSetId, ...request.filters.map(({ value }) => value)], request);
    const records = rows.map((row) => Object.fromEntries(fields.map((field) => [field, fieldValue(entity, field, row[field])])));
    return respond(url, request, records, total, fields.map((name) => ({ name, path: [name] })));
  });
}

export { routes, paths, schemas };
