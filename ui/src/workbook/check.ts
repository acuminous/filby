import type { Failed, Sheet } from './sheet';
import type { Cell } from './values';

export type Workbook = { effective: Date; others?: readonly Sheet[] };

export type Written = { fields: string[]; rows: Cell[][]; deleted?: Cell[][] };

export type Other = Written & { name: string; version: number };

export type Rows = Written & { effective: string; compare: false; others?: Other[] };

export type Answer = { failures: { row: number; field?: string; message: string }[] };

export type CheckOptions = Workbook & { send: (rows: Rows) => Promise<Answer> };

export function requestOf(sheet: Sheet, { effective, others = [] }: Workbook): { rows: number[]; body: Rows } {
  const { set, deleted } = sheet.written();
  const written = others.flatMap((other) => (other.entity && other.changedRows().length > 0 ? [{ name: other.entity.name, version: other.entity.version, ...writtenOf(other) }] : []));
  return {
    rows: [...set, ...deleted].map(({ row }) => row),
    body: { effective: effective.toISOString(), compare: false, ...writtenOf(sheet), ...(written.length > 0 && { others: written }) },
  };
}

function writtenOf(sheet: Sheet): Written {
  const { set, deleted } = sheet.written();
  const { columns } = sheet;
  return { fields: columns.map(({ name }) => name), rows: set.map(({ cells }) => columns.map((_, index) => cells[index] ?? null)), ...(deleted.length > 0 && { deleted: deleted.map(({ key }) => key) }) };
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
