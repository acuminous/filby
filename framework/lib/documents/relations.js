import { canonicalise } from '../naming.js';
import { RelationError } from '../errors.js';

const ROOT_ONLY = 'fby_root_only';

function omittedRelations(projection, nests, { include, exclude } = {}) {
  if (include === undefined && exclude === undefined) return new Set();
  if (include !== undefined && exclude !== undefined) throw new RelationError("Option 'include' cannot be combined with 'exclude'");
  const names = relationNames(include === undefined ? 'exclude' : 'include', include ?? exclude);
  const paths = relationPaths(nests);
  if (names.includes(ROOT_ONLY)) return rootOnly(nests, names, include === undefined);

  const unknown = names.find((name) => !paths.has(name));
  if (unknown !== undefined) throw new RelationError(`Projection '${projection.key}' has no relation '${unknown}'${relationHint([...paths.keys()])}`);

  const named = new Set(names.map((name) => paths.get(name).id));
  const parent = (nest) => nests.find(({ id }) => id === nest.parent_nest_id);
  const lineage = (nest) => (nest ? [nest.id, ...lineage(parent(nest))] : []);
  const kept = include === undefined
    ? nests.filter((nest) => !lineage(nest).some((id) => named.has(id)))
    : nests.filter((nest) => nests.some((candidate) => named.has(candidate.id) && lineage(candidate).includes(nest.id)));
  const omitted = new Set(nests.filter((nest) => !kept.includes(nest)).map(({ id }) => id));

  for (const nest of kept.filter(({ fields }) => fields?.length === 0)) {
    const beneath = nests.filter(({ parent_nest_id }) => parent_nest_id === nest.id);
    if (beneath.length && beneath.every(({ id }) => omitted.has(id))) throw new RelationError(`Relation '${pathOf(paths, nest)}' has no fields, so it must keep at least one of ${quote(beneath.map((child) => pathOf(paths, child)))}`);
  }
  return omitted;
}

function relationNames(option, names) {
  if (!Array.isArray(names) || names.length === 0 || names.some((name) => typeof name !== 'string' || name === '')) throw new RelationError(`Option '${option}' must be a list of one or more relations`);
  return names.map((name) => canonicalise(name));
}

function relationPaths(nests, parentNestId = null, prefix = []) {
  return new Map(nests.filter(({ parent_nest_id }) => parent_nest_id === parentNestId).flatMap((nest) => {
    const path = [...prefix, nest.name];
    return [[path.join('.'), nest], ...relationPaths(nests, nest.id, path)];
  }));
}

function rootOnly(nests, names, excluded) {
  if (excluded) throw new RelationError(`'${ROOT_ONLY}' can only be included`);
  if (names.some((name) => name !== ROOT_ONLY)) throw new RelationError(`'${ROOT_ONLY}' cannot be combined with other relations`);
  return new Set(nests.map(({ id }) => id));
}

function pathOf(paths, nest) {
  return [...paths].find(([, candidate]) => candidate === nest)[0];
}

function relationHint(names) {
  return names.length ? `; existing relations are ${quote(names)}` : '; it has no relations';
}

function quote(names) {
  return names.map((name) => `'${name}'`).join(', ');
}

export { ROOT_ONLY, omittedRelations };
