import { escapeIdentifier } from 'pg';

import { json } from '../handler.js';
import { object } from '../openapi.js';
import { sql } from '../../database/sql.js';
import { fieldReader } from '../../database/type-parsers.js';
import { ENTITY_PARAMETERS, NOT_FINITE, loadEntity, fieldsAt, fieldValue, predicates, where, keyOrder } from './entity.js';
import { pageParameters, pageResponses, getPageRequest, keyColumns,cursorPredicates, cursorValues, between, keyOf, toPage, countPage, pageHeaders } from './pages.js';

const routes = [
  [/^\/entities\/([^/]+)\/v(\d+)\/delta$/, getDelta],
];

function paths({ entityPaging }) {
  return {
    '/entities/{name}/v{version}/delta': {
      get: {
        operationId: 'getEntityDelta',
        summary: 'Entity delta',
        description: `One entry for each frame the change set holds for the entity, ordered by key. ${NOT_FINITE}`,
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
    const filters = request.filters.map(({ value }) => value);
    const matching = ['x.fby_change_set_id = $1', ...predicates('x', request.filters, 1)];
    const total = await countPage(tx, `SELECT COUNT(*) AS total FROM ${entity.table} x${where(matching)}`, [request.changeSetId, ...filters], request);
    const values = [request.changeSetId, ...filters, ...cursorValues(request), request.size + 1];
    const columns = ['x.fby_action', ...fields.map((field, index) => `x.${escapeIdentifier(field)} AS r${index}`), ...keyColumns('x', entity)].join(', ');
    const text = [
      `SELECT ${columns} FROM ${entity.table} x${where([...matching, ...cursorPredicates('x', entity, request, 1 + filters.length)])}`,
      `ORDER BY ${keyOrder('x', entity, request.before ? 'DESC' : 'ASC')} LIMIT $${values.length}`,
    ].join(' ');
    const reader = fieldReader(tx);
    const page = toPage((await reader.query(text, values)).rows, request);
    const previous = await loadPrevious(reader, entity, previousId, previousFields, page.rows);
    const entries = page.rows.map((row) => toEntry(row, entity, fields, previousFields, previous.get(keyText(entity, row))));
    return json(200, entries, pageHeaders(url, entity, page, total));
  });
}

async function loadPrevious(reader, entity, previousId, previousFields, rows) {
  if (previousId === null || rows.length === 0) return new Map();
  const columns = [...previousFields.map((field, index) => `p.${escapeIdentifier(field)} AS p${index}`), ...keyColumns('p', entity)].join(', ');
  const text = `SELECT ${columns} FROM ${entity.aggregate}($1) p${where(between('p', entity, 1))}`;
  const { rows: found } = await reader.query(text, [previousId, ...keyOf(entity, rows[0]), ...keyOf(entity, rows.at(-1))]);
  return new Map(found.map((row) => [keyText(entity, row), row]));
}

function keyText(entity, row) {
  return JSON.stringify(keyOf(entity, row));
}

function toEntry(row, entity, fields, previousFields, before) {
  const held = row.fby_action === 'DELETE' ? entity.key : fields;
  const record = Object.fromEntries(held.map((field) => [field, fieldValue(entity, field, row[`r${fields.indexOf(field)}`])]));
  const previous = before ? Object.fromEntries(previousFields.map((field, index) => [field, fieldValue(entity, field, before[`p${index}`])])) : null;
  return { action: row.fby_action, record, previous };
}

export { routes, paths, schemas };
