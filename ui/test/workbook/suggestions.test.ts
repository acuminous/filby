import { describe, expect, it } from 'vitest';

import type { Document, EntityField } from '../../src/types';
import { Sheet } from '../../src/workbook/sheet';
import { suggestionsFor } from '../../src/workbook/suggestions';

const field = (name: string, type: string, key = false): EntityField => ({ name, type, key, nullable: !key, since: null });

const FIELDS = [field('Code', 'TEXT', true), field('Town', 'TEXT'), field('County', 'VARCHAR(40)'), field('Region', 'region'), field('Pitches', 'INTEGER'), field('Opened', 'DATE'), field('Details', 'JSONB'), field('Tags', 'TEXT[]'), field('Open', 'BOOLEAN')];
const ENUMS = [{ name: 'region', values: ['Wales', 'Scotland'].map((value) => ({ value, since: null })) }];
const [CODE, TOWN, COUNTY, REGION, PITCHES, OPENED, DETAILS, TAGS, OPEN] = [0, 1, 2, 3, 4, 5, 6, 7, 8] as const;

const PARKS: Document[] = [
  { Code: 'DC', Town: 'Exmouth', County: 'Devon', Region: 'Wales', Pitches: 12, Opened: '2020-01-01', Details: { pool: true }, Tags: ['sea'], Open: true },
  { Code: 'RP', Town: 'Poole', County: 'Dorset', Region: 'Wales', Pitches: 12, Opened: '2020-01-01', Details: { pool: true }, Tags: ['sea'], Open: true },
  { Code: 'GS', Town: 'Mablethorpe', County: 'Lincolnshire', Region: 'Scotland', Pitches: 14, Opened: '2021-01-01', Details: null, Tags: [], Open: false },
  { Code: 'RI', Town: 'Skegness', County: 'Lincolnshire', Region: 'Scotland', Pitches: 140, Opened: '2021-06-01', Details: null, Tags: [], Open: false },
  { Code: 'SS', Town: 'Great Yarmouth', County: 'Norfolk', Region: 'Scotland', Pitches: 1, Opened: null, Details: null, Tags: [], Open: null },
  { Code: 'PV', Town: 'Filey', County: 'North Yorkshire', Region: 'Scotland', Pitches: 1, Opened: null, Details: null, Tags: [], Open: null },
  { Code: 'HC', Town: 'Berwick-upon-Tweed', County: 'Northumberland', Region: 'Scotland', Pitches: 1, Opened: null, Details: null, Tags: [], Open: null },
  { Code: 'KP', Town: 'Tenby', County: null, Region: 'Wales', Pitches: 1, Opened: null, Details: null, Tags: [], Open: null },
];

function sheetOf(fields: EntityField[], records: Document[]) {
  const sheet = new Sheet({ entity: { fields }, enums: ENUMS });
  sheet.append(records);
  sheet.finish();
  return sheet;
}

const parks = () => sheetOf(FIELDS, PARKS);

function offered(sheet: Sheet, row: number, column: number, text: string) {
  return suggestionsFor(sheet, row, column)?.(text);
}

function towns(names: string[]) {
  return sheetOf(
    FIELDS,
    names.map((Town, index) => ({ Code: `T${index}`, Town })),
  );
}

describe('the values a cell suggests', () => {
  it('are the values of its column that start with what was typed, in alphabetical order', () => {
    expect(offered(parks(), 0, COUNTY, 'N')).toEqual({ options: ['Norfolk', 'North Yorkshire', 'Northumberland'], more: 0 });
  });

  it('narrow with each further key', () => {
    const sheet = parks();
    expect(offered(sheet, 0, COUNTY, 'No')?.options).toEqual(['Norfolk', 'North Yorkshire', 'Northumberland']);
    expect(offered(sheet, 0, COUNTY, 'Nort')?.options).toEqual(['North Yorkshire', 'Northumberland']);
    expect(offered(sheet, 0, COUNTY, 'Northu')?.options).toEqual(['Northumberland']);
  });

  it('widen again when a key is taken back', () => {
    const sheet = parks();
    expect(offered(sheet, 0, COUNTY, 'Northu')?.options).toEqual(['Northumberland']);
    expect(offered(sheet, 0, COUNTY, 'Nor')?.options).toEqual(['Norfolk', 'North Yorkshire', 'Northumberland']);
    expect(offered(sheet, 0, COUNTY, 'D')?.options).toEqual(['Dorset']);
  });

  it('match whatever the case of what was typed', () => {
    expect(offered(parks(), 0, COUNTY, 'nORF')?.options).toEqual(['Norfolk']);
  });

  it('are offered once each, however many rows hold them', () => {
    expect(offered(parks(), 0, COUNTY, 'L')).toEqual({ options: ['Lincolnshire'], more: 0 });
  });

  it('are none when nothing was typed', () => {
    expect(offered(parks(), 0, COUNTY, '')).toBeUndefined();
  });

  it('are none while the text is the value the cell holds, as it is when an edit begins with F2', () => {
    const sheet = towns(['Ayr', 'Ayrton', 'Ayr']);
    expect(offered(sheet, 0, TOWN, 'Ayr')).toBeUndefined();
    expect(offered(sheet, 0, TOWN, 'Ayrt')?.options).toEqual(['Ayrton']);
    expect(offered(sheet, 0, TOWN, 'Ay')?.options).toEqual(['Ayr', 'Ayrton']);
  });

  it('are none when no value starts with what was typed', () => {
    expect(offered(parks(), 0, COUNTY, 'Z')).toBeUndefined();
    expect(offered(parks(), 0, COUNTY, 'orfolk')).toBeUndefined();
  });

  it('leave out a value typed in full, and still offer the longer values that start with it', () => {
    const sheet = towns(['Ayr', 'Ayrton', 'Poole']);
    expect(offered(sheet, 2, TOWN, 'Ayr')?.options).toEqual(['Ayrton']);
    expect(offered(sheet, 2, TOWN, 'Ayrton')).toBeUndefined();
    expect(offered(sheet, 2, TOWN, 'ayr')?.options).toEqual(['Ayr', 'Ayrton']);
  });

  it('leave out the value the cell holds when no other row holds it', () => {
    const sheet = parks();
    expect(offered(sheet, 0, COUNTY, 'D')?.options).toEqual(['Dorset']);
    expect(offered(sheet, 1, COUNTY, 'D')?.options).toEqual(['Devon']);
  });

  it('keep the value the cell holds when another row holds it too', () => {
    expect(offered(parks(), 2, COUNTY, 'L')?.options).toEqual(['Lincolnshire']);
  });

  it('show five at most, and count the rest', () => {
    const sheet = towns(['Ash', 'Alder', 'Aspen', 'Apple', 'Acer', 'Almond', 'Abele', 'Birch']);
    expect(offered(sheet, 7, TOWN, 'a')).toEqual({ options: ['Abele', 'Acer', 'Alder', 'Almond', 'Apple'], more: 2 });
    expect(offered(sheet, 7, TOWN, 'as')).toEqual({ options: ['Ash', 'Aspen'], more: 0 });
  });

  it('do not count the value typed in full among the rest', () => {
    const sheet = towns(['A', 'Ash', 'Alder', 'Aspen', 'Apple', 'Acer', 'Birch']);
    expect(offered(sheet, 6, TOWN, 'A')).toEqual({ options: ['Acer', 'Alder', 'Apple', 'Ash', 'Aspen'], more: 0 });
  });

  it('put mixed case and accents where a reader of English expects them', () => {
    const mixed = towns(['Zennor', 'eton', 'Ely', 'Eton', 'elgin', 'Exeter 10', 'Exeter 9', 'x']);
    expect(offered(mixed, 7, TOWN, 'e')).toEqual({ options: ['elgin', 'Ely', 'eton', 'Eton', 'Exeter 10'], more: 1 });
    const accented = towns(['Crewe', 'Crête', 'Crêpe', 'Cree', 'x']);
    expect(offered(accented, 4, TOWN, 'cr')?.options).toEqual(['Cree', 'Crêpe', 'Crête', 'Crewe']);
  });

  it('come from rows she has added and values she has typed', () => {
    const sheet = parks();
    const [row] = sheet.addRows(0).added;
    sheet.edit([
      { row: row as number, column: COUNTY, value: 'Nottinghamshire' },
      { row: 4, column: COUNTY, value: 'Northamptonshire' },
    ]);
    expect(offered(sheet, 0, COUNTY, 'N')?.options).toEqual(['North Yorkshire', 'Northamptonshire', 'Northumberland', 'Nottinghamshire']);
  });

  it('follow the sheet as it changes', () => {
    const sheet = parks();
    expect(offered(sheet, 0, COUNTY, 'N')?.options).toEqual(['Norfolk', 'North Yorkshire', 'Northumberland']);
    sheet.edit([{ row: 4, column: COUNTY, value: 'Suffolk' }]);
    expect(offered(sheet, 0, COUNTY, 'N')?.options).toEqual(['North Yorkshire', 'Northumberland']);
    sheet.undo();
    expect(offered(sheet, 0, COUNTY, 'N')?.options).toEqual(['Norfolk', 'North Yorkshire', 'Northumberland']);
  });

  it('include the values of rows she has deleted', () => {
    const sheet = parks();
    sheet.deleteRows([4]);
    expect(offered(sheet, 0, COUNTY, 'Norf')?.options).toEqual(['Norfolk']);
  });

  it('never come from another column', () => {
    expect(offered(parks(), 0, TOWN, 'D')).toBeUndefined();
    expect(offered(parks(), 0, COUNTY, 'E')).toBeUndefined();
  });
});

describe('the fields that suggest values', () => {
  it('include text of a fixed or a limited length', () => {
    const sheet = sheetOf([field('Code', 'TEXT', true), field('A', 'CHAR(2)'), field('B', 'character varying(10)'), field('C', 'CITEXT')], [{ Code: 'X', A: 'ab', B: 'ab', C: 'ab' }, { Code: 'Y' }]);
    expect(offered(sheet, 1, 1, 'a')?.options).toEqual(['ab']);
    expect(offered(sheet, 1, 2, 'a')?.options).toEqual(['ab']);
    expect(offered(sheet, 1, 3, 'a')?.options).toEqual(['ab']);
  });

  it('leave out an enum field', () => {
    expect(suggestionsFor(parks(), 2, REGION)).toBeUndefined();
  });

  it('leave out a number, a date, a boolean, a JSON field and an array', () => {
    const sheet = parks();
    for (const column of [PITCHES, OPENED, DETAILS, TAGS, OPEN]) expect(suggestionsFor(sheet, 2, column), sheet.columns[column]?.name).toBeUndefined();
  });

  it('leave out the key of an entity with a single key', () => {
    const sheet = parks();
    const [row] = sheet.addRows(0).added;
    expect(suggestionsFor(sheet, row as number, CODE)).toBeUndefined();
  });

  it('include each field of a key made of several, whatever the other fields hold', () => {
    const fields = [field('Park Code', 'TEXT', true), field('Amenity Code', 'TEXT', true)];
    const sheet = sheetOf(fields, [
      { 'Park Code': 'DC', 'Amenity Code': 'SHOWBAR' },
      { 'Park Code': 'DC', 'Amenity Code': 'SPLASH_ZONE' },
      { 'Park Code': 'GS', 'Amenity Code': 'SHOWBAR' },
    ]);
    const [row] = sheet.addRows(2).added;
    sheet.edit([{ row: row as number, column: 0, value: 'GS' }]);
    expect(offered(sheet, row as number, 1, 'S')?.options).toEqual(['SHOWBAR', 'SPLASH_ZONE']);
    expect(offered(sheet, row as number, 0, 'd')?.options).toEqual(['DC']);
  });
});

describe('a column of many values', () => {
  const ROWS = 100_000;
  const LIMIT = 250;

  it(
    'is read once for an edit, and each further key looks only at what the last one left',
    () => {
      const sheet = sheetOf(
        FIELDS,
        Array.from({ length: ROWS }, (_, row) => ({ Code: `K${row}`, Town: `Town ${String(row).padStart(6, '0')}`, County: `County ${row % 5000}` })),
      );
      let read = 0;
      const counted = {
        columns: sheet.columns,
        keyCount: sheet.keyCount,
        get rows() {
          return sheet.rows;
        },
        get version() {
          return sheet.version;
        },
        value(row: number, column: number) {
          read++;
          return sheet.value(row, column);
        },
      };
      const timed = (column: number, text: string) => {
        const before = read;
        const started = performance.now();
        const found = suggestionsFor(counted, 7, column)?.(text);
        return { found, took: performance.now() - started, read: read - before };
      };

      const first = timed(TOWN, 'T');
      expect(first.found).toEqual({ options: ['Town 000000', 'Town 000001', 'Town 000002', 'Town 000003', 'Town 000004'], more: ROWS - 6 });
      expect(first.read).toBe(ROWS + 1);
      expect(first.took).toBeLessThan(LIMIT);

      const next = timed(TOWN, 'Town 0999');
      expect(next.found).toEqual({ options: ['Town 099900', 'Town 099901', 'Town 099902', 'Town 099903', 'Town 099904'], more: 95 });
      expect(next.read).toBe(1);
      expect(next.took).toBeLessThan(LIMIT);

      const counties = timed(COUNTY, 'county 49');
      expect(counties.found).toEqual({ options: ['County 49', 'County 490', 'County 4900', 'County 4901', 'County 4902'], more: 106 });
      expect(counties.read).toBe(ROWS + 1);
      expect(counties.took).toBeLessThan(LIMIT);
    },
    20_000,
  );
});
