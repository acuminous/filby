import { json } from '../handler.js';
import { STRING, INTEGER, CACHE_CONTROL, object, response, errorResponse } from '../openapi.js';
import { getPaging, links } from '../projections/documents.js';
import { sql } from '../../database/sql.js';

const PAGING = { page_size: 100, page_max: 1000 };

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
      parameters: [
        { name: 'fby_page', in: 'query', schema: { type: 'integer', minimum: 1 } },
        { name: 'fby_page_size', in: 'query', schema: { type: 'integer', minimum: 1, default: PAGING.page_size, maximum: PAGING.page_max } },
      ],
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
    const { rows, total } = await loadPage(tx, sql.migrations.listAppliedNewestFirst, [], paging);
    const migrations = rows.map(({ namespace, level, comment, applied }) => ({ namespace, level, comment, applied, file: migrationFile(namespace, level) }));
    return json(200, migrations, { 'X-Total-Count': String(total), ...links(url, paging.page, paging.size, migrations.length, total) });
  });
}

async function loadPage(tx, text, values, { page, size }) {
  const query = async (offset, limit) => (await tx.query(`${text} LIMIT $${values.length + 1} OFFSET $${values.length + 2}`, [...values, limit, offset])).rows;
  const rows = await query((page - 1) * size, size);
  const [first] = rows.length === 0 && page > 1 ? await query(0, 1) : rows;
  return { rows, total: Number(first?.fby_total ?? 0) };
}

export { routes, paths, schemas };
