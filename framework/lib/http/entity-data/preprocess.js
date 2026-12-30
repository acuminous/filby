import { escapeIdentifier } from 'pg';

import { HttpError, isTimestamp, readJson } from '../handler.js';
import { STRING, INTEGER, CACHE_CONTROL_HEADERS, object, response, errorResponse } from '../openapi.js';
import { sql } from '../../database/sql.js';
import { fieldReader } from '../../database/type-parsers.js';
import { ENTITY_PARAMETERS, loadEntity, fieldValue, keyOrder } from './entity.js';

const BODY_LIMIT = 32 * 1024 * 1024;
const TIME_ZONE_FAULT = /^has no time zone/;
const REQUIRED = 'A value is required';

const FIELDS = { type: 'array', items: STRING, description: 'The names of the fields the rows hold, as the entity declaration lists them. Every key field of the entity must be present' };
const ROWS = { type: 'array', items: { type: 'array', items: { type: ['string', 'null'] } }, description: 'One array for each row, holding a value for each of the fields in the same order. A value is the text to convert to the type of its field, or null' };

const routes = [
  [/^\/entities\/([^/]+)\/v(\d+)\/preprocess\/questions$/, getQuestions, 'POST'],
  [/^\/entities\/([^/]+)\/v(\d+)\/preprocess$/, preprocess, 'POST'],
];

const paths = {
  '/entities/{name}/v{version}/preprocess/questions': {
    post: {
      operationId: 'getEntityPreprocessQuestions',
      summary: 'Questions to settle before rows are preprocessed',
      description: 'The first step of preprocessing. It reads rows for the entity and lists what must be settled before the second step. Today that is each field with a time zone that holds a value naming no zone or offset. It compares and writes nothing',
      parameters: ENTITY_PARAMETERS,
      requestBody: requestBody('PreprocessQuestionsRequest'),
      responses: responses('The questions, in the order of the fields in the request', 'PreprocessQuestions'),
    },
  },
  '/entities/{name}/v{version}/preprocess': {
    post: {
      operationId: 'preprocessEntityRows',
      summary: 'Preprocess rows',
      description: 'The second step of preprocessing. It tests rows for the entity as if a change set were to set them, and writes nothing. It reports every value that does not fit its field, every check constraint a row fails and every key that is missing or repeated. When there are no failures it compares each row with the entity as it stands at the effective date, unless compare is false',
      parameters: ENTITY_PARAMETERS,
      requestBody: requestBody('PreprocessRequest'),
      responses: responses('The failures, or the comparison when there are none', 'PreprocessResult'),
    },
  },
};

const schemas = {
  PreprocessQuestionsRequest: object({ fields: FIELDS, rows: ROWS }),
  PreprocessRequest: {
    type: 'object',
    properties: {
      effective: { type: 'string', format: 'date-time', description: 'When the rows would take effect, with a time zone offset. Required unless compare is false' },
      compare: { type: 'boolean', default: true, description: 'Whether to compare the rows with the entity when there are no failures' },
      fields: FIELDS,
      rows: ROWS,
    },
    required: ['fields', 'rows'],
    additionalProperties: false,
  },
  PreprocessQuestions: object({ questions: { type: 'array', items: { $ref: '#/components/schemas/PreprocessQuestion' } } }),
  PreprocessQuestion: object({ type: { enum: ['time zone'] }, field: STRING }),
  PreprocessResult: {
    type: 'object',
    properties: {
      failures: { type: 'array', items: { $ref: '#/components/schemas/PreprocessFailure' }, description: 'Ordered by row, then by the order of the fields in the request' },
      rows: { type: 'array', items: { enum: ['new', 'changed', 'identical'] }, description: 'How each row of the request compares with the entity, in the order of the request. Present when there are no failures and the rows were compared' },
      missing: { type: 'array', items: { type: 'object' }, description: 'The key of each record of the entity that no row of the request has, ordered by key. Present when there are no failures and the rows were compared' },
    },
    required: ['failures'],
    additionalProperties: false,
  },
  PreprocessFailure: {
    type: 'object',
    properties: {
      row: { ...INTEGER, description: 'The position of the row in the request, counted from zero' },
      field: { ...STRING, description: 'The field at fault. Absent when the failure belongs to the whole row' },
      message: STRING,
    },
    required: ['row', 'message'],
    additionalProperties: false,
  },
};

function requestBody(schema) {
  return { required: true, content: { 'application/json': { schema: { $ref: `#/components/schemas/${schema}` } } } };
}

function responses(description, schema) {
  return {
    200: response(description, { $ref: `#/components/schemas/${schema}` }, CACHE_CONTROL_HEADERS),
    400: errorResponse('A body that is not JSON or does not have the shape described, a field the entity does not have, a key field left out, an entity name that cannot be URL-decoded, or a version that is too large'),
    404: errorResponse('The entity does not exist'),
    413: errorResponse(`A body larger than ${BODY_LIMIT} bytes`),
  };
}

async function getQuestions(filby, match, _instance, _url, request) {
  const body = await readJson(request, BODY_LIMIT);
  return filby.withTransaction(async (tx) => {
    const entity = await loadEntity(tx, match);
    const upload = getUpload(entity, body);
    const { records } = await convert(tx, entity, upload);
    const faults = await listValueFaults(tx, entity, records);
    const unzoned = new Set(faults.filter(({ fault }) => TIME_ZONE_FAULT.test(fault)).map(({ field }) => field));
    return { questions: upload.fields.filter((field) => unzoned.has(field)).map((field) => ({ type: 'time zone', field })) };
  });
}

async function preprocess(filby, match, _instance, _url, request) {
  const body = await readJson(request, BODY_LIMIT);
  return filby.withTransaction(async (tx) => {
    const entity = await loadEntity(tx, match);
    const upload = getUpload(entity, body);
    const compared = getCompare(body);
    if (compared && !isTimestamp(body.effective)) throw new HttpError(400, "'effective' must be an ISO 8601 timestamp with a time zone offset");
    const converted = await convert(tx, entity, upload);
    const failures = [
      ...converted.failures,
      ...missingKeys(entity, upload),
      ...(await listValueFaults(tx, entity, converted.records)).map(({ row, field, value, fault }) => ({ row, field, message: `Value '${value}' ${fault}` })),
      ...await failedChecks(tx, entity, upload, converted),
      ...await repeatedKeys(tx, entity, upload, converted.records),
    ];
    if (failures.length) return { failures: inOrder(failures, upload) };
    if (!compared) return { failures };
    return { failures, ...await compare(tx, entity, upload, converted.records, body.effective) };
  });
}

function getCompare({ compare: compared = true }) {
  if (typeof compared !== 'boolean') throw new HttpError(400, "'compare' must be a boolean");
  return compared;
}

function getUpload(entity, body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, 'The request body must be an object');
  const { fields, rows } = body;
  if (!Array.isArray(fields) || !fields.every((field) => typeof field === 'string')) throw new HttpError(400, "'fields' must be an array of field names");
  const known = entity.fields.map(({ name }) => name);
  const unknown = fields.find((field) => !known.includes(field));
  if (unknown !== undefined) throw new HttpError(400, `Entity '${entity.label}' has no field '${unknown}'; its fields are ${quote(known)}`);
  const repeated = fields.find((field, index) => fields.indexOf(field) !== index);
  if (repeated !== undefined) throw new HttpError(400, `'fields' lists '${repeated}' more than once`);
  const absent = entity.key.filter((field) => !fields.includes(field));
  if (absent.length) throw new HttpError(400, `'fields' must include every key field of entity '${entity.label}'; it has no ${quote(absent)}`);
  if (!Array.isArray(rows)) throw new HttpError(400, "'rows' must be an array");
  const malformed = rows.findIndex((row) => !Array.isArray(row) || row.length !== fields.length || !row.every((value) => value === null || typeof value === 'string'));
  if (malformed !== -1) throw new HttpError(400, `Row ${malformed} must be an array of ${fields.length} values, each a string or null`);
  return { fields, rows };
}

function quote(names) {
  return names.map((name) => `'${name}'`).join(', ');
}

function toRecords(fields, rows) {
  return JSON.stringify(rows.map((row) => Object.fromEntries(fields.map((field, index) => [field, row[index]]))));
}

async function convert(tx, entity, { fields, rows }) {
  const { rows: faults } = await tx.query(sql.entities.listInputFaults, [entity.id, toRecords(fields, rows)]);
  if (!faults.length) return { failures: [], unread: new Set(), records: toRecords(fields, rows) };
  const failures = faults.map(({ row_number: rowNumber, field, fault }) => ({ row: Number(rowNumber) - 1, field, message: fault }));
  const readable = rows.map((row) => [...row]);
  for (const { row, field } of failures) readable[row][fields.indexOf(field)] = null;
  return { failures, unread: new Set(failures.map(cell)), records: toRecords(fields, readable) };
}

function cell({ row, field }) {
  return `${row} ${field}`;
}

async function listValueFaults(tx, entity, records) {
  const { rows } = await tx.query(sql.entities.listValueFaults, [entity.id, records]);
  return rows.map(({ row_number: rowNumber, field, value, fault }) => ({ row: Number(rowNumber) - 1, field, value, fault }));
}

function missingKeys(entity, { fields, rows }) {
  const positions = entity.key.map((field) => ({ field, index: fields.indexOf(field) }));
  return rows.flatMap((row, index) => positions.filter((position) => row[position.index] === null).map(({ field }) => ({ row: index, field, message: REQUIRED })));
}

async function failedChecks(tx, entity, { fields }, { unread, records }) {
  const { rows: all } = await tx.query(sql.entities.listCheckConstraints, [entity.id]);
  const constraints = all.filter((constraint) => constraint.fields.every((field) => fields.includes(field)));
  if (!constraints.length) return [];
  const text = [
    'SELECT r.ordinality AS row_number, k.position',
    'FROM json_array_elements($1::json) WITH ORDINALITY r',
    `CROSS JOIN LATERAL (SELECT ARRAY[${constraints.map(({ expression }) => `(${expression}) IS FALSE`).join(', ')}] AS failed`,
    `FROM (SELECT 'SET'::fby_action_type AS fby_action, ${fields.map((field) => `c.${escapeIdentifier(field)}`).join(', ')} FROM json_populate_record(null::${entity.table}, r.value) c) ${entity.table}) t`,
    'CROSS JOIN LATERAL unnest(t.failed) WITH ORDINALITY AS k (failed, position)',
    'WHERE k.failed',
    'ORDER BY r.ordinality, k.position',
  ].join(' ');
  const { rows } = await tx.query(text, [records]);
  return rows
    .map(({ row_number: rowNumber, position }) => ({ row: Number(rowNumber) - 1, constraint: constraints[Number(position) - 1] }))
    .filter(({ row, constraint }) => !constraint.fields.some((field) => unread.has(cell({ row, field }))))
    .map(({ row, constraint }) => ({ row, ...(constraint.fields.length === 1 && { field: constraint.fields[0] }), message: checkMessage(constraint) }));
}

function checkMessage({ name, fields }) {
  if (name === `not_null_${fields[0]}`) return REQUIRED;
  if (name === `json_number_${fields[0]}`) return `Is outside the range a JSON number holds exactly, which is -${Number.MAX_SAFE_INTEGER} to ${Number.MAX_SAFE_INTEGER}`;
  return `Fails the check '${name.replace(/^chk_/, '')}'`;
}

async function repeatedKeys(tx, entity, { fields, rows: uploaded }, records) {
  const keys = entity.key.map((field) => `c.${escapeIdentifier(field)}`);
  const text = [
    'SELECT d.row_number',
    `FROM (SELECT r.ordinality AS row_number, COUNT(*) OVER (PARTITION BY ${keys.join(', ')}) AS copies`,
    'FROM json_array_elements($1::json) WITH ORDINALITY r',
    `CROSS JOIN LATERAL json_populate_record(null::${entity.table}, r.value) c`,
    `WHERE ${keys.map((key) => `${key} IS NOT NULL`).join(' AND ')}) d`,
    'WHERE d.copies > 1',
    'ORDER BY d.row_number',
  ].join(' ');
  const { rows } = await tx.query(text, [records]);
  return rows.map(({ row_number: rowNumber }) => {
    const row = Number(rowNumber) - 1;
    return { row, message: `More than one row has the key (${entity.key.map((field) => `${field}=${uploaded[row][fields.indexOf(field)]}`).join(', ')})` };
  });
}

function inOrder(failures, { fields }) {
  const position = ({ field }) => (field === undefined ? fields.length : fields.indexOf(field));
  return failures.map((failure, index) => ({ failure, index })).sort((a, b) => a.failure.row - b.failure.row || position(a.failure) - position(b.failure) || a.index - b.index).map(({ failure }) => failure);
}

async function compare(tx, entity, { fields, rows: uploaded }, records, effective) {
  const { rows: [changeSet] } = await tx.query(sql.changeSets.getInForce, [effective]);
  if (!changeSet) return { rows: uploaded.map(() => 'new'), missing: [] };
  const compared = fields.filter((field) => !entity.key.includes(field)).map(escapeIdentifier);
  const text = [
    `SELECT u.fby_row, a.fby_found, ${compared.length ? compared.map((field) => `to_jsonb(u.${field}) IS DISTINCT FROM to_jsonb(a.${field})`).join(' OR ') : 'FALSE'} AS fby_changed, ${entity.key.map((field, index) => `a.${escapeIdentifier(field)} AS k${index}`).join(', ')}`,
    `FROM (SELECT r.ordinality AS fby_row, c.* FROM json_array_elements($1::json) WITH ORDINALITY r CROSS JOIN LATERAL json_populate_record(null::${entity.table}, r.value) c) u`,
    `FULL JOIN (SELECT TRUE AS fby_found, x.* FROM ${entity.aggregate}($2) x) a ON ${entity.key.map(escapeIdentifier).map((field) => `a.${field} = u.${field}`).join(' AND ')}`,
    `ORDER BY u.fby_row, ${keyOrder('a', entity)}`,
  ].join(' ');
  const { rows } = await fieldReader(tx).query(text, [records, changeSet.change_set_id]);
  const matched = rows.filter((row) => row.fby_row !== null);
  return {
    rows: matched.map((row) => (row.fby_found ? (row.fby_changed ? 'changed' : 'identical') : 'new')),
    missing: rows.filter((row) => row.fby_row === null).map((row) => Object.fromEntries(entity.key.map((field, index) => [field, fieldValue(entity, field, row[`k${index}`])]))),
  };
}

export { routes, paths, schemas };
