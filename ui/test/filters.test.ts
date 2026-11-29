import { describe, expect, it } from 'vitest';

import { type Filter, keyFilters, optionsFor, phrase, readFilters, withFilter, words } from '../src/filters';
import { entity, enumeration, field } from './fixtures';
import { declaration, filter, lookup, nest } from './projectionFixtures';

const PARK = entity({ fields: [field('code', 'TEXT', { key: true }), field('region', 'park_region'), field('berths', 'INTEGER')] });
const ROUTE = entity({ name: 'Beach Route', fields: [field('park_code', 'TEXT', { key: true }), field('accessibility', 'route_accessibility')] });
const BEACH = entity({ name: 'Beach', fields: [field('code', 'TEXT', { key: true }), field('surfaces', 'beach_surface[]')] });
const BEACH_V2 = entity({ name: 'Beach', version: 2, fields: [field('code', 'TEXT', { key: true }), field('surfaces', 'TEXT[]')] });
const ENUMS = [enumeration('park_region', ['Scotland', 'Wales']), enumeration('beach_surface', ['Sandy', 'Rocky']), enumeration('route_accessibility', ['Step Free', 'Steep Steps'])];

const PARKS = declaration({ nests: [nest('beach_routes', 'Beach Route', { park_code: 'code' }, { fields: [], nests: [lookup('beach', 'Beach', { code: 'beach_code' })] })] });

function query(text: string) {
  return new URLSearchParams(text);
}

function applied(name: string, match: string, values: string[]): Filter {
  return { parameter: filter(name, match), values };
}

describe('filters', () => {
  it('puts each match in words', () => {
    expect(['equals', 'prefix', 'in', 'contains', 'range', 'gt', 'gte', 'lt', 'lte'].map(words)).toEqual(['is', 'starts with', 'is any of', 'contains', 'between', 'is more than', 'is at least', 'is less than', 'is at most']);
  });

  it("makes a filter that matches exactly of each field of an entity's key, and of no other field", () => {
    expect(keyFilters(entity({ fields: [field('park_code', 'TEXT', { key: true }), field('opens', 'DATE'), field('customer_type', 'customer_type', { key: true })] }))).toEqual([filter('park_code', 'equals'), filter('customer_type', 'equals')]);
  });

  it('reads the filters of the declared parameters from a query, in declared order', () => {
    const parameters = [filter('code', 'equals'), filter('region', 'in'), filter('berths', 'range'), filter('name', 'prefix')];
    expect(readFilters(parameters, query('fby_page=2&berths_to=6&region=Wales&region=Scotland&colour=red&code=DC'))).toEqual([
      { parameter: parameters[0], values: ['DC'] },
      { parameter: parameters[1], values: ['Wales', 'Scotland'] },
      { parameter: parameters[2], values: ['', '6'] },
    ]);
  });

  it('reads both bounds of a range', () => {
    const berths = filter('berths', 'range');
    expect(readFilters([berths], query('berths_from=4&berths_to=6'))).toEqual([{ parameter: berths, values: ['4', '6'] }]);
    expect(readFilters([berths], query('berths_from=4'))).toEqual([{ parameter: berths, values: ['4', ''] }]);
    expect(readFilters([berths], query('berths=4'))).toEqual([]);
  });

  it('sets, replaces and removes a filter in a query, leaving the rest alone', () => {
    expect(String(withFilter(query('code=DC&fby_page_size=3'), filter('region', 'in'), ['Wales', 'Scotland']))).toBe('code=DC&fby_page_size=3&region=Wales&region=Scotland');
    expect(String(withFilter(query('region=Wales&code=DC'), filter('region', 'in'), ['Scotland']))).toBe('code=DC&region=Scotland');
    expect(String(withFilter(query('region=Wales&code=DC'), filter('region', 'in'), []))).toBe('code=DC');
    expect(String(withFilter(query('berths_from=2&berths_to=8'), filter('berths', 'range'), ['4', '']))).toBe('berths_from=4');
    expect(String(withFilter(query('berths_from=2'), filter('berths', 'range'), ['', '6']))).toBe('berths_to=6');
    expect(String(withFilter(query('berths_from=2'), filter('berths', 'range'), ['', '']))).toBe('');
  });

  it('describes a filter by its match and its values', () => {
    expect(phrase(applied('code', 'equals', ['DC']))).toEqual({ word: 'is', value: 'DC' });
    expect(phrase(applied('region', 'in', ['Wales', 'Scotland']))).toEqual({ word: 'is any of', value: 'Wales, Scotland' });
    expect(phrase(applied('berths', 'gt', ['4']))).toEqual({ word: 'is more than', value: '4' });
  });

  it('describes a range with one bound as the bound it has', () => {
    expect(phrase(applied('berths', 'range', ['4', '6']))).toEqual({ word: 'between', value: '4 and 6' });
    expect(phrase(applied('berths', 'range', ['4', '']))).toEqual({ word: 'is at least', value: '4' });
    expect(phrase(applied('berths', 'range', ['', '6']))).toEqual({ word: 'is at most', value: '6' });
  });

  it('offers the values of the enum that a parameter filters', () => {
    expect(optionsFor(filter('region', 'in'), PARKS, [PARK], ENUMS)).toEqual(['Scotland', 'Wales']);
    expect(optionsFor(filter('code', 'equals'), PARKS, [PARK], ENUMS)).toBeUndefined();
    expect(optionsFor(filter('berths', 'range'), PARKS, [PARK], ENUMS)).toBeUndefined();
  });

  it('follows a path through the nests and lookups to a field that documents do not carry', () => {
    expect(optionsFor(filter('route_access', 'equals', 'beach_routes.accessibility'), PARKS, [PARK, ROUTE, BEACH], ENUMS)).toEqual(['Step Free', 'Steep Steps']);
  });

  it('offers the values of an enum array, from the version of the entity that the projection reads', () => {
    expect(optionsFor(filter('beach_surface', 'contains', 'beach_routes.beach.surfaces'), PARKS, [PARK, ROUTE, BEACH_V2, BEACH], ENUMS)).toEqual(['Sandy', 'Rocky']);
  });

  it('offers nothing when the path, the entity or the field is unknown', () => {
    expect(optionsFor(filter('surface', 'contains', 'seasons.beach.surfaces'), PARKS, [PARK, ROUTE, BEACH], ENUMS)).toBeUndefined();
    expect(optionsFor(filter('surface', 'contains', 'beach_routes.beach.surfaces'), PARKS, [PARK, ROUTE], ENUMS)).toBeUndefined();
    expect(optionsFor(filter('surface', 'contains', 'beach_routes.beach.sand'), PARKS, [PARK, ROUTE, BEACH], ENUMS)).toBeUndefined();
    expect(optionsFor(filter('region', 'in'), declaration({ root: null }), [PARK], ENUMS)).toBeUndefined();
  });
});
