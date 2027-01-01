import { canonicalise } from '../naming.js';

const ARRAY = /((?:\s+array)?(?:\s*\[\s*\d*\s*\])*)\s*$/i;
const MODIFIER = /\(\s*\d+\s*(?:,\s*-?\d+\s*)?\)/g;
const TYPES = [
  ['smallint', 'int2'],
  ['integer', 'int', 'int4'],
  ['bigint', 'int8'],
  ['numeric', 'decimal'],
  ['real', 'float4'],
  ['double precision', 'float8'],
  ['boolean', 'bool'],
  ['text'],
  ['character varying', 'varchar'],
  ['character', 'char', 'bpchar'],
  ['date'],
  ['time', 'time without time zone'],
  ['timestamp', 'timestamp without time zone'],
  ['timestamp with time zone', 'timestamptz'],
  ['interval'],
  ['uuid'],
  ['json'],
  ['jsonb'],
  ['bytea'],
];
const TYPE_NAMES = new Map(TYPES.flatMap(([name, ...aliases]) => [name, ...aliases].map((alias) => [alias, name])));

export function createCatalogue({ whole = false } = {}) {
  return { whole, entities: new Map(), unresolved: [], faults: [] };
}

export function listFaults({ whole, unresolved, faults }) {
  if (!whole) return faults;
  return [...faults, ...unresolved.filter(({ declared }) => !declared).map(({ filename, message }) => ({ filename, message: `${message}; none of the migrations given declares it` }))];
}

export function toReferences(fields, references = []) {
  return [
    ...fields.filter((field) => field.references !== undefined).map((field) => ({ ...toTarget(field.references), fields: [toName(field.name)] })),
    ...references.map(toCompoundReference),
  ];
}

export function toCompoundReference({ entity, on }) {
  return { ...toTarget(entity), fields: Object.keys(on).map(toName), keys: Object.values(on).map(toName) };
}

function toTarget(reference) {
  const [, entity, version] = /^(.*)@(\d+)$/.exec(reference);
  return { entity, version: Number(version) };
}

function toName(given) {
  return { name: canonicalise(given), given };
}

export function checkReferences(filename, script, catalogue) {
  const context = { filename, catalogue, added: script.map((instruction) => (instruction.operation === 'ADD_ENTITY' ? toKey(instruction.name, instruction.version) : undefined)) };
  script.forEach((instruction, index) => {
    if (instruction.operation === 'ADD_ENTITY') addEntity({ ...context, index }, instruction);
    if (instruction.operation === 'ALTER_ENTITY') alterEntity({ ...context, index }, instruction);
    if (instruction.operation === 'DROP_ENTITY') dropEntity(context, instruction);
  });
}

function addEntity(context, { name, version, fields, identified_by, references }) {
  const { catalogue, filename } = context;
  const key = toKey(name, version);
  const entity = { name, version, fields: new Map(), key: identified_by.map((field) => toName(field.name)), references: [] };
  addFields(entity, fields);
  if (!catalogue.entities.has(key)) {
    const early = catalogue.unresolved.filter((reference) => reference.target === key);
    for (const reference of early) {
      reference.declared = true;
      catalogue.faults.push({ filename: reference.filename, message: `${reference.message}; it is declared later, in ${filename}` });
    }
  }
  catalogue.entities.set(key, entity);
  for (const reference of references) addReference(context, entity, reference);
}

function alterEntity(context, { name, version, add, references }) {
  const known = context.catalogue.entities.get(toKey(name, version));
  const entity = known?.fields ? known : { name, version, fields: new Map(), references: [], partial: true };
  addFields(entity, add);
  for (const reference of references.drop) dropReference(context, entity, reference);
  for (const reference of references.add) addReference(context, entity, reference);
}

function dropEntity({ catalogue, filename }, { name, version }) {
  const key = toKey(name, version);
  const referring = [...catalogue.entities.values()].filter((entity) => entity.fields && toKey(entity.name, entity.version) !== key && entity.references.some((reference) => reference.target === key));
  if (referring.length > 0) {
    const names = referring.map(describe).sort().map((description) => `'${description}'`).join(', ');
    throw new Error(`Entity '${describe({ name, version })}' cannot be dropped because ${referring.length === 1 ? `entity ${names} refers` : `entities ${names} refer`} to it`);
  }
  catalogue.entities.set(key, { name, version, droppedBy: filename });
}

function addFields(entity, fields) {
  for (const { name, type } of fields) entity.fields.set(canonicalise(name), { given: name, type });
}

function addReference(context, entity, reference) {
  const { catalogue, filename } = context;
  const subject = `${filename}: Entity '${describe(entity)}'`;
  const targetName = describe({ name: reference.entity, version: reference.version });
  const toTargetSubject = `${subject} reference to entity '${targetName}'`;
  const target = toKey(reference.entity, reference.version);

  const repeated = findRepeat(reference.fields);
  if (repeated) throw new Error(`${toTargetSubject} names field '${repeated.given}' more than once`);
  const shared = findRepeat(reference.keys ?? []);
  if (shared) throw new Error(`${toTargetSubject} maps more than one field to '${shared.given}'`);

  if (!entity.partial) {
    const missing = reference.fields.find(({ name }) => !entity.fields.has(name));
    if (missing) throw new Error(`${toTargetSubject} names field '${missing.given}', which the entity does not have`);
  }

  const referenced = catalogue.entities.get(target);
  const nonExistent = `${subject} references a non existent entity '${targetName}'`;
  if (referenced?.droppedBy) throw new Error(`${nonExistent}; ${referenced.droppedBy === filename ? 'this file' : referenced.droppedBy} dropped it`);
  if (!referenced && context.added.indexOf(target, context.index + 1) !== -1) throw new Error(`${nonExistent}; it is declared later in this file`);
  if (!referenced) {
    catalogue.unresolved.push({ filename, target, message: nonExistent });
    entity.references.push({ target, fields: toFieldNames(reference.fields) });
    return;
  }

  const keyList = referenced.key.map(({ given }) => `'${given}'`).join(', ');
  if (reference.keys === undefined && referenced.key.length > 1) {
    throw new Error(`${subject} field '${reference.fields[0].given}' cannot reference entity '${targetName}' because its key has more than one field (${keyList}). Declare the reference with 'on', naming each field of the key`);
  }
  const keys = reference.keys ?? referenced.key;
  const outside = keys.findIndex(({ name }) => !referenced.key.some((field) => field.name === name));
  if (outside !== -1) throw new Error(`${toTargetSubject} maps field '${reference.fields[outside].given}' to '${keys[outside].given}', which is not a field of its key (${keyList})`);
  const unmapped = referenced.key.find(({ name }) => !keys.some((field) => field.name === name));
  if (unmapped) throw new Error(`${toTargetSubject} does not map a field to '${unmapped.given}', which is a field of its key`);

  reference.fields.forEach((field, position) => {
    const referring = entity.fields.get(field.name);
    const keyField = referenced.fields.get(keys[position].name);
    if (referring && differ(referring.type, keyField.type)) throw new Error(`${subject} field '${field.given}' is ${referring.type}, but it references field '${keyField.given}' of entity '${targetName}', which is ${keyField.type}`);
  });

  const pairs = toPairs(reference.fields, keys);
  if (entity.references.some((existing) => existing.target === target && existing.pairs === pairs)) throw new Error(`${subject} already references entity '${targetName}' on ${reference.fields.map(({ given }) => `'${given}'`).join(', ')}`);
  entity.references.push({ target, pairs });
}

function dropReference({ filename }, entity, reference) {
  const target = toKey(reference.entity, reference.version);
  const pairs = toPairs(reference.fields, reference.keys);
  const fields = toFieldNames(reference.fields);
  const position = entity.references.findIndex((existing) => existing.target === target && (existing.pairs === pairs || existing.fields === fields));
  if (position !== -1) entity.references.splice(position, 1);
  else if (!entity.partial) throw new Error(`${filename}: Entity '${describe(entity)}' has no reference to entity '${describe({ name: reference.entity, version: reference.version })}' on ${reference.fields.map(({ given }) => `'${given}'`).join(', ')}`);
}

function findRepeat(names) {
  return names.find(({ name }, position) => names.findIndex((other) => other.name === name) !== position);
}

function toPairs(fields, keys) {
  return JSON.stringify(fields.map(({ name }, position) => [keys[position].name, name]).sort());
}

function toFieldNames(fields) {
  return JSON.stringify(fields.map(({ name }) => name).sort());
}

function differ(type, other) {
  const [name, otherName] = [type, other].map(toTypeName);
  return name !== undefined && otherName !== undefined && name !== otherName;
}

function toTypeName(type) {
  const [suffix] = ARRAY.exec(type);
  const base = type.slice(0, type.length - suffix.length).replace(MODIFIER, ' ').trim().replace(/\s+/g, ' ').toLowerCase();
  const name = TYPE_NAMES.get(base);
  return name === undefined ? undefined : `${name}${suffix.trim() === '' ? '' : '[]'}`;
}

function toKey(name, version) {
  return JSON.stringify([name, version]);
}

function describe({ name, version }) {
  return `${name} v${version}`;
}
