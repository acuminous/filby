import type { EntityDeclaration, EntityField, ProjectionDeclaration, ProjectionField, ProjectionJoin, ProjectionNest, ProjectionOrder, ProjectionPaging, Reference } from './types';

export type LevelField = { name: string; type: string; json?: EntityField['json']; key: boolean; nullable: boolean; from: string | undefined; since: number | null };

export type Level = {
  kind: 'root' | 'nest' | 'lookup';
  name: string | undefined;
  entity: Reference;
  on: ProjectionJoin[];
  since: number | null;
  fields: LevelField[];
  order: ProjectionOrder[];
  paging: ProjectionPaging | null;
  checks: number;
  levels: Level[];
};

type Declared = Pick<ProjectionNest, 'fields' | 'order' | 'nests'>;

const UNKNOWN: EntityField = { name: '', type: '', key: false, nullable: false, since: null };

export function structure(declaration: ProjectionDeclaration, entities: EntityDeclaration[]): Level | undefined {
  if (!declaration.root) return undefined;
  return level(entities, declaration, declaration.root, { kind: 'root', name: undefined, on: [], since: null, paging: declaration.paging });
}

const POSTGRES_NULLS = { ASC: 'LAST', DESC: 'FIRST' } as const;

export function ordered(order: ProjectionOrder[]) {
  return order.map(({ field, direction, nulls }) => `${field} (${direction.toLowerCase()}, nulls ${(nulls ?? POSTGRES_NULLS[direction]).toLowerCase()})`);
}

function level(entities: EntityDeclaration[], declared: Declared, reference: Reference, own: Pick<Level, 'kind' | 'name' | 'on' | 'since' | 'paging'>): Level {
  const entity = entities.find(({ name, version }) => name === reference.name && version === reference.version);
  return {
    ...own,
    entity: reference,
    fields: carried(declared.fields, entity?.fields ?? [], own.on),
    order: declared.order,
    checks: entity?.checks.length ?? 0,
    levels: declared.nests.map((nest) => level(entities, nest, nest.entity, { kind: nest.lookup ? 'lookup' : 'nest', name: nest.name, on: nest.on, since: nest.since, paging: null })),
  };
}

// Filby decides what a document holds with this rule, so a listed field dates from the projection's since and any other from the entity's.
function carried(listed: ProjectionField[] | null, fields: EntityField[], on: ProjectionJoin[]): LevelField[] {
  if (!listed) return fields.filter(({ name }) => !on.some((join) => join.field === name)).map((field) => ({ ...field, from: undefined }));
  return listed.map(({ field, as, since }) => {
    const { type, json, key, nullable } = fields.find(({ name }) => name === field) ?? UNKNOWN;
    return { name: as, type, json, key, nullable, from: as === field ? undefined : field, since };
  });
}
