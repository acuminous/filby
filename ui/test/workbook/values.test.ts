import { describe, expect, it } from 'vitest';

import { choicesFor, columnsOf, compareCells, failureOf, formatJson, normalise, same, spelled, toCell, completed } from '../../src/workbook/values';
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

  it('gives an enum field its list of values', () => {
    expect([...(column(GRADE).allowed ?? [])]).toEqual(['A', 'B', 'C']);
    expect(column(NAME).allowed).toBeNull();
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

  it('holds an array as a list separated by commas', () => {
    expect(toCell(column(TAGS), ['sea', 'cliff'])).toBe('sea, cliff');
    expect(toCell(column(TAGS), [])).toBeNull();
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

  it('tidies a list', () => {
    expect(normalise(column(TAGS), 'sea,cliff ,, sand')).toBe('sea, cliff, sand');
    expect(normalise(column(TAGS), ' , ')).toBeNull();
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

  it('compares booleans by the spellings PostgreSQL reads', () => {
    expect(same(column(OPEN), 'true', 'T')).toBe(true);
    expect(same(column(OPEN), 'false', 'no')).toBe(true);
    expect(same(column(OPEN), 'true', 'false')).toBe(false);
    expect(same(column(OPEN), 'true', 'maybe')).toBe(false);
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
    expect(failureOf(grades, 'A, C')).toBeUndefined();
    expect(failureOf(grades, 'A, D')?.message).toBe('"D" is not one of A, B, C');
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

  it('narrow by the last item of a list', () => {
    expect(choicesFor(surfaces, 'Sand, sh')).toEqual({ options: ['Shingle'], picked: 0 });
    expect(choicesFor(surfaces, 'Sand, ')).toEqual({ options: ['Sand', 'Shingle', 'Rock'], picked: -1 });
    expect(choicesFor(surfaces, 's')).toEqual({ options: ['Sand', 'Shingle'], picked: 0 });
  });
});

describe('choosing an offered value', () => {
  const surfaces = columnsOf({ fields: [{ name: 'Surfaces', type: 'surface[]', key: false, nullable: true, since: null }] }, [{ name: 'surface', values: ['Sand', 'Shingle', 'Rock'].map((value) => ({ value, since: null })) }])[0] as (typeof columns)[number];

  it('replaces the whole text of a single value', () => {
    expect(completed(column(GRADE), 'b', 'B')).toBe('B');
  });

  it('replaces the last item of a list and keeps the others', () => {
    expect(completed(surfaces, 'Sand, sh', 'Shingle')).toBe('Sand, Shingle');
    expect(completed(surfaces, 'ro', 'Rock')).toBe('Rock');
    expect(completed(surfaces, 'Sand,', 'Rock')).toBe('Sand, Rock');
  });
});

describe('the spelling of a typed enum value', () => {
  const surfaces = columnsOf({ fields: [{ name: 'Surfaces', type: 'surface[]', key: false, nullable: true, since: null }] }, [{ name: 'surface', values: ['Sand', 'Shingle', 'Rock'].map((value) => ({ value, since: null })) }])[0] as (typeof columns)[number];

  it('is the declared one when the text differs only in case or in the spaces around it', () => {
    expect(spelled(column(GRADE), 'b')).toBe('B');
    expect(spelled(column(GRADE), ' c ')).toBe('C');
    expect(spelled(surfaces, 'sand,ROCK')).toBe('Sand, Rock');
  });

  it('is the text as typed when it is no value of the enum, or the field is not an enum', () => {
    expect(spelled(column(GRADE), 'D')).toBe('D');
    expect(spelled(surfaces, 'sand, mud')).toBe('Sand, mud');
    expect(spelled(column(NAME), 'devon cliffs')).toBe('devon cliffs');
    expect(spelled(column(GRADE), '')).toBe('');
  });
});
