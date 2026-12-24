import { STRING, CACHE_CONTROL_HEADERS, object, response } from '../openapi.js';
import { STALE_AFTER } from '../../instances/instance-record.js';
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
      description: 'The instances of the application that are running against the database, in the order they started, each with the version it recorded. An instance that ended without removing its record is left out once the record has gone three minutes without a refresh',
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
    const { rows } = await tx.query(sql.instances.list, [STALE_AFTER]);
    return rows.map(({ id, version, started, refreshed }) => ({ id, version, started, refreshed }));
  });
}

export { routes, paths, schemas };
