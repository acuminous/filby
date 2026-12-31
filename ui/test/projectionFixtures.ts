import type { ProjectionChangeSet, ProjectionDeclaration, ProjectionField, ProjectionNest, ProjectionOrder, ProjectionParameter } from '../src/types';
import { type Routes, changeSet, migration } from './fixtures';

export function applied(overrides: Partial<ProjectionChangeSet> = {}): ProjectionChangeSet {
  return { ...changeSet(), migration: migration('0002.parks.yaml'), ...overrides };
}

export function declaration(overrides: Partial<ProjectionDeclaration> = {}): ProjectionDeclaration {
  const root = overrides.root === undefined ? { name: 'Park', version: 1 } : overrides.root;
  return { name: 'Parks', version: 1, description: 'Holiday parks and their seasons', root, dependencies: root ? [root] : [], fields: null, order: [], parameters: [], paging: null, nests: [], query: null, columns: null, ...overrides };
}

export function nest(name: string, entity: string, on: Record<string, string>, overrides: Partial<ProjectionNest> = {}): ProjectionNest {
  return { name, lookup: false, entity: { name: entity, version: 1 }, on: Object.entries(on).map(([field, parentField]) => ({ field, parentField })), fields: null, order: [], nests: [], since: null, ...overrides };
}

export function lookup(name: string, entity: string, on: Record<string, string>, overrides: Partial<ProjectionNest> = {}): ProjectionNest {
  return nest(name, entity, on, { lookup: true, ...overrides });
}

export function carried(field: string, overrides: Partial<ProjectionField> = {}): ProjectionField {
  return { field, as: field, since: null, ...overrides };
}

export function by(field: string, overrides: Partial<ProjectionOrder> = {}): ProjectionOrder {
  return { field, direction: 'ASC', nulls: null, ...overrides };
}

export function filter(name: string, match: string, field = name, overrides: Partial<ProjectionParameter> = {}): ProjectionParameter {
  return { name, field, match, property: field.split('.'), since: null, ...overrides };
}

// The declaration of each projection as the admin handler of one server serves it.
export function declarationRoutes(id: string, declarations: ProjectionDeclaration[], base = ''): Routes {
  return Object.fromEntries(declarations.map((body) => [`${base}/servers/${id}/admin/projections/${encodeURIComponent(body.name)}/v${body.version}`, { body }]));
}
