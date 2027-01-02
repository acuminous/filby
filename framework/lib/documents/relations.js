import { canonicalise } from '../naming.js';
import { RelationError } from '../errors.js';
import { carriedFields } from './carried-fields.js';

const SHALLOW = 'fby_shallow';

function chooseProperties(projection, tree, { include, exclude } = {}) {
  if (include === undefined && exclude === undefined) return { relations: new Set(), fields: new Map() };
  if (include !== undefined && exclude !== undefined) throw new RelationError("Option 'include' cannot be combined with 'exclude'");
  const names = propertyNames(include === undefined ? 'exclude' : 'include', include ?? exclude);
  const levels = flatten(tree);
  const properties = new Map(listProperties(levels).map((property) => [property.path, property]));
  const shallows = new Map(levels.map((level) => [join(level.path, SHALLOW), { level, shallow: true }]));
  const refused = include === undefined ? names.find((name) => shallows.has(name)) : undefined;
  if (refused !== undefined) throw new RelationError(`'${refused}' can only be included`);
  const unknown = names.find((name) => !properties.has(name) && !shallows.has(name));
  if (unknown !== undefined) throw new RelationError(`Projection '${projection.key}' has no field or relation '${unknown}'; existing fields and relations are ${quote([...properties.keys()])}`);

  const named = names.map((name) => properties.get(name) ?? shallows.get(name));
  const choice = include === undefined ? excluded(projection, levels, named) : included(levels, named);
  refuseEmpty(projection, levels, choice);
  return choice;
}

function shallowPaths(tree) {
  return flatten(tree).filter(({ fields }) => fields.length).map(({ path }) => join(path, SHALLOW));
}

function propertyPaths(tree) {
  const levels = flatten(tree);
  return listProperties(levels).map((property) => ({ path: property.path, excludable: !property.field?.identity && !emptied(levels, without(levels, [property])) }));
}

function included(levels, named) {
  const whole = (level) => level !== undefined && (named.some((property) => isRelation(property) && property.level === level) || whole(level.parent));
  const shallow = (level) => named.some((property) => property.shallow && property.level === level);
  const reaches = (level, target) => target !== undefined && (target === level || reaches(level, target.parent));
  const kept = levels.filter((level) => level.parent === undefined || whole(level) || named.some((property) => reaches(level, property.level)));
  const omitted = (level) => (whole(level) || shallow(level) ? [] : level.fields.filter((field) => !field.identity && !named.some((property) => property.level === level && property.field === field)));
  return toChoice(levels.filter((level) => !kept.includes(level)), kept.map((level) => [level, omitted(level)]));
}

function excluded(projection, levels, named) {
  const key = named.find(({ field }) => field?.identity);
  if (key) throw new RelationError(`Projection '${projection.key}' always returns the key field '${key.path}', so it cannot be excluded`);
  return without(levels, named);
}

function without(levels, named) {
  const gone = (level) => level.parent !== undefined && (named.some((property) => isRelation(property) && property.level === level) || gone(level.parent));
  return toChoice(levels.filter(gone), levels.map((level) => [level, level.fields.filter((field) => named.some((property) => property.level === level && property.field === field))]));
}

function isRelation({ field, shallow }) {
  return field === undefined && !shallow;
}

function toChoice(omittedLevels, omittedFields) {
  return { relations: new Set(omittedLevels.map(({ id }) => id)), fields: new Map(omittedFields.map(([level, fields]) => [level.id, new Set(fields.map(({ name }) => name))])) };
}

function refuseEmpty(projection, levels, choice) {
  const empty = emptied(levels, choice);
  if (empty) throw new RelationError(`${empty.level.parent ? `Relation '${empty.level.path}'` : `Projection '${projection.key}'`} would be left with nothing in it, so it must keep at least one of ${quote(empty.declared)}`);
}

function emptied(levels, choice) {
  for (const level of levels.filter(({ id }) => !choice.relations.has(id))) {
    const children = levels.filter(({ parent }) => parent === level);
    const declared = [...level.fields.map(({ name }) => join(level.path, name)), ...children.map(({ path }) => path)];
    const left = level.fields.some(({ name }) => !choice.fields.get(level.id)?.has(name)) || children.some(({ id }) => !choice.relations.has(id));
    if (declared.length && !left) return { level, declared };
  }
}

function propertyNames(option, names) {
  if (!Array.isArray(names) || names.length === 0 || names.some((name) => typeof name !== 'string' || name === '')) throw new RelationError(`Option '${option}' must be a list of one or more fields or relations`);
  return names.map((name) => canonicalise(name));
}

function flatten(node, parent = undefined) {
  const level = { id: parent ? node.id : null, path: parent ? join(parent.path, node.name) : '', parent, fields: carriedFields(node) };
  return [level, ...node.nests.flatMap((nest) => flatten(nest, level))];
}

function listProperties(levels) {
  return levels.flatMap((level) => [...(level.parent ? [{ path: level.path, level }] : []), ...level.fields.map((field) => ({ path: join(level.path, field.name), level, field }))]);
}

function join(path, name) {
  return path === '' ? name : `${path}.${name}`;
}

function quote(names) {
  return names.map((name) => `'${name}'`).join(', ');
}

export { chooseProperties, propertyPaths, shallowPaths };
