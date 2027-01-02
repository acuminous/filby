import { escapeIdentifier } from 'pg';

import { table, aggregate } from '../../naming.js';
import { HttpError, decode } from '../handler.js';
import { STRING, INTEGER, errorResponse } from '../openapi.js';
import { findEntity } from '../declarations/entities.js';
import { toNumber } from '../../database/type-parsers.js';
import { sql } from '../../database/sql.js';

const DATED = /^\s*(pg_catalog\s*\.\s*)?(date|timestamp)/i;

const NOT_FINITE = 'A number that is not finite, and a date or timestamp that is infinite, is given as the string PostgreSQL writes: NaN, Infinity or -Infinity for a number, infinity or -infinity for a date or timestamp';

const ENTITY_PARAMETERS = [
  { name: 'name', in: 'path', required: true, description: 'The entity name, URL-encoded', schema: STRING },
  { name: 'version', in: 'path', required: true, schema: INTEGER },
];

const KEY_PARAMETER = {
  name: 'key',
  in: 'query',
  description: 'Each key field of the entity is a query parameter of its own, named after the field, that keeps the records whose field equals the value',
  style: 'form',
  explode: true,
  schema: { type: 'object', additionalProperties: STRING },
};

function entityErrors(badRequest) {
  return {
    400: errorResponse(`${badRequest}, a parameter that is not a key field of the entity, a value that cannot be converted to the type of its key field, an entity name that cannot be URL-decoded, or a version that is too large`),
    404: errorResponse('The entity does not exist'),
  };
}

async function loadEntity(tx, [, name, version]) {
  const entity = await findEntity(tx, decode(name, 'entity'), Number(version));
  const { rows: fields } = await tx.query(sql.entities.listFields, [entity.id]);
  return {
    id: entity.id,
    label: `${entity.name} v${entity.version}`,
    table: escapeIdentifier(table(entity.name, entity.version)),
    aggregate: escapeIdentifier(aggregate(entity.name, entity.version)),
    fields,
    key: fields.filter(({ key }) => key).map(({ name: field }) => field),
    numbers: new Set(fields.filter(({ json }) => json === 'number').map(({ name: field }) => field)),
    dated: new Set(fields.filter(({ type }) => DATED.test(type)).map(({ name: field }) => field)),
  };
}

function fieldsAt(entity, changeSetId) {
  return entity.fields.filter(({ since }) => since === null || since <= changeSetId).map(({ name }) => name);
}

function fieldValue(entity, field, value) {
  return asWritten(entity.numbers.has(field) ? toNumber(value) : value, entity.dated.has(field));
}

function asWritten(value, dated) {
  if (Array.isArray(value)) return value.map((item) => asWritten(item, dated));
  if (typeof value !== 'number' || Number.isFinite(value)) return value;
  return dated ? String(value).toLowerCase() : String(value);
}

function getFilters(url, entity, own = []) {
  const names = [...new Set(url.searchParams.keys())].filter((name) => !own.includes(name));
  return names.map((name) => {
    if (!entity.key.includes(name)) throw new HttpError(400, `Entity '${entity.label}' has no key field '${name}'; its key fields are ${entity.key.map((field) => `'${field}'`).join(', ')}`);
    const values = url.searchParams.getAll(name);
    if (values.length > 1) throw new HttpError(400, `Query parameter '${name}' must not be repeated`);
    return { field: name, value: values[0] };
  });
}

function predicates(alias, filters, offset) {
  return filters.map(({ field }, index) => `${alias}.${escapeIdentifier(field)} = $${offset + index + 1}`);
}

function where(conditions) {
  return conditions.length ? ` WHERE ${conditions.join(' AND ')}` : '';
}

function keyOrder(alias, entity, direction = 'ASC') {
  return entity.key.map((field) => `${alias}.${escapeIdentifier(field)} ${direction}`).join(', ');
}

export { ENTITY_PARAMETERS, NOT_FINITE, KEY_PARAMETER, entityErrors, loadEntity, fieldsAt, fieldValue, getFilters, predicates, where, keyOrder };
