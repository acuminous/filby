import { escapeIdentifier } from 'pg';

import { json } from '../handler.js';
import { object } from '../openapi.js';
import { sql } from '../../database/sql.js';
import { fieldReader } from '../../database/type-parsers.js';
import { ENTITY_PARAMETERS, loadEntity, fieldsAt, fieldValue, predicates, keyOrder } from './entity.js';
import { pageParameters, pageResponses, getPageRequest, loadPage, pageHeaders } from './pages.js';

const routes = [
  [/^\/entities\/([^/]+)\/v(\d+)\/delta$/, getDelta],
];

function paths({ entityPaging }) {
  return {
    '/entities/{name}/v{version}/delta': {
      get: {
        operationId: 'getEntityDelta',
        summary: 'Entity delta',
        description: 'One entry for each frame the change set holds for the entity, ordered by key',
        parameters: [...ENTITY_PARAMETERS, ...pageParameters(entityPaging)],
        responses: pageResponses('What the change set changed in the entity', { $ref: '#/components/schemas/EntityDelta' }),
      },
    },
  };
}

const schemas = {
  EntityDelta: object({
    action: { enum: ['SET', 'DELETE'] },
    record: { type: 'object' },
    previous: { type: ['object', 'null'] },
  }),
};

async function getDelta(_, match, { entityPaging, withSnapshot }, url) {
  return withSnapshot(async (tx) => {
    const entity = await loadEntity(tx, match);
    const request = await getPageRequest(tx, url, entity, entityPaging);
    const { rows: [{ change_set_id: previousId }] } = await tx.query(sql.changeSets.getPreviousLive, [request.changeSetId]);
    const fields = fieldsAt(entity, request.changeSetId);
    const previousFields = previousId === null ? [] : fieldsAt(entity, previousId);
    const columns = [
      ...fields.map((field, index) => `x.${escapeIdentifier(field)} AS r${index}`),
      ...previousFields.map((field, index) => `p.${escapeIdentifier(field)} AS p${index}`),
    ];
    const text = [
      `SELECT x.fby_action, ${columns.join(', ')}, p.${escapeIdentifier(entity.key[0])} IS NOT NULL AS fby_existed, COUNT(*) OVER () AS fby_total`,
      `FROM ${entity.table} x`,
      `LEFT JOIN ${entity.aggregate}($2) p ON ${entity.key.map((field) => `p.${escapeIdentifier(field)} = x.${escapeIdentifier(field)}`).join(' AND ')}`,
      `WHERE ${['x.fby_change_set_id = $1', ...predicates('x', request.filters, 2)].join(' AND ')}`,
      `ORDER BY ${keyOrder('x', entity)}`,
    ].join(' ');
    const { rows, total } = await loadPage(fieldReader(tx), text, [request.changeSetId, previousId, ...request.filters.map(({ value }) => value)], request);
    const entries = rows.map((row) => toEntry(row, entity, fields, previousFields));
    return json(200, entries, pageHeaders(url, request, entries, total));
  });
}

function toEntry(row, entity, fields, previousFields) {
  const held = row.fby_action === 'DELETE' ? entity.key : fields;
  const record = Object.fromEntries(held.map((field) => [field, fieldValue(entity, field, row[`r${fields.indexOf(field)}`])]));
  const previous = row.fby_existed ? Object.fromEntries(previousFields.map((field, index) => [field, fieldValue(entity, field, row[`p${index}`])])) : null;
  return { action: row.fby_action, record, previous };
}

export { routes, paths, schemas };
