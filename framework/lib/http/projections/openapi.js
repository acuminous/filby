import { projectionFunction, projectionArguments } from '../../naming.js';
import { loadProjections, documentPath } from '../../documents/projection-tree.js';
import { STRING, INTEGER, CACHE_CONTROL, CACHE_CONTROL_HEADERS, ERROR, UNSERVABLE_VALUE, object, response, errorResponse, unservableResponse, document } from '../openapi.js';
import { sql } from '../../database/sql.js';
import { carriedFields } from '../../documents/carried-fields.js';
import { propertyPaths, shallowPaths } from '../../documents/relations.js';

const NUMBER = { type: 'number' };
const BOOLEAN = { type: 'boolean' };
const DATE = { type: 'string', format: 'date' };
const DATE_TIME = { type: 'string', format: 'date-time' };
const TYPES = {
  integer: INTEGER,
  int: INTEGER,
  int2: INTEGER,
  int4: INTEGER,
  smallint: INTEGER,
  serial: INTEGER,
  bigint: STRING,
  int8: STRING,
  numeric: STRING,
  decimal: STRING,
  real: NUMBER,
  float4: NUMBER,
  float8: NUMBER,
  'double precision': NUMBER,
  boolean: BOOLEAN,
  bool: BOOLEAN,
  date: DATE,
  timestamp: STRING,
  timestamptz: DATE_TIME,
  'timestamp with time zone': DATE_TIME,
  'timestamp without time zone': STRING,
  text: STRING,
  varchar: STRING,
  'character varying': STRING,
  char: STRING,
  character: STRING,
  uuid: { type: 'string', format: 'uuid' },
  json: {},
  jsonb: {},
};

const NUMBER_TYPES = {
  bigint: INTEGER,
  int8: INTEGER,
  numeric: NUMBER,
  decimal: NUMBER,
};

const NUMBER_ARRAY = /^(numeric|decimal)\b.*\[\]$/;

const PROJECTION = object({
  name: STRING,
  version: INTEGER,
  description: { type: ['string', 'null'] },
});

const CHANGE_SET = {
  type: 'object',
  properties: {
    id: INTEGER,
    effective: DATE_TIME,
    description: STRING,
    lastModified: DATE_TIME,
    entityTag: STRING,
    reissuedFrom: INTEGER,
  },
  required: ['id', 'effective', 'description', 'lastModified', 'entityTag'],
  additionalProperties: false,
};

const ETAG = { description: 'The entity tag of the change set, in double quotes', schema: STRING };
const LAST_MODIFIED = { description: 'When the change set was last modified, in RFC 1123 format', schema: STRING };
const IF_NONE_MATCH = { name: 'If-None-Match', in: 'header', description: 'Entity tags from earlier responses, to revalidate against the ETag', schema: STRING };
const NOT_MODIFIED = { description: 'The If-None-Match request header matches the entity tag, so there is no body', headers: { ETag: ETAG, 'Last-Modified': LAST_MODIFIED, 'Cache-Control': CACHE_CONTROL } };

export async function openapi(filby, { basePath = '', info = { title: 'Filby', version: '1.0.0' } } = {}) {
  const { projections, enums } = await load(filby);
  const paths = {
    '/projections': projectionsPath(),
    '/changelog': changeLogPath(),
    '/changeset': changeSetPath(),
    ...Object.fromEntries(projections.map((projection) => [`/projections/${encodeURIComponent(projection.name)}/v${projection.version}`, projectionPath(projection, enums)])),
  };
  return document(basePath, info, paths, { Projection: PROJECTION, ChangeSet: CHANGE_SET, Error: ERROR, UnservableValue: UNSERVABLE_VALUE });
}

async function load(filby) {
  return filby.withTransaction(async (tx) => {
    const projections = await loadProjections(tx);
    const { rows: values } = await tx.query(sql.enums.listValues);
    const enums = Object.fromEntries(Object.entries(Object.groupBy(values, ({ name }) => name)).map(([name, rows]) => [name, rows.map(({ value }) => value)]));
    return { projections, enums };
  });
}

function projectionsPath() {
  return {
    get: {
      operationId: 'getProjections',
      summary: 'Projections',
      description: 'The projections, ordered by name then version',
      responses: {
        200: response('The projections', { type: 'array', items: { $ref: '#/components/schemas/Projection' } }, CACHE_CONTROL_HEADERS),
      },
    },
  };
}

function changeLogPath() {
  return {
    get: {
      operationId: 'getChangeLog',
      summary: 'Change log',
      description: 'The change sets of a projection, oldest first',
      parameters: [
        queryParameter('projection', STRING, { required: true }),
        queryParameter('version', INTEGER, { required: true }),
        queryParameter('since', INTEGER),
        IF_NONE_MATCH,
      ],
      responses: {
        200: response('The change sets of the projection', { type: 'array', items: { $ref: '#/components/schemas/ChangeSet' } }, { ETag: ETAG, 'Last-Modified': LAST_MODIFIED, 'Cache-Control': CACHE_CONTROL }),
        304: NOT_MODIFIED,
        400: errorResponse('A missing or malformed query parameter'),
        404: errorResponse('The projection does not exist'),
        410: errorResponse('The projection was dropped'),
      },
    },
  };
}

function changeSetPath() {
  return {
    get: {
      operationId: 'getChangeSetInForce',
      summary: 'Change set in force',
      description: 'The change set in force at a time, for a projection or across all projections',
      parameters: [
        queryParameter('projection', STRING),
        queryParameter('version', INTEGER),
        queryParameter('at', DATE_TIME),
        IF_NONE_MATCH,
      ],
      responses: {
        200: response('The change set in force', { $ref: '#/components/schemas/ChangeSet' }, { ETag: ETAG, 'Last-Modified': LAST_MODIFIED, 'Cache-Control': CACHE_CONTROL }),
        304: NOT_MODIFIED,
        400: errorResponse('A malformed query parameter, or projection without version, or version without projection'),
        404: errorResponse('The projection does not exist, or no change set is in force at the time'),
        410: errorResponse('The projection was dropped'),
      },
    },
  };
}

function projectionPath(projection, enums) {
  const key = `${projection.name} v${projection.version}`;
  const schema = projection.root_entity_id ? documentSchema(projection, enums) : rowSchema(projection, enums);
  const properties = projection.root_entity_id ? propertyPaths(projection) : [];
  const documents = response(`The documents of ${key} at the change set`, { type: 'array', items: schema }, {
    ETag: ETAG,
    'Last-Modified': LAST_MODIFIED,
    'Cache-Control': CACHE_CONTROL,
    'X-Total-Count': { description: 'The number of documents that matched the parameters, whatever the page', schema: INTEGER },
    Link: { description: 'The next and previous pages, where they exist', schema: STRING },
  });
  documents.content['text/csv'] = { schema: STRING };
  return {
    get: {
      operationId: projectionFunction(projection.name, projection.version),
      summary: key,
      ...(projection.description ? { description: projection.description } : {}),
      parameters: [queryParameter('fby_change_set_id', INTEGER), queryParameter('fby_at', DATE_TIME), ...declaredParameters(projection, enums), ...pagingParameters(projection), ...choiceParameters(properties, projection.root_entity_id ? shallowPaths(projection) : []), queryParameter('fby_format', { type: 'string', enum: ['json', 'csv'], default: 'json' }), IF_NONE_MATCH],
      responses: {
        200: documents,
        304: NOT_MODIFIED,
        307: { description: 'Redirects to the same URL with fby_change_set_id set to the current change set, or to the change set in force at fby_at, and its query in alphabetical order', headers: { Location: { schema: STRING }, 'Cache-Control': CACHE_CONTROL } },
        400: errorResponse(`A missing or malformed query parameter, a change set that does not exist, or fby_at with fby_change_set_id${properties.length ? ', or fby_include with fby_exclude, or a key field in fby_exclude' : ''}${projection.nests.length ? ', or fby_format=csv for a request that leaves a nest in the documents' : ''}`),
        404: errorResponse('The projection does not exist, or has no change set in force at the time'),
        410: errorResponse('The projection was dropped'),
        500: unservableResponse(),
      },
    },
  };
}

function declaredParameters(projection, enums) {
  return projection.parameters
    .flatMap((parameter) => projectionArguments(parameter).map(({ name, array }) => ({ name, array, parameter })))
    .map(({ name, array, parameter: { field } }) => {
      const { container, name: leaf } = documentPath(projection, field);
      const { type, json } = container.fields.find((candidate) => candidate.name === leaf);
      const schema = typeSchema(type, enums, json);
      const element = schema.type === 'array' ? schema.items : schema;
      return array ? queryParameter(name, { type: 'array', items: element }, { style: 'form', explode: true }) : queryParameter(name, element);
    });
}

function choiceParameters(properties, shallows) {
  if (!properties.length) return [];
  const list = (names) => ({ type: 'array', items: { type: 'string', enum: names } });
  const excludable = properties.filter(({ excludable }) => excludable).map(({ path }) => path);
  const exclude = queryParameter('fby_exclude', list(excludable), { description: 'The fields, nests and lookups to leave out. The property of each one named is removed from the documents, and a nest or lookup takes everything beneath it. A field of a nest or lookup is named by its path. A key field cannot be left out. Cannot be combined with fby_include', style: 'form', explode: true });
  const include = queryParameter('fby_include', list([...properties.map(({ path }) => path), ...shallows]), { description: 'The only fields, nests and lookups to return. Every other property is removed from the documents, except for the key fields and the parents of a property that is named. A nest or lookup that is named is returned whole. fby_shallow returns every field of the root, and none of its nests or lookups. After the path of a nest or lookup, it does the same for that nest or lookup. Cannot be combined with fby_exclude', style: 'form', explode: true });
  return [...(excludable.length ? [exclude] : []), include];
}

function pagingParameters({ page_size, page_max }) {
  const pageSize = page_size ? { type: 'integer', minimum: 1, default: page_size, maximum: page_max } : { type: 'integer', minimum: 1 };
  return [queryParameter('fby_page', { type: 'integer', minimum: 1 }), queryParameter('fby_page_size', pageSize)];
}

function documentSchema(level, enums) {
  const schema = objectSchema(carriedFields(level), enums);
  for (const nest of level.nests) {
    const child = documentSchema(nest, enums);
    const property = nest.lookup ? { anyOf: [child, { type: 'null' }] } : { type: 'array', items: child };
    schema.properties[nest.name] = nest.since === null ? property : { ...property, 'x-filby-since': nest.since };
    if (nest.since === null) schema.required.push(nest.name);
  }
  return schema;
}

function rowSchema({ columns }, enums) {
  if (!columns.length) return { type: 'object' };
  return {
    type: 'object',
    properties: Object.fromEntries(columns.map(({ name, type }) => [name, nullableSchema(typeSchema(type, enums, NUMBER_ARRAY.test(type) ? 'number' : undefined), true)])),
    required: columns.map(({ name }) => name),
    additionalProperties: false,
  };
}

function objectSchema(fields, enums) {
  return {
    type: 'object',
    properties: Object.fromEntries(fields.map((field) => [field.name, fieldSchema(field, enums)])),
    required: fields.filter(({ nullable, since }) => !nullable && since === null).map(({ name }) => name),
    additionalProperties: false,
  };
}

function fieldSchema({ type, json, nullable, since }, enums) {
  const schema = nullableSchema(typeSchema(type, enums, json), nullable);
  return since === null ? schema : { ...schema, 'x-filby-since': since };
}

function nullableSchema(schema, nullable) {
  if (!nullable) return schema;
  if (schema.enum) return { anyOf: [schema, { type: 'null' }] };
  if (schema.type) return { ...schema, type: [schema.type, 'null'] };
  return schema;
}

function typeSchema(type, enums, json) {
  const normalised = type.toLowerCase().replace(/\([^)]*\)/g, '').replace(/\s+/g, ' ').trim();
  if (normalised.endsWith('[]')) return { type: 'array', items: typeSchema(normalised.slice(0, -2), enums, json) };
  if (enums[normalised]) return { type: 'string', enum: enums[normalised] };
  if (json === 'number') return NUMBER_TYPES[normalised];
  return TYPES[normalised] ?? {};
}

function queryParameter(name, schema, extra) {
  return { name, in: 'query', schema, ...extra };
}
