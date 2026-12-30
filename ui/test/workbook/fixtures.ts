import { Sheet } from '../../src/workbook/sheet';
import type { Document, EntityField, EnumDeclaration } from '../../src/types';

const field = (name: string, type: string, key = false): EntityField => ({ name, type, key, nullable: !key, since: null });

export const FIELDS = [field('Name', 'TEXT'), field('Code', 'TEXT', true), field('Season', 'INTEGER', true), field('Grade', 'grade'), field('Price', 'NUMERIC(10,2)'), field('Open', 'BOOLEAN'), field('Details', 'JSONB'), field('Tags', 'TEXT[]')];

export const ENUMS: EnumDeclaration[] = [{ name: 'grade', values: ['A', 'B', 'C'].map((value) => ({ value, since: null })) }];

export const [CODE, SEASON, NAME, GRADE, PRICE, OPEN, DETAILS, TAGS] = [0, 1, 2, 3, 4, 5, 6, 7] as const;

export const RECORDS: Document[] = [
  { Code: 'DC', Season: 2026, Name: 'Devon Cliffs', Grade: 'A', Price: '10.50', Open: true, Details: { pool: true, pitches: 3 }, Tags: ['sea', 'cliff'] },
  { Code: 'GS', Season: 2026, Name: 'Golden Sands', Grade: 'B', Price: '8.00', Open: false, Details: null, Tags: [] },
  { Code: 'PR', Season: 2026, Name: '', Grade: null, Price: null, Open: null, Details: null, Tags: null },
];

export function emptySheet() {
  return new Sheet({ entity: { fields: FIELDS }, enums: ENUMS, effective: '2027-01-01T00:00:00.000Z' });
}

export function loadedSheet(records: Document[] = RECORDS) {
  const sheet = emptySheet();
  sheet.append(records);
  sheet.finish();
  return sheet;
}

export function added(sheet: Sheet, after: number | null, values: Record<number, string> = {}) {
  const [row] = sheet.addRows(after).added;
  if (row === undefined) throw new Error('No row was added');
  sheet.edit(Object.entries(values).map(([column, value]) => ({ row, column: Number(column), value })));
  return row;
}
