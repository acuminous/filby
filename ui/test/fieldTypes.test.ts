import { describe, expect, it } from 'vitest';

import { REFUSED_TYPES, isRefused, isTextType, kindOf, listable, readType } from '../lib/field-types.js';

const kind = (type: string) => kindOf(readType(type).name);

describe('readType', () => {
  it.each([
    ['TEXT', 'text', 0],
    ['  Character   Varying (20) ', 'character varying', 0],
    ['varchar(20)', 'varchar', 0],
    ['NUMERIC(10, 2)', 'numeric', 0],
    ['TIMESTAMP(3) WITH TIME ZONE', 'timestamp with time zone', 0],
    ['time (3) without time zone', 'time without time zone', 0],
    ['timestamptz(3)', 'timestamptz', 0],
    ['pg_catalog.int4', 'int4', 0],
    ['PG_CATALOG . uuid', 'uuid', 0],
    ['public.postcode', 'public.postcode', 0],
    ['Grade', 'grade', 0],
    ['TEXT[]', 'text', 1],
    ['text [ ]', 'text', 1],
    ['INTEGER[3]', 'integer', 1],
    ['integer ARRAY', 'integer', 1],
    ['integer ARRAY[3]', 'integer', 1],
    ['NUMERIC(10,2)[]', 'numeric', 1],
    ['bit varying(8)[]', 'bit varying', 1],
    ['TEXT[][]', 'text', 2],
    ['INTEGER[3][3]', 'integer', 2],
    ['grade[] []', 'grade', 2],
  ])('reads %s as %s with %i dimensions', (type, name, dimensions) => {
    expect(readType(type)).toEqual({ name, dimensions });
  });
});

describe('the types the Workbook handles', () => {
  it.each([
    'text',
    'TEXT',
    'character varying',
    'character varying(20)',
    'CHARACTER VARYING (20)',
    'varchar',
    'varchar(20)',
    'VARCHAR(20)',
    'character',
    'character(3)',
    'char',
    'char(1)',
    'CHAR(3)',
    'bpchar',
    'name',
    'uuid',
    'UUID',
    'pg_catalog.uuid',
    'date',
    'DATE',
    'time',
    'time(3)',
    'time without time zone',
    'TIME(3) WITHOUT TIME ZONE',
    'timestamp',
    'timestamp(3)',
    'timestamp without time zone',
    'TIMESTAMP(3) WITHOUT TIME ZONE',
    'timestamp with time zone',
    'TIMESTAMP(3) WITH TIME ZONE',
    'timestamptz',
    'TIMESTAMPTZ(3)',
    'inet',
    'cidr',
    'macaddr',
    'macaddr8',
    'int4range',
    'int8range',
    'numrange',
    'tsrange',
    'daterange',
    'xml',
    'bit',
    'bit(8)',
    'bit varying',
    'BIT VARYING(8)',
    'varbit',
    'varbit(8)',
    'line',
    'lseg',
    'box',
    'path',
    'polygon',
    'tsvector',
    'tsquery',
  ])('edits %s as text', (type) => {
    expect(kind(type)).toBe('text');
  });

  it.each(['smallint', 'int2', 'integer', 'INTEGER', 'int', 'int4', 'pg_catalog.int4', 'bigint', 'int8', 'numeric', 'NUMERIC(10,2)', 'numeric(10)', 'decimal', 'decimal(10,2)', 'dec', 'dec(10,2)', 'real', 'float4', 'double precision', 'DOUBLE  PRECISION', 'float8', 'float', 'float(24)', 'oid'])('edits %s as a number', (type) => {
    expect(kind(type)).toBe('number');
  });

  it.each(['boolean', 'BOOLEAN', 'bool'])('edits %s as a boolean', (type) => {
    expect(kind(type)).toBe('boolean');
  });

  it.each(['json', 'JSON', 'jsonb', 'JSONB'])('edits %s as JSON', (type) => {
    expect(kind(type)).toBe('json');
  });

  it.each(['money', 'tstzrange', 'citext', 'postcode', 'public.postcode', 'grade', 'interval_kind', 'pointer', 'integers', 'serial', 'bigserial', 'regclass', 'pg_lsn', 'int4multirange', 'hstore', 'geometry(Point,4326)', 'ltree', 'time with time zone', 'timetz', 'bytea', 'interval', 'point', 'circle', 'text varying', ''])('does not have %s', (type) => {
    expect(kind(type)).toBeUndefined();
  });

  it('opens a list of each, except of BOX', () => {
    expect(['text', 'uuid', 'integer', 'boolean', 'jsonb', 'xml', 'polygon', 'tsvector', 'int4range'].filter((name) => !listable(name))).toEqual([]);
    expect(listable('box')).toBe(false);
  });
});

describe('the types the Workbook refuses for a reason', () => {
  it.each(['time with time zone', 'TIME(3) WITH TIME ZONE', 'timetz', 'TIMETZ(3)', 'pg_catalog.timetz', 'bytea', 'BYTEA', 'interval', 'INTERVAL(3)', 'INTERVAL YEAR TO MONTH', 'interval day to second(3)', 'point', 'POINT', 'circle'])('refuses %s', (type) => {
    expect(isRefused(readType(type).name)).toBe(true);
  });

  it.each(['time', 'timestamp with time zone', 'interval_kind', 'pointer', 'points', 'citext', 'money'])('does not refuse %s', (type) => {
    expect(isRefused(readType(type).name)).toBe(false);
  });

  it('lists them', () => {
    expect(REFUSED_TYPES).toEqual(['time with time zone', 'timetz', 'bytea', 'interval', 'point', 'circle']);
  });
});

describe('isTextType', () => {
  it.each(['TIME WITH TIME ZONE', 'timetz', 'BYTEA', 'Interval', 'INTERVAL YEAR TO MONTH', 'point', 'CIRCLE', 'citext[]', 'postcode ARRAY', ' ', ''])('is not %j', (type) => {
    expect(isTextType(type)).toBe(false);
  });

  it.each(['citext', 'MONEY', 'public.postcode', 'geometry(Point,4326)', 'tstzrange', 'integer'])('is %j', (type) => {
    expect(isTextType(type)).toBe(true);
  });
});
