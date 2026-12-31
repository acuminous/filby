import { json } from '../handler.js';
import { STRING, INTEGER, CACHE_CONTROL, object, response, errorResponse } from '../openapi.js';
import { getPaging } from '../projections/documents.js';
import { PAGING, pagingParameters, loadPage, pageHeaders } from '../entity-data/pages.js';
import { sql } from '../../database/sql.js';

const HEADERS = {
  'Cache-Control': CACHE_CONTROL,
  'X-Total-Count': { description: 'The number of applied migrations, whatever the page', schema: INTEGER },
  Link: { description: 'The next and previous pages, where they exist', schema: STRING },
};

const routes = [
  [/^\/migrations$/, listApplied],
];

const paths = {
  '/migrations': {
    get: {
      operationId: 'listAppliedMigrations',
      summary: 'Applied migrations',
      description: "The migrations recorded as applied to the database, most recently applied first, from Filby's own directory and every configured directory. Each has the time it was applied and its file, where the instance has one",
      parameters: pagingParameters(PAGING),
      responses: {
        200: response('The applied migrations', { type: 'array', items: { $ref: '#/components/schemas/AppliedMigration' } }, HEADERS),
        400: errorResponse('A page or page size that is not a positive integer'),
      },
    },
  },
};

const schemas = {
  AppliedMigration: object({
    namespace: STRING,
    level: INTEGER,
    comment: STRING,
    applied: { type: 'string', format: 'date-time' },
    file: { anyOf: [{ $ref: '#/components/schemas/MigrationFile' }, { type: 'null' }] },
  }),
};

async function listApplied(_filby, _match, { migrationFile, withSnapshot }, url) {
  const paging = getPaging(url, PAGING);
  return withSnapshot(async (tx) => {
    const { rows, total } = await loadPage(tx, (limit) => `${sql.migrations.listAppliedNewestFirst} ${limit}`, [], paging);
    const migrations = rows.map(({ namespace, level, comment, applied }) => ({ namespace, level, comment, applied, file: migrationFile(namespace, level) }));
    return json(200, migrations, pageHeaders(url, paging, migrations, total));
  });
}

export { routes, paths, schemas };
