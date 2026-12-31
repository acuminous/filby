import type { Failed, Sheet } from './sheet';
import type { Cell } from './values';

export type Workbook = { effective: Date };

export type Rows = { effective: string; compare: false; fields: string[]; rows: Cell[][] };

export type Answer = { failures: { row: number; field?: string; message: string }[] };

export type CheckOptions = Workbook & { send: (rows: Rows) => Promise<Answer> };

export function requestOf(sheet: Sheet, workbook: Workbook): { rows: number[]; body: Rows } {
  const { set } = sheet.written();
  const { columns } = sheet;
  return {
    rows: set.map(({ row }) => row),
    body: { effective: workbook.effective.toISOString(), compare: false, fields: columns.map(({ name }) => name), rows: set.map(({ cells }) => columns.map((_, index) => cells[index] ?? null)) },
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
