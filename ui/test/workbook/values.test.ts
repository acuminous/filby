import { describe, expect, it } from 'vitest';

import { choicesFor, columnsOf, compareCells, failureOf, formatJson, formatList, normalise, parseList, readList, same, shownList, spelled, toCell, unhandledFields } from '../../src/workbook/values';
import { DETAILS, ENUMS, FIELDS, GRADE, NAME, OPEN, PRICE, TAGS } from './fixtures';

const columns = columnsOf({ fields: FIELDS }, ENUMS);
const column = (index: number) => {
  const found = columns[index];
  if (!found) throw new Error(`No column ${index}`);
  return found;
};

describe('columnsOf', () => {
  it('puts the key columns first and keeps the declared order otherwise', () => {
    expect(columns.map(({ name }) => name)).toEqual(['Code', 'Season', 'Name', 'Grade', 'Price', 'Open', 'Details', 'Tags']);
  });

  it('reads a list, its kind and its time zone from every spelling of a type', () => {
    const read = (type: string) => {
      const [{ kind, list, zoned } = {}] = columnsOf({ fields: [{ name: 'Value', type, key: false, nullable: true, since: null }] }, ENUMS);
      return { kind, list, zoned };
    };
    expect(read('INTEGER ARRAY')).toEqual({ kind: 'number', list: true, zoned: false });
    expect(read('integer[3]')).toEqual({ kind: 'number', list: true, zoned: false });
    expect(read('pg_catalog.int4')).toEqual({ kind: 'number', list: false, zoned: false });
    expect(read('dec(10,2)')).toEqual({ kind: 'number', list: false, zoned: false });
    expect(read('Bool')).toEqual({ kind: 'boolean', list: false, zoned: false });
    expect(read('pg_catalog.jsonb []')).toEqual({ kind: 'json', list: true, zoned: false });
    expect(read('timestamptz(3) ARRAY')).toEqual({ kind: 'text', list: true, zoned: true });
    expect(read('TIMESTAMP (3) WITH TIME ZONE')).toEqual({ kind: 'text', list: false, zoned: true });
    expect(read('citext[]')).toEqual({ kind: 'text', list: true, zoned: false });
    expect(read('numeric_code')).toEqual({ kind: 'text', list: false, zoned: false });
  });

  it('gives a list of an enum its values', () => {
    const [grades] = columnsOf({ fields: [{ name: 'Grades', type: 'grade ARRAY', key: false, nullable: true, since: null }] }, ENUMS);
    expect([...(grades?.allowed ?? [])]).toEqual(['A', 'B', 'C']);
  });

  it('gives an enum field its list of values', () => {
    expect([...(column(GRADE).allowed ?? [])]).toEqual(['A', 'B', 'C']);
    expect(column(NAME).allowed).toBeNull();
  });
});

describe('unhandledFields', () => {
  const fieldsOf = (types: string[]) => ({ fields: types.map((type, index) => ({ name: `field ${index}`, type, key: false, nullable: true, since: null })) });
  const unhandled = (...types: string[]) => unhandledFields(fieldsOf(types), ENUMS).map(({ type }) => type);
  const unhandledWith = (textTypes: string[], ...types: string[]) => unhandledFields(fieldsOf(types), ENUMS, textTypes).map(({ type }) => type);

  it.each(['TIME WITH TIME ZONE', 'time  with time zone', 'TIMETZ', 'TIME(3) WITH TIME ZONE', 'timetz(3)', 'pg_catalog.timetz', 'TIMETZ[]', 'TIME WITH TIME ZONE[]', 'TIMETZ ARRAY'])('names a field that is a time of day with a time zone: %s', (type) => {
    expect(unhandled(type)).toEqual([type]);
  });

  it.each(['BYTEA', 'bytea[]', 'INTERVAL', 'interval(3)', 'INTERVAL YEAR TO MONTH', 'INTERVAL DAY TO SECOND(3)', 'INTERVAL[]', 'POINT', 'point[]', 'CIRCLE', 'pg_catalog.interval'])('names a field whose value is not served as PostgreSQL writes it: %s', (type) => {
    expect(unhandled(type)).toEqual([type]);
  });

  it.each(['TEXT[][]', 'INTEGER[3][3]', 'grade[] []'])('names a field that is an array of arrays: %s', (type) => {
    expect(unhandled(type)).toEqual([type]);
  });

  it('names every such field of an entity, in the declared order', () => {
    expect(unhandledFields({ fields: [{ name: 'code', type: 'TEXT', key: true, nullable: false, since: null }, { name: 'daily', type: 'TIMETZ', key: false, nullable: true, since: null }, { name: 'photo', type: 'BYTEA', key: false, nullable: true, since: null }] }, ENUMS).map(({ name }) => name)).toEqual(['daily', 'photo']);
  });

  it('names no field of the types the Workbook edits', () => {
    expect(unhandled('TEXT', 'TEXT[]', 'INTEGER', 'INTEGER ARRAY', 'NUMERIC(10,2)', 'BOOLEAN', 'JSONB', 'JSONB[]', 'DATE', 'TIME', 'TIME(3) WITHOUT TIME ZONE', 'TIMESTAMP', 'TIMESTAMP WITH TIME ZONE', 'TIMESTAMPTZ[]', 'grade', 'grade[]', 'UUID', 'uuid[]', 'pg_catalog.uuid', 'INET', 'DATERANGE', 'XML', 'BIT(8)', 'POLYGON[]', 'BOX')).toEqual([]);
  });

  it.each(['MONEY', 'TSTZRANGE', 'citext', 'citext[]', 'postcode', 'public.postcode', 'interval_kind', 'pointer', 'surface', 'surface[]', 'SERIAL', 'geometry(Point,4326)', 'BOX[]'])('names a field of a type the Workbook does not have: %s', (type) => {
    expect(unhandled(type)).toEqual([type]);
  });

  it.each(['citext', 'CITEXT', 'Citext[]', 'citext ARRAY', 'pg_catalog.citext', 'citext(3)'])('names no field of a type the settings give as text: %s', (type) => {
    expect(unhandledWith(['money', 'CIText'], type, 'MONEY')).toEqual([]);
  });

  it('reads the types the settings give as it reads the type of a field', () => {
    expect(unhandledWith([' Geometry (Point, 4326) ', 'public.postcode'], 'geometry', 'GEOMETRY(Polygon,27700)[]', 'PUBLIC.POSTCODE', 'postcode')).toEqual(['postcode']);
  });

  it('names a field of a type the settings give when it is an array of arrays, or of a type the Workbook refuses', () => {
    expect(unhandledWith(['citext', 'bytea', 'timetz', 'interval', 'point', 'circle'], 'citext[][]', 'BYTEA', 'TIMETZ', 'INTERVAL DAY', 'POINT[]', 'CIRCLE')).toEqual(['citext[][]', 'BYTEA', 'TIMETZ', 'INTERVAL DAY', 'POINT[]', 'CIRCLE']);
  });
});

describe('toCell', () => {
  it('reads NULL and an empty string as blank', () => {
    expect(toCell(column(NAME), null)).toBeNull();
    expect(toCell(column(NAME), undefined)).toBeNull();
    expect(toCell(column(NAME), '')).toBeNull();
  });

  it('holds numbers and booleans as text', () => {
    expect(toCell(column(PRICE), 10.5)).toBe('10.5');
    expect(toCell(column(PRICE), '10.50')).toBe('10.50');
    expect(toCell(column(OPEN), false)).toBe('false');
  });

  it('holds a JSON value on one line', () => {
    expect(toCell(column(DETAILS), { pool: true, sizes: [1, 2] })).toBe('{"pool":true,"sizes":[1,2]}');
    expect(toCell(column(DETAILS), 'text')).toBe('"text"');
  });

  it('holds an array as PostgreSQL writes one, and an empty list apart from NULL', () => {
    expect(toCell(column(TAGS), ['sea', 'cliff'])).toBe('{sea,cliff}');
    expect(toCell(column(TAGS), ['sea view', 'a,b', '', null, 'null', 7, true])).toBe('{"sea view","a,b","",NULL,"null",7,true}');
    expect(toCell(column(TAGS), [])).toBe('{}');
    expect(toCell(column(TAGS), null)).toBeNull();
  });

  it('reads a list that is served as PostgreSQL writes it', () => {
    expect(toCell(column(TAGS), '{Devon,"Primrose Valley",NULL,"a \\"b\\" c"}')).toBe('{Devon,"Primrose Valley",NULL,"a \\"b\\" c"}');
    expect(toCell(column(TAGS), '{"[1,5)",empty}')).toBe('{"[1,5)",empty}');
    expect(toCell(column(TAGS), '{}')).toBe('{}');
    expect(toCell(column(TAGS), 'Devon')).toBe('{Devon}');
  });

  it('holds each item of a list of JSON values as JSON, so that a string keeps its quotes', () => {
    const [facts] = columnsOf({ fields: [{ name: 'Facts', type: 'JSONB[]', key: false, nullable: true, since: null }] }, ENUMS);
    if (!facts) throw new Error('No column');
    expect(toCell(facts, [{ a: 1 }, 2, 'three', true, null])).toBe('{"{\\"a\\":1}",2,"\\"three\\"",true,NULL}');
    expect(failureOf(facts, toCell(facts, [{ a: 1 }, 2, 'three', true, null]))).toBeUndefined();
  });
});

describe('normalise', () => {
  it('turns an empty value into NULL', () => {
    expect(normalise(column(NAME), '')).toBeNull();
    expect(normalise(column(NAME), null)).toBeNull();
  });

  it('puts valid JSON on one line and leaves invalid JSON as it was typed', () => {
    expect(normalise(column(DETAILS), '{\n  "pool": true,\n  "pitches": 3\n}')).toBe('{"pool":true,"pitches":3}');
    expect(normalise(column(DETAILS), '{ pool }')).toBe('{ pool }');
  });

  it('writes a list as PostgreSQL would, whatever its spacing and quoting', () => {
    expect(normalise(column(TAGS), '{ sea , "cliff" , "a,b" }')).toBe('{sea,cliff,"a,b"}');
    expect(normalise(column(TAGS), '{}')).toBe('{}');
    expect(normalise(column(TAGS), '{ }')).toBe('{}');
    expect(normalise(column(TAGS), '')).toBeNull();
  });

  it('reads text that is not written as an array as a list of one value', () => {
    expect(normalise(column(TAGS), 'sea')).toBe('{sea}');
    expect(normalise(column(TAGS), 'sea, cliff')).toBe('{"sea, cliff"}');
    expect(normalise(column(TAGS), '{sea')).toBe('{"{sea"}');
    expect(normalise(column(TAGS), ' , ')).toBe('{" , "}');
  });

  it('leaves other text alone', () => {
    expect(normalise(column(NAME), ' Devon ')).toBe(' Devon ');
  });
});

describe('same', () => {
  it('compares text exactly', () => {
    expect(same(column(NAME), 'Devon', 'Devon')).toBe(true);
    expect(same(column(NAME), 'Devon', 'devon')).toBe(false);
    expect(same(column(NAME), null, null)).toBe(true);
    expect(same(column(NAME), null, 'Devon')).toBe(false);
  });

  it('compares JSON values whatever the order of their keys or their spacing', () => {
    expect(same(column(DETAILS), '{"pool":true,"sizes":[{"a":1,"b":2}]}', '{ "sizes": [ { "b": 2, "a": 1 } ], "pool": true }')).toBe(true);
    expect(same(column(DETAILS), '{"sizes":[1,2]}', '{"sizes":[2,1]}')).toBe(false);
    expect(same(column(DETAILS), '{"pool":true}', '{ pool }')).toBe(false);
  });

  it('compares numbers by value without losing digits', () => {
    expect(same(column(PRICE), '10.50', '10.5')).toBe(true);
    expect(same(column(PRICE), '010', '+10.00')).toBe(true);
    expect(same(column(PRICE), '-0', '0')).toBe(true);
    expect(same(column(PRICE), '10.5', '10.6')).toBe(false);
    expect(same(column(PRICE), '12345678901234567890.1', '12345678901234567890.2')).toBe(false);
    expect(same(column(PRICE), 'ten', 'ten')).toBe(true);
    expect(same(column(PRICE), 'ten', '10')).toBe(false);
  });

  it('compares lists by their values in order', () => {
    const [prices] = columnsOf({ fields: [{ name: 'Prices', type: 'NUMERIC[]', key: false, nullable: true, since: null }] }, ENUMS);
    if (!prices) throw new Error('No column');
    expect(same(column(TAGS), '{sea,cliff}', '{sea,cliff}')).toBe(true);
    expect(same(column(TAGS), '{sea,cliff}', '{cliff,sea}')).toBe(false);
    expect(same(column(TAGS), '{}', null)).toBe(false);
    expect(same(column(TAGS), '{1.0}', '{1}')).toBe(false);
    expect(same(prices, '{1.0,2}', '{1,2.00}')).toBe(true);
    expect(same(prices, '{1,NULL}', '{1,NULL}')).toBe(true);
    expect(same(prices, '{1,2}', '{2,1}')).toBe(false);
  });

  it('compares booleans by the spellings PostgreSQL reads', () => {
    expect(same(column(OPEN), 'true', 'T')).toBe(true);
    expect(same(column(OPEN), 'false', 'no')).toBe(true);
    expect(same(column(OPEN), 'true', 'false')).toBe(false);
    expect(same(column(OPEN), 'true', 'maybe')).toBe(false);
  });
});

describe('a list', () => {
  const VALUES = [['sea', 'cliff'], ['a,b', 'say "hi"', ' padded ', 'back\\slash', '{curly}', 'two\nlines', 'tab\there'], ['', null, 'NULL', 'null', 'Null'], [], [''], [null], ['a', 'a']];

  it.each(VALUES)('is read back as it was written: %j', (...items) => {
    expect(parseList(formatList(items))).toEqual(items);
  });

  it.each([
    [['sea', 'cliff'], '{sea,cliff}'],
    [['a,b', 'c'], '{"a,b",c}'],
    [['say "hi"', 'back\\slash'], '{"say \\"hi\\"","back\\\\slash"}'],
    [['sea view', '{x}'], '{"sea view","{x}"}'],
    [['', null, 'NULL', 'null'], '{"",NULL,"NULL","null"}'],
    [[], '{}'],
  ])('is written as PostgreSQL writes an array: %j', (items, written) => {
    expect(formatList(items)).toBe(written);
  });

  it.each([
    ['{a,b}', ['a', 'b']],
    [' { a , b c } ', ['a', 'b c']],
    ['{"a" , "b"}', ['a', 'b']],
    ['{a\\,b,c}', ['a,b', 'c']],
    ['{null,Null,"null"}', [null, null, 'null']],
    ['{}', []],
  ])('is read from any spelling PostgreSQL reads: %j', (text, items) => {
    expect(parseList(text)).toEqual(items);
  });

  it.each(['', 'a', 'a,b', '{a', 'a}', '{a,}', '{,a}', '{a,,b}', '{"a}', '{"a"b}', '{a"b}', '{{a},{b}}', '{a}}', '{a\\}'])('is not read from %j', (text) => {
    expect(parseList(text)).toBeUndefined();
    expect(readList(text)).toEqual([text]);
  });

  it('is shown on one line, with NULL and an empty value marked', () => {
    expect(shownList('{sea,"a,b","",NULL}')).toBe('sea · a,b · "" · NULL');
    expect(shownList('{}')).toBe('');
  });
});

describe('failureOf', () => {
  it('passes NULL and a listed enum value', () => {
    expect(failureOf(column(GRADE), null)).toBeUndefined();
    expect(failureOf(column(GRADE), 'B')).toBeUndefined();
  });

  it('fails a value outside the list of the enum', () => {
    expect(failureOf(column(GRADE), 'b')).toEqual({ kind: 'enum', message: '"b" is not one of A, B, C' });
  });

  it('fails text that is not valid JSON, with the message of the parser', () => {
    const failure = failureOf(column(DETAILS), '{ pool }');
    expect(failure?.kind).toBe('json');
    expect(failure?.message).toBe(jsonError('{ pool }'));
    expect(failureOf(column(DETAILS), '{"pool":true}')).toBeUndefined();
  });

  it('tests each item of a list of an enum', () => {
    const [grades] = columnsOf({ fields: [{ name: 'Grades', type: 'grade[]', key: false, nullable: true, since: null }] }, ENUMS);
    if (!grades) throw new Error('No column');
    expect(failureOf(grades, '{A,C}')).toBeUndefined();
    expect(failureOf(grades, '{A,A,NULL}')).toBeUndefined();
    expect(failureOf(grades, '{}')).toBeUndefined();
    expect(failureOf(grades, '{A,D}')?.message).toBe('"D" is not one of A, B, C');
    expect(failureOf(grades, '{"A, C"}')?.message).toBe('"A, C" is not one of A, B, C');
    expect(failureOf(grades, '{""}')?.message).toBe('"" is not one of A, B, C');
  });

  it('tests each item of a list of JSON values', () => {
    const [facts] = columnsOf({ fields: [{ name: 'Facts', type: 'JSONB[]', key: false, nullable: true, since: null }] }, ENUMS);
    if (!facts) throw new Error('No column');
    expect(failureOf(facts, '{"{\\"a\\":1}",NULL,2}')).toBeUndefined();
    expect(failureOf(facts, '{1,"{ a }"}')?.kind).toBe('json');
  });
});

describe('formatJson', () => {
  it('spreads a JSON value over several lines for the larger box', () => {
    expect(formatJson('{"pool":true}')).toBe('{\n  "pool": true\n}');
    expect(formatJson('{ pool }')).toBe('{ pool }');
  });
});

describe('compareCells', () => {
  it('orders numbers as numbers and text by character', () => {
    expect(compareCells(column(PRICE), '9', '10')).toBeLessThan(0);
    expect(compareCells(column(NAME), '9', '10')).toBeGreaterThan(0);
    expect(compareCells(column(NAME), 'a', 'a')).toBe(0);
  });
});

function jsonError(text: string) {
  try {
    JSON.parse(text);
  } catch (err) {
    return (err as Error).message;
  }
  return undefined;
}

describe('the values an enum cell offers', () => {
  const regions = columnsOf({ fields: [{ name: 'Region', type: 'region', key: false, nullable: true, since: null }] }, [{ name: 'region', values: ['North East', 'North West', 'South West', 'Wales'].map((value) => ({ value, since: null })) }])[0] as (typeof columns)[number];
  const surfaces = columnsOf({ fields: [{ name: 'Surfaces', type: 'surface[]', key: false, nullable: true, since: null }] }, [{ name: 'surface', values: ['Sand', 'Shingle', 'Rock'].map((value) => ({ value, since: null })) }])[0] as (typeof columns)[number];

  it('are none for a field that is not an enum', () => {
    expect(choicesFor(column(NAME), 'Devon')).toBeUndefined();
    expect(choicesFor(column(TAGS), 'sea')).toBeUndefined();
  });

  it('are every value, with none picked, before anything is typed', () => {
    expect(choicesFor(regions, '')).toEqual({ options: ['North East', 'North West', 'South West', 'Wales'], picked: -1 });
  });

  it('narrow to the values that start with the text, whatever its case, and pick the first', () => {
    expect(choicesFor(regions, 'no')).toEqual({ options: ['North East', 'North West'], picked: 0 });
    expect(choicesFor(regions, 'North W')).toEqual({ options: ['North West'], picked: 0 });
  });

  it('are every value, with the typed one picked, once the text is one of them', () => {
    expect(choicesFor(regions, 'south west')).toEqual({ options: ['North East', 'North West', 'South West', 'Wales'], picked: 2 });
    expect(choicesFor(column(GRADE), 'B')).toEqual({ options: ['A', 'B', 'C'], picked: 1 });
  });

  it('are every value, with none picked, when the text starts none of them', () => {
    expect(choicesFor(regions, 'Cornwall')).toEqual({ options: ['North East', 'North West', 'South West', 'Wales'], picked: -1 });
  });

  it('are none for a list of an enum, whose box offers them', () => {
    expect(choicesFor(surfaces, 's')).toBeUndefined();
  });
});

describe('the spelling of a typed enum value', () => {
  const surfaces = columnsOf({ fields: [{ name: 'Surfaces', type: 'surface[]', key: false, nullable: true, since: null }] }, [{ name: 'surface', values: ['Sand', 'Shingle', 'Rock'].map((value) => ({ value, since: null })) }])[0] as (typeof columns)[number];

  it('is the declared one when the text differs only in case or in the spaces around it', () => {
    expect(spelled(column(GRADE), 'b')).toBe('B');
    expect(spelled(column(GRADE), ' c ')).toBe('C');
    expect(spelled(surfaces, '{sand,ROCK,NULL}')).toBe('{Sand,Rock,NULL}');
    expect(spelled(surfaces, 'sand')).toBe('{Sand}');
  });

  it('is the text as typed when it is no value of the enum, or the field is not an enum', () => {
    expect(spelled(column(GRADE), 'D')).toBe('D');
    expect(spelled(surfaces, '{sand,mud}')).toBe('{Sand,mud}');
    expect(spelled(surfaces, '')).toBe('');
    expect(spelled(column(NAME), 'devon cliffs')).toBe('devon cliffs');
    expect(spelled(column(GRADE), '')).toBe('');
  });
});
