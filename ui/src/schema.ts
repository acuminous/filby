import type { Document, OpenApi, Operation, Parameter, Schema } from './types';

export type Column = { name: string; kind: 'value' | 'date-time' | 'array' | 'table' | 'lookup'; columns?: Column[] };

export type Paging = { size?: number; max?: number };

export type ProjectionSchema = { operation: Operation; columns: Column[] | undefined; paging: Paging | undefined };

export function describeProjection(document: OpenApi, name: string, version: number): ProjectionSchema | undefined {
  const operation = document.paths[`/projections/${encodeURIComponent(name)}/v${version}`]?.get;
  if (!operation) return undefined;
  const schema = operation.responses['200']?.content?.['application/json']?.schema;
  return { operation, columns: schema?.items ? columns(schema.items) : undefined, paging: paging(operation.parameters ?? []) };
}

export function columns(schema: Schema): Column[] | undefined {
  if (!schema.properties) return undefined;
  return Object.entries(schema.properties).map(([name, property]) => {
    const type = baseType(property);
    if (type === 'array' && property.items?.properties) return { name, kind: 'table', columns: columns(property.items) };
    if (type === 'array') return { name, kind: 'array' };
    const object = objectSchema(property);
    if (object) return { name, kind: 'lookup', columns: columns(object) };
    if (property.format === 'date-time') return { name, kind: 'date-time' };
    return { name, kind: 'value' };
  });
}

export function paging(parameters: Parameter[]): Paging | undefined {
  const pageSize = parameters.find(({ name }) => name === 'fby_page_size');
  if (!pageSize) return undefined;
  return { size: pageSize.schema.default, max: pageSize.schema.maximum };
}

export function inferColumns(documents: Document[]): Column[] {
  const names = [...new Set(documents.flatMap((document) => Object.keys(document)))];
  return names.map((name) => {
    const values = documents.map((document) => document[name]).filter((value) => value !== null && value !== undefined);
    const nested = values.filter(Array.isArray).flat();
    if (values.length > 0 && values.every(Array.isArray) && nested.length > 0 && nested.every((item) => typeof item === 'object' && item !== null)) {
      return { name, kind: 'table', columns: inferColumns(nested as Document[]) };
    }
    if (values.length > 0 && values.every(Array.isArray)) return { name, kind: 'array' };
    if (values.length > 0 && values.every(isPlainObject)) return { name, kind: 'lookup', columns: inferColumns(values as Document[]) };
    return { name, kind: 'value' };
  });
}

export function nests(columns: Column[], prefix = ''): string[] {
  return columns.filter(({ kind }) => kind === 'table').flatMap((column) => [`${prefix}${column.name}`, ...nests(column.columns ?? [], `${prefix}${column.name}.`)]);
}

function isPlainObject(value: unknown): value is Document {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function objectSchema(schema: Schema): Schema | undefined {
  if (schema.properties) return schema;
  return schema.anyOf?.find((option) => option.properties);
}

function baseType(schema: Schema | undefined): string | undefined {
  if (!schema) return undefined;
  if (Array.isArray(schema.type)) return schema.type.find((type) => type !== 'null');
  if (schema.type) return schema.type;
  return schema.anyOf?.map(baseType).find((type) => type && type !== 'null');
}
