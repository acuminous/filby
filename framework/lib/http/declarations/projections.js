import { canonicalise } from '../../naming.js';
import { toChangeSet } from '../../mappers.js';
import { PROJECTION_PATH, decode, findProjection } from '../handler.js';
import { loadProjections, documentPath } from '../../documents/projection-tree.js';
import { STRING, INTEGER, CACHE_CONTROL_HEADERS, object, response, errorResponse } from '../openapi.js';
import { sql } from '../../database/sql.js';

const ENTITY_REFERENCE = { $ref: '#/components/schemas/EntityReference' };
const SINCE = { type: ['integer', 'null'] };
const DATE_TIME = { type: 'string', format: 'date-time' };

const PROJECTION_PARAMETERS = [
  { name: 'name', in: 'path', required: true, description: 'The projection name, URL-encoded', schema: STRING },
  { name: 'version', in: 'path', required: true, schema: INTEGER },
];

const PROJECTION_ERRORS = {
  400: errorResponse('A projection name that cannot be URL-decoded, or a version that is too large'),
  404: errorResponse('The projection does not exist'),
  410: errorResponse('The projection was dropped'),
};

const routes = [
  [/^\/projections$/, listProjections],
  [PROJECTION_PATH, getProjection],
  [/^\/projections\/([^/]+)\/v(\d+)\/change-sets$/, listChangeSets],
];

const paths = {
  '/projections': {
    get: {
      operationId: 'listProjectionDeclarations',
      summary: 'Projections',
      description: 'The projections that have not been dropped, ordered by name then version',
      responses: {
        200: response('The projections', { type: 'array', items: { $ref: '#/components/schemas/ProjectionSummary' } }, CACHE_CONTROL_HEADERS),
      },
    },
  },
  '/projections/{name}/v{version}': {
    get: {
      operationId: 'getProjectionDeclaration',
      summary: 'Projection declaration',
      description: 'How the migrations declared the projection',
      parameters: PROJECTION_PARAMETERS,
      responses: {
        200: response('The projection declaration', { $ref: '#/components/schemas/ProjectionDeclaration' }, CACHE_CONTROL_HEADERS),
        ...PROJECTION_ERRORS,
      },
    },
  },
  '/projections/{name}/v{version}/change-sets': {
    get: {
      operationId: 'listProjectionChangeSets',
      summary: 'Projection change sets',
      description: 'The change sets of the projection, oldest first, each with the migration file that added it and the address the file can be read at',
      parameters: PROJECTION_PARAMETERS,
      responses: {
        200: response('The change sets of the projection', { type: 'array', items: { $ref: '#/components/schemas/ProjectionChangeSet' } }, CACHE_CONTROL_HEADERS),
        ...PROJECTION_ERRORS,
      },
    },
  },
};

const FIELDS = { anyOf: [{ type: 'array', items: { $ref: '#/components/schemas/ProjectionField' } }, { type: 'null' }] };
const ORDER = { type: 'array', items: { $ref: '#/components/schemas/ProjectionOrder' } };

const schemas = {
  ProjectionSummary: object({
    name: STRING,
    version: INTEGER,
    description: { type: ['string', 'null'] },
    root: { anyOf: [ENTITY_REFERENCE, { type: 'null' }] },
  }),
  ProjectionDeclaration: object({
    name: STRING,
    version: INTEGER,
    description: { type: ['string', 'null'] },
    root: { anyOf: [ENTITY_REFERENCE, { type: 'null' }] },
    dependencies: { type: 'array', items: ENTITY_REFERENCE },
    query: { type: ['string', 'null'] },
    columns: { anyOf: [{ type: 'array', items: { $ref: '#/components/schemas/ProjectionColumn' } }, { type: 'null' }] },
    fields: FIELDS,
    order: ORDER,
    parameters: { type: 'array', items: { $ref: '#/components/schemas/ProjectionParameter' } },
    paging: { anyOf: [object({ pageSize: INTEGER, pageMax: INTEGER }), { type: 'null' }] },
    nests: { type: 'array', items: { $ref: '#/components/schemas/ProjectionNest' } },
  }),
  ProjectionColumn: object({ name: STRING, type: STRING }),
  ProjectionField: object({ field: STRING, as: STRING, since: SINCE }),
  ProjectionOrder: object({
    field: STRING,
    direction: { enum: ['ASC', 'DESC'] },
    nulls: { enum: ['FIRST', 'LAST', null] },
  }),
  ProjectionParameter: object({
    name: STRING,
    field: STRING,
    match: { enum: ['equals', 'prefix', 'in', 'contains', 'range', 'gt', 'gte', 'lt', 'lte'] },
    property: { anyOf: [{ type: 'array', items: STRING }, { type: 'null' }] },
    since: SINCE,
  }),
  ProjectionNest: object({
    name: STRING,
    lookup: { type: 'boolean' },
    entity: ENTITY_REFERENCE,
    on: { type: 'array', items: object({ field: STRING, parentField: STRING }) },
    fields: FIELDS,
    order: ORDER,
    nests: { type: 'array', items: { $ref: '#/components/schemas/ProjectionNest' } },
    since: SINCE,
  }),
  ProjectionChangeSet: {
    type: 'object',
    properties: {
      id: INTEGER,
      effective: DATE_TIME,
      description: STRING,
      lastModified: DATE_TIME,
      entityTag: STRING,
      reissuedFrom: INTEGER,
      migration: { anyOf: [{ $ref: '#/components/schemas/MigrationFile' }, { type: 'null' }] },
    },
    required: ['id', 'effective', 'description', 'lastModified', 'entityTag', 'migration'],
    additionalProperties: false,
  },
  MigrationFile: object({ name: STRING, url: { type: ['string', 'null'] } }),
};

async function listProjections(filby) {
  const { rows } = await filby.withTransaction((tx) => tx.query(sql.projections.listDeclarations));
  return rows.map(({ name, version, description, root_name, root_version }) => ({ name, version, description, root: reference(root_name, root_version) }));
}

async function getProjection(filby, [, name, version]) {
  return filby.withTransaction(async (tx) => {
    const { id } = await findProjection(tx, decode(name, 'projection'), Number(version));
    const [projection] = await loadProjections(tx, id);
    return toDeclaration(projection);
  });
}

async function listChangeSets(filby, [, name, version], { migrationUrl }) {
  return filby.withTransaction(async (tx) => {
    const { id } = await findProjection(tx, decode(name, 'projection'), Number(version));
    const { rows } = await tx.query(sql.changeSets.listForProjection, [id]);
    return rows.map((row) => ({ ...toChangeSet(row), migration: toMigration(row.migration, migrationUrl) }));
  });
}

function toMigration(name, migrationUrl) {
  return name === null ? null : { name, url: migrationUrl(name) };
}

function toDeclaration(projection) {
  return {
    name: projection.name,
    version: projection.version,
    description: projection.description,
    root: reference(projection.root_name, projection.root_version),
    dependencies: projection.dependencies.map(({ name, version }) => ({ name, version })),
    query: projection.query,
    columns: projection.query === null ? null : projection.columns.map(({ name, type }) => ({ name, type })),
    fields: toFields(projection),
    order: toOrder(projection.order),
    parameters: projection.parameters.map(({ name, field, match, since }) => {
      const { path, carried } = documentPath(projection, field);
      return { name: canonicalise(name), field, match, property: carried ? path : null, since };
    }),
    paging: projection.page_size ? { pageSize: projection.page_size, pageMax: projection.page_max } : null,
    nests: projection.nests.map(toNest),
  };
}

function toNest(nest) {
  return {
    name: nest.name,
    lookup: nest.lookup,
    entity: reference(nest.entity_name, nest.entity_version),
    on: nest.on.map(({ field, parent_field }) => ({ field, parentField: parent_field })),
    fields: toFields(nest),
    order: toOrder(nest.order),
    nests: nest.nests.map(toNest),
    since: nest.since,
  };
}

function toFields({ selection, aliases, fields_since }) {
  return selection ? selection.map((field, index) => ({ field, as: aliases[index], since: fields_since?.[index] ?? null })) : null;
}

function toOrder(order) {
  return order.map(({ field, direction, nulls }) => ({ field, direction, nulls }));
}

function reference(name, version) {
  return name === null ? null : { name, version };
}

export { routes, paths, schemas, toMigration };
