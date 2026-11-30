import { describe, expect, it } from 'vitest';

import { ordered, structure } from '../src/structure';
import { entity, field } from './fixtures';
import { by, carried, declaration, lookup, nest } from './projectionFixtures';

const PARK = entity({ fields: [field('code', 'TEXT', { key: true }), field('name'), field('opened', 'DATE', { nullable: true, since: 10 })], checks: [{ name: 'park_code_upper', expression: 'code = upper(code)' }] });
const SEASON = entity({ name: 'Park Season', fields: [field('park_code', 'TEXT', { key: true }), field('customer_type', 'customer_type', { key: true }), field('start', 'DATE'), field('end', 'DATE', { nullable: true, since: 7 })] });
const SEASON_V2 = entity({ name: 'Park Season', version: 2, fields: [field('park_code', 'TEXT', { key: true }), field('type', 'customer_type', { key: true })] });
const OFFER = entity({ name: 'Park Offer', fields: [field('park_code', 'TEXT', { key: true, json: null }), field('offer_price', 'NUMERIC(10,2)', { nullable: true, json: 'string' }), field('discount_percent', 'NUMERIC(5,2)', { nullable: true, json: 'number' })] });

describe('structure', () => {
  it('has no tree for a custom SQL projection', () => {
    expect(structure(declaration({ root: null }), [PARK])).toBeUndefined();
  });

  it('gives a root that declares no fields every field of its entity, with the order, the paging and the number of checks', () => {
    const root = structure(declaration({ order: [by('name')], paging: { pageSize: 10, pageMax: 50 } }), [SEASON, PARK]);
    expect(root).toEqual({
      kind: 'root',
      name: undefined,
      entity: { name: 'Park', version: 1 },
      on: [],
      since: null,
      fields: [
        { name: 'code', type: 'TEXT', key: true, nullable: false, from: undefined, since: null },
        { name: 'name', type: 'TEXT', key: false, nullable: false, from: undefined, since: null },
        { name: 'opened', type: 'DATE', key: false, nullable: true, from: undefined, since: 10 },
      ],
      order: [by('name')],
      paging: { pageSize: 10, pageMax: 50 },
      checks: 1,
      levels: [],
    });
  });

  it('gives a level that lists its fields those fields only, in the listed order, under their aliases', () => {
    const root = structure(declaration({ fields: [carried('name', { as: 'title' }), carried('code'), carried('code', { as: 'park_code' })] }), [PARK]);
    expect(root?.fields).toEqual([
      { name: 'title', type: 'TEXT', key: false, nullable: false, from: 'name', since: null },
      { name: 'code', type: 'TEXT', key: true, nullable: false, from: undefined, since: null },
      { name: 'park_code', type: 'TEXT', key: true, nullable: false, from: 'code', since: null },
    ]);
  });

  it('dates a listed field from the alteration that listed it, not from the one that added it to the entity', () => {
    const root = structure(declaration({ fields: [carried('code'), carried('opened', { since: 12 })] }), [PARK]);
    expect(root?.fields.map(({ name, since }) => [name, since])).toEqual([
      ['code', null],
      ['opened', 12],
    ]);
    const listed = structure(declaration({ fields: [carried('opened')] }), [PARK]);
    expect(listed?.fields.map(({ name, since }) => [name, since])).toEqual([['opened', null]]);
  });

  it('leaves the fields a nest or lookup joins on out of a level that declares no fields', () => {
    const root = structure(declaration({ nests: [nest('seasons', 'Park Season', { park_code: 'code' })] }), [PARK, SEASON]);
    expect(root?.levels[0]?.fields.map(({ name, since }) => [name, since])).toEqual([
      ['customer_type', null],
      ['start', null],
      ['end', 7],
    ]);
  });

  it('keeps a join field that a nest lists', () => {
    const root = structure(declaration({ nests: [nest('seasons', 'Park Season', { park_code: 'code' }, { fields: [carried('park_code'), carried('start')] })] }), [PARK, SEASON]);
    expect(root?.levels[0]?.fields.map(({ name }) => name)).toEqual(['park_code', 'start']);
  });

  it('gives a level no fields when it lists none or joins on all it has', () => {
    const empty = structure(declaration({ nests: [nest('seasons', 'Park Season', { park_code: 'code' }, { fields: [] })] }), [PARK, SEASON]);
    expect(empty?.levels[0]?.fields).toEqual([]);
    const joined = structure(declaration({ nests: [nest('seasons', 'Park Season', { park_code: 'code', type: 'name' }, { entity: { name: 'Park Season', version: 2 } })] }), [PARK, SEASON, SEASON_V2]);
    expect(joined?.levels[0]?.fields).toEqual([]);
  });

  it('describes each nest and lookup beneath its parent, reading the version of the entity it names', () => {
    const seasons = nest('seasons', 'Park Season', { park_code: 'code' }, { entity: { name: 'Park Season', version: 2 }, order: [by('type')], since: 11, nests: [lookup('park', 'Park', { code: 'park_code' })] });
    const root = structure(declaration({ nests: [seasons, lookup('twin', 'Park', { code: 'name' })] }), [PARK, SEASON, SEASON_V2]);
    expect(root?.levels.map(({ kind, name, entity, on, since, order, paging, checks }) => ({ kind, name, entity, on, since, order, paging, checks }))).toEqual([
      { kind: 'nest', name: 'seasons', entity: { name: 'Park Season', version: 2 }, on: [{ field: 'park_code', parentField: 'code' }], since: 11, order: [by('type')], paging: null, checks: 0 },
      { kind: 'lookup', name: 'twin', entity: { name: 'Park', version: 1 }, on: [{ field: 'code', parentField: 'name' }], since: null, order: [], paging: null, checks: 1 },
    ]);
    expect(root?.levels[0]?.fields.map(({ name }) => name)).toEqual(['type']);
    expect(root?.levels[0]?.levels.map(({ kind, name }) => [kind, name])).toEqual([['lookup', 'park']]);
    expect(root?.levels[0]?.levels[0]?.fields.map(({ name }) => name)).toEqual(['name', 'opened']);
  });

  it('says how each field is served, for a level that carries every field and for one that lists them', () => {
    const every = structure(declaration({ root: { name: 'Park Offer', version: 1 } }), [OFFER]);
    expect(every?.fields.map(({ name, json }) => [name, json])).toEqual([
      ['park_code', null],
      ['offer_price', 'string'],
      ['discount_percent', 'number'],
    ]);
    const listed = structure(declaration({ root: { name: 'Park Offer', version: 1 }, fields: [carried('discount_percent', { as: 'percent' }), carried('offer_price'), carried('park_code')] }), [OFFER]);
    expect(listed?.fields.map(({ name, json }) => [name, json])).toEqual([
      ['percent', 'number'],
      ['offer_price', 'string'],
      ['park_code', null],
    ]);
  });

  it('does not say how a field is served when its entity does not', () => {
    const silent = entity({ name: 'Park Offer', fields: [field('park_code', 'TEXT', { key: true }), field('offer_price', 'NUMERIC(10,2)', { nullable: true })] });
    const every = structure(declaration({ root: { name: 'Park Offer', version: 1 } }), [silent]);
    expect(every?.fields.map(({ name, json }) => [name, json])).toEqual([
      ['park_code', undefined],
      ['offer_price', undefined],
    ]);
    const listed = structure(declaration({ root: { name: 'Park Offer', version: 1 }, fields: [carried('offer_price')] }), [silent]);
    expect(listed?.fields.map(({ name, json }) => [name, json])).toEqual([['offer_price', undefined]]);
  });

  it('carries a listed field whose entity was not loaded without a type', () => {
    const root = structure(declaration({ fields: [carried('code')] }), []);
    expect(root).toMatchObject({ fields: [{ name: 'code', type: '', key: false, nullable: false }], checks: 0 });
  });
});

describe('ordered', () => {
  it('names each field with its direction and where its nulls sort, which is where PostgreSQL puts them when the order does not say', () => {
    expect(ordered([by('name')])).toEqual(['name (asc, nulls last)']);
    expect(ordered([by('beach_code'), by('name', { direction: 'DESC' })])).toEqual(['beach_code (asc, nulls last)', 'name (desc, nulls first)']);
    expect(ordered([by('start', { direction: 'DESC', nulls: 'LAST' }), by('end', { nulls: 'FIRST' })])).toEqual(['start (desc, nulls last)', 'end (asc, nulls first)']);
  });

  it('names nothing when no order is declared', () => {
    expect(ordered([])).toEqual([]);
  });
});
