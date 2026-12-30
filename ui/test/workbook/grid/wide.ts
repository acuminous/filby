import type { Document, EntityDeclaration, EnumDeclaration } from '../../../src/types';
import { Sheet } from '../../../src/workbook/sheet';

const field = (name: string, type: string, key = false) => ({ name, type, key, nullable: !key, since: null });

const numbered = (count: number, name: string, type: string) => Array.from({ length: count }, (_, index) => field(`${name} ${index + 1}`, type));

export const WIDE: EntityDeclaration = {
  name: 'Wide',
  version: 1,
  description: null,
  checks: [],
  projections: [],
  fields: [field('Name', 'TEXT'), field('Code', 'TEXT', true), field('Season', 'INTEGER', true), field('Notes', 'TEXT'), field('Details', 'JSONB'), field('Grade', 'grade'), field('Tags', 'TEXT[]'), ...numbered(8, 'Price', 'NUMERIC(10,2)'), ...numbered(6, 'Count', 'INTEGER'), ...numbered(3, 'Opens', 'DATE'), ...numbered(2, 'Open', 'BOOLEAN'), ...numbered(4, 'Label', 'TEXT'), field('Town', 'TEXT')],
};

export const GRADES: EnumDeclaration[] = [{ name: 'grade', values: ['A', 'B', 'C'].map((value) => ({ value, since: null })) }];

export const AWKWARD = ['ends with a line break\n', 'a carriage return\r\nand a line feed', 'emoji 🏖️🏕️\nand a second line 🎡', '日本語のテキスト\n二行目\n三行目', 'a line separator\u2028inside the text', 'a tab\tand a form feed\finside', 'a lone carriage return\rinside', 'a paragraph separator\u2029inside', 'a vertical tab\vand a next line\u0085inside'];

export const TOWNS = 5000;

const NOTES = ['One line', 'Two lines\nof notes', 'Three lines\nof notes\nfor this row', 'Four lines\nof notes\nfor this row\nand no more'];

export function wideRecord(row: number): Document {
  const record: Document = {
    Code: `P${String(row >> 1).padStart(6, '0')}`,
    Season: 2026 + (row & 1),
    Name: `Park ${row}`,
    Notes: row % 97 === 13 ? (AWKWARD[(row / 97) % AWKWARD.length | 0] ?? null) : (NOTES[(row * 7) % 11 < 7 ? 0 : (row * 7) % 4] ?? null),
    Details: row % 5 === 0 ? null : { pool: row % 2 === 0, pitches: row % 240, facilities: ['shop', 'bar', 'launderette', 'play area'].slice(0, 1 + (row % 4)), contact: { phone: `01234 ${String(row).padStart(6, '0')}` } },
    Grade: ['A', 'B', 'C'][row % 3],
    Tags: row % 4 === 0 ? [] : ['sea', 'cliff', 'forest'].slice(0, row % 4),
  };
  for (let index = 1; index <= 8; index++) record[`Price ${index}`] = ((row * index) % 100000) / 100;
  for (let index = 1; index <= 6; index++) record[`Count ${index}`] = (row * index) % 1000;
  for (let index = 1; index <= 3; index++) record[`Opens ${index}`] = `202${index}-0${1 + (row % 9)}-1${row % 10}`;
  for (let index = 1; index <= 2; index++) record[`Open ${index}`] = (row + index) % 3 === 0;
  for (let index = 1; index <= 4; index++) record[`Label ${index}`] = (row + index) % 6 === 0 ? null : `label ${row} ${index}`;
  record.Town = `Town ${(row * 7919) % TOWNS}`;
  return record;
}

export function wideSheet(rows: number, page = 1000) {
  const sheet = new Sheet({ entity: WIDE, enums: GRADES });
  for (let from = 0; from < rows; from += page) sheet.append(Array.from({ length: Math.min(page, rows - from) }, (_, index) => wideRecord(from + index)));
  sheet.finish();
  return sheet;
}
