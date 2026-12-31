import { escapeIdentifier } from 'pg';

import { json } from '../handler.js';
import { STRING } from '../openapi.js';
import { getFormat } from '../projections/documents.js';
import { csv } from '../projections/csv.js';
import { fieldReader } from '../../database/type-parsers.js';
import { ENTITY_PARAMETERS, loadEntity, fieldsAt, fieldValue, predicates, keyOrder } from './entity.js';
import { pageParameters, pageResponses, getPageRequest, loadPage, pageHeaders } from './pages.js';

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
    const text = (limit) => [
      `WITH latest AS (${latestFrames(entity, request.filters)}),`,
      `page AS (SELECT l.fby_frame_id, COUNT(*) OVER () AS fby_total FROM latest l WHERE l.fby_action <> 'DELETE' ORDER BY ${keyOrder('l', entity)} ${limit})`,
      `SELECT ${fields.map((field) => `x.${escapeIdentifier(field)}`).join(', ')}, p.fby_total`,
      `FROM page p INNER JOIN ${entity.table} x ON x.fby_frame_id = p.fby_frame_id`,
      `ORDER BY ${keyOrder('x', entity)}`,
    ].join(' ');
    const { rows, total } = await loadPage(fieldReader(tx), text, [request.changeSetId, ...request.filters.map(({ value }) => value)], request);
    const records = rows.map((row) => Object.fromEntries(fields.map((field) => [field, fieldValue(entity, field, row[field])])));
    const headers = pageHeaders(url, request, records, total);
    return format === 'csv' ? csv(records, headers, fields.map((name) => ({ name, path: [name] }))) : json(200, records, headers);
  });
}

function latestFrames(entity, filters) {
  return [
    `SELECT DISTINCT ON (${keyOrder('x', entity)}) x.fby_frame_id, x.fby_action, ${keyOrder('x', entity)}`,
    `FROM ${entity.table} x INNER JOIN fby_change_set cs ON cs.id = x.fby_change_set_id`,
    `WHERE ${['x.fby_change_set_id <= $1', 'cs.effective <= (SELECT effective FROM fby_change_set WHERE id = $1)', ...predicates('x', filters, 1)].join(' AND ')}`,
    `ORDER BY ${keyOrder('x', entity)}, cs.effective DESC, x.fby_change_set_id DESC, x.fby_frame_id DESC`,
  ].join(' ');
}

export { routes, paths, schemas };
