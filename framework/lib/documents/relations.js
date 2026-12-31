import { canonicalise } from '../naming.js';
import { RelationError } from '../errors.js';
import { carriedFields } from './carried-fields.js';

const ROOT_ONLY = 'fby_root_only';

function chooseProperties(projection, tree, { include, exclude } = {}) {
  if (include === undefined && exclude === undefined) return { relations: new Set(), fields: new Map() };
  if (include !== undefined && exclude !== undefined) throw new RelationError("Option 'include' cannot be combined with 'exclude'");
  const names = propertyNames(include === undefined ? 'exclude' : 'include', include ?? exclude);
  const levels = flatten(tree);
  if (names.includes(ROOT_ONLY)) return rootOnly(levels, names, include === undefined);

  const properties = new Map(listProperties(levels).map((property) => [property.path, property]));
  const unknown = names.find((name) => !properties.has(name));
  if (unknown !== undefined) throw new RelationError(`Projection '${projection.key}' has no field or relation '${unknown}'; existing fields and relations are ${quote([...properties.keys()])}`);

  const named = names.map((name) => properties.get(name));
  const choice = include === undefined ? excluded(projection, levels, named) : included(levels, named);
  refuseEmpty(projection, levels, choice);
  return choice;
}

function propertyPaths(tree) {
  return listProperties(flatten(tree)).map(({ path, field }) => ({ path, key: field?.identity === true }));
}

function included(levels, named) {
  const whole = (level) => level !== undefined && (named.some((property) => property.field === undefined && property.level === level) || whole(level.parent));
  const reaches = (level, target) => target !== undefined && (target === level || reaches(level, target.parent));
  const kept = levels.filter((level) => level.parent === undefined || whole(level) || named.some((property) => reaches(level, property.level)));
  const omitted = (level) => (whole(level) ? [] : level.fields.filter((field) => !field.identity && !named.some((property) => property.field === field)));
  return toChoice(levels.filter((level) => !kept.includes(level)), kept.map((level) => [level, omitted(level)]));
}

function excluded(projection, levels, named) {
  const key = named.find(({ field }) => field?.identity);
  if (key) throw new RelationError(`Projection '${projection.key}' always returns the key field '${key.path}', so it cannot be excluded`);
  const gone = (level) => level.parent !== undefined && (named.some((property) => property.field === undefined && property.level === level) || gone(level.parent));
  return toChoice(levels.filter(gone), levels.map((level) => [level, level.fields.filter((field) => named.some((property) => property.field === field))]));
}

function rootOnly(levels, names, isExcluded) {
  if (isExcluded) throw new RelationError(`'${ROOT_ONLY}' can only be included`);
  if (names.some((name) => name !== ROOT_ONLY)) throw new RelationError(`'${ROOT_ONLY}' cannot be combined with other names`);
  return toChoice(levels.filter(({ parent }) => parent !== undefined), []);
}

function toChoice(omittedLevels, omittedFields) {
  return { relations: new Set(omittedLevels.map(({ id }) => id)), fields: new Map(omittedFields.map(([level, fields]) => [level.id, new Set(fields.map(({ name }) => name))])) };
}

function refuseEmpty(projection, levels, choice) {
  for (const level of levels.filter(({ id }) => !choice.relations.has(id))) {
    const children = levels.filter(({ parent }) => parent === level);
    const declared = [...level.fields.map(({ name }) => join(level.path, name)), ...children.map(({ path }) => path)];
    const left = level.fields.some(({ name }) => !choice.fields.get(level.id)?.has(name)) || children.some(({ id }) => !choice.relations.has(id));
    if (declared.length && !left) throw new RelationError(`${level.parent ? `Relation '${level.path}'` : `Projection '${projection.key}'`} would be left with nothing in it, so it must keep at least one of ${quote(declared)}`);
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

export { ROOT_ONLY, chooseProperties, propertyPaths };
