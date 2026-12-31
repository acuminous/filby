import type { Failed, Sheet } from './sheet';
import { type Cell, type Column, formatList, readList } from './values';
import { offsetAt } from './zones';

export type Workbook = { zone: string; effective: Date };

export type Rows = { effective: string; compare: false; fields: string[]; rows: Cell[][] };

export type Answer = { failures: { row: number; field?: string; message: string }[] };

export type CheckOptions = Workbook & { send: (rows: Rows) => Promise<Answer> };

const STAMP = /^(?:timestamp(?:\s*\(\d+\))?\s+with\s+time\s+zone|timestamptz(?:\s*\(\d+\))?)$/i;
const TIME = /^(?:time(?:\s*\(\d+\))?\s+with\s+time\s+zone|timetz(?:\s*\(\d+\))?)$/i;
const UNZONED = /^(?:[+-]?infinity|epoch)$/i;
const OFFSET = /\d{1,2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:\s*[ap]m)?\s*[+-]\d{1,2}(?::?\d{2}){0,2}$/i;
const ZULU = /\d\s*z$/i;
const ABBREVIATION = /[\s\d][a-z]{3,5}$/i;
const NAMED = /[a-z_]+(?:\/[a-z0-9_+-]+)+$/i;
const MINUTE = 60000;

export function sent(column: Column, value: Cell, workbook: Workbook): Cell {
  if (value === null || value === '') return value;
  const type = (column.list ? column.field.type.slice(0, -2) : column.field.type).trim();
  const [stamp, time] = [STAMP.test(type), TIME.test(type)];
  if (!stamp && !time) return value;
  const zoned = (item: string) => {
    const text = item.trim();
    if (UNZONED.test(text) || [OFFSET, ZULU, ABBREVIATION, NAMED].some((zoned) => zoned.test(text))) return item;
    return stamp ? `${text} ${workbook.zone}` : `${text} ${offsetOf(workbook)}`;
  };
  return column.list ? formatList(readList(value).map((item) => (item === null ? null : zoned(item)))) : zoned(value);
}

function offsetOf({ zone, effective }: Workbook) {
  const minutes = Math.round(offsetAt(zone, effective.getTime()) / MINUTE);
  const [hours, rest] = [Math.floor(Math.abs(minutes) / 60), Math.abs(minutes) % 60];
  return `${minutes < 0 ? '-' : '+'}${String(hours).padStart(2, '0')}:${String(rest).padStart(2, '0')}`;
}

export function requestOf(sheet: Sheet, workbook: Workbook): { rows: number[]; body: Rows } {
  const { set } = sheet.written();
  const { columns } = sheet;
  return {
    rows: set.map(({ row }) => row),
    body: { effective: workbook.effective.toISOString(), compare: false, fields: columns.map(({ name }) => name), rows: set.map(({ cells }) => columns.map((column, index) => sent(column, cells[index] ?? null, workbook))) },
  };
}

export async function checkSheet(sheet: Sheet, { send, ...workbook }: CheckOptions): Promise<number> {
  for (;;) {
    const found = sheet.check();
    if (!found) throw new Error('The sheet is still loading');
    const { rows, body } = found.length === 0 ? requestOf(sheet, workbook) : { rows: [], body: undefined };
    if (!body || rows.length === 0) {
      sheet.mark(found.filter(({ failure }) => failure.kind === 'nullKey'));
      return sheet.failureCount;
    }
    const { version } = sheet;
    const failed = failedIn(sheet, rows, await send(body));
    if (sheet.version !== version) continue;
    sheet.mark(failed);
    return sheet.failureCount;
  }
}

function failedIn(sheet: Sheet, rows: readonly number[], answer: Answer): Failed[] {
  const failures = answer?.failures;
  const read = Array.isArray(failures) && failures.every((each) => Number.isInteger(each?.row) && typeof each.message === 'string' && (each.field === undefined || typeof each.field === 'string'));
  if (!read) throw new Error('The answer is not a list of failures');
  const columnOf = new Map(sheet.columns.map(({ name }, index) => [name, index]));
  return failures.flatMap(({ row, field, message }) => {
    const [found, column] = [rows[row], field === undefined ? undefined : columnOf.get(field)];
    return found === undefined ? [] : [{ row: found, ...(column !== undefined && { column }), failure: { kind: 'check' as const, message } }];
  });
}
