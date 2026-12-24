import { STRING, CACHE_CONTROL_HEADERS, object, response } from '../openapi.js';
import { sql } from '../../database/sql.js';

const DATE_TIME = { type: 'string', format: 'date-time' };

const routes = [
  [/^\/instances$/, list],
];

const paths = {
  '/instances': {
    get: {
      operationId: 'listInstances',
      summary: 'Running instances',
      description: 'The instances of the application recorded in the database, in the order they started, each with the version it recorded. The record of an instance that ended without removing it stays in the list until another instance removes it, which happens at the first refresh after the record has gone three minutes without one',
      responses: {
        200: response('The running instances', { type: 'array', items: { $ref: '#/components/schemas/Instance' } }, CACHE_CONTROL_HEADERS),
      },
    },
  },
};

const schemas = {
  Instance: object({
    id: { type: 'string', format: 'uuid' },
    version: { anyOf: [STRING, { type: 'null' }] },
    started: DATE_TIME,
    refreshed: DATE_TIME,
  }),
};

async function list(filby) {
  return filby.withTransaction(async (tx) => {
    const { rows } = await tx.query(sql.instances.list);
    return rows.map(({ id, version, started, refreshed }) => ({ id, version, started, refreshed }));
  });
}

export { routes, paths, schemas };
