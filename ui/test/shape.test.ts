import { describe, expect, it } from 'vitest';

import { inferShape, read, rowsOf, shapeOf } from '../src/shape';
import { type Level, structure } from '../src/structure';
import { entity, field } from './fixtures';
import { carried, declaration, lookup, nest } from './projectionFixtures';

const PARK = entity({ fields: [field('code', 'TEXT', { key: true }), field('name'), field('opened', 'DATE', { nullable: true, since: 5 })] });
const SEASON = entity({ name: 'Season', fields: [field('park_code', 'TEXT', { key: true }), field('start', 'DATE')] });
const OWNER = entity({ name: 'Owner', fields: [field('code', 'TEXT', { key: true }), field('name')] });
const MANAGER = entity({ name: 'Manager', fields: [field('code', 'TEXT', { key: true }), field('name'), field('phone')] });

function level(overrides: Parameters<typeof declaration>[0]) {
  return structure(declaration(overrides), [PARK, SEASON, OWNER, MANAGER]) as Level;
}

describe('shape', () => {
  it("has a column for each field, then each lookup's fields under the lookup's name, and a nest for each nest", () => {
    const shape = shapeOf(level({ nests: [nest('seasons', 'Season', { park_code: 'code' }), lookup('owner', 'Owner', { code: 'owner_code' })] }), 9);
    expect(shape.columns).toEqual([
      { label: 'code', path: ['code'], type: 'TEXT' },
      { label: 'name', path: ['name'], type: 'TEXT' },
      { label: 'opened', path: ['opened'], type: 'DATE' },
      { label: 'owner.name', path: ['owner', 'name'], type: 'TEXT' },
    ]);
    expect(shape.nests).toEqual([{ name: 'seasons', path: ['seasons'], shape: { columns: [{ label: 'start', path: ['start'], type: 'DATE' }], nests: [] } }]);
  });

  it("names a lookup's fields after the lookup when the level has no fields of its own", () => {
    const shape = shapeOf(level({ fields: [], nests: [lookup('owner', 'Owner', { code: 'owner_code' })] }), 9);
    expect(shape.columns.map(({ label, path }) => [label, path])).toEqual([['owner.name', ['owner', 'name']]]);
  });

  it('names the fields and nests beneath a lookup by their whole path', () => {
    const owner = lookup('owner', 'Owner', { code: 'owner_code' }, { nests: [nest('seasons', 'Season', { park_code: 'code' }), lookup('manager', 'Manager', { code: 'code' })] });
    const shape = shapeOf(level({ fields: [], nests: [owner] }), 9);
    expect(shape.columns.map(({ label }) => label)).toEqual(['owner.name', 'owner.manager.name', 'owner.manager.phone']);
    expect(shape.nests.map(({ name, path }) => [name, path])).toEqual([['owner.seasons', ['owner', 'seasons']]]);
  });

  it('leaves out what was added after the change set', () => {
    const altered = level({ fields: [carried('code'), carried('name', { since: 7 })], nests: [nest('seasons', 'Season', { park_code: 'code' }, { since: 7 }), lookup('owner', 'Owner', { code: 'owner_code' }, { since: 8 })] });
    expect(shapeOf(altered, 6)).toEqual({ columns: [{ label: 'code', path: ['code'], type: 'TEXT' }], nests: [] });
    expect(shapeOf(altered, 7).columns.map(({ label }) => label)).toEqual(['code', 'name']);
    expect(shapeOf(altered, 7).nests.map(({ name }) => name)).toEqual(['seasons']);
    expect(shapeOf(altered, 8).columns.map(({ label }) => label)).toEqual(['code', 'name', 'owner.name']);
    expect(shapeOf(level({}), 4).columns.map(({ label }) => label)).toEqual(['code', 'name']);
  });

  it('infers a flat shape from the rows of a custom SQL projection', () => {
    expect(
      inferShape([
        { code: 'DC', parks: 3 },
        { code: 'PV', note: 'late' },
      ]),
    ).toEqual({
      columns: [
        { label: 'code', path: ['code'], type: '' },
        { label: 'parks', path: ['parks'], type: '' },
        { label: 'note', path: ['note'], type: '' },
      ],
      nests: [],
    });
    expect(inferShape([])).toEqual({ columns: [], nests: [] });
  });

  it('reads a value along a path, which is undefined beneath a lookup with no record', () => {
    expect(read({ owner: { name: 'Ann' } }, ['owner', 'name'])).toBe('Ann');
    expect(read({ owner: null }, ['owner', 'name'])).toBeUndefined();
    expect(read({}, ['owner', 'name'])).toBeUndefined();
  });

  it('takes the rows of a nest, which are none when the document does not carry it', () => {
    expect(rowsOf([{ start: '2020-03-01' }])).toEqual([{ start: '2020-03-01' }]);
    expect(rowsOf(undefined)).toEqual([]);
    expect(rowsOf(null)).toEqual([]);
  });
});
