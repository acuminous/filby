import type { EntityDeclaration, EnumDeclaration, ProjectionDeclaration, ProjectionParameter } from './types';

export type Filter = { parameter: ProjectionParameter; values: string[] };

const WORDS: Record<string, string> = { equals: 'is', prefix: 'starts with', in: 'is any of', contains: 'contains', range: 'between', gt: 'is more than', gte: 'is at least', lt: 'is less than', lte: 'is at most' };

export function words(match: string) {
  return WORDS[match] ?? match;
}

export function keysOf({ name, match }: ProjectionParameter) {
  return match === 'range' ? [`${name}_from`, `${name}_to`] : [name];
}

export function keyFilters(entity: EntityDeclaration): ProjectionParameter[] {
  return entity.fields.filter(({ key }) => key).map(({ name }) => ({ name, field: name, match: 'equals', property: [name], since: null }));
}

export function readFilters(parameters: ProjectionParameter[], query: URLSearchParams): Filter[] {
  return parameters.flatMap((parameter) => {
    const keys = keysOf(parameter);
    if (!keys.some((key) => query.has(key))) return [];
    return [{ parameter, values: parameter.match === 'range' ? keys.map((key) => query.get(key) ?? '') : query.getAll(parameter.name) }];
  });
}

export function withFilter(query: URLSearchParams, parameter: ProjectionParameter, values: string[]) {
  const next = new URLSearchParams(query);
  const keys = keysOf(parameter);
  for (const key of keys) next.delete(key);
  values.forEach((value, index) => {
    if (value) next.append(keys[index] ?? parameter.name, value);
  });
  return next;
}

export function phrase({ parameter, values }: Filter) {
  if (parameter.match !== 'range') return { word: words(parameter.match), value: values.join(', ') };
  const [from = '', to = ''] = values;
  if (!to) return { word: words('gte'), value: from };
  if (!from) return { word: words('lte'), value: to };
  return { word: words('range'), value: `${from} and ${to}` };
}

export function optionsFor(parameter: ProjectionParameter, declaration: ProjectionDeclaration, entities: EntityDeclaration[], enums: EnumDeclaration[]) {
  const type = typeOf(parameter, declaration, entities)?.replace(/\[\]$/, '');
  return enums.find(({ name }) => name === type)?.values.map(({ value }) => value);
}

// A parameter can filter a field that documents leave out, so the type comes from the entity at the end of the path, not from the fields a level carries.
function typeOf(parameter: ProjectionParameter, declaration: ProjectionDeclaration, entities: EntityDeclaration[]) {
  const path = parameter.field.split('.');
  const field = path.pop();
  let reference = declaration.root;
  let nests = declaration.nests;
  for (const step of path) {
    const nest = nests.find(({ name }) => name === step);
    if (!nest) return undefined;
    reference = nest.entity;
    nests = nest.nests;
  }
  const entity = entities.find(({ name, version }) => name === reference?.name && version === reference.version);
  return entity?.fields.find(({ name }) => name === field)?.type;
}
