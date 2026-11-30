import { toChangeSet } from '../../mappers.js';
import { INTEGER, CACHE_CONTROL_HEADERS, response } from '../openapi.js';
import { schemas as projectionSchemas, toMigration } from '../declarations/projections.js';
import { ENTITY_PARAMETERS, KEY_PARAMETER, entityErrors, loadEntity, getFilters, predicates } from './entity.js';

const { ProjectionChangeSet } = projectionSchemas;

const routes = [
  [/^\/entities\/([^/]+)\/v(\d+)\/change-sets$/, listChangeSets],
];

const paths = {
  '/entities/{name}/v{version}/change-sets': {
    get: {
      operationId: 'listEntityChangeSets',
      summary: 'Entity change sets',
      description: 'The change sets that hold a frame for the entity, oldest first, each with the number of records it set and deleted, the migration file that added it and the address the file can be read at',
      parameters: [...ENTITY_PARAMETERS, KEY_PARAMETER],
      responses: {
        200: response('The change sets of the entity', { type: 'array', items: { $ref: '#/components/schemas/EntityChangeSet' } }, CACHE_CONTROL_HEADERS),
        ...entityErrors('A key field that is repeated'),
      },
    },
  },
};

const schemas = {
  EntityChangeSet: {
    ...ProjectionChangeSet,
    properties: { ...ProjectionChangeSet.properties, set: INTEGER, deleted: INTEGER },
    required: [...ProjectionChangeSet.required, 'set', 'deleted'],
  },
};

async function listChangeSets(filby, match, { migrationUrl }, url) {
  return filby.withTransaction(async (tx) => {
    const entity = await loadEntity(tx, match);
    const filters = getFilters(url, entity);
    const frames = [
      "SELECT x.fby_change_set_id, (COUNT(*) FILTER (WHERE x.fby_action = 'SET'))::INTEGER AS set_count, (COUNT(*) FILTER (WHERE x.fby_action = 'DELETE'))::INTEGER AS deleted_count",
      `FROM ${entity.table} x`,
      ...(filters.length ? [`WHERE ${predicates('x', filters, 0).join(' AND ')}`] : []),
      'GROUP BY x.fby_change_set_id',
    ].join(' ');
    const text = [
      'SELECT c.id AS change_set_id, c.effective, c.description, c.last_modified, c.entity_tag, c.reissued_from, c.migration, f.set_count, f.deleted_count',
      'FROM fby_change_set c',
      `INNER JOIN (${frames}) f ON f.fby_change_set_id = c.id`,
      'WHERE c.superseded_by IS NULL',
      'ORDER BY c.id',
    ].join(' ');
    const { rows } = await tx.query(text, filters.map(({ value }) => value));
    return rows.map((row) => ({ ...toChangeSet(row), migration: toMigration(row.migration, migrationUrl), set: row.set_count, deleted: row.deleted_count }));
  });
}

export { routes, paths, schemas };
