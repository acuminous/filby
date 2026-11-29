import { describe, expect, it } from 'vitest';

import { columns, describeProjection, inferColumns, paging } from '../src/schema';
import { CHANGE_SET_ID, DETAILED_SCHEMA, LINK_ROW_SCHEMA, PAGE, PAGE_SIZE, PARK_SCHEMA, RENAMED_SCHEMA, detailedPark, openapi, operation, parameter } from './fixtures';

describe('columns', () => {
  it('derives the columns from the document schema, nesting to any depth', () => {
    expect(columns(PARK_SCHEMA)).toEqual([
      { name: 'code', kind: 'value' },
      { name: 'name', kind: 'value' },
      { name: 'seasons', kind: 'table', columns: [{ name: 'type', kind: 'value' }, { name: 'start', kind: 'date-time' }, { name: 'end', kind: 'date-time' }] },
    ]);
  });

  it('nests deeper', () => {
    const schema = { type: 'object', properties: { a: { type: 'array', items: { type: 'object', properties: { b: { type: 'array', items: { type: 'object', properties: { c: { type: 'integer' } } } } } } } } };
    expect(columns(schema)).toEqual([{ name: 'a', kind: 'table', columns: [{ name: 'b', kind: 'table', columns: [{ name: 'c', kind: 'value' }] }] }]);
  });

  it('treats an array of scalars as a value array', () => {
    expect(columns({ type: 'object', properties: { tags: { type: ['array', 'null'], items: { type: 'string' } } } })).toEqual([{ name: 'tags', kind: 'array' }]);
  });

  it('handles a nullable enum expressed with anyOf', () => {
    expect(columns({ type: 'object', properties: { type: { anyOf: [{ type: 'string', enum: ['a'] }, { type: 'null' }] } } })).toEqual([{ name: 'type', kind: 'value' }]);
  });

  it('treats a nullable object as a lookup with its own columns', () => {
    expect(columns(DETAILED_SCHEMA)).toEqual([
      { name: 'code', kind: 'value' },
      { name: 'name', kind: 'value' },
      { name: 'amenities', kind: 'table', columns: [{ name: 'amenity_code', kind: 'value' }, { name: 'amenity', kind: 'lookup', columns: [{ name: 'name', kind: 'value' }, { name: 'category', kind: 'value' }] }] },
      { name: 'beach_routes', kind: 'table', columns: [{ name: 'name', kind: 'value' }, { name: 'distance_metres', kind: 'value' }, { name: 'beach', kind: 'lookup', columns: [{ name: 'code', kind: 'value' }, { name: 'name', kind: 'value' }, { name: 'surfaces', kind: 'array' }, { name: 'surveyed', kind: 'date-time' }] }] },
    ]);
  });

  it('describes a link row that carries no fields of its own, only a lookup and a nest', () => {
    expect(columns(LINK_ROW_SCHEMA)).toEqual([
      { name: 'code', kind: 'value' },
      {
        name: 'models',
        kind: 'table',
        columns: [
          { name: 'offers', kind: 'table', columns: [{ name: 'year', kind: 'value' }, { name: 'offer_price', kind: 'value' }] },
          { name: 'model', kind: 'lookup', columns: [{ name: 'code', kind: 'value' }, { name: 'name', kind: 'value' }] },
        ],
      },
    ]);
  });

  it('names renamed fields by their aliases, with a link row that carries only its lookup', () => {
    expect(columns(RENAMED_SCHEMA)).toEqual([
      { name: 'park_code', kind: 'value' },
      { name: 'name', kind: 'value' },
      { name: 'area', kind: 'value' },
      { name: 'amenities', kind: 'table', columns: [{ name: 'amenity', kind: 'lookup', columns: [{ name: 'amenity_ref', kind: 'value' }, { name: 'amenity_name', kind: 'value' }, { name: 'category', kind: 'value' }] }] },
    ]);
  });

  it('ignores an extension on a lookup', () => {
    const amenity = { anyOf: [{ type: 'object', properties: { name: { type: 'string' } } }, { type: 'null' }], 'x-filby-on': { code: 'amenity_code' } };
    expect(columns({ type: 'object', properties: { amenity } })).toStrictEqual([{ name: 'amenity', kind: 'lookup', columns: [{ name: 'name', kind: 'value' }] }]);
  });

  it('treats an object at the root as a lookup', () => {
    expect(columns({ type: 'object', properties: { code: { type: 'string' }, region: { type: 'object', properties: { name: { type: 'string' } } } } })).toEqual([
      { name: 'code', kind: 'value' },
      { name: 'region', kind: 'lookup', columns: [{ name: 'name', kind: 'value' }] },
    ]);
  });

  it('returns nothing for an unconstrained schema', () => {
    expect(columns({ type: 'object' })).toBeUndefined();
  });
});

describe('inferColumns', () => {
  it('infers nested arrays, value arrays and lookups from the documents', () => {
    expect(inferColumns([detailedPark(), detailedPark({ code: 'PV', amenities: [], beach_routes: [{ name: 'None', distance_metres: 0, beach: null }] })])).toStrictEqual([
      { name: 'code', kind: 'value' },
      { name: 'name', kind: 'value' },
      { name: 'amenities', kind: 'table', columns: [{ name: 'amenity_code', kind: 'value' }, { name: 'amenity', kind: 'lookup', columns: [{ name: 'name', kind: 'value' }, { name: 'category', kind: 'value' }] }] },
      { name: 'beach_routes', kind: 'table', columns: [{ name: 'name', kind: 'value' }, { name: 'distance_metres', kind: 'value' }, { name: 'beach', kind: 'lookup', columns: [{ name: 'code', kind: 'value' }, { name: 'name', kind: 'value' }, { name: 'surfaces', kind: 'array' }, { name: 'surveyed', kind: 'value' }] }] },
    ]);
  });

  it('keeps a property that is sometimes an object as a value', () => {
    expect(inferColumns([{ a: { b: 1 } }, { a: 2 }, { a: null }])).toEqual([{ name: 'a', kind: 'value' }]);
  });

  it('keeps a property that is always null as a value', () => {
    expect(inferColumns([{ a: null }])).toEqual([{ name: 'a', kind: 'value' }]);
  });
});

describe('paging', () => {
  it('reads the page size and maximum', () => {
    expect(paging([PAGE, PAGE_SIZE])).toEqual({ size: 2, max: 3 });
  });

  it('reads an unbounded page size', () => {
    expect(paging([PAGE, parameter('fby_page_size', { type: 'integer', minimum: 1 })])).toEqual({ size: undefined, max: undefined });
  });

  it('is absent without paging parameters', () => {
    expect(paging([CHANGE_SET_ID, parameter('code')])).toBeUndefined();
  });
});

describe('describeProjection', () => {
  it('finds the projection by its encoded path', () => {
    const document = openapi({ '/projections/VAT%20Rates/v2': operation({ summary: 'VAT Rates v2' }) });
    expect(describeProjection(document, 'VAT Rates', 2)?.operation.summary).toBe('VAT Rates v2');
    expect(describeProjection(document, 'VAT Rates', 1)).toBeUndefined();
  });

  it('describes the columns and paging', () => {
    const description = describeProjection(openapi(), 'Parks', 1);
    expect(description?.columns?.map(({ name }) => name)).toEqual(['code', 'name', 'seasons']);
    expect(description?.paging).toEqual({ size: 2, max: 3 });
  });

  it('describes a projection served from a function', () => {
    const get = operation({ parameters: [CHANGE_SET_ID, PAGE, parameter('fby_page_size', { type: 'integer', minimum: 1 })], responses: { 200: { description: 'Rows', content: { 'application/json': { schema: { type: 'array', items: { type: 'object' } } } } } } });
    const description = describeProjection(openapi({ '/projections/Parks/v1': get }), 'Parks', 1);
    expect(description?.columns).toBeUndefined();
    expect(description?.paging).toEqual({ size: undefined, max: undefined });
  });
});
