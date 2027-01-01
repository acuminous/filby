import { constants } from 'node:buffer';
import path from 'node:path';

import YAML from 'yaml';

import { checkCsvLimits } from './csv-limits.js';
import { canonicalise } from '../naming.js';
import { toFunctionBody } from './projection-query.js';
import { checkReferences, createCatalogue, toCompoundReference, toReferences } from './references.js';
import { renderStatements } from './render-statements.js';
import { nestPath } from './template-helpers.js';
import { validateFieldTypes, validateMigration, validateTimeZones } from './validate-migration.js';

const SERVED_TYPE = /^(bigint|int8|numeric|decimal)\s*(?:\(\s*(\d+)\s*(?:,\s*\d+\s*)?\))?((?:\s*\[\])*)$/i;
const NUMBER_PRECISION = 15;

export function renderMigration(migration, limits, catalogue, maxLength = constants.MAX_STRING_LENGTH) {
  const statements = [];
  let length = 0;
  for (const statement of renderMigrationStatements(migration, limits, catalogue)) {
    length += statement.length;
    if (length > maxLength) throw tooLong(migration, maxLength);
    statements.push(statement);
  }
  try {
    return statements.join('');
  } catch (err) {
    throw err instanceof RangeError ? tooLong(migration, maxLength) : err;
  }
}

function tooLong({ filename }, maxLength) {
  return new Error(`${filename}: The SQL is longer than the longest string JavaScript allows (${maxLength} characters). Split the data into smaller files`);
}

export function checkMigration(migration, limits, catalogue) {
  const statements = renderMigrationStatements(migration, limits, catalogue);
  for (const _statement of statements);
  return statements;
}

export function renderMigrationStatements(migration, limits, catalogue = createCatalogue()) {
  const fileType = path.extname(migration.filename).replace(/^\./, '');
  if (fileType === 'sql') throw new Error(`${migration.filename}: Filby does not apply SQL migrations from your migrations directories. Rewrite it as a YAML or JSON migration, or run it with another tool`);
  const document = parseMigration(migration);
  validateTimeZones(migration.filename, document);
  validateFieldTypes(migration.filename, document);
  const script = document.map(normalise);
  checkReferences(migration.filename, script, catalogue);
  checkCsvLimits(migration, script, limits);
  return { [Symbol.iterator]: () => renderStatements(migration, script) };
}

export function parseMigration({ filename, script }) {
  const fileType = path.extname(filename).replace(/^\./, '');
  switch (fileType) {
    case 'json': return toDocument(parseJson, filename, script);
    case 'yml':
    case 'yaml': return toDocument(parseYaml, filename, script);
    default: throw new Error(`Unsupported file type: ${fileType}`);
  }
}

function parseJson(script) {
  return withDataAsWritten(JSON.parse(script), JSON.parse(script, (_key, value, { source }) => (typeof value === 'number' || typeof value === 'boolean' ? source : value)));
}

function parseYaml(script) {
  const document = YAML.parse(script, { schema: 'core' });
  const sourced = YAML.parseDocument(script, { schema: 'core' });
  YAML.visit(sourced, {
    Pair(_key, pair) {
      if (YAML.isScalar(pair.value) && pair.value.type === 'PLAIN' && pair.value.value !== null) pair.value.value = pair.value.source;
    },
  });
  return withDataAsWritten(document, sourced.toJS());
}

function withDataAsWritten(document, sourced) {
  if (!Array.isArray(document)) return document;
  document.forEach((instruction, i) => {
    ['changes', 'frames'].forEach((term) => {
      if (!Array.isArray(instruction?.[term])) return;
      instruction[term].forEach((frame, j) => {
        if (!Array.isArray(frame?.data)) return;
        frame.data.forEach((row, k) => {
          if (row === null || typeof row !== 'object') return;
          for (const [field, value] of Object.entries(row)) {
            if (typeof value === 'number' || typeof value === 'boolean') row[field] = asWritten(sourced[i][term][j].data[k][field]);
          }
        });
      });
    });
  });
  return document;
}

function asWritten(source) {
  return /^(true|false|-?(0|[1-9]\d*)(\.\d+)?([eE][+-]?\d+)?)$/.test(source) ? JSON.rawJSON(source) : source;
}

function toDocument(parseFn, filename, script) {
  const document = canonicaliseActions(parseFn(script));
  validateMigration(filename, document);
  return document;
}

function canonicaliseActions(document) {
  if (!Array.isArray(document)) return document;
  document.forEach((instruction) => {
    [].concat(instruction?.changes ?? [], instruction?.frames ?? []).forEach(canonicaliseAction);
  });
  return document;
}

function canonicaliseAction(frame) {
  if (typeof frame?.action === 'string') frame.action = frame.action.toUpperCase();
}

function normalise(instruction, index) {
  switch (instruction.operation) {
    case 'ADD_ENTITY': return normaliseEntity(instruction);
    case 'ALTER_ENTITY': return normaliseAlterEntity(instruction);
    case 'ADD_PROJECTION': return normaliseProjection(instruction);
    case 'ALTER_PROJECTION': return normaliseAlterProjection(instruction);
    case 'ADD_HOOK': return normaliseHook(instruction);
    case 'ADD_CHANGE_SET': return normaliseChangeSet(instruction, index);
    default: return instruction;
  }
}

function normaliseEntity({ version = 1, fields, key, identified_by, references, ...instruction }) {
  const keyNames = exclusive(`Entity '${instruction.name}'`, { key, identified_by });
  const fieldList = toFieldList(fields).map((field) => ({ ...field, nullable: field.nullable && !keyNames.includes(field.name) }));
  checkFields(`Entity '${instruction.name} v${version}'`, fieldList);
  const identityFields = keyNames.map((name) => {
    const field = fieldList.find((f) => f.name === name);
    if (!field) throw new Error(`Identifier '${name}' does not match one of the '${instruction.name}' entity field names`);
    return field;
  });
  return { ...instruction, version, fields: fieldList, identified_by: identityFields, references: toReferences(fieldList, references) };
}

function normaliseAlterEntity({ add = [], references = {}, ...instruction }) {
  const fieldList = toFieldList(add);
  checkFields(`Entity '${instruction.name} v${instruction.version}'`, fieldList);
  return { ...instruction, add: fieldList, references: { drop: (references.drop ?? []).map(toCompoundReference), add: toReferences(fieldList, references.add) } };
}

function checkFields(subject, fieldList) {
  const reserved = fieldList.find(({ name }) => canonicalise(name).startsWith('fby_'));
  if (reserved) throw new Error(`${subject} field '${reserved.name}' uses a reserved name`);
  checkClashes(fieldList.map(({ name }) => name), (name) => `${subject} declares field '${name}' more than once`, (other, name) => `${subject} cannot have both fields '${other}' and '${name}'`);
  for (const field of fieldList) checkJson(subject, field);
}

function checkJson(subject, { name, type, json }) {
  const served = toServedType(type);
  if (!served && json !== undefined) throw new Error(`${subject} field '${name}' must not specify 'json', which applies only to BIGINT, INT8, NUMERIC and DECIMAL fields and arrays of them`);
  if (served && json === undefined) throw new Error(`${subject} field '${name}' has type '${type}', so it must specify 'json' as 'string' or 'number'`);
  if (!served || served.integer || json !== 'number') return;
  if (served.precision === undefined) throw new Error(`${subject} field '${name}' cannot specify 'json' as 'number', because '${type}' has no precision`);
  if (served.precision > NUMBER_PRECISION) throw new Error(`${subject} field '${name}' cannot specify 'json' as 'number', because '${type}' has a precision above ${NUMBER_PRECISION}`);
}

function toServedType(type) {
  const [, name, precision, dimensions] = SERVED_TYPE.exec(type.trim()) ?? [];
  if (name === undefined) return undefined;
  return { integer: /^(bigint|int8)$/i.test(name), precision: precision === undefined ? undefined : Number(precision), array: dimensions !== '' };
}

function toFieldList(fields) {
  if (Array.isArray(fields)) return fields.map(toField);
  return Object.entries(fields).map(([name, definition]) => toField(typeof definition === 'string' ? { name, type: definition } : { name, ...definition }));
}

function toField({ nullable = true, ...field }) {
  return { ...field, nullable, integerRange: toIntegerRange(field) };
}

function toIntegerRange({ type, json }) {
  const served = toServedType(type);
  if (json !== 'number' || !served?.integer) return undefined;
  return served.array ? 'elements' : 'value';
}

function normaliseProjection({ version = 1, root, fields, dependencies, query, parameters, order, paging, nest, lookup, ...instruction }) {
  const subject = `Projection '${instruction.name}'`;
  exclusive(subject, { root, dependencies });
  exclusive(subject, { root, query });
  const projection = `Projection '${instruction.name} v${version}'`;
  if (root === undefined) {
    const [unsupported] = Object.entries({ fields, parameters, order, nest, lookup }).find(([, value]) => value !== undefined) ?? [];
    if (unsupported) throw new Error(`${subject} must specify 'root' to use '${unsupported}'`);
    checkPaging(projection, paging);
    return { ...instruction, version, dependencies: dependencies.map((dependency) => normaliseReference('entity', dependency)), query, body: toFunctionBody(projection, query), paging };
  }
  const rootReference = normaliseReference('entity', { entity: root });
  const fieldList = toSelection(fields);
  const nestList = toNestList(nest, lookup);
  checkProperties(projection, fieldList, nestList);
  checkPaging(projection, paging);
  const columns = toColumns(projection, fieldList, nestList);
  const dependencyList = new Map([rootReference, ...flattenNests(nestList)].map(({ entity, version: entityVersion }) => [`${entity}@${entityVersion}`, { entity, version: entityVersion }]));
  return { ...instruction, version, root: rootReference, fields: fieldList, columns, dependencies: [...dependencyList.values()], parameters: toParameterList(projection, nestList, parameters), order: toOrderList(order), paging, nest: nestList };
}

function normaliseAlterProjection({ add, ...instruction }) {
  const projection = `Projection '${instruction.name} v${instruction.version}'`;
  const fieldList = toSelection(add.fields);
  const nestList = toAlterNestList(add.nest, add.lookup);
  checkProperties(projection, fieldList, nestList);
  return { ...instruction, add: { fields: fieldList, nest: nestList, parameters: toAlterParameterList(projection, add.parameters) } };
}

function toAlterNestList(nest = {}, lookup = {}) {
  const toAlterNest = (isLookup) => ([name, definition]) => {
    if (definition.entity !== undefined) return isLookup ? toNestList({}, { [name]: definition })[0] : toNestList({ [name]: definition })[0];
    return { name, existing: true, lookup: isLookup, fields: toSelection(definition.fields), nest: toAlterNestList(definition.nest, definition.lookup) };
  };
  return [...Object.entries(nest).map(toAlterNest(false)), ...Object.entries(lookup).map(toAlterNest(true))];
}

function toAlterParameterList(projection, parameters = {}) {
  const clash = findClash(Object.keys(parameters));
  if (clash) throw new Error(`${projection} cannot declare both parameters '${clash.other}' and '${clash.name}'${becauseBothBecome(clash.name)}`);
  return Object.entries(parameters).map(([name, { match = 'equals', field }]) => {
    const segments = field.split('.');
    const leaf = segments.pop();
    return { name, match, field: canonicalise(leaf), path: canonicalise(field), parent: canonicalise(segments.join('.')), given: { field: leaf, path: field, parent: segments.join('.') }, nests: segments };
  });
}

function checkPaging(projection, paging) {
  if (paging && paging.page_size > paging.page_max) throw new Error(`${projection} page_size ${paging.page_size} is greater than page_max ${paging.page_max}`);
}

function toSelection(fields) {
  return fields?.map((item) => {
    const given = typeof item === 'string' ? { field: item, as: item } : { field: item.field, as: item.as };
    return { field: canonicalise(given.field), as: canonicalise(given.as), given };
  });
}

function checkProperties(projection, fields, nestList, subject = projection, parentPath = undefined) {
  checkClashes(nestList.map(({ name }) => name), (name) => `${projection} declares '${nestPath(parentPath, name)}' more than once`, (other, name) => `${projection} cannot declare both '${nestPath(parentPath, other)}' and '${nestPath(parentPath, name)}'`);
  const properties = new Map(nestList.map(({ name }) => [canonicalise(name), name]));
  for (const { as, given } of fields ?? []) {
    if (as.startsWith('fby_')) throw new Error(`${subject} property '${given.as}' uses a reserved name`);
    const other = properties.get(as);
    if (other === given.as) throw new Error(`${subject} carries more than one property named '${given.as}'`);
    if (other !== undefined) throw new Error(`${subject} cannot carry both '${other}' and '${given.as}'${becauseBothBecome(as)}`);
    properties.set(as, given.as);
  }
  for (const nest of nestList) {
    const path = nestPath(parentPath, nest.name);
    checkProperties(projection, nest.fields, nest.nest, `${projection} ${nest.lookup ? 'lookup' : 'nest'} '${path}'`, path);
  }
}

function checkClashes(names, same, different) {
  const clash = findClash(names);
  if (clash === undefined) return;
  if (clash.other === clash.name) throw new Error(same(clash.name));
  throw new Error(`${different(clash.other, clash.name)}${becauseBothBecome(clash.name)}`);
}

function findClash(names) {
  const seen = new Map();
  for (const name of names) {
    const other = seen.get(canonicalise(name));
    if (other !== undefined) return { other, name };
    seen.set(canonicalise(name), name);
  }
  return undefined;
}

function becauseBothBecome(name) {
  return `, because both become '${canonicalise(name)}'`;
}

function toColumns(subject, fields, nestList) {
  if (fields === undefined) return undefined;
  const joins = new Map(nestList.flatMap((nest) => nest.on.map(({ parent_field }) => [canonicalise(parent_field), { nest, given: parent_field }])));
  const missing = [...joins].filter(([name]) => !fields.some(({ field, as }) => field === name && as === name));
  for (const [name, { nest, given }] of missing) {
    const property = fields.find(({ as }) => as === name);
    if (property) throw new Error(`${subject} property '${property.given.as}' has the same name as the field '${given}' that ${nest.lookup ? 'lookup' : 'nest'} '${nest.name}' joins on${property.given.as === given ? '' : becauseBothBecome(name)}`);
  }
  return [...fields, ...missing.map(([name]) => ({ field: name, as: name }))];
}

function toParameterList(projection, nestList, parameters = {}) {
  const clash = findClash(Object.keys(parameters));
  if (clash) throw new Error(`${projection} cannot declare both parameters '${clash.other}' and '${clash.name}'${becauseBothBecome(clash.name)}`);
  return Object.entries(parameters).map(([name, { match = 'equals', field }]) => {
    const segments = field.split('.');
    const leaf = segments.pop();
    const nests = [];
    for (const segment of segments) {
      const siblings = nests.length ? nests.at(-1).nest : nestList;
      const nest = siblings.find((candidate) => canonicalise(candidate.name) === canonicalise(segment));
      if (!nest) throw new Error(`${projection} parameter '${name}' path '${field}' references a non existent nest or lookup '${segment}'${nestHint(siblings, nests)}`);
      nests.push(nest);
    }
    return { name, match, field: canonicalise(leaf), path: canonicalise(field), parent: canonicalise(segments.join('.')), given: { field: leaf, path: field, parent: segments.join('.') }, nests };
  });
}

function nestHint(siblings, nests) {
  if (siblings.length) return `; existing nests and lookups are ${siblings.map(({ name }) => `'${name}'`).join(', ')}`;
  if (nests.length) return `; '${nests.map(({ name }) => name).join('.')}' has no nests or lookups`;
  return '; no nests or lookups exist';
}

function toOrderList(order = []) {
  return order.map(({ direction = 'ASC', ...item }) => ({ direction, ...item }));
}

function toNestList(nest = {}, lookup = {}) {
  const toNest = (isLookup) => ([name, { entity, on, fields, order, nest: children, lookup: lookups }]) => ({
    name,
    ...normaliseReference('entity', { entity }),
    on: toOnList(on),
    fields: toSelection(fields),
    order: toOrderList(order),
    nest: toNestList(children, lookups),
    lookup: isLookup,
  });
  return [...Object.entries(nest).map(toNest(false)), ...Object.entries(lookup).map(toNest(true))];
}

function toOnList(on) {
  return Object.entries(on).map(([field, parentField]) => ({ field, parent_field: parentField }));
}

function flattenNests(nestList) {
  return nestList.flatMap((nest) => [nest, ...flattenNests(nest.nest)]);
}

function normaliseHook(instruction) {
  return instruction.projection === undefined ? instruction : normaliseReference('projection', instruction);
}

function normaliseChangeSet({ changes, frames, ...instruction }, index) {
  const frameList = exclusive(`Change set '${instruction.description}'`, { changes, frames });
  const term = changes === undefined ? 'frames' : 'changes';
  return { ...instruction, frames: frameList.map((frame, position) => ({ ...normaliseReference('entity', frame), pointer: `/${index}/${term}/${position}` })) };
}

export function normaliseReference(property, { [property]: reference, version, ...rest }) {
  const match = /^(.*)@(\d+)$/.exec(reference);
  if (!match) return { ...rest, [property]: reference, version };
  if (version !== undefined) throw new Error(`Reference '${reference}' must not also specify a version`);
  return { ...rest, [property]: match[1], version: Number(match[2]) };
}

function exclusive(subject, alternatives) {
  const specified = Object.entries(alternatives).filter(([, value]) => value !== undefined);
  if (specified.length > 1) throw new Error(`${subject} must specify either '${specified[0][0]}' or '${specified[1][0]}', not both`);
  return specified[0][1];
}
