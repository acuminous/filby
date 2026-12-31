import Ajv from 'ajv';
import ajvFormats from 'ajv-formats';

import schema from '../schema.json' with { type: 'json' };
import { isBareDate } from './template-helpers.js';

const ajv = new Ajv({ allowUnionTypes: true });
ajvFormats(ajv);

const validate = ajv.compile(schema);
const REGION = /^(?!etc\/)[^/]+\//i;
const UTC = /^utc$/i;
const ARRAY = /(?:\s+array)?(?:\s*\[\s*\d*\s*\])*\s*$/i;
const REFUSED_TYPES = [
  { pattern: /^\s*(?:time(?:\s*\(\s*\d+\s*\)\s*|\s+)with\s+time\s+zone|(?:pg_catalog\s*\.\s*)?timetz(?:\s*\(\s*\d+\s*\))?)$/i, instead: 'TIME or TIMESTAMP WITH TIME ZONE' },
];

export function validateMigration(filename, script) {
  if (!validate(script)) {
    const message = humanise(filename, script, validate.errors);
    const err = new Error(message);
    Object.assign(err, { details: validate.errors });
    throw err;
  }
  script.forEach((instruction, index) => {
    if (instruction.operation !== 'ADD_CHANGE_SET') return;
    if (!isBareDate(instruction.effective) || instruction.timezone !== undefined) return;
    throw new Error(`${filename}: /${index}/effective '${instruction.effective}' is a calendar date in the change set's timezone, but the change set has no timezone. Filby never uses the process timezone, because the same file would render differently on different machines. Add 'timezone' (an IANA name such as 'Europe/London') to the change set, or give 'effective' an explicit offset such as '${instruction.effective}T00:00:00Z'`);
  });
}

export function validateTimeZones(filename, script) {
  script.forEach((instruction, index) => {
    if (instruction.operation !== 'ADD_CHANGE_SET' || instruction.timezone === undefined || isAcceptedTimeZone(instruction.timezone)) return;
    throw new Error(`${filename}: /${index}/timezone '${instruction.timezone}' is not accepted. Use 'UTC' or a region name such as 'Europe/London'`);
  });
}

function isAcceptedTimeZone(timezone) {
  if (UTC.test(timezone)) return true;
  if (!REGION.test(timezone)) return false;
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: timezone });
    return true;
  } catch {
    return false;
  }
}

export function validateFieldTypes(filename, script) {
  for (const instruction of script) {
    for (const { name, type } of declaredFields(instruction)) {
      const refused = REFUSED_TYPES.find(({ pattern }) => pattern.test(type.replace(ARRAY, '')));
      if (refused) throw new Error(`${filename}: Entity '${instruction.name} v${instruction.version ?? 1}' field '${name}' cannot be '${type}'. Use ${refused.instead}`);
    }
  }
}

function declaredFields({ operation, fields, add }) {
  const declared = { ADD_ENTITY: fields, ALTER_ENTITY: add }[operation] ?? [];
  if (Array.isArray(declared)) return declared;
  return Object.entries(declared).map(([name, definition]) => ({ name, type: typeof definition === 'string' ? definition : definition.type }));
}

function humanise(filename, script, errors) {
  const sourceAndData = errors.find(isSourceAndDataError);
  if (sourceAndData) return getSourceAndDataMessage(filename, script, sourceAndData);
  if (errors.length === 1) return getErrorMessage(filename, errors[0]);
  if (errors.find(byCriteria({ schemaPath: '#/items/allOf/1/anyOf' }))) {
    const candidates = errors
      .filter(out(byCriteria({ schemaPath: '#/items/allOf/1/anyOf' })))
      .filter(out(byCriteria({ keyword: 'const' })));
    return humanise(filename, script, candidates);
  }
  if (errors.find(byCriteria({ schemaPath: '#/properties/effective/anyOf' }))) {
    const candidates = errors
      .filter(out(byCriteria({ schemaPath: '#/properties/effective/anyOf' })))
      .reduce(toAggregatedErrors, []);
    return humanise(filename, script, candidates);
  }
  if (errors.find(byCriteria({ keyword: 'oneOf' }))) {
    const candidates = errors
      .filter(out(byCriteria({ keyword: 'oneOf' })))
      .reduce(toAggregatedErrors, []);
    return humanise(filename, script, candidates);
  }
  return errors
    .filter(out(byCriteria({ keyword: 'propertyNames' })))
    .map((error) => getErrorMessage(filename, error))
    .join('\n');
}

function isSourceAndDataError({ keyword, schemaPath, instancePath }) {
  return keyword === 'not' && schemaPath === '#/items/not' && /^\/\d+\/(frames|changes)\/\d+$/.test(instancePath);
}

function getSourceAndDataMessage(filename, script, { instancePath }) {
  const frame = instancePath.split('/').slice(1).reduce((node, key) => node[key], script);
  if (typeof frame.entity !== 'string') return `${filename}: ${instancePath} cannot have both 'source' and 'data'`;
  return `${filename}: ${instancePath} for entity '${describeEntity(frame)}' cannot have both 'source' and 'data'`;
}

function describeEntity({ entity, version }) {
  const [, name, reference] = /^(.*)@(\d+)$/.exec(entity) ?? [];
  if (reference !== undefined) return `${name} v${reference}`;
  if (version !== undefined) return `${entity} v${version}`;
  return entity;
}

function byCriteria(criteria) {
  return (error) => {
    if (criteria.schemaPath !== undefined && criteria.schemaPath !== error.schemaPath) return false;
    if (criteria.keyword !== undefined && criteria.keyword !== error.keyword) return false;
    return true;
  };
}

function out(fn) {
  return (error) => {
    return !(fn(error));
  };
}

function toAggregatedErrors(aggregates, error) {
  let entry = aggregates.find(byCriteria({ instancePath: error.instancePath, keyword: error.keyword }));
  if (!entry) {
    entry = { instancePath: error.instancePath, keyword: error.keyword, params: {} };
    aggregates.push(entry);
  }
  Object.keys(error.params).forEach((key) => {
    entry.params[key] = dedupe(entry.params[key], error.params[key]);
  });
  return aggregates;
}

function dedupe(list, item) {
  return Array.from(new Set(list).add(item));
}

function getErrorMessage(filename, { keyword, instancePath, params, message, propertyName }) {
  switch (keyword) {
    case 'additionalProperties': return `${filename}: ${instancePath} must NOT have additional property '${params.additionalProperty}'`;
    case 'enum': return `${filename}: ${instancePath} ${message} ${formatList(params.allowedValues, 'or')}`;
    case 'format': return `${filename}: ${instancePath} must match format ${formatList(params.format, 'or')}`;
    case 'minItems': return `${filename}: ${instancePath} ${message}`;
    case 'minLength': return `${filename}: ${instancePath} must NOT ${propertyName === undefined ? 'be empty' : 'have an empty property name'}`;
    case 'required': return `${filename}: ${instancePath} must have required property ${formatList(params.missingProperty, 'or')}`;
    case 'type': return `${filename}: ${instancePath} must be of type ${formatList(params.type, 'or')}`;
    default: return `${filename}: ${instancePath} ${message}`;
  }
}

function formatList(items, conjunction) {
  return [].concat(items).map(toQuotedItem).reduce((output, item, index) => {
    if (isLast(items, index)) return `${output} ${conjunction} ${item}`;
    return `${output}, ${item}`;
  });
}

function toQuotedItem(item) {
  return `'${item}'`;
}

function isLast(items, index) {
  return items.length === index + 1;
}
